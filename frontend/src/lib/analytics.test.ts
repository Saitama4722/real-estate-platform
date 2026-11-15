// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  classifyContactLink,
  GOALS,
  isPrivatePath,
  metrikaCounterId,
  reachGoal,
  shouldLoadMetrika,
} from "@/lib/analytics";
import {
  CONSENT_CHANGED_EVENT,
  CONSENT_COOKIE_NAME,
  parseConsentCookie,
  readConsent,
  serializeConsentCookie,
  writeConsent,
} from "@/lib/cookieConsent";

afterEach(() => {
  vi.unstubAllEnvs();
  delete window.ym;
  for (const c of document.cookie.split(";")) {
    const n = c.trim().split("=")[0];
    if (n) document.cookie = `${n}=; Path=/; Max-Age=0`;
  }
});

describe("Metrica gating", () => {
  it("counter id from env; empty or junk disables Metrica", () => {
    expect(metrikaCounterId("98765432")).toBe(98765432);
    expect(metrikaCounterId("")).toBeNull();
    expect(metrikaCounterId(undefined)).toBeNull();
    expect(metrikaCounterId("abc")).toBeNull();
  });

  it("private paths", () => {
    for (const p of ["/crm", "/crm/leads", "/account", "/account/login", "/admin/x", "/api/leads"]) {
      expect(isPrivatePath(p)).toBe(true);
    }
    for (const p of ["/", "/catalog", "/accounting-guide", "/articles/x"]) {
      expect(isPrivatePath(p)).toBe(false);
    }
  });

  it("loads only with consent=all, a counter and a public page", () => {
    const base = { counterId: 1234567, consent: "all" as const, pathname: "/" };
    expect(shouldLoadMetrika(base)).toBe(true);
    expect(shouldLoadMetrika({ ...base, consent: null })).toBe(false);
    expect(shouldLoadMetrika({ ...base, consent: "necessary" })).toBe(false);
    expect(shouldLoadMetrika({ ...base, counterId: null })).toBe(false);
    expect(shouldLoadMetrika({ ...base, pathname: "/account/inquiries" })).toBe(false);
  });
});

describe("goals", () => {
  it("reachGoal is a no-op without the tag", () => {
    vi.stubEnv("NEXT_PUBLIC_YANDEX_METRIKA_ID", "1234567");
    expect(() => reachGoal(GOALS.leadHomeSubmit)).not.toThrow();
  });

  it("reachGoal calls ym with the counter and the stable goal id", () => {
    vi.stubEnv("NEXT_PUBLIC_YANDEX_METRIKA_ID", "1234567");
    const ym = vi.fn();
    window.ym = ym;
    reachGoal(GOALS.sellRequestSubmit, { a: 1 });
    expect(ym).toHaveBeenCalledWith(1234567, "reachGoal", "sell_request_submit", { a: 1 });
  });

  it("goal ids are stable (renaming breaks Metrica goals)", () => {
    expect(Object.values(GOALS).sort()).toEqual([
      "catalog_filter_apply", "compare_add", "favorite_add", "lead_home_submit", "lead_property_submit",
      "lead_realtor_submit", "messenger_click", "phone_click", "sell_request_submit", "show_phone",
    ]);
  });

  it("classifies contact links", () => {
    expect(classifyContactLink("tel:+79283330837")).toBe("phone");
    expect(classifyContactLink("https://wa.me/79283330837")).toBe("messenger");
    expect(classifyContactLink("https://t.me/centreal")).toBe("messenger");
    expect(classifyContactLink("https://t.me/share/url?url=x")).toBeNull();
    expect(classifyContactLink("/catalog")).toBeNull();
  });
});

describe("consent cookie", () => {
  it("parse / serialize", () => {
    expect(parseConsentCookie(`a=1; ${CONSENT_COOKIE_NAME}=v1.all`)).toBe("all");
    expect(parseConsentCookie(`${CONSENT_COOKIE_NAME}=v1.necessary`)).toBe("necessary");
    expect(parseConsentCookie(`${CONSENT_COOKIE_NAME}=v0.all`)).toBeNull(); // old version → ask again
    expect(parseConsentCookie(`${CONSENT_COOKIE_NAME}=yes`)).toBeNull();
    expect(parseConsentCookie("")).toBeNull();
    const c = serializeConsentCookie("all", true);
    expect(c).toContain("Max-Age=31536000");
    expect(c).toContain("SameSite=Lax");
    expect(c).toContain("Secure");
  });

  it("writeConsent stores, fires the event and clears Metrica cookies on refusal", () => {
    const seen: string[] = [];
    window.addEventListener(CONSENT_CHANGED_EVENT, (e) => seen.push((e as CustomEvent).detail));
    writeConsent("all");
    expect(readConsent()).toBe("all");
    document.cookie = "_ym_uid=123; Path=/";
    writeConsent("necessary");
    expect(readConsent()).toBe("necessary");
    expect(document.cookie).not.toContain("_ym_uid");
    expect(seen).toEqual(["all", "necessary"]);
  });
});
