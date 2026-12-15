/**
 * What happened in a recording, worked out from its rrweb events alone: dead clicks, rage clicks, how far the visitor
 * scrolled, whether they started a form, how long they stayed, and the one reason they left. Pure (no database, no
 * network, no clock), so every rule is tested on synthetic event streams in tests/lib/track-replay-analysis.test.ts.
 *
 * Nothing a visitor typed is ever read: input events are only counted, and a clicked element is named from the page's own
 * text and attributes, never from a field's value.
 */

// ─── rrweb's own numbers ────────────────────────────────────────────────────

const EVT = { full: 2, incremental: 3, meta: 4, custom: 5 } as const
const SRC = { mutation: 0, mouseMove: 1, mouseInteraction: 2, scroll: 3, viewportResize: 4, input: 5, touchMove: 6 } as const
const MOUSE = { click: 2, focus: 5 } as const

// ─── Tunables (each one is covered by a test) ───────────────────────────────

/** A click is "dead" when nothing on the page answers it inside this window. */
export const DEAD_CLICK_WINDOW_MS = 800
/** A recording that ends this soon after a click is taken to be a navigation (a link or a form post), not a dead click. */
export const NAVIGATION_GRACE_MS = 1500
/** Three clicks this close in time and place are one burst of frustration. */
export const RAGE_CLICKS = 3
export const RAGE_WINDOW_MS = 1000
export const RAGE_RADIUS_PX = 40
/** Gaps in activity longer than this count as idle, not as time spent. */
export const IDLE_GAP_MS = 5000
/** Dead or rage clicks this close to the end of a visit are why the visitor left. */
export const FRUSTRATION_TAIL_MS = 15_000
/** Scrolled at least this far down the page: they read it through. */
export const READ_THROUGH_PCT = 70
/** A visit that ends this fast, with some interaction, is "left early". */
export const EARLY_LEAVE_MS = 10_000
export const MAX_MOMENTS = 24

// ─── What comes out ─────────────────────────────────────────────────────────

export type ExitReason = "converted" | "form_abandoned" | "frustrated" | "bounced" | "read_through" | "left_early" | "skimmed" | "empty"

/** `x` and `y` are where the click landed in the window; `px` is how far across the page (0 to 100) and `py` how far down it, in pixels, scroll included: the heatmap's own coordinates. */
export interface DeadClick { at: number; x: number; y: number; px: number; py: number; target: string; kind: "no_response" | "unclickable" }
export interface RageClick { at: number; x: number; y: number; px: number; py: number; target: string; count: number }
export interface Moment { at: number; kind: "dead" | "rage" | "form" | "exit"; label: string }

export interface ReplayFacts {
  hadSnapshot: boolean
  /** First event to last event. With the recorder's heartbeat this is the time on the page. */
  durationMs: number
  /** Time spent doing something (gaps over IDLE_GAP_MS left out). */
  activeMs: number
  idleMs: number
  clicks: number
  scrolls: number
  fieldsTouched: number
  deadClicks: DeadClick[]
  rageClicks: RageClick[]
  maxScrollY: number
  docHeight: number | null
  maxScrollPct: number | null
  /** The page the recording is of, from rrweb's meta event. */
  href: string | null
  exit: ExitReason
  headline: string
  moments: Moment[]
}

export interface AnalysisContext {
  /** The visit ended in a lead or a booking. */
  converted?: boolean
}

// ─── Reading events defensively ─────────────────────────────────────────────

type Raw = Record<string, unknown>
const obj = (v: unknown): Raw | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : null)
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null)
const str = (v: unknown): string | null => (typeof v === "string" ? v : null)

interface Ev { t: number; type: number; data: Raw | null }

function readEvents(events: unknown[]): Ev[] {
  const out: Ev[] = []
  for (const e of events) {
    const o = obj(e)
    if (!o) continue
    const t = num(o.timestamp)
    const type = num(o.type)
    if (t === null || type === null) continue
    out.push({ t, type, data: obj(o.data) })
  }
  // Batches can arrive out of order; the stable sort keeps same-millisecond events in the order they were sent.
  return out.sort((a, b) => a.t - b.t)
}

// ─── The page's nodes, so a click can be named ──────────────────────────────

interface NodeInfo { tag: string; attrs: Raw; parent: number | null; text: string }
const MAX_NODES = 250_000

function indexNodes(events: Ev[]): Map<number, NodeInfo> {
  const nodes = new Map<number, NodeInfo>()
  const walk = (root: unknown, parent: number | null) => {
    const stack: [unknown, number | null][] = [[root, parent]]
    while (stack.length && nodes.size < MAX_NODES) {
      const [raw, par] = stack.pop()!
      const n = obj(raw)
      if (!n) continue
      const id = num(n.id)
      const kind = num(n.type)
      if (kind === 3 && par !== null) {
        // The words belong to the element holding them and to the few above it, so a button is named by the label inside its span.
        const text = str(n.textContent)?.trim()
        if (text) for (let up: number | null = par, hops = 0; up !== null && hops < 4; hops++) {
          const holder = nodes.get(up)
          if (!holder) break
          if (holder.text.length < 80) holder.text = `${holder.text} ${text}`.trim().slice(0, 80)
          up = holder.parent
        }
        continue
      }
      if (id === null || kind !== 2) {
        // The document node and doctype have children or nothing; walk on without registering.
        if (Array.isArray(n.childNodes)) for (const c of n.childNodes) stack.push([c, par])
        continue
      }
      nodes.set(id, { tag: String(n.tagName ?? "").toLowerCase(), attrs: obj(n.attributes) ?? {}, parent: par, text: "" })
      if (Array.isArray(n.childNodes)) for (const c of n.childNodes) stack.push([c, id])
    }
  }
  for (const e of events) {
    if (e.type === EVT.full) walk(obj(e.data)?.node, null)
    else if (e.type === EVT.incremental && e.data?.source === SRC.mutation && Array.isArray(e.data.adds)) {
      for (const a of e.data.adds) {
        const add = obj(a)
        if (add) walk(add.node, num(add.parentId))
      }
    }
  }
  return nodes
}

const INTERACTIVE = new Set(["a", "button", "input", "select", "textarea", "summary", "label", "option"])
/** Tags a visitor plausibly expects to be clickable even though they are not links: pictures, headings, cards. Text tags are left out, since people click text while reading. */
const LOOKS_CLICKABLE = new Set(["img", "svg", "path", "picture", "figure", "h1", "h2", "h3", "h4", "h5", "h6", "div", "section", "article", "li"])

const isInteractive = (n: NodeInfo): boolean => INTERACTIVE.has(n.tag) || n.attrs.role === "button" || n.attrs.role === "link" || n.attrs.role === "tab" || n.attrs.onclick !== undefined

/** The nearest clickable element at or above a node (up to five levels), or the node itself. */
function clickableOf(nodes: Map<number, NodeInfo>, id: number): { id: number; info: NodeInfo; interactive: boolean } | null {
  let cur: number | null = id
  const first = nodes.get(id)
  if (!first) return null
  for (let depth = 0; cur !== null && depth < 5; depth++) {
    const n = nodes.get(cur)
    if (!n) break
    if (isInteractive(n)) return { id: cur, info: n, interactive: true }
    cur = n.parent
  }
  return { id, info: first, interactive: false }
}

const FIELD_TAGS = new Set(["input", "textarea", "select", "label", "option"])

/**
 * Clicks whose answer is not a change on this page: a field takes focus on the press, before the click is recorded; a link
 * that opens a new tab, a mail app, a phone or a download leaves this page exactly as it was.
 */
function answersElsewhere(info: NodeInfo): boolean {
  if (FIELD_TAGS.has(info.tag)) return true
  if (info.tag !== "a") return false
  const href = (str(info.attrs.href) ?? "").trim().toLowerCase()
  return info.attrs.target === "_blank" || info.attrs.download !== undefined || /^(mailto:|tel:|sms:|whatsapp:|https:\/\/wa\.me)/.test(href)
}

/** `button "Book a call"`, `a "See the screens"`, `img`: enough to know what was clicked. Never an input's value. */
function labelOf(info: NodeInfo): string {
  const tag = info.tag || "element"
  if (tag === "input" || tag === "textarea" || tag === "select") {
    const type = str(info.attrs.type)
    return type && type !== "text" ? `${tag}[${type}]` : tag
  }
  const alt = str(info.attrs.alt) ?? str(info.attrs["aria-label"])
  const text = (info.text || alt || "").replace(/\s+/g, " ").trim().slice(0, 40)
  return text ? `${tag} "${text}"` : tag
}

// ─── Did the page answer? ───────────────────────────────────────────────────

/** A change a visitor could see: something added, removed or re-worded, or a menu-like attribute flipped. Smooth-scroll class toggles and animation styles are not answers. */
function isMeaningfulMutation(d: Raw, nodes: Map<number, NodeInfo>): boolean {
  const len = (v: unknown) => (Array.isArray(v) ? v.length : 0)
  if (len(d.adds) > 0 || len(d.removes) > 0 || len(d.texts) > 0) return true
  if (!Array.isArray(d.attributes)) return false
  for (const a of d.attributes) {
    const at = obj(a)
    const attrs = obj(at?.attributes)
    const id = num(at?.id)
    if (!attrs || id === null) continue
    const tag = nodes.get(id)?.tag
    if (tag === "html" || tag === "body") continue
    if ("aria-expanded" in attrs || "aria-hidden" in attrs || "open" in attrs || "hidden" in attrs || "data-state" in attrs || "aria-selected" in attrs || "aria-pressed" in attrs) return true
    if ("class" in attrs && tag !== undefined && !/^(path|svg|g|circle|rect|line)$/.test(tag)) return true
  }
  return false
}

/** Pointer or page activity that is not just wiggling the mouse. */
const isActivity = (e: Ev): boolean => {
  if (e.type !== EVT.incremental) return false
  const s = e.data?.source
  return s === SRC.mouseInteraction || s === SRC.scroll || s === SRC.input || s === SRC.touchMove || s === SRC.mouseMove
}

// ─── The analysis ───────────────────────────────────────────────────────────

export function analyzeReplay(rawEvents: unknown[], ctx: AnalysisContext = {}): ReplayFacts {
  const events = readEvents(Array.isArray(rawEvents) ? rawEvents : [])
  const empty: ReplayFacts = {
    hadSnapshot: false, durationMs: 0, activeMs: 0, idleMs: 0, clicks: 0, scrolls: 0, fieldsTouched: 0, deadClicks: [], rageClicks: [],
    maxScrollY: 0, docHeight: null, maxScrollPct: null, href: null, exit: "empty", headline: "Nothing was recorded", moments: [],
  }
  if (events.length === 0) return empty

  const start = events[0].t
  const end = events[events.length - 1].t
  const nodes = indexNodes(events)
  const hadSnapshot = events.some((e) => e.type === EVT.full)
  const metas = events.filter((e) => e.type === EVT.meta)
  const href = str(metas[0]?.data?.href)
  const viewH = num(metas[0]?.data?.height) ?? 0

  // Heartbeats and the exit marker come from the recorder: how long the page was open, how far it was scrolled, how tall it is.
  let dwell = 0
  let hbScroll = 0
  let docHeight: number | null = null
  let hbViewH = viewH
  for (const e of events) {
    if (e.type !== EVT.custom) continue
    const tag = str(e.data?.tag)
    if (tag !== "hb" && tag !== "exit") continue
    const p = obj(e.data?.payload)
    if (!p) continue
    dwell = Math.max(dwell, num(p.t) ?? 0)
    hbScroll = Math.max(hbScroll, num(p.sy) ?? 0)
    const dh = num(p.dh)
    if (dh && dh > 0) docHeight = Math.max(docHeight ?? 0, dh)
    hbViewH = num(p.vh) ?? hbViewH
  }

  // Which events answer a click. Precomputed once so the per-click scan is cheap.
  const answers = events.map((e) => {
    if (e.type === EVT.full || e.type === EVT.meta) return e.t > start // a new page or navigation snapshot
    if (e.type !== EVT.incremental || !e.data) return false
    const s = e.data.source
    if (s === SRC.mutation) return isMeaningfulMutation(e.data, nodes)
    if (s === SRC.scroll || s === SRC.input) return true
    if (s === SRC.mouseInteraction) return e.data.type === MOUSE.focus
    return false
  })

  // The window's width and scroll position at each moment, so a click can be placed on the page itself.
  const rootId = events.map((e) => (e.type === EVT.full ? num(obj(obj(e.data)?.node)?.id) : null)).find((v) => v !== null) ?? null
  let winW = num(metas[0]?.data?.width) ?? 0
  let winScroll = 0
  const place = (x: number, y: number) => ({ px: winW > 0 ? Math.min(100, Math.max(0, Math.round((x / winW) * 1000) / 10)) : 0, py: Math.max(0, Math.round(y + winScroll)) })

  let clicks = 0
  let scrolls = 0
  let maxScrollY = hbScroll
  const touched = new Set<number>()
  const deadClicks: DeadClick[] = []
  const rageClicks: RageClick[] = []
  const clickLog: { i: number; t: number; x: number; y: number; px: number; py: number; id: number | null }[] = []

  events.forEach((e, i) => {
    if (e.type === EVT.meta && e.data) winW = num(e.data.width) ?? winW
    if (e.type !== EVT.incremental || !e.data) return
    const s = e.data.source
    if (s === SRC.viewportResize) winW = num(e.data.width) ?? winW
    else if (s === SRC.scroll) {
      scrolls++
      const y = num(e.data.y) ?? 0
      maxScrollY = Math.max(maxScrollY, y)
      if (rootId === null || num(e.data.id) === rootId) winScroll = y // a scrolling panel inside the page does not move the page
    } else if (s === SRC.input) {
      const id = num(e.data.id)
      if (id !== null) touched.add(id)
    } else if (s === SRC.mouseInteraction && e.data.type === MOUSE.click) {
      clicks++
      const x = num(e.data.x) ?? 0
      const y = num(e.data.y) ?? 0
      clickLog.push({ i, t: e.t, x, y, ...place(x, y), id: num(e.data.id) })
    }
  })

  // Dead clicks: a click the page never answered, and the visit did not end right after it (that is a link being followed).
  for (const c of clickLog) {
    let answered = false
    for (let j = c.i + 1; j < events.length && events[j].t - c.t <= DEAD_CLICK_WINDOW_MS; j++) if (answers[j]) { answered = true; break }
    if (answered || end - c.t <= NAVIGATION_GRACE_MS) continue
    const hit = c.id !== null ? clickableOf(nodes, c.id) : null
    if (!hit) continue // a click on something the page no longer has: nothing to name, so nothing to report
    if (!hit.interactive && !LOOKS_CLICKABLE.has(hit.info.tag)) continue
    if (hit.interactive && answersElsewhere(hit.info)) continue
    deadClicks.push({ at: c.t - start, x: c.x, y: c.y, px: c.px, py: c.py, target: labelOf(hit.info), kind: hit.interactive ? "no_response" : "unclickable" })
  }

  // Rage clicks: a burst in one place. A burst is reported once, at its first click.
  for (let a = 0; a < clickLog.length; ) {
    let b = a
    while (b + 1 < clickLog.length && clickLog[b + 1].t - clickLog[a].t <= RAGE_WINDOW_MS && Math.hypot(clickLog[b + 1].x - clickLog[a].x, clickLog[b + 1].y - clickLog[a].y) <= RAGE_RADIUS_PX) b++
    const count = b - a + 1
    if (count >= RAGE_CLICKS) {
      const first = clickLog[a]
      const hit = first.id !== null ? clickableOf(nodes, first.id) : null
      rageClicks.push({ at: first.t - start, x: first.x, y: first.y, px: first.px, py: first.py, target: hit ? labelOf(hit.info) : "page", count })
      a = b + 1
    } else a++
  }

  // Time spent: the gaps between things the visitor did.
  const acts = events.filter(isActivity)
  let activeMs = 0
  for (let i = 1; i < acts.length; i++) {
    const gap = acts[i].t - acts[i - 1].t
    if (gap <= IDLE_GAP_MS) activeMs += gap
  }
  const durationMs = Math.max(end - start, dwell)
  const idleMs = Math.max(0, durationMs - activeMs)

  const maxScrollPct = docHeight && docHeight > 0 ? Math.min(100, Math.round(((maxScrollY + (hbViewH || viewH)) / docHeight) * 100)) : null

  const interacted = clicks > 0 || scrolls > 0 || touched.size > 0
  const tail = end - FRUSTRATION_TAIL_MS
  const frustratedAtEnd = [...deadClicks.map((d) => start + d.at), ...rageClicks.map((r) => start + r.at)].some((t) => t >= tail) || deadClicks.filter((d) => d.kind === "no_response").length >= 2 || rageClicks.length > 0

  let exit: ExitReason
  if (ctx.converted) exit = "converted"
  else if (touched.size > 0) exit = "form_abandoned"
  else if (frustratedAtEnd) exit = "frustrated"
  else if (!interacted) exit = "bounced"
  else if (maxScrollPct !== null && maxScrollPct >= READ_THROUGH_PCT) exit = "read_through"
  else if (durationMs < EARLY_LEAVE_MS) exit = "left_early"
  else exit = "skimmed"

  const moments: Moment[] = []
  for (const d of deadClicks) moments.push({ at: d.at, kind: "dead", label: d.kind === "no_response" ? `Clicked ${d.target}, nothing happened` : `Clicked ${d.target}, which is not clickable` })
  for (const r of rageClicks) moments.push({ at: r.at, kind: "rage", label: `Clicked ${r.target} ${r.count} times in a row` })
  if (touched.size > 0) {
    const first = events.find((e) => e.type === EVT.incremental && e.data?.source === SRC.input)
    if (first) moments.push({ at: first.t - start, kind: "form", label: `Started filling in a form (${touched.size} field${touched.size === 1 ? "" : "s"})` })
  }
  moments.push({ at: durationMs, kind: "exit", label: "Left the page" })
  moments.sort((a, b) => a.at - b.at)

  const facts: ReplayFacts = {
    hadSnapshot, durationMs, activeMs, idleMs, clicks, scrolls, fieldsTouched: touched.size, deadClicks, rageClicks,
    maxScrollY, docHeight, maxScrollPct, href, exit, headline: "", moments: moments.slice(0, MAX_MOMENTS),
  }
  facts.headline = headlineOf(facts)
  return facts
}

// ─── Plain words ────────────────────────────────────────────────────────────

export function seconds(ms: number): string {
  const s = Math.round(ms / 1000)
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`
}

export const EXIT_LABEL: Record<ExitReason, string> = {
  converted: "Converted",
  form_abandoned: "Started a form, left",
  frustrated: "Hit a dead end",
  bounced: "Left without interacting",
  read_through: "Read it through, left",
  left_early: "Left early",
  skimmed: "Skimmed, left",
  empty: "Nothing recorded",
}

/** One sentence a person can read in the list. The same facts, in the same order, give the same sentence. */
export function headlineOf(f: Omit<ReplayFacts, "headline">): string {
  const stay = seconds(f.durationMs)
  const worst = f.rageClicks[0] ?? f.deadClicks.find((d) => d.kind === "no_response")
  switch (f.exit) {
    case "empty": return "Nothing was recorded"
    case "converted": return `Converted after ${stay}`
    case "form_abandoned": return `Started filling in ${f.fieldsTouched} field${f.fieldsTouched === 1 ? "" : "s"}, then left after ${stay} without finishing`
    case "frustrated": return worst ? `Got stuck on ${worst.target} and left after ${stay}` : `Hit a dead end and left after ${stay}`
    case "bounced": return `Left after ${stay} without touching the page`
    case "read_through": return `Scrolled ${f.maxScrollPct}% of the page over ${stay}, then left`
    case "left_early": return `Looked around for ${stay}, then left`
    case "skimmed": return f.maxScrollPct !== null ? `Skimmed ${f.maxScrollPct}% of the page over ${stay}, then left` : `Skimmed for ${stay}, then left`
  }
}
