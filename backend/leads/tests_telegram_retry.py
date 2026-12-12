"""
Retry policy of the Telegram lead notification (leads.tasks).

Why this exists: from the Moscow server Telegram is reachable only intermittently
(measured 2026-11-04: ~60 % of connections succeed, failures are 10 s timeouts).
The task therefore keeps trying for ~15 minutes with exponential backoff, logs a
greppable ERROR line when it finally gives up, and never affects lead creation.

No network is used: urllib.request.urlopen and Task.retry are mocked.
"""

from __future__ import annotations

import io
import urllib.error
from unittest import mock

from celery.exceptions import Retry
from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from leads import tasks
from leads.models import Lead

TASK = tasks.send_lead_telegram_notification
SECRET = "123456789:SECRET-TOKEN-MUST-NEVER-BE-LOGGED"
TG = override_settings(
    TELEGRAM_BOT_TOKEN=SECRET,
    TELEGRAM_CHAT_ID="-100500",
    LEADS_NOTIFICATIONS_ENABLED=True,
)


class _Resp:
    """Minimal urlopen() result usable as a context manager."""

    def __init__(self, status: int = 200, body: bytes = b'{"ok": true}'):
        self.status = status
        self._body = body

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def read(self):
        return self._body


def _http_error(code: int) -> urllib.error.HTTPError:
    return urllib.error.HTTPError(
        "https://api.telegram.org/bot.../sendMessage",
        code,
        "err",
        {},
        io.BytesIO(b'{"ok": false, "description": "x"}'),
    )


class RetryPolicyTests(TestCase):
    def test_schedule_is_exponential_and_capped(self):
        self.assertEqual(
            [tasks.telegram_retry_delay(n) for n in range(7)],
            [15, 30, 60, 120, 210, 210, 210],
        )

    def test_eight_attempts_cover_about_fifteen_minutes(self):
        self.assertEqual(TASK.max_retries, 7)
        attempts = TASK.max_retries + 1
        waits = sum(tasks.telegram_retry_delay(n) for n in range(TASK.max_retries))
        worst_case = waits + attempts * tasks._TELEGRAM_TIMEOUT
        self.assertGreaterEqual(worst_case, 14 * 60)
        self.assertLessEqual(worst_case, 17 * 60)

    def test_timeout_per_attempt_is_ten_seconds(self):
        self.assertEqual(tasks._TELEGRAM_TIMEOUT, 10)


@TG
class TaskBehaviourTests(TestCase):
    def setUp(self):
        self.lead = Lead.objects.create(
            client_name="Иван", client_phone="+79991234567", client_message="Вопрос"
        )

    def _run(self, *, retries: int, urlopen):
        """Run one attempt as if it were retry number `retries`; return (retry mock, logs)."""
        TASK.push_request(retries=retries)
        try:
            with mock.patch.object(TASK, "retry", side_effect=Retry()) as retry_mock, \
                    mock.patch("leads.tasks.urllib.request.urlopen", urlopen), \
                    self.assertLogs("leads.tasks", level="DEBUG") as logs:
                try:
                    TASK.run(self.lead.pk)
                    raised = None
                except Retry as exc:
                    raised = exc
        finally:
            TASK.pop_request()
        return retry_mock, "\n".join(logs.output), raised

    # --- success -----------------------------------------------------------
    def test_first_attempt_success_does_not_retry(self):
        retry, logs, raised = self._run(retries=0, urlopen=mock.Mock(return_value=_Resp()))
        retry.assert_not_called()
        self.assertIsNone(raised)
        self.assertIn("sent for lead_id=%s" % self.lead.pk, logs)
        self.assertNotIn("TELEGRAM_NOTIFICATION_FAILED", logs)

    def test_success_after_earlier_failures_reports_attempt_number(self):
        _, logs, _ = self._run(retries=3, urlopen=mock.Mock(return_value=_Resp()))
        self.assertIn("attempt 4/8", logs)

    # --- transient failures are retried with the exact backoff -------------
    def test_network_error_retries_with_scheduled_countdown(self):
        for n, expected in enumerate([15, 30, 60, 120, 210, 210, 210]):
            with self.subTest(retries=n):
                retry, logs, raised = self._run(
                    retries=n,
                    urlopen=mock.Mock(side_effect=urllib.error.URLError("timed out")),
                )
                self.assertIsInstance(raised, Retry)
                self.assertEqual(retry.call_args.kwargs["countdown"], expected)
                self.assertNotIn("TELEGRAM_NOTIFICATION_FAILED", logs)
                self.assertIn("attempt %d/8" % (n + 1), logs)

    def test_socket_timeout_is_retried(self):
        retry, _, raised = self._run(retries=0, urlopen=mock.Mock(side_effect=TimeoutError()))
        self.assertIsInstance(raised, Retry)
        retry.assert_called_once()

    def test_http_5xx_and_429_are_retried(self):
        for code in (500, 502, 503, 429):
            with self.subTest(code=code):
                retry, _, raised = self._run(retries=1, urlopen=mock.Mock(side_effect=_http_error(code)))
                self.assertIsInstance(raised, Retry)
                self.assertEqual(retry.call_args.kwargs["countdown"], 30)

    # --- final failure ------------------------------------------------------
    def test_final_failure_is_logged_loudly_and_never_raises(self):
        retry, logs, raised = self._run(
            retries=TASK.max_retries,
            urlopen=mock.Mock(side_effect=urllib.error.URLError("timed out")),
        )
        retry.assert_not_called()
        self.assertIsNone(raised, "the task must swallow the final failure")
        self.assertIn("ERROR:leads.tasks", logs)
        self.assertIn("TELEGRAM_NOTIFICATION_FAILED", logs)
        self.assertIn("lead_id=%s" % self.lead.pk, logs)
        self.assertIn("reason=retries_exhausted", logs)
        self.assertIn("attempts=8", logs)

    def test_final_failure_after_5xx_uses_same_marker(self):
        _, logs, _ = self._run(retries=TASK.max_retries, urlopen=mock.Mock(side_effect=_http_error(502)))
        self.assertIn("TELEGRAM_NOTIFICATION_FAILED", logs)
        self.assertIn("reason=retries_exhausted", logs)

    # --- permanent failures: no pointless retries ---------------------------
    def test_http_4xx_is_not_retried_but_is_flagged(self):
        for code in (400, 401, 403, 404):
            with self.subTest(code=code):
                retry, logs, raised = self._run(retries=0, urlopen=mock.Mock(side_effect=_http_error(code)))
                retry.assert_not_called()
                self.assertIsNone(raised)
                self.assertIn("TELEGRAM_NOTIFICATION_FAILED", logs)
                self.assertIn("reason=permanent_http_%d" % code, logs)

    def test_unexpected_error_is_swallowed_and_flagged(self):
        retry, logs, raised = self._run(retries=0, urlopen=mock.Mock(side_effect=ValueError("boom")))
        retry.assert_not_called()
        self.assertIsNone(raised)
        self.assertIn("TELEGRAM_NOTIFICATION_FAILED", logs)
        self.assertIn("reason=unexpected_error", logs)

    # --- nothing to send ----------------------------------------------------
    @override_settings(LEADS_NOTIFICATIONS_ENABLED=False)
    def test_disabled_notifications_do_nothing(self):
        urlopen = mock.Mock()
        retry, _, _ = self._run(retries=0, urlopen=urlopen)
        urlopen.assert_not_called()
        retry.assert_not_called()

    @override_settings(TELEGRAM_BOT_TOKEN="")
    def test_missing_token_skips_without_retry(self):
        urlopen = mock.Mock()
        retry, _, _ = self._run(retries=0, urlopen=urlopen)
        urlopen.assert_not_called()
        retry.assert_not_called()

    def test_deleted_lead_stops_retrying(self):
        pk = self.lead.pk
        self.lead.delete()
        TASK.push_request(retries=2)
        try:
            with mock.patch.object(TASK, "retry", side_effect=Retry()) as retry, \
                    mock.patch("leads.tasks.urllib.request.urlopen") as urlopen, \
                    self.assertLogs("leads.tasks", level="WARNING") as logs:
                TASK.run(pk)
        finally:
            TASK.pop_request()
        urlopen.assert_not_called()
        retry.assert_not_called()
        self.assertIn("not found", "\n".join(logs.output))

    # --- secrets ------------------------------------------------------------
    def test_token_never_appears_in_logs(self):
        outputs = []
        for exc in (urllib.error.URLError("timed out"), _http_error(502), _http_error(404), ValueError("x")):
            for n in (0, TASK.max_retries):
                _, logs, _ = self._run(retries=n, urlopen=mock.Mock(side_effect=exc))
                outputs.append(logs)
        self.assertNotIn("SECRET-TOKEN", "\n".join(outputs))


@TG
class RealCeleryRetryChainTests(TestCase):
    """
    Lets Celery's real Task.retry() run (it is not mocked) and captures the
    follow-up task it would publish, so the countdown and the retry counter that
    Celery actually builds are verified for the whole chain.
    """

    def setUp(self):
        self.lead = Lead.objects.create(client_name="Иван", client_phone="+79991234567")
        self.published = []

        def fake_apply_async(sig, *args, **kwargs):
            self.published.append((sig.options.get("countdown"), sig.options.get("retries")))

        patcher = mock.patch("celery.canvas.Signature.apply_async", fake_apply_async)
        patcher.start()
        self.addCleanup(patcher.stop)

    def _attempt(self, n, urlopen):
        TASK.push_request(
            id="task-%d" % n, retries=n, is_eager=False, called_directly=False,
            args=(self.lead.pk,), kwargs={}, delivery_info={},
        )
        try:
            with mock.patch("leads.tasks.urllib.request.urlopen", urlopen):
                try:
                    TASK.run(self.lead.pk)
                    return "returned"
                except Retry:
                    return "retry"
        finally:
            TASK.pop_request()

    def test_always_failing_telegram_publishes_seven_followups_then_logs_once(self):
        urlopen = mock.Mock(side_effect=urllib.error.URLError("timed out"))
        with self.assertLogs("leads.tasks", level="WARNING") as logs:
            outcomes = [self._attempt(n, urlopen) for n in range(8)]
        self.assertEqual(outcomes, ["retry"] * 7 + ["returned"])
        self.assertEqual(
            self.published,
            [(15, 1), (30, 2), (60, 3), (120, 4), (210, 5), (210, 6), (210, 7)],
        )
        self.assertEqual(urlopen.call_count, 8)
        text = "\n".join(logs.output)
        self.assertEqual(text.count("TELEGRAM_NOTIFICATION_FAILED"), 1)
        self.assertIn("attempts=8", text)

    def test_delivery_on_the_fourth_attempt_stops_the_chain(self):
        urlopen = mock.Mock(side_effect=[urllib.error.URLError("t")] * 3 + [_Resp()])
        with self.assertLogs("leads.tasks", level="INFO") as logs:
            outcomes = [self._attempt(n, urlopen) for n in range(4)]
        self.assertEqual(outcomes, ["retry", "retry", "retry", "returned"])
        self.assertEqual(self.published, [(15, 1), (30, 2), (60, 3)])
        text = "\n".join(logs.output)
        self.assertIn("sent for lead_id=%s (attempt 4/8)" % self.lead.pk, text)
        self.assertNotIn("TELEGRAM_NOTIFICATION_FAILED", text)


@TG
class EnqueueNeverBlocksLeadSavingTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        cache.clear()

    def _post_lead(self):
        cap = self.client.get("/api/leads/captcha/")
        a, b = [int(x) for x in cap.data["question"].replace("?", "").split() if x.isdigit()]
        return self.client.post(
            "/api/leads/",
            {
                "client_name": "Иван",
                "client_phone": "+79991234567",
                "client_message": "Вопрос",
                "captcha_id": cap.data["captcha_id"],
                "captcha_answer": str(a + b),
                "personal_data_consent": True,
            },
            format="json",
        )

    def test_lead_is_saved_and_201_returned_when_the_broker_is_down(self):
        with mock.patch.object(TASK, "delay", side_effect=ConnectionError("redis down")), \
                self.assertLogs("leads.tasks", level="ERROR") as logs, \
                self.captureOnCommitCallbacks(execute=True):
            response = self._post_lead()
        self.assertEqual(response.status_code, 201, getattr(response, "data", None))
        self.assertTrue(Lead.objects.filter(client_name="Иван").exists())
        self.assertIn("TELEGRAM_NOTIFICATION_ENQUEUE_FAILED", "\n".join(logs.output))

    def test_notification_is_queued_after_commit_on_the_happy_path(self):
        with mock.patch.object(TASK, "delay") as delay, self.captureOnCommitCallbacks(execute=True):
            response = self._post_lead()
        self.assertEqual(response.status_code, 201)
        delay.assert_called_once_with(Lead.objects.get(client_name="Иван").pk)
