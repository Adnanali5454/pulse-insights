/**
 * First-party analytics ingest. The browser tracker posts batches of events
 * here (same domain, so ad blockers leave it alone). Bots and signed-in admins
 * are dropped, not stored: the numbers then mean real visitors.
 */
import { cookies } from "next/headers"
import { NextResponse } from "next/server"

import { SESSION_COOKIE } from "@/lib/admin-auth"
import { sql } from "@/lib/db"
import { getClientIp } from "@/lib/rate-limit"
import { isBotUA, parseUA } from "@/lib/track/ua-parse"
import { SITE_URLS, siteOf } from "@/lib/sites"
import { countryOf } from "@/lib/track/country"
import { CONVERSION_TYPES, cleanBatch, maxScroll } from "@/lib/track/events"
import { META_EVENTS } from "@/lib/meta/events"
import { sendCapiEvent } from "@/lib/meta/capi"
import { linkSecret, verifyLink, visitorCookie } from "@/lib/track/visitor"
import { ensureVisitor, linkVisitors } from "@/lib/track/visitor-db"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const MAX_BODY_BYTES = 64 * 1024

// shortcut: per-process counter, not the shared rate_limits table. rateLimit()
// runs a DELETE on every call, too heavy for an endpoint hit this often. One
// process serves the site; move to a shared store if it ever runs as several.
// 600 a minute: mobile carriers put thousands of people behind one address, and
// a busy visitor sends about ten batches a minute. This only stops a flood.
const hits = new Map<string, { n: number; reset: number }>()
const PER_MINUTE = 600
function allowed(ip: string, now = Date.now()): boolean {
  if (hits.size > 5000) hits.clear()
  const h = hits.get(ip)
  if (!h || now > h.reset) {
    hits.set(ip, { n: 1, reset: now + 60_000 })
    return true
  }
  return ++h.n <= PER_MINUTE
}

const noContent = () => new NextResponse(null, { status: 204 })

export async function POST(request: Request) {
  const ip = getClientIp(request)
  if (!allowed(ip)) return new NextResponse(null, { status: 429 })

  let text: string
  try {
    text = await request.text()
  } catch {
    return noContent()
  }
  if (text.length > MAX_BODY_BYTES) return new NextResponse(null, { status: 413 })

  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return new NextResponse(null, { status: 400 })
  }
  const batch = cleanBatch(raw)
  if (!batch) return new NextResponse(null, { status: 400 })

  const ua = request.headers.get("user-agent")
  if (isBotUA(ua)) return noContent()
  try {
    const c = await cookies()
    if (c.get(SESSION_COOKIE)?.value) return noContent()
  } catch {
    // cookies() can throw outside a request scope; treat as not admin.
  }

  const sessionId = batch.anon ? "anon" : batch.sessionId
  const visitorId = batch.anon ? null : batch.visitorId
  const site = siteOf(request)

  try {
    if (!batch.anon) {
      const parsed = parseUA(ua)
      const first = batch.events[0]
      const { ctx } = batch
      const [session] = await sql`
        INSERT INTO trk_sessions (id, visitor_id, entry_path, referrer, utm_source, utm_medium, utm_campaign, utm_content, utm_term, fbclid,
                                  country, device, browser, os, viewport_w, event_count, page_count, max_scroll, converted, site)
        VALUES (${sessionId}, ${visitorId}, ${first.path}, ${ctx.referrer ?? null}, ${ctx.utm_source ?? null}, ${ctx.utm_medium ?? null},
                ${ctx.utm_campaign ?? null}, ${ctx.utm_content ?? null}, ${ctx.utm_term ?? null}, ${ctx.fbclid ?? null},
                ${countryOf(request)}, ${parsed.device}, ${parsed.browser}, ${parsed.os}, ${ctx.vw ?? null},
                ${batch.events.length}, ${batch.events.filter((e) => e.t === "page_view").length}, ${maxScroll(batch.events)},
                ${batch.events.some((e) => CONVERSION_TYPES.has(e.t))}, ${site})
        ON CONFLICT (id) DO UPDATE SET
          last_seen = NOW(),
          event_count = trk_sessions.event_count + EXCLUDED.event_count,
          page_count = trk_sessions.page_count + EXCLUDED.page_count,
          max_scroll = GREATEST(trk_sessions.max_scroll, EXCLUDED.max_scroll),
          converted = trk_sessions.converted OR EXCLUDED.converted
        RETURNING (xmax = 0) AS inserted
      `
      // The visitor row is written once, when the session is new, not on every batch.
      if (session?.inserted) await ensureVisitor(visitorId!, { site, referrer: ctx.referrer ?? null, utmSource: ctx.utm_source ?? null, utmCampaign: ctx.utm_campaign ?? null })
      // Arrived by a signed link from the other site: the same person as the visitor it names.
      const linked = ctx.link ? verifyLink(ctx.link, linkSecret()) : null
      if (linked) await linkVisitors(visitorId!, linked, site)
    }

    // One round trip for the whole batch.
    await sql.query(
      `INSERT INTO trk_events (ts, session_id, visitor_id, site, type, path, props)
       SELECT to_timestamp(t / 1000.0), $1, $2, $7, ty, pa, pr::jsonb
         FROM unnest($3::float8[], $4::text[], $5::text[], $6::text[]) AS u(t, ty, pa, pr)`,
      [
        sessionId,
        visitorId,
        batch.events.map((e) => e.ts),
        batch.events.map((e) => e.t),
        batch.events.map((e) => e.path),
        batch.events.map((e) => (e.p ? JSON.stringify(e.p) : null)),
        site,
      ],
    )
  } catch (err) {
    console.error("[track] ingest failed:", err instanceof Error ? err.message : err)
    return noContent() // never make a visitor's page wait on or see an analytics error
  }

  if (batch.consent && !batch.anon) {
    // The address of the site the visit was on (an event from one site must not carry another site's address).
    const base = (SITE_URLS[site] ?? "").replace(/\/$/, "")
    for (const e of batch.events) {
      if (!META_EVENTS[e.t]) continue
      void sendCapiEvent({
        type: e.t,
        eventId: e.id,
        time: Math.floor(e.ts / 1000),
        url: base + e.path,
        ip,
        userAgent: ua,
        fbp: batch.ctx.fbp,
        fbc: batch.ctx.fbc,
        em: batch.ctx.em,
        ph: batch.ctx.ph,
        visitorId: visitorId!,
        custom: e.p,
      })
    }
  }

  const res = noContent()
  // Mirror the visitor id in a server-set cookie, so cleared browser storage does not make a new person.
  if (!batch.anon && batch.consent) res.cookies.set(visitorCookie(visitorId!))
  return res
}
