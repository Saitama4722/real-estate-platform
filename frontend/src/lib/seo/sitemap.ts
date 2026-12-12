import type { MetadataRoute } from "next";
import type { CatalogPropertyItem } from "@/components/catalog/types";
import {
  filterPropertiesForLanding,
  isCitySlug,
  listSeoLandingPaths,
  resolveCatalogSegment,
} from "@/lib/catalogSeoLanding";

/**
 * Sitemap contents — a PURE builder, so tests can assert exactly what is
 * listed (docs/claude/seo.md → «What is indexed»).
 *
 * Only canonical, indexable, 200 pages:
 * - static public + legal pages (no fake <lastmod>: they have no real one);
 * - every PUBLISHED property (the public list API returns published only, so
 *   draft / moderation / archived never get here), lastmod = updated_at, the
 *   cover photo as an image entry;
 * - every published article and district guide, lastmod = updated_at
 *   (published_at for an old cached payload), cover as an image entry;
 * - SEO landing pages that currently have at least ONE listing (an empty
 *   landing is noindex, see catalogSeo.ts), lastmod = newest listing.
 * Never: query-string URLs, private pages, favorites/compare, 404s.
 * No changefreq / priority: both are ignored noise.
 *
 * ⭐ Adding a new public page type: add it here AND give it buildPageMetadata()
 * (see docs/claude/seo.md → «Adding a page type»).
 */

export const STATIC_SITEMAP_PATHS = [
  "/",
  "/catalog",
  "/articles",
  "/districts",
  "/sell",
  "/privacy",
  "/cookies",
  "/consent",
  "/terms",
] as const;

export interface SitemapContent {
  slug: string;
  updatedAt?: string | null;
  publishedAt?: string | null;
  coverImage?: string | null;
}

export interface SitemapInput {
  origin: string;
  properties: CatalogPropertyItem[];
  articles: SitemapContent[];
  guides: SitemapContent[];
}

function isoOrUndefined(v: string | null | undefined): Date | undefined {
  if (!v) return undefined;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

function imageUrl(origin: string, src: string | null | undefined): string | undefined {
  const s = (src ?? "").trim();
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith("/")) return `${origin}${s}`;
  return undefined; // e.g. the «Фото объекта» placeholder text
}

function newest(items: CatalogPropertyItem[]): Date | undefined {
  let best: Date | undefined;
  for (const it of items) {
    const d = isoOrUndefined(it.updatedAt);
    if (d && (!best || d > best)) best = d;
  }
  return best;
}

export function buildSitemap(input: SitemapInput): MetadataRoute.Sitemap {
  const origin = input.origin.replace(/\/$/, "");
  const abs = (path: string) => `${origin}${encodeURI(path)}`;
  const entries: MetadataRoute.Sitemap = [];
  const seen = new Set<string>();
  const push = (e: MetadataRoute.Sitemap[number]) => {
    if (seen.has(e.url)) return;
    seen.add(e.url);
    entries.push(e);
  };

  for (const path of STATIC_SITEMAP_PATHS) push({ url: abs(path) });

  for (const p of input.properties) {
    const slug = p.slug?.trim();
    if (!slug) continue;
    const img = imageUrl(origin, p.image);
    push({
      url: abs(`/catalog/${slug}`),
      lastModified: isoOrUndefined(p.updatedAt),
      ...(img ? { images: [img] } : {}),
    });
  }

  for (const [prefix, list] of [
    ["/articles/", input.articles],
    ["/districts/", input.guides],
  ] as const) {
    for (const a of list) {
      const slug = a.slug?.trim();
      if (!slug) continue;
      const img = imageUrl(origin, a.coverImage);
      push({
        url: abs(`${prefix}${slug}`),
        lastModified: isoOrUndefined(a.updatedAt) ?? isoOrUndefined(a.publishedAt),
        ...(img ? { images: [img] } : {}),
      });
    }
  }

  for (const path of listSeoLandingPaths()) {
    const [, city, segment] = path.split("/");
    if (!isCitySlug(city)) continue;
    const resolved = resolveCatalogSegment(city, segment);
    if (!resolved) continue;
    const items = filterPropertiesForLanding(input.properties, city, resolved);
    if (items.length === 0) continue;
    push({ url: abs(path), lastModified: newest(items) });
  }

  return entries;
}

/**
 * Strict JSON fetch for the sitemap: an API failure THROWS (→ 500, crawlers
 * retry) instead of returning [], which would publish a sitemap without any
 * listing — «a failed lookup is not an empty result» (CLAUDE.md).
 */
export async function fetchListStrict<T>(url: string, revalidate = 300): Promise<T[]> {
  const res = await fetch(url, { next: { revalidate } });
  if (!res.ok) throw new Error(`[sitemap] HTTP ${res.status} ${url}`);
  const data: unknown = await res.json();
  if (Array.isArray(data)) return data as T[];
  if (data && typeof data === "object" && Array.isArray((data as { results?: unknown }).results)) {
    return (data as { results: T[] }).results;
  }
  throw new Error(`[sitemap] unexpected payload ${url}`);
}
