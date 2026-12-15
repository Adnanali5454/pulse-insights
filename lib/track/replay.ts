/**
 * Session replay: what is recorded, where, and how a batch is checked.
 *
 * Replay records the page as the visitor saw it (DOM changes, scrolling, pointer),
 * with everything typed into a field masked in the browser before it leaves, so the
 * server never receives what anyone typed. It runs on every public page of both
 * sites, only for visitors whose tracking is fully allowed, and recordings are
 * deleted after REPLAY_RETENTION_DAYS or sooner if they pass REPLAY_MAX_TOTAL_BYTES.
 *
 * Pure: validation and limits, no database, so it is tested without a server.
 */

export const REPLAY_RETENTION_DAYS = 30
/** Everything stored for recordings together; the oldest go first when it is passed. */
export const REPLAY_MAX_TOTAL_BYTES = 3 * 1024 ** 3
/** Pages that are never recorded: the back office, the client portal, payment and cancellation screens, and anything under /api. */
export const REPLAY_NEVER = [/^\/admin(\/|$)/, /^\/portal(\/|$)/, /^\/api(\/|$)/, /^\/legacy(\/|$)/, /^\/checkout(\/|$)/, /^\/store\/checkout(\/|$)/, /^\/order(\/|$)/, /^\/book\/cancel(\/|$)/, /^\/unsubscribe(\/|$)/, /^\/newsletter\/unsubscribe(\/|$)/] as const
export const isReplayPath = (path: string): boolean => path.startsWith("/") && !REPLAY_NEVER.some((re) => re.test(path))

/** The first batch of a recording holds the whole page (its HTML and styles) and is often 250 to 450 KB, so the limit is generous: a batch refused here leaves a blank recording. */
export const MAX_BATCH_BYTES = 2_000_000
export const MAX_BATCH_EVENTS = 4000
export const MAX_SEQ = 600
/** One page load's recording stops growing past this (about ten minutes of an active page). */
export const MAX_RECORDING_BYTES = 4_000_000

const ID_RE = /^[A-Za-z0-9_-]{8,64}$/

export interface ReplayBatch {
  sessionId: string
  pageId: string
  seq: number
  path: string
  events: Record<string, unknown>[]
}

/** The batch the browser sent, cleaned; null when it is not usable. Event payloads are kept as sent (rrweb's own format). */
export function cleanReplayBatch(raw: unknown): ReplayBatch | null {
  if (!raw || typeof raw !== "object") return null
  const b = raw as Record<string, unknown>
  const sessionId = typeof b.s === "string" && ID_RE.test(b.s) ? b.s : null
  const pageId = typeof b.p === "string" && ID_RE.test(b.p) ? b.p : null
  const seq = typeof b.seq === "number" && Number.isInteger(b.seq) && b.seq >= 0 && b.seq <= MAX_SEQ ? b.seq : null
  const path = typeof b.path === "string" && b.path.startsWith("/") ? b.path.split("?")[0].split("#")[0].slice(0, 200) : null
  if (!sessionId || !pageId || seq === null || !path || !isReplayPath(path)) return null
  if (!Array.isArray(b.events) || b.events.length === 0 || b.events.length > MAX_BATCH_EVENTS) return null
  const events: Record<string, unknown>[] = []
  for (const e of b.events) {
    if (!e || typeof e !== "object") return null
    const ev = e as Record<string, unknown>
    if (typeof ev.type !== "number" || typeof ev.timestamp !== "number" || !Number.isFinite(ev.timestamp)) return null
    events.push(ev)
  }
  return { sessionId, pageId, seq, path, events }
}

/** Milliseconds between the first and last event of a recording. */
export function durationMs(events: { timestamp?: number }[]): number {
  const ts = events.map((e) => e.timestamp).filter((t): t is number => typeof t === "number")
  return ts.length ? Math.max(...ts) - Math.min(...ts) : 0
}
