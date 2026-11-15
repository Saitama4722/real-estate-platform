import { siteOrigin } from "@/lib/articleSeo";
import { buildRobotsTxt } from "@/lib/seo/robots";

// Static at build time (the origin is a build arg); see lib/seo/robots.ts.
export const dynamic = "force-static";

export function GET(): Response {
  return new Response(buildRobotsTxt(siteOrigin() || "https://centreal.ru"), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
