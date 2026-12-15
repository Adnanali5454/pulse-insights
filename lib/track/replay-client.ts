/**
 * Browser side of session replay (see lib/track/replay.ts for the rules and lib/track/replay-queue.ts for the bookkeeping).
 * Loaded lazily, after the page is idle, on every public page and only while the visitor's tracking is fully allowed.
 * Everything typed into a field is masked here, before anything is sent.
 *
 * A page that changes its address without reloading (a single-page app) is recorded as one recording per page: when the
 * address changes, what was seen so far is sent under the old page, and a fresh snapshot starts the next one.
 *
 * Every few seconds while the page is visible a heartbeat is written into the recording (time on the page, how far it was
 * scrolled, how tall it is), and one more when the visitor leaves, so a visit with no clicks or scrolling still shows how long it lasted.
 */
import { endpoint } from "@/lib/track/endpoint"
import { createReplayQueue, type Outgoing, type View } from "@/lib/track/replay-queue"

const FLUSH_MS = 5000
const MAX_RUN_MS = 30 * 60 * 1000
let started = false

const uid = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36))

const view = (): View => ({
  scrollY: window.scrollY || document.documentElement.scrollTop || 0,
  docHeight: Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0),
  viewHeight: window.innerHeight,
})

function send(out: Outgoing, beacon: boolean): void {
  if (beacon && navigator.sendBeacon && out.small) navigator.sendBeacon(endpoint("/api/t/replay"), new Blob([out.body], { type: "text/plain" }))
  else void fetch(endpoint("/api/t/replay"), { method: "POST", body: out.body, keepalive: out.small, headers: { "Content-Type": "text/plain" } }).catch(() => {})
}

/** `onRoute` registers a callback the tracker calls with the new address whenever the page changes without a reload. */
export function maybeStartReplay(sessionId: () => string, isFull: () => boolean, onRoute?: (cb: (path: string) => void) => void): void {
  if (started || typeof window === "undefined") return
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
  if (conn?.saveData) return
  started = true
  const run = async () => {
    try {
      const { record } = await import("rrweb")
      const q = createReplayQueue({ sessionId, isFull, newId: uid, now: () => Date.now() }, location.pathname)
      const api = record as unknown as { addCustomEvent?: (tag: string, payload: unknown) => void; takeFullSnapshot?: (isCheckout?: boolean) => void }
      let done = false
      const flush = (beacon = false) => {
        const out = q.take()
        if (out) send(out, beacon)
      }
      const stop = record({
        emit: (e) => {
          q.push(e)
          // The full snapshot (type 2) is the page itself: without it the recording is a blank screen. Send it now, not in five seconds, so a visitor who leaves quickly still leaves a usable recording.
          if ((e as { type?: number }).type === 2) setTimeout(() => flush(), 0)
        },
        maskAllInputs: true,
        maskInputOptions: { password: true, email: true, tel: true, text: true, textarea: true, select: true },
        blockClass: "no-replay",
        maskTextClass: "replay-mask",
        sampling: { mousemove: true, scroll: 150, input: "last" },
        recordCanvas: false,
        collectFonts: false,
      })
      const mark = (tag: "hb" | "exit", visibleSinceLast: boolean) => {
        if (q.paused) return
        api.addCustomEvent?.(tag, q.beat(view(), visibleSinceLast))
      }
      const finish = () => {
        done = true
        clearInterval(timer)
        stop?.()
      }
      const timer = setInterval(() => {
        if (document.visibilityState === "visible") mark("hb", true)
        flush()
      }, FLUSH_MS)
      setTimeout(finish, MAX_RUN_MS)
      onRoute?.((next) => {
        if (done || next === q.path) return
        mark("exit", document.visibilityState === "visible") // the old page's last moments go under the old page
        flush()
        if (q.route(next)) api.takeFullSnapshot?.(true)
      })
      const leave = () => {
        if (done) return
        mark("exit", true)
        flush(true)
      }
      document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && leave())
      window.addEventListener("pagehide", leave)
    } catch {
      started = false // the library could not load; nothing is recorded
    }
  }
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void) => void }).requestIdleCallback
  if (idle) idle(run)
  else setTimeout(run, 1500)
}
