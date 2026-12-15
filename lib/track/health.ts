/**
 * What "the tracker is working" means, in one place: the pages each site must show
 * views for, and how a silent one is judged. Pure, so it is tested without a database
 * (the queries are in lib/track/reports.ts, the page is admin → Insights → Tracking health).
 */
export type HealthSite = string

/** Pages every release must keep counted. Also the pages that always get a heatmap picture. */
/**
 * Pages every release must keep counted, per site: TRACK_KEY_PAGES="main=/,/pricing,/contact;docs=/,/guides".
 * A site that is not listed watches its home page only.
 */
function parseKeyPages(raw: string | undefined): Record<HealthSite, string[]> {
  const out: Record<HealthSite, string[]> = {}
  for (const block of (raw ?? "").split(";")) {
    const i = block.indexOf("=")
    if (i <= 0) continue
    const pages = block.slice(i + 1).split(",").map((p) => p.trim()).filter((p) => p.startsWith("/"))
    if (pages.length) out[block.slice(0, i).trim().toLowerCase()] = pages
  }
  return out
}
const CONFIGURED = parseKeyPages(process.env.TRACK_KEY_PAGES)

export const keyPages = (site: HealthSite): string[] => CONFIGURED[site] ?? ["/"]

export type Freshness = "ok" | "quiet" | "silent" | "never"

/**
 * How recent the last event is. A quiet site is not broken, so the wording depends on how long:
 * under 6 hours is fine, under 2 days is "quiet" (worth a look), longer is "silent" (likely broken).
 */
export function freshness(lastEvent: Date | string | null | undefined, now: Date = new Date()): Freshness {
  if (!lastEvent) return "never"
  const t = new Date(lastEvent).getTime()
  if (!Number.isFinite(t)) return "never"
  const hours = (now.getTime() - t) / 3_600_000
  return hours < 6 ? "ok" : hours < 48 ? "quiet" : "silent"
}

/** The key pages with no views in the period, in the order they are listed. */
export function pagesWithoutViews(site: HealthSite, viewed: Iterable<string>): string[] {
  const seen = new Set(viewed)
  return keyPages(site).filter((p) => !seen.has(p))
}

/** Share of events that came from visitors who have not agreed to tracking, in percent (0 when there are none). */
export function anonShare(anon: number, total: number): number {
  return total > 0 ? Math.round((anon / total) * 100) : 0
}
