import type { Metadata } from "next";
import { siteOrigin } from "@/lib/articleSeo";

/**
 * Shared page-metadata builder (docs/claude/seo.md).
 *
 * ⚠ Next.js merges `openGraph` / `twitter` SHALLOWLY: a page that sets its own
 * `openGraph` drops the root layout's `siteName` and `images` entirely. So every
 * public page builds its metadata HERE, which always emits the complete set:
 * absolute self-canonical, og:url/type/title/description/image/locale/site_name
 * and the twitter card. Robots go through `robots` (noindex pages still get OG,
 * which is harmless and keeps link previews working).
 */

export const SITE_NAME = "ЦЕНТРЕАЛЪ";
export const DEFAULT_OG_IMAGE = {
  url: "/og-image.png",
  width: 1200,
  height: 630,
  alt: "ЦЕНТРЕАЛЪ — недвижимость Краснодара и Геленджика",
};

/** Absolute URL on the public origin; `path` may already be absolute. */
export function absoluteUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const p = path.startsWith("/") ? path : `/${path}`;
  return `${siteOrigin()}${p}`;
}

/** Media/API paths are relative in production (local media); make them absolute. */
export function absoluteMediaUrl(src: string | null | undefined): string | undefined {
  const s = (src ?? "").trim();
  if (!s) return undefined;
  if (/^https?:\/\//i.test(s)) return s;
  if (!s.startsWith("/")) return undefined;
  return absoluteUrl(s);
}

export interface PageMetadataInput {
  title: string;
  description: string;
  /** Site path WITHOUT query string, e.g. "/catalog/dom-1". Becomes the canonical. */
  path: string;
  /** Canonical override when it differs from `path` (filtered catalog → landing). */
  canonicalPath?: string;
  /** Absolute or root-relative image; falls back to the brand OG image. */
  image?: { url: string; alt?: string; width?: number; height?: number };
  type?: "website" | "article";
  noindex?: boolean;
  /** `false` together with noindex for private pages. */
  follow?: boolean;
  /** Article dates for og:article. */
  publishedTime?: string;
  modifiedTime?: string;
}

export function buildPageMetadata(input: PageMetadataInput): Metadata {
  const url = absoluteUrl(input.path);
  const canonical = absoluteUrl(input.canonicalPath ?? input.path);
  const image = input.image
    ? {
        url: absoluteMediaUrl(input.image.url) ?? input.image.url,
        alt: input.image.alt ?? input.title,
        ...(input.image.width ? { width: input.image.width } : {}),
        ...(input.image.height ? { height: input.image.height } : {}),
      }
    : DEFAULT_OG_IMAGE;
  const og: NonNullable<Metadata["openGraph"]> =
    input.type === "article"
      ? {
          type: "article",
          ...(input.publishedTime ? { publishedTime: input.publishedTime } : {}),
          ...(input.modifiedTime ? { modifiedTime: input.modifiedTime } : {}),
          url,
          title: input.title,
          description: input.description,
          siteName: SITE_NAME,
          locale: "ru_RU",
          images: [image],
        }
      : {
          type: "website",
          url,
          title: input.title,
          description: input.description,
          siteName: SITE_NAME,
          locale: "ru_RU",
          images: [image],
        };
  return {
    title: input.title,
    description: input.description,
    alternates: { canonical },
    openGraph: og,
    twitter: {
      card: "summary_large_image",
      title: input.title,
      description: input.description,
      images: [image.url],
    },
    ...(input.noindex
      ? { robots: { index: false, follow: input.follow ?? true } }
      : {}),
  };
}

/** For private pages: noindex,nofollow and no canonical. */
export const PRIVATE_PAGE_ROBOTS: Metadata["robots"] = { index: false, follow: false };

/** Trim to a meta-description budget on a word boundary. */
export function clipText(s: string, maxLen = 160): string {
  const t = s.replace(/\s+/g, " ").trim();
  if (t.length <= maxLen) return t;
  const cut = t.slice(0, maxLen - 1);
  const sp = cut.lastIndexOf(" ");
  return `${(sp > maxLen * 0.6 ? cut.slice(0, sp) : cut).replace(/[,.;:\s]+$/, "")}…`;
}
