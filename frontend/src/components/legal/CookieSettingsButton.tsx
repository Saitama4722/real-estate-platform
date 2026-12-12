"use client";

import { openCookieSettings } from "@/lib/cookieConsent";

/** Footer «Настройки cookie»: reopens the cookie banner to change the choice. */
export function CookieSettingsButton({ className }: { className?: string }) {
  return (
    <button type="button" className={className} onClick={openCookieSettings}>
      Настройки cookie
    </button>
  );
}
