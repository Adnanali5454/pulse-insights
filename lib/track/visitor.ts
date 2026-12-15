/**
 * One visitor across several sites.
 *
 * Each domain keeps its own visitor id (browser storage is per domain). To tell
 * that the person on docs.example.com is the one who was on example.com a
 * minute ago, a link from one site to the other carries a short-lived signed
 * token naming the visitor. The receiving site reports it with its first batch
 * and the server records that its own visitor id is the same person
 * (trk_visitors.canonical_id). Reports group on the canonical id.
 *
 * The token is signed (HMAC-SHA-256) and expires in ten minutes, so a link
 * cannot be forged and an old one cannot be replayed for long. A token is only
 * issued to a browser that holds the visitor's server-set cookie, so knowing an
 * id is not enough to get one.
 *
 * Server only (node:crypto). The token format is "<visitor id>.<expiry, base 36>.<signature>".
 */
import { createHmac, timingSafeEqual } from "node:crypto"

/** The query parameter a cross-site link carries. Stripped from the address on arrival. */
export const LINK_PARAM = "_tv"
/** The server-set cookie that mirrors the visitor id, so a cleared localStorage does not make a new person. */
export const VISITOR_COOKIE = "trk_vid"
export const VISITOR_COOKIE_MAX_AGE = 60 * 60 * 24 * 365 * 2
export const LINK_TTL_MS = 10 * 60 * 1000

export const VISITOR_ID_RE = /^[A-Za-z0-9_-]{8,64}$/

const sig = (secret: string, payload: string): string => createHmac("sha256", `trk-link|${secret}`).update(payload).digest("base64url").slice(0, 22)

export function signLink(visitorId: string, secret: string, now = Date.now()): string {
  if (!VISITOR_ID_RE.test(visitorId)) throw new Error("bad visitor id")
  const exp = (now + LINK_TTL_MS).toString(36)
  return `${visitorId}.${exp}.${sig(secret, `${visitorId}.${exp}`)}`
}

/** The visitor id a valid, unexpired token names, otherwise null. */
export function verifyLink(token: unknown, secret: string, now = Date.now()): string | null {
  if (typeof token !== "string" || token.length > 200) return null
  const parts = token.split(".")
  if (parts.length !== 3) return null
  const [id, exp, given] = parts
  if (!VISITOR_ID_RE.test(id)) return null
  const expiresAt = parseInt(exp, 36)
  if (!Number.isFinite(expiresAt) || expiresAt < now) return null
  const want = Buffer.from(sig(secret, `${id}.${exp}`))
  const got = Buffer.from(given)
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null
  return id
}

/** The secret used to sign cross-site tokens (TRACK_LINK_SECRET, falling back to CRON_SECRET); a prefix is mixed in so it cannot double as another token. */
export const linkSecret = (): string => process.env.TRACK_LINK_SECRET || process.env.CRON_SECRET || ""

/** The cookie to set on an ingest response so the id survives cleared storage. */
export const visitorCookie = (visitorId: string) => ({
  name: VISITOR_COOKIE,
  value: visitorId,
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: VISITOR_COOKIE_MAX_AGE,
})
