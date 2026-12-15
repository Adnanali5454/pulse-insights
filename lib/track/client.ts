/**
 * Browser side of first-party analytics. Anything can call `track()`; this file
 * owns ids, consent, batching, and forwarding to the Meta Pixel and GA.
 *
 * Modes: "pending" (deciding whether consent is needed: hold events),
 * "full" (everything is recorded) and "anon" (consent needed and not given:
 * page views only, no ids).
 */
import type { TrackContext, TrackEvent } from "@/lib/track/events"
import { META_EVENTS } from "@/lib/meta/events"
import { metaPhone, withMetaContent } from "@/lib/meta/match"
import { endpoint, isCrossOrigin } from "@/lib/track/endpoint"
import { getStoredUtm } from "@/lib/track/utm"
import { SITE_HOSTS } from "@/lib/sites"

type Mode = "pending" | "full" | "anon"
type Win = Window & { fbq?: (...a: unknown[]) => void; gtag?: (...a: unknown[]) => void }

const SESSION_IDLE_MS = 30 * 60 * 1000
const FLUSH_MS = 3000
const MAX_HELD = 200
const EXCLUDED = ["/admin", "/portal", "/legacy"]
export const isExcluded = (path: string) => EXCLUDED.some((x) => path.startsWith(x))

/** Query parameter a cross-site link carries (server: lib/track/visitor.ts, which is server-only so the name is repeated here). */
const LINK_PARAM = "_tv"
const SIBLING_HOSTS = new Set(SITE_HOSTS)
const TOKEN_MAX_AGE_MS = 8 * 60 * 1000

let mode: Mode = "pending"
let pendingLink: string | undefined
let linkToken: { value: string; at: number } | null = null
let started = false
let queue: TrackEvent[] = []
let timer: ReturnType<typeof setInterval> | null = null
let currentPath = "/"
const modeListeners = new Set<(m: Mode) => void>()
const routeListeners = new Set<(path: string) => void>()
/** For the replay recorder: told the new address whenever the page changes without a reload. */
const onRoute = (cb: (path: string) => void) => void routeListeners.add(cb)
const neededListeners = new Set<() => void>()

const win = () => window as Win
const memory: Record<string, string> = {}

function store(key: string, value?: string): string | null {
  try {
    if (value !== undefined) localStorage.setItem(key, value)
    return localStorage.getItem(key)
  } catch {
    if (value !== undefined) memory[key] = value
    return memory[key] ?? null
  }
}

export const uid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36)

function visitorId(): string {
  return store("trk_v") || (store("trk_v", uid()), store("trk_v")!)
}

/** The visitor's id for a form to send along, only once they agreed (never while counting anonymously). */
export const getVisitorId = (): string | null => (mode === "full" ? visitorId() : null)

function sessionId(now = Date.now()): string {
  try {
    const s = JSON.parse(store("trk_s") || "null") as { id: string; last: number } | null
    if (s && now - s.last < SESSION_IDLE_MS) {
      store("trk_s", JSON.stringify({ id: s.id, last: now }))
      return s.id
    }
  } catch {
    // fall through to a new session
  }
  const id = uid()
  store("trk_s", JSON.stringify({ id, last: now }))
  return id
}

const cookie = (name: string) => document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`))?.[1]

function context(): TrackContext {
  const utm = getStoredUtm()
  const fbclid = new URLSearchParams(location.search).get("fbclid") || undefined
  return {
    referrer: utm.referrer_url || undefined,
    utm_source: utm.utm_source || undefined,
    utm_medium: utm.utm_medium || undefined,
    utm_campaign: utm.utm_campaign || undefined,
    utm_content: utm.utm_content || undefined,
    utm_term: utm.utm_term || undefined,
    fbclid,
    fbp: cookie("_fbp"),
    fbc: cookie("_fbc") || (fbclid ? `fb.1.${Date.now()}.${fbclid}` : undefined),
    em: store("trk_em") || undefined,
    ph: store("trk_ph") || undefined,
    vw: window.innerWidth,
    vh: window.innerHeight,
    lang: navigator.language,
    link: pendingLink,
  }
}

export const getMode = () => mode
export const onMode = (cb: (m: Mode) => void) => (modeListeners.add(cb), () => void modeListeners.delete(cb))
export const onConsentNeeded = (cb: () => void) => (neededListeners.add(cb), () => void neededListeners.delete(cb))

function setMode(m: Mode) {
  mode = m
  modeListeners.forEach((cb) => cb(m))
}

async function sha256Hex(text: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

/** Remember a hashed email so later events (and Meta) can match the visitor to a lead. */
export async function rememberEmail(email: string) {
  try {
    store("trk_em", await sha256Hex(email.trim().toLowerCase()))
  } catch {
    // no SubtleCrypto (old browser, insecure context): events just go without it
  }
}

/** Same for a WhatsApp number: normalised the way Meta wants (digits with country code), then hashed. Never stored or sent in the clear. */
export async function rememberPhone(phone: string, market?: string) {
  try {
    const normal = metaPhone(phone, market)
    if (normal) store("trk_ph", await sha256Hex(normal))
  } catch {
    // no SubtleCrypto: events just go without it
  }
}

/** Record something. Safe to call from anywhere, at any time, on server or client. */
export function track(type: string, props?: Record<string, unknown>, path?: string) {
  if (typeof window === "undefined") return
  const p = path ?? location.pathname
  if (isExcluded(p)) return
  if (mode === "anon" && type !== "page_view") return
  const ev: TrackEvent = { t: type, ts: Date.now(), path: p, p: props, id: uid() }
  if (mode === "pending") {
    if (queue.length < MAX_HELD) queue.push(ev)
    return
  }
  queue.push(ev)
  if (mode === "full") fireThirdParties(ev)
  if (queue.length >= 20) flush()
}

function fireThirdParties(ev: TrackEvent) {
  const meta = META_EVENTS[ev.t]
  const w = win()
  if (meta && w.fbq) w.fbq(meta[1] === "standard" ? "track" : "trackCustom", meta[0], withMetaContent(ev.t, ev.p), { eventID: ev.id })
  // Forwarded only when the page already loads the Meta Pixel or Google tag: this file never loads them.
  if (meta && ev.t !== "page_view" && w.gtag) w.gtag("event", ev.t, ev.p ?? {})
}

export function flush(beacon = false) {
  if (mode === "pending" || queue.length === 0) return
  const events = queue.splice(0, 50)
  const anon = mode === "anon"
  const body = JSON.stringify({
    v: anon ? undefined : visitorId(),
    s: anon ? undefined : sessionId(),
    anon,
    consent: mode === "full",
    ctx: anon ? {} : context(),
    events,
  })
  if (!anon) pendingLink = undefined // sent once; the server has it
  if (beacon && navigator.sendBeacon) {
    navigator.sendBeacon(endpoint("/api/t"), new Blob([body], { type: "text/plain" }))
  } else {
    void fetch(endpoint("/api/t"), { method: "POST", body, keepalive: true, headers: { "Content-Type": "text/plain" } }).catch(() => {})
  }
  if (queue.length) flush(beacon)
}

/** Decide the mode, release anything held, and start the timer. Idempotent. */
export async function startTracker(): Promise<void> {
  if (started || typeof window === "undefined") return
  started = true
  timer = setInterval(() => flush(), FLUSH_MS)
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flush(true))
  window.addEventListener("pagehide", () => flush(true))

  captureArrivalLink()
  const choice = store("trk_consent")
  if (choice === "granted") return void (await restoreVisitor(), release("full"), void refreshLinkToken(), decorateSiblingLinks())
  if (choice === "denied") return release("anon")
  let needed = true // if we cannot tell, ask: tracking a European by mistake is the worse error
  try {
    needed = (await (await fetch(endpoint("/api/t/config"), { cache: "no-store" })).json()).consent !== false
  } catch {
    // keep needed = true
  }
  if (needed) {
    release("anon")
    neededListeners.forEach((cb) => cb())
  } else {
    await restoreVisitor()
    release("full")
    void refreshLinkToken()
    decorateSiblingLinks()
  }
}

/** Read a signed link token off the address (arrived from the other site), keep it for the next batch, and clean the address. */
function captureArrivalLink() {
  try {
    const url = new URL(location.href)
    const t = url.searchParams.get(LINK_PARAM)
    if (!t) return
    pendingLink = t.slice(0, 200)
    url.searchParams.delete(LINK_PARAM)
    history.replaceState(history.state, "", url.pathname + (url.search ? url.search : "") + url.hash)
  } catch {
    // an address we cannot parse: carry on without the link
  }
}

/** Storage was cleared but the server-set cookie survived: be the same visitor again. */
async function restoreVisitor() {
  if (store("trk_v")) return
  try {
    const { vid } = await (await fetch(endpoint("/api/t/config"), { cache: "no-store" })).json()
    if (typeof vid === "string") store("trk_v", vid)
  } catch {
    // a new visitor id is made on first use
  }
}

async function refreshLinkToken() {
  if (linkToken && Date.now() - linkToken.at < TOKEN_MAX_AGE_MS) return
  try {
    const res = await fetch(endpoint("/api/t/link"), { cache: "no-store", credentials: isCrossOrigin() ? "omit" : "same-origin" })
    if (res.status !== 200) return
    const { token } = await res.json()
    if (typeof token === "string") linkToken = { value: token, at: Date.now() }
  } catch {
    // no token: the link is followed without one and the visitor is simply new on the other site
  }
}

/** Put the token on a link to the other site, just before it is followed. Only while tracking is fully allowed. */
function decorateSiblingLinks() {
  if (typeof document === "undefined") return
  const decorate = (e: Event) => {
    if (mode !== "full") return
    const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null
    if (!a || !linkToken) return
    if (Date.now() - linkToken.at > TOKEN_MAX_AGE_MS) void refreshLinkToken()
    try {
      const u = new URL(a.href, location.href)
      if (u.origin === location.origin || !SIBLING_HOSTS.has(u.hostname) || u.searchParams.has(LINK_PARAM)) return
      u.searchParams.set(LINK_PARAM, linkToken.value)
      a.href = u.toString()
    } catch {
      // not a link we can read
    }
  }
  for (const type of ["pointerdown", "click", "keydown", "touchstart"]) document.addEventListener(type, decorate, true)
}

/** The tracker's current session id, for the replay recorder to tag its batches with. */
export const currentSessionId = (): string => sessionId()

function release(m: Mode) {
  const held = queue
  queue = []
  setMode(m)
  // Pages are also replayed (lib/track/replay.ts says which), but only for a visitor whose tracking is fully allowed.
  if (m === "full") void import("@/lib/track/replay-client").then((r) => r.maybeStartReplay(currentSessionId, () => mode === "full", onRoute))
  for (const ev of held) {
    if (m === "anon" && ev.t !== "page_view") continue
    queue.push(ev)
    if (m === "full") fireThirdParties(ev)
  }
  flush()
}

/** Called by the consent banner and the footer's "Tracking and privacy" switch. */
export function setConsent(granted: boolean) {
  store("trk_consent", granted ? "granted" : "denied")
  const was = mode
  setMode(granted ? "full" : "anon")
  if (granted && was !== "full") void import("@/lib/track/replay-client").then((r) => r.maybeStartReplay(currentSessionId, () => mode === "full", onRoute))
  // Give the new mode a page view for where the visitor is now, so the session has an entry.
  if (granted && was !== "full") track("page_view", {}, currentPath)
  if (!granted) {
    queue = queue.filter((e) => e.t === "page_view")
    try {
      localStorage.removeItem("trk_em")
      localStorage.removeItem("trk_ph")
    } catch {
      // nothing stored
    }
  }
  flush()
}

/** Reopens the consent choice, for the footer's "Tracking choices" button. */
export function reopenConsent() {
  neededListeners.forEach((cb) => cb())
}

export function setCurrentPath(p: string) {
  currentPath = p
  routeListeners.forEach((cb) => cb(p))
}

export function stopTracker() {
  if (timer) clearInterval(timer)
}
