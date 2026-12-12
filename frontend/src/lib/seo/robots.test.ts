import { describe, expect, it } from "vitest";
import { buildRobotsTxt } from "@/lib/seo/robots";

const txt = buildRobotsTxt("https://centreal.ru/");
const groups = txt.split("\n\n").map((g) => `${g}\n`);
const star = groups.find((g) => g.startsWith("User-agent: *"))!;
const yandex = groups.find((g) => g.startsWith("User-agent: Yandex"))!;

describe("robots.txt", () => {
  it("blocks every private prefix for all bots AND for Yandex", () => {
    for (const group of [star, yandex]) {
      for (const p of ["/crm", "/account", "/admin", "/api/", "/favorites", "/compare", "/geo/", "/media/imports/"]) {
        expect(group).toContain(`Disallow: ${p}\n`);
      }
    }
  });

  it("never blocks static assets or photos", () => {
    expect(txt).not.toMatch(/Disallow: \/_next/);
    expect(txt).not.toMatch(/Disallow: \/media\/?\n/);
    expect(txt).not.toMatch(/Disallow: \/static/);
    expect(txt).not.toMatch(/Disallow: \/catalog/);
    expect(txt).not.toMatch(/Disallow: \/\n/);
  });

  it("has Clean-param for tracking and catalog presentation params in the Yandex group only", () => {
    expect(yandex).toMatch(/Clean-param: utm_source&utm_medium&utm_campaign&utm_term&utm_content.*&yclid.*&gclid&fbclid.*&_ym_debug/);
    expect(yandex).toContain("Clean-param: sort&view");
    expect(star).not.toContain("Clean-param");
    expect(yandex).not.toMatch(/Clean-param:.*\bpage\b/);
  });

  it("has no obsolete Host directive and one absolute sitemap", () => {
    expect(txt).not.toMatch(/^Host:/m);
    expect(txt.match(/^Sitemap: /gm)).toHaveLength(1);
    expect(txt).toContain("Sitemap: https://centreal.ru/sitemap.xml");
  });
});
