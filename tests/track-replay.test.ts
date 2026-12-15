import { beforeEach, describe, expect, it, vi } from "vitest"

import { MAX_BATCH_BYTES, MAX_BATCH_EVENTS, MAX_SEQ, REPLAY_RETENTION_DAYS, cleanReplayBatch, durationMs, isReplayPath } from "@/lib/track/replay"

describe("which pages are recorded", () => {
  it("records every public page, single-page-app routes and ad landing pages included", () => {
    for (const p of ["/", "/about", "/work", "/writing", "/blog", "/blog/some-post", "/contact", "/book", "/podcast/episode-1", "/press", "/newsletter", "/resume", "/store/the-product", "/systems/hrms", "/for/hrms/india", "/for/crm/us/proof", "/scope", "/pricing"]) expect(isReplayPath(p), p).toBe(true)
  })
  it("never records the back office, the client portal, payment, cancellation or unsubscribe screens, or the API", () => {
    for (const p of ["/admin", "/admin/crm", "/portal/dashboard", "/api/lead", "/legacy", "/checkout", "/checkout/pay", "/store/checkout", "/order/123", "/book/cancel", "/book/cancel/abc", "/unsubscribe", "/newsletter/unsubscribe/token"]) expect(isReplayPath(p), p).toBe(false)
  })
  it("does not mistake a page that merely starts with the same letters for a private one", () => {
    for (const p of ["/administration-guide", "/portal-design", "/orders-explained", "/book/cancelling-meetings"]) expect(isReplayPath(p), p).toBe(true)
  })
  it("refuses anything that is not an address", () => {
    expect(isReplayPath("for/hrms/india")).toBe(false)
    expect(isReplayPath("")).toBe(false)
  })
})

describe("cleanReplayBatch", () => {
  const ok = { s: "session-abcdefgh", p: "page-abcdefgh", seq: 0, path: "/for/hrms/india", events: [{ type: 4, timestamp: 1_800_000_000_000, data: { href: "x" } }, { type: 2, timestamp: 1_800_000_000_500, data: {} }] }
  it("accepts a well-formed batch and keeps rrweb's events as sent", () => {
    const b = cleanReplayBatch(ok)!
    expect(b).toMatchObject({ sessionId: "session-abcdefgh", pageId: "page-abcdefgh", seq: 0, path: "/for/hrms/india" })
    expect(b.events).toHaveLength(2)
  })
  it("strips the query string and fragment from the path before checking it", () => {
    expect(cleanReplayBatch({ ...ok, path: "/scope?x=1#top" })?.path).toBe("/scope")
  })
  it("refuses a page that is not recorded, however well-formed", () => {
    expect(cleanReplayBatch({ ...ok, path: "/about" })).not.toBeNull()
    expect(cleanReplayBatch({ ...ok, path: "/admin/crm" })).toBeNull()
    expect(cleanReplayBatch({ ...ok, path: "/checkout/pay" })).toBeNull()
    expect(cleanReplayBatch({ ...ok, path: "for/hrms/india" })).toBeNull()
  })
  it("refuses bad ids, sequence numbers and shapes", () => {
    for (const bad of [null, undefined, 5, "x", {}, { ...ok, s: "short" }, { ...ok, s: "has space here!" }, { ...ok, p: undefined }, { ...ok, seq: -1 }, { ...ok, seq: 1.5 }, { ...ok, seq: MAX_SEQ + 1 }, { ...ok, seq: "0" }, { ...ok, events: [] }, { ...ok, events: "no" }, { ...ok, events: [null] }, { ...ok, events: [{ type: "4", timestamp: 1 }] }, { ...ok, events: [{ type: 4 }] }, { ...ok, events: [{ type: 4, timestamp: Number.NaN }] }]) expect(cleanReplayBatch(bad), JSON.stringify(bad)?.slice(0, 60)).toBeNull()
  })
  it("refuses a batch with too many events", () => {
    expect(cleanReplayBatch({ ...ok, events: Array.from({ length: MAX_BATCH_EVENTS + 1 }, (_, i) => ({ type: 3, timestamp: i })) })).toBeNull()
    expect(cleanReplayBatch({ ...ok, events: Array.from({ length: MAX_BATCH_EVENTS }, (_, i) => ({ type: 3, timestamp: i })) })).not.toBeNull()
  })
})

describe("durationMs", () => {
  it("is the span between the first and last event, and zero when there is nothing", () => {
    expect(durationMs([{ timestamp: 1000 }, { timestamp: 4500 }, { timestamp: 2000 }])).toBe(3500)
    expect(durationMs([])).toBe(0)
    expect(durationMs([{}])).toBe(0)
  })
  it("keeps recordings for a month", () => expect(REPLAY_RETENTION_DAYS).toBe(30))
})

// ─── the ingest route ───────────────────────────────────────────────────────

const db = vi.hoisted(() => {
  const sql: any = vi.fn(async () => [])
  sql.query = vi.fn(async () => [])
  return sql
})
const jar = vi.hoisted(() => ({ cookies: {} as Record<string, string> }))
vi.mock("@/lib/db", () => ({ sql: db }))
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (k: string) => (jar.cookies[k] ? { value: jar.cookies[k] } : undefined) }) }))

import { POST } from "@/app/api/t/replay/route"

const HUMAN = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1"
let n = 0
const post = (body: unknown, headers: Record<string, string> = {}) =>
  POST(new Request("http://x/api/t/replay", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers: { "user-agent": HUMAN, "cf-connecting-ip": `8.8.${Math.floor(++n / 250)}.${n % 250}`, ...headers } }))
const batch = (over: Record<string, unknown> = {}) => ({ s: "session-abcdefgh", p: "page-abcdefgh", seq: 0, path: "/for/hrms/india", events: [{ type: 4, timestamp: 1000 }, { type: 3, timestamp: 2500 }], ...over })

describe("POST /api/t/replay", () => {
  beforeEach(() => {
    db.mockReset()
    db.mockImplementation(async () => [])
    jar.cookies = {}
  })

  it("stores a batch for a session the tracker recorded, and answers 204", async () => {
    db.mockResolvedValueOnce([{ site: "docs" }]).mockResolvedValueOnce([{ used: 0 }])
    const res = await post(batch())
    expect(res.status).toBe(204)
    expect(db).toHaveBeenCalledTimes(3) // session lookup, size so far, insert
  })

  it("stores nothing for a session that was never tracked (no consent, no session row)", async () => {
    db.mockResolvedValueOnce([])
    expect((await post(batch())).status).toBe(204)
    expect(db).toHaveBeenCalledTimes(1)
  })

  it("stops accepting once a recording is at its size cap", async () => {
    db.mockResolvedValueOnce([{ site: "main" }]).mockResolvedValueOnce([{ used: 3_999_999 }])
    expect((await post(batch())).status).toBe(204)
    expect(db).toHaveBeenCalledTimes(2) // looked, did not insert
  })

  it("drops bots and signed-in admins without touching the database", async () => {
    expect((await post(batch(), { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" })).status).toBe(204)
    jar.cookies = { "admin_session": "x" }
    expect((await post(batch())).status).toBe(204)
    expect(db).not.toHaveBeenCalled()
  })

  it("rejects bad JSON, unusable batches (including a page that is not recorded) and huge bodies", async () => {
    expect((await post("{nope")).status).toBe(400)
    expect((await post({ s: "x" })).status).toBe(400)
    expect((await post(batch({ path: "/admin/crm" }))).status).toBe(400)
    expect((await post("x".repeat(MAX_BATCH_BYTES + 1))).status).toBe(413)
    expect(db).not.toHaveBeenCalled()
  })

  it("answers 204 even when the database is down, so a visitor never sees an analytics error", async () => {
    db.mockRejectedValueOnce(new Error("db down"))
    expect((await post(batch())).status).toBe(204)
  })
})

describe("replay batch size", () => {
  it("allows the first batch of a recording, which holds the whole page and is often 250 to 450 KB", () => {
    expect(MAX_BATCH_BYTES).toBeGreaterThanOrEqual(1_000_000)
  })
})
