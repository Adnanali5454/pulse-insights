import { describe, expect, it } from "vitest"

import { MAX_BATCH_BYTES, MAX_RECORDING_BYTES, MAX_SEQ, cleanReplayBatch } from "@/lib/track/replay"
import { BEACON_LIMIT_BYTES, createReplayQueue } from "@/lib/track/replay-queue"

function setup(path = "/", opts: { full?: boolean } = {}) {
  let ids = 0
  let clock = 1_000_000
  const env = { full: opts.full ?? true }
  const q = createReplayQueue({ sessionId: () => "session-aaaa", isFull: () => env.full, newId: () => `page-${String(++ids).padStart(4, "0")}`, now: () => clock }, path)
  return { q, env, tick: (ms: number) => (clock += ms) }
}
const ev = (n = 1) => ({ type: 3, timestamp: 1_700_000_000_000 + n, data: { source: 1 } })
const view = { scrollY: 0, docHeight: 4000, viewHeight: 800 }

describe("what the recorder sends", () => {
  it("sends nothing when nothing happened", () => {
    expect(setup().q.take()).toBeNull()
  })
  it("sends what is waiting, once, in a batch the server accepts", () => {
    const { q } = setup("/pricing")
    q.push(ev(1)); q.push(ev(2))
    const out = q.take()!
    expect(out.small).toBe(true)
    expect(JSON.parse(out.body)).toMatchObject({ s: "session-aaaa", p: "page-0001", seq: 0, path: "/pricing" })
    expect(cleanReplayBatch(JSON.parse(out.body))).not.toBeNull()
    expect(q.take()).toBeNull()
  })
  it("numbers the batches of a page 0, 1, 2", () => {
    const { q } = setup()
    const seqs: number[] = []
    for (let i = 0; i < 3; i++) { q.push(ev(i)); seqs.push(JSON.parse(q.take()!.body).seq) }
    expect(seqs).toEqual([0, 1, 2])
  })
  it("never records a page that is never recorded", () => {
    const { q } = setup("/admin/insights")
    expect(q.paused).toBe(true)
    q.push(ev())
    expect(q.pending).toBe(0)
    expect(q.take()).toBeNull()
  })
  it("marks a big batch as too large for a beacon", () => {
    const { q } = setup()
    q.push({ ...ev(), data: { blob: "x".repeat(BEACON_LIMIT_BYTES) } })
    expect(q.take()!.small).toBe(false)
  })
});

describe("when a recording is full or not allowed", () => {
  it("throws away what is waiting once the visitor's tracking is no longer fully allowed", () => {
    const { q, env } = setup()
    q.push(ev())
    env.full = false
    expect(q.take()).toBeNull()
    expect(q.pending).toBe(0)
    env.full = true
    q.push(ev())
    expect(q.take()).not.toBeNull()
  })
  it("stops after the most batches one page may have", () => {
    const { q } = setup()
    let sent = 0
    for (let i = 0; i < MAX_SEQ + 10; i++) { q.push(ev(i)); if (q.take()) sent++ }
    expect(sent).toBe(MAX_SEQ + 1) // seq 0 to MAX_SEQ
  })
  it("stops after the most bytes one page may have", () => {
    const { q } = setup()
    const chunk = { ...ev(), data: { blob: "x".repeat(900_000) } }
    let sent = 0
    for (let i = 0; i < 20; i++) { q.push(chunk); if (q.take()) sent++ }
    expect(sent * 900_000).toBeLessThan(MAX_RECORDING_BYTES + 2 * 900_000)
    expect(sent).toBeLessThan(20)
    expect(sent).toBeGreaterThan(0)
  })
  it("drops one oversized batch without sending it, and carries on", () => {
    const { q } = setup()
    q.push({ ...ev(), data: { blob: "x".repeat(MAX_BATCH_BYTES + 10) } })
    expect(q.take()).toBeNull()
    q.push(ev())
    expect(q.take()).not.toBeNull()
  })
})

describe("moving to another page without a reload", () => {
  it("starts a new recording with a new id and a fresh count", () => {
    const { q } = setup("/")
    q.push(ev()); q.take()
    expect(q.route("/about")).toBe(true)
    expect(q.path).toBe("/about")
    expect(q.pageId).toBe("page-0002")
    q.push(ev())
    expect(JSON.parse(q.take()!.body)).toMatchObject({ p: "page-0002", seq: 0, path: "/about" })
  })
  it("does nothing when the address has not changed", () => {
    const { q } = setup("/")
    expect(q.route("/")).toBe(false)
    expect(q.pageId).toBe("page-0001")
  })
  it("needs no snapshot for a page that is never recorded, and records again after it", () => {
    const { q } = setup("/")
    expect(q.route("/admin")).toBe(false)
    expect(q.paused).toBe(true)
    expect(q.route("/work")).toBe(true)
    expect(q.paused).toBe(false)
  })
  it("leaves the old page's waiting events to the caller, which takes them first", () => {
    const { q } = setup("/")
    q.push(ev())
    const old = q.take()!
    expect(JSON.parse(old.body).path).toBe("/")
    q.route("/b")
    expect(q.pending).toBe(0)
  })
})

describe("the heartbeat: how long the page was open", () => {
  it("counts the time the page was visible", () => {
    const { q, tick } = setup()
    tick(5000)
    expect(q.beat(view, true).t).toBe(5000)
    tick(5000)
    expect(q.beat(view, true).t).toBe(10_000)
  })
  it("does not count time a tab spent hidden", () => {
    const { q, tick } = setup()
    tick(5000); q.beat(view, true)
    tick(600_000)
    expect(q.beat(view, false).t).toBe(5000)
    tick(3000)
    expect(q.beat(view, true).t).toBe(8000)
  })
  it("remembers the furthest scroll, not the latest", () => {
    const { q } = setup()
    expect(q.beat({ ...view, scrollY: 1800 }, true).sy).toBe(1800)
    expect(q.beat({ ...view, scrollY: 200 }, true).sy).toBe(1800)
  })
  it("rounds, and never goes negative", () => {
    const { q } = setup()
    const b = q.beat({ scrollY: -40, docHeight: 3999.6, viewHeight: 800.4 }, true)
    expect(b).toMatchObject({ sy: 0, dh: 4000, vh: 800 })
  })
  it("starts from zero on a new page", () => {
    const { q, tick } = setup("/")
    tick(9000); q.beat({ ...view, scrollY: 900 }, true)
    q.route("/next")
    tick(2000)
    expect(q.beat(view, true)).toMatchObject({ t: 2000, sy: 0 })
  })
  it("reaches the analysis: a bounce with a heartbeat has a real duration", async () => {
    const { analyzeReplay } = await import("@/lib/track/replay-analysis")
    const { q, tick } = setup()
    tick(7300)
    const beat = q.beat(view, true)
    const f = analyzeReplay([
      { type: 4, timestamp: 1000, data: { href: "https://x.test/", width: 1280, height: 800 } },
      { type: 2, timestamp: 1000, data: { node: { id: 1, type: 0, childNodes: [] } } },
      { type: 5, timestamp: 1000, data: { tag: "exit", payload: beat } },
    ])
    expect(f.durationMs).toBe(7300)
    expect(f.headline).toBe("Left after 7s without touching the page")
  })
})
