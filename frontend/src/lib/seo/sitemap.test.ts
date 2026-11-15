import { describe, expect, it } from "vitest";
import type { CatalogPropertyItem } from "@/components/catalog/types";
import { buildSitemap, fetchListStrict } from "@/lib/seo/sitemap";

function prop(over: Partial<CatalogPropertyItem>): CatalogPropertyItem {
  return {
    id: 1,
    slug: "dom-gelendzhik-1",
    citySlug: "gelendzhik",
    propertyType: "house",
    image: "/media/properties/photos/medium/a.jpg",
    price: "40 000 000 ₽",
    title: "Дом",
    characteristics: "",
    location: "Геленджик",
    href: "/catalog/dom-gelendzhik-1",
    latitude: 0,
    longitude: 0,
    updatedAt: "2026-11-14T16:59:04.666Z",
    ...over,
  };
}

const map = buildSitemap({
  origin: "https://centreal.ru",
  properties: [
    prop({}),
    prop({ id: 2, slug: "dom-gelendzhik-2", image: "Фото объекта", updatedAt: "2026-11-10T00:00:00Z" }),
    prop({ id: 3, slug: "" }),
  ],
  articles: [
    { slug: "kak-kupit", updatedAt: "2026-07-18T22:38:42Z", publishedAt: "2026-07-01T00:00:00Z", coverImage: "/media/articles/covers/c.jpg" },
    { slug: "old", updatedAt: null, publishedAt: "2026-06-01T00:00:00Z", coverImage: null },
  ],
  guides: [{ slug: "gel-krinitsa", updatedAt: "2026-08-01T00:00:00Z", coverImage: null }],
});
const urls = map.map((e) => e.url);
const byUrl = (u: string) => map.find((e) => e.url === u)!;

describe("sitemap", () => {
  it("lists static public and legal pages", () => {
    for (const p of ["/", "/catalog", "/articles", "/districts", "/sell", "/privacy", "/cookies", "/consent", "/terms"]) {
      expect(urls).toContain(`https://centreal.ru${p}`);
    }
  });

  it("lists every published object with real lastmod and its cover image", () => {
    const e = byUrl("https://centreal.ru/catalog/dom-gelendzhik-1");
    expect(e.lastModified).toEqual(new Date("2026-11-14T16:59:04.666Z"));
    expect(e.images).toEqual(["https://centreal.ru/media/properties/photos/medium/a.jpg"]);
    expect(byUrl("https://centreal.ru/catalog/dom-gelendzhik-2").images).toBeUndefined();
    expect(urls.filter((u) => u.includes("/catalog/")).length).toBe(2); // the slug-less row is skipped
  });

  it("lists articles and guides, lastmod falling back to published_at", () => {
    expect(byUrl("https://centreal.ru/articles/kak-kupit").lastModified).toEqual(new Date("2026-07-18T22:38:42Z"));
    expect(byUrl("https://centreal.ru/articles/kak-kupit").images).toEqual(["https://centreal.ru/media/articles/covers/c.jpg"]);
    expect(byUrl("https://centreal.ru/articles/old").lastModified).toEqual(new Date("2026-06-01T00:00:00Z"));
    expect(urls).toContain("https://centreal.ru/districts/gel-krinitsa");
  });

  it("includes only landings that have listings", () => {
    expect(urls).toContain("https://centreal.ru/gelendzhik/kupit-dom");
    expect(byUrl("https://centreal.ru/gelendzhik/kupit-dom").lastModified).toEqual(new Date("2026-11-14T16:59:04.666Z"));
    expect(urls).not.toContain("https://centreal.ru/krasnodar/kupit-kvartiru");
    expect(urls).not.toContain("https://centreal.ru/gelendzhik/kupit-kvartiru");
  });

  it("never lists private pages, query URLs, duplicates or noise fields", () => {
    for (const u of urls) {
      expect(u).not.toMatch(/\?|\/crm|\/account|\/admin|\/api\/|\/favorites|\/compare/);
      expect(u.startsWith("https://centreal.ru/")).toBe(true);
    }
    expect(new Set(urls).size).toBe(urls.length);
    for (const e of map) {
      expect(e).not.toHaveProperty("changeFrequency");
      expect(e).not.toHaveProperty("priority");
    }
  });

  it("a failed API call throws instead of producing an empty sitemap", async () => {
    const orig = globalThis.fetch;
    globalThis.fetch = (async () => new Response("down", { status: 502 })) as typeof fetch;
    try {
      await expect(fetchListStrict("http://x/api/properties/")).rejects.toThrow(/HTTP 502/);
    } finally {
      globalThis.fetch = orig;
    }
  });
});
