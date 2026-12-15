import crypto from "crypto"

/**
 * Is this request from our own scheduler? The Authorization header must be "Bearer <CRON_SECRET>".
 * Fails closed: with no CRON_SECRET set (or a short one) nothing is authorised, so a missing setting can
 * never turn into "Bearer undefined" being accepted. Compared in constant time.
 */
export function cronAuthorized(header: string | null | undefined): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret || secret.length < 16 || !header) return false
  const given = header.startsWith("Bearer ") ? header.slice(7) : ""
  const a = crypto.createHash("sha256").update(given).digest()
  const b = crypto.createHash("sha256").update(secret).digest()
  return crypto.timingSafeEqual(a, b)
}
