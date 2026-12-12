import type { PublicPropertyDetail } from "@/lib/publicProperty";
import { siteOrigin } from "@/lib/articleSeo";
import { formatGroupedNumber, formatPriceRub } from "@/lib/formatPrice";
import { formatAreaNumber } from "@/lib/propertyArea";
import { clipText } from "@/lib/seo/site";

export function propertyPageCanonicalUrl(pathSlug: string): string {
  const s = pathSlug.trim();
  return `${siteOrigin()}/catalog/${encodeURI(s)}`;
}

const CURRENCY_LABEL: Record<string, string> = {
  rub: "₽",
  usd: "$",
  eur: "€",
};

/**
 * The fields the SEO texts need. Both the full detail payload and the minimal
 * ARCHIVED payload (`PublicPropertyArchived`) satisfy it structurally.
 */
export interface PropertySeoSubject {
  property_type: PublicPropertyDetail["property_type"];
  city: { name: string } | null;
  district: { name: string } | null;
  apartment_details: { rooms: number; area_total: string } | null;
  house_details: { house_area: string; land_area: string } | null;
  land_plot_details: { land_area: string } | null;
  commercial_details: { area_total: string } | null;
}

function cityName(p: PropertySeoSubject): string {
  return p.city?.name?.trim() || "";
}

function districtName(p: PropertySeoSubject): string {
  const d = p.district?.name?.trim() || "";
  return d && d.toLowerCase() !== cityName(p).toLowerCase() ? d : "";
}

/** «, район Голубая бухта»; nothing when the district only repeats the city. */
function districtSuffix(p: PropertySeoSubject): string {
  const d = districtName(p);
  return d ? `, район ${d}` : "";
}

/** «в Геленджике»: the two catalog cities decline; any other name stays as is. */
const CITY_PREPOSITIONAL: Record<string, string> = {
  Краснодар: "Краснодаре",
  Геленджик: "Геленджике",
};

function inCity(p: PropertySeoSubject): string {
  const c = cityName(p);
  return c ? ` в ${CITY_PREPOSITIONAL[c] ?? c}` : "";
}

/**
 * «270.00» → «270», «1.30» → «1,3».
 * ⚠ The old body was `String(n).replace(/\.?0+$/, "")`, which strips trailing zeros
 * of an INTEGER too: 270 became «27» and 80 became «8», so a 270 m² house had the
 * H1 «Дом 27 м²» (and the same text in the meta description and JSON-LD name).
 */
function formatDecimal(v: string): string {
  const n = Number(v);
  if (Number.isNaN(n)) return String(v);
  return formatAreaNumber(n);
}

function typePhraseNominative(p: PropertySeoSubject): string {
  const ad = p.apartment_details;
  const ld = p.land_plot_details;
  switch (p.property_type) {
    case "apartment":
      return ad?.rooms != null ? `${ad.rooms}-комнатная квартира` : "Квартира";
    case "house":
      return "Дом";
    case "land":
      return ld?.land_area != null ? `Участок ${formatDecimal(ld.land_area)} сот.` : "Участок";
    case "commercial":
      return "Коммерческое помещение";
    default:
      return "Объект недвижимости";
  }
}

function typePhraseAccusative(p: PropertySeoSubject): string {
  const ad = p.apartment_details;
  switch (p.property_type) {
    case "apartment":
      return ad?.rooms != null ? `${ad.rooms}-комнатную квартиру` : "квартиру";
    case "house":
      return "дом";
    case "land":
      return "участок";
    case "commercial":
      return "коммерческое помещение";
    default:
      return "объект недвижимости";
  }
}

/** «54 м²» / «270 м², участок 6 сот.» / «6 сот.» — empty when unknown. */
function sizePhrase(p: PropertySeoSubject): string {
  const ad = p.apartment_details;
  const hd = p.house_details;
  const ld = p.land_plot_details;
  const cd = p.commercial_details;
  if (p.property_type === "apartment" && ad?.area_total) return `${formatDecimal(ad.area_total)} м²`;
  if (p.property_type === "house" && hd) {
    return `${formatDecimal(hd.house_area)} м², участок ${formatDecimal(hd.land_area)} сот.`;
  }
  if (p.property_type === "land" && ld) return `${formatDecimal(ld.land_area)} сот.`;
  if (p.property_type === "commercial" && cd?.area_total) return `${formatDecimal(cd.area_total)} м²`;
  return "";
}

/** SEO H1: тип, комнаты/площадь при наличии, город, район. */
export function buildPropertyH1(p: PropertySeoSubject): string {
  const type = typePhraseNominative(p);
  const loc = inCity(p);
  const dist = districtSuffix(p);
  if (p.property_type === "apartment") {
    return `${type}${loc}${dist}`;
  }
  if (p.property_type === "house" && p.house_details) {
    const ha = formatDecimal(p.house_details.house_area);
    const la = formatDecimal(p.house_details.land_area);
    return `Дом ${ha} м², участок ${la} сот.${loc}${dist}`;
  }
  if (p.property_type === "commercial" && p.commercial_details?.area_total) {
    const a = formatDecimal(p.commercial_details.area_total);
    return `Коммерческое помещение ${a} м²${loc}${dist}`;
  }
  return `${type}${loc}${dist}`;
}

/*
 * Through the shared formatters (ASCII-space convention, review finding 14) —
 * this and the list mapper's formatListPrice must render an identical string
 * for the same amount, or the same card differs between the list and
 * favorites/compare hydration paths.
 */
export function formatPropertyPrice(p: Pick<PublicPropertyDetail, "price" | "currency">): string {
  const n = Number(p.price);
  if (p.currency === "rub" && Number.isFinite(n)) return formatPriceRub(n);
  const sym = CURRENCY_LABEL[p.currency] ?? p.currency;
  if (Number.isNaN(n)) return `${p.price} ${sym}`;
  return `${formatGroupedNumber(n)} ${sym}`;
}

/**
 * Meta title from real data, unique per listing in practice:
 * «Купить дом 270 м², участок 6 сот. в Геленджике, Криница — 40 000 000 ₽».
 * The old template («Купить дом в Геленджике — цена, фото, описание») was
 * IDENTICAL for every house in a city. Over ~75 characters the district goes
 * first, then the size, never the price.
 */
export function buildPropertyPageTitle(p: PublicPropertyDetail): string {
  const size = sizePhrase(p);
  const district = districtName(p);
  const price = formatPropertyPrice(p);
  const variants = [
    [size, district],
    [size, ""],
    ["", district],
    ["", ""],
  ];
  let title = "";
  for (const [s, d] of variants) {
    title = `Купить ${typePhraseAccusative(p)}${s ? ` ${s}` : ""}${inCity(p)}${d ? `, ${d}` : ""} — ${price}`;
    if (title.length <= 75) return title;
  }
  return title;
}

/** Meta description ≤160 characters: what, where, street, price, call to action. */
export function buildPropertyMetaDescription(p: PublicPropertyDetail): string {
  const size = sizePhrase(p);
  const what = `${typePhraseNominative(p)}${size && p.property_type !== "land" ? ` ${size}` : ""}`;
  const street = p.public_address_text?.trim();
  const where = `${inCity(p)}${districtSuffix(p)}${street ? `, ${street}` : ""}`;
  const s = `Продаётся ${what.charAt(0).toLowerCase()}${what.slice(1)}${where}. Цена ${formatPropertyPrice(p)}. Фото, характеристики и заявка риэлтору на сайте ЦЕНТРЕАЛЪ.`;
  return clipText(s, 160);
}

export function buildArchivedPropertyTitle(p: PropertySeoSubject): string {
  return `${buildPropertyH1(p)} — снят с продажи`;
}

export function buildArchivedPropertyDescription(p: PropertySeoSubject): string {
  return clipText(
    `${buildPropertyH1(p)}: объект продан или снят с продажи. Посмотрите похожие предложения в каталоге ЦЕНТРЕАЛЪ.`,
    160,
  );
}

/**
 * Alt text for a listing photo: type, size, place and the photo's number.
 * «2-комнатная квартира 54 м², Краснодар, Юбилейный — фото 3 из 8».
 */
export function buildPropertyPhotoAltBase(p: PropertySeoSubject): string {
  const size = sizePhrase(p);
  const type = typePhraseNominative(p);
  const head = p.property_type === "land" ? type : `${type}${size ? ` ${size}` : ""}`;
  const place = [cityName(p), districtName(p)].filter(Boolean).join(", ");
  return place ? `${head}, ${place}` : head;
}

export function photoAlt(base: string, index: number, total: number): string {
  if (!base) return "";
  return total > 1 ? `${base} — фото ${index + 1} из ${total}` : `${base} — фото`;
}
