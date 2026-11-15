"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { isPrivatePath } from "@/lib/analytics";
import {
  OPEN_COOKIE_SETTINGS_EVENT,
  readConsent,
  writeConsent,
  type ConsentChoice,
} from "@/lib/cookieConsent";
import { LEGAL_PATHS } from "@/config/legal";

/**
 * First-visit cookie banner (152-ФЗ), docs/claude/analytics.md.
 *
 * - Two buttons of EQUAL weight (same component, same size, same style):
 *   «Принять все» and «Только необходимые». No pre-ticked toggles, no dark
 *   pattern; closing is only possible by choosing.
 * - Shown on public pages only; never in the CRM / cabinet / admin.
 * - Rendered after mount from the consent cookie, `position: fixed` at the
 *   bottom: it adds no layout shift (fixed boxes do not move other content) and
 *   is a compact strip, so it covers no key content on a phone.
 * - Not a modal: no focus trap, the page stays usable; the region is labelled,
 *   reachable by Tab and the buttons are real <button>s.
 * - The footer «Настройки cookie» link reopens it to change the choice.
 */
export function CookieBanner() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState<ConsentChoice | null>(null);
  const firstButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const choice = readConsent();
    setCurrent(choice);
    if (choice === null) setOpen(true);
    const reopen = () => {
      setCurrent(readConsent());
      setOpen(true);
      // Move focus into the banner when it was opened on purpose.
      window.setTimeout(() => firstButton.current?.focus(), 0);
    };
    window.addEventListener(OPEN_COOKIE_SETTINGS_EVENT, reopen);
    return () => window.removeEventListener(OPEN_COOKIE_SETTINGS_EVENT, reopen);
  }, []);

  if (!open || isPrivatePath(pathname)) return null;

  const choose = (choice: ConsentChoice) => {
    writeConsent(choice);
    setCurrent(choice);
    setOpen(false);
  };

  const buttonClass =
    "inline-flex h-10 min-w-[11rem] flex-1 items-center justify-center rounded-[10px] border border-white/30 bg-white px-4 text-[15px] font-semibold text-[#0B1B3D] transition-colors hover:bg-white/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:flex-none";

  return (
    <section
      role="region"
      aria-label="Настройки cookie"
      data-cookie-banner=""
      className="fixed inset-x-0 bottom-0 z-[1100] border-t border-white/10 bg-[#0B1B3D] text-white shadow-[0_-6px_24px_rgba(11,27,61,.25)]"
    >
      <div className="mx-auto flex max-w-[1280px] flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:gap-6 sm:px-6 sm:py-4">
        <p className="text-[13px] leading-[1.45] text-white/85 sm:flex-1 sm:text-[14px]">
          Мы используем cookie. Необходимые нужны для работы сайта, аналитические
          (Яндекс Метрика) — только с вашего согласия.{" "}
          <Link
            href={LEGAL_PATHS.cookies}
            className="whitespace-nowrap text-white underline underline-offset-2 hover:text-white/80"
          >
            Политика cookie
          </Link>
          {current && (
            <span className="text-white/60">
              {" "}
              Сейчас: {current === "all" ? "приняты все" : "только необходимые"}.
            </span>
          )}
        </p>
        <div className="flex flex-wrap gap-2 sm:flex-nowrap">
          <button
            ref={firstButton}
            type="button"
            className={buttonClass}
            onClick={() => choose("all")}
          >
            Принять все
          </button>
          <button type="button" className={buttonClass} onClick={() => choose("necessary")}>
            Только необходимые
          </button>
        </div>
      </div>
    </section>
  );
}
