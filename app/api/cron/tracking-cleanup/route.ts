import { NextResponse } from "next/server"

import { sanitizeErrorMessage } from "@/lib/api-response"
import { cronAuthorized } from "@/lib/cron-auth"
import { purgeOrphanSummaries } from "@/lib/track/replay-summary"
import { capReplayStorage, purgeOldTracking } from "@/lib/track/retention"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 120

/** Daily: delete events and sessions past the retention period, keep replay storage under its cap, drop orphaned summaries. */
export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  try {
    const tracking = await purgeOldTracking()
    const replaysOverCap = await capReplayStorage()
    const summariesGone = await purgeOrphanSummaries()
    return NextResponse.json({ ok: true, tracking, replaysOverCap, summariesGone })
  } catch (err) {
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}
