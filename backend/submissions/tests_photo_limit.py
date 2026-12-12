"""Public sale-request form: photo count limit (30 since 2026-12-12, was 10)."""

import io

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase
from PIL import Image
from rest_framework import serializers

from properties.property_photo_images import MAX_PHOTOS_PER_PROPERTY
from submissions.serializers import MAX_SALE_REQUEST_PHOTOS, PublicSaleRequestCreateSerializer


def _jpeg(i):
    buf = io.BytesIO()
    Image.new("RGB", (8, 8), (i, 0, 0)).save(buf, "JPEG")
    return SimpleUploadedFile(f"p{i}.jpg", buf.getvalue(), "image/jpeg")


class SaleRequestPhotoLimitTests(SimpleTestCase):
    def _field(self):
        return PublicSaleRequestCreateSerializer().fields["photos"]

    def test_limit_is_thirty_and_matches_the_crm(self):
        self.assertEqual(MAX_SALE_REQUEST_PHOTOS, 30)
        self.assertEqual(MAX_SALE_REQUEST_PHOTOS, MAX_PHOTOS_PER_PROPERTY)

    def test_thirty_photos_pass_and_thirty_one_fail(self):
        field = self._field()
        self.assertEqual(len(field.run_validation([_jpeg(i) for i in range(30)])), 30)
        with self.assertRaises(serializers.ValidationError):
            field.run_validation([_jpeg(i) for i in range(31)])
