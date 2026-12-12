"""
SEO / 152-ФЗ compliance backend tests (2026-11-15).

Covers: consent enforcement + consent record on both public forms, client IP
behind the proxy, the archived-listing public payload, article/guide
`updated_at`, and IndexNow (gating, debounce, URLs per transition, transport).
No network: IndexNow HTTP is mocked; uploaded images go to a temp MEDIA_ROOT.
"""

import io
import pathlib
import re
import shutil
import tempfile
import urllib.error
from decimal import Decimal
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import RequestFactory, SimpleTestCase, TestCase, override_settings
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from articles.models import Article
from common import indexnow
from common.personal_data_consent import (
    CONSENT_DOCUMENT_VERSION,
    CONSENT_REQUIRED_MESSAGE,
    client_ip,
)
from leads.models import Lead
from locations.models import City, District
from properties.choices import PropertyStatus, PropertyType
from properties.models import Property
from submissions.models import SaleRequest

User = get_user_model()


class _Fixtures(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.realtor = User.objects.create_user(
            email="seo-realtor@test.local",
            password="pw",
            first_name="R",
            last_name="S",
            role=User.Role.REALTOR,
        )
        self.city = City.objects.create(
            name="Краснодар", slug="krasnodar", region_name="Краснодарский край"
        )
        self.district = District.objects.create(
            city=self.city, name="Центральный", slug="centralnyy"
        )

    def _property(self, status=PropertyStatus.PUBLISHED, published=True):
        return Property.objects.create(
            property_type=PropertyType.APARTMENT,
            price=Decimal("5000000.00"),
            assigned_realtor=self.realtor,
            city=self.city,
            district=self.district,
            status=status,
            is_published=published,
            published_at=timezone.now() if published else None,
        )

    def _captcha(self):
        r = self.client.get("/api/leads/captcha/")
        a, b = map(int, re.findall(r"\d+", r.data["question"]))
        return r.data["captcha_id"], str(a + b)


class LeadConsentTests(_Fixtures):
    def _post(self, **extra):
        cid, ans = self._captcha()
        body = {
            "client_name": "Иван",
            "client_phone": "+79991234567",
            "client_message": "Вопрос по объекту",
            "captcha_id": cid,
            "captcha_answer": ans,
            **extra,
        }
        return self.client.post(
            "/api/leads/", body, format="json", HTTP_X_FORWARDED_FOR="203.0.113.7"
        )

    def test_missing_consent_is_rejected_and_nothing_saved(self):
        before = Lead.objects.count()
        r = self._post()
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.data["personal_data_consent"][0], CONSENT_REQUIRED_MESSAGE)
        self.assertEqual(Lead.objects.count(), before)

    def test_false_consent_is_rejected(self):
        for value in (False, "false", ""):
            r = self._post(personal_data_consent=value)
            self.assertEqual(r.status_code, 400, value)
            self.assertIn("personal_data_consent", r.data)

    def test_consent_is_recorded_with_time_version_and_ip(self):
        start = timezone.now()
        with mock.patch("leads.tasks.send_lead_telegram_notification.delay"):
            r = self._post(personal_data_consent=True)
        self.assertEqual(r.status_code, 201, r.data)
        lead = Lead.objects.get(pk=r.data["id"])
        self.assertGreaterEqual(lead.personal_data_consent_at, start)
        self.assertEqual(lead.personal_data_consent_version, CONSENT_DOCUMENT_VERSION)
        self.assertEqual(lead.personal_data_consent_ip, "203.0.113.7")
        self.assertNotIn("personal_data_consent", r.data)

    def test_old_leads_without_record_still_load(self):
        lead = Lead.objects.create(client_name="Старый", client_phone="+79990000000")
        lead.refresh_from_db()
        self.assertIsNone(lead.personal_data_consent_at)
        self.assertEqual(lead.personal_data_consent_version, "")


_TMP_MEDIA = tempfile.mkdtemp(prefix="centreal-test-media-")


# ⚠ STORAGES must be overridden, not just MEDIA_ROOT: the default storage is
# built from settings at startup with an explicit location, so a MEDIA_ROOT
# override alone wrote this test's upload into the real backend/media once.
@override_settings(
    MEDIA_ROOT=_TMP_MEDIA,
    STORAGES={
        "default": {
            "BACKEND": "django.core.files.storage.FileSystemStorage",
            "OPTIONS": {"location": _TMP_MEDIA, "base_url": "/media/"},
        },
        "staticfiles": {
            "BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"
        },
    },
)
class SaleRequestConsentTests(_Fixtures):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(_TMP_MEDIA, ignore_errors=True)

    def _photo(self):
        buf = io.BytesIO()
        Image.new("RGB", (32, 32), (200, 100, 50)).save(buf, format="JPEG")
        return SimpleUploadedFile("p.jpg", buf.getvalue(), content_type="image/jpeg")

    def _post(self, **extra):
        cid, ans = self._captcha()
        body = {
            "owner_name": "Пётр Петров",
            "owner_phone": "+79995554433",
            "city": str(self.city.pk),
            "address": "улица Красная, 1",
            "description": "Квартира, хочу продать",
            "captcha_id": cid,
            "captcha_answer": ans,
            "photos": [self._photo()],
            **extra,
        }
        return self.client.post(
            "/api/sale-requests/", body, format="multipart", REMOTE_ADDR="198.51.100.4"
        )

    def test_missing_consent_is_rejected(self):
        before = SaleRequest.objects.count()
        r = self._post()
        self.assertEqual(r.status_code, 400, r.data)
        self.assertIn("personal_data_consent", r.data)
        self.assertEqual(SaleRequest.objects.count(), before)

    def test_consent_is_recorded(self):
        r = self._post(personal_data_consent="true")
        self.assertEqual(r.status_code, 201, r.data)
        sr = SaleRequest.objects.get(pk=r.data["id"])
        self.assertIsNotNone(sr.personal_data_consent_at)
        self.assertEqual(sr.personal_data_consent_version, CONSENT_DOCUMENT_VERSION)
        self.assertEqual(sr.personal_data_consent_ip, "198.51.100.4")


class ClientIpTests(SimpleTestCase):
    def test_rightmost_forwarded_entry_wins(self):
        req = RequestFactory().get(
            "/", HTTP_X_FORWARDED_FOR="1.1.1.1, 203.0.113.9", REMOTE_ADDR="172.18.0.5"
        )
        self.assertEqual(client_ip(req), "203.0.113.9")

    def test_garbage_header_falls_back_to_remote_addr(self):
        req = RequestFactory().get("/", HTTP_X_FORWARDED_FOR="nope", REMOTE_ADDR="10.0.0.2")
        self.assertEqual(client_ip(req), "10.0.0.2")

    def test_nothing_valid_is_none(self):
        req = RequestFactory().get("/", REMOTE_ADDR="")
        self.assertIsNone(client_ip(req))
        self.assertIsNone(client_ip(None))


class ConsentVersionMatchesFrontendTests(SimpleTestCase):
    def test_backend_and_frontend_versions_agree(self):
        cfg = pathlib.Path(__file__).resolve().parents[2] / "frontend/src/config/legal.ts"
        if not cfg.exists():
            self.skipTest("frontend tree not present (backend image)")
        m = re.search(r'CONSENT_DOCUMENT_VERSION\s*=\s*"([^"]+)"', cfg.read_text("utf-8"))
        self.assertIsNotNone(m, "CONSENT_DOCUMENT_VERSION not found in legal.ts")
        self.assertEqual(m.group(1), CONSENT_DOCUMENT_VERSION)


class ArchivedListingTests(_Fixtures):
    def test_published_detail_is_full(self):
        p = self._property()
        r = self.client.get(f"/api/properties/{p.slug}/")
        self.assertEqual(r.status_code, 200)
        self.assertIn("price", r.data)
        self.assertIn("published_at", r.data)
        self.assertNotIn("is_archived", r.data)

    def test_archived_detail_is_minimal_200(self):
        p = self._property()
        Property.objects.filter(pk=p.pk).update(
            status=PropertyStatus.ARCHIVED, is_published=False, published_at=None
        )
        r = self.client.get(f"/api/properties/{p.slug}/")
        self.assertEqual(r.status_code, 200)
        self.assertTrue(r.data["is_archived"])
        for private in ("price", "photos", "public_address_text", "description",
                        "assigned_realtor", "public_latitude"):
            self.assertNotIn(private, r.data)
        # still invisible everywhere else
        self.assertEqual(self.client.get("/api/properties/").data, [])
        self.assertEqual(
            self.client.post(f"/api/properties/{p.pk}/reveal_phone/").status_code, 404
        )

    def test_archived_by_numeric_id_is_404_no_enumeration(self):
        p = self._property()
        Property.objects.filter(pk=p.pk).update(
            status=PropertyStatus.ARCHIVED, is_published=False, published_at=None
        )
        self.assertEqual(self.client.get(f"/api/properties/{p.pk}/").status_code, 404)

    def test_unicode_digit_lookup_is_404_not_500(self):
        self.assertEqual(self.client.get("/api/properties/²/").status_code, 404)

    def test_draft_and_missing_are_404(self):
        p = self._property(status=PropertyStatus.DRAFT, published=False)
        self.assertEqual(self.client.get(f"/api/properties/{p.slug}/").status_code, 404)
        self.assertEqual(self.client.get("/api/properties/nope-1/").status_code, 404)


class ArticleUpdatedAtTests(_Fixtures):
    def test_public_article_has_updated_at(self):
        Article.objects.create(
            slug="seo-test",
            title="Заголовок",
            excerpt="Анонс",
            category=Article._meta.get_field("category").choices[0][0],
            status="published",
            published_at=timezone.now(),
        )
        r = self.client.get("/api/articles/seo-test/")
        self.assertEqual(r.status_code, 200, r.data)
        self.assertTrue(r.data["updated_at"])


@override_settings(
    INDEXNOW_KEY="0123456789abcdef0123",
    INDEXNOW_FORCE_ENABLE=True,
    SITE_URL="https://centreal.ru",
    INDEXNOW_ENDPOINTS=["https://yandex.com/indexnow", "https://www.bing.com/indexnow"],
)
class IndexNowTests(_Fixtures):
    def _queued(self, fn):
        with mock.patch("common.indexnow._enqueue") as enq:
            with self.captureOnCommitCallbacks(execute=True):
                fn()
        return [u for call in enq.call_args_list for u in call.args[0]]

    def test_disabled_without_key(self):
        with override_settings(INDEXNOW_KEY=""):
            self.assertFalse(indexnow.is_enabled())
            self.assertEqual(indexnow.notify_paths(["/catalog/x"]), [])
        with override_settings(INDEXNOW_FORCE_ENABLE=False, IS_DEPLOYED=False):
            self.assertFalse(indexnow.is_enabled())

    def test_publish_edit_unpublish_delete(self):
        created = []
        urls = self._queued(lambda: created.append(self._property()))
        p = created[0]
        self.assertEqual(urls, [f"https://centreal.ru/catalog/{p.slug}"])

        # an immediate re-save is debounced
        self.assertEqual(self._queued(lambda: p.save()), [])

        cache.clear()
        p.status, p.is_published = PropertyStatus.ARCHIVED, False
        self.assertEqual(self._queued(lambda: p.save()), [f"https://centreal.ru/catalog/{p.slug}"])

        cache.clear()
        self.assertEqual(self._queued(lambda: p.save()), [], "not public before or after")

    def test_draft_property_is_never_sent(self):
        self.assertEqual(
            self._queued(lambda: self._property(status=PropertyStatus.DRAFT, published=False)),
            [],
        )

    def test_submit_payload_and_outcomes(self):
        resp = mock.MagicMock(status=202)
        resp.__enter__.return_value = resp
        with mock.patch("urllib.request.urlopen", return_value=resp) as op:
            out = indexnow.submit(["https://centreal.ru/catalog/a"])
        self.assertEqual(set(out.values()), {"http_202"})
        req = op.call_args_list[0].args[0]
        self.assertIn(b'"keyLocation": "https://centreal.ru/0123456789abcdef0123.txt"', req.data)
        self.assertIn(b'"host": "centreal.ru"', req.data)

    def test_submit_never_raises(self):
        err = urllib.error.HTTPError("u", 403, "Forbidden", {}, None)
        with mock.patch("urllib.request.urlopen", side_effect=[err, TimeoutError()]):
            out = indexnow.submit(["https://centreal.ru/catalog/a"])
        self.assertEqual(sorted(out.values()), ["error_TimeoutError", "http_403"])

    def test_bad_key_disables(self):
        with override_settings(INDEXNOW_KEY="bad key!"):
            self.assertEqual(indexnow.indexnow_key(), "")
