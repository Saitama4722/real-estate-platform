import type { CatalogCitySlug, CatalogPropertyItem } from "@/components/catalog/types";
import { formatGroupedNumber, formatPriceRub } from "@/lib/formatPrice";
import { getPublicApiBaseUrl } from "@/lib/publicProperty";
import { formatOldPrice, marketLabelFor } from "@/lib/propertyBadges";
import { formatArea, tidyDecimalsInText, type AreaField } from "@/lib/propertyArea";
import { buildLocationLine } from "@/lib/propertyLocation";

const CURRENCY_LABEL: Record<string, string> = {
  rub: "₽",
  usd: "$",
  eur: "€",
};

export interface PublicPropertyListItemRaw {
  id: number;
  title_generated: string;
  slug: string | null;
  property_type: "apartment" | "house" | "land" | "commercial";
  deal_type: string;
  market_type: string | null;
  price: string;
  old_price: string | null;
  currency: string;
  public_address_text: string;
  public_latitude: string | null;
  public_longitude: string | null;
  updated_at: string;
  /** Optional so payloads cached before the field shipped still parse. */
  published_at?: string | null;
  city: { id: number; name: string; slug: string } | null;
  district: { id: number; name: string; slug: string } | null;
  neighborhood: { id: number; name: string; slug: string } | null;
  residential_complex: { id: number; name: string; slug: string } | null;
  apartment_details: {
    rooms: number;
    area_total: string;
    floor: number;
    floors_total: number | null;
  } | null;
  house_details: {
    house_area: string;
    land_area: string;
    floors_total: number;
  } | null;
  land_plot_details: { land_area: string } | null;
  commercial_details: {
    commercial_type: string | null;
    area_total: string;
    floor: number | null;
    floors_total: number | null;
  } | null;
  preview_image: string | null;
  /** All photos of the property; the list itself only ever loads the cover. */
  photos_count?: number;
  is_price_reduced?: boolean;
  is_new?: boolean;
}

/*
 * Through the shared formatters (ASCII-space convention) — a direct Intl call
 * here shipped U+202F narrow no-break spaces onto every card (review finding
 * 14; the convention exists in CLAUDE.md's thousands-separator section).
 */
function formatListPrice(price: string, currency: string): string {
  const n = Number(price);
  if (currency === "rub" && Number.isFinite(n)) return formatPriceRub(n);
  const sym = CURRENCY_LABEL[currency] ?? currency;
  if (Number.isNaN(n)) return `${price} ${sym}`;
  return `${formatGroupedNumber(n)} ${sym}`;
}

function asCitySlug(slug: string | undefined): CatalogCitySlug | undefined {
  if (slug === "krasnodar" || slug === "gelendzhik") return slug;
  return undefined;
}

/** Cards stay compact: city, district (not a repeat), microdistrict, complex. No street. */
function locationLine(row: PublicPropertyListItemRaw): string {
  return buildLocationLine({
    city: row.city?.name,
    district: row.district?.name,
    neighborhood: row.neighborhood?.name,
    residentialComplex: row.residential_complex?.name,
    address: row.public_address_text,
  });
}

/** «54,5 м² • 3/9 этаж»: humanized, no «225.00» and no «3/null». */
function listingCharacteristics(row: PublicPropertyListItemRaw): string {
  const parts: string[] = [];
  const ad = row.apartment_details;
  const hd = row.house_details;
  const ld = row.land_plot_details;
  const cd = row.commercial_details;
  if (ad) {
    parts.push(`${ad.rooms} комн.`);
    parts.push(formatArea(Number(ad.area_total), "area_total"));
    parts.push(ad.floors_total ? `${ad.floor}/${ad.floors_total} этаж` : `${ad.floor} этаж`);
  } else if (hd) {
    parts.push(formatArea(Number(hd.house_area), "house_area"));
    parts.push(`участок ${formatArea(Number(hd.land_area), "land_area")}`);
  } else if (ld) {
    parts.push(formatArea(Number(ld.land_area), "land_area"));
  } else if (cd) {
    parts.push(formatArea(Number(cd.area_total), "area_total"));
  }
  return parts.join(" • ");
}

/** The headline area plus the field it came from, and a house's plot size. */
function areaFromDetails(row: PublicPropertyListItemRaw): {
  area?: number;
  areaField?: AreaField;
  landArea?: number;
} {
  if (row.apartment_details) {
    return {
      area: Number(row.apartment_details.area_total),
      areaField: "area_total",
    };
  }
  if (row.land_plot_details) {
    return {
      area: Number(row.land_plot_details.land_area),
      areaField: "land_area",
    };
  }
  if (row.commercial_details) {
    return {
      area: Number(row.commercial_details.area_total),
      areaField: "area_total",
    };
  }
  if (row.house_details) {
    const land = Number(row.house_details.land_area);
    return {
      area: Number(row.house_details.house_area),
      areaField: "house_area",
      // A house has BOTH, in different units — the card shows the plot too.
      landArea: Number.isFinite(land) && land > 0 ? land : undefined,
    };
  }
  return {};
}

export function mapPublicListItemToCatalogItem(row: PublicPropertyListItemRaw): CatalogPropertyItem {
  const pathSlug = (row.slug?.trim() || String(row.id)).trim();
  const lat = row.public_latitude != null ? Number(row.public_latitude) : 0;
  const lng = row.public_longitude != null ? Number(row.public_longitude) : 0;
  const image = row.preview_image?.trim() || "Фото объекта";

  return {
    id: row.id,
    slug: row.slug?.trim() || undefined,
    citySlug: asCitySlug(row.city?.slug),
    districtSlug: row.district?.slug,
    neighborhood: row.neighborhood?.name,
    neighborhoodSlug: row.neighborhood?.slug,
    residentialComplexSlug: row.residential_complex?.slug,
    image,
    price: formatListPrice(row.price, row.currency),
    title: tidyDecimalsInText(row.title_generated || "Объект"),
    characteristics: listingCharacteristics(row),
    location: locationLine(row),
    href: `/catalog/${pathSlug}`,
    latitude: Number.isFinite(lat) ? lat : 0,
    longitude: Number.isFinite(lng) ? lng : 0,
    updatedAt: row.updated_at,
    publishedAt: row.published_at ?? undefined,
    propertyType: row.property_type,
    rooms: row.apartment_details?.rooms,
    // ⚠ THE FIELD TRAVELS WITH THE VALUE. Four differently-united fields used
    // to collapse into one bare number here, and the card then appended a
    // hardcoded « м² » — which is how 8 соток became «8 м²».
    ...areaFromDetails(row),
    floor: row.apartment_details?.floor ?? row.commercial_details?.floor ?? undefined,
    totalFloors:
      row.apartment_details?.floors_total ??
      row.commercial_details?.floors_total ??
      row.house_details?.floors_total ??
      undefined,
    district: row.district?.name,
    isPriceReduced: row.is_price_reduced === true,
    isNew: row.is_new === true,
    oldPrice: formatOldPrice(row.old_price, row.price, (v) =>
      formatListPrice(v, row.currency),
    ),
    marketLabel: marketLabelFor(row.market_type),
  };
}

function normalizeListPayload(
  data: unknown,
): PublicPropertyListItemRaw[] {
  if (Array.isArray(data)) {
    return data as PublicPropertyListItemRaw[];
  }
  if (data && typeof data === "object" && "results" in data) {
    const r = (data as { results?: unknown }).results;
    if (Array.isArray(r)) return r as PublicPropertyListItemRaw[];
  }
  return [];
}

export interface PublicPropertiesListResult {
  items: CatalogPropertyItem[];
  /**
   * How many listings the Этаж preset dropped because the building height
   * (`floors_total`) is unknown. Read from the X-Hidden-Unknown-Floors
   * response header so the array response shape stays untouched. 0 when the
   * preset is inactive or nothing was dropped.
   */
  hiddenUnknownFloors: number;
  /**
   * True when the API could not be reached / answered non-OK and `items` is
   * an empty STAND-IN, not a real empty result. SEO code must not noindex on
   * it (a failed lookup is not an empty result — CLAUDE.md).
   */
  failed?: boolean;
}

/**
 * Published properties for каталог / карты / SEO-посадочных страниц, plus the
 * response metadata the catalog needs. Query-параметры совпадают с публичным
 * API Django (`city_slug`, `district_slug`, …).
 */
export async function fetchPublicPropertiesListWithMeta(options?: {
  searchParams?: Record<string, string | number | undefined>;
}): Promise<PublicPropertiesListResult> {
  const base = getPublicApiBaseUrl();
  const u = new URL(`${base}/properties/`);
  if (options?.searchParams) {
    for (const [k, v] of Object.entries(options.searchParams)) {
      if (v === undefined || v === "") continue;
      u.searchParams.set(k, String(v));
    }
  }
  try {
    const res = await fetch(u.toString(), { next: { revalidate: 60 } });
    if (!res.ok) {
      console.error("[fetchPublicPropertiesList] HTTP", res.status, u.toString());
      return { items: [], hiddenUnknownFloors: 0, failed: true };
    }
    const raw = await res.json();
    const hidden = Number(res.headers.get("x-hidden-unknown-floors") ?? "0");
    return {
      items: normalizeListPayload(raw).map(mapPublicListItemToCatalogItem),
      hiddenUnknownFloors: Number.isFinite(hidden) && hidden > 0 ? hidden : 0,
    };
  } catch (e) {
    console.error("[fetchPublicPropertiesList]", u.toString(), e);
    return { items: [], hiddenUnknownFloors: 0, failed: true };
  }
}

/** Items only — the shape every non-catalog consumer already expects. */
export async function fetchPublicPropertiesList(options?: {
  searchParams?: Record<string, string | number | undefined>;
}): Promise<CatalogPropertyItem[]> {
  return (await fetchPublicPropertiesListWithMeta(options)).items;
}
