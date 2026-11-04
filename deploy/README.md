# Centreal — развёртывание на сервере FirstVDS (Москва)

Сервер: **FirstVDS (fvds.ru), Москва**, `daitama.fvds.ru`, Ubuntu 24.04, 2 vCPU / 4 ГБ /
60 ГБ NVMe, Docker 29, Compose v5, IP `168.113.186.160`. С 2026-11-04 боевой сайт живет
здесь. Прежний сервер Vultr (Франкфурт, `136.244.89.242`) остается запасным и источником
данных до тех пор, пока владелец его не выключит.

> ⛔ **Почему не Vultr и вообще не зарубежный хостинг (2026-11-04).** Российские провайдеры
> режут трафик от части зарубежных хостингов: большие ответы замерзали после 15-25 КБ (фото,
> аватар, JS и карта не грузились). Контроль: официальный тестовый файл самого Vultr замерз так
> же, Cloudflare, OVH, Selectel и Яндекс скачались целиком. Это не MTU и не HTTP/3. Подробности
> и измерения: §13. Московский сервер отдает те же файлы целиком (237 897 Б за 0,25 с по прямому
> каналу Ростелекома). **Не возвращать сайт на зарубежный хостинг, не проверив с российских
> провайдеров большим файлом.**

> ⛔ **Инцидент 2026-11-02.** Прежний VPS на Beget (`217.114.1.193`) уничтожен в ходе
> кибератаки вместе с базой и резервными копиями, которые лежали на том же сервере.
> Он считается потерянным и скомпрометированным: к нему не подключаться и ничего с него
> не переносить. Все секреты сгенерированы заново (кроме токена Telegram, см. CLAUDE.md).
> Правило: **резервные копии не должны жить только на сервере с данными** (§9, внешняя копия).

> ⛔ Docker запускается **только на сервере**. На рабочих компьютерах с Windows
> Docker не используется — ни сборка, ни проверки.

## Как выкатывать изменения (GitHub не используется)

С России GitHub нестабилен, а ключ рабочего компьютера на нём не зарегистрирован,
поэтому деплой от него **не зависит**. Репозиторий-источник лежит на самом сервере:
голый репозиторий `/opt/centreal.git`, рабочая копия `/opt/centreal`.

```bash
# на рабочем компьютере (ветка design-system-audit, в main не сливать)
git push ru design-system-audit
# на сервере
cd /opt/centreal && git pull --ff-only && dc up -d --build
```

Remote `ru` = `root@168.113.186.160:/opt/centreal.git` (старый remote `vultr` = `root@136.244.89.242:/opt/centreal.git`, запасной сервер, туда больше не пушим). Пуш в `origin` (GitHub) —
по возможности, на деплой он не влияет.

## Что запускается

| Сервис | Что делает | Наружу |
| --- | --- | --- |
| `caddy` | принимает все запросы, раздаёт их сервисам, позже — HTTPS | порты 80 и 443 |
| `frontend` | сайт (Next.js) | нет |
| `backend` | API и админка Django (gunicorn, 3 процесса) | нет |
| `celery` | фоновые задачи: фото, уведомления в Telegram | нет |
| `celery-beat` | задачи по расписанию (очистка токенов в 04:00) | нет |
| `db` | PostgreSQL 18 | **нет** |
| `redis` | очередь задач | **нет** |

Маршруты Caddy: `/api/…`, `/admin/…`, `/static/…` → Django; `/media/…` → файлы
(только при `MEDIA_STORAGE_BACKEND=local`); всё остальное → сайт.

---

## 1. Подготовка сервера (один раз; выполнено 2026-11-03)

Подключиться: `ssh root@168.113.186.160`. Вход по SSH только по ключу (пароль отключен). С этого ПК SSH идет НАПРЯМУЮ через физический адаптер (`ssh -b <IP Ethernet>`), а не через VPN-туннель Happ: через туннель бывают таймауты на обмене баннерами. Для сервера важен именно прямой IP: он в `ignoreip` fail2ban.
Ключ рабочего компьютера: `C:\Users\balas\.ssh\id_ed25519` (комментарий
`balas@DESKTOP-5KB2LCM`). Отпечаток ключа сервера (ED25519):
`SHA256:7wflDeMAdKEvKaYo/R8GWWeUTlTnJ52fEbGiDiBnegU`.

Что сделано на новом сервере (повторить в таком порядке при пересоздании):

1. `apt update && apt upgrade`; пакеты `docker-ce` + `docker-compose-plugin` (из репозитория
   Docker), `git`, `fail2ban`, `ufw`, `unattended-upgrades`, `curl`, `jq`, `cron`.
   `postgresql-client` не ставится: восстановление идет внутри контейнера `db`.
2. Часовой пояс UTC (cron в этом файле указан в UTC). Своп 2 ГБ: `/swapfile` в `fstab`,
   `vm.swappiness=10` (`/etc/sysctl.d/99-centreal-swap.conf`). ⚠ Образ Vultr приходил с
   готовым свопом ~8 ГБ (пересоздан на 2 ГБ), образ FirstVDS идет с zram 1,9 ГБ (оставлен), файл 2 ГБ добавлен.
3. Файрвол (правило для SSH добавляется ДО включения):
4. SSH: файл `/etc/ssh/sshd_config.d/00-centreal.conf` (имя `00-`, потому что sshd берет
   первое значение, а `50-cloud-init.conf` включает пароли):
   `PasswordAuthentication no`, `KbdInteractiveAuthentication no`,
   `PermitRootLogin prohibit-password`. Перед `systemctl reload ssh` выполнить `sshd -t`,
   после перезагрузки сразу проверить вход из НОВОГО сеанса, старый не закрывать.
5. `/etc/docker/daemon.json`: json-file, `max-size 10m`, `max-file 3`. journald 200 МБ,
   fail2ban и еженедельная очистка Docker (§8, §10).
6. unattended-upgrades: только security-обновления, `Automatic-Reboot "false"`
   (`/etc/apt/apt.conf.d/52centreal-unattended`). Перезагрузку после обновления ядра
   делать вручную в удобное время.

Файрвол — открыть только SSH и веб:

```bash
ufw default deny incoming
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp       # 443/udp НЕ открываем: HTTP/3 выключен (см. §13)
ufw show added          # убедиться, что 22/tcp в списке
ufw --force enable
ufw status
```

> База и Redis не публикуют порты вообще, поэтому из интернета недоступны даже
> без файрвола. Порты наружу открывает только `caddy`.

## 2. Первая установка

```bash
cd /opt
git init --bare -b design-system-audit /opt/centreal.git     # один раз
# с рабочего компьютера: git push ru design-system-audit
git clone -b design-system-audit /opt/centreal.git centreal
cd /opt/centreal
mkdir -p deploy/backups
cp deploy/.env.prod.example deploy/.env.prod
nano deploy/.env.prod
```

В `deploy/.env.prod` заполнить пустые значения (подсказки — в комментариях файла).
Секретный ключ и пароль базы сгенерировать так:

```bash
python3 -c "import secrets; print(secrets.token_urlsafe(50))"   # DJANGO_SECRET_KEY
python3 -c "import secrets; print(secrets.token_hex(24))"       # POSTGRES_PASSWORD
```

> ⚠ Все переменные Django — с префиксом `DJANGO_` (`DJANGO_SECRET_KEY`, не
> `SECRET_KEY`). Без префикса их никто не читает.

Чтобы не писать длинную команду каждый раз, задать сокращение (действует до
выхода из SSH; можно добавить в `~/.bashrc`):

```bash
alias dc='docker compose -f /opt/centreal/docker-compose.prod.yml --env-file /opt/centreal/deploy/.env.prod'
```

Дальше выбрать **один** из вариантов.

### Вариант А — перенести данные с основного компьютера (рекомендуется)

Все данные (пользователи, собственники, объект PID000001) есть только в базе
основного компьютера. Переносятся файлом `pg_dump`:

1. На основном компьютере (сайт остановлен) сделать дамп — см. CLAUDE.md, раздел
   «Each machine has its OWN PostgreSQL».
2. Скопировать его на сервер:
   ```bash
   scp real_estate_db.dump root@168.113.186.160:/opt/centreal/deploy/backups/
   ```
3. На сервере запустить только базу и восстановить дамп:
   ```bash
   dc up -d db
   dc exec -T db pg_restore -U postgres -d real_estate_db --clean --if-exists --no-owner /backups/real_estate_db.dump
   ```
   (`-U` и `-d` — значения `POSTGRES_USER` и `POSTGRES_DB` из `.env.prod`.)
4. Запустить всё:
   ```bash
   dc up -d --build
   ```
   `backend` при старте сам применит новые миграции. Администратор создаваться
   не будет — в восстановленной базе он уже есть.
5. **⛔ Сразу после восстановления — сменить пароли всех суперпользователей.**
   В базе с рабочего компьютера есть учётки для локальной разработки с
   известными паролями; на публичном сервере это открытая дверь в админку.
   Посмотреть, кто есть кто:
   ```bash
   dc exec backend python manage.py shell -c "from users.models import User; [print(u.pk, u.email, u.role, u.is_active) for u in User.objects.filter(is_superuser=True)]"
   ```
   Для каждой нужной учётки задать новый пароль:
   ```bash
   dc exec backend python manage.py changepassword <email>
   ```
   Учётки только для локальной разработки — отключить (не удалять):
   ```bash
   dc exec backend python manage.py shell -c "from users.models import User; User.objects.filter(email='<email>').update(is_active=False)"
   ```

> ⛔ **Никогда не восстанавливать дамп на сервере, не выполнив шаг 5.** Это
> касается любого восстановления, не только первого.

### Вариант Б — пустая база

В `.env.prod` заполнить `INITIAL_ADMIN_EMAIL` и `INITIAL_ADMIN_PASSWORD`
(пароль — не из одних цифр, не короче 8 символов), затем:

```bash
dc up -d --build
```

После первого входа в админку **удалить** строку с паролем из `.env.prod` и
выполнить `dc up -d backend`.

### Проверка

Первая сборка идёт 5–15 минут. Затем:

```bash
dc ps                      # все сервисы running, backend — healthy
curl -I http://168.113.186.160/
curl -I http://168.113.186.160/admin/login/
```

Открыть в браузере `http://168.113.186.160`.

> Если главная сразу после первой сборки показывает пустые блоки — подождать
> 1–2 минуты и обновить. Во время сборки образа сайт не может обратиться к API, поэтому
> страницы, собранные заранее, обновляются уже на работающем сервере.

## 3. Логи

```bash
dc logs -f --tail=100              # все сервисы
dc logs -f --tail=100 backend      # один сервис: backend / frontend / celery / celery-beat / caddy / db
```

В первых строках `backend` Django пишет, к какой базе подключился и какое
хранилище фото использует (`[Centreal] DB …`, `[Centreal] MEDIA …`) — их стоит
проверить после каждого изменения `.env.prod`.

## 4. Обновление сайта

```bash
cd /opt/centreal
git pull
dc up -d --build
```

Пересобираются только изменившиеся образы; миграции применяются при старте `backend`.

После пересборки (особенно если за день их было несколько) убрать старый кэш сборки,
кэш последних суток останется, следующая сборка будет быстрой (§8):

```bash
docker builder prune -f --filter until=24h
```

## 5. Резервная копия базы с сервера

```bash
dc exec -T db pg_dump -U postgres -Fc real_estate_db > deploy/backups/real_estate_db_$(date +%F).dump
```

Папка `deploy/backups/` не попадает в git — в дампах пароли и контакты клиентов.

## 6. Переход на домен centreal.ru

1. У регистратора создать A-запись `centreal.ru` → `168.113.186.160` и для `www`
   A-запись или CNAME на `centreal.ru`. Дождаться, пока `dig +short centreal.ru @8.8.8.8`
   покажет этот IP. AAAA-записей быть не должно (иначе Let's Encrypt пойдёт по IPv6).
2. В `deploy/.env.prod` изменить (без кавычек):
   ```
   SITE_ADDRESS=centreal.ru, www.centreal.ru
   CANONICAL_HOST=centreal.ru
   PUBLIC_IP=168.113.186.160
   DJANGO_ALLOWED_HOSTS=centreal.ru,www.centreal.ru,168.113.186.160,backend,localhost
   CSRF_TRUSTED_ORIGINS=https://centreal.ru,https://www.centreal.ru
   CORS_ALLOWED_ORIGINS=https://centreal.ru,https://www.centreal.ru
   SITE_URL=https://centreal.ru
   NEXT_PUBLIC_SITE_URL=https://centreal.ru
   NEXT_PUBLIC_API_URL=https://centreal.ru/api
   ```
3. Пересобрать сайт (адреса `NEXT_PUBLIC_*` вшиваются при сборке) и перезапустить остальное:
   ```bash
   dc up -d --build frontend
   dc up -d
   ```
4. Caddy сам получит сертификаты Let's Encrypt (это видно в `dc logs caddy`) и
   начнёт перенаправлять HTTP на HTTPS. Дальше:
   - `www.centreal.ru` → 301 на `https://centreal.ru` (тот же путь);
   - `http://168.113.186.160` → 301 на `https://centreal.ru`;
   - cookie сессии и CSRF становятся `Secure` сами, потому что `SITE_URL` начинается
     с `https://` (`backend/config/settings.py`).
5. HSTS пока не включён. Включать, только когда HTTPS поработает без проблем.

Вернуться к режиму «только IP»: `SITE_ADDRESS=:80`, `CANONICAL_HOST=` и `PUBLIC_IP=`
пустые, адреса снова `http://168.113.186.160` (как в `.env.prod.example`), затем шаг 3.

## 7. Полезное

```bash
dc restart backend                                  # перезапустить сервис
dc exec backend python manage.py createsuperuser    # создать администратора вручную
dc exec backend python manage.py check_media_storage   # проверить доступ к R2 (ничего не загружает)
dc down                                             # остановить всё (данные сохраняются)
```

> ⛔ Никогда не выполнять `dc down -v` — флаг `-v` удаляет тома, то есть **базу данных**.

## 8. Место на диске и автоматическая очистка

База (`centreal_pgdata`) и медиа (`centreal_media`) лежат в **томах Docker**.

> ⛔ Никогда не выполнять `docker system prune -a`, `docker volume prune`,
> `docker volume rm` и `dc down -v`: они удаляют тома, то есть базу и файлы.
> Удалять можно только то, чем ничего не пользуется: висячие образы и старый
> кэш сборки.

Ручная очистка (безопасная):

```bash
df -h / && docker system df                       # что занимает место
docker image prune -f                             # висячие образы старых сборок
docker builder prune -f --filter until=24h        # кэш сборки старше суток
journalctl --vacuum-size=200M
apt-get clean
```

Автоматика (уже установлена 2026-10-18; повторить на новом сервере):

```bash
cd /opt/centreal
install -m 755 deploy/docker-hygiene.sh /usr/local/sbin/centreal-docker-hygiene.sh
install -m 644 deploy/centreal-docker-hygiene.cron /etc/cron.d/centreal-docker-hygiene
mkdir -p /etc/systemd/journald.conf.d
install -m 644 deploy/journald-centreal.conf /etc/systemd/journald.conf.d/99-centreal.conf
systemctl restart systemd-journald
```

- **Каждое воскресенье в 05:00 по Москве** (02:00 UTC) скрипт удаляет висячие
  образы и кэш сборки старше 3 дней (до 2026-10-27 было 7 дней). Журнал: `/var/log/centreal-docker-hygiene.log`
  (последние 200 строк).
- **Логи контейнеров** ограничены в `docker-compose.prod.yml` (`x-logging`):
  3 файла по 10 МБ на контейнер. Изменение только `logging` применяется
  командой `dc up -d`, пересборка не нужна.
- **Журнал systemd** ограничен 200 МБ.

Замер 2026-10-27: место занимает **кэш сборки**, а не данные. После ~10 пересборок за неделю
кэш вырос до 7,1 ГБ (`/var/lib/containerd` 8,2 ГБ), а база (69 МБ), медиа (18 МБ, 78 файлов)
и дампы (2,9 МБ) вместе меньше 100 МБ. Еженедельный cron работает (2026-10-25 освободил
330 МБ), но фильтр «старше 7 дней» не успевает за частыми пересборками. Поэтому после
пересборки выполняем `docker builder prune -f --filter until=24h` (§4): в этот раз
освобождено 3 ГБ (`/` 14G → 11G), кэш 7,1 → 4,2 ГБ, тома не тронуты, сайт отвечал 200.

## 9. Резервные копии базы (автоматически, каждый день)

**Что делается:** каждый день в **03:30 по Москве** (00:30 UTC) скрипт
`/usr/local/sbin/centreal-db-backup.sh` (исходник: `deploy/db-backup.sh`)
снимает `pg_dump -Fc` базы `real_estate_db` в
`/root/backups/real_estate_db-ГГГГ-ММ-ДД.dump` (папка 700, файлы 600),
проверяет его `pg_restore --list` и хранит **14 последних дневных + 8 последних
воскресных** копий. Удаляются только файлы с именем ровно такого вида. Журнал:
`/var/log/centreal-db-backup.log`. Если копия не создалась или не прошла
проверку, в Telegram-группу (бот из `deploy/.env.prod`) уходит короткое
сообщение.

Установка (уже сделано 2026-10-18; повторить на новом сервере):

```bash
cd /opt/centreal
install -m 700 deploy/db-backup.sh /usr/local/sbin/centreal-db-backup.sh
install -m 644 deploy/centreal-db-backup.cron /etc/cron.d/centreal-db-backup
/usr/local/sbin/centreal-db-backup.sh && tail -3 /var/log/centreal-db-backup.log
```

**Проверка копии (безопасно, раз в месяц):** восстанавливает свежую копию во
**временную** базу `real_estate_db_restoretest`, сравнивает число строк
ключевых таблиц с рабочей базой и удаляет только временную:

```bash
bash /opt/centreal/deploy/db-restore-test.sh                 # самая свежая копия
bash /opt/centreal/deploy/db-restore-test.sh /root/backups/real_estate_db-2026-10-18.dump
```

**Восстановление рабочей базы из копии (авария).** ⚠ Заменяет ВСЕ данные в
`real_estate_db` состоянием на момент копии. Сначала проверьте копию командой
выше.

```bash
cd /opt/centreal
dc stop backend celery celery-beat frontend                 # никто не пишет в базу
/usr/local/sbin/centreal-db-backup.sh                        # копия ТЕКУЩЕГО состояния на всякий случай
dc exec -T db pg_restore -U postgres -d real_estate_db --clean --if-exists --no-owner \
  < /root/backups/real_estate_db-ГГГГ-ММ-ДД.dump
dc up -d                                                     # миграции применятся при старте backend
```

Проверить после: `curl -sI https://centreal.ru/` → 200, число заявок/объектов
в кабинете. ⛔ После восстановления копии с другого компьютера (дампа рабочего
стола) — сразу смените пароли суперадминов (см. «Вариант А»).

> ⛔ Копии на сервере лежат рядом с базой: если пропадёт сервер, пропадут и они
> (так погиб Beget, 2026-11-02). Поэтому есть внешняя копия, см. ниже.

### Внешняя копия на рабочем компьютере (с 2026-11-04)

`scripts\pull_db_backup.ps1` забирает на этот компьютер в `P:\pCloud\work\Centreal_db\`:

- самый свежий дамп `real_estate_db-ГГГГ-ММ-ДД.dump` (хранятся 8 последних);
- папку `media\`: все фото с сервера, **только добавляет и обновляет, ничего не удаляет**
  (если сервер потеряет файлы, копия на компьютере останется). Один вызов ssh и один
  `tar` в формате pax: в GNU-формате Windows ломает кириллицу в именах (`Скриншот-*.jpg`).

Правила SSH те же: одна попытка на шаг, `BatchMode=yes`, `ConnectTimeout=10`, без повторов.
Журнал: `P:\pCloud\work\Centreal_db\pull.log`.

Расписание (Планировщик заданий, без прав администратора, запускается от текущего
пользователя; если компьютер был выключен, задание стартует при ближайшем включении):

```powershell
$act = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "P:\pCloud\work\Web_projects\Centreal\real-estate-platform\scripts\pull_db_backup.ps1"'
$trg = New-ScheduledTaskTrigger -Daily -At '12:00'
$set = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 1) -MultipleInstances IgnoreNew
$prn = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName 'Centreal DB pull' -Action $act -Trigger $trg -Settings $set -Principal $prn -Force
```

Автоматические бэкапы провайдера (если включены) — **второй слой**: они снимают образ диска
целиком и восстанавливаются только как новый диск. Основа остаётся ежедневный дамп плюс
эта внешняя копия.

## 9a. Замена боевой базы более новым дампом (процедура, не выполнялась)

Нужна, когда появится более свежая база (например, с ноутбука владельца:
`P:\pCloud\work\Centreal_db\laptop_real_estate_db.dump`) или копия со старого сервера.
Сейчас на сервере база рабочего стола на 2026-09-01: данные 2026-09-01 … 2026-11-02
в ней отсутствуют. ⚠ Процедура заменяет ВСЕ данные базы. Порядок важен.

Проверено 2026-11-04 на дампе рабочего стола: шаг 0 (временная база, счетчики совпали,
временная база удалена), шаг 1 (выборка заявок) и шаг 6 (`--skip-old-files` в пробной
папке: существующий файл не тронут, новый добавлен). Шаги 3-5 на боевой базе не запускались.

```bash
cd /opt/centreal
DC="docker compose -f docker-compose.prod.yml --env-file deploy/.env.prod"
NEW=laptop_real_estate_db.dump        # имя файла, уже лежащего в deploy/backups/
```

0. **Проверить дамп, ничего не меняя.** Файл на сервер: `scp` в `deploy/backups/`.
   Затем восстановление во временную базу и сравнение (боевая база не трогается):
   ```bash
   $DC exec -T db pg_restore --list < deploy/backups/$NEW | head -5
   $DC exec -T db psql -U postgres -c "DROP DATABASE IF EXISTS real_estate_db_restoretest;"
   $DC exec -T db psql -U postgres -c "CREATE DATABASE real_estate_db_restoretest TEMPLATE template0 ENCODING 'UTF8';"
   $DC exec -T db pg_restore -U postgres -d real_estate_db_restoretest --no-owner --exit-on-error /backups/$NEW
   for t in properties_property users_user leads_lead submissions_salerequest owners_owner; do
     echo "$t prod=$($DC exec -T db psql -U postgres -d real_estate_db -Atc "select count(*) from $t" </dev/null) new=$($DC exec -T db psql -U postgres -d real_estate_db_restoretest -Atc "select count(*) from $t" </dev/null)"
   done
   $DC exec -T db psql -U postgres -c "DROP DATABASE real_estate_db_restoretest;"   # удалять только временную
   ```
1. **Выгрузить настоящие заявки, созданные после первого восстановления**, чтобы не потерять их
   (тестовые «Пидтест» исключить). Заявки лежат в `leads_lead` и `submissions_salerequest`:
   ```bash
   $DC exec -T db psql -U postgres -d real_estate_db -c "\copy (select * from leads_lead where created_at > '2026-11-04') to '/backups/leads_after_restore.csv' csv header"
   $DC exec -T db psql -U postgres -d real_estate_db -c "\copy (select * from submissions_salerequest where created_at > '2026-11-04') to '/backups/salerequests_after_restore.csv' csv header"
   ```
   Проверить, что в файлах нет тестовых строк, и вернуть нужные после шага 7.
2. **Страховочная копия текущего состояния:** `/usr/local/sbin/centreal-db-backup.sh`.
3. **Остановить запись в базу:** `$DC stop backend celery celery-beat frontend`.
4. **Восстановить:**
   ```bash
   $DC exec -T db pg_restore -U postgres -d real_estate_db --clean --if-exists --no-owner /backups/$NEW
   ```
5. **Миграции и запуск:** `$DC up -d` (backend применяет миграции при старте). Если
   дамп новее кода, сначала `git pull --ff-only`.
6. **Фото из нового источника без удаления существующих** (`--skip-old-files`: уже лежащее
   не перезаписывается и не удаляется). С компьютера:
   ```
   tar -C <папка media> -cf - . | ssh root@168.113.186.160 "cd /var/lib/docker/volumes/centreal_media/_data && tar -xf - --no-same-owner --skip-old-files"
   ```
   Проверить, что у каждой строки с фото есть файл (скрипт проверки: цикл по всем
   `FileField` через `manage.py shell`, как при первом восстановлении 2026-11-04).
7. **Заново обезвредить учётки:** в восстановленной базе вернулись старые хеши и права.
   Выполнить тот же скрипт, что после первого восстановления: суперадмин `i@bussinesw.ru`
   получает новый случайный пароль (в `/root/initial-credentials.txt`, 600), остальные
   суперпользователи и сотрудники теряют права, пароль риэлторов делается
   неиспользуемым, `daitama@yandex.ru` отключается.
8. **Вернуть выгруженные заявки** (если были) через CRM или `psql \copy ... from`.
9. **Проверить:** `curl -sk --resolve centreal.ru:443:168.113.186.160 https://centreal.ru/api/properties/`,
   `bash deploy/db-restore-test.sh`, число объектов в кабинете, главная и страница объекта.

## 9b. Режим «до переключения DNS» (тестовый TLS) — использовался до 2026-11-04

> Переключение выполнено 2026-11-04: `docker compose ... up -d caddy` без тестового файла,
> сертификаты Let's Encrypt для `centreal.ru` и `www.centreal.ru` получены с первой попытки
> (около 5 секунд после запуска). Раздел нужен только при повторном переезде.

Пока A-запись не указывает на сервер, Let's Encrypt не выдаст сертификат, а частые
попытки упираются в лимиты. Поэтому до переключения Caddy запускается с внутренним
сертификатом (`local_certs`) через файлы, которые лежат **только на сервере** и не в git
(`deploy/Caddyfile.predns`, `docker-compose.predns.yml`, оба в `.git/info/exclude`):

```bash
# запуск в тестовом режиме (так сервер работает до переключения)
docker compose -f docker-compose.prod.yml -f docker-compose.predns.yml --env-file deploy/.env.prod up -d
# проверка (браузер и curl видят самоподписанный сертификат, поэтому -k)
curl -sk --resolve centreal.ru:443:168.113.186.160 https://centreal.ru/api/properties/
```

**Переключение (после смены A-записи):** убрать тестовый файл и перезапустить только
Caddy с боевым `deploy/Caddyfile`:

```bash
docker compose -f docker-compose.prod.yml --env-file deploy/.env.prod up -d caddy
docker compose -f docker-compose.prod.yml --env-file deploy/.env.prod logs -f caddy   # ждать "certificate obtained successfully"
```

Caddy сам получит сертификаты для `centreal.ru` и `www.centreal.ru` (tls-alpn-01 / http-01),
пока запись `A` указывает на этот сервер. Пересборка frontend не нужна: адреса `https://centreal.ru`
вшиты в сборку с самого начала.

## 10. fail2ban (защита SSH) — бан НИКОГДА не блокирует сайт

На сервере работает fail2ban с одной тюрьмой `sshd`. Наши настройки лежат в
`deploy/fail2ban-centreal.local` → `/etc/fail2ban/jail.d/zz-centreal.local`:
бан только на **порт 22** (действие `iptables-ipset-proto6`, `port = ssh`),
`maxretry = 10` за 10 минут, бан на 10 минут, IP владельца в `ignoreip`.
Сайт (80/443) забаненному адресу остаётся доступен.

```bash
install -m 644 deploy/fail2ban-centreal.local /etc/fail2ban/jail.d/zz-centreal.local
fail2ban-client -t && systemctl restart fail2ban
fail2ban-client status sshd                 # кто забанен
fail2ban-client set sshd unbanip 1.2.3.4    # разбанить один адрес
iptables -S | grep f2b                      # правило должно содержать --dports 22
```

Если забанили вас самих и SSH недоступен — консоль в панели хостера (FirstVDS):
`fail2ban-client set sshd unbanip ВАШ_IP` (или `fail2ban-client unban --all`).

Снаружи забрать свежую копию базы на компьютер: `scripts\pull_db_backup.ps1`
(одна попытка, `BatchMode=yes`, `ConnectTimeout=10`, без повторов).

## 11. Кэширование в браузере (2026-10-26)

Проверено `curl -sI` с сервера (`--resolve centreal.ru:443:168.113.186.160`):

| Что | Cache-Control | Кто отдает |
| --- | --- | --- |
| `/media/*` фото | `public, max-age=31536000, immutable` (раньше не было, только ETag/Last-Modified) | Caddy `file_server` из тома `media` |
| `/media/imports/*` | `private, no-store` | Caddy |
| `/_next/static/*` | `public, max-age=31536000, immutable` (от Next.js, Caddy не трогает) | Next.js |
| HTML-страницы | оставлено как есть (`no-store` / `s-maxage=60`) | Next.js |
| `/api/*` JSON | без заголовков кэша, не менять (CRM и личные данные) | Django |

Почему `immutable` безопасен для `/media/`: все 15 полей загрузки используют `UniqueUploadTo`
(ключ `<папка>/<год>/<месяц>/<uuid4>.<расширение>`), хранилище не перезаписывает файлы
(`file_overwrite: False`), производные (thumb/medium/large) при пересоздании получают НОВЫЙ ключ.
Единственная команда, пишущая в существующие ключи, `migrate_media_to_r2`, копирует те же
байты. Поэтому по одному URL содержимое не меняется. Заголовок ставится только если файл
существует (`file {path}` в Caddyfile), чтобы 404 не закэшировался на год.

Сжатие (`encode zstd gzip`) уже включено: HTML, JSON, CSS, JS, SVG сжимаются, JPEG нет
(Caddy не сжимает уже сжатые типы).

### Применить изменение Caddyfile без простоя

```
cd /opt/centreal
DC="docker compose -f docker-compose.prod.yml --env-file deploy/.env.prod"
$DC exec -T caddy cat /etc/caddy/Caddyfile > /root/Caddyfile.prev      # копия для отката
git pull --ff-only
# git заменяет файл целиком, а bind-mount одного файла держит СТАРЫЙ inode:
# поэтому новый файл кладем в контейнер явно, проверяем и перезагружаем.
$DC exec -T caddy sh -c 'cat > /tmp/Caddyfile' < deploy/Caddyfile
$DC exec -T caddy caddy validate --config /tmp/Caddyfile --adapter caddyfile
$DC exec -T caddy caddy reload --config /tmp/Caddyfile --adapter caddyfile
```

Откат: тот же путь с `/root/Caddyfile.prev` вместо нового файла. После `docker compose up -d caddy`
(пересоздание контейнера) Caddy читает уже актуальный `deploy/Caddyfile`.

## 12. Тайлы карты через наш сервер (2026-10-27)

Зачем: из части российских сетей `tile.openstreetmap.org` не открывается совсем (обрыв TLS),
и у посетителя без VPN карта была серой, с маркерами. Сам сервер до OSM доходит
(`curl` с сервера: 200, ~0,3 с). Поэтому браузер берет тайлы с нашего домена:
`https://centreal.ru/tiles/{z}/{x}/{y}.png`.

Путь запроса: браузер → Caddy (`handle /tiles/*` в `deploy/Caddyfile`: только GET/HEAD и
`/tiles/<z 0-19>/<x>/<y>.png`, все остальное 404; Cookie и Authorization вырезаются) →
сервис `tiles` (nginx, `deploy/tiles/default.conf.template`, портов не публикует) →
`tile.openstreetmap.org`.

- **В OSM уходят только** `Host`, `User-Agent` (`Centreal/1.0 (...; contact: <NOMINATIM_CONTACT_EMAIL>)`),
  `Referer: https://centreal.ru/` и `Accept`. IP посетителя, его куки и браузерный UA в OSM не уходят.
- **Кэш на диске:** том `centreal_tiles_cache` (`/var/cache/nginx/tiles`), потолок **1 ГБ**
  (`max_size=1g`, nginx сам вытесняет старое), неиспользуемые тайлы удаляются через 30 дней.
  Тайл хранится 7 дней; кэшируется только ответ 200, ошибки OSM не кэшируются.
- **Браузеру:** `Cache-Control: public, max-age=604800` для тайла, `no-store` для ошибки.
  Заголовок `X-Tile-Cache: HIT|MISS|...` показывает, откуда тайл.
- **Лимит:** 20 запросов/с с одного IP, всплеск до 200, сверх этого 429. Ключ лимита
  `X-Forwarded-For`, который ставит сам Caddy (подделать снаружи нельзя).
- **Атрибуция обязательна:** на каждой карте «© OpenStreetMap contributors» со ссылкой
  на https://www.openstreetmap.org/copyright. Не убирать: тайлы по-прежнему от OSM.
- **Запасной вариант во фронтенде:** если наш `/tiles/...` вернул ошибку, Leaflet один раз
  пробует этот тайл напрямую с OSM (`OSM_TILE_EVENT_HANDLERS`), без повторов.

Проверить:

```
curl -sI --resolve centreal.ru:443:168.113.186.160 https://centreal.ru/tiles/10/618/357.png | grep -iE "HTTP|x-tile-cache|cache-control"
$DC logs --tail=20 tiles      # строки вида "... 200 32743 cache=HIT up=- 0.000s"
$DC exec -T tiles du -sh /var/cache/nginx/tiles </dev/null
```

Изменить конфиг nginx: правка `deploy/tiles/default.conf.template`, затем `git pull --ff-only`
и `$DC up -d tiles` (шаблон читается только при старте контейнера; на сайт это влияет
секунды, пока nginx перезапускается, остальное работает).

**Очистить кэш** (например, если закэшировалось что-то не то). Том НЕ удалять
(`docker volume rm` / `prune` / `down -v` запрещены, §8), чистить содержимое:

```
$DC exec -T tiles sh -c 'rm -rf /var/cache/nginx/tiles/*' </dev/null
$DC restart tiles
```

Отключить прокси (вернуть прямые тайлы OSM): `OSM_TILE_URL` в
`frontend/src/components/address/addressMapConstants.ts` → прямой URL, пересобрать `frontend`.

⚠ Пересобирать только frontend надо с `--no-deps`: `$DC up -d --build --no-deps frontend`.
Без него `--build` пересобирает и зависимость `backend` и пересоздает его контейнер
(2026-10-27: так backend перезапустился на несколько секунд, хотя код не менялся).

## 13. HTTP/3 выключен (2026-11-04); основная причина проблем с фото, аватаром и картой — фильтрация провайдера

**Симптомы после переезда на Vultr:** на карточках нет фото, аватар грузится очень долго,
на карте нет тайлов. Данные при этом целы `[measured]`: все 44 ссылки на файлы фото есть
на диске, Caddy отдает их за 7 мс, тайловый прокси отвечает 200, OSM с сервера доступен.

**Причина `[measured]` по логу Caddy:** посетитель из России (Ростелеком) получил фото по
HTTP/3 (QUIC) обрывками: `photo_2_medium.jpg` (57 172 Б) отправлено 6 397 Б за 5,9 с и
14 636 Б за 11,7 с; `photo_11_medium.jpg` (237 897 Б): 512 Б и 15 037 Б; `photo_16_medium.jpg`
(142 877 Б): 512 Б и 7 574 Б. Те же файлы по HTTP/2 (TCP) приходили целиком (142 877 Б за
60 мс). Браузеры переходят на HTTP/3 по заголовку `alt-svc: h3=":443"; ma=2592000` и держат
его 30 дней. Старый сервер стоял в России, поэтому проблемы не было. С рабочего ПК (через
туннель Happ, поэтому как чистый замер провайдера не годится) по TCP большие файлы тоже
замерзали около 21,5 КБ: возможно, это ограничение на соединения до зарубежного хостинга.

**Решение (вариант 1 из диагностики):**

- `deploy/Caddyfile`: глобально `servers { protocols h1 h2 }` (Caddy не слушает UDP 443 и не
  шлет `Alt-Svc`) и `header Alt-Svc "clear"`, чтобы браузеры забыли закэшированный `h3`.
- `docker-compose.prod.yml`: убран порт `443:443/udp`.
- ufw: правило `443/udp` удалено (`ufw delete allow 443/udp`).
- Не включать HTTP/3 обратно, не проверив с российского провайдера.

**Если после этого фото и карта у кого-то все равно не грузятся**, значит режется и TCP до
зарубежного IP. Тогда это не лечится настройкой сервера: нужен российский хостинг либо
российский входной узел или CDN (см. отчет по диагностике 2026-11-04).

Проверка:

```bash
curl -sI --resolve centreal.ru:443:168.113.186.160 https://centreal.ru/ | grep -i alt-svc   # пусто или "clear"
ss -ulnp | grep ':443'                                                                    # пусто
docker compose -f docker-compose.prod.yml --env-file deploy/.env.prod logs --since 10m caddy | grep http.log.access
```

В записях доступа `size` для `/media/` должен совпадать с размером файла, а `proto` быть
`HTTP/1.1` или `HTTP/2.0`, не `HTTP/3.0`.

### Уточнение (2026-11-04, позже): HTTP/3 был не главной причиной

Выключение HTTP/3 проблему **не решило**. Ранее я судил о доставке по журналу Caddy, но `size`
и `duration` в нем показывают только запись в буфер ядра, поэтому «целиком за 77 мс» ничего не
доказывало. Правильная проверка: `nsenter -t $(docker inspect -f '{{.State.Pid}}' centreal-caddy-1) -n ss -tin`
(обычный `ss` на хосте не видит порты, опубликованные Docker) и поля `bytes_acked`, `Send-Q`, `backoff`.

Замеры 2026-11-04 `[measured]`:

- Сервер исправен: MTU хоста и всех мостов Docker 1500, ICMP (типы 3, 8, 11, 12) разрешены,
  `ping -M do -s 1472` проходит до 8.8.8.8, 1.1.1.1 и 77.88.8.8, у здоровых клиентов нет ретрансмитов.
- Домашний канал владельца (Ростелеком, IP 85.174.197.201, это и есть рабочий ПК) замерзает после
  ~22-29 КБ: соединения в состоянии `cwnd:1`, `rto:120000`, `bytes_acked` встал на 28 814 у пяти
  разных соединений. `tcp_mtu_probing=1` уменьшил MSS замерзших соединений до 1024, 256 и 128
  байт, и ни один лишний байт не был подтвержден: это не MTU и не PMTUD (параметр возвращен,
  MSS-clamp и MTU не менялись).
- Контроль по тому же прямому каналу: официальный тестовый файл самого Vultr (Франкфурт) замерз на
  15 956 Б; Linode (Франкфурт), Hetzner и DigitalOcean не подключились; Cloudflare (1 МБ за 1,4 с),
  cdnjs, unpkg, jsDelivr, OVH (10 МБ за 2,7 с), Selectel и Яндекс (40-100 МБ) скачались целиком.

Вывод: провайдер режет трафик от некоторых зарубежных хостингов (Vultr в их числе). Серверными
настройками это не лечится. Остаются: российский хостинг, российский входной узел или CDN,
Cloudflare перед сайтом, либо другой зарубежный провайдер (OVH пропускался). Перед любым
переездом проверить кандидата большим файлом с реального канала владельца.

## 14. Переезд на FirstVDS (Москва), 2026-11-04

Причина переезда: §13 (зарубежный хостинг режется российскими провайдерами). Сервер:
FirstVDS (fvds.ru), `daitama.fvds.ru`, IP `168.113.186.160`, Ubuntu 24.04.5, 2 vCPU / 4 ГБ /
60 ГБ NVMe. Сделано ровно как для Vultr (§1-§12), плюс то, что специфично для этого хостера.

**Панель ispmanager 6 lite (поставлена провайдером) удалена целиком.** Она держала порты 21,
25, 53, 80, 110, 143, 465, 587, 993, 995, 1500, 1501, 3306, 8080 и конфликтовала бы с Caddy.
Снесено 141 пакет (ispmanager, coremanager, nginx, apache2, PHP 5.6/7.4/8.x, exim4, dovecot,
bind9, MySQL, proftpd, roundcube, phpMyAdmin, awstats, opendkim). Нюансы:

- Панель сама восстанавливает пакеты: ее задание `pkgupgrade.sh coremanager` переустанавливало
  MySQL во время очистки. Сначала убить `ispmgr-*.scope` и процессы `pkgupgrade.sh` / `mgr5`, потом
  удалять пакеты. `postrm` пакетов панели читает файлы из `/usr/local/mgr5`, поэтому при ошибках
  удалить эти скрипты в `/var/lib/dpkg/info/` и вызвать `dpkg --purge --force-all`.
- Не запускать `apt autoremove`: он считает `fail2ban` лишним (тот был зависимостью панели).
  `fail2ban`, `ufw`, `git`, `curl`, `bind9-dnsutils` помечены `apt-mark manual`.
- Убрать хвосты: crontab root (17 заданий `mgr5`), `/etc/network/if-up.d/ispmgrfw` (поднимал бы
  firewall панели при каждом подъеме сети), репозитории `download.ispmanager.com` и ключ
  подписи, цепочки iptables `ispmgr_*`, `/root/ISPmanager-final.txt` (доступ к панели, был
  читаем всеми) и `/root/.my.cnf` (пароль MySQL root).
- Из `authorized_keys` удален ключ поддержки провайдера `supportAccessKey`, остался ключ
  владельца `balas@DESKTOP-5KB2LCM`. Вход по паролю отключен (`00-centreal.conf`).
- У образа выключен `ufw.service`: после перезагрузки сервер поднялся бы без firewall.
  `ufw --force enable` этого не исправляет, нужен `systemctl enable --now ufw`.
- Часовой пояс образа МСК, переведен на UTC (cron в этом файле указан в UTC).
- Пакеты Ubuntu идут с зеркала провайдера `mirror.hoztnode.net` по HTTP (подписи apt проверяются).

**Telegram из России.** С московского сервера `api.telegram.org` по адресу из DNS
(149.154.166.110) недоступен (таймаут), а `149.154.167.220` отвечает (HTTP 302 за 0,14 с,
валидный TLS; с Vultr тоже работает). Поэтому:

- `docker-compose.prod.yml`: `extra_hosts: "api.telegram.org:149.154.167.220"` у `backend`,
  `celery`, `celery-beat` (из-за этого в коде ничего не менялось);
- на хосте строка `149.154.167.220 api.telegram.org` в `/etc/hosts`: ее использует
  `db-backup.sh` для уведомления об ошибке.
- ⚠ **С московского сервера Telegram доступен лишь частично и нестабильно** (измерения 2026-11-04):
  в 08:20-08:23 UTC все попытки подряд провалились, в 08:31-08:40 прошли 6 из 10 (0,14-0,21 с в
  удачных случаях, в неудачных соединение не устанавливается и обрывается через 10 с), а накануне в
  23:07 UTC работало все. Рукопожатие с другим именем на том же `149.154.167.220` проходит, поэтому
  фильтр, похоже, смотрит на имя сервера в TLS, но ведет себя по-разному в разное время. Привязка IP
  помогает только пока этот адрес доступен (публичные резолверы выдают худший 149.154.166.110).
  Решение владельца: **без запасной почты, без нового почтового ящика и без прокси за рубежом**,
  только более терпеливые повторы (§15). Заявки сохраняются всегда (список в CRM и колокольчик).
- Проверка: `curl --resolve api.telegram.org:443:149.154.167.220 https://api.telegram.org/` (код 302,
  если фильтр снят).

**Репозиторий и деплой.** Голый репозиторий `/opt/centreal.git`, remote `ru`
(`root@168.113.186.160:/opt/centreal.git`). Деплой: `git push ru design-system-audit`, на
сервере `cd /opt/centreal && git pull --ff-only && dc up -d --build`. В `main` не вливать.

**Перенос данных (повторяемая процедура).** С работающего сервера-источника:

```bash
# БД: дамп потоком, на источнике файлы не создаются
ssh <источник> 'docker exec centreal-db-1 pg_dump -U postgres -Fc real_estate_db' > dump
# контрольная сумма и счетчики таблиц сверить на обеих сторонах, затем на новом сервере:
dc stop backend celery celery-beat frontend
dc exec -T db pg_restore -U postgres -d real_estate_db --clean --if-exists --no-owner /backups/<dump>
# фото: tar в формате pax (кириллица в именах), сверка манифеста SHA-256 по обеим сторонам
ssh <источник> 'cd /var/lib/docker/volumes/centreal_media/_data && tar --format=pax --pax-option=hdrcharset=UTF-8 -cf - .'   | ssh <новый> 'cd /var/lib/docker/volumes/centreal_media/_data && tar -xf - --no-same-owner --skip-old-files'
```

Сравнение «данные совпадают» делать по `pg_dump -Fp --no-owner` без строк `setval` и без строки
`estrict` (это случайный токен каждого дампа и счетчики последовательностей, они у серверов
различаются из-за тестовых заявок). 2026-11-04 перед переключением DNS данные на Vultr и на новом
сервере совпали полностью (3 объекта, 3 пользователя, 7 заявок, 487 файлов, манифест SHA-256
идентичен), поэтому повторное восстановление не понадобилось.

**Внешняя копия на ПК.** `scripts\pull_db_backup.ps1` тянет с `168.113.186.160`, SSH идет через
адаптер Ethernet напрямую (`-o BindAddress=<IP Ethernet>`). Старые дампы Vultr и рабочего стола
лежат рядом под именами, не попадающими под ротацию (`vultr-*.dump`, `*-desktop.dump`).

**Переключение DNS и выпуск сертификатов (2026-11-04).** Зона REG.RU переиздана в 06:12 UTC,
через несколько часов после правки друга: опрос `ns1`/`ns2` каждые 5 минут в течение 2 часов
показывал старый адрес, а при повторной проверке в 08:18 UTC `ns1`, `ns2`, 8.8.8.8, 1.1.1.1 и
77.88.8.8 вернули `168.113.186.160` (TTL в ответе 86400, а не 300). Порядок: проверить `dig @ns1.reg.ru`
и `@ns2.reg.ru`, сверить данные с Vultr (счетчики и хеш содержимого дампа без `setval` и `estrict`,
манифест медиа), затем `docker compose -f docker-compose.prod.yml --env-file deploy/.env.prod up -d caddy`
(без `docker-compose.predns.yml`). Let's Encrypt выдал оба сертификата с первой попытки за ~9 секунд
(`centreal.ru`, `www.centreal.ru`, издатель YE2, до 2027-02-02).

Проверка без `-k`, с реальным DNS: `/`, `/catalog`, `/articles`, `/api/properties/`, `/admin/login/`,
страницы объектов, тайл: 200; фото целиком (57 172, 142 877, 237 897 Б, аватар 16 296 Б, PNG 2 099 739 Б,
размеры совпали с файлами на диске); `www` 301, `http` 308, `http://IP` 301; `alt-svc: clear`; UDP 443
не слушается; HSTS не включен (решение владельца). С домашнего канала владельца (Ростелеком, прямое
подключение и через туннель) фото 237 897 Б приходит целиком, с Vultr оно замерзало на ~21 КБ.
Тестовая заявка №176 создана через публичный сайт и удалена ровно по id (заявок снова 7, max id 13).

## 15. Уведомления о заявках в Telegram: повторы и журнал (2026-11-04)

Задача `send_lead_telegram_notification` (`backend/leads/tasks.py`) делает до **8 попыток**
(`max_retries=7`) с таймаутом 10 с на каждую. Паузы между попытками растут вдвое и ограничены
сверху: **15, 30, 60, 120, 210, 210, 210 секунд**. В худшем случае это около **15-16 минут**
(14 мин 15 с пауз плюс до 80 с таймаутов). Повторяются сетевые ошибки, таймауты, ответы HTTP 5xx и
429. Не повторяются другие ответы 4xx (неверный токен или чат) и непредвиденные ошибки: повтор не
поможет. Значения лежат в константах модуля (`_TELEGRAM_MAX_RETRIES`, `_RETRY_BASE_SECONDS`,
`_RETRY_CAP_SECONDS`, `_TELEGRAM_TIMEOUT`) и проверяются тестами.

Сохранение заявки от Telegram не зависит: представление только ставит задачу в очередь после
коммита (`enqueue_lead_telegram_notification`). Если Redis недоступен, ошибка проглатывается, заявка
сохраняется, ответ посетителю 201.

**Что искать в журнале.** Если все попытки исчерпаны, пишется одна строка уровня ERROR:

```bash
cd /opt/centreal
dc logs --since 24h celery | grep TELEGRAM_NOTIFICATION_FAILED
# TELEGRAM_NOTIFICATION_FAILED lead_id=<id> reason=<причина> attempts=<n> detail=<текст> (the lead itself is saved ...)
```

Причины (`reason`): `retries_exhausted` (за 15 минут Telegram так и не ответил), `permanent_http_<код>`
(например, `permanent_http_401` при неверном токене), `unexpected_error`. Строка
`TELEGRAM_NOTIFICATION_ENQUEUE_FAILED` означает, что задачу не удалось поставить в очередь
(недоступен Redis). Промежуточные неудачи пишутся как WARNING `Telegram send failed ... (attempt n/8 ...)`,
успех как INFO `... sent for lead_id=<id> (attempt n/8)`. Токен бота в журналы не попадает.

Ограничения: если Telegram принял сообщение, а ответ потерялся, повтор отправит дубль; повторы лежат
в Redis без сохранения на диск, поэтому перезапуск Redis их теряет (перезапуск только celery их
не теряет); заявка, по которой уведомление так и не ушло, видна только в CRM. **Уведомление о сбое
бэкапа** (`deploy/db-backup.sh`) этот код не использует: это один `curl` без повторов.

Тесты (без сети): `backend/leads/tests_telegram_retry.py`, 20 тестов; запуск
`python manage.py test leads.tests_telegram_retry` из каталога `backend` (на этом ПК виртуальное
окружение в `%LOCALAPPDATA%\Centreal\venv`).
