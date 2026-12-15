import { describe, expect, it } from "vitest"

import { keyPages, anonShare, freshness, pagesWithoutViews } from "@/lib/track/health"

const now = new Date("2026-11-28T12:00:00Z")
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000)

describe("freshness", () => {
  it("is ok within six hours, quiet within two days, then silent", () => {
    expect(freshness(ago(1), now)).toBe("ok")
    expect(freshness(ago(5.9), now)).toBe("ok")
    expect(freshness(ago(6), now)).toBe("quiet")
    expect(freshness(ago(47), now)).toBe("quiet")
    expect(freshness(ago(48), now)).toBe("silent")
  })
  it("treats no value or a bad one as never", () => {
    for (const v of [null, undefined, "", "not a date"]) expect(freshness(v as string | null, now), String(v)).toBe("never")
  })
  it("reads a date given as text", () => expect(freshness(ago(2).toISOString(), now)).toBe("ok"))
})

describe("pagesWithoutViews", () => {
  it("lists the main pages not yet seen, in order, and nothing when all were seen", () => {
    expect(pagesWithoutViews("main", ["/", "/about"])).toEqual(["/pricing", "/contact"])
    expect(pagesWithoutViews("docs", keyPages("docs"))).toEqual([])
  })
  it("is not fooled by extra pages or a page that merely starts the same", () => {
    expect(pagesWithoutViews("main", ["/blog/some-post", "/abouts"])).toEqual(keyPages("main"))
  })
  it("watches the home page of a site with no key pages configured", () => {
    expect(keyPages("shop")).toEqual(["/"])
  })
})

describe("anonShare", () => {
  it("is a whole percent and zero when there is nothing", () => {
    expect(anonShare(1, 3)).toBe(33)
    expect(anonShare(0, 0)).toBe(0)
    expect(anonShare(5, 5)).toBe(100)
  })
})
