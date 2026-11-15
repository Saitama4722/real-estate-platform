# SEO: indexing, canonical policy, sitemap, structured data, IndexNow

Read before adding or changing ANY public page, its metadata, robots, the sitemap,
JSON-LD, or the publish/unpublish flow of properties, articles or district guides.
Set up 2026-11-15 (full SEO pass). Analytics and consent live in `analytics.md`.

---

## What is indexed

| Page type | URL | Indexable | In sitemap | Notes |
| --- | --- | --- | --- | --- |
| Home | `/` | yes | yes | |
| Catalog | `/catalog` | yes | yes | any query → canonical, see below |
| SEO landing | `/{city}/{segment}` | only with ≥1 listing | only with ≥1 listing | empty = noindex,follow |
| Property, published | `/catalog/{slug}` | yes | yes (+ cover image) | RealEstateListing JSON-LD |
| Property, archived | `/catalog/{slug}` | **no** (200 + noindex,follow) | no | «снят с продажи», similar objects, NO price/photos/address |
| Property, draft / moderation / deleted | `/catalog/{slug}` | real **404** | no | |
| Articles list / article | `/articles`, `/articles/{slug}` | yes | yes (+ cover) | Article JSON-LD |
| Districts list / guide | `/districts`, `/districts/{slug}` | yes | yes (+ cover) | Article JSON-LD |
| Realtor page | `/realtors/{crmId}` | yes | **no** (no public list API yet) | |
| Sell | `/sell` | yes | yes | |
| Legal | `/privacy`, `/consent`, `/cookies`, `/terms` | yes | yes | footer links on every page |
| Favorites / compare | `/favorites`, `/compare` | no (noindex) | no | also Disallow |
| CRM / cabinet / admin / API | `/crm`, `/account`, `/admin`, `/api/` | no | no | Disallow + noindex |
| 404 | anything else | no | no | `app/not-found.tsx`, HTTP 404 |

## Single sources of truth

- **robots.txt** — `src/lib/seo/robots.ts` (served by `app/robots.txt/route.ts`;
  `app/robots.ts` is gone because MetadataRoute cannot emit `Clean-param`). Yandex
  reads ONLY its own group, so disallows are repeated there. No `Host:`. Never
  block `/_next/`, CSS/JS or `/media/` (only `/media/imports/`).
- **Sitemap** — contents in `src/lib/seo/sitemap.ts` (pure, tested), served by
  `app/sitemap.ts` (`force-dynamic` over the 5-minute fetch cache). Real
  `lastmod` from `updated_at`; no changefreq/priority. ⚠ Its fetchers THROW on an
  API failure (→ 500, crawlers retry): an empty sitemap must never be published.
- **Page metadata** — `buildPageMetadata()` in `src/lib/seo/site.ts`. Every public
  page uses it: absolute self-canonical, og:url/type/title/description/image/
  locale/site_name and the twitter card. ⚠ Next merges `openGraph` SHALLOWLY — a
  page setting its own `openGraph` by hand drops siteName/images. Use the helper.
- **Breadcrumb JSON-LD** — emitted by `<Breadcrumbs>` itself from the visible
  items (`buildBreadcrumbListJsonLd`), so it can never disagree with the trail.
  Do NOT build a second BreadcrumbList in a page.
- **Site-wide JSON-LD** — RealEstateAgent + WebSite in `app/layout.tsx`
  (`src/lib/seo/structuredData.ts`); phone from the `agency_phone` text block.
- **All JSON-LD** goes through `<JsonLd>` → `serializeJsonLd()` (escapes `<`).
  Real data only: never ratings, reviews or an address we do not have.

## Canonical policy

- Every indexable page: absolute self-canonical, no query string.
- `/catalog?…`: canonical = the SEO landing when the filters are exactly city +
  type (sort/view/page ignored), otherwise `/catalog`
  (`src/lib/seo/catalogSeo.ts`). Filtered results that are EMPTY → noindex,follow.
- Yandex additionally gets `Clean-param` for utm_*, yclid, ysclid, gclid, fbclid,
  _openstat, _ym_debug and for `sort&view`. `page` is NOT clean (it changes content).
- Titles: built from real data. Property: «Купить {тип} {площадь} в {город},
  {район} — {цена}» (`propertySeo.buildPropertyPageTitle`); the old template was
  identical for every house in a city. Catalog: city/type + count. Landings:
  template title + count/min-price description.

## Images

- Property photos get alt text from the listing (type, size, place) + «фото N из M»
  (`propertySeo.buildPropertyPhotoAltBase`, `photoAlt`); cards use title + location.
  Thumbnails inside labelled buttons stay `alt=""` (decorative).
- og:image: the main photo (large) for properties, the cover for articles/guides,
  `/og-image.png` otherwise. Media URLs are root-relative in production (local
  media), so ALWAYS pass them through `absoluteMediaUrl()` — the old Product
  JSON-LD silently had no images because of this.

## Adding a new public page type

1. Metadata via `buildPageMetadata({ title, description, path, image? })`.
2. If it has breadcrumbs, use `<Breadcrumbs>` (JSON-LD comes for free).
3. JSON-LD (if any) via a builder in `src/lib/seo/` + `<JsonLd>`; add a test.
4. Add it to `buildSitemap()` (static list or a data loop) and a sitemap test.
5. If it is private: add its prefix to `DISALLOWED_PREFIXES` (robots) AND to
   `PRIVATE_PREFIXES` in `src/lib/analytics.ts` (no Metrica there).
6. Run `npm test` in `frontend/` (with NODE_ENV unset — see analytics.md).

## IndexNow (Yandex, Bing)

- Backend `common/indexnow.py` + `common/indexnow_signals.py` + task
  `common.submit_indexnow_urls`. A URL is sent when it is public now or was public
  before the save: publish, edit, unpublish/archive, delete of a property
  (`/catalog/{slug}`), article (`/articles/{slug}`) or guide (`/districts/{slug}`).
- Debounced per URL for 60 s (`cache.add`), one task per change after commit,
  `rate_limit=10/m`; failures are logged (`INDEXNOW_SUBMIT … outcomes=…`,
  `INDEXNOW_QUEUE_FAILED`, `INDEXNOW_ENQUEUE_FAILED`) and never block a save.
- On only when `INDEXNOW_KEY` is set (8–128 `[A-Za-z0-9-]`) AND the process is
  deployed (`INDEXNOW_FORCE_ENABLE=1` for a manual local check). Caddy serves
  `https://centreal.ru/<key>.txt` from the same env var.
- The deprecated Google sitemap ping is deliberately NOT implemented.
- Check: `docker compose … logs celery | grep INDEXNOW`.

## Verification tags

`GOOGLE_SITE_VERIFICATION`, `YANDEX_VERIFICATION` in `deploy/.env.prod` (only the
`content` value), rendered by `metadata.verification` in `app/layout.tsx`. Empty =
no tag. They are build args too: change → `up -d --build --no-deps frontend`.

### ⛔ Yandex Webmaster: the HTML verification FILE — never delete it

`frontend/public/yandex_2b076863d79e7840.html`, served at
`https://centreal.ru/yandex_2b076863d79e7840.html` (200, text/html), body exactly
the 6-line HTML Yandex issued with `<body>Verification: 2b076863d79e7840</body>`
(LF line endings). Added 2026-11-15. **Yandex re-checks it: deleting or editing
it drops the site from Webmaster.** Same rules as the Google file below; both
are pinned by `verificationFile.test.ts` and marked `-text` in `.gitattributes`
so git never rewrites their line endings.

### ⛔ Google Search Console: the HTML verification FILE — never delete it

`frontend/public/google153f63facb2fd811.html`, served at
`https://centreal.ru/google153f63facb2fd811.html` (200, text/html), body exactly
`google-site-verification: google153f63facb2fd811.html` (+ newline). Added
2026-11-15 (HTML-file method). **Google re-checks it periodically: deleting,
renaming or editing it silently drops the site's verification.** It must stay
not redirected, not under a Disallow prefix, and out of the sitemap (pinned by
`src/lib/seo/verificationFile.test.ts`). It lives in `public/`, so a change
needs `up -d --build --no-deps frontend`. A future cleanup of `public/` (e.g.
the unused `next.svg` / `vercel.svg`) must skip it.

## HTTPS

Caddy sends `Strict-Transport-Security: max-age=31536000` from the domain block.
⛔ Never add `includeSubDomains` or `preload`: the mail subdomains are Yandex's.

## ⚠ Known gap: a 404 from a DYNAMIC route is client-rendered

`[measured 2026-11-15]` `/zzz` (no route) serves the full 404 page in the HTML.
But `notFound()` from ANY dynamic route (`/catalog/{slug}`, `/articles/{slug}`,
`/districts/{slug}`, `/{city}/{segment}`, `/realtors/{id}`) returns HTTP **404**
with an empty `<html id="__next_error__">` shell; the browser then renders the
proper Russian page from the RSC payload (checked with Playwright: lang=ru, h1
«Страница не найдена»). Status and noindex are right, so indexing is unaffected.
Ruled out: the root layout (a bare layout does the same), Next version (15.2.8
and 15.5.29 behave the same), segment-level `not-found.tsx`, Accept/User-Agent
(Googlebot/YandexBot get the same). It predates this work. Upgrade path: a
minimal standalone reproduction → Next issue, or try Next 16 in a mirror.

## Old district subdomains

`aderbievka … krinitsa.centreal.ru` (9): `[measured 2026-11-15]` NXDOMAIN at the
authoritative ns1.reg.ru (the CNAMEs were deleted), and Caddy has no certificate
for them. Nothing to redirect today; recreating them is a DNS decision. If they
are ever restored, 301 each one to its guide (`/districts/kabardinka-gelendzhik`,
`/districts/divnomorskoe-gelendzhik`, `/districts/arhipo-osipovka-gelendzhik`,
`/districts/krinitsa-gelendzhik`) or to `/gelendzhik/kupit-dom` where no guide
exists, with a Caddy `redir … permanent` per host and a certificate per host.

## Tests

`frontend/src/lib/seo/*.test.ts`, `src/lib/analytics.test.ts`,
`src/components/analytics/YandexMetrika.test.tsx` (`npm test`);
backend `common/tests_seo_compliance.py`.
