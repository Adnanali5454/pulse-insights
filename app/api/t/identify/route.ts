import { NextResponse } from "next/server"

import { siteOf } from "@/lib/sites"
import { getClientIp, rateLimit } from "@/lib/rate-limit"
import { recordLead } from "@/lib/track/contacts"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * A visitor became a lead. Call this from your form handler (or the browser, right after a successful submit) with
 * { email?, phone?, name?, source?, visitorId } where visitorId is localStorage "trk_v" in the browser.
 * Rate limited per IP. Answers 204 whatever happens, so it cannot be used to test which emails are known.
 */
export async function POST(request: Request) {
  const limited = await rateLimit(`identify:${getClientIp(request)}`, 20, 60_000)
  if (!limited.success) return new NextResponse(null, { status: 429 })
  try {
    const text = await request.text()
    if (text.length > 4096) return new NextResponse(null, { status: 413 })
    const body = JSON.parse(text) as Record<string, unknown>
    await recordLead({
      name: body.name as string,
      email: body.email as string,
      phone: body.phone as string,
      source: body.source as string,
      visitorId: body.visitorId as string,
      site: siteOf(request),
    })
  } catch (err) {
    console.error("[identify]", err instanceof Error ? err.message : err)
  }
  return new NextResponse(null, { status: 204 })
}
