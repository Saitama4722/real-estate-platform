import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { buildRobotsTxt, DISALLOWED_PREFIXES } from "@/lib/seo/robots";
import { buildSitemap } from "@/lib/seo/sitemap";

/**
 * ⛔ Google Search Console ownership file (HTML-file method). Google re-checks
 * it periodically: deleting or changing it loses the verification.
 * docs/claude/seo.md → «Verification tags».
 */
const NAME = "google153f63facb2fd811.html";
const PATH = `/${NAME}`;

describe("Google verification file", () => {
  it("exists in public/ with exactly the expected body", () => {
    const body = readFileSync(fileURLToPath(new URL(`../../../public/${NAME}`, import.meta.url)), "utf8");
    expect(body.replace(/\n$/, "")).toBe(`google-site-verification: ${NAME}`);
  });

  it("is not blocked by robots.txt", () => {
    expect(DISALLOWED_PREFIXES.some((p) => PATH.startsWith(p))).toBe(false);
    expect(buildRobotsTxt("https://centreal.ru")).not.toContain(NAME);
  });

  it("is never listed in the sitemap", () => {
    const urls = buildSitemap({ origin: "https://centreal.ru", properties: [], articles: [], guides: [] }).map((e) => e.url);
    expect(urls.some((u) => u.includes("google"))).toBe(false);
  });
});
