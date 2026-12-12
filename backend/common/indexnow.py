"""
IndexNow: tell Yandex and Bing that a public URL changed (2026-11-15).

Flow: a post_save / post_delete receiver (common/indexnow_signals.py) calls
`notify_paths(["/catalog/<slug>"])` → after the DB commit, ONE Celery task per
change is queued with a short countdown → the task POSTs the URL batch to every
endpoint in settings.INDEXNOW_ENDPOINTS.

Rules (docs/claude/seo.md → IndexNow):
- Never blocks or breaks a save. Every failure is logged and swallowed: a dead
  broker, a filtered endpoint, a 4xx. A save inside the CRM must not care.
- Debounced per URL: while a submission for a URL is pending (DEBOUNCE_SECONDS),
  further saves of the same object are dropped, so saving a listing with ten
  photo uploads sends one notification, after the burst.
- Off unless INDEXNOW_KEY is set AND the process is deployed (or
  INDEXNOW_FORCE_ENABLE is set, for a manual check). Tests and local dev send
  nothing.
- The key file is served by Caddy at https://<host>/<key>.txt (deploy/Caddyfile),
  from the same INDEXNOW_KEY in deploy/.env.prod.
- The deprecated Google sitemap ping is NOT implemented, on purpose.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
import urllib.error
import urllib.request
from typing import Iterable
from urllib.parse import urlsplit

from django.conf import settings
from django.core.cache import cache
from django.db import transaction

logger = logging.getLogger(__name__)

DEBOUNCE_SECONDS = 60
REQUEST_TIMEOUT_SECONDS = 10
MAX_URLS_PER_REQUEST = 10_000  # protocol limit
_KEY_RE = re.compile(r"^[A-Za-z0-9-]{8,128}$")
_PENDING_KEY = "indexnow:pending:{}"


def indexnow_key() -> str:
    key = (getattr(settings, "INDEXNOW_KEY", "") or "").strip()
    return key if _KEY_RE.match(key) else ""


def is_enabled() -> bool:
    if not indexnow_key():
        return False
    return bool(
        getattr(settings, "IS_DEPLOYED", False)
        or getattr(settings, "INDEXNOW_FORCE_ENABLE", False)
    )


def absolute_url(path: str) -> str:
    base = settings.SITE_URL.rstrip("/")
    return f"{base}/{path.lstrip('/')}"


def _pending_cache_key(url: str) -> str:
    return _PENDING_KEY.format(hashlib.sha256(url.encode("utf-8")).hexdigest()[:32])


def notify_paths(paths: Iterable[str]) -> list[str]:
    """
    Queue IndexNow submission for site paths. Returns the URLs actually queued
    (empty when disabled or all debounced). Never raises.
    """
    if not is_enabled():
        return []
    try:
        urls = [absolute_url(p) for p in dict.fromkeys(p for p in paths if p)]
        if urls:
            # Debounce AFTER commit: a rolled-back save must not hold the key.
            transaction.on_commit(lambda: _debounce_and_enqueue(urls))
        return urls
    except Exception:  # noqa: BLE001 - a notification must never break a save
        logger.exception("INDEXNOW_QUEUE_FAILED paths=%s", list(paths))
        return []


def _debounce_and_enqueue(urls: list[str]) -> None:
    try:
        # cache.add is atomic on Redis: only the first save in the window wins.
        fresh = [u for u in urls if cache.add(_pending_cache_key(u), 1, timeout=DEBOUNCE_SECONDS)]
    except Exception:  # noqa: BLE001
        logger.exception("INDEXNOW_QUEUE_FAILED urls=%s", urls)
        return
    if fresh:
        _enqueue(fresh)


def _enqueue(urls: list[str]) -> None:
    from common.tasks import submit_indexnow_urls

    try:
        submit_indexnow_urls.apply_async(args=[urls], countdown=DEBOUNCE_SECONDS)
    except Exception:  # noqa: BLE001 - dead broker
        logger.error("INDEXNOW_ENQUEUE_FAILED urls=%s", urls)


def build_payload(urls: list[str]) -> dict:
    key = indexnow_key()
    host = urlsplit(settings.SITE_URL).hostname or ""
    return {
        "host": host,
        "key": key,
        "keyLocation": absolute_url(f"{key}.txt"),
        "urlList": urls[:MAX_URLS_PER_REQUEST],
    }


def submit(urls: list[str]) -> dict[str, str]:
    """POST one batch to every endpoint. Returns {endpoint: outcome}; never raises."""
    outcomes: dict[str, str] = {}
    if not urls or not indexnow_key():
        return outcomes
    body = json.dumps(build_payload(urls)).encode("utf-8")
    for endpoint in getattr(settings, "INDEXNOW_ENDPOINTS", []):
        req = urllib.request.Request(
            endpoint,
            data=body,
            method="POST",
            headers={"Content-Type": "application/json; charset=utf-8"},
        )
        try:
            with urllib.request.urlopen(req, timeout=REQUEST_TIMEOUT_SECONDS) as resp:
                outcomes[endpoint] = f"http_{resp.status}"
        except urllib.error.HTTPError as exc:
            outcomes[endpoint] = f"http_{exc.code}"
        except Exception as exc:  # noqa: BLE001 - network, DNS, timeout, TLS
            outcomes[endpoint] = f"error_{type(exc).__name__}"
    ok = all(v in ("http_200", "http_202") for v in outcomes.values())
    log = logger.info if ok else logger.warning
    log("INDEXNOW_SUBMIT urls=%d outcomes=%s", len(urls), outcomes)
    return outcomes
