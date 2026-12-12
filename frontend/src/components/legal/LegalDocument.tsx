import Link from "next/link";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { Container } from "@/components/layout/container";
import { PageHeading } from "@/components/layout/page-heading";
import { formatLegalDate, isPlaceholder, LEGAL_OPERATOR, LEGAL_PATHS } from "@/config/legal";

/**
 * Shared layout of the three 152-ФЗ documents (/privacy, /cookies, /consent).
 * Text lives in the pages; the operator block and the dates come from
 * src/config/legal.ts, the ONE place to fill in the operator's details.
 */

export function LegalSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-xl font-semibold text-gray-900">{title}</h2>
      <div className="space-y-2 text-sm leading-relaxed md:text-base">{children}</div>
    </section>
  );
}

export function LegalList({ items }: { items: React.ReactNode[] }) {
  return (
    <ul className="list-disc space-y-1 pl-5 text-sm md:text-base">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  );
}

/** A value from config; a placeholder is highlighted so it cannot pass for data. */
function Field({ value }: { value: string }) {
  return isPlaceholder(value) ? (
    <mark className="rounded bg-amber-100 px-1 text-amber-900">{value}</mark>
  ) : (
    <>{value}</>
  );
}

export function OperatorDetails() {
  const o = LEGAL_OPERATOR;
  return (
    <LegalList
      items={[
        <>Наименование: <Field value={o.name} /></>,
        <>ИНН: <Field value={o.inn} /></>,
        <>ОГРН / ОГРНИП: <Field value={o.ogrn} /></>,
        <>Адрес: <Field value={o.address} /></>,
        <>Электронная почта для обращений по персональным данным: <Field value={o.email} /></>,
        <>Сайт: centreal.ru</>,
      ]}
    />
  );
}

export function OperatorEmail() {
  return <Field value={LEGAL_OPERATOR.email} />;
}

export function LegalLinks() {
  return (
    <p className="text-sm md:text-base">
      Связанные документы:{" "}
      <Link href={LEGAL_PATHS.privacy} className="text-brand hover:text-brand-hover">
        Политика обработки персональных данных
      </Link>
      ,{" "}
      <Link href={LEGAL_PATHS.consent} className="text-brand hover:text-brand-hover">
        Согласие на обработку персональных данных
      </Link>
      ,{" "}
      <Link href={LEGAL_PATHS.cookies} className="text-brand hover:text-brand-hover">
        Политика использования cookie
      </Link>
      .
    </p>
  );
}

export function LegalDocument({
  title,
  version,
  children,
}: {
  title: string;
  /** ISO effective date from config/legal.ts. */
  version: string;
  children: React.ReactNode;
}) {
  return (
    <div className="py-6 md:py-8">
      <Container>
        <Breadcrumbs items={[{ label: "Главная", href: "/" }, { label: title }]} />
        <PageHeading title={title} subtitle={`Редакция от ${formatLegalDate(version)}`} />
        <div className="mt-2 max-w-4xl space-y-8 text-gray-700">
          {children}
          <div className="border-t border-gray-200 pt-6">
            <LegalLinks />
          </div>
        </div>
      </Container>
    </div>
  );
}
