/**
 * First-touch campaign details for one browser session, kept in sessionStorage.
 * Framework-free so both the Next app and the standalone tracker (public/trk/trk.js)
 * share one copy.
 */
import { SITE_HOSTS } from "@/lib/sites"

/** A referrer from one of our own sites (or this host) is not a source. */
function isOwnHost(ref: string): boolean {
  try {
    const h = new URL(ref).hostname.toLowerCase()
    return h === location.hostname || h === "localhost" || SITE_HOSTS.includes(h)
  } catch {
    return true
  }
}

const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const
const STORAGE_KEY = "trk_utm"

/** Remember the campaign parameters and external referrer of this visit. The first value seen wins; page_url always updates. */
export function captureUtm(search: string = typeof location !== "undefined" ? location.search : ""): void {
  try {
    const query = new URLSearchParams(search)
    const params: Record<string, string> = {}
    for (const key of UTM_KEYS) {
      const val = query.get(key)
      if (val) params[key] = val
    }
    // External referrer only
    const ref = document.referrer
    if (ref && !isOwnHost(ref)) params.referrer_url = ref
    params.page_url = window.location.pathname

    const existing = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || "{}")
    const merged: Record<string, string> = { ...existing }
    for (const [k, v] of Object.entries(params)) {
      if (k === "page_url" || !merged[k]) merged[k] = v
    }
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(merged))
  } catch {
    // storage blocked: the visit simply carries no campaign details
  }
}

/** Helper for form components to read stored UTM */
export function getStoredUtm(): Record<string, string | null> {
  try {
    const stored = sessionStorage.getItem(STORAGE_KEY)
    return stored ? JSON.parse(stored) : {}
  } catch {
    return {}
  }
}
