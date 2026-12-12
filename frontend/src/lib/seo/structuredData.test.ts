import { describe, expect, it } from "vitest";
import type { PublicPropertyDetail } from "@/lib/publicProperty";
import { buildPropertyJsonLd } from "@/lib/propertyStructuredData";
import {
  buildArchivedPropertyTitle,
  buildPropertyMetaDescription,
  buildPropertyPageTitle,
  buildPropertyPhotoAltBase,
  photoAlt,
} from "@/lib/propertySeo";
import { buildArticleJsonLd } from "@/lib/articleSeo";
import {
  buildArticleLd,
  buildOrganizationJsonLd,
  buildWebSiteJsonLd,
  e164Phone,
  serializeJsonLd,
} from "@/lib/seo/structuredData";
import { buildBreadcrumbListJsonLd } from "@/components/layout/breadcrumbs";

function house(over: Partial<PublicPropertyDetail> = {}): PublicPropertyDetail {
  return {
    id: 188,
    slug: "dom-gelendzhik-krinitsa-188",
    title_generated: "Дом 270.00 м², участок 6.00 сот., Геленджик",
    property_type: "house",
    deal_type: "sale",
    price: "40000000.00",
    currency: "rub",
    public_address_text: "улица Сычугова",
    public_latitude: "44.384771",
    public_longitude: "38.346293",
    short_description: "",
    description: "Дом у моря",
    updated_at: "2026-11-14T16:59:04.666089Z",
    published_at: "2026-11-14T16:59:04.662854Z",
    city: { id: 2, name: "Геленджик", slug: "gelendzhik" },
    district: { id: 152, name: "Криница", slug: "gel-криница" },
    apartment_details: null,
    house_details: { house_area: "270.00", land_area: "6.00", floors_total: 2 },
    land_plot_details: null,
    commercial_details: null,
    photos: [
      { url: "/media/p/medium/a.jpg", large: "/media/p/large/a.jpg", sort_order: 0, is_main: true },
      { url: "/media/p/medium/b.jpg", sort_order: 1, is_main: false },
    ],
    videos: [],
    assigned_realtor: null,
    ...over,
  };
}

/** Round-trip through the exact string the page embeds. */
const roundTrip = (data: unknown) => JSON.parse(serializeJsonLd(data));

describe("property JSON-LD", () => {
  const ld = roundTrip(buildPropertyJsonLd(house(), "dom-gelendzhik-krinitsa-188"));

  it("is a RealEstateListing with an Offer in RUB", () => {
    expect(ld["@context"]).toBe("https://schema.org");
    expect(ld["@type"]).toBe("RealEstateListing");
    expect(ld.url).toBe("https://centreal.ru/catalog/dom-gelendzhik-krinitsa-188");
    expect(ld.offers).toMatchObject({ "@type": "Offer", price: 40000000, priceCurrency: "RUB" });
    expect(ld.datePosted).toBe("2026-11-14T16:59:04.662Z");
    expect(ld.dateModified).toBe("2026-11-14T16:59:04.666Z");
  });

  it("has ABSOLUTE images (they were always dropped before)", () => {
    expect(ld.image).toEqual(["https://centreal.ru/media/p/large/a.jpg", "https://centreal.ru/media/p/medium/b.jpg"]);
  });

  it("describes the house with address, geo and sizes", () => {
    const item = ld.offers.itemOffered;
    expect(item["@type"]).toBe("House");
    expect(item.address).toMatchObject({ addressLocality: "Геленджик", streetAddress: "улица Сычугова", addressCountry: "RU" });
    expect(item.geo).toMatchObject({ latitude: 44.384771, longitude: 38.346293 });
    expect(item.floorSize).toMatchObject({ value: 270, unitCode: "MTK" });
  });

  it("apartment / land types", () => {
    const apt = roundTrip(buildPropertyJsonLd(house({ property_type: "apartment", house_details: null, apartment_details: { rooms: 2, area_total: "54.5", floor: 3, floors_total: 9 } }), "x"));
    expect(apt.offers.itemOffered).toMatchObject({ "@type": "Apartment", numberOfRooms: 2, floorLevel: "3" });
    const land = roundTrip(buildPropertyJsonLd(house({ property_type: "land", house_details: null, land_plot_details: { land_area: "8" } }), "x"));
    expect(land.offers.itemOffered["@type"]).toBe("Place");
  });

  it("never invents ratings or reviews", () => {
    const s = serializeJsonLd(buildPropertyJsonLd(house(), "x"));
    expect(s).not.toMatch(/aggregateRating|review/i);
  });
});

describe("property texts", () => {
  it("title carries type, size, place and price — unique per listing", () => {
    expect(buildPropertyPageTitle(house())).toBe("Купить дом 270 м², участок 6 сот. в Геленджике, Криница — 40 000 000 ₽");
    expect(buildPropertyPageTitle(house({ price: "33900000.00", house_details: { house_area: "431", land_area: "12.3", floors_total: 2 } }))).not.toBe(
      buildPropertyPageTitle(house()),
    );
  });
  it("description ≤160 with street and price", () => {
    const d = buildPropertyMetaDescription(house());
    expect(d.length).toBeLessThanOrEqual(160);
    expect(d).toContain("улица Сычугова");
    expect(d).toContain("40 000 000 ₽");
  });
  it("archived title says so", () => {
    expect(buildArchivedPropertyTitle(house())).toMatch(/снят с продажи$/);
  });
  it("photo alt from data plus index", () => {
    const base = buildPropertyPhotoAltBase(house());
    expect(base).toBe("Дом 270 м², участок 6 сот., Геленджик, Криница");
    expect(photoAlt(base, 1, 6)).toBe(`${base} — фото 2 из 6`);
    expect(photoAlt("", 0, 1)).toBe("");
  });
});

describe("site-wide and article JSON-LD", () => {
  it("organization is a RealEstateAgent serving both cities, phone only when real", () => {
    const org = roundTrip(buildOrganizationJsonLd("+79283330837"));
    expect(org["@type"]).toBe("RealEstateAgent");
    expect(org.telephone).toBe("+79283330837");
    expect(org.areaServed.map((c: { name: string }) => c.name)).toEqual(["Краснодар", "Геленджик"]);
    expect(org.logo).toMatch(/^https:\/\/centreal\.ru\//);
    expect(roundTrip(buildOrganizationJsonLd("")).telephone).toBeUndefined();
    expect(e164Phone("8 (928) 333-08-37")).toBe("+79283330837");
  });
  it("website references the organization", () => {
    const ws = roundTrip(buildWebSiteJsonLd());
    expect(ws).toMatchObject({ "@type": "WebSite", url: "https://centreal.ru/", publisher: { "@id": "https://centreal.ru/#organization" } });
  });
  it("article has headline, image, both dates, author and publisher", () => {
    const a = roundTrip(
      buildArticleJsonLd({
        slug: "s", title: "Заголовок", excerpt: "Анонс", intro: "", sections: [], conclusionTitle: "", conclusion: "",
        category: "", publishedAt: "2026-07-01T00:00:00Z", updatedAt: "2026-07-18T00:00:00Z", coverImage: "/media/c.jpg",
      }),
    );
    expect(a).toMatchObject({
      "@type": "Article",
      headline: "Заголовок",
      image: ["https://centreal.ru/media/c.jpg"],
      datePublished: "2026-07-01T00:00:00Z",
      dateModified: "2026-07-18T00:00:00Z",
      author: { "@type": "Organization" },
      publisher: { "@type": "Organization", logo: { "@type": "ImageObject" } },
    });
    expect(roundTrip(buildArticleLd({ url: "u", headline: "h", description: "d" })).image[0]).toBe("https://centreal.ru/og-image.png");
  });
  it("breadcrumbs match the visible items, absolute URLs", () => {
    const b = roundTrip(buildBreadcrumbListJsonLd([{ label: "Главная", href: "/" }, { label: "Каталог", href: "/catalog" }, { label: "Дом" }]));
    expect(b.itemListElement).toEqual([
      { "@type": "ListItem", position: 1, name: "Главная", item: "https://centreal.ru/" },
      { "@type": "ListItem", position: 2, name: "Каталог", item: "https://centreal.ru/catalog" },
      { "@type": "ListItem", position: 3, name: "Дом" },
    ]);
  });
  it("serializer cannot be broken out of by CMS text", () => {
    const s = serializeJsonLd({ d: "</script><script>alert(1)</script>" });
    expect(s).not.toContain("</script>");
    expect(JSON.parse(s).d).toBe("</script><script>alert(1)</script>");
  });
});
