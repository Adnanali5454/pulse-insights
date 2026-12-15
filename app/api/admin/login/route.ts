import { NextResponse } from "next/server"
import { checkPassword, createSessionToken, SESSION_COOKIE, sessionCookieOptions } from "@/lib/admin-auth"
import { getClientIp, rateLimit } from "@/lib/rate-limit"

export async function POST(request: Request) {
  const limit = await rateLimit(`login:${getClientIp(request)}`, 10, 15 * 60 * 1000)
  if (!limit.success) return NextResponse.json({ error: "Too many attempts. Try again later." }, { status: 429 })

  const body = await request.json().catch(() => ({}))
  const password = typeof body?.password === "string" ? body.password : ""
  if (!checkPassword(password)) return NextResponse.json({ error: "Wrong password" }, { status: 401 })

  const res = NextResponse.json({ ok: true })
  res.cookies.set(SESSION_COOKIE, createSessionToken(), sessionCookieOptions)
  return res
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true })
  res.cookies.set(SESSION_COOKIE, "", { ...sessionCookieOptions, maxAge: 0 })
  return res
}
