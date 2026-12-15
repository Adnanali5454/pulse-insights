/**
 * The recorder's bookkeeping, apart from the browser: which page a recording belongs to, what is waiting to be sent, when a
 * recording is full, and the heartbeat that says how long the page was open. Pure (the clock and the ids are passed in), so
 * tests/lib/track-replay-queue.test.ts can run it without a browser. The browser half is lib/track/replay-client.ts.
 *
 * Why the heartbeat exists: rrweb only writes an event when something happens. A visitor who reads without touching anything
 * left a recording of two events with the same timestamp, which showed as "0 seconds". The heartbeat, sent with every flush
 * while the page is visible, and an exit marker when they leave, carry the real time on the page and how far they scrolled.
 */
import { MAX_BATCH_BYTES, MAX_RECORDING_BYTES, MAX_SEQ, isReplayPath } from "@/lib/track/replay"

/** Batches below this go by beacon or keepalive fetch, which browsers cap at about 64 KB. */
export const BEACON_LIMIT_BYTES = 60_000

export interface QueueEnv {
  sessionId: () => string
  /** Tracking is fully allowed for this visitor right now. */
  isFull: () => boolean
  newId: () => string
  now: () => number
}

export interface View { scrollY: number; docHeight: number; viewHeight: number }
export interface BeatPayload { /** Milliseconds the page has been visible. */ t: number; /** Furthest scroll offset. */ sy: number; /** Page height. */ dh: number; /** Window height. */ vh: number }
export interface Outgoing { body: string; small: boolean }

export function createReplayQueue(env: QueueEnv, firstPath: string) {
  let path = firstPath
  let pageId = env.newId()
  let paused = !isReplayPath(path)
  let seq = 0
  let sent = 0
  let buf: unknown[] = []
  let visibleMs = 0
  let lastBeat = env.now()
  let maxScroll = 0

  const startPage = (next: string) => {
    path = next
    pageId = env.newId()
    paused = !isReplayPath(next)
    seq = 0
    sent = 0
    buf = []
    visibleMs = 0
    lastBeat = env.now()
    maxScroll = 0
  }

  return {
    get path() { return path },
    get pageId() { return pageId },
    get paused() { return paused },
    get pending() { return buf.length },

    /** An event from rrweb. Ignored on pages that are never recorded. */
    push(e: unknown): void {
      if (!paused) buf.push(e)
    },

    /**
     * The next batch to send, or null when there is nothing to send. A full recording (too many batches, too many bytes), a
     * visitor whose tracking is no longer fully allowed, or one oversized batch discards what is waiting instead of sending it.
     */
    take(): Outgoing | null {
      if (!buf.length) return null
      if (paused || !env.isFull() || seq > MAX_SEQ || sent > MAX_RECORDING_BYTES) {
        buf = []
        return null
      }
      const body = JSON.stringify({ s: env.sessionId(), p: pageId, seq: seq++, path, events: buf })
      buf = []
      sent += body.length
      if (body.length > MAX_BATCH_BYTES) return null // a single oversized batch is dropped rather than refused over and over
      return { body, small: body.length < BEACON_LIMIT_BYTES }
    },

    /**
     * The payload for a heartbeat or exit marker. `visible` says whether the time since the last beat was spent looking at the
     * page; a hidden tab does not add to the time on the page.
     */
    beat(view: View, visible: boolean): BeatPayload {
      const now = env.now()
      if (visible) visibleMs += Math.max(0, now - lastBeat)
      lastBeat = now
      maxScroll = Math.max(maxScroll, Math.max(0, Math.round(view.scrollY)))
      return { t: Math.round(visibleMs), sy: maxScroll, dh: Math.round(view.docHeight), vh: Math.round(view.viewHeight) }
    },

    /**
     * The visitor moved to another address without reloading. What was seen so far stays under the old page (the caller takes it
     * first); a new recording starts. Returns whether the new page needs a fresh snapshot, which it does unless it is never recorded.
     */
    route(next: string): boolean {
      if (next === path) return false
      startPage(next)
      return !paused
    },
  }
}
