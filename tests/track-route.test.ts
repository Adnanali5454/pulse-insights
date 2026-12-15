import { beforeEach, describe, expect, it, vi } from "vitest"

const db = vi.hoisted(() => {
  const sql: any = vi.fn(async () => [])
  sql.query = vi.fn(async () => [])
  return sql
})
const jar = vi.hoisted(() => ({ cookies: {} as Record<string, string> }))
const capi = vi.hoisted(() => ({ send: vi.fn(async (_e: Record<string, unknown>) => true) }))
vi.mock("@/lib/db", () => ({ sql: db }))
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (k: string) => (jar.cookies[k] ? { value: jar.cookies[k] } : undefined) }) }))
vi.mock("@/lib/meta/capi", () => ({ sendCapiEvent: capi.send }))

import { POST } from "@/app/api/t/route"
import { GET as config } from "@/app/api/t/config/route"

const HUMAN = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1"
let n = 0
const post = (body: unknown, headers: Record<string, string> = {}) =>
  POST(new Request("http://x/api/t", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers: { "user-agent": HUMAN, "cf-connecting-ip": `9.9.${Math.floor(++n / 250)}.${n % 250}`, ...headers } }))
const batch = (over: Record<string, unknown> = {}) => ({ v: "visitor-aaaaaaaa", s: "session-bbbbbbbb", consent: true, ctx: { utm_campaign: "hrms-in-a2", fbp: "fb.1.2.3" }, events: [{ t: "page_view", ts: Date.now(), path: "/for/hrms/in", id: "evt-aaaaaaaa" }], ...over })

beforeEach(() => {
  db.mockClear()
  db.query.mockClear()
  capi.send.mockClear()
  jar.cookies = {}
})

describe("POST /api/t", () => {
  it("stores the session and the events and answers 204", async () => {
    const res = await post(batch())
    expect(res.status).toBe(204)
    expect(db).toHaveBeenCalledTimes(1) // the session upsert
    expect(db.query).toHaveBeenCalledTimes(1) // the events
    const params = db.query.mock.calls[0][1]
    expect(params[0]).toBe("session-bbbbbbbb")
    expect(params[3]).toEqual(["page_view"])
  })

  it("marks the session converted when a lead arrives", async () => {
    await post(batch({ events: [{ t: "lead", ts: Date.now(), path: "/for/hrms/in/thanks" }] }))
    const values = db.mock.calls[0].slice(1)
    expect(values).toContain(true)
  })

  it("stores nothing for a bot", async () => {
    const res = await post(batch(), { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" })
    expect(res.status).toBe(204)
    expect(db).not.toHaveBeenCalled()
    expect(db.query).not.toHaveBeenCalled()
  })

  it("stores nothing for a signed-in admin", async () => {
    jar.cookies = { "admin_session": "abc" }
    expect((await post(batch())).status).toBe(204)
    expect(db.query).not.toHaveBeenCalled()
  })

  it("rejects bad JSON, bad batches and huge bodies", async () => {
    expect((await post("{not json")).status).toBe(400)
    expect((await post({ events: [] })).status).toBe(400)
    expect((await post("x".repeat(70_000))).status).toBe(413)
  })

  it("an anonymous batch writes events under 'anon' with no session row", async () => {
    await post({ anon: true, consent: false, events: [{ t: "page_view", ts: Date.now(), path: "/" }, { t: "click", ts: Date.now(), path: "/" }] })
    expect(db).not.toHaveBeenCalled()
    const params = db.query.mock.calls[0][1]
    expect(params[0]).toBe("anon")
    expect(params[1]).toBeNull()
    expect(params[3]).toEqual(["page_view"])
    expect(capi.send).not.toHaveBeenCalled()
  })

  it("forwards only Meta-eligible events, and only with consent", async () => {
    await post(batch({ events: [{ t: "page_view", ts: Date.now(), path: "/", id: "evt-1aaaaaaa" }, { t: "click", ts: Date.now(), path: "/" }, { t: "lead", ts: Date.now(), path: "/t", id: "evt-2aaaaaaa" }] }))
    expect(capi.send.mock.calls.map((c) => c[0].type)).toEqual(["page_view", "lead"])
    expect(capi.send.mock.calls[1][0]).toMatchObject({ eventId: "evt-2aaaaaaa", fbp: "fb.1.2.3" })
    capi.send.mockClear()
    await post(batch({ consent: false }))
    expect(capi.send).not.toHaveBeenCalled()
  })

  it("still answers 204 when the database is down", async () => {
    db.mockRejectedValueOnce(new Error("db down"))
    expect((await post(batch())).status).toBe(204)
    expect(capi.send).not.toHaveBeenCalled()
  })

  it("rate limits one address after 600 posts a minute, which is far above a shared mobile address", async () => {
    const h = { "cf-connecting-ip": "7.7.7.7" }
    let last = 204
    for (let i = 0; i < 600; i++) expect((await post(batch(), h)).status).toBe(204)
    last = (await post(batch(), h)).status
    expect(last).toBe(429)
  })
})

describe("GET /api/t/config", () => {
  const get = (country?: string) => config(new Request("http://x/api/t/config", { headers: country ? { "cf-ipcountry": country } : {} }))
  it("asks Europeans, not Indians, and is never cached", async () => {
    const de = await get("DE")
    expect(await de.json()).toEqual({ consent: true })
    expect(de.headers.get("cache-control")).toBe("private, no-store")
    expect(await (await get("IN")).json()).toEqual({ consent: false })
    expect(await (await get()).json()).toEqual({ consent: true })
  })
  it("hands back the visitor id from the server-set cookie, when it is a real id", async () => {
    jar.cookies = { trk_vid: "visitor-aaaaaaaa" }
    expect((await (await get("IN")).json()).vid).toBe("visitor-aaaaaaaa")
    jar.cookies = { trk_vid: "bad id!" }
    expect((await (await get("IN")).json()).vid).toBeUndefined()
  })
})

describe("visitors and sites", () => {
  it("files every event under the site the request came to", async () => {
    await post(batch(), { host: "docs.example.com" })
    expect(db.query.mock.calls[0][1][6]).toBe("docs")
    db.query.mockClear()
    await post(batch(), { host: "example.com" })
    expect(db.query.mock.calls[0][1][6]).toBe("main")
  })

  it("writes the visitor row only when the session is new", async () => {
    db.mockResolvedValueOnce([{ inserted: true }])
    await post(batch())
    expect(db).toHaveBeenCalledTimes(2) // session upsert + visitor row
    db.mockClear()
    db.mockResolvedValueOnce([{ inserted: false }])
    await post(batch())
    expect(db).toHaveBeenCalledTimes(1) // session upsert only
  })

  it("sets the visitor cookie only for a consenting, identified visitor", async () => {
    const ok = await post(batch())
    expect(ok.cookies.get("trk_vid")?.value).toBe("visitor-aaaaaaaa")
    expect((await post(batch({ consent: false }))).cookies.get("trk_vid")).toBeUndefined()
    expect((await post({ anon: true, consent: false, events: [{ t: "page_view", ts: Date.now(), path: "/" }] })).cookies.get("trk_vid")).toBeUndefined()
  })

  it("sends Meta the address of the site the visit was on", async () => {
    await post(batch(), { host: "docs.example.com" })
    expect(String(capi.send.mock.calls[0][0].url)).toMatch(/^https:\/\/docs\.example\.com\//)
    capi.send.mockClear()
    await post(batch(), { host: "example.com" })
    expect(String(capi.send.mock.calls[0][0].url)).not.toMatch(/docs\.example/)
  })

  it("links two visitor ids when the batch carries a valid token, and ignores a forged one", async () => {
    process.env.CRON_SECRET = "route-test-secret"
    const { signLink } = await import("@/lib/track/visitor")
    db.mockResolvedValue([{ inserted: false, canonical: "visitor-first0001" }])
    await post(batch({ ctx: { link: signLink("visitor-first0001", "route-test-secret") } }))
    const linkedCalls = db.mock.calls.length
    expect(linkedCalls).toBeGreaterThan(1)
    db.mockClear()
    await post(batch({ ctx: { link: signLink("visitor-first0001", "another-secret") } }))
    expect(db.mock.calls.length).toBe(1) // only the session upsert
    db.mockReset()
    db.mockImplementation(async () => [])
  })
})
