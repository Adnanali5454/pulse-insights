// Builds the standalone first-party tracker (lib/track/entry.ts) into public/trk/.
// trk.js is small enough for every page; the session-replay recorder is a separate
// chunk fetched only for visitors who are recorded (lib/track/replay-client.ts).
// Runs before `next build` (see the prebuild script) and can be run by hand: node scripts/build-tracker.mjs
import { build } from "esbuild"
import { createHash } from "node:crypto"
import { readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const outdir = join(root, "public", "trk")

rmSync(outdir, { recursive: true, force: true })
await build({
  entryPoints: { trk: join(root, "lib/track/entry.ts") },
  outdir,
  bundle: true,
  splitting: true,
  minify: true,
  format: "esm",
  target: "es2020",
  platform: "browser",
  tsconfig: join(root, "tsconfig.json"),
  legalComments: "none",
  chunkNames: "chunks/[name]-[hash]",
  // lib/sites.ts reads these at load; they are baked in at build time, so rebuild after changing them.
  define: {
    "process.env.NODE_ENV": '"production"',
    "process.env.NEXT_PUBLIC_SITE_URL": JSON.stringify(process.env.NEXT_PUBLIC_SITE_URL || ""),
    "process.env.NEXT_PUBLIC_TRACK_SITES": JSON.stringify(process.env.NEXT_PUBLIC_TRACK_SITES || ""),
  },
})

const file = join(outdir, "trk.js")
const hash = createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 10)
writeFileSync(join(outdir, "version.txt"), hash)
console.log(`trk.js built (${(readFileSync(file).length / 1024).toFixed(1)} KB, ${hash})`)
