import crypto from "crypto"
import { cookies } from "next/headers"
import { NextResponse } from "next/server"

/**
 * Single-owner admin authentication.
 *
 * Set ADMIN_PASSWORD and SESSION_SECRET (32+ random characters) in the environment.
 * A successful login sets an HttpOnly cookie holding `expiry.signature`, where the
 * signature is an HMAC-SHA256 of the expiry keyed with SESSION_SECRET. No session table.
 */

export const SESSION_COOKIE = "admin_session"
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7 // 7 days

function secret(): string {
  const s = process.env.SESSION_SECRET
  if (!s || s.length < 32) throw new Error("SESSION_SECRET must be set to at least 32 characters")
  return s
}

function sign(payload: string): string {
  return crypto.createHmac("sha256", secret()).update(payload).digest("base64url")
}

function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a).digest()
  const hb = crypto.createHash("sha256").update(b).digest()
  return crypto.timingSafeEqual(ha, hb)
}

export function checkPassword(given: string): boolean {
  const expected = process.env.ADMIN_PASSWORD
  if (!expected || expected.length < 8) return false
  return safeEqual(given, expected)
}

export function createSessionToken(now = Date.now()): string {
  const expiry = String(now + SESSION_TTL_MS)
  return `${expiry}.${sign(expiry)}`
}

export function verifySessionToken(token: string | undefined | null, now = Date.now()): boolean {
  if (!token) return false
  const [expiry, sig] = token.split(".")
  if (!expiry || !sig || !/^\d+$/.test(expiry)) return false
  if (Number(expiry) < now) return false
  try {
    return safeEqual(sig, sign(expiry))
  } catch {
    return false
  }
}

export async function isAdmin(): Promise<boolean> {
  const jar = await cookies()
  return verifySessionToken(jar.get(SESSION_COOKIE)?.value)
}

/** Returns a 401 response when the caller is not the admin, otherwise null. */
export async function requireAdmin(): Promise<NextResponse | null> {
  if (await isAdmin()) return null
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
}

export const sessionCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: SESSION_TTL_MS / 1000,
}
