import { describe, expect, it } from "vitest"
import { cleanBatch, maxScroll, MAX_EVENTS_PER_BATCH } from "@/lib/track/events"

const NOW = 1_800_000_000_000
const ids = { v: "visitor-aaaaaaaa", s: "session-bbbbbbbb" }
const ev = (over: Record<string, unknown> = {}) => ({ t: "click", ts: NOW, path: "/work", ...over })

describe("cleanBatch", () => {
  it("accepts a normal batch", () => {
    const b = cleanBatch({ ...ids, consent: true, events: [ev({ p: { name: "Scope your build", x: 12.5 } })] }, NOW)
    expect(b?.visitorId).toBe(ids.v)
    expect(b?.consent).toBe(true)
    expect(b?.events[0].p).toEqual({ name: "Scope your build", x: 12.5 })
  })

  it("rejects non-objects, missing ids and empty batches", () => {
    expect(cleanBatch(null, NOW)).toBeNull()
    expect(cleanBatch("x", NOW)).toBeNull()
    expect(cleanBatch({ events: [ev()] }, NOW)).toBeNull()
    expect(cleanBatch({ v: "short", s: ids.s, events: [ev()] }, NOW)).toBeNull()
    expect(cleanBatch({ ...ids, events: [] }, NOW)).toBeNull()
    expect(cleanBatch({ ...ids, events: "nope" }, NOW)).toBeNull()
  })

  it("drops events with bad types but keeps the good ones", () => {
    const b = cleanBatch({ ...ids, events: [ev({ t: "Click!" }), ev({ t: "'; DROP" }), ev({ t: "scroll_depth" })] }, NOW)
    expect(b?.events.map((e) => e.t)).toEqual(["scroll_depth"])
  })

  it("strips the query string and anything not a path", () => {
    const b = cleanBatch({ ...ids, events: [ev({ path: "/for/hrms/in?utm_source=meta&email=a@b.co#x" }), ev({ path: "javascript:alert(1)" })] }, NOW)
    expect(b?.events.map((e) => e.path)).toEqual(["/for/hrms/in", "/"])
  })

  it("replaces a wildly wrong client clock with server time", () => {
    const b = cleanBatch({ ...ids, events: [ev({ ts: 1 }), ev({ ts: NOW + 3 * 86_400_000 }), ev({ ts: NOW - 5000 })] }, NOW)
    expect(b?.events.map((e) => e.ts)).toEqual([NOW, NOW, NOW - 5000])
  })

  it("caps the batch size", () => {
    const many = Array.from({ length: MAX_EVENTS_PER_BATCH + 25 }, () => ev())
    expect(cleanBatch({ ...ids, events: many }, NOW)?.events).toHaveLength(MAX_EVENTS_PER_BATCH)
  })

  it("truncates long strings and drops props that are too large", () => {
    const b = cleanBatch({ ...ids, events: [ev({ p: { name: "x".repeat(900) } })] }, NOW)
    expect((b?.events[0].p?.name as string).length).toBe(300)
    const big = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`k${i}`, "y".repeat(299)]))
    expect(cleanBatch({ ...ids, events: [ev({ p: big })] }, NOW)?.events[0].p).toBeUndefined()
  })

  it("ignores nested objects in props", () => {
    expect(cleanBatch({ ...ids, events: [ev({ p: { a: { deep: 1 }, b: 2 } })] }, NOW)?.events[0].p).toEqual({ b: 2 })
  })

  it("an anonymous batch needs no ids, keeps only page views, and carries no detail", () => {
    const b = cleanBatch({ anon: true, ctx: { utm_source: "meta", em: "a".repeat(64) }, events: [ev({ t: "click" }), ev({ t: "page_view", p: { x: 1 } })] }, NOW)
    expect(b?.anon).toBe(true)
    expect(b?.events).toHaveLength(1)
    expect(b?.events[0].t).toBe("page_view")
    expect(b?.events[0].p).toBeUndefined()
    expect(b?.ctx).toEqual({})
  })

  it("returns null when an anonymous batch has nothing but non-page-view events", () => {
    expect(cleanBatch({ anon: true, events: [ev({ t: "click" })] }, NOW)).toBeNull()
  })

  it("only accepts a SHA-256 hex string as the hashed email", () => {
    expect(cleanBatch({ ...ids, ctx: { em: "a@b.co" }, events: [ev()] }, NOW)?.ctx.em).toBeUndefined()
    expect(cleanBatch({ ...ids, ctx: { em: "f".repeat(64) }, events: [ev()] }, NOW)?.ctx.em).toBe("f".repeat(64))
  })

  it("keeps a valid event id and drops a malformed one", () => {
    const b = cleanBatch({ ...ids, events: [ev({ id: "abcd1234-ef" }), ev({ id: "no spaces allowed" })] }, NOW)
    expect(b?.events.map((e) => e.id)).toEqual(["abcd1234-ef", undefined])
  })
})

describe("maxScroll", () => {
  it("takes the highest depth and clamps to 100", () => {
    const e = (percent: number) => ({ t: "scroll_depth", ts: 0, path: "/", p: { percent } })
    expect(maxScroll([e(25), e(90), e(50)])).toBe(90)
    expect(maxScroll([e(400)])).toBe(100)
    expect(maxScroll([])).toBe(0)
  })
})
