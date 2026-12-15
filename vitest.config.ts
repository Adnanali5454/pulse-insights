import { defineConfig } from "vitest/config"
import path from "node:path"

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // Two invented sites, so the multi-site paths are exercised. Read by lib/sites.ts and lib/track/health.ts at import time.
    env: {
      NEXT_PUBLIC_TRACK_SITES: "main=https://example.com,docs=https://docs.example.com",
      TRACK_KEY_PAGES: "main=/,/pricing,/about,/contact;docs=/,/guides,/api",
    },
  },
  resolve: { alias: { "@": path.resolve(__dirname, ".") } },
})
