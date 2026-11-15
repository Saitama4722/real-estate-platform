/**
 * robots.txt — the single source of truth (served by app/robots.txt/route.ts).
 *
 * A route handler instead of `app/robots.ts` because MetadataRoute.Robots
 * cannot express Yandex's `Clean-param`. Rules (docs/claude/seo.md):
 * - public pages allowed; private / user-specific prefixes disallowed;
 * - never block /_next/static, CSS/JS or /media/ photos (only the private
 *   /media/imports/ CRM uploads);
 * - Yandex reads ONLY its own group, so the disallows are repeated there;
 * - no `Host:` directive (obsolete since 2018);
 * - one absolute Sitemap line.
 */

export const DISALLOWED_PREFIXES = [
  "/crm",
  "/account",
  "/admin",
  "/api/",
  "/geo/",
  "/favorites",
  "/compare",
  "/media/imports/",
] as const;

/** Tracking and noise parameters that never change page content. */
export const CLEAN_PARAM_TRACKING = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "yclid",
  "ysclid",
  "gclid",
  "fbclid",
  "_openstat",
  "_ym_debug",
] as const;

/**
 * Catalog presentation parameters: the same listings, ordered or drawn
 * differently. `page` is deliberately NOT here (it changes the content);
 * filters are not here either (they are canonicalised, see catalogSeo.ts).
 */
export const CLEAN_PARAM_CATALOG = ["sort", "view"] as const;

export function buildRobotsTxt(origin: string): string {
  const disallow = DISALLOWED_PREFIXES.map((p) => `Disallow: ${p}`);
  const lines = [
    "User-agent: *",
    "Allow: /",
    ...disallow,
    "",
    "User-agent: Yandex",
    "Allow: /",
    ...disallow,
    `Clean-param: ${CLEAN_PARAM_TRACKING.join("&")}`,
    `Clean-param: ${CLEAN_PARAM_CATALOG.join("&")}`,
    "",
    `Sitemap: ${origin.replace(/\/$/, "")}/sitemap.xml`,
    "",
  ];
  return lines.join("\n");
}
