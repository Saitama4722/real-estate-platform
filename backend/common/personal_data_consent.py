"""
Server-side enforcement of the 152-ФЗ consent checkbox on public forms.

The frontend checkbox (components/legal/ConsentCheckbox.tsx) is a UX layer
only; THIS is the control. A public form submission without
`personal_data_consent=true` is rejected with 400, and an accepted one is
stamped with the consent time, the consent document version and the client IP.

⚠ The version string must match `CONSENT_DOCUMENT_VERSION` in
frontend/src/config/legal.ts (the date printed on /consent). When the consent
document text changes, bump BOTH. `tests_personal_data_consent` checks they agree
when the frontend tree is present (local runs; the backend image has no frontend).
"""

import ipaddress

from django.utils import timezone
from rest_framework import serializers

CONSENT_DOCUMENT_VERSION = "2026-11-15"

CONSENT_REQUIRED_MESSAGE = "Необходимо согласие на обработку персональных данных."


def client_ip(request) -> str | None:
    """
    The visitor's IP address as Django sees it behind Caddy.

    Caddy (deploy/Caddyfile) trusts no upstream proxy, so it REPLACES any
    client-supplied X-Forwarded-For with the real peer address: the right-most
    entry is the hop directly in front of Django and cannot be spoofed by the
    client. Locally the Next.js dev rewrite adds the same header. Falls back to
    REMOTE_ADDR (which in production is Caddy's container address). Returns
    None when nothing parses as an IP, so a bad header never breaks a save.
    """
    if request is None:
        return None
    forwarded = (request.META.get("HTTP_X_FORWARDED_FOR") or "").strip()
    candidates = []
    if forwarded:
        candidates.append(forwarded.split(",")[-1].strip())
    candidates.append((request.META.get("REMOTE_ADDR") or "").strip())
    for raw in candidates:
        try:
            return str(ipaddress.ip_address(raw))
        except ValueError:
            continue
    return None


class PersonalDataConsentSerializerMixin(serializers.Serializer):
    """
    Adds the write-only `personal_data_consent` flag and refuses anything but True.

    Missing, false, "false" and "" are all rejected: for multipart/form posts DRF
    reads a missing boolean as False, so the sale-request form is covered too.
    Call `consent_record()` in `create()` to get the three model fields.
    """

    personal_data_consent = serializers.BooleanField(
        write_only=True,
        required=True,
        error_messages={
            "required": CONSENT_REQUIRED_MESSAGE,
            "invalid": CONSENT_REQUIRED_MESSAGE,
            "null": CONSENT_REQUIRED_MESSAGE,
        },
    )

    def validate_personal_data_consent(self, value):
        if value is not True:
            raise serializers.ValidationError(CONSENT_REQUIRED_MESSAGE)
        return value

    def consent_record(self) -> dict:
        return {
            "personal_data_consent_at": timezone.now(),
            "personal_data_consent_version": CONSENT_DOCUMENT_VERSION,
            "personal_data_consent_ip": client_ip(self.context.get("request")),
        }
