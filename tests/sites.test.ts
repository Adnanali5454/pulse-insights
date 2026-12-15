import { describe, expect, it } from "vitest"

import { DEFAULT_SITE, SITE_HOSTS, SITE_IDS, isSiteId, isSiteOrigin, siteForHost, siteOf } from "@/lib/sites"
import { countryOf } from "@/lib/track/country"

const req = (headers: Record<string, string>) => new Request("https://analytics.example.net/api/t", { method: "POST", headers })

describe("configured sites", () => {
  it("reads the list in order, the first is the default", () => {
    expect(SITE_IDS).toEqual(["main", "docs"])
    expect(DEFAULT_SITE).toBe("main")
    expect(SITE_HOSTS).toEqual(expect.arrayContaining(["example.com", "www.example.com", "docs.example.com", "www.docs.example.com"]))
  })
  it("knows its own ids only", () => {
    expect(isSiteId("docs")).toBe(true)
    expect(isSiteId("shop")).toBe(false)
    expect(isSiteId(undefined)).toBe(false)
  })
})

describe("siteForHost", () => {
  it("ignores port, case and www", () => {
    expect(siteForHost("DOCS.example.com:443")).toBe("docs")
    expect(siteForHost("www.example.com")).toBe("main")
  })
  it("labels anything unknown with the default site, never drops it", () => {
    for (const h of [null, undefined, "", "evil.test", "example.com.evil.test"]) expect(siteForHost(h as string), String(h)).toBe("main")
  })
})

describe("siteOf", () => {
  it("prefers the Origin of a cross-origin post over the Host it was sent to", () => {
    expect(siteOf(req({ origin: "https://docs.example.com", host: "analytics.example.net" }))).toBe("docs")
  })
  it("falls back on the forwarded host, then the host", () => {
    expect(siteOf(req({ "x-forwarded-host": "docs.example.com", host: "internal:3000" }))).toBe("docs")
    expect(siteOf(req({ host: "example.com" }))).toBe("main")
  })
  it("survives a malformed Origin", () => {
    expect(siteOf(req({ origin: "not a url", host: "docs.example.com" }))).toBe("docs")
  })
})

describe("isSiteOrigin (CORS)", () => {
  it("allows only configured sites", () => {
    expect(isSiteOrigin("https://docs.example.com")).toBe(true)
    expect(isSiteOrigin("https://evil.test")).toBe(false)
    expect(isSiteOrigin("https://example.com.evil.test")).toBe(false)
    expect(isSiteOrigin(null)).toBe(false)
    expect(isSiteOrigin("garbage")).toBe(false)
  })
})

describe("countryOf", () => {
  it("reads the first edge header present and upper-cases it", () => {
    expect(countryOf(req({ "cf-ipcountry": "de" }))).toBe("DE")
    expect(countryOf(req({ "x-vercel-ip-country": "US" }))).toBe("US")
  })
  it("ignores junk and answers null when nothing is there", () => {
    expect(countryOf(req({ "cf-ipcountry": "XYZ" }))).toBeNull()
    expect(countryOf(req({}))).toBeNull()
  })
})
