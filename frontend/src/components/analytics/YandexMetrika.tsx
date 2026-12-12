"use client";

import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import { usePathname, useSearchParams } from "next/navigation";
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
  clearAnalyticsCookies,
  readConsent,
  type ConsentChoice,
} from "@/lib/cookieConsent";

/**
 * The official Yandex Metrica tag, loaded ONLY after «Принять все» and never
 * on private pages (docs/claude/analytics.md).
 *
 * Loader URL and init options follow the OFFICIAL snippet Yandex issues for
 * the counter (tag.js?id=…, ssr, webvisor, clickmap, referrer, url,
 * accurateTrackBounce, trackLinks; ecommerce omitted, there is none). What we
 * deliberately do NOT take from it: running unconditionally, and the
 * <noscript> pixel — both would track before/without consent.
 *
 * SPA hits without doubles: `init` sends the counter's own first hit for the
 * page the tag loads on (url/referrer passed explicitly) and the snippet
 * records that URL; the route-change effect sends one `hit` only for a URL
 * different from the last one sent, so the first load is never counted twice.
 *
 * Leaving the public site for a private page after the tag was loaded triggers
 * ONE full reload, so the CRM/cabinet page starts without the tag and Webvisor
 * cannot record it. Withdrawing consent also reloads (a loaded tag cannot be
 * unloaded) after Metrica's cookies are deleted.
 */

declare global {
  interface Window {
    __centrealYmLastUrl?: string;
    __centrealYmLoaded?: boolean;
  }
}

export function metrikaTagUrl(id: number): string {
  return `https://mc.yandex.ru/metrika/tag.js?id=${id}`;
}

export function metrikaSnippet(id: number): string {
  // Same options as the official snippet; referrer/url are JS expressions,
  // so this object literal is written out rather than JSON.stringify'd.
  const opts =
    "{ssr:true,webvisor:true,clickmap:true,referrer:document.referrer,url:location.href," +
    "accurateTrackBounce:true,trackLinks:true}";
  return [
    '(function(m,e,t,r,i,k,a){m[i]=m[i]||function(){(m[i].a=m[i].a||[]).push(arguments)};',
    "m[i].l=1*new Date();",
    "for(var j=0;j<document.scripts.length;j++){if(document.scripts[j].src===r){return;}}",
    "k=e.createElement(t),a=e.getElementsByTagName(t)[0],k.async=1,k.src=r,a.parentNode.insertBefore(k,a)})",
    `(window,document,"script",${JSON.stringify(metrikaTagUrl(id))},"ym");`,
    // init sends the first hit itself; remember its URL so the route effect skips it.
    `window.__centrealYmLoaded=true;window.__centrealYmLastUrl=location.href;`,
    `ym(${id},"init",${opts});`,
  ].join("");
}

export function YandexMetrika() {
  const counterId = metrikaCounterId();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [consent, setConsent] = useState<ConsentChoice | null>(null);
  const previousConsent = useRef<ConsentChoice | null>(null);

  useEffect(() => {
    const initial = readConsent();
    previousConsent.current = initial;
    setConsent(initial);
    const onChange = (e: Event) => {
      const next = (e as CustomEvent<ConsentChoice>).detail ?? readConsent();
      if (previousConsent.current === "all" && next !== "all" && window.__centrealYmLoaded) {
        clearAnalyticsCookies();
        window.location.reload();
        return;
      }
      previousConsent.current = next;
      setConsent(next);
    };
    window.addEventListener(CONSENT_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(CONSENT_CHANGED_EVENT, onChange);
  }, []);

  const enabled = shouldLoadMetrika({ counterId, consent, pathname });
  const query = searchParams?.toString() ?? "";

  // Route change → one hit (the first one is sent by the snippet itself).
  useEffect(() => {
    if (isPrivatePath(pathname)) {
      if (window.__centrealYmLoaded) window.location.reload();
      return;
    }
    if (!enabled || counterId === null || typeof window.ym !== "function") return;
    const url = window.location.href;
    const last = window.__centrealYmLastUrl;
    if (!last || last === url) return;
    window.__centrealYmLastUrl = url;
    window.ym(counterId, "hit", url, { title: document.title, referer: last });
  }, [enabled, counterId, pathname, query]);

  // Phone / messenger link clicks anywhere on the page (one delegated listener
  // instead of a hook in every component that renders a tel: link).
  useEffect(() => {
    if (!enabled) return;
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]");
      const kind = classifyContactLink(a?.getAttribute("href"));
      if (kind === "phone") reachGoal(GOALS.phoneClick, { path: window.location.pathname });
      if (kind === "messenger") reachGoal(GOALS.messengerClick, { path: window.location.pathname });
    };
    document.addEventListener("click", onClick, { capture: true });
    return () => document.removeEventListener("click", onClick, { capture: true });
  }, [enabled]);

  if (!enabled || counterId === null) return null;
  return (
    <Script id="yandex-metrika" strategy="afterInteractive">
      {metrikaSnippet(counterId)}
    </Script>
  );
}
