import { cookies } from "next/headers"
import { NextResponse } from "next/server"

import { VISITOR_COOKIE, VISITOR_ID_RE, linkSecret, signLink } from "@/lib/track/visitor"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * A short-lived signed token naming this browser's visitor, for the tracker to
 * put on links to the other site (lib/track/visitor.ts). Only a browser that
 * holds the server-set visitor cookie gets one, so knowing an id is not enough.
 */
export async function GET() {
  const id = (await cookies()).get(VISITOR_COOKIE)?.value
  const secret = linkSecret()
  if (!id || !VISITOR_ID_RE.test(id) || !secret) return new NextResponse(null, { status: 204 })
  return NextResponse.json({ token: signLink(id, secret) }, { headers: { "Cache-Control": "private, no-store" } })
}
