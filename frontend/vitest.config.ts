import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * Unit tests for the SEO / consent / analytics layer (`npm test`).
 * Node by default; DOM tests opt in with `// @vitest-environment jsdom`.
 * ⚠ Run with NODE_ENV unset or "test": this machine carries an ambient
 * NODE_ENV=production, and `npm test` sets NODE_ENV=test itself.
 */
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  esbuild: { jsx: "automatic" },
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
    environment: "node",
    env: { NEXT_PUBLIC_SITE_URL: "https://centreal.ru" },
  },
});
