/**
 * Takes the full-page pictures that sit behind the admin heatmaps: one per site, page and device.
 *
 *   npm run heatmap-shots                                   # the viewed pages of every site, three devices each
 *   npm run heatmap-shots -- --site=main                    # one site
 *   npm run heatmap-shots -- --path=/about                  # one page
 *   npm run heatmap-shots -- --site=main --base=http://localhost:3000   # a local or preview server instead
 *
 * Opens each site in a headless browser. That
 * browser is recognised as a robot by the tracker, so these visits are not counted. Pictures
 * go to the uploads folder (lib/track/heatmap-shot.ts says where) with a small .json beside each.
 * Safe to repeat: a picture is replaced by the new one.
 */

import { mkdir, writeFile } from "node:fs/promises"
import path from "node:path"

import { chromium } from "@playwright/test"

import { STORAGE_ROOT } from "@/lib/storage"
import { DEVICES, DEVICE_SCREEN_HEIGHT, DEVICE_WIDTH, type Device } from "@/lib/track/devices"
import { keyPages } from "@/lib/track/health"
import { shotKey, type ShotSite } from "@/lib/track/heatmap-shot"
import { SITE_IDS, SITE_URLS } from "@/lib/sites"
import { heatmapPaths, parseFilter } from "@/lib/track/reports"

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=").slice(1).join("=")
const base = (arg("base") || "http://localhost:3000").replace(/\/$/, "")
const only = arg("site") as ShotSite | undefined
const onlyPath = arg("path")
const MAX_HEIGHT = 12_000

/** The address a site is opened at: --base for a single site run, otherwise the site's own URL from NEXT_PUBLIC_TRACK_SITES. */
function originFor(site: ShotSite): string {
  return arg("base") ? base : (SITE_URLS[site] ?? base)
}

async function pagesFor(site: ShotSite): Promise<string[]> {
  const viewed = await heatmapPaths({ ...parseFilter({ site, days: "30" }), site })
  const fromData = viewed.map((r) => r.path).filter((p) => p.startsWith("/"))
  return [...new Set([...keyPages(site), ...fromData])].slice(0, 40)
}

async function main() {
  const sites = (only ? [only] : SITE_IDS) as ShotSite[]
  const browser = await chromium.launch()
  let made = 0
  let failed = 0
  try {
    for (const site of sites) {
      const pages = onlyPath ? [onlyPath] : await pagesFor(site)
      for (const pagePath of pages) {
        for (const device of DEVICES as readonly Device[]) {
          const context = await browser.newContext({
            viewport: { width: DEVICE_WIDTH[device], height: DEVICE_SCREEN_HEIGHT[device] },
            deviceScaleFactor: 1,
            userAgent: `Mozilla/5.0 HeadlessChrome HeatmapShot/1.0 (${device})`,
            reducedMotion: "reduce",
          })
          await context.addInitScript(() => {
            // Keep the tracker quiet while the picture is taken.
            try {
              localStorage.setItem("trk_consent", "denied")
            } catch {
              /* storage blocked */
            }
          })
          const page = await context.newPage()
          try {
            await page.goto(originFor(site) + pagePath, { waitUntil: "networkidle", timeout: 45_000 })
            // Scroll down in steps so images and reveal effects load, then back up for the picture.
            const total = await page.evaluate(() => document.documentElement.scrollHeight)
            for (let y = 0; y < Math.min(total, MAX_HEIGHT); y += DEVICE_SCREEN_HEIGHT[device] * 0.8) {
              await page.evaluate((top) => window.scrollTo(0, top), y)
              await page.waitForTimeout(120)
            }
            await page.evaluate(() => window.scrollTo(0, 0))
            await page.waitForTimeout(400)
            const height = Math.min(await page.evaluate(() => document.documentElement.scrollHeight), MAX_HEIGHT)
            const jpg = await page.screenshot({ fullPage: true, type: "jpeg", quality: 72, clip: { x: 0, y: 0, width: DEVICE_WIDTH[device], height } })
            const file = path.join(STORAGE_ROOT, shotKey(site, pagePath, device))
            await mkdir(path.dirname(file), { recursive: true })
            await writeFile(file, jpg)
            await writeFile(file.replace(/\.jpg$/, ".json"), JSON.stringify({ width: DEVICE_WIDTH[device], height, path: pagePath, site, device }))
            made++
            console.log(`ok   ${site} ${device.padEnd(7)} ${pagePath} (${height}px)`)
          } catch (err) {
            failed++
            console.log(`FAIL ${site} ${device} ${pagePath}: ${err instanceof Error ? err.message.split("\n")[0] : err}`)
          } finally {
            await context.close()
          }
        }
      }
    }
  } finally {
    await browser.close()
  }
  console.log(`\n${made} picture(s) taken, ${failed} failed.`)
  process.exit(failed && !made ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
