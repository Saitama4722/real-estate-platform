"""
152-ФЗ consent record stored WITH the submission it covers.

An abstract mixin, so `Lead` and `SaleRequest` carry the same three columns and
the same verbose names. The row holds the proof that the person ticked the
consent box: when, which version of the consent document they were shown, and
from which IP address. Rows created before 2026-11-15 have all three empty —
they predate the record, which is the honest value (never backfill a fake one).
"""

from django.db import models


class PersonalDataConsentFields(models.Model):
    personal_data_consent_at = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name="Согласие на обработку ПДн: дата и время",
    )
    personal_data_consent_version = models.CharField(
        max_length=32,
        blank=True,
        default="",
        verbose_name="Согласие на обработку ПДн: версия документа",
    )
    personal_data_consent_ip = models.GenericIPAddressField(
        null=True,
        blank=True,
        verbose_name="Согласие на обработку ПДн: IP-адрес",
    )

    class Meta:
        abstract = True
