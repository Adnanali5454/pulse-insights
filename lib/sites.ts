/**
 * The sites this tracker serves. One installation can record several sites (a main site, a docs site, a shop),
 * label every session with the site it happened on, and stitch the same visitor across them.
 *
 *   NEXT_PUBLIC_TRACK_SITES="main=https://example.com,docs=https://docs.example.com"
 *
 * The first entry is the default: a request from a host that matches nothing is labelled with it, so an event is
 * never lost for want of a label. Without the variable there is one site, "main", at NEXT_PUBLIC_SITE_URL.
 * The value is public (the browser tracker reads it to recognise sibling sites), so never put secrets in it.
 */
export type SiteId = string

const strip = (u: string) => u.trim().replace(/\/+$/, "")

function parseSites(raw: string | undefined): Array<[SiteId, string]> {
  const out: Array<[SiteId, string]> = []
  for (const part of (raw ?? "").split(",")) {
    const i = part.indexOf("=")
    if (i <= 0) continue
    const id = part.slice(0, i).trim().toLowerCase()
    const url = strip(part.slice(i + 1))
    if (!/^[a-z0-9_-]{1,32}$/.test(id)) continue
    try {
      new URL(url)
      out.push([id, url])
    } catch {
      // ignore a malformed entry rather than break every page
    }
  }
  if (!out.length) out.push(["main", strip(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000")])
  return out
}

const LIST = parseSites(process.env.NEXT_PUBLIC_TRACK_SITES)

export const DEFAULT_SITE: SiteId = LIST[0][0]
export const SITE_IDS: SiteId[] = LIST.map(([id]) => id)
export const SITE_URLS: Record<SiteId, string> = Object.fromEntries(LIST)
export const SITE_LABEL: Record<SiteId, string> = Object.fromEntries(LIST.map(([id, url]) => [id, new URL(url).hostname]))

const hostOf = (url: string) => new URL(url).hostname.toLowerCase()
const HOSTS: Array<[string, SiteId]> = LIST.flatMap(([id, url]) => {
  const h = hostOf(url).replace(/^www\./, "")
  return [[h, id], [`www.${h}`, id]] as Array<[string, SiteId]>
})

/** Every hostname of every configured site (with and without www). */
export const SITE_HOSTS: string[] = HOSTS.map(([h]) => h)

export const isSiteId = (v: unknown): v is SiteId => typeof v === "string" && SITE_IDS.includes(v)

/** The site for a Host header: port and case are ignored; anything unknown is the default site. */
export function siteForHost(host: string | null | undefined): SiteId {
  if (typeof host !== "string") return DEFAULT_SITE
  const bare = host.trim().toLowerCase().replace(/:\d+$/, "")
  return HOSTS.find(([h]) => h === bare)?.[1] ?? DEFAULT_SITE
}

/**
 * Which site a request came from. A tracker posting from another origin sends an Origin header (the page's site);
 * a same-origin or proxied request is labelled by its Host header.
 */
export function siteOf(request: Request): SiteId {
  const origin = request.headers.get("origin")
  if (origin) {
    try {
      return siteForHost(new URL(origin).host)
    } catch {
      // fall through to Host
    }
  }
  return siteForHost(request.headers.get("x-forwarded-host") ?? request.headers.get("host"))
}

/** An Origin header that belongs to one of the configured sites (used to answer CORS for the tracker endpoints). */
export function isSiteOrigin(origin: string | null): boolean {
  if (!origin) return false
  try {
    return SITE_HOSTS.includes(new URL(origin).hostname.toLowerCase())
  } catch {
    return false
  }
}
