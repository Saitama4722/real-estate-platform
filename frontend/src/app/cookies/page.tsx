import type { Metadata } from "next";
import { LegalDocument, LegalSection } from "@/components/legal/LegalDocument";
import { CookieSettingsButton } from "@/components/legal/CookieSettingsButton";
import { COOKIE_POLICY_VERSION, LEGAL_PATHS } from "@/config/legal";
import { buildPageMetadata } from "@/lib/seo/site";

/*
 * Политика использования cookie. The table must list EVERY cookie and
 * browser-storage key the site sets (docs/claude/analytics.md → «Storage
 * inventory»). Adding a key without adding it here is a compliance bug.
 */
export const metadata: Metadata = buildPageMetadata({
  title: "Политика использования cookie — ЦЕНТРЕАЛЪ",
  description:
    "Какие cookie и данные браузера использует сайт ЦЕНТРЕАЛЪ: необходимые для работы и аналитические (Яндекс Метрика, только с согласия). Как изменить выбор.",
  path: LEGAL_PATHS.cookies,
});

interface Row {
  name: string;
  kind: string;
  purpose: string;
  term: string;
}

const NECESSARY: Row[] = [
  {
    name: "centreal_cookie_consent",
    kind: "cookie",
    purpose: "Запоминает ваш выбор в окне cookie («Принять все» или «Только необходимые»)",
    term: "12 месяцев",
  },
  {
    name: "centreal_favorites, centreal_compare",
    kind: "хранилище браузера",
    purpose: "Списки избранного и сравнения; хранятся только в вашем браузере и не передаются на сервер",
    term: "до очистки браузера",
  },
  {
    name: "centreal_access",
    kind: "cookie",
    purpose: "Вход сотрудников в личный кабинет",
    term: "до 48 часов",
  },
  {
    name: "centreal_access, centreal_refresh, centreal_crm_last_chimed_notification",
    kind: "хранилище браузера",
    purpose: "Сеанс и уведомления сотрудников в личном кабинете",
    term: "до выхода / очистки браузера",
  },
  {
    name: "csrftoken, sessionid",
    kind: "cookie",
    purpose: "Защита и сеанс панели администрирования (только сотрудники)",
    term: "до 1 года / до окончания сеанса",
  },
];

const ANALYTICS: Row[] = [
  {
    name: "_ym_uid, _ym_d, _ym_isad, _ym_visorc и другие _ym_*",
    kind: "cookie",
    purpose:
      "Яндекс Метрика (ООО «ЯНДЕКС»): статистика посещений, карта кликов, запись сеансов (Вебвизор) без содержимого полей с персональными данными",
    term: "от 30 минут до 1 года",
  },
];

function Table({ rows }: { rows: Row[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-gray-300 text-gray-900">
            <th className="py-2 pr-3 font-semibold">Название</th>
            <th className="py-2 pr-3 font-semibold">Тип</th>
            <th className="py-2 pr-3 font-semibold">Назначение</th>
            <th className="py-2 font-semibold">Срок</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name} className="border-b border-gray-200 align-top">
              <td className="py-2 pr-3 font-mono text-[13px]">{r.name}</td>
              <td className="py-2 pr-3">{r.kind}</td>
              <td className="py-2 pr-3">{r.purpose}</td>
              <td className="py-2">{r.term}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function CookiesPage() {
  return (
    <LegalDocument title="Политика использования cookie" version={COOKIE_POLICY_VERSION}>
      <LegalSection title="1. Что такое cookie">
        <p>
          Cookie — небольшие файлы, которые сайт сохраняет в браузере. Похожим образом
          работает хранилище браузера (localStorage). Сайт centreal.ru использует их двух
          видов: необходимые и аналитические.
        </p>
      </LegalSection>

      <LegalSection title="2. Необходимые">
        <p>
          Нужны для работы сайта и сохранения ваших настроек. Используются без отдельного
          согласия, к аналитике отношения не имеют.
        </p>
        <Table rows={NECESSARY} />
      </LegalSection>

      <LegalSection title="3. Аналитические">
        <p>
          Устанавливаются только если вы нажали «Принять все». До этого счётчик Яндекс
          Метрики не загружается. На страницах личного кабинета сотрудников он не
          загружается никогда.
        </p>
        <Table rows={ANALYTICS} />
      </LegalSection>

      <LegalSection title="4. Как изменить выбор">
        <p>
          Нажмите «Настройки cookie» внизу любой страницы или кнопку ниже и выберите другой
          вариант. При выборе «Только необходимые» cookie Яндекс Метрики удаляются, а
          счётчик перестаёт загружаться. Cookie можно удалить и в настройках браузера.
        </p>
        <p>
          <CookieSettingsButton className="cursor-pointer rounded-md border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-900 hover:bg-gray-50" />
        </p>
      </LegalSection>
    </LegalDocument>
  );
}
