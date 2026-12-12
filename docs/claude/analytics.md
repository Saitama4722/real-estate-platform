# Analytics (Yandex Metrica), cookie consent and personal-data rules (152-ФЗ)

Read before touching analytics, the cookie banner, any form that collects personal
data, browser storage, or the legal pages. Set up 2026-11-15. SEO is in `seo.md`.

⛔ **Yandex Metrica is the ONLY analytics/tracking on the site.** No other counter,
pixel, tag manager or chat widget without the owner's decision.

---

## Yandex Metrica

- Counter id: `NEXT_PUBLIC_YANDEX_METRIKA_ID` (`deploy/.env.prod`, build arg +
  runtime env). Empty or non-numeric = Metrica never loads.
- Component: `src/components/analytics/YandexMetrika.tsx`, mounted once in
  `app/layout.tsx` inside `<Suspense>` (it reads `useSearchParams`).
- Loads ONLY when: counter set AND consent cookie = `all` AND the page is public
  (`isPrivatePath` in `src/lib/analytics.ts`: `/crm`, `/account`, `/admin`, `/api`).
- Counter **114261607** (set in `deploy/.env.prod` 2026-11-15).
- Loader and options = the OFFICIAL snippet Yandex issues for the counter:
  `https://mc.yandex.ru/metrika/tag.js?id=<id>`, init `{ssr, webvisor, clickmap,
  referrer: document.referrer, url: location.href, accurateTrackBounce,
  trackLinks}`; `ecommerce` omitted (no e-commerce). ⛔ Never paste Yandex's raw
  snippet (it runs without consent) and never add its `<noscript>` pixel (it
  tracks with JS off, i.e. without consent).
- Hits: `init` sends the counter's own hit for the page the tag loads on; the
  snippet records that URL first, and every later App Router navigation sends one
  `hit` with the previous URL as referer, skipping an unchanged URL → exactly one
  hit per page, no double hit on first load.
- Leaving for a private page after the tag loaded → one full reload, so the CRM
  page starts without the tag and Webvisor cannot record it. Withdrawing consent
  → Metrica cookies deleted + reload.
- **Webvisor privacy:** every input that can carry personal data has
  `ym-hide-content ym-disable-keys` (`WEBVISOR_PRIVATE_FIELD`), and both public
  forms carry `ym-hide-content` on the `<form>`. A NEW personal-data field must
  get them too. Never use `ym-record-keys`.

## Goals (create in Metrica as «JavaScript-событие» with EXACTLY these ids)

| Goal id | Fires when | Where |
| --- | --- | --- |
| `lead_property_submit` | lead form on a property page → API 201 | `PublicLeadInquiryForm` |
| `lead_home_submit` | homepage lead form → API 201 | same |
| `lead_realtor_submit` | realtor page lead form → API 201 | same |
| `sell_request_submit` | «Продать недвижимость» → API 201 | `SellPropertyForm` |
| `show_phone` | property «Показать телефон» → API returned the number (`source: property`); realtor «Позвонить» reveal (`source: realtor`, no API) | `PropertyContactBlock`, `RealtorPhoneReveal` |
| `phone_click` | any `tel:` link click | delegated listener in `YandexMetrika` |
| `messenger_click` | WhatsApp / Telegram (not share) / Viber / MAX link click | same (no such links on the site yet) |
| `favorite_add` | a property ADDED to favourites | `lib/favorites.tsx` |
| `compare_add` | a property ADDED to compare (not refused) | `lib/compare.tsx` |
| `catalog_filter_apply` | a filter change that really changes the catalog URL | `CatalogExplorer.patchFilters` |

Rules: send goals only through `reachGoal()` (silent no-op without consent);
fire on REAL success (after the API confirmed), never on the click that starts a
request; never inside a React state updater (StrictMode runs it twice). Renaming
an id breaks the goal in Metrica — the test `analytics.test.ts` pins the list.

## Cookie consent

- Banner: `src/components/legal/CookieBanner.tsx`; logic `src/lib/cookieConsent.ts`.
- Cookie `centreal_cookie_consent=v1.all|v1.necessary`, Max-Age 12 months,
  SameSite=Lax, Secure on https. Not asked again until it expires. Bumping
  `CONSENT_COOKIE_VERSION` asks everyone again (do it when the analytics set changes).
- Buttons «Принять все» / «Только необходимые» are identical in style (equal
  prominence). No pre-ticked choices; the banner closes only by choosing.
- Public pages only; never in `/crm`, `/account`, `/admin`. Fixed bottom strip
  (no layout shift), not a modal (no focus trap), real buttons.
- Footer «Настройки cookie» (`CookieSettingsButton`) reopens it; also on `/cookies`.

## Storage inventory (keep `/cookies` in sync — a new key is a compliance change)

| Key | Kind | Class | Set by |
| --- | --- | --- | --- |
| `centreal_cookie_consent` | cookie | necessary | banner |
| `centreal_favorites`, `centreal_compare` | localStorage | necessary (browser only) | public site |
| `centreal_access` | cookie + localStorage | necessary (staff) | CRM login |
| `centreal_refresh` | localStorage | necessary (staff) | CRM login |
| `centreal_crm_last_chimed_notification:<id>` | localStorage | necessary (staff) | CRM bell |
| `csrftoken`, `sessionid` | cookie | necessary (staff) | Django admin |
| `_ym_*` (+ Yandex's own domain cookies) | cookie | analytics | Metrica, only after «Принять все» |

## Forms that collect personal data

| Form | Endpoint | Fields |
| --- | --- | --- |
| Lead: property page, homepage, realtor modal (`PublicLeadInquiryForm`) | `POST /api/leads/` | name, phone, message |
| «Продать недвижимость» (`SellPropertyForm`) | `POST /api/sale-requests/` | name, phone, city, district, address + coordinates, description, details, price, photos |
| Staff login | `/api/auth/…` | email, password (contract/employment basis, no checkbox) |

- Each public form: an UNCHECKED required checkbox «Я согласен на обработку
  персональных данных» (`ConsentCheckbox`, one shared component) linking `/consent`
  and `/privacy`; submit disabled until ticked.
- ⭐ **The backend is the control**: `common/personal_data_consent.py` rejects a
  submission without `personal_data_consent: true` (400) and stores
  `personal_data_consent_at`, `_version`, `_ip` on `Lead` / `SaleRequest`
  (migrations `leads/0010`, `submissions/0008`; old rows stay empty — never
  backfill). Visible in Django admin (read-only) and in the CRM detail API
  (time + version; the IP stays in admin).
- The IP is the right-most `X-Forwarded-For` (Caddy overwrites it with the real
  peer), else `REMOTE_ADDR`.
- Consent document version: `CONSENT_DOCUMENT_VERSION` in BOTH
  `frontend/src/config/legal.ts` and `backend/common/personal_data_consent.py`.
  Change the `/consent` text → bump both (a backend test compares them locally).

## Legal pages

`/privacy` (policy), `/consent` (the separate consent document, 152-ФЗ ст. 9),
`/cookies` (cookie policy), `/terms`. Shared layout `components/legal/LegalDocument.tsx`.
Operator details (name/legal form, ИНН, ОГРН, address, e-mail) are PLACEHOLDERS in
`frontend/src/config/legal.ts`, rendered highlighted as «[ЗАПОЛНИТЬ: …]» — the
owner fills them; never invent them. The texts disclose the real data flows:
servers in Russia; lead notifications to staff via **Telegram**; the owner's
typed address to **OpenStreetMap Nominatim** for geocoding; Metrica to ООО «ЯНДЕКС»
with consent. If a new processor or flow appears, update the texts.

## Tests

- Frontend (`cd frontend && npm test`; ⚠ this PC has an ambient
  `NODE_ENV=production`: run installs as `env -u NODE_ENV npm install --include=dev`
  or npm silently PRUNES devDependencies): `src/lib/analytics.test.ts`,
  `src/components/analytics/YandexMetrika.test.tsx` (absent before consent / on
  private pages, present after consent, goals with a mocked `ym`).
- Backend: `common/tests_seo_compliance.py` (consent rejected/recorded on both
  forms, client IP, archived payload, IndexNow).
