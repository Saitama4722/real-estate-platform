import type { Metadata } from "next";
import type { CatalogPropertyItem } from "@/components/catalog/types";
import { buildPageMetadata, clipText } from "@/lib/seo/site";

/**
 * Catalog indexing policy (docs/claude/seo.md → «Canonical policy»):
 * - `/catalog` with ANY query string canonicalises to a clean URL: the SEO
 *   landing `/{city}/{segment}` when the filters are exactly city + type (plus
 *   presentation params), otherwise `/catalog`. Sorting, view and page never
 *   create an indexable URL of their own; Yandex is also told so by Clean-param.
 * - A filter combination with ZERO results is noindex,follow (empty search).
 * - Landing pages with zero listings are noindex,follow and left out of the
 *   sitemap until a listing appears (lib/seo/sitemap.ts).
 */

type TypeKey = NonNullable<CatalogPropertyItem["propertyType"]>;

const TYPE_TO_SEGMENT: Record<TypeKey, string> = {
  apartment: "kupit-kvartiru",
  house: "kupit-dom",
  land: "kupit-uchastok",
  commercial: "kupit-kommercheskuyu-nedvizhimost",
};

const TYPE_PLURAL: Record<TypeKey, string> = {
  apartment: "Квартиры",
  house: "Дома",
  land: "Участки",
  commercial: "Коммерческая недвижимость",
};

const TYPE_GENITIVE_PLURAL: Record<TypeKey, string> = {
  apartment: "квартир",
  house: "домов",
  land: "участков",
  commercial: "коммерческих помещений",
};

const CITY_IN: Record<string, string> = {
  krasnodar: "в Краснодаре",
  gelendzhik: "в Геленджике",
};

/** Parameters that only change the presentation of the same set. */
const PRESENTATION_PARAMS = new Set(["sort", "view", "page"]);

type SearchRecord = Record<string, string | string[] | undefined>;

function first(sp: SearchRecord, key: string): string {
  const v = sp[key];
  return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
}

function isTypeKey(v: string): v is TypeKey {
  return v in TYPE_TO_SEGMENT;
}

/** «1 объявление», «2 объявления», «5 объявлений». */
export function pluralListings(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  const word =
    mod10 === 1 && mod100 !== 11
      ? "объявление"
      : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)
        ? "объявления"
        : "объявлений";
  return `${n} ${word}`;
}

/** The clean canonical path for a /catalog query (see the policy above). */
export function catalogCanonicalPath(sp: SearchRecord): string {
  const keys = Object.keys(sp).filter((k) => first(sp, k) !== "" && !PRESENTATION_PARAMS.has(k));
  const type = first(sp, "property_type");
  const city = first(sp, "city_slug");
  const onlyCityAndType =
    keys.length === 2 && keys.includes("property_type") && keys.includes("city_slug");
  if (onlyCityAndType && isTypeKey(type) && city in CITY_IN) {
    return `/${city}/${TYPE_TO_SEGMENT[type]}`;
  }
  return "/catalog";
}

function minPriceRub(items: CatalogPropertyItem[]): number | undefined {
  let best: number | undefined;
  for (const it of items) {
    const n = Number(String(it.price).replace(/[^\d]/g, ""));
    if (Number.isFinite(n) && n > 0 && (best === undefined || n < best)) best = n;
  }
  return best;
}

function rub(n: number): string {
  return `${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ")} ₽`;
}

export function buildCatalogMetadata(
  sp: SearchRecord,
  items: CatalogPropertyItem[],
  opts: { fetchFailed?: boolean } = {},
): Metadata {
  const type = first(sp, "property_type");
  const city = first(sp, "city_slug");
  const typeOk = isTypeKey(type);
  const where = CITY_IN[city] ?? "в Краснодаре и Геленджике";
  const subject = typeOk ? TYPE_PLURAL[type] : "Недвижимость";
  const title = `${subject} ${where} — каталог ЦЕНТРЕАЛЪ`;

  const what = typeOk ? TYPE_GENITIVE_PLURAL[type] : "квартир, домов, участков и коммерческих помещений";
  const min = minPriceRub(items);
  const description = items.length
    ? clipText(
        `${pluralListings(items.length)} о продаже ${what} ${where}${min ? `, цены от ${rub(min)}` : ""}. Фото, характеристики и заявка риэлтору онлайн в каталоге ЦЕНТРЕАЛЪ.`,
      )
    : clipText(`Каталог продажи ${what} ${where} от агентства ЦЕНТРЕАЛЪ: цены, фото и характеристики объектов.`);

  const hasFilters = Object.keys(sp).some((k) => first(sp, k) !== "" && !PRESENTATION_PARAMS.has(k));
  return buildPageMetadata({
    title,
    description,
    path: "/catalog",
    canonicalPath: catalogCanonicalPath(sp),
    // Empty filtered result = empty search: keep crawlers out, links followed.
    // Never on an API outage: an empty stand-in is not an empty search.
    noindex: hasFilters && items.length === 0 && !opts.fetchFailed,
  });
}

/** Landing description from the listings it actually shows. */
export function buildLandingDescription(heading: string, items: CatalogPropertyItem[]): string {
  if (!items.length) {
    return clipText(`${heading}: новые объявления появляются в каталоге ЦЕНТРЕАЛЪ. Оставьте заявку — риэлтор подберёт вариант.`);
  }
  const min = minPriceRub(items);
  return clipText(
    `${heading}: ${pluralListings(items.length)}${min ? `, цены от ${rub(min)}` : ""}. Фото, характеристики, расположение и заявка риэлтору на сайте ЦЕНТРЕАЛЪ.`,
  );
}
