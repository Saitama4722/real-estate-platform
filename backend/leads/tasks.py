"""
Celery tasks for the leads app.

Currently: send a Telegram notification when a new public-form lead is created.

Retry policy (2026-11-04): from the Moscow production server Telegram is reachable
only intermittently (measured: ~60 % of connections succeed, the rest are 10 s
timeouts), so a transient failure is retried with exponential backoff for about
15 minutes (8 attempts), and a notification that still cannot be delivered is
logged as one greppable ERROR line:

    TELEGRAM_NOTIFICATION_FAILED lead_id=<id> reason=<why> attempts=<n> ...

Saving a lead never depends on any of this: the view only enqueues the task after
the transaction commits, and enqueue_lead_telegram_notification() swallows broker
errors.
"""

from __future__ import annotations

import json
import logging
import urllib.error
import urllib.request
from zoneinfo import ZoneInfo

from celery import shared_task
from django.conf import settings

from leads.models import Lead

logger = logging.getLogger(__name__)

_TELEGRAM_API = "https://api.telegram.org/bot{token}/sendMessage"
_TELEGRAM_TIMEOUT = 10  # seconds per attempt
_MOSCOW_TZ = ZoneInfo("Europe/Moscow")

#: 8 attempts in total. Waits between them: 15, 30, 60, 120, 210, 210, 210 s
#: (= 14 min 15 s) plus up to 8 x 10 s of timeouts, i.e. ~15-16 minutes.
_TELEGRAM_MAX_RETRIES = 7
_RETRY_BASE_SECONDS = 15
_RETRY_CAP_SECONDS = 210

#: Greppable marker of a notification that will never be delivered.
FAILURE_MARKER = "TELEGRAM_NOTIFICATION_FAILED"
ENQUEUE_FAILURE_MARKER = "TELEGRAM_NOTIFICATION_ENQUEUE_FAILED"


def telegram_retry_delay(retries_done: int) -> int:
    """Seconds to wait before the next attempt, after `retries_done` retries."""
    return min(_RETRY_BASE_SECONDS * (2**retries_done), _RETRY_CAP_SECONDS)


def _build_message(lead: Lead) -> str:
    """
    Plain-text notification body (no parse_mode, so client input cannot break
    formatting), matching the reference landing project's template.
    """
    name = (lead.client_name or "").strip() or "—"
    phone = (lead.client_phone or "").strip() or "—"
    message = (lead.client_message or "").strip() or "—"
    source = lead.get_source_display()

    page = "—"
    prop = lead.property  # nullable FK (on_delete=SET_NULL)
    if prop is not None and getattr(prop, "slug", None):
        page = f"{settings.SITE_URL}/catalog/{prop.slug}"

    # created_at is timezone-aware (USE_TZ); render in Moscow time as ДД.ММ.ГГГГ ЧЧ:ММ.
    time_str = lead.created_at.astimezone(_MOSCOW_TZ).strftime("%d.%m.%Y %H:%M")

    return "\n".join(
        [
            "Новая заявка с сайта",
            "",
            f"Имя:        {name}",
            f"Телефон:    {phone}",
            f"Сообщение:  {message}",
            f"Источник:   {source}",
            f"Страница:   {page}",
            f"Время:      {time_str} МСК",
        ]
    )


def _scrub(text: str) -> str:
    """Never let the bot token reach a log line (it is part of the request URL)."""
    token = getattr(settings, "TELEGRAM_BOT_TOKEN", "") or ""
    return text.replace(token, "***") if token else text


def _log_final_failure(lead_id: int, reason: str, attempts: int, detail: str) -> None:
    # One line, one stable prefix: `docker compose logs celery | grep TELEGRAM_NOTIFICATION_FAILED`.
    detail = _scrub(detail)
    logger.error(
        "%s lead_id=%s reason=%s attempts=%d detail=%s "
        "(the lead itself is saved and visible in the CRM)",
        FAILURE_MARKER,
        lead_id,
        reason,
        attempts,
        detail,
    )


def _retry_or_give_up(task, lead_id: int, exc: Exception, detail: str) -> None:
    """
    Schedule the next attempt, or, when the budget is spent, log the final
    failure and return (the task then ends normally, nothing is raised).
    """
    done = task.request.retries
    attempt = done + 1
    total = task.max_retries + 1
    if done >= task.max_retries:
        _log_final_failure(lead_id, "retries_exhausted", attempt, detail)
        return
    delay = telegram_retry_delay(done)
    logger.warning(
        "Telegram send failed for lead_id=%s (attempt %d/%d: %s); retry in %d s",
        lead_id,
        attempt,
        total,
        _scrub(detail),
        delay,
    )
    raise task.retry(exc=exc, countdown=delay)


@shared_task(bind=True, max_retries=_TELEGRAM_MAX_RETRIES)
def send_lead_telegram_notification(self, lead_id: int) -> None:
    """
    Notify the Telegram group about a newly created lead.

    A failed send must never affect lead creation or anything else: every error
    is logged and swallowed. Transient failures (network errors, timeouts, HTTP
    5xx and 429) are retried with the schedule above; permanent ones (other 4xx:
    bad token or chat) and unexpected errors are not, but are flagged with
    FAILURE_MARKER.
    """
    if not getattr(settings, "LEADS_NOTIFICATIONS_ENABLED", True):
        logger.info(
            "send_lead_telegram_notification: notifications disabled, "
            "skip lead_id=%s",
            lead_id,
        )
        return

    token = settings.TELEGRAM_BOT_TOKEN
    chat_id = settings.TELEGRAM_CHAT_ID
    if not token or not chat_id:
        logger.warning(
            "send_lead_telegram_notification: TELEGRAM_BOT_TOKEN / "
            "TELEGRAM_CHAT_ID not configured, skip lead_id=%s",
            lead_id,
        )
        return

    lead = (
        Lead.objects.select_related("property")
        .filter(pk=lead_id)
        .first()
    )
    if lead is None:
        logger.warning(
            "send_lead_telegram_notification: lead id=%s not found", lead_id
        )
        return

    text = _build_message(lead)
    payload = json.dumps({"chat_id": chat_id, "text": text}).encode("utf-8")
    req = urllib.request.Request(
        _TELEGRAM_API.format(token=token),
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    attempt = self.request.retries + 1
    total = self.max_retries + 1

    try:
        with urllib.request.urlopen(req, timeout=_TELEGRAM_TIMEOUT) as resp:
            if resp.status >= 300:
                body = resp.read().decode("utf-8", errors="replace")
                _log_final_failure(
                    lead_id,
                    "permanent_http_%d" % resp.status,
                    attempt,
                    body[:300],
                )
                return
    except urllib.error.HTTPError as exc:
        body = ""
        try:
            body = exc.read().decode("utf-8", errors="replace")
        except Exception:
            pass
        detail = "HTTP %s %s" % (exc.code, body[:300])
        if exc.code >= 500 or exc.code == 429:
            _retry_or_give_up(self, lead_id, exc, detail)
            return
        # 4xx other than 429 (bad token / chat / payload): retrying cannot help.
        _log_final_failure(lead_id, "permanent_http_%d" % exc.code, attempt, detail)
        return
    except (urllib.error.URLError, TimeoutError) as exc:
        _retry_or_give_up(self, lead_id, exc, repr(exc)[:200])
        return
    except Exception as exc:
        # Any unexpected error: log and swallow, never propagate.
        logger.exception(
            "Telegram send unexpected error for lead_id=%s", lead_id
        )
        _log_final_failure(lead_id, "unexpected_error", attempt, repr(exc)[:200])
        return

    logger.info(
        "Telegram lead notification sent for lead_id=%s (attempt %d/%d)",
        lead_id,
        attempt,
        total,
    )


def enqueue_lead_telegram_notification(lead_id: int) -> None:
    """
    Queue the notification; never raises. Used from transaction.on_commit in the
    public lead view, so a dead broker (Redis) cannot turn an already saved lead
    into a 500 response.
    """
    try:
        send_lead_telegram_notification.delay(lead_id)
    except Exception:
        logger.exception(
            "%s lead_id=%s (broker unreachable; the lead is saved, no "
            "Telegram message will be sent for it)",
            ENQUEUE_FAILURE_MARKER,
            lead_id,
        )
