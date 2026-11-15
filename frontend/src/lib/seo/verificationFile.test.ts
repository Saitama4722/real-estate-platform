import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { buildRobotsTxt, DISALLOWED_PREFIXES } from "@/lib/seo/robots";
import { buildSitemap } from "@/lib/seo/sitemap";

/**
 * ⛔ Search-engine ownership files (HTML-file method) in frontend/public/.
 * Google and Yandex re-check them periodically: deleting or changing one
 * loses the verification. docs/claude/seo.md → «Verification».
 */
const FILES: { name: string; body: string }[] = [
  {
    name: "google153f63facb2fd811.html",
    body: "google-site-verification: google153f63facb2fd811.html",
  },
  {
    name: "yandex_2b076863d79e7840.html",
    body: [
      "<html>",
      "    <head>",
      '        <meta http-equiv="Content-Type" content="text/html; charset=UTF-8">',
      "    </head>",
      "    <body>Verification: 2b076863d79e7840</body>",
      "</html>",
    ].join("\n"),
  },
];

const sitemapUrls = buildSitemap({
  origin: "https://centreal.ru",
  properties: [],
  articles: [],
  guides: [],
}).map((e) => e.url);
const robots = buildRobotsTxt("https://centreal.ru");

describe.each(FILES)("verification file $name", ({ name, body }) => {
  it("exists in public/ with exactly the expected body (LF, optional final newline)", () => {
    const raw = readFileSync(fileURLToPath(new URL(`../../../public/${name}`, import.meta.url)), "utf8");
    expect(raw).not.toContain("\r");
    expect(raw.replace(/\n$/, "")).toBe(body);
  });

  it("is not blocked by robots.txt", () => {
    expect(DISALLOWED_PREFIXES.some((p) => `/${name}`.startsWith(p))).toBe(false);
    expect(robots).not.toContain(name);
  });

  it("is never listed in the sitemap", () => {
    expect(sitemapUrls.some((u) => u.includes(name))).toBe(false);
  });
});
