/**
 * Shared by the browser tracker and /api/t: what an event looks like and how
 * an untrusted batch is cleaned before it touches the database.
 */

export interface TrackEvent {
  /** Event type, lower snake case, e.g. "click", "lead". */
  t: string
  /** Client time, ms since epoch. Server clamps it to a sane window. */
  ts: number
  /** Page path (no query string) the event happened on. */
  path: string
  /** Free-form detail. Never form values. */
  p?: Record<string, unknown>
  /** Client-made id, shared with the Meta Pixel so Meta counts the event once. */
  id?: string
}

export interface TrackContext {
  referrer?: string
  utm_source?: string
  utm_medium?: string
  utm_campaign?: string
  utm_content?: string
  utm_term?: string
  fbclid?: string
  fbp?: string
  fbc?: string
  /** SHA-256 of the lowercased email, when the visitor has given one. */
  em?: string
  /** SHA-256 of the phone number as Meta wants it (digits with country code), when the visitor has given one. */
  ph?: string
  vw?: number
  vh?: number
  lang?: string
  /** A signed cross-site link token (lib/track/visitor.ts), sent once on arrival from the other site. */
  link?: string
}

export interface TrackBatch {
  visitorId: string
  sessionId: string
  /** True when consent is needed and was not given: page views only, no ids. */
  anon: boolean
  /** True when the visitor agreed (or no consent is required where they are). */
  consent: boolean
  ctx: TrackContext
  events: TrackEvent[]
}

export const MAX_EVENTS_PER_BATCH = 50
const MAX_PROPS_CHARS = 2000
const MAX_STR = 300
const TYPE_RE = /^[a-z][a-z0-9_]{1,39}$/
const ID_RE = /^[A-Za-z0-9_-]{8,64}$/
// An event may be at most this far from server time; stops a bad clock (or a
// forged batch) from filing events in 1970 or next year.
const MAX_SKEW_MS = 24 * 3600 * 1000

/** Event types that are conversions: a session containing one is "converted". */
export const CONVERSION_TYPES = new Set(["lead", "schedule", "subscribe", "registration", "contact"])

const str = (v: unknown, max = MAX_STR): string | undefined =>
  typeof v === "string" && v.length > 0 ? v.slice(0, max) : undefined
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined)

function cleanProps(p: unknown): Record<string, unknown> | undefined {
  if (!p || typeof p !== "object" || Array.isArray(p)) return undefined
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(p as Record<string, unknown>).slice(0, 20)) {
    if (typeof v === "string") out[k.slice(0, 40)] = v.slice(0, MAX_STR)
    else if (typeof v === "number" && Number.isFinite(v)) out[k.slice(0, 40)] = v
    else if (typeof v === "boolean") out[k.slice(0, 40)] = v
    else if (Array.isArray(v)) out[k.slice(0, 40)] = v.slice(0, 10).map((x) => (typeof x === "string" ? x.slice(0, 80) : x)).filter((x) => ["string", "number", "boolean"].includes(typeof x))
  }
  if (Object.keys(out).length === 0) return undefined
  return JSON.stringify(out).length <= MAX_PROPS_CHARS ? out : undefined
}

function cleanPath(v: unknown): string {
  const s = str(v, 200) ?? "/"
  return s.startsWith("/") ? s.split("?")[0].split("#")[0] : "/"
}

/** Returns null when the batch is unusable. Drops bad events, keeps good ones. */
export function cleanBatch(raw: unknown, now = Date.now()): TrackBatch | null {
  if (!raw || typeof raw !== "object") return null
  const b = raw as Record<string, unknown>
  const visitorId = typeof b.v === "string" && ID_RE.test(b.v) ? b.v : null
  const sessionId = typeof b.s === "string" && ID_RE.test(b.s) ? b.s : null
  const anon = b.anon === true
  // An anonymous batch carries no ids at all; everyone else must have both.
  if (!anon && (!visitorId || !sessionId)) return null
  if (!Array.isArray(b.events)) return null

  const events: TrackEvent[] = []
  for (const e of b.events.slice(0, MAX_EVENTS_PER_BATCH)) {
    if (!e || typeof e !== "object") continue
    const ev = e as Record<string, unknown>
    if (typeof ev.t !== "string" || !TYPE_RE.test(ev.t)) continue
    if (anon && ev.t !== "page_view") continue
    const ts = num(ev.ts)
    events.push({
      t: ev.t,
      ts: ts && Math.abs(ts - now) <= MAX_SKEW_MS ? ts : now,
      path: cleanPath(ev.path),
      p: anon ? undefined : cleanProps(ev.p),
      id: typeof ev.id === "string" && ID_RE.test(ev.id) ? ev.id : undefined,
    })
  }
  if (events.length === 0) return null

  const c = (b.ctx && typeof b.ctx === "object" ? b.ctx : {}) as Record<string, unknown>
  const ctx: TrackContext = anon
    ? {}
    : {
        referrer: str(c.referrer, 500),
        utm_source: str(c.utm_source, 100),
        utm_medium: str(c.utm_medium, 100),
        utm_campaign: str(c.utm_campaign, 150),
        utm_content: str(c.utm_content, 150),
        utm_term: str(c.utm_term, 150),
        fbclid: str(c.fbclid, 200),
        fbp: str(c.fbp, 100),
        fbc: str(c.fbc, 200),
        em: typeof c.em === "string" && /^[a-f0-9]{64}$/.test(c.em) ? c.em : undefined,
        ph: typeof c.ph === "string" && /^[a-f0-9]{64}$/.test(c.ph) ? c.ph : undefined,
        vw: num(c.vw),
        vh: num(c.vh),
        lang: str(c.lang, 20),
        link: str(c.link, 200),
      }

  return { visitorId: visitorId ?? "", sessionId: sessionId ?? "", anon, consent: b.consent === true, ctx, events }
}

/** Highest scroll percent in a set of events, 0 when there is none. */
export function maxScroll(events: TrackEvent[]): number {
  let m = 0
  for (const e of events) {
    if (e.t === "scroll_depth" && typeof e.p?.percent === "number") m = Math.max(m, Math.min(100, e.p.percent))
  }
  return m
}
