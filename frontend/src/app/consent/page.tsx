import type { Metadata } from "next";
import Link from "next/link";
import {
  LegalDocument,
  LegalList,
  LegalSection,
  OperatorDetails,
  OperatorEmail,
} from "@/components/legal/LegalDocument";
import { CONSENT_DOCUMENT_VERSION, LEGAL_PATHS } from "@/config/legal";
import { buildPageMetadata } from "@/lib/seo/site";

/*
 * The SEPARATE consent document (152-ФЗ, ст. 9; since 01.09.2022 consent must
 * be a distinct document, not a clause of the policy). Every public form links
 * here from its checkbox. Its version (CONSENT_DOCUMENT_VERSION) is stored with
 * every lead / sale request — bump it in BOTH config/legal.ts and
 * backend/common/personal_data_consent.py whenever this text changes.
 */
export const metadata: Metadata = buildPageMetadata({
  title: "Согласие на обработку персональных данных — ЦЕНТРЕАЛЪ",
  description:
    "Текст согласия на обработку персональных данных, которое даётся при отправке заявки на сайте ЦЕНТРЕАЛЪ: какие данные, цели, действия, срок и порядок отзыва.",
  path: LEGAL_PATHS.consent,
});

export default function ConsentPage() {
  return (
    <LegalDocument title="Согласие на обработку персональных данных" version={CONSENT_DOCUMENT_VERSION}>
      <LegalSection title="Кому даётся согласие">
        <p>
          Отправляя заявку на сайте centreal.ru с отметкой «Я согласен на обработку
          персональных данных», я свободно, своей волей и в своём интересе даю согласие
          Оператору:
        </p>
        <OperatorDetails />
      </LegalSection>

      <LegalSection title="Какие данные">
        <LegalList
          items={[
            "имя или ФИО;",
            "номер телефона;",
            "текст сообщения;",
            "для заявки «Продать недвижимость» — город, район, адрес и координаты объекта, описание и характеристики объекта, желаемая цена, фотографии;",
            "IP-адрес, дата и время отправки заявки.",
          ]}
        />
      </LegalSection>

      <LegalSection title="Цели обработки">
        <LegalList
          items={[
            "обработка заявки и обратная связь со мной по телефону;",
            "консультация, подбор и показ объектов недвижимости;",
            "оценка объекта и подготовка его продажи — для заявки «Продать недвижимость»;",
            "заключение и исполнение договора об оказании услуг агентства недвижимости.",
          ]}
        />
      </LegalSection>

      <LegalSection title="Какие действия разрешены">
        <p>
          Сбор, запись, систематизация, накопление, хранение, уточнение (обновление,
          изменение), извлечение, использование, передача (предоставление, доступ) работникам
          Оператора, блокирование, удаление и уничтожение — с использованием средств
          автоматизации и без них.
        </p>
        <p>
          Я согласен, что уведомление о моей заявке (имя, телефон, текст сообщения)
          направляется работникам Оператора через мессенджер Telegram, а текст адреса
          объекта без имени и телефона — сервису геокодирования OpenStreetMap Nominatim для
          поиска адреса на карте.
        </p>
      </LegalSection>

      <LegalSection title="Срок действия и отзыв">
        <p>
          Согласие действует до достижения целей обработки, но не дольше трёх лет с момента
          последнего обращения, или до его отзыва. Я могу отозвать согласие в любой момент,
          направив запрос на адрес <OperatorEmail />. После отзыва Оператор прекращает
          обработку и уничтожает данные в срок не более 30 дней, если иное не предусмотрено
          законом.
        </p>
        <p>
          Порядок обработки и мои права описаны в{" "}
          <Link href={LEGAL_PATHS.privacy} className="text-brand hover:text-brand-hover">
            Политике обработки персональных данных
          </Link>
          .
        </p>
      </LegalSection>
    </LegalDocument>
  );
}
