/**
 * Cookie consent (152-ФЗ), docs/claude/analytics.md → «Consent rules».
 *
 * - The choice lives in ONE first-party cookie, `centreal_cookie_consent`,
 *   value `v1.all` or `v1.necessary`, Max-Age ≈ 12 months, SameSite=Lax,
 *   Secure on https. Not asked again until it expires or the version changes.
 * - «Только необходимые» = no analytics at all. Strictly necessary storage
 *   (CRM session cookie + tokens, favourites/compare lists, this cookie
 *   itself, Django admin's csrftoken/sessionid) works without consent.
 * - Yandex Metrica loads ONLY with `all` (components/analytics/YandexMetrika).
 * - Bump CONSENT_COOKIE_VERSION when the set of analytics tools changes: every
 *   visitor is then asked again.
 */

export const CONSENT_COOKIE_NAME = "centreal_cookie_consent";
export const CONSENT_COOKIE_VERSION = 1;
export const CONSENT_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

export type ConsentChoice = "all" | "necessary";

/** Fired on window after the choice is saved. detail: ConsentChoice. */
export const CONSENT_CHANGED_EVENT = "centreal:cookie-consent-changed";
/** Fired by the footer «Настройки cookie» link to reopen the banner. */
export const OPEN_COOKIE_SETTINGS_EVENT = "centreal:open-cookie-settings";

export function parseConsentCookie(cookieHeader: string | null | undefined): ConsentChoice | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const [rawName, ...rest] = part.trim().split("=");
    if (rawName !== CONSENT_COOKIE_NAME) continue;
    const value = decodeURIComponent(rest.join("="));
    const m = /^v(\d+)\.(all|necessary)$/.exec(value);
    if (!m || Number(m[1]) !== CONSENT_COOKIE_VERSION) return null;
    return m[2] as ConsentChoice;
  }
  return null;
}

export function serializeConsentCookie(choice: ConsentChoice, secure: boolean): string {
  return [
    `${CONSENT_COOKIE_NAME}=v${CONSENT_COOKIE_VERSION}.${choice}`,
    "Path=/",
    `Max-Age=${CONSENT_MAX_AGE_SECONDS}`,
    "SameSite=Lax",
    ...(secure ? ["Secure"] : []),
  ].join("; ");
}

export function readConsent(): ConsentChoice | null {
  if (typeof document === "undefined") return null;
  try {
    return parseConsentCookie(document.cookie);
  } catch {
    return null;
  }
}

export function writeConsent(choice: ConsentChoice): void {
  if (typeof document === "undefined") return;
  document.cookie = serializeConsentCookie(choice, window.location.protocol === "https:");
  if (choice === "necessary") clearAnalyticsCookies();
  window.dispatchEvent(new CustomEvent<ConsentChoice>(CONSENT_CHANGED_EVENT, { detail: choice }));
}

export function openCookieSettings(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(OPEN_COOKIE_SETTINGS_EVENT));
}

/** Names of the cookies Yandex Metrica sets (all start with `_ym`, plus `yandexuid` on its own domain). */
export function isAnalyticsCookieName(name: string): boolean {
  return name.startsWith("_ym");
}

/** Delete Metrica's first-party cookies on this host and its parent domain. */
export function clearAnalyticsCookies(): void {
  if (typeof document === "undefined") return;
  const host = window.location.hostname;
  const domains = ["", host, `.${host}`, `.${host.split(".").slice(-2).join(".")}`];
  for (const part of document.cookie.split(";")) {
    const name = part.trim().split("=")[0];
    if (!isAnalyticsCookieName(name)) continue;
    for (const d of domains) {
      document.cookie = `${name}=; Path=/; Max-Age=0${d ? `; Domain=${d}` : ""}`;
    }
  }
}
