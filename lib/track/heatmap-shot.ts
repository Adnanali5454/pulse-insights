/**
 * The picture of a page that sits behind a heatmap. A script (scripts/heatmap-shots.ts)
 * takes one full-page screenshot per site, page and device after each deploy and keeps
 * it with the uploads; this file says where, and reads it back for the admin page.
 * Showing a picture instead of the live page works for every site, including pages that
 * cannot be framed, and it is exactly the width the clicks were drawn for.
 */
import { createHash } from "node:crypto"
import { readFile, stat } from "node:fs/promises"
import path from "node:path"

import { PUBLIC_URL_PREFIX, STORAGE_ROOT } from "@/lib/storage"
import type { Device } from "@/lib/track/devices"

export type ShotSite = string


const slug = (p: string) => (p === "/" ? "home" : p.replace(/^\/+|\/+$/g, "").replace(/[^a-z0-9]+/gi, "-").toLowerCase().slice(0, 60) || "page")

/** Where one screenshot is kept, relative to the uploads folder. Stable for a site, page and device. */
export function shotKey(site: ShotSite, pagePath: string, device: Device): string {
  const hash = createHash("sha1").update(pagePath).digest("hex").slice(0, 6)
  return `heatmaps/${site}/${slug(pagePath)}-${hash}-${device}.jpg`
}

export interface Shot {
  url: string
  width: number
  height: number
  takenAt: string
}

/** The stored picture for a page, or null when none was taken yet. */
export async function findShot(site: ShotSite, pagePath: string, device: Device): Promise<Shot | null> {
  const key = shotKey(site, pagePath, device)
  const file = path.join(STORAGE_ROOT, key)
  try {
    const [st, meta] = await Promise.all([stat(file), readFile(file.replace(/\.jpg$/, ".json"), "utf8")])
    const m = JSON.parse(meta) as { width: number; height: number }
    if (!(m.width > 0 && m.height > 0)) return null
    return { url: `${PUBLIC_URL_PREFIX}/${key}?v=${Math.round(st.mtimeMs)}`, width: m.width, height: m.height, takenAt: st.mtime.toISOString() }
  } catch {
    return null
  }
}
