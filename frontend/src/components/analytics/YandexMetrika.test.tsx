// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ pathname: "/" }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(),
}));
// next/script → a marker element carrying the inline snippet.
vi.mock("next/script", () => ({
  default: ({ id, children }: { id: string; children: string }) => (
    <script data-testid={id} type="text/x-test">{children}</script>
  ),
}));

import { YandexMetrika } from "@/components/analytics/YandexMetrika";
import { writeConsent } from "@/lib/cookieConsent";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const tag = () => host.querySelector('[data-testid="yandex-metrika"]');

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_YANDEX_METRIKA_ID", "1234567");
  nav.pathname = "/";
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllEnvs();
  document.cookie = "centreal_cookie_consent=; Path=/; Max-Age=0";
  delete window.__centrealYmLoaded;
});

describe("<YandexMetrika>", () => {
  it("is absent before consent", () => {
    act(() => root.render(<YandexMetrika />));
    expect(tag()).toBeNull();
  });

  it("is absent with «Только необходимые»", () => {
    writeConsent("necessary");
    act(() => root.render(<YandexMetrika />));
    expect(tag()).toBeNull();
  });

  it("appears after «Принять все», with the required options and one first hit", () => {
    act(() => root.render(<YandexMetrika />));
    expect(tag()).toBeNull();
    act(() => writeConsent("all"));
    const s = tag()?.textContent ?? "";
    expect(s).toContain('ym(1234567,"init"');
    // Official-snippet options (ecommerce deliberately omitted).
    for (const opt of [
      "ssr:true", "webvisor:true", "clickmap:true", "referrer:document.referrer",
      "url:location.href", "accurateTrackBounce:true", "trackLinks:true",
    ]) {
      expect(s).toContain(opt);
    }
    expect(s).not.toContain("defer");
    expect(s).not.toContain("ecommerce");
    // init sends the first hit itself: no extra manual hit → no double count.
    expect(s).not.toMatch(/"hit"/);
    expect(s).toContain('"https://mc.yandex.ru/metrika/tag.js?id=1234567"');
    // Last-URL marker is set BEFORE init, so the route effect skips the first page.
    expect(s.indexOf("__centrealYmLastUrl=location.href")).toBeLessThan(s.indexOf('"init"'));
  });

  it("is never present on private pages, even with consent", () => {
    writeConsent("all");
    for (const p of ["/account/login", "/crm", "/account/inquiries"]) {
      nav.pathname = p;
      act(() => root.render(<YandexMetrika key={p} />));
      expect(tag()).toBeNull();
    }
  });

  it("is absent without a counter id even with consent", () => {
    vi.stubEnv("NEXT_PUBLIC_YANDEX_METRIKA_ID", "");
    writeConsent("all");
    act(() => root.render(<YandexMetrika />));
    expect(tag()).toBeNull();
  });
});
