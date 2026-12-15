import { sql } from "@/lib/db"

/**
 * Database-backed rate limiter that works across serverless instances.
 * Falls back to in-memory if DB is unavailable.
 */

// In-memory fallback for when DB is unavailable
const fallbackMap = new Map<string, { count: number; resetAt: number }>()

// Ensure table is created only once per Lambda instance (not on every request)
let tableReady = false
async function ensureTable() {
  if (tableReady) return
  await sql`
    CREATE TABLE IF NOT EXISTS rate_limits (
      key TEXT PRIMARY KEY,
      count INTEGER NOT NULL DEFAULT 1,
      reset_at BIGINT NOT NULL
    )
  `
  tableReady = true
}

export async function rateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): Promise<{ success: boolean; remaining: number }> {
  try {
    await ensureTable()

    const now = Date.now()

    // Clean expired entries
    await sql`DELETE FROM rate_limits WHERE reset_at < ${now}`

    // Atomic upsert: increment count or insert new entry in a single statement
    // This prevents race conditions between SELECT and UPDATE
    const result = await sql`
      INSERT INTO rate_limits (key, count, reset_at)
      VALUES (${key}, 1, ${now + windowMs})
      ON CONFLICT (key) DO UPDATE
        SET count = rate_limits.count + 1
      RETURNING count
    `

    const currentCount = result[0].count
    if (currentCount > maxRequests) {
      return { success: false, remaining: 0 }
    }
    return { success: true, remaining: maxRequests - currentCount }
  } catch {
    // Fallback to in-memory if DB fails
    return rateLimitInMemory(key, maxRequests, windowMs)
  }
}

function rateLimitInMemory(
  key: string,
  maxRequests: number,
  windowMs: number
): { success: boolean; remaining: number } {
  const now = Date.now()
  // Cleanup expired entries periodically
  for (const [k, v] of fallbackMap.entries()) {
    if (now > v.resetAt) fallbackMap.delete(k)
  }
  // Prevent unbounded growth
  if (fallbackMap.size > 10000) fallbackMap.clear()

  const entry = fallbackMap.get(key)

  if (!entry || now > entry.resetAt) {
    fallbackMap.set(key, { count: 1, resetAt: now + windowMs })
    return { success: true, remaining: maxRequests - 1 }
  }

  if (entry.count >= maxRequests) {
    return { success: false, remaining: 0 }
  }

  entry.count++
  return { success: true, remaining: maxRequests - entry.count }
}

/**
 * Best-effort client IP extraction.
 *
 * Vercel fronts every request and sets `x-forwarded-for` as a comma-
 * separated chain: `<client>, <vercel-edge>, <origin-proxy>, …`. The
 * *first* entry is the externally-observed client IP that Vercel itself
 * trusted (they strip anything the caller spoofed before that). Cloudflare
 * also sets `cf-connecting-ip` which is generally more reliable than the
 * first-of-chain heuristic when both are present; we prefer it.
 *
 * `x-real-ip` is a nginx / self-hosted convention and a reasonable third
 * fallback.
 *
 * Normalization:
 *   - trim whitespace from each candidate
 *   - reject obviously private / link-local / loopback addresses when we
 *     have a better candidate, since those leak through when a proxy is
 *     misconfigured and would collapse many real clients into one bucket
 *     (turning rate limiting into a self-DoS)
 *
 * Returns "unknown" only when nothing usable was found.
 */
const PRIVATE_RANGES = [
  /^10\./,
  /^127\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^192\.168\./,
  /^::1$/,
  /^fc[0-9a-f]{2}:/i,
  /^fd[0-9a-f]{2}:/i,
  /^fe80:/i,
]

function isPrivate(ip: string): boolean {
  return PRIVATE_RANGES.some((r) => r.test(ip))
}

export function getClientIp(request: Request): string {
  const headers = request.headers
  const cfIp = headers.get("cf-connecting-ip")?.trim()
  if (cfIp) return cfIp

  const xff = headers.get("x-forwarded-for")
  if (xff) {
    const chain = xff.split(",").map((s) => s.trim()).filter(Boolean)
    // Prefer the first non-private entry; fall back to the very first if
    // every entry is private (e.g. local dev behind a proxy).
    const firstPublic = chain.find((ip) => !isPrivate(ip))
    if (firstPublic) return firstPublic
    if (chain[0]) return chain[0]
  }

  const realIp = headers.get("x-real-ip")?.trim()
  if (realIp) return realIp

  return "unknown"
}
