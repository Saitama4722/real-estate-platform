import type { Metadata } from "next";
import Link from "next/link";
import { Container } from "@/components/layout/container";

/**
 * The site's 404 page: HTTP 404, noindex, inside the normal layout (so it has
 * <html lang="ru">, the header and exactly one <h1>). Replaces Next's default
 * English «404: This page could not be found.».
 *
 * deferred: a 404 from notFound() in a DYNAMIC route arrives as an empty
 * __next_error__ HTML shell and is rendered client-side (status 404 is right).
 * Not caused by this file or the layout — see docs/claude/seo.md «Known gap».
 */
export const metadata: Metadata = {
  title: "Страница не найдена — ЦЕНТРЕАЛЪ",
  description: "Такой страницы нет на сайте ЦЕНТРЕАЛЪ. Перейдите в каталог недвижимости или на главную.",
  robots: { index: false, follow: true },
};

const LINKS = [
  { href: "/catalog", label: "Каталог недвижимости" },
  { href: "/krasnodar/kupit-kvartiru", label: "Квартиры в Краснодаре" },
  { href: "/gelendzhik/kupit-dom", label: "Дома в Геленджике" },
  { href: "/articles", label: "Статьи" },
];

export default function NotFound() {
  return (
    <div className="py-14 md:py-20">
      <Container>
        <p className="text-[15px] font-semibold text-brand">Ошибка 404</p>
        <h1 className="mt-2 text-h2 tracking-tight text-fg md:text-[34px]">Страница не найдена</h1>
        <p className="mt-3 max-w-[560px] text-[16px] text-fg-secondary">
          Возможно, ссылка устарела или объект снят с публикации. Начните с каталога или
          вернитесь на главную.
        </p>
        <ul className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-[15px]">
          <li>
            <Link href="/" className="text-brand hover:text-brand-hover">
              Главная
            </Link>
          </li>
          {LINKS.map((l) => (
            <li key={l.href}>
              <Link href={l.href} className="text-brand hover:text-brand-hover">
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
      </Container>
    </div>
  );
}
