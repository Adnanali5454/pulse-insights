import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

type Posted = { v?: string; s?: string; anon: boolean; consent: boolean; events: { t: string; id?: string; path: string; p?: Record<string, unknown> }[] }

/** A browser just big enough for lib/track/client.ts, with the consent answer and the posts under test control. */
function browser(opts: { consent?: boolean | "fail" | Promise<boolean>; stored?: Record<string, string> } = {}) {
  const store = new Map(Object.entries(opts.stored ?? {}))
  const posts: Posted[] = []
  const fbq = vi.fn()
  const gtag = vi.fn()
  vi.stubGlobal("window", { innerWidth: 1200, innerHeight: 800, addEventListener: vi.fn(), fbq, gtag })
  vi.stubGlobal("document", { cookie: "", visibilityState: "visible", addEventListener: vi.fn(), referrer: "" })
  vi.stubGlobal("location", { pathname: "/for/hrms/in", search: "", host: "x.test", href: "https://x.test/for/hrms/in" })
  vi.stubGlobal("navigator", { language: "en-IN" })
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) })
  vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: () => {} })
  vi.stubGlobal("fetch", async (url: string, init?: { body?: string }) => {
    if (url === "/api/t/config") {
      if (opts.consent === "fail") throw new Error("offline")
      return { json: async () => ({ consent: await (opts.consent ?? false) }) }
    }
    posts.push(JSON.parse(init!.body!))
    return {}
  })
  return { store, posts, fbq, gtag }
}

async function load() {
  vi.resetModules()
  return import("@/lib/track/client")
}

beforeEach(() => vi.useFakeTimers({ now: 1_800_000_000_000 }))
afterEach(async () => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe("where consent is not needed", () => {
  it("records everything, and the Pixel gets the same event id the server will see", async () => {
    const b = browser({ consent: false })
    const c = await load()
    await c.startTracker()
    expect(c.getMode()).toBe("full")
    c.track("lead", { offer: "hrms" })
    c.flush()
    const sent = b.posts[0]
    expect(sent.anon).toBe(false)
    expect(sent.consent).toBe(true)
    expect(sent.v).toBeTruthy()
    expect(sent.s).toBeTruthy()
    const id = sent.events[0].id
    expect(b.fbq).toHaveBeenCalledWith("track", "Lead", { offer: "hrms", content_name: "hrms", content_category: "lead" }, { eventID: id })
    expect(b.gtag).toHaveBeenCalledWith("event", "lead", { offer: "hrms" })
    c.stopTracker()
  })

  it("uses trackCustom for our own events and does not send ordinary clicks to Meta", async () => {
    const b = browser({ consent: false })
    const c = await load()
    await c.startTracker()
    c.track("intake_step", { step: 3 })
    c.track("click", { name: "x" })
    expect(b.fbq).toHaveBeenCalledTimes(1)
    expect(b.fbq.mock.calls[0].slice(0, 3)).toEqual(["trackCustom", "IntakeStep", { step: 3 }])
    c.stopTracker()
  })

  it("does not send page views to GA a second time (a component already does)", async () => {
    const b = browser({ consent: false })
    const c = await load()
    await c.startTracker()
    c.track("page_view")
    expect(b.fbq).toHaveBeenCalledWith("track", "PageView", {}, expect.any(Object))
    expect(b.gtag).not.toHaveBeenCalled()
    c.stopTracker()
  })

  it("keeps the same visitor, and the same session until 30 minutes pass", async () => {
    const b = browser({ consent: false })
    const c = await load()
    await c.startTracker()
    c.track("click")
    c.flush()
    vi.setSystemTime(Date.now() + 10 * 60_000)
    c.track("click")
    c.flush()
    vi.setSystemTime(Date.now() + 31 * 60_000)
    c.track("click")
    c.flush()
    const [a, same, later] = b.posts
    expect(same.s).toBe(a.s)
    expect(later.s).not.toBe(a.s)
    expect(new Set([a.v, same.v, later.v]).size).toBe(1)
    c.stopTracker()
  })

  it("ignores admin, portal and legacy pages", async () => {
    const b = browser({ consent: false })
    const c = await load()
    await c.startTracker()
    c.track("click", {}, "/admin/crm")
    c.track("click", {}, "/portal/login")
    c.flush()
    expect(b.posts).toHaveLength(0)
    c.stopTracker()
  })
})

describe("where consent is needed", () => {
  it("until the visitor agrees: page views only, no ids, nothing to Meta, and the banner is asked for", async () => {
    const b = browser({ consent: true })
    const c = await load()
    const asked = vi.fn()
    c.onConsentNeeded(asked)
    await c.startTracker()
    expect(c.getMode()).toBe("anon")
    expect(asked).toHaveBeenCalledOnce()
    c.track("click", { name: "x" })
    c.track("page_view")
    c.flush()
    expect(b.posts[0]).toMatchObject({ anon: true, consent: false })
    expect(b.posts[0].v).toBeUndefined()
    expect(b.posts[0].s).toBeUndefined()
    expect(b.posts[0].events.map((e) => e.t)).toEqual(["page_view"])
    expect(b.fbq).not.toHaveBeenCalled()
    c.stopTracker()
  })

  it("agreeing switches to full tracking and records where the visitor is now", async () => {
    const b = browser({ consent: true })
    const c = await load()
    await c.startTracker()
    c.setCurrentPath("/for/hrms/in")
    c.setConsent(true)
    expect(c.getMode()).toBe("full")
    expect(b.store.get("trk_consent")).toBe("granted")
    expect(b.posts.at(-1)?.events.map((e) => e.t)).toContain("page_view")
    expect(b.posts.at(-1)).toMatchObject({ anon: false, consent: true })
    expect(b.fbq).toHaveBeenCalledWith("track", "PageView", {}, expect.any(Object))
    c.stopTracker()
  })

  it("declining removes any remembered email and drops everything but page views", async () => {
    const b = browser({ consent: true, stored: { trk_em: "f".repeat(64) } })
    const c = await load()
    await c.startTracker()
    c.setConsent(false)
    expect(b.store.has("trk_em")).toBe(false)
    expect(b.store.get("trk_consent")).toBe("denied")
    c.track("lead", {})
    expect(b.fbq).not.toHaveBeenCalled()
    c.stopTracker()
  })

  it("an earlier answer is remembered: no question, no config call", async () => {
    const b = browser({ consent: true, stored: { trk_consent: "granted" } })
    const c = await load()
    const asked = vi.fn()
    c.onConsentNeeded(asked)
    await c.startTracker()
    expect(c.getMode()).toBe("full")
    expect(asked).not.toHaveBeenCalled()
    expect(b.posts).toHaveLength(0)
    c.stopTracker()
  })

  it("if the config cannot be fetched it asks, rather than tracking someone who may be in Europe", async () => {
    browser({ consent: "fail" })
    const c = await load()
    const asked = vi.fn()
    c.onConsentNeeded(asked)
    await c.startTracker()
    expect(c.getMode()).toBe("anon")
    expect(asked).toHaveBeenCalled()
    c.stopTracker()
  })
})

describe("before the answer is known", () => {
  it("holds events, then releases them in the right mode, firing the Pixel once each", async () => {
    let answer!: (v: boolean) => void
    const b = browser({ consent: new Promise<boolean>((r) => (answer = r)) })
    const c = await load()
    const started = c.startTracker()
    c.track("page_view")
    c.track("click", { name: "x" })
    c.flush()
    expect(c.getMode()).toBe("pending")
    expect(b.posts).toHaveLength(0)
    answer(false)
    await started
    expect(c.getMode()).toBe("full")
    expect(b.posts[0].events.map((e) => e.t)).toEqual(["page_view", "click"])
    expect(b.fbq).toHaveBeenCalledTimes(1)
    c.stopTracker()
  })

  it("releases only page views when the answer turns out to be 'ask first'", async () => {
    let answer!: (v: boolean) => void
    const b = browser({ consent: new Promise<boolean>((r) => (answer = r)) })
    const c = await load()
    const started = c.startTracker()
    c.track("page_view")
    c.track("click", { name: "x" })
    answer(true)
    await started
    expect(b.posts[0].events.map((e) => e.t)).toEqual(["page_view"])
    expect(b.fbq).not.toHaveBeenCalled()
    c.stopTracker()
  })
})

describe("rememberEmail", () => {
  it("stores only a SHA-256 hash, never the address", async () => {
    const b = browser({ consent: false })
    const c = await load()
    await c.rememberEmail("  Ada@Example.com ")
    const hash = b.store.get("trk_em")!
    expect(hash).toMatch(/^[a-f0-9]{64}$/)
    expect(JSON.stringify([...b.store.values()])).not.toContain("example.com")
    await c.rememberEmail("ada@example.com")
    expect(b.store.get("trk_em")).toBe(hash)
  })
})
