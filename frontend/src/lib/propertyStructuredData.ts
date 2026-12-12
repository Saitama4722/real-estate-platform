import type { PublicPropertyDetail } from "@/lib/publicProperty";
import { buildPropertyH1, propertyPageCanonicalUrl } from "@/lib/propertySeo";
import { absoluteMediaUrl } from "@/lib/seo/site";
import { organizationId } from "@/lib/seo/structuredData";

const CURRENCY_CODE: Record<string, string> = {
  rub: "RUB",
  usd: "USD",
  eur: "EUR",
};

const REGION = "Краснодарский край";

function num(v: string | number | null | undefined): number | undefined {
  if (v === null || v === undefined || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function isoDate(v: string | null | undefined): string | undefined {
  if (!v) return undefined;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

function sqm(value: number): Record<string, unknown> {
  return { "@type": "QuantitativeValue", value, unitCode: "MTK", unitText: "м²" };
}

/** Land in «сотки» (1 сотка = 100 м²), shown as a PropertyValue. */
function landArea(sotok: number): Record<string, unknown> {
  return {
    "@type": "PropertyValue",
    name: "Площадь участка",
    value: sotok,
    unitText: "сот.",
  };
}

/**
 * The thing being sold: Apartment / House / Place (land, commercial). Only
 * fields the listing really has.
 */
function itemOffered(p: PublicPropertyDetail): Record<string, unknown> {
  const address: Record<string, unknown> = {
    "@type": "PostalAddress",
    addressCountry: "RU",
    addressRegion: REGION,
  };
  if (p.city?.name) address.addressLocality = p.city.name;
  const street = p.public_address_text?.trim();
  if (street) address.streetAddress = street;

  const node: Record<string, unknown> = { name: buildPropertyH1(p), address };
  const lat = num(p.public_latitude);
  const lng = num(p.public_longitude);
  if (lat !== undefined && lng !== undefined) {
    node.geo = { "@type": "GeoCoordinates", latitude: lat, longitude: lng };
  }

  const ad = p.apartment_details;
  const hd = p.house_details;
  const ld = p.land_plot_details;
  const cd = p.commercial_details;
  if (p.property_type === "apartment" && ad) {
    node["@type"] = "Apartment";
    const area = num(ad.area_total);
    if (area) node.floorSize = sqm(area);
    if (ad.rooms) node.numberOfRooms = ad.rooms;
    if (ad.floor) node.floorLevel = String(ad.floor);
  } else if (p.property_type === "house" && hd) {
    node["@type"] = "House";
    const area = num(hd.house_area);
    if (area) node.floorSize = sqm(area);
    const land = num(hd.land_area);
    if (land) node.additionalProperty = [landArea(land)];
  } else if (p.property_type === "land" && ld) {
    node["@type"] = "Place";
    const land = num(ld.land_area);
    if (land) node.additionalProperty = [landArea(land)];
  } else if (p.property_type === "commercial" && cd) {
    node["@type"] = "Place";
    const area = num(cd.area_total);
    if (area) {
      node.additionalProperty = [
        { "@type": "PropertyValue", name: "Площадь", value: area, unitCode: "MTK", unitText: "м²" },
      ];
    }
  } else {
    node["@type"] = "Place";
  }
  return node;
}

/**
 * schema.org `RealEstateListing` for a PUBLISHED property: the listing page,
 * its Offer (price in the listing currency) and the offered object.
 * Replaces the old `Product` node, whose `image` was always empty in
 * production: photo URLs are root-relative (`/media/...`) and the old code kept
 * absolute ones only. They are made absolute here.
 */
export function buildPropertyJsonLd(
  p: PublicPropertyDetail,
  pathSlug: string,
): Record<string, unknown> {
  const url = propertyPageCanonicalUrl(pathSlug);
  const desc = (p.description || p.short_description || "").trim();
  const images = p.photos
    .map((x) => absoluteMediaUrl(x.large || x.url))
    .filter((x): x is string => Boolean(x))
    // Server order (main first); search engines need only a few.
    .slice(0, 10);

  const priceNum = Number(p.price);
  const offer: Record<string, unknown> = {
    "@type": "Offer",
    url,
    priceCurrency: CURRENCY_CODE[p.currency] ?? p.currency.toUpperCase(),
    availability: "https://schema.org/InStock",
    businessFunction: "http://purl.org/goodrelations/v1#Sell",
    offeredBy: { "@id": organizationId() },
    itemOffered: itemOffered(p),
  };
  if (Number.isFinite(priceNum) && priceNum > 0) offer.price = priceNum;

  const node: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "RealEstateListing",
    name: buildPropertyH1(p),
    url,
    inLanguage: "ru-RU",
    offers: offer,
  };
  if (desc) node.description = desc.slice(0, 5000);
  if (images.length > 0) node.image = images;
  const posted = isoDate(p.published_at);
  if (posted) node.datePosted = posted;
  const modified = isoDate(p.updated_at);
  if (modified) node.dateModified = modified;
  return node;
}
