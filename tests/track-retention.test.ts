import { beforeEach, describe, expect, it, vi } from "vitest"

const db = vi.hoisted(() => {
  const calls: { text: string; values: unknown[] }[] = []
  const sql: any = vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
    calls.push({ text: strings.join("?"), values })
    return /^\s*DELETE FROM trk_events/.test(strings.join("?")) ? [{}, {}, {}] : /^\s*DELETE FROM trk_sessions/.test(strings.join("?")) ? [{}] : []
  })
  return Object.assign(sql, { calls })
})
vi.mock("@/lib/db", () => ({ sql: db }))
vi.mock("@/lib/track/schema", () => ({ initTrackingSchema: vi.fn(async () => {}) }))

import { TRACKING_RETENTION_MONTHS, capReplayStorage, purgeOldTracking } from "@/lib/track/retention"

beforeEach(() => (db.calls.length = 0))

describe("purgeOldTracking", () => {
  it("states the period the privacy policy promises", () => expect(TRACKING_RETENTION_MONTHS).toBe(13))

  it("deletes events before sessions, by the stated number of months, and reports both counts", async () => {
    const r = await purgeOldTracking()
    expect(r).toEqual({ events: 3, sessions: 1, replays: 0 })
    expect(db.calls.map((c: { text: string }) => c.text.match(/DELETE FROM (\w+)/)?.[1])).toEqual(["trk_events", "trk_sessions", "trk_replays"])
    expect(db.calls[0].values).toEqual([13])
    expect(db.calls[1].values).toEqual([13])
    expect(db.calls[2].values).toEqual([30]) // recordings go after thirty days, not thirteen months
  })

  it("takes the period as an argument", async () => {
    await purgeOldTracking(6)
    expect(db.calls[0].values).toEqual([6])
  })

  it("only ever deletes by age", async () => {
    await purgeOldTracking()
    for (const c of db.calls as { text: string }[]) expect(c.text).toMatch(/WHERE (ts|last_seen) </)
  })
})

describe("capReplayStorage", () => {
  it("deletes the oldest recordings once the newest ones add up past the limit", async () => {
    await capReplayStorage(1_000)
    const c = db.calls[0] as { text: string; values: unknown[] }
    expect(c.text).toMatch(/DELETE FROM trk_replays/)
    expect(c.text).toMatch(/ORDER BY ts DESC/) // newest are counted first, so they are the ones kept
    expect(c.values).toEqual([1_000])
  })
  it("uses a limit of a few gigabytes when none is given", async () => {
    await capReplayStorage()
    expect((db.calls[0] as { values: number[] }).values[0]).toBeGreaterThanOrEqual(1024 ** 3)
  })
})
