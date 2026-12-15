/**
 * Formatting shared by the Insights pages. Times are shown in one time zone, whatever the server's:
 * NEXT_PUBLIC_INSIGHTS_TZ (an IANA name such as "America/Chicago"), default UTC. NEXT_PUBLIC_INSIGHTS_LOCALE sets number and date style.
 */
import { SITE_LABEL } from "@/lib/sites"

export const SITE_NAME: Record<string, string> = SITE_LABEL
export const siteName = (s: string | null | undefined): string => SITE_NAME[s ?? ""] ?? (s || "unknown")

const TZ = process.env.NEXT_PUBLIC_INSIGHTS_TZ || "UTC"
export const LOCALE = process.env.NEXT_PUBLIC_INSIGHTS_LOCALE || "en-US"
export const fmtDateTime = (iso: string): string =>
  new Intl.DateTimeFormat(LOCALE, { timeZone: TZ, day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso))
export const fmtDate = (iso: string): string => new Intl.DateTimeFormat(LOCALE, { timeZone: TZ, day: "numeric", month: "short", year: "numeric" }).format(new Date(iso))
export const fmtTime = (iso: string): string => new Intl.DateTimeFormat(LOCALE, { timeZone: TZ, hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true }).format(new Date(iso))

export function fmtDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0s"
  const m = Math.floor(seconds / 60)
  const s = Math.round(seconds % 60)
  return m ? `${m}m ${s}s` : `${s}s`
}

export const fmtNumber = (n: number): string => (n >= 10_000 ? `${(n / 1000).toFixed(1)}k` : n.toLocaleString(LOCALE))

/** "5 minutes ago" style, for the Live page. */
export function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000))
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  return `${Math.floor(s / 3600)}h ago`
}

/** A visitor id is a long random string; eight characters tell people apart on screen, the full id is in the link and the tooltip. */
export const shortId = (id: string): string => id.replace(/^[a-z]+-/i, "").slice(0, 8)
