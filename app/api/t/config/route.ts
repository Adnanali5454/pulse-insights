import { cookies } from "next/headers"
import { NextResponse } from "next/server"

import { countryOf } from "@/lib/track/country"
import { needsConsent } from "@/lib/track/consent"
import { VISITOR_COOKIE, VISITOR_ID_RE } from "@/lib/track/visitor"

export const dynamic = "force-dynamic"

/**
 * Tells the tracker whether this visitor must opt in first, and, when the
 * browser's storage was cleared but the server-set cookie survived, which
 * visitor this is. Never cached: it depends on who asks.
 */
export async function GET(request: Request) {
  const vid = (await cookies()).get(VISITOR_COOKIE)?.value
  return NextResponse.json(
    { consent: needsConsent(countryOf(request)), vid: vid && VISITOR_ID_RE.test(vid) ? vid : undefined },
    { headers: { "Cache-Control": "private, no-store" } },
  )
}
