/**
 * Unified API response helpers.
 *
 * - `ok(...)` — successful JSON response.
 * - `fail(...)` — error JSON response with a sanitized public message.
 * - `serverError(...)` — 500 response with server-side logging and a
 *   generic public message (avoids leaking DB errors / stack traces).
 * - `sanitizeErrorMessage(...)` — utility for routes that already return
 *   bespoke JSON but want the same redaction behavior.
 *
 * Production redaction rules:
 *   - Strings longer than 200 chars are truncated.
 *   - Patterns that look like JDBC / Postgres / service URLs are replaced.
 *   - The developer can opt out via `publicMessage` to send a curated copy.
 */
import { NextResponse } from "next/server"

const IS_PROD = process.env.NODE_ENV === "production"

const SENSITIVE_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /postgres(?:ql)?:\/\/[^\s"'<>]+/gi, label: "[redacted-db-url]" },
  { re: /mysql:\/\/[^\s"'<>]+/gi, label: "[redacted-db-url]" },
  { re: /redis:\/\/[^\s"'<>]+/gi, label: "[redacted-redis-url]" },
  { re: /mongodb(?:\+srv)?:\/\/[^\s"'<>]+/gi, label: "[redacted-db-url]" },
  { re: /\bsk_live_[A-Za-z0-9]+/g, label: "[redacted-stripe-key]" },
  { re: /\bsk_test_[A-Za-z0-9]+/g, label: "[redacted-stripe-key]" },
  { re: /\bpk_live_[A-Za-z0-9]+/g, label: "[redacted-stripe-key]" },
  { re: /\bre_[A-Za-z0-9]{20,}/g, label: "[redacted-resend-key]" },
  { re: /Bearer\s+[A-Za-z0-9._-]+/gi, label: "Bearer [redacted]" },
  { re: /\bAKIA[A-Z0-9]{16}\b/g, label: "[redacted-aws-key]" },
]

/**
 * Scrub obvious secrets/connection strings from an error message.
 * Also truncates to a safe length.
 */
export function scrubSensitive(s: string, maxLen = 300): string {
  let out = s
  for (const p of SENSITIVE_PATTERNS) out = out.replace(p.re, p.label)
  if (out.length > maxLen) out = out.slice(0, maxLen) + "…"
  return out
}

function extractMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  if (typeof err === "string") return err
  try {
    return JSON.stringify(err)
  } catch {
    return "Unknown error"
  }
}

/**
 * Convert any thrown value into a public-safe string.
 *
 * - In production: returns a generic message unless `publicMessage` is
 *   explicitly provided.
 * - In development: returns the scrubbed underlying message so developers
 *   can still see what blew up.
 */
export function sanitizeErrorMessage(
  err: unknown,
  opts: { publicMessage?: string; fallback?: string } = {}
): string {
  if (opts.publicMessage) return opts.publicMessage
  if (!IS_PROD) return scrubSensitive(extractMessage(err))
  return opts.fallback || "Internal server error"
}

export function ok<T>(data: T, init?: ResponseInit): NextResponse {
  return NextResponse.json(data as any, init)
}

export function fail(
  message: string,
  status = 400,
  extra?: Record<string, unknown>
): NextResponse {
  return NextResponse.json({ error: message, ...(extra || {}) }, { status })
}

/**
 * Respond to an unexpected server error.
 *
 * Always logs the full error server-side (with tag for grepping).
 * Returns a sanitized public message per sanitizeErrorMessage().
 */
export function serverError(
  err: unknown,
  opts: { tag?: string; publicMessage?: string; status?: number } = {}
): NextResponse {
  const tag = opts.tag || "server-error"
  console.error(`[${tag}]`, err)
  return NextResponse.json(
    { error: sanitizeErrorMessage(err, { publicMessage: opts.publicMessage }) },
    { status: opts.status ?? 500 }
  )
}
