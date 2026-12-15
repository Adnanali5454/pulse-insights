import { describe, expect, it } from "vitest"
import { needsConsent } from "@/lib/track/consent"

describe("needsConsent", () => {
  it.each(["DE", "FR", "IE", "NO", "IS", "GB", "CH", "de"])("asks first in %s", (c) => expect(needsConsent(c)).toBe(true))
  it.each(["IN", "US", "AE", "SG", "AU"])("tracks by default in %s", (c) => expect(needsConsent(c)).toBe(false))
  it("asks when the country is unknown", () => {
    for (const c of [null, undefined, "", "XX", "??", "USA", "1"]) expect(needsConsent(c)).toBe(true)
  })
})
