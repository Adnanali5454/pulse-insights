import { NextResponse, type NextRequest } from "next/server"

import { isSiteOrigin } from "@/lib/sites"

/**
 * Two jobs, both cheap:
 * 1. Gate /admin pages: no cookie, no page. The cookie signature itself is verified server-side
 *    (lib/admin-auth.ts) by every admin page and API route.
 * 2. Answer CORS for the tracker endpoints (/api/t/*) when the standalone script runs on one of the configured
 *    sites (NEXT_PUBLIC_TRACK_SITES) and posts across origins. Unknown origins get no CORS headers.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl

  if (pathname.startsWith("/api/t")) {
    const origin = request.headers.get("origin")
    const allowed = isSiteOrigin(origin)
    if (request.method === "OPTIONS") {
      return new NextResponse(null, {
        status: allowed ? 204 : 403,
        headers: allowed
          ? {
              "Access-Control-Allow-Origin": origin!,
              "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
              "Access-Control-Allow-Headers": "Content-Type",
              "Access-Control-Max-Age": "86400",
              Vary: "Origin",
            }
          : {},
      })
    }
    const res = NextResponse.next()
    if (allowed) {
      res.headers.set("Access-Control-Allow-Origin", origin!)
      res.headers.set("Vary", "Origin")
    }
    return res
  }

  if (pathname.startsWith("/admin") && pathname !== "/admin/login" && !request.cookies.get("admin_session")) {
    const url = request.nextUrl.clone()
    url.pathname = "/admin/login"
    url.searchParams.set("next", pathname)
    return NextResponse.redirect(url)
  }
  return NextResponse.next()
}

export const config = { matcher: ["/admin/:path*", "/api/t/:path*"] }
