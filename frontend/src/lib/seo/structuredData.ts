import { absoluteMediaUrl, absoluteUrl, SITE_NAME } from "@/lib/seo/site";

/**
 * Site-wide JSON-LD (rendered once in the root layout) and the shared
 * publisher reference used by Article nodes. Real data only: no ratings, no
 * reviews, no address we do not have (docs/claude/seo.md → Structured data).
 */

export const ORGANIZATION_ID_PATH = "/#organization";
export const WEBSITE_ID_PATH = "/#website";

export function organizationId(): string {
  return absoluteUrl(ORGANIZATION_ID_PATH);
}

/** E.164 «+7XXXXXXXXXX» from the stored agency phone, or undefined. */
export function e164Phone(raw: string | null | undefined): string | undefined {
  const digits = (raw ?? "").replace(/\D/g, "");
  if (digits.length === 11 && (digits.startsWith("7") || digits.startsWith("8"))) {
    return `+7${digits.slice(1)}`;
  }
  if (digits.length === 10) return `+7${digits}`;
  return undefined;
}

export function buildOrganizationJsonLd(agencyPhone?: string | null): Record<string, unknown> {
  const phone = e164Phone(agencyPhone);
  return {
    "@context": "https://schema.org",
    "@type": "RealEstateAgent",
    "@id": organizationId(),
    name: SITE_NAME,
    url: absoluteUrl("/"),
    logo: absoluteUrl("/icon-512.png"),
    image: absoluteUrl("/og-image.png"),
    ...(phone ? { telephone: phone } : {}),
    areaServed: [
      { "@type": "City", name: "Краснодар" },
      { "@type": "City", name: "Геленджик" },
    ],
  };
}

export function buildWebSiteJsonLd(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": absoluteUrl(WEBSITE_ID_PATH),
    name: SITE_NAME,
    url: absoluteUrl("/"),
    inLanguage: "ru-RU",
    publisher: { "@id": organizationId() },
  };
}

/** Publisher block for Article / BlogPosting nodes. */
export function publisherRef(): Record<string, unknown> {
  return {
    "@type": "Organization",
    "@id": organizationId(),
    name: SITE_NAME,
    logo: { "@type": "ImageObject", url: absoluteUrl("/icon-512.png") },
  };
}

export interface ArticleLdInput {
  url: string;
  headline: string;
  description: string;
  datePublished?: string | null;
  dateModified?: string | null;
  image?: string | null;
}

export function buildArticleLd(input: ArticleLdInput): Record<string, unknown> {
  const image = absoluteMediaUrl(input.image) ?? absoluteUrl("/og-image.png");
  const published = input.datePublished || undefined;
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: input.headline.trim().slice(0, 110),
    description: input.description.trim(),
    image: [image],
    ...(published ? { datePublished: published } : {}),
    ...(input.dateModified || published
      ? { dateModified: input.dateModified || published }
      : {}),
    mainEntityOfPage: { "@type": "WebPage", "@id": input.url },
    url: input.url,
    inLanguage: "ru-RU",
    author: { "@type": "Organization", "@id": organizationId(), name: SITE_NAME, url: absoluteUrl("/") },
    publisher: publisherRef(),
  };
}

/**
 * JSON for a <script type="application/ld+json">. `<` is escaped so text from
 * the CMS («</script>» in a description) cannot close the tag early.
 */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
