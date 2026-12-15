import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/db", () => ({ sql: Object.assign(vi.fn(async () => []), { query: vi.fn(async () => []) }) }))

import { DEFAULT_DAYS, FUNNEL_DEFS, dayList, daysOf, funnelSteps, parseFilter, pct } from "@/lib/track/reports"

const NOW = new Date("2026-11-26T10:00:00Z")

describe("parseFilter", () => {
  it("defaults to all sites and 30 days", () => {
    const f = parseFilter({}, NOW)
    expect(f.site).toBe("all")
    expect(daysOf(f)).toBe(DEFAULT_DAYS)
    expect(f.to).toEqual(NOW)
  })
  it("accepts the configured sites and the listed ranges", () => {
    expect(parseFilter({ site: "docs", days: "7" }, NOW)).toMatchObject({ site: "docs" })
    expect(daysOf(parseFilter({ days: "90" }, NOW))).toBe(90)
    expect(daysOf(parseFilter({ days: "1" }, NOW))).toBe(1)
  })
  it("falls back on anything else, including arrays and junk", () => {
    expect(parseFilter({ site: "evil", days: "9999" }, NOW)).toMatchObject({ site: "all" })
    expect(daysOf(parseFilter({ days: "9999" }, NOW))).toBe(DEFAULT_DAYS)
    expect(daysOf(parseFilter({ days: "abc" }, NOW))).toBe(DEFAULT_DAYS)
    expect(parseFilter({ site: ["main", "docs"] }, NOW).site).toBe("main")
  })
})

describe("dayList", () => {
  it("lists every UTC day from the start to the end, inclusive, with no gaps", () => {
    const days = dayList({ site: "all", from: new Date("2026-11-24T23:00:00Z"), to: new Date("2026-11-26T01:00:00Z") })
    expect(days).toEqual(["2026-11-24", "2026-11-25", "2026-11-26"])
  })
  it("has 31 entries for a 30 day range", () => {
    expect(dayList(parseFilter({}, NOW))).toHaveLength(31)
  })
})

describe("pct", () => {
  it("rounds to one decimal and never divides by zero", () => {
    expect(pct(1, 3)).toBe(33.3)
    expect(pct(2, 3)).toBe(66.7)
    expect(pct(5, 0)).toBe(0)
    expect(pct(0, 10)).toBe(0)
  })
})

describe("funnelSteps", () => {
  it("computes the step rate, the rate from the top, and who dropped, for each step", () => {
    const steps = funnelSteps([
      { visitors: 200, sessions: 260 },
      { visitors: 120, sessions: 150 },
      { visitors: 30, sessions: 35 },
      { visitors: 12, sessions: 12 },
      { visitors: 3, sessions: 3 },
    ])
    expect(steps.map((s) => s.key)).toEqual(FUNNEL_DEFS.map((d) => d.key))
    expect(steps[0]).toMatchObject({ visitors: 200, stepRate: 100, overallRate: 100, dropped: 0 })
    expect(steps[1]).toMatchObject({ stepRate: 60, overallRate: 60, dropped: 80 })
    expect(steps[2]).toMatchObject({ stepRate: 25, overallRate: 15, dropped: 90 })
    expect(steps[3]).toMatchObject({ stepRate: 40, overallRate: 6, dropped: 18 })
    expect(steps[4]).toMatchObject({ stepRate: 25, overallRate: 1.5, dropped: 9 })
  })
  it("handles an empty funnel without NaN or negative drops", () => {
    const steps = funnelSteps([])
    for (const s of steps) {
      expect(Number.isFinite(s.stepRate)).toBe(true)
      expect(s.dropped).toBe(0)
      expect(s.visitors).toBe(0)
    }
  })
  it("never reports a negative drop when a later step is larger (a booking made without a tracked form)", () => {
    const steps = funnelSteps([{ visitors: 10, sessions: 10 }, { visitors: 5, sessions: 5 }, { visitors: 2, sessions: 2 }, { visitors: 3, sessions: 3 }, { visitors: 1, sessions: 1 }])
    expect(steps[3].dropped).toBe(0)
  })
})
