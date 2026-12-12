/**
 * Yandex Metrica: config, gating and conversion goals.
 * The full list and rules are in docs/claude/analytics.md — keep them in sync.
 *
 * ⛔ Yandex Metrica is the ONLY analytics/tracking on this site. Do not add
 * another counter, pixel or tag without the owner's decision.
 */

import type { ConsentChoice } from "@/lib/cookieConsent";

/** Counter id from NEXT_PUBLIC_YANDEX_METRIKA_ID; null (= Metrica off) when empty or not a number. */
export function metrikaCounterId(raw = process.env.NEXT_PUBLIC_YANDEX_METRIKA_ID): number | null {
  const s = (raw ?? "").trim();
  if (!/^\d{4,12}$/.test(s)) return null;
  return Number(s);
}

/**
 * Pages where Metrica never loads (and Webvisor never records): the CRM,
 * the staff cabinet and its login, Django admin and API paths.
 */
const PRIVATE_PREFIXES = ["/crm", "/account", "/admin", "/api"];

export function isPrivatePath(pathname: string | null | undefined): boolean {
  const p = pathname || "/";
  return PRIVATE_PREFIXES.some((pre) => p === pre || p.startsWith(`${pre}/`));
}

export function shouldLoadMetrika(input: {
  counterId: number | null;
  consent: ConsentChoice | null;
  pathname: string | null | undefined;
}): boolean {
  return input.counterId !== null && input.consent === "all" && !isPrivatePath(input.pathname);
}

/** Stable goal identifiers. Create goals with EXACTLY these ids in Metrica («JavaScript-событие»). */
export const GOALS = {
  leadPropertySubmit: "lead_property_submit",
  leadHomeSubmit: "lead_home_submit",
  leadRealtorSubmit: "lead_realtor_submit",
  sellRequestSubmit: "sell_request_submit",
  phoneClick: "phone_click",
  messengerClick: "messenger_click",
  showPhone: "show_phone",
  favoriteAdd: "favorite_add",
  compareAdd: "compare_add",
  catalogFilterApply: "catalog_filter_apply",
} as const;

export type GoalId = (typeof GOALS)[keyof typeof GOALS];

type YmFn = (id: number, method: string, ...args: unknown[]) => void;

declare global {
  interface Window {
    ym?: YmFn;
  }
}

/**
 * Send a goal. A silent no-op without consent / counter / script, so callers
 * never need to check anything. Call ONLY after real success (the API said
 * OK), never on a button click.
 */
export function reachGoal(goal: GoalId, params?: Record<string, unknown>): void {
  if (typeof window === "undefined") return;
  const id = metrikaCounterId();
  if (id === null || typeof window.ym !== "function") return;
  try {
    window.ym(id, "reachGoal", goal, params);
  } catch {
    // analytics must never break the page
  }
}

/** tel: → phone, messenger deep links → messenger, everything else → null. */
export function classifyContactLink(href: string | null | undefined): "phone" | "messenger" | null {
  const h = (href ?? "").trim().toLowerCase();
  if (h.startsWith("tel:")) return "phone";
  if (/^(https?:\/\/)?(wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com)\//.test(h)) return "messenger";
  if (h.startsWith("whatsapp:") || h.startsWith("viber:") || h.startsWith("tg:")) return "messenger";
  // t.me profile/chat links, but not the article «share» endpoint.
  if (/^(https?:\/\/)?t\.me\//.test(h) && !/^(https?:\/\/)?t\.me\/share/.test(h)) return "messenger";
  if (/^(https?:\/\/)?(max\.ru|web\.max\.ru)\//.test(h)) return "messenger";
  return null;
}

/**
 * CSS classes that make Webvisor hide a field's value and keystrokes. Put them
 * on EVERY input that can carry personal data (name, phone, email, message,
 * owner address). `ym-record-keys` is never used.
 */
export const WEBVISOR_PRIVATE_FIELD = "ym-hide-content ym-disable-keys";
