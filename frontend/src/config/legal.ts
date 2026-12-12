/**
 * ⭐ ONE place for the personal-data operator's details and the legal-document
 * versions (152-ФЗ). Every legal page (/privacy, /cookies, /consent), the
 * consent checkbox and the cookie banner read from here.
 *
 * ⚠ OWNER TODO — the operator fields below are PLACEHOLDERS on purpose: they
 * must be the real legal entity / ИП that operates centreal.ru. Nothing here
 * may be invented. A placeholder renders visibly as «[ЗАПОЛНИТЬ: …]» on the
 * pages so it cannot be mistaken for real data. Fill them, then rebuild the
 * frontend (`up -d --build frontend`).
 *
 * ⚠ CONSENT_DOCUMENT_VERSION must equal CONSENT_DOCUMENT_VERSION in
 * backend/common/personal_data_consent.py — the backend stores it with every
 * lead and sale request as the version the person agreed to. A backend test
 * compares the two. When the text of /consent changes, bump BOTH (use the
 * date of the change).
 */

/** Marks a value the owner still has to fill. Rendered as-is on the pages. */
export const PLACEHOLDER_PREFIX = "[ЗАПОЛНИТЬ:";

export interface LegalOperator {
  /** Full name with legal form, e.g. «ООО "…"» or «ИП Иванов Иван Иванович». */
  name: string;
  inn: string;
  /** ОГРН (company) or ОГРНИП (sole trader). */
  ogrn: string;
  /** Registered address. */
  address: string;
  /** Mailbox for personal-data requests (revocation, access, deletion). */
  email: string;
}

export const LEGAL_OPERATOR: LegalOperator = {
  name: "[ЗАПОЛНИТЬ: полное наименование оператора с организационно-правовой формой]",
  inn: "[ЗАПОЛНИТЬ: ИНН]",
  ogrn: "[ЗАПОЛНИТЬ: ОГРН или ОГРНИП]",
  address: "[ЗАПОЛНИТЬ: адрес места нахождения / регистрации]",
  email: "[ЗАПОЛНИТЬ: адрес электронной почты для обращений по персональным данным]",
};

export function isPlaceholder(value: string): boolean {
  return value.trim().startsWith(PLACEHOLDER_PREFIX);
}

/** Version (= effective date) of the separate consent document, /consent. */
export const CONSENT_DOCUMENT_VERSION = "2026-11-15";
/** Effective date of the privacy policy, /privacy. */
export const PRIVACY_POLICY_VERSION = "2026-11-15";
/** Effective date of the cookie policy, /cookies. */
export const COOKIE_POLICY_VERSION = "2026-11-15";

export const LEGAL_PATHS = {
  privacy: "/privacy",
  cookies: "/cookies",
  consent: "/consent",
  terms: "/terms",
} as const;

/** «15 ноября 2026 г.» from an ISO date, independent of the server locale. */
export function formatLegalDate(iso: string): string {
  const months = [
    "января", "февраля", "марта", "апреля", "мая", "июня",
    "июля", "августа", "сентября", "октября", "ноября", "декабря",
  ];
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return `${d} ${months[m - 1]} ${y} г.`;
}
