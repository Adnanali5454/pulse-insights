import { describe, expect, it } from "vitest"

import { LINK_TTL_MS, signLink, verifyLink, visitorCookie } from "@/lib/track/visitor"

const SECRET = "test-secret"
const ID = "8f14e45f-ceea-467f-a0e6-2f9a5b1d0c11"
const NOW = 1_800_000_000_000

describe("the cross-site visitor token", () => {
  it("round-trips: a token names the visitor that signed it", () => {
    expect(verifyLink(signLink(ID, SECRET, NOW), SECRET, NOW + 1000)).toBe(ID)
  })
  it("is valid until its expiry and not after", () => {
    const t = signLink(ID, SECRET, NOW)
    expect(verifyLink(t, SECRET, NOW + LINK_TTL_MS - 1)).toBe(ID)
    expect(verifyLink(t, SECRET, NOW + LINK_TTL_MS + 1)).toBeNull()
  })
  it("rejects a token signed with another secret", () => {
    expect(verifyLink(signLink(ID, "other", NOW), SECRET, NOW)).toBeNull()
  })
  it("rejects a token whose visitor id or expiry was changed", () => {
    const [id, exp, s] = signLink(ID, SECRET, NOW).split(".")
    const other = "11111111-2222-3333-4444-555555555555"
    expect(verifyLink(`${other}.${exp}.${s}`, SECRET, NOW)).toBeNull()
    expect(verifyLink(`${id}.${(parseInt(exp, 36) + 100000).toString(36)}.${s}`, SECRET, NOW)).toBeNull()
    expect(verifyLink(`${id}.${exp}.${s.slice(0, -1)}${s.endsWith("A") ? "B" : "A"}`, SECRET, NOW)).toBeNull()
  })
  it("rejects anything that is not a well-formed token", () => {
    for (const bad of [undefined, null, 42, "", "abc", "a.b", "a.b.c.d", "x".repeat(300), `${ID}.zzzz`, `bad id.${"1".repeat(3)}.sig`]) expect(verifyLink(bad, SECRET, NOW), String(bad)).toBeNull()
  })
  it("refuses to sign an id that is not a visitor id", () => {
    expect(() => signLink("a.b", SECRET)).toThrow()
    expect(() => signLink("", SECRET)).toThrow()
    expect(() => signLink("short", SECRET)).toThrow()
  })
  it("sets a long-lived server-side cookie for the visitor", () => {
    const c = visitorCookie(ID)
    expect(c).toMatchObject({ name: "trk_vid", value: ID, httpOnly: true, sameSite: "lax", path: "/" })
    expect(c.maxAge).toBeGreaterThan(60 * 60 * 24 * 300)
  })
})
