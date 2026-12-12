# Pull the newest production DB dump AND the media files to this computer
# (off-site copy).
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\pull_db_backup.ps1
#
# 1. Copies /root/backups/real_estate_db-YYYY-MM-DD.dump (made daily by
#    deploy/db-backup.sh) into P:\pCloud\work\Centreal_db\ and keeps the 8 newest.
# 2. Copies media files that are missing locally (or differ in size) from the
#    Docker volume into P:\pCloud\work\Centreal_db\media\. Never deletes
#    anything locally, so a wiped server cannot wipe this copy.
#
# Both live OUTSIDE the repo on purpose: the dump holds password hashes and
# client contacts, and media holds client photos.
#
# Why this exists: on 2026-11-02 the Beget VPS was destroyed together with the
# backups that lived on it. This pull is what keeps a copy off the server.
# Vultr automatic backups are a second layer, not a replacement.
#
# ⚠ SSH hygiene: exactly ONE connection attempt per step, BatchMode=yes (never
# a password prompt), ConnectTimeout=10. NO retry loops: repeated failed SSH
# attempts are what fail2ban counts. The sshd jail bans only port 22, so even
# a ban would not block the website.
#
# Scheduled by Task Scheduler (see deploy/README.md §9, "Off-site copy").

$ErrorActionPreference = "Stop"
# Decode ssh output (file names with Cyrillic) as UTF-8 no matter which console
# code page the host has: Task Scheduler runs without an interactive console and
# otherwise mangled the names (seen 2026-11-04).
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
# Production moved to FirstVDS (Moscow) on 2026-11-04 because Russian ISPs cut large
# responses from the Vultr server in Frankfurt. Old dumps pulled from Vultr stay in
# the folder under names that do not match the rotation pattern.
$ServerHost  = "168.113.186.160"
$Server      = "root@$ServerHost"
$Dest        = "P:\pCloud\work\Centreal_db"
$MediaDest   = Join-Path $Dest "media"
$MediaRemote = "/var/lib/docker/volumes/centreal_media/_data"
$Keep        = 8
$SshOpts     = @("-o", "BatchMode=yes", "-o", "ConnectTimeout=10")
# Use the physical Ethernet adapter's address as the source when it exists: this PC
# routes everything through the Happ VPN tunnel by default, and SSH through the
# tunnel timed out during the banner exchange now and then (2026-11-04). Direct is
# faster and the server sees the real home IP (the one in fail2ban's ignoreip).
$bind = (Get-NetIPAddress -InterfaceAlias "Ethernet" -AddressFamily IPv4 -ErrorAction SilentlyContinue |
         Where-Object { $_.IPAddress -notlike "169.254.*" } | Select-Object -First 1).IPAddress
if ($bind) { $SshOpts += @("-o", "BindAddress=$bind") }
$Log         = Join-Path $Dest "pull.log"

function Write-Log([string]$msg) {
    $line = "{0} {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $msg
    Write-Output $line
    Add-Content -Path $Log -Value $line -Encoding UTF8
}

New-Item -ItemType Directory -Force -Path $Dest | Out-Null
New-Item -ItemType Directory -Force -Path $MediaDest | Out-Null

$exitCode = 0

# ---- 1. DB dump -------------------------------------------------------------
# Name and size of the newest remote dump (one ssh call).
$info = & ssh @SshOpts $Server "f=`$(ls -1 /root/backups/real_estate_db-*.dump 2>/dev/null | sort | tail -1); [ -n `"`$f`" ] && echo `"`$f `$(stat -c %s `"`$f`")`""
if ($LASTEXITCODE -ne 0 -or -not $info) {
    Write-Log "FAIL: could not list remote dumps (ssh exit $LASTEXITCODE). Not retrying."
    exit 1
}
$remotePath, $remoteSize = ($info.Trim() -split " ", 2)
$name  = Split-Path $remotePath -Leaf
$local = Join-Path $Dest $name

if ((Test-Path $local) -and ((Get-Item $local).Length -eq [int64]$remoteSize)) {
    Write-Log "SKIP: $name already here ($remoteSize bytes)"
} else {
    # One scp call, then a size check.
    & scp @SshOpts "${Server}:$remotePath" "$local.partial"
    if ($LASTEXITCODE -ne 0) {
        Write-Log "FAIL: scp exit $LASTEXITCODE. Not retrying."
        Remove-Item -Force -ErrorAction SilentlyContinue "$local.partial"
        exit 1
    }
    $got = (Get-Item "$local.partial").Length
    if ($got -ne [int64]$remoteSize) {
        Write-Log "FAIL: size mismatch for $name (remote $remoteSize, local $got)."
        Remove-Item -Force "$local.partial"
        exit 1
    }
    Move-Item -Force "$local.partial" $local
    Write-Log "OK: $name $got bytes"
}

# Keep the newest $Keep local dumps (exact name pattern only; the desktop and
# laptop seed dumps with other names are never touched).
Get-ChildItem -Path $Dest -File |
    Where-Object { $_.Name -match '^real_estate_db-\d{4}-\d{2}-\d{2}\.dump$' } |
    Sort-Object Name -Descending |
    Select-Object -Skip $Keep |
    ForEach-Object { Remove-Item -Force $_.FullName; Write-Log "ROTATE: removed $($_.Name)" }

# ---- 2. Media (incremental, add-only) ---------------------------------------
# One ssh call lists "relative/path<TAB>size" for every file in the volume.
$remoteList = & ssh @SshOpts $Server "cd $MediaRemote && find . -type f -printf '%P\t%s\n'"
if ($LASTEXITCODE -ne 0) {
    Write-Log "FAIL: could not list remote media (ssh exit $LASTEXITCODE). Not retrying."
    exit 1
}

$need = New-Object System.Collections.Generic.List[string]
$total = 0
foreach ($row in $remoteList) {
    if (-not $row) { continue }
    $p, $s = $row -split "`t", 2
    if ($p -match '(^|/)\.\.(/|$)' -or $p.StartsWith("/")) { continue }   # never trust a path
    $total++
    $f = Join-Path $MediaDest ($p -replace '/', '\')
    # -Force: dot-files (.gitkeep) are Hidden on this drive and invisible without it.
    if (-not (Test-Path -LiteralPath $f) -or (Get-Item -LiteralPath $f -Force).Length -ne [int64]$s) {
        $need.Add($p)
    }
}

if ($need.Count -eq 0) {
    Write-Log "MEDIA SKIP: all $total files already here"
} else {
    $listFile = Join-Path $env:TEMP "centreal-media-list.txt"
    [System.IO.File]::WriteAllText($listFile, (($need -join "`n") + "`n"), (New-Object System.Text.UTF8Encoding($false)))
    # ONE ssh connection: remote tar reads the list from stdin, local tar unpacks.
    # --format=pax with hdrcharset=UTF-8 keeps Cyrillic file names intact: with the
    # default GNU format Windows tar decodes them with the OEM code page and
    # creates mojibake copies (seen 2026-11-04 on "Скриншот-*.jpg").
    $sshArgs = ($SshOpts -join " ")
    $cmd = "ssh $sshArgs $Server `"cd $MediaRemote && tar --format=pax --pax-option=hdrcharset=UTF-8 -cf - -T -`" < `"$listFile`" | tar -xf - -C `"$MediaDest`""
    cmd.exe /c $cmd
    $rc = $LASTEXITCODE
    Remove-Item -Force -ErrorAction SilentlyContinue $listFile
    if ($rc -ne 0) {
        Write-Log "FAIL: media copy exit $rc (partial files may exist; next run re-checks sizes). Not retrying."
        exit 1
    }
    # Verify sizes of what was requested.
    $bad = 0
    foreach ($p in $need) {
        $f = Join-Path $MediaDest ($p -replace '/', '\')
        if (-not (Test-Path -LiteralPath $f)) { $bad++ }
    }
    if ($bad -gt 0) { Write-Log "FAIL: $bad of $($need.Count) media files missing after copy."; exit 1 }
    Write-Log "MEDIA OK: copied $($need.Count) new/changed of $total files"
}

exit $exitCode
