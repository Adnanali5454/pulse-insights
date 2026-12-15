/**
 * Every query behind the Insights pages (admin → Insights), in one place.
 * Each takes a Filter (which site, which dates) so the numbers on every page
 * agree. Reads the first-party tables trk_sessions, trk_events and trk_visitors.
 *
 * A "visitor" here is a person: the canonical id (trk_visitors.canonical_id),
 * so someone who visited all sites counts once in "All sites".
 *
 * shortcuts: reads the raw tables (indexed by time, site and visitor). Add daily
 * summary tables only if a page measures slow. Every list is paged and every
 * report is bounded by a date range (default 30 days).
 */
import type { ExitReason, ReplayFacts } from "@/lib/track/replay-analysis"
import { DEVICE_RANGE, deviceOfWidth, type Device } from "@/lib/track/devices"
import { sql } from "@/lib/db"
import { DEFAULT_SITE, SITE_IDS, isSiteId, type SiteId } from "@/lib/sites"
import { DEFAULT_DAYS, RANGE_DAYS } from "@/lib/track/range"

export type SiteFilter = "all" | SiteId
export interface Filter {
  site: SiteFilter
  from: Date
  to: Date
}

export { DEFAULT_DAYS, RANGE_DAYS }
export const PAGE_SIZE = 50

type Params = Record<string, string | string[] | undefined>
const one = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v)

/** The filter a page asks for, from its URL: ?site=all|saa|le&days=1|7|30|90|395. Anything else falls back to all sites, 30 days. */
export function parseFilter(params: Params, now = new Date()): Filter {
  const site = one(params.site)
  const days = Number(one(params.days))
  const d = (RANGE_DAYS as readonly number[]).includes(days) ? days : DEFAULT_DAYS
  return { site: isSiteId(site) ? site : "all", from: new Date(now.getTime() - d * 86_400_000), to: now }
}

export const daysOf = (f: Filter): number => Math.round((f.to.getTime() - f.from.getTime()) / 86_400_000)

/** A zero-filled list of days (UTC, "YYYY-MM-DD") from the filter's start to its end, so a chart has no gaps. */
export function dayList(f: Filter): string[] {
  const out: string[] = []
  const end = new Date(Date.UTC(f.to.getUTCFullYear(), f.to.getUTCMonth(), f.to.getUTCDate()))
  for (let t = Date.UTC(f.from.getUTCFullYear(), f.from.getUTCMonth(), f.from.getUTCDate()); t <= end.getTime(); t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10))
  return out
}

export const pct = (part: number, whole: number): number => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0)

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>
const q = (text: string, params: unknown[]): Promise<Row[]> => sql.query(text, params) as Promise<Row[]>
const iso = (d: Date) => d.toISOString()
const siteOk = (f: Filter) => f.site
const num = (v: unknown): number => Number(v ?? 0)

/** The session rows in range for the filter, each with the person it belongs to. Used as a CTE by most queries. */
const SESSIONS = `
  SELECT s.*, COALESCE(v.canonical_id, s.visitor_id) AS person, COALESCE(s.site, '${DEFAULT_SITE}') AS site_of
    FROM trk_sessions s LEFT JOIN trk_visitors v ON v.id = s.visitor_id
   WHERE s.first_seen >= $1::timestamptz AND s.first_seen < $2::timestamptz
     AND ($3::text = 'all' OR COALESCE(s.site, '${DEFAULT_SITE}') = $3::text)`

const args = (f: Filter): [string, string, string] => [iso(f.from), iso(f.to), siteOk(f)]

/** A readable source for a session: the campaign's source, else the referring host, else "direct". */
const SOURCE = `COALESCE(NULLIF(utm_source, ''), CASE WHEN referrer IS NULL OR referrer = '' THEN 'direct' ELSE replace(split_part(split_part(referrer, '//', 2), '/', 1), 'www.', '') END)`

// ─── Overview ───────────────────────────────────────────────────────────────

export interface Overview {
  visitors: number
  sessions: number
  pageViews: number
  leadVisitors: number
  leadSessions: number
  conversion: number
  singlePageSessions: number
  bounceRate: number
  avgSeconds: number
  byDay: { day: string; visitors: number; sessions: number; leads: number }[]
}

export async function overview(f: Filter): Promise<Overview> {
  const [t] = await q(
    `WITH s AS (${SESSIONS})
     SELECT COUNT(DISTINCT person) AS visitors, COUNT(*) AS sessions, COALESCE(SUM(page_count), 0) AS page_views,
            COUNT(DISTINCT person) FILTER (WHERE converted) AS lead_visitors, COUNT(*) FILTER (WHERE converted) AS lead_sessions,
            COUNT(*) FILTER (WHERE page_count <= 1) AS single_page,
            COALESCE(AVG(EXTRACT(EPOCH FROM (last_seen - first_seen))), 0) AS avg_seconds
       FROM s`,
    args(f),
  )
  const days = await q(
    `WITH s AS (${SESSIONS})
     SELECT to_char(date_trunc('day', first_seen AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day,
            COUNT(DISTINCT person) AS visitors, COUNT(*) AS sessions, COUNT(*) FILTER (WHERE converted) AS leads
       FROM s GROUP BY 1`,
    args(f),
  )
  const byDay = new Map<string, { visitors: number; sessions: number; leads: number }>()
  for (const r of days) byDay.set(r.day as string, { visitors: num(r.visitors), sessions: num(r.sessions), leads: num(r.leads) })
  const sessions = num(t.sessions)
  return {
    visitors: num(t.visitors),
    sessions,
    pageViews: num(t.page_views),
    leadVisitors: num(t.lead_visitors),
    leadSessions: num(t.lead_sessions),
    conversion: pct(num(t.lead_visitors), num(t.visitors)),
    singlePageSessions: num(t.single_page),
    bounceRate: pct(num(t.single_page), sessions),
    avgSeconds: Math.round(num(t.avg_seconds)),
    byDay: dayList(f).map((day) => ({ day, ...(byDay.get(day) ?? { visitors: 0, sessions: 0, leads: 0 }) })),
  }
}

// ─── Live ───────────────────────────────────────────────────────────────────

export interface LiveRow {
  sessionId: string
  site: string
  path: string
  lastType: string
  lastSeen: string
  device: string | null
  country: string | null
  source: string
}

/** Sessions active in the last 30 minutes, with where each one is now. Ignores the date range. */
export async function live(site: SiteFilter): Promise<LiveRow[]> {
  const rows = await q(
    `SELECT s.id, COALESCE(s.site, '${DEFAULT_SITE}') AS site, s.device, s.country, s.last_seen, ${SOURCE} AS source,
            COALESCE(e.path, s.entry_path) AS path, COALESCE(e.type, 'page_view') AS last_type
       FROM trk_sessions s
       LEFT JOIN LATERAL (SELECT path, type FROM trk_events WHERE session_id = s.id AND ts > NOW() - INTERVAL '30 minutes' ORDER BY ts DESC LIMIT 1) e ON TRUE
      WHERE s.last_seen > NOW() - INTERVAL '30 minutes' AND ($1::text = 'all' OR COALESCE(s.site, '${DEFAULT_SITE}') = $1::text)
      ORDER BY s.last_seen DESC LIMIT 200`,
    [site],
  )
  return rows.map((r) => ({ sessionId: r.id, site: r.site, path: r.path ?? "/", lastType: r.last_type, lastSeen: new Date(r.last_seen).toISOString(), device: r.device, country: r.country, source: r.source }))
}

// ─── Visitors ───────────────────────────────────────────────────────────────

export interface VisitorRow {
  person: string
  firstSeen: string
  lastSeen: string
  sessions: number
  pageViews: number
  converted: boolean
  sites: string[]
  country: string | null
  device: string | null
  source: string
  contactId: string | null
  contactName: string | null
  contactEmail: string | null
  contactPhone: string | null
}

export async function visitors(f: Filter, page = 0): Promise<{ rows: VisitorRow[]; total: number }> {
  const offset = Math.max(0, page) * PAGE_SIZE
  const [count] = await q(`WITH s AS (${SESSIONS}) SELECT COUNT(DISTINCT person) AS n FROM s`, args(f))
  const rows = await q(
    `WITH s AS (${SESSIONS}),
          per AS (
            SELECT person, MIN(first_seen) AS first_seen, MAX(last_seen) AS last_seen, COUNT(*) AS sessions, COALESCE(SUM(page_count), 0) AS page_views,
                   BOOL_OR(converted) AS converted, ARRAY_AGG(DISTINCT site_of) AS sites,
                   (ARRAY_AGG(country ORDER BY first_seen))[1] AS country, (ARRAY_AGG(device ORDER BY first_seen))[1] AS device,
                   (ARRAY_AGG(${SOURCE} ORDER BY first_seen))[1] AS source
              FROM s GROUP BY person ORDER BY MAX(last_seen) DESC LIMIT ${PAGE_SIZE} OFFSET ${offset})
     SELECT per.*, c.id AS contact_id, c.name AS contact_name, c.email AS contact_email, c.phone AS contact_phone
       FROM per
       LEFT JOIN LATERAL (SELECT contact_id FROM trk_visitors t WHERE COALESCE(t.canonical_id, t.id) = per.person AND t.contact_id IS NOT NULL LIMIT 1) tv ON TRUE
       LEFT JOIN contacts c ON c.id = tv.contact_id
      ORDER BY per.last_seen DESC`,
    args(f),
  )
  return {
    total: num(count.n),
    rows: rows.map((r) => ({
      person: r.person,
      firstSeen: new Date(r.first_seen).toISOString(),
      lastSeen: new Date(r.last_seen).toISOString(),
      sessions: num(r.sessions),
      pageViews: num(r.page_views),
      converted: !!r.converted,
      sites: r.sites ?? [],
      country: r.country,
      device: r.device,
      source: r.source,
      contactId: r.contact_id ?? null,
      contactName: r.contact_name ?? null,
      contactEmail: r.contact_email ?? null,
      contactPhone: r.contact_phone ?? null,
    })),
  }
}

export interface TimelineEvent {
  ts: string
  type: string
  path: string
  site: string | null
  props: Record<string, unknown> | null
}
export interface TimelineSession {
  id: string
  site: string
  firstSeen: string
  lastSeen: string
  entryPath: string | null
  source: string
  device: string | null
  country: string | null
  events: TimelineEvent[]
}
export interface Timeline {
  person: string
  ids: string[]
  contact: { id: string; name: string | null; email: string | null; phone: string | null } | null
  sessions: TimelineSession[]
}

const TIMELINE_EVENT_LIMIT = 2000
/** Everything one person did, across all sites: every id that is theirs, their sessions and their events, oldest first. */
export async function timeline(person: string): Promise<Timeline> {
  const ids = ((await sql`SELECT id FROM trk_visitors WHERE id = ${person} OR canonical_id = ${person}`) as Row[]).map((r) => r.id as string)
  if (!ids.includes(person)) ids.push(person)
  const sessions = await q(
    `SELECT s.id, COALESCE(s.site, '${DEFAULT_SITE}') AS site, s.first_seen, s.last_seen, s.entry_path, s.device, s.country, ${SOURCE} AS source
       FROM trk_sessions s WHERE s.visitor_id = ANY($1::text[]) ORDER BY s.first_seen LIMIT 500`,
    [ids],
  )
  const events = await q(
    `SELECT ts, session_id, type, path, site, props FROM trk_events
      WHERE session_id = ANY($1::text[]) AND type NOT IN ('vitals', 'scroll_depth', 'section_view') ORDER BY ts LIMIT ${TIMELINE_EVENT_LIMIT}`,
    [sessions.map((s) => s.id)],
  )
  const bySession = new Map<string, TimelineEvent[]>()
  for (const e of events) {
    const list = bySession.get(e.session_id) ?? []
    list.push({ ts: new Date(e.ts).toISOString(), type: e.type, path: e.path, site: e.site ?? null, props: e.props ?? null })
    bySession.set(e.session_id, list)
  }
  const [c] = await q(
    `SELECT c.id, c.name, c.email, c.phone FROM trk_visitors t JOIN contacts c ON c.id = t.contact_id WHERE t.id = ANY($1::text[]) LIMIT 1`,
    [ids],
  )
  return {
    person,
    ids,
    contact: c ? { id: c.id, name: c.name, email: c.email, phone: c.phone } : null,
    sessions: sessions.map((s) => ({
      id: s.id,
      site: s.site,
      firstSeen: new Date(s.first_seen).toISOString(),
      lastSeen: new Date(s.last_seen).toISOString(),
      entryPath: s.entry_path,
      source: s.source,
      device: s.device,
      country: s.country,
      events: bySession.get(s.id) ?? [],
    })),
  }
}

// ─── Sources and campaigns ──────────────────────────────────────────────────

export interface SourceRow {
  key: string
  visitors: number
  sessions: number
  leads: number
  conversion: number
}

async function grouped(f: Filter, expr: string, extraWhere = ""): Promise<SourceRow[]> {
  const rows = await q(
    `WITH s AS (${SESSIONS})
     SELECT ${expr} AS key, COUNT(DISTINCT person) AS visitors, COUNT(*) AS sessions, COUNT(DISTINCT person) FILTER (WHERE converted) AS leads
       FROM s ${extraWhere} GROUP BY 1 ORDER BY COUNT(*) DESC LIMIT 100`,
    args(f),
  )
  return rows.map((r) => ({ key: r.key, visitors: num(r.visitors), sessions: num(r.sessions), leads: num(r.leads), conversion: pct(num(r.leads), num(r.visitors)) }))
}

export const sources = (f: Filter) => grouped(f, SOURCE)
export const campaigns = (f: Filter) => grouped(f, "utm_campaign", "WHERE utm_campaign IS NOT NULL")
export const countries = (f: Filter) => grouped(f, "COALESCE(country, 'unknown')")
export const devices = (f: Filter) => grouped(f, "COALESCE(device, 'unknown')")
/** The page a session started on: which landing page brings people in, and which of them convert. */
export const entryPages = (f: Filter) => grouped(f, "COALESCE(entry_path, '/')")

// ─── Pages ──────────────────────────────────────────────────────────────────

export interface PageRow {
  path: string
  views: number
  visitors: number
  avgSeconds: number
  avgScroll: number
  exits: number
  exitRate: number
}

export async function pages(f: Filter): Promise<PageRow[]> {
  const rows = await q(
    `WITH s AS (${SESSIONS}),
          ev AS (SELECT e.session_id, e.type, e.path, e.props, e.ts, s.person FROM trk_events e JOIN s ON s.id = e.session_id
                  WHERE e.ts >= $1::timestamptz - INTERVAL '1 day' AND e.ts < $2::timestamptz + INTERVAL '1 day' AND e.type IN ('page_view', 'page_leave')),
          last_view AS (SELECT DISTINCT ON (session_id) session_id, path FROM ev WHERE type = 'page_view' ORDER BY session_id, ts DESC)
     SELECT p.path, p.views, p.visitors, COALESCE(l.avg_ms, 0) AS avg_ms, COALESCE(l.avg_scroll, 0) AS avg_scroll, COALESCE(x.exits, 0) AS exits
       FROM (SELECT path, COUNT(*) AS views, COUNT(DISTINCT person) AS visitors FROM ev WHERE type = 'page_view' GROUP BY path) p
       LEFT JOIN (SELECT path, AVG((props->>'ms')::float) AS avg_ms, AVG((props->>'scroll')::float) AS avg_scroll FROM ev WHERE type = 'page_leave' GROUP BY path) l ON l.path = p.path
       LEFT JOIN (SELECT path, COUNT(*) AS exits FROM last_view GROUP BY path) x ON x.path = p.path
      ORDER BY p.views DESC LIMIT 200`,
    args(f),
  )
  return rows.map((r) => ({
    path: r.path,
    views: num(r.views),
    visitors: num(r.visitors),
    avgSeconds: Math.round(num(r.avg_ms) / 1000),
    avgScroll: Math.round(num(r.avg_scroll)),
    exits: num(r.exits),
    exitRate: pct(num(r.exits), num(r.views)),
  }))
}

// ─── Funnel ─────────────────────────────────────────────────────────────────

export interface FunnelStep {
  key: "visited" | "engaged" | "started" | "lead" | "booked"
  label: string
  note: string
  visitors: number
  sessions: number
  /** Of the step before. */
  stepRate: number
  /** Of the first step. */
  overallRate: number
  /** Visitors who reached the previous step and not this one. */
  dropped: number
}

/** What each step means in terms of what the tracker records. Kept here so the page and the docs read the same. */
export const FUNNEL_DEFS = [
  { key: "visited", label: "Visited", note: "Opened any page" },
  { key: "engaged", label: "Engaged", note: "Opened a second page, or scrolled at least half of one" },
  { key: "started", label: "Started a form or the assistant", note: "Touched a form field or began the scoping questions" },
  { key: "lead", label: "Became a lead", note: "Left their details, subscribed or sent a message" },
  { key: "booked", label: "Booked a call", note: "Confirmed a booking" },
] as const

/** Turns the raw counts of each step into rates and drop-offs. Pure, so the arithmetic is tested without a database. */
export function funnelSteps(counts: { visitors: number; sessions: number }[]): FunnelStep[] {
  const first = counts[0]?.visitors ?? 0
  return FUNNEL_DEFS.map((d, i) => {
    const c = counts[i] ?? { visitors: 0, sessions: 0 }
    const prev = i === 0 ? c : (counts[i - 1] ?? c)
    return {
      key: d.key,
      label: d.label,
      note: d.note,
      visitors: c.visitors,
      sessions: c.sessions,
      stepRate: i === 0 ? 100 : pct(c.visitors, prev.visitors),
      overallRate: pct(c.visitors, first),
      dropped: i === 0 ? 0 : Math.max(0, prev.visitors - c.visitors),
    }
  })
}

export async function funnel(f: Filter): Promise<FunnelStep[]> {
  const [r] = await q(
    `WITH s AS (${SESSIONS}),
          flags AS (
            SELECT e.session_id,
                   BOOL_OR(e.type IN ('form_start', 'field_focus', 'intake_start')) AS started,
                   BOOL_OR(e.type IN ('lead', 'subscribe', 'contact')) AS lead,
                   BOOL_OR(e.type = 'schedule') AS booked
              FROM trk_events e JOIN s ON s.id = e.session_id
             WHERE e.ts >= $1::timestamptz - INTERVAL '1 day' AND e.ts < $2::timestamptz + INTERVAL '1 day'
             GROUP BY e.session_id),
          j AS (SELECT s.person, s.id, (s.page_count >= 2 OR s.max_scroll >= 50) AS engaged,
                       COALESCE(f.started, FALSE) OR COALESCE(f.lead, FALSE) OR COALESCE(f.booked, FALSE) AS started,
                       COALESCE(f.lead, FALSE) OR COALESCE(f.booked, FALSE) OR s.converted AS lead, COALESCE(f.booked, FALSE) AS booked
                  FROM s LEFT JOIN flags f ON f.session_id = s.id)
     SELECT COUNT(DISTINCT person) AS v0, COUNT(*) AS s0,
            COUNT(DISTINCT person) FILTER (WHERE engaged) AS v1, COUNT(*) FILTER (WHERE engaged) AS s1,
            COUNT(DISTINCT person) FILTER (WHERE started) AS v2, COUNT(*) FILTER (WHERE started) AS s2,
            COUNT(DISTINCT person) FILTER (WHERE lead) AS v3, COUNT(*) FILTER (WHERE lead) AS s3,
            COUNT(DISTINCT person) FILTER (WHERE booked) AS v4, COUNT(*) FILTER (WHERE booked) AS s4
       FROM j`,
    args(f),
  )
  return funnelSteps([0, 1, 2, 3, 4].map((i) => ({ visitors: num(r[`v${i}`]), sessions: num(r[`s${i}`]) })))
}

/** Where the people who did not become a lead left: the last page they viewed. Top 15. */
export async function dropOffPages(f: Filter): Promise<{ path: string; sessions: number }[]> {
  const rows = await q(
    `WITH s AS (${SESSIONS}),
          last_view AS (SELECT DISTINCT ON (e.session_id) e.session_id, e.path FROM trk_events e JOIN s ON s.id = e.session_id
                         WHERE e.type = 'page_view' AND e.ts >= $1::timestamptz - INTERVAL '1 day' AND e.ts < $2::timestamptz + INTERVAL '1 day'
                         ORDER BY e.session_id, e.ts DESC)
     SELECT l.path, COUNT(*) AS sessions FROM last_view l JOIN s ON s.id = l.session_id WHERE NOT s.converted GROUP BY l.path ORDER BY COUNT(*) DESC LIMIT 15`,
    args(f),
  )
  return rows.map((r) => ({ path: r.path, sessions: num(r.sessions) }))
}

// ─── Leads ──────────────────────────────────────────────────────────────────

export interface LeadRow {
  id: string
  name: string | null
  email: string | null
  phone: string | null
  source: string
  createdAt: string
  site: string | null
  firstReferrer: string | null
  firstUtmSource: string | null
  firstUtmCampaign: string | null
  entryPath: string | null
  sessionsBefore: number
  person: string | null
}

export async function leads(f: Filter, page = 0): Promise<{ rows: LeadRow[]; total: number }> {
  const offset = Math.max(0, page) * PAGE_SIZE
  const siteTag = f.site === "all" ? null : `site-${f.site}`
  const [count] = (await sql`SELECT COUNT(*) AS n FROM contacts c WHERE c.created_at >= ${iso(f.from)}::timestamptz AND c.created_at < ${iso(f.to)}::timestamptz AND (${siteTag}::text IS NULL OR ${siteTag}::text = ANY(c.tags))`) as Row[]
  const rows = await q(
    `SELECT c.id, c.name, c.email, c.phone, c.source, c.created_at, v.first_site, v.first_referrer, v.first_utm_source, v.first_utm_campaign,
            COALESCE(v.canonical_id, v.id) AS person,
            (SELECT entry_path FROM trk_sessions s WHERE s.visitor_id = v.id ORDER BY first_seen LIMIT 1) AS entry_path,
            (SELECT COUNT(*) FROM trk_sessions s WHERE s.visitor_id = v.id AND s.first_seen <= c.created_at) AS sessions_before,
            (SELECT substring(tg FROM 6) FROM unnest(c.tags) tg WHERE tg LIKE 'site-%' LIMIT 1) AS site_tag
       FROM contacts c
       LEFT JOIN LATERAL (SELECT * FROM trk_visitors WHERE contact_id = c.id ORDER BY first_seen LIMIT 1) v ON TRUE
      WHERE c.created_at >= $1::timestamptz AND c.created_at < $2::timestamptz AND ($3::text IS NULL OR $3::text = ANY(c.tags))
      ORDER BY c.created_at DESC LIMIT ${PAGE_SIZE} OFFSET ${offset}`,
    [iso(f.from), iso(f.to), siteTag],
  )
  return {
    total: num(count.n),
    rows: rows.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      phone: r.phone,
      source: r.source,
      createdAt: new Date(r.created_at).toISOString(),
      site: r.site_tag ?? r.first_site ?? null,
      firstReferrer: r.first_referrer ?? null,
      firstUtmSource: r.first_utm_source ?? null,
      firstUtmCampaign: r.first_utm_campaign ?? null,
      entryPath: r.entry_path ?? null,
      sessionsBefore: num(r.sessions_before),
      person: r.person ?? null,
    })),
  }
}

// ─── Heatmaps ───────────────────────────────────────────────────────────────

export interface HeatmapPoint {
  /** Position across the page, percent of its width (0 to 100). */
  x: number
  /** Position down the page, pixels from the top. */
  y: number
}
export interface Heatmap {
  path: string
  device: Device
  points: HeatmapPoint[]
  totalClicks: number
  /** Page height in pixels at this device's width (the tallest a click reported; falls back to the lowest click). */
  height: number
  viewers: number
  /** Share of viewers who scrolled at least this far, in percent. */
  reach: { at: number; pct: number }[]
  topElements: { name: string; clicks: number; rage: number }[]
  /** Clicks on this page from each kind of device, so the page can say which have data. */
  byDevice: Record<Device, number>
}

/** Pages that have been viewed in the range, most viewed first, with how many clicks each had. */
export async function heatmapPaths(f: Filter): Promise<{ path: string; views: number; clicks: number }[]> {
  const rows = await q(
    `WITH s AS (${SESSIONS})
     SELECT e.path, COUNT(*) FILTER (WHERE e.type = 'page_view') AS views, COUNT(*) FILTER (WHERE e.type = 'click') AS clicks
       FROM trk_events e JOIN s ON s.id = e.session_id
      WHERE e.ts >= $1::timestamptz AND e.ts < $2::timestamptz AND e.type IN ('page_view', 'click')
      GROUP BY e.path ORDER BY views DESC, clicks DESC LIMIT 60`,
    args(f),
  )
  return rows.map((r) => ({ path: r.path, views: num(r.views), clicks: num(r.clicks) }))
}

const HEATMAP_POINT_LIMIT = 6000
export const REACH_STEPS = [10, 25, 50, 75, 90, 100] as const

/** Where people clicked and how far they scrolled on one page, for the filter's site and dates, on one kind of device. */
export async function heatmap(f: Filter, path: string, device: Device = "desktop"): Promise<Heatmap> {
  const [lo, hi] = DEVICE_RANGE[device]
  const range = [...args(f), path, lo, hi]
  const clicks = await q(
    `WITH s AS (${SESSIONS})
     SELECT (e.props->>'x')::float AS x, (e.props->>'y')::float AS y, (e.props->>'h')::float AS h, e.props->>'name' AS name, e.type
       FROM trk_events e JOIN s ON s.id = e.session_id
      WHERE e.path = $4 AND e.type IN ('click', 'rage_click') AND e.ts >= $1::timestamptz AND e.ts < $2::timestamptz AND e.props ? 'x' AND e.props ? 'y'
        AND COALESCE(NULLIF(e.props->>'vw', '')::float, COALESCE(s.viewport_w, 1440)) >= $5 AND COALESCE(NULLIF(e.props->>'vw', '')::float, COALESCE(s.viewport_w, 1440)) < $6
      ORDER BY e.ts DESC LIMIT ${HEATMAP_POINT_LIMIT}`,
    range,
  )
  const [reach] = await q(
    `WITH s AS (${SESSIONS}),
          viewed AS (SELECT DISTINCT e.session_id FROM trk_events e JOIN s ON s.id = e.session_id WHERE e.path = $4 AND e.type = 'page_view' AND e.ts >= $1::timestamptz AND e.ts < $2::timestamptz AND COALESCE(s.viewport_w, 1440) >= $5 AND COALESCE(s.viewport_w, 1440) < $6),
          depth AS (SELECT e.session_id, MAX((e.props->>'percent')::float) AS p FROM trk_events e JOIN viewed v ON v.session_id = e.session_id WHERE e.path = $4 AND e.type = 'scroll_depth' GROUP BY e.session_id)
     SELECT (SELECT COUNT(*) FROM viewed) AS viewers,
            ${REACH_STEPS.map((p) => `(SELECT COUNT(*) FROM depth WHERE p >= ${p}) AS r${p}`).join(", ")}`,
    range,
  )
  const split = await q(
    `WITH s AS (${SESSIONS})
     SELECT COALESCE(NULLIF(e.props->>'vw', '')::float, COALESCE(s.viewport_w, 1440)) AS vw
       FROM trk_events e JOIN s ON s.id = e.session_id
      WHERE e.path = $4 AND e.type = 'click' AND e.ts >= $1::timestamptz AND e.ts < $2::timestamptz`,
    [...args(f), path],
  )
  const byDevice: Record<Device, number> = { desktop: 0, tablet: 0, phone: 0 }
  for (const r of split) byDevice[deviceOfWidth(r.vw)]++
  const viewers = num(reach?.viewers)
  const real = clicks.filter((c) => c.type === "click")
  const byName = new Map<string, { clicks: number; rage: number }>()
  for (const c of clicks) {
    const name = String(c.name ?? "").slice(0, 60) || "(unnamed)"
    const row = byName.get(name) ?? { clicks: 0, rage: 0 }
    if (c.type === "rage_click") row.rage++
    else row.clicks++
    byName.set(name, row)
  }
  const heights = real.map((c) => num(c.h)).filter((h) => h > 0)
  const lowest = real.reduce((m, c) => Math.max(m, num(c.y)), 0)
  return {
    path,
    device,
    points: real.map((c) => ({ x: Math.min(100, Math.max(0, num(c.x))), y: Math.max(0, num(c.y)) })),
    totalClicks: real.length,
    height: heights.length ? Math.max(...heights) : Math.max(900, Math.ceil(lowest + 200)),
    viewers,
    reach: REACH_STEPS.map((at) => ({ at, pct: pct(num(reach?.[`r${at}`]), viewers) })),
    topElements: [...byName.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.clicks + b.rage - (a.clicks + a.rage)).slice(0, 15),
    byDevice,
  }
}

// ─── Session replays ────────────────────────────────────────────────────────

export interface ReplayRow {
  pageId: string
  sessionId: string
  site: string
  path: string
  startedAt: string
  seconds: number
  kilobytes: number
  converted: boolean
  device: string | null
  country: string | null
  source: string
  exit: ExitReason
  headline: string
  note: string | null
  clicks: number
  deadClicks: number
  rageClicks: number
  scrollPct: number | null
}

export interface ReplayOptions {
  /** Show visits where the visitor never touched the page. Hidden by default: they are counted in the drop-off report. */
  empty?: boolean
  exit?: ExitReason
  path?: string
}

const EXIT_REASONS: readonly ExitReason[] = ["converted", "form_abandoned", "frustrated", "bounced", "read_through", "left_early", "skimmed", "empty"]
export const parseExit = (v: string | string[] | undefined): ExitReason | undefined => EXIT_REASONS.find((r) => r === one(v))

/** The replay list's own filters, from the URL: ?empty=1 shows visits with no interaction, ?exit=frustrated, ?path=/for/crm/india. */
export function parseReplayOptions(params: Params): ReplayOptions {
  const path = one(params.path)
  return { empty: one(params.empty) === "1", exit: parseExit(params.exit), path: path && path.startsWith("/") ? path.slice(0, 200) : undefined }
}

/**
 * Recordings, one row per page load, from the summaries the replay-analysis job writes (lib/track/replay-summary.ts), so the list
 * never reads the events themselves. A visit appears about ten minutes after it ends, once it has been analysed.
 * `hiddenEmpty` is how many visits without any interaction were left out.
 */
export async function replays(f: Filter, page = 0, o: ReplayOptions = {}): Promise<{ rows: ReplayRow[]; total: number; hiddenEmpty: number }> {
  const offset = Math.max(0, page) * PAGE_SIZE
  const base = args(f)
  const where = `m.had_snapshot AND ($4::text IS NULL OR m.exit_reason = $4) AND ($5::text IS NULL OR m.path = $5)`
  const extra = [o.exit ?? null, o.path ?? null]
  const showEmpty = o.empty || o.exit === "bounced"
  const visible = showEmpty ? "TRUE" : "m.exit_reason <> 'bounced'"
  const [count] = await q(
    `WITH s AS (${SESSIONS}) SELECT COUNT(*) FILTER (WHERE ${visible}) AS n, COUNT(*) FILTER (WHERE m.exit_reason = 'bounced') AS empty
       FROM trk_replay_summary m JOIN s ON s.id = m.session_id WHERE ${where}`,
    [...base, ...extra],
  )
  const rows = await q(
    `WITH s AS (${SESSIONS})
     SELECT m.page_id, m.session_id, COALESCE(m.site, '${DEFAULT_SITE}') AS site, m.path, m.started_at, m.duration_ms / 1000.0 AS seconds, m.bytes / 1000.0 AS kb,
            s.converted, s.device, s.country, ${SOURCE.replace(/\b(utm_source|referrer)\b/g, "s.$1")} AS source,
            m.exit_reason, m.headline, NULLIF(m.ai_summary, '') AS note, m.clicks, m.dead_clicks, m.rage_clicks, m.max_scroll_pct
       FROM trk_replay_summary m JOIN s ON s.id = m.session_id
      WHERE ${where} AND ${visible}
      ORDER BY m.started_at DESC LIMIT ${PAGE_SIZE} OFFSET ${offset}`,
    [...base, ...extra],
  )
  return {
    total: num(count?.n),
    hiddenEmpty: showEmpty ? 0 : num(count?.empty),
    rows: rows.map((r) => ({
      pageId: r.page_id,
      sessionId: r.session_id,
      site: r.site,
      path: r.path,
      startedAt: new Date(r.started_at).toISOString(),
      seconds: Math.round(num(r.seconds)),
      kilobytes: Math.round(num(r.kb)),
      converted: !!r.converted,
      device: r.device ?? null,
      country: r.country ?? null,
      source: r.source,
      exit: r.exit_reason as ExitReason,
      headline: r.headline,
      note: r.note ?? null,
      clicks: num(r.clicks),
      deadClicks: num(r.dead_clicks),
      rageClicks: num(r.rage_clicks),
      scrollPct: r.max_scroll_pct === null ? null : num(r.max_scroll_pct),
    })),
  }
}

/** One recording's analysis, for the page above the player. Null when it has not been analysed yet. */
export async function replaySummary(pageId: string): Promise<{ facts: ReplayFacts; note: string | null; path: string; site: string; startedAt: string } | null> {
  const [r] = await q(`SELECT facts, NULLIF(ai_summary, '') AS note, path, COALESCE(site, '${DEFAULT_SITE}') AS site, started_at FROM trk_replay_summary WHERE page_id = $1`, [pageId])
  return r ? { facts: r.facts as ReplayFacts, note: r.note ?? null, path: r.path, site: r.site, startedAt: new Date(r.started_at).toISOString() } : null
}

export interface DropOffPage { site: string; path: string; visits: number; bounced: number; formAbandoned: number; frustrated: number; readThrough: number; converted: number; deadClicks: number; rageClicks: number; avgSeconds: number }
export interface DeadTarget { site: string; path: string; target: string; kind: "no_response" | "unclickable"; clicks: number; recordings: number }
export interface ReplayInsights { analysed: number; byExit: { reason: ExitReason; n: number }[]; pages: DropOffPage[]; deadTargets: DeadTarget[] }

/** Why visitors leave, page by page, and what they click that does nothing: the answer to "where do we lose people". */
export async function replayInsights(f: Filter): Promise<ReplayInsights> {
  const a = args(f)
  const [byExit, pages, targets] = await Promise.all([
    q(`WITH s AS (${SESSIONS}) SELECT m.exit_reason AS reason, COUNT(*) AS n FROM trk_replay_summary m JOIN s ON s.id = m.session_id WHERE m.had_snapshot GROUP BY 1 ORDER BY 2 DESC`, a),
    q(
      `WITH s AS (${SESSIONS})
       SELECT COALESCE(m.site, '${DEFAULT_SITE}') AS site, m.path, COUNT(*) AS visits,
              COUNT(*) FILTER (WHERE m.exit_reason = 'bounced') AS bounced, COUNT(*) FILTER (WHERE m.exit_reason = 'form_abandoned') AS form,
              COUNT(*) FILTER (WHERE m.exit_reason = 'frustrated') AS frustrated, COUNT(*) FILTER (WHERE m.exit_reason = 'read_through') AS read,
              COUNT(*) FILTER (WHERE m.exit_reason = 'converted') AS converted, SUM(m.dead_clicks) AS dead, SUM(m.rage_clicks) AS rage, AVG(m.duration_ms) / 1000.0 AS avg_s
         FROM trk_replay_summary m JOIN s ON s.id = m.session_id WHERE m.had_snapshot
        GROUP BY 1, 2 ORDER BY visits DESC LIMIT 20`,
      a,
    ),
    q(
      `WITH s AS (${SESSIONS})
       SELECT COALESCE(m.site, '${DEFAULT_SITE}') AS site, m.path, d->>'target' AS target, d->>'kind' AS kind, COUNT(*) AS clicks, COUNT(DISTINCT m.page_id) AS recordings
         FROM trk_replay_summary m JOIN s ON s.id = m.session_id, jsonb_array_elements(m.facts->'deadClicks') d
        WHERE m.had_snapshot GROUP BY 1, 2, 3, 4 ORDER BY clicks DESC LIMIT 15`,
      a,
    ),
  ])
  return {
    analysed: byExit.reduce((n, r) => n + num(r.n), 0),
    byExit: byExit.map((r) => ({ reason: r.reason as ExitReason, n: num(r.n) })),
    pages: pages.map((r) => ({ site: r.site, path: r.path, visits: num(r.visits), bounced: num(r.bounced), formAbandoned: num(r.form), frustrated: num(r.frustrated), readThrough: num(r.read), converted: num(r.converted), deadClicks: num(r.dead), rageClicks: num(r.rage), avgSeconds: Math.round(num(r.avg_s)) })),
    deadTargets: targets.map((r) => ({ site: r.site, path: r.path, target: r.target, kind: r.kind, clicks: num(r.clicks), recordings: num(r.recordings) })),
  }
}

/** Where visitors clicked and the page did not answer, on one page, in the heatmap's own coordinates (x across 0 to 100, y down in pixels). */
export async function deadClickPoints(f: Filter, path: string): Promise<{ x: number; y: number; kind: "no_response" | "unclickable" }[]> {
  const rows = await q(
    `WITH s AS (${SESSIONS})
     SELECT (d->>'px')::float AS x, (d->>'py')::float AS y, d->>'kind' AS kind
       FROM trk_replay_summary m JOIN s ON s.id = m.session_id, jsonb_array_elements(m.facts->'deadClicks') d
      WHERE m.path = $4 AND ($3::text = 'all' OR COALESCE(m.site, '${DEFAULT_SITE}') = $3::text) LIMIT 2000`,
    [...args(f), path],
  )
  return rows.map((r) => ({ x: Math.min(100, Math.max(0, num(r.x))), y: Math.max(0, num(r.y)), kind: r.kind }))
}

/** Every event of one recording, in order, ready for the player. */
export async function replayEvents(pageId: string): Promise<Record<string, unknown>[]> {
  const rows = await q(`SELECT events FROM trk_replays WHERE page_id = $1 ORDER BY seq`, [pageId])
  return rows.flatMap((r) => (Array.isArray(r.events) ? (r.events as Record<string, unknown>[]) : []))
}

// ─── Tracking health ────────────────────────────────────────────────────────

export interface SiteHealth {
  site: SiteId
  lastEvent: string | null
  events24h: number
  sessions24h: number
  anonEvents24h: number
  replayPages24h: number
  viewedPages7d: string[]
}

/** Is each site still being counted? Looks at the last day and the last week, whatever the page's date filter says. */
export async function trackingHealth(): Promise<SiteHealth[]> {
  const out: SiteHealth[] = []
  for (const site of SITE_IDS) {
    const [a] = await q(
      `SELECT MAX(ts) AS last_event, COUNT(*) FILTER (WHERE ts > NOW() - INTERVAL '24 hours') AS events,
              COUNT(*) FILTER (WHERE ts > NOW() - INTERVAL '24 hours' AND session_id = 'anon') AS anon
         FROM trk_events WHERE COALESCE(site, '${DEFAULT_SITE}') = $1`,
      [site],
    )
    const [b] = await q(`SELECT COUNT(*) AS n FROM trk_sessions WHERE COALESCE(site, '${DEFAULT_SITE}') = $1 AND first_seen > NOW() - INTERVAL '24 hours'`, [site])
    const [c] = await q(`SELECT COUNT(DISTINCT page_id) AS n FROM trk_replays WHERE COALESCE(site, '${DEFAULT_SITE}') = $1 AND ts > NOW() - INTERVAL '24 hours'`, [site])
    const pagesSeen = await q(`SELECT DISTINCT path FROM trk_events WHERE COALESCE(site, '${DEFAULT_SITE}') = $1 AND type = 'page_view' AND ts > NOW() - INTERVAL '7 days'`, [site])
    out.push({
      site,
      lastEvent: a?.last_event ? new Date(a.last_event).toISOString() : null,
      events24h: num(a?.events),
      sessions24h: num(b?.n),
      anonEvents24h: num(a?.anon),
      replayPages24h: num(c?.n),
      viewedPages7d: pagesSeen.map((r) => String(r.path)),
    })
  }
  return out
}
