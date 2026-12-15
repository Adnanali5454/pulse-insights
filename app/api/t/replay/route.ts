/**
 * Session replay ingest. The browser posts batches of a recording here (same domain,
 * so ad blockers leave it alone). Bots and signed-in admins are dropped, a batch is
 * stored only for a session the tracker already recorded with the visitor's consent,
 * and a recording stops growing at MAX_RECORDING_BYTES.
 */
import { cookies } from "next/headers"
import { NextResponse } from "next/server"

import { sql } from "@/lib/db"
import { isBotUA } from "@/lib/track/ua-parse"
import { getClientIp } from "@/lib/rate-limit"
import { siteOf } from "@/lib/sites"
import { SESSION_COOKIE } from "@/lib/admin-auth"
import { MAX_BATCH_BYTES, MAX_RECORDING_BYTES, cleanReplayBatch } from "@/lib/track/replay"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const hits = new Map<string, { n: number; reset: number }>()
const PER_MINUTE = 120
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
  if (!allowed(getClientIp(request))) return new NextResponse(null, { status: 429 })
  let text: string
  try {
    text = await request.text()
  } catch {
    return noContent()
  }
  if (text.length > MAX_BATCH_BYTES) return new NextResponse(null, { status: 413 })
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return new NextResponse(null, { status: 400 })
  }
  const batch = cleanReplayBatch(raw)
  if (!batch) return new NextResponse(null, { status: 400 })
  if (isBotUA(request.headers.get("user-agent"))) return noContent()
  try {
    const c = await cookies()
    if (c.get(SESSION_COOKIE)?.value) return noContent()
  } catch {
    // not in a request scope: treat as not admin
  }
  try {
    // Only a session the tracker recorded (so one that agreed to tracking) can have a recording.
    const [session] = await sql`SELECT site FROM trk_sessions WHERE id = ${batch.sessionId}`
    if (!session) return noContent()
    const [{ used }] = (await sql`SELECT COALESCE(SUM(bytes), 0)::int AS used FROM trk_replays WHERE page_id = ${batch.pageId}`) as { used: number }[]
    if (used + text.length > MAX_RECORDING_BYTES) return noContent()
    const stamps = batch.events.map((e) => e.timestamp as number)
    await sql`
      INSERT INTO trk_replays (page_id, session_id, seq, path, site, first_event_ts, last_event_ts, bytes, events)
      VALUES (${batch.pageId}, ${batch.sessionId}, ${batch.seq}, ${batch.path}, ${session.site ?? siteOf(request)},
              ${Math.min(...stamps)}, ${Math.max(...stamps)}, ${text.length}, ${JSON.stringify(batch.events)}::jsonb)
      ON CONFLICT (page_id, seq) DO NOTHING`
  } catch (err) {
    console.error("[replay] ingest failed:", err instanceof Error ? err.message : err)
  }
  return noContent()
}
