import { NextResponse } from "next/server"

import { requireAdmin } from "@/lib/admin-auth"
import { replayEvents } from "@/lib/track/reports"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/** The recorded events of one visit, for the admin replay player. Admin only. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin()
  if (denied) return denied
  const { id } = await params
  const events = await replayEvents(decodeURIComponent(id))
  if (events.length === 0) return NextResponse.json({ error: "Not found" }, { status: 404 })
  return NextResponse.json({ events })
}
