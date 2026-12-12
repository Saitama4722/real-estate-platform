import Link from "next/link";
import type { CatalogPropertyItem } from "@/components/catalog/types";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { Container } from "@/components/layout/container";
import { SimilarProperties } from "@/components/property/SimilarProperties";
import { buildPropertyH1 } from "@/lib/propertySeo";
import type { PublicPropertyArchived } from "@/lib/publicProperty";

/**
 * Page of an ARCHIVED listing: 200 + noindex,follow (set in generateMetadata),
 * a clear «снят с продажи» notice and similar live objects, so an old link or
 * search result never dead-ends. The API sends no price, photos, address or
 * realtor for an archived listing (see PropertyArchivedPublicSerializer), so
 * none can be shown here. No lead form: there is nothing left to ask about.
 */

function asSimilarSeed(p: PublicPropertyArchived, slug: string): CatalogPropertyItem {
  const city = p.city?.slug;
  return {
    id: p.id,
    slug,
    citySlug: city === "krasnodar" || city === "gelendzhik" ? city : undefined,
    districtSlug: p.district?.slug,
    district: p.district?.name,
    propertyType: p.property_type,
    rooms: p.apartment_details?.rooms,
    image: "",
    price: "",
    title: buildPropertyH1(p),
    characteristics: "",
    location: "",
    href: `/catalog/${slug}`,
    latitude: 0,
    longitude: 0,
  };
}

export function ArchivedPropertyView({
  data,
  slug,
}: {
  data: PublicPropertyArchived;
  slug: string;
}) {
  const h1 = buildPropertyH1(data);
  const catalogHref = data.city?.slug
    ? `/catalog?city_slug=${encodeURIComponent(data.city.slug)}&property_type=${data.property_type}`
    : "/catalog";
  return (
    <div className="py-6 md:py-8">
      <Container>
        <Breadcrumbs
          items={[
            { label: "Главная", href: "/" },
            { label: "Каталог", href: "/catalog" },
            { label: h1 },
          ]}
        />
        <h1 className="mt-4 max-w-[760px] text-h2 tracking-tight text-fg text-pretty md:text-[34px] md:leading-[1.14]">
          {h1}
        </h1>
        <div
          role="status"
          className="mt-5 max-w-[760px] rounded-2xl border border-border bg-surface-raised px-5 py-4"
        >
          <p className="text-[17px] font-semibold text-fg">Объект продан или снят с продажи</p>
          <p className="mt-1.5 text-[15px] text-fg-secondary">
            Это объявление больше не активно. Посмотрите похожие предложения ниже или
            подберите объект в{" "}
            <Link href={catalogHref} className="text-brand hover:text-brand-hover">
              каталоге
            </Link>
            .
          </p>
        </div>
        <SimilarProperties current={asSimilarSeed(data, slug)} />
      </Container>
    </div>
  );
}
