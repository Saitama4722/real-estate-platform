import type { MetadataRoute } from "next";
import { siteOrigin } from "@/lib/articleSeo";
import { getPublicApiBaseUrl } from "@/lib/publicProperty";
import {
  mapPublicListItemToCatalogItem,
  type PublicPropertyListItemRaw,
} from "@/lib/publicPropertyList";
import { buildSitemap, fetchListStrict } from "@/lib/seo/sitemap";

/*
 * Rendered on request over the 5-minute fetch data cache: the build container
 * cannot reach Django, and a sitemap frozen at build time would list nothing.
 * The contents are defined in lib/seo/sitemap.ts.
 */
export const dynamic = "force-dynamic";

interface ContentRaw {
  slug: string;
  updated_at?: string | null;
  published_at?: string | null;
  cover_image?: string | null;
}

const toContent = (r: ContentRaw) => ({
  slug: r.slug,
  updatedAt: r.updated_at,
  publishedAt: r.published_at,
  coverImage: r.cover_image,
});

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const api = getPublicApiBaseUrl();
  const [properties, articles, guides] = await Promise.all([
    fetchListStrict<PublicPropertyListItemRaw>(`${api}/properties/`),
    fetchListStrict<ContentRaw>(`${api}/articles/`),
    fetchListStrict<ContentRaw>(`${api}/locations/district-guides/`),
  ]);
  return buildSitemap({
    origin: siteOrigin() || "https://centreal.ru",
    properties: properties.map(mapPublicListItemToCatalogItem),
    articles: articles.map(toContent),
    guides: guides.map(toContent),
  });
}
