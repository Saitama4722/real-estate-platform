import { describe, expect, it } from "vitest";
import type { CatalogPropertyItem } from "@/components/catalog/types";
import { buildCatalogMetadata, catalogCanonicalPath, pluralListings } from "@/lib/seo/catalogSeo";
import { buildLandingMetadata, resolveCatalogSegment } from "@/lib/catalogSeoLanding";

const item = (price: string) => ({ price }) as CatalogPropertyItem;

describe("catalog canonical policy", () => {
  it("clean /catalog stays self-canonical", () => {
    expect(catalogCanonicalPath({})).toBe("/catalog");
  });
  it("city + type (plus sort/view/page) canonicalises to the SEO landing", () => {
    expect(catalogCanonicalPath({ city_slug: "gelendzhik", property_type: "house" })).toBe("/gelendzhik/kupit-dom");
    expect(catalogCanonicalPath({ city_slug: "krasnodar", property_type: "apartment", sort: "price_asc", view: "map", page: "2" })).toBe("/krasnodar/kupit-kvartiru");
  });
  it("any other filter set canonicalises to /catalog", () => {
    expect(catalogCanonicalPath({ property_type: "house" })).toBe("/catalog");
    expect(catalogCanonicalPath({ city_slug: "krasnodar", property_type: "house", price_max: "5000000" })).toBe("/catalog");
    expect(catalogCanonicalPath({ city_slug: "moskva", property_type: "house" })).toBe("/catalog");
    expect(catalogCanonicalPath({ sort: "price_asc" })).toBe("/catalog");
  });
});

describe("catalog metadata", () => {
  it("builds title and description from filters and real results", () => {
    const m = buildCatalogMetadata({ city_slug: "gelendzhik", property_type: "house" }, [item("40 000 000 ₽"), item("33 900 000 ₽")]);
    expect(m.title).toBe("Дома в Геленджике — каталог ЦЕНТРЕАЛЪ");
    expect(m.description).toContain("2 объявления");
    expect(m.description).toContain("от 33 900 000 ₽");
    expect(m.alternates?.canonical).toBe("https://centreal.ru/gelendzhik/kupit-dom");
    expect(m.robots).toBeUndefined();
  });
  it("an empty filtered result is noindex,follow", () => {
    const m = buildCatalogMetadata({ property_type: "land", city_slug: "krasnodar" }, []);
    expect(m.robots).toEqual({ index: false, follow: true });
  });
  it("an API outage (empty stand-in) never produces noindex", () => {
    const m = buildCatalogMetadata({ property_type: "land" }, [], { fetchFailed: true });
    expect(m.robots).toBeUndefined();
  });
  it("the unfiltered catalog is never noindexed, even when empty", () => {
    expect(buildCatalogMetadata({}, []).robots).toBeUndefined();
  });
  it("plural forms", () => {
    expect([1, 2, 5, 11, 21, 22, 25].map(pluralListings)).toEqual([
      "1 объявление", "2 объявления", "5 объявлений", "11 объявлений", "21 объявление", "22 объявления", "25 объявлений",
    ]);
  });
});

describe("landing metadata", () => {
  const resolved = resolveCatalogSegment("krasnodar", "kupit-dom")!;
  it("empty landing is noindex,follow with a self canonical", () => {
    const m = buildLandingMetadata({ city: "krasnodar", catalogSegment: "kupit-dom", resolved, items: [] });
    expect(m.robots).toEqual({ index: false, follow: true });
    expect(m.alternates?.canonical).toBe("https://centreal.ru/krasnodar/kupit-dom");
  });
  it("non-empty landing is indexable and its description has the count", () => {
    const m = buildLandingMetadata({ city: "krasnodar", catalogSegment: "kupit-dom", resolved, items: [item("9 000 000 ₽")] });
    expect(m.robots).toBeUndefined();
    expect(m.description).toContain("1 объявление");
    expect((m.openGraph as { url?: string }).url).toBe("https://centreal.ru/krasnodar/kupit-dom");
  });
});
