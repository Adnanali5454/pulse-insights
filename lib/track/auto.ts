/**
 * Automatic capture for the first-party tracker, with no framework in it, so one
 * copy serves the Next pages (components/track/tracker.tsx) and any other site
 * (public/trk/trk.js, built from lib/track/entry.ts).
 *
 * Every click, form field, video and section is recorded without anyone having
 * to tag it: a stable name comes from `data-track` when present, otherwise from
 * aria-label or the element's own text. Form values are never read.
 *
 * Call `startAutoTracking()` once, then `pageChanged(path)` for the first page
 * and every route change after it.
 *
 * shortcuts: Core Web Vitals are taken once, for the first page load (not each
 * client-side navigation); INP is the slowest interaction seen, close to but not
 * identical to the official figure; dead clicks are not detected yet.
 */
import { flush, isExcluded, setCurrentPath, startTracker, track } from "@/lib/track/client"

const INTERACTIVE = "a,button,input,select,textarea,summary,label,[role=button],[role=tab],[role=link],[data-track]"
const FIELD = "input,select,textarea"

function nameOf(el: Element): string {
  const tagged = el.closest("[data-track]")?.getAttribute("data-track")
  if (tagged) return tagged.slice(0, 60)
  const aria = el.getAttribute("aria-label")
  if (aria) return aria.slice(0, 60)
  if (el.matches(FIELD)) return (el.getAttribute("name") || el.id || (el as HTMLInputElement).type || el.tagName).toLowerCase().slice(0, 60)
  const text = (el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40)
  return text || el.tagName.toLowerCase()
}

function selectorOf(el: Element): string {
  const parts: string[] = []
  for (let n: Element | null = el; n && parts.length < 3 && n !== document.body; n = n.parentElement) {
    const cls = typeof n.className === "string" ? n.className.trim().split(/\s+/)[0] : ""
    parts.unshift(n.tagName.toLowerCase() + (n.id ? `#${n.id}` : cls ? `.${cls.slice(0, 30)}` : ""))
  }
  return parts.join(">").slice(0, 120)
}

const formName = (f: Element | null) => (f?.getAttribute("data-track") || f?.id || f?.getAttribute("name") || (f ? "form" : "loose")).slice(0, 60)

// State for the page being shown (module level: there is one tracker per browser tab).
let prev: { path: string; shown: number; scroll: number } | null = null
let scrollHit = new Set<number>()
let visibleMs = 0
let visibleSince: number | null = null
const forms = new Map<Element | null, string>()
let seen = new Set<Element>()
let pageCleanup: (() => void) | null = null
let listening = false

function leave() {
  if (!prev) return
  const left = prev
  prev = null // so a page is left exactly once, whichever happens first
  const now = performance.now()
  const ms = Math.round(visibleMs + (visibleSince != null ? now - visibleSince : 0))
  track("page_leave", { ms, scroll: left.scroll }, left.path)
  for (const [form, last] of forms) track("form_abandon", { form: formName(form), last }, left.path)
  forms.clear()
}

/** A page was shown (first load or a route change): close the previous one and record this one. */
export function pageChanged(pathname: string): void {
  // Back-office pages are never tracked, so they never ask about tracking either.
  if (!pathname || isExcluded(pathname)) return
  void startTracker()
  pageCleanup?.()
  leave()
  prev = { path: pathname, shown: Date.now(), scroll: 0 }
  visibleMs = 0
  visibleSince = document.visibilityState === "visible" ? performance.now() : null
  scrollHit = new Set()
  seen = new Set()
  setCurrentPath(pathname)
  track("page_view", {}, pathname)

  // Sections tagged data-track-view are recorded once, when half of one is on screen.
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting || seen.has(e.target)) continue
        seen.add(e.target)
        io.unobserve(e.target)
        track("section_view", { name: e.target.getAttribute("data-track-view") || "section" }, pathname)
      }
    },
    { threshold: 0.5 },
  )
  const scan = () => document.querySelectorAll("[data-track-view]").forEach((n) => !seen.has(n) && io.observe(n))
  const t1 = setTimeout(scan, 400)
  const t2 = setTimeout(scan, 2000)
  pageCleanup = () => {
    clearTimeout(t1)
    clearTimeout(t2)
    io.disconnect()
  }
}

/** Attach the document-level listeners. Safe to call more than once; returns a function that removes them. */
export function startAutoTracking(): () => void {
  if (typeof window === "undefined" || listening) return () => {}
  listening = true

  const onVisibility = () => {
    const now = performance.now()
    if (document.visibilityState === "visible") visibleSince = now
    else if (visibleSince != null) {
      visibleMs += now - visibleSince
      visibleSince = null
    }
  }

  let raf = 0
  const onScroll = () => {
    if (raf) return
    raf = requestAnimationFrame(() => {
      raf = 0
      const d = document.documentElement
      if (d.scrollHeight - d.clientHeight <= 0) return
      const pct = Math.round(((d.scrollTop + d.clientHeight) / d.scrollHeight) * 100)
      if (prev) prev.scroll = Math.max(prev.scroll, Math.min(100, pct))
      for (const t of [25, 50, 75, 90, 100]) {
        if (pct >= t && !scrollHit.has(t)) {
          scrollHit.add(t)
          track("scroll_depth", { percent: t })
        }
      }
    })
  }

  const recent: { t: number; x: number; y: number }[] = []
  const onClick = (e: MouseEvent) => {
    const target = e.target as Element | null
    if (!target?.closest) return
    const interactive = target.closest(INTERACTIVE)
    const el = interactive ?? target
    const d = document.documentElement
    const x = Math.round((e.pageX / Math.max(d.scrollWidth, 1)) * 1000) / 10
    const y = Math.round(e.pageY)
    const name = nameOf(el)
    const props: Record<string, unknown> = { x, y, h: d.scrollHeight, vw: window.innerWidth, name, tag: el.tagName.toLowerCase(), i: interactive ? 1 : 0, sel: selectorOf(el) }
    const a = el.closest("a")
    if (a?.href) {
      try {
        const u = new URL(a.href, location.href)
        props.href = u.host === location.host ? u.pathname : u.host + u.pathname
        if (u.host !== location.host) track("outbound", { href: u.host + u.pathname, name })
      } catch {
        // malformed href: no link detail
      }
    }
    track("click", props)

    const now = Date.now()
    recent.push({ t: now, x: e.pageX, y: e.pageY })
    while (recent.length && now - recent[0].t > 700) recent.shift()
    if (recent.length >= 3 && recent.every((c) => Math.hypot(c.x - e.pageX, c.y - e.pageY) < 40)) {
      track("rage_click", { x, y, name })
      recent.length = 0
    }
  }

  const onFocusIn = (e: FocusEvent) => {
    const f = (e.target as Element | null)?.closest?.(FIELD)
    if (!f) return
    const form = f.closest("form")
    if (!forms.has(form)) track("form_start", { form: formName(form) })
    forms.set(form, nameOf(f))
    track("field_focus", { form: formName(form), field: nameOf(f) })
  }
  const onSubmit = (e: Event) => {
    const form = e.target as Element
    track("form_submit", { form: formName(form) })
    forms.delete(form)
  }

  const onMedia = (type: string) => (e: Event) => {
    if ((e.target as Element | null)?.tagName !== "VIDEO") return
    const src = ((e.target as HTMLVideoElement).currentSrc || "").split("/").pop()?.split("?")[0] || "video"
    track(type, { src: src.slice(0, 80), name: (e.target as Element).closest("[data-track]")?.getAttribute("data-track") || src })
  }
  const onPlay = onMedia("video_play")
  const onEnded = onMedia("video_complete")

  const onCopy = () => track("copy", { len: String(getSelection() ?? "").length })

  let errors = 0
  const onError = (e: ErrorEvent) => {
    if (errors++ >= 5) return
    track("error", { msg: (e.message || "error").slice(0, 120), src: (e.filename || "").split("/").pop()?.slice(0, 60) || "", line: e.lineno || 0 })
  }

  // Core Web Vitals for the first page load.
  let lcp = 0
  let cls = 0
  let inp = 0
  const observers: PerformanceObserver[] = []
  const observe = (type: string, cb: (list: PerformanceObserverEntryList) => void, extra: object = {}) => {
    try {
      const po = new PerformanceObserver(cb)
      po.observe({ type, buffered: true, ...extra } as PerformanceObserverInit)
      observers.push(po)
    } catch {
      // entry type unsupported in this browser
    }
  }
  observe("largest-contentful-paint", (l) => void (lcp = l.getEntries().at(-1)?.startTime ?? lcp))
  observe("layout-shift", (l) => {
    for (const en of l.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!en.hadRecentInput) cls += en.value
  })
  observe("event", (l) => void l.getEntries().forEach((en) => (inp = Math.max(inp, en.duration))), { durationThreshold: 40 })
  let vitalsSent = false
  const sendVitals = () => {
    if (vitalsSent) return
    vitalsSent = true
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined
    track("vitals", { lcp: Math.round(lcp), cls: Math.round(cls * 1000), inp: Math.round(inp), ttfb: Math.round(nav?.responseStart ?? 0) })
  }

  document.addEventListener("visibilitychange", onVisibility)
  const onHidden = () => document.visibilityState === "hidden" && sendVitals()
  // A tab closed, reloaded or navigated away with a full page load fires pagehide, not a route change.
  const onPageHide = () => {
    sendVitals()
    leave()
    flush(true)
  }
  document.addEventListener("visibilitychange", onHidden)
  window.addEventListener("pagehide", onPageHide)
  window.addEventListener("scroll", onScroll, { passive: true })
  document.addEventListener("click", onClick, true)
  document.addEventListener("focusin", onFocusIn)
  document.addEventListener("submit", onSubmit, true)
  document.addEventListener("play", onPlay, true)
  document.addEventListener("ended", onEnded, true)
  document.addEventListener("copy", onCopy)
  window.addEventListener("error", onError)
  return () => {
    listening = false
    document.removeEventListener("visibilitychange", onVisibility)
    document.removeEventListener("visibilitychange", onHidden)
    window.removeEventListener("pagehide", onPageHide)
    window.removeEventListener("scroll", onScroll)
    document.removeEventListener("click", onClick, true)
    document.removeEventListener("focusin", onFocusIn)
    document.removeEventListener("submit", onSubmit, true)
    document.removeEventListener("play", onPlay, true)
    document.removeEventListener("ended", onEnded, true)
    document.removeEventListener("copy", onCopy)
    window.removeEventListener("error", onError)
    observers.forEach((o) => o.disconnect())
    if (raf) cancelAnimationFrame(raf)
  }
}
