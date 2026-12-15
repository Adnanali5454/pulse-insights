import { describe, expect, it } from "vitest"

import { DEAD_CLICK_WINDOW_MS, EXIT_LABEL, NAVIGATION_GRACE_MS, analyzeReplay, headlineOf, seconds } from "@/lib/track/replay-analysis"

// ─── A tiny builder for rrweb event streams ─────────────────────────────────

const T0 = 1_700_000_000_000
type Ev = Record<string, unknown>

const el = (id: number, tagName: string, attributes: Record<string, unknown> = {}, childNodes: unknown[] = []) => ({ id, type: 2, tagName, attributes, childNodes })
const text = (id: number, textContent: string) => ({ id, type: 3, textContent })

/** html (2) > head (3), body (4) > [ button "Book a call" (id 10, span 12), img (id 20), p "Hello" (id 30), a href (id 40) "Pricing", input (id 50), div card (id 60) ] */
function page(extra: unknown[] = []): Ev[] {
  const body = el(4, "body", {}, [
    el(10, "button", {}, [el(12, "span", {}, [text(11, "Book a call")])]),
    el(20, "img", { alt: "Dashboard" }),
    el(30, "p", {}, [text(31, "Hello there")]),
    el(40, "a", { href: "/pricing" }, [text(41, "Pricing")]),
    el(50, "input", { type: "email", placeholder: "you@example.com" }),
    el(60, "div", { class: "card" }, [el(61, "span", {}, [text(62, "A card")])]),
    ...extra,
  ])
  return [
    { type: 4, timestamp: T0, data: { href: "https://example.com/", width: 1280, height: 800 } },
    { type: 2, timestamp: T0, data: { node: { id: 1, type: 0, childNodes: [el(2, "html", {}, [el(3, "head"), body])] }, initialOffset: { top: 0, left: 0 } } },
  ]
}

const at = (ms: number) => T0 + ms
const click = (ms: number, id: number, x = 100, y = 100): Ev => ({ type: 3, timestamp: at(ms), data: { source: 2, type: 2, id, x, y } })
const scroll = (ms: number, y: number): Ev => ({ type: 3, timestamp: at(ms), data: { source: 3, id: 1, x: 0, y } })
const input = (ms: number, id = 50): Ev => ({ type: 3, timestamp: at(ms), data: { source: 5, id, text: "***", isChecked: false } })
const move = (ms: number): Ev => ({ type: 3, timestamp: at(ms), data: { source: 1, positions: [{ x: 1, y: 1, id: 1, timeOffset: 0 }] } })
const addNode = (ms: number): Ev => ({ type: 3, timestamp: at(ms), data: { source: 0, texts: [], attributes: [], removes: [], adds: [{ parentId: 4, nextId: null, node: el(900, "div", {}, [text(901, "Modal")]) }] } })
const attrMutation = (ms: number, id: number, attributes: Record<string, unknown>): Ev => ({ type: 3, timestamp: at(ms), data: { source: 0, texts: [], removes: [], adds: [], attributes: [{ id, attributes }] } })
const hb = (ms: number, sy = 0, dh = 4000, vh = 800): Ev => ({ type: 5, timestamp: at(ms), data: { tag: "hb", payload: { t: ms, sy, dh, vh } } })
const exitEv = (ms: number, sy = 0, dh = 4000, vh = 800): Ev => ({ type: 5, timestamp: at(ms), data: { tag: "exit", payload: { t: ms, sy, dh, vh } } })

const run = (more: Ev[], ctx = {}) => analyzeReplay([...page(), ...more], ctx)

describe("a recording with nothing in it", () => {
  it("is empty, with no facts and no crash", () => {
    const f = analyzeReplay([])
    expect(f.exit).toBe("empty")
    expect(f.headline).toBe("Nothing was recorded")
    expect(f.hadSnapshot).toBe(false)
  })
  it("ignores things that are not events (null, strings, missing times)", () => {
    const f = analyzeReplay([null, "x", 4, { type: 3 }, { timestamp: 1 }, ...page()] as unknown[])
    expect(f.hadSnapshot).toBe(true)
    expect(f.exit).toBe("bounced")
  })
  it("tolerates a non-array", () => {
    expect(analyzeReplay(undefined as unknown as unknown[]).exit).toBe("empty")
  })
})

describe("a bounce: the page and nothing else", () => {
  it("is a bounce at 0 seconds when the recorder said nothing about the stay", () => {
    const f = run([])
    expect(f.exit).toBe("bounced")
    expect(f.durationMs).toBe(0)
    expect(f.headline).toBe("Left after 0s without touching the page")
  })
  it("reports the real time on the page from the heartbeat and exit marker", () => {
    const f = run([hb(5000), hb(10_000), exitEv(12_400)])
    expect(f.durationMs).toBe(12_400)
    expect(f.exit).toBe("bounced")
    expect(f.headline).toBe("Left after 12s without touching the page")
  })
  it("reads the page address from the meta event", () => {
    expect(run([]).href).toBe("https://example.com/")
  })
})

describe("dead clicks", () => {
  it("flags a click on a button that nothing answers", () => {
    const f = run([click(1000, 10), move(9000), scroll(20_000, 0)])
    expect(f.deadClicks).toHaveLength(1)
    expect(f.deadClicks[0]).toMatchObject({ at: 1000, kind: "no_response", target: 'button "Book a call"' })
  })
  it("names the clickable ancestor, not the text inside it", () => {
    const f = run([click(1000, 12), move(9000), scroll(20_000, 0)]) // the span inside the button
    expect(f.deadClicks[0]?.target).toBe('button "Book a call"')
  })
  it("does not flag a click the page answers with something new on screen", () => {
    expect(run([click(1000, 10), addNode(1200), move(9000), scroll(20_000, 0)]).deadClicks).toEqual([])
  })
  it("does not flag a click answered by a menu attribute flipping", () => {
    expect(run([click(1000, 10), attrMutation(1100, 10, { "aria-expanded": "true" }), move(9000), scroll(20_000, 0)]).deadClicks).toEqual([])
  })
  it("does not count smooth-scroll class toggles on html or body as an answer", () => {
    const f = run([click(1000, 10), attrMutation(1100, 2, { class: "lenis lenis-scrolling" }), attrMutation(1200, 4, { class: "x" }), move(9000), scroll(20_000, 0)])
    expect(f.deadClicks).toHaveLength(1)
  })
  it("does not count an animation's style changes as an answer", () => {
    expect(run([click(1000, 10), attrMutation(1100, 20, { style: "opacity: 0.5" }), move(9000), scroll(20_000, 0)]).deadClicks).toHaveLength(1)
  })
  it("does not flag a click that scrolls, focuses a field, or types", () => {
    expect(run([click(1000, 10), scroll(1200, 300), move(9000), scroll(20_000, 0)]).deadClicks).toEqual([])
    expect(run([click(1000, 50), { type: 3, timestamp: at(1100), data: { source: 2, type: 5, id: 50 } }, move(9000), scroll(20_000, 0)]).deadClicks).toEqual([])
    expect(run([click(1000, 50), input(1300), move(9000), scroll(20_000, 0)]).deadClicks).toEqual([])
  })
  it("answers only inside the window: a change after it is too late", () => {
    const f = run([click(1000, 10), addNode(1000 + DEAD_CLICK_WINDOW_MS + 50), move(9000), scroll(20_000, 0)])
    expect(f.deadClicks).toHaveLength(1)
  })
  it("treats a visit that ends right after a click as a link being followed", () => {
    const f = run([click(1000, 40), exitEv(1000 + NAVIGATION_GRACE_MS - 100)])
    expect(f.deadClicks).toEqual([])
  })
  it("flags a click on a picture as one that is not clickable", () => {
    const f = run([click(1000, 20), move(9000), scroll(20_000, 0)])
    expect(f.deadClicks[0]).toMatchObject({ kind: "unclickable", target: 'img "Dashboard"' })
  })
  it("flags a click on a card", () => {
    expect(run([click(1000, 60), move(9000), scroll(20_000, 0)]).deadClicks[0]?.kind).toBe("unclickable")
  })
  it("leaves clicks on plain text alone: people click while reading", () => {
    expect(run([click(1000, 30), move(9000), scroll(20_000, 0)]).deadClicks).toEqual([])
  })
  it("leaves clicks on elements the page no longer has alone", () => {
    expect(run([click(1000, 99999), move(9000), scroll(20_000, 0)]).deadClicks).toEqual([])
  })
  it("finds elements added after the snapshot", () => {
    const f = run([addNode(500), click(3000, 900), move(9000), scroll(20_000, 0)])
    expect(f.deadClicks[0]?.target).toBe('div "Modal"')
  })
  it("does not flag a click on a field: it took focus on the press, before the click was recorded", () => {
    expect(run([click(1000, 50), move(9000), scroll(20_000, 0)]).deadClicks).toEqual([])
  })
  it("does not flag a link that leaves this page unchanged: a new tab, mail, phone, download", () => {
    const f = analyzeReplay([
      ...page([
        el(70, "a", { href: "https://x.test/", target: "_blank" }, [text(71, "Open meeting link")]),
        el(72, "a", { href: "mailto:hi@x.test" }, [text(73, "Email")]),
        el(74, "a", { href: "tel:+10000000" }, [text(75, "Call")]),
        el(76, "a", { href: "/cv.pdf", download: "" }, [text(77, "CV")]),
      ]),
      click(1000, 70), click(3000, 72), click(5000, 74), click(7000, 76), move(30_000),
    ])
    expect(f.deadClicks).toEqual([])
  })
  it("still flags an ordinary link that nothing answers while the visit carries on", () => {
    expect(run([click(1000, 40), move(30_000)]).deadClicks[0]).toMatchObject({ kind: "no_response", target: 'a "Pricing"' })
  })
  it("never puts a typed value in a label: an input is named by its type only", () => {
    const f = run([click(1000, 51), move(9000), scroll(20_000, 0)])
    expect(JSON.stringify(f)).not.toContain("you@example.com")
    expect(JSON.stringify(f)).not.toContain("***")
  })
})

describe("where on the page a click was", () => {
  it("gives how far across the page and how far down it, scroll included", () => {
    const f = run([scroll(500, 600), click(1000, 10, 320, 150), move(9000), scroll(20_000, 600)])
    expect(f.deadClicks[0]).toMatchObject({ x: 320, y: 150, px: 25, py: 750 }) // 320 of 1280 wide; 150 down in a window scrolled 600
  })
  it("follows the window being resized", () => {
    const f = run([{ type: 3, timestamp: at(200), data: { source: 4, width: 640, height: 800 } }, click(1000, 10, 320, 50), move(9000), scroll(20_000, 0)])
    expect(f.deadClicks[0].px).toBe(50)
  })
  it("ignores the scrolling of a panel inside the page", () => {
    const panel: Ev = { type: 3, timestamp: at(500), data: { source: 3, id: 77, x: 0, y: 900 } }
    const f = run([panel, click(1000, 10, 100, 100), move(9000), scroll(20_000, 0)])
    expect(f.deadClicks[0].py).toBe(100)
  })
  it("never leaves the 0 to 100 range", () => {
    expect(run([click(1000, 10, 99_999, 10), move(9000), scroll(20_000, 0)]).deadClicks[0].px).toBe(100)
  })
})

describe("rage clicks", () => {
  const burst = (n: number, id: number, x = 200, y = 200) => Array.from({ length: n }, (_v, k) => click(1000 + k * 200, id, x + k, y))
  it("reports three quick clicks in one place as one burst", () => {
    const f = run([...burst(3, 10), move(9000), scroll(20_000, 0)])
    expect(f.rageClicks).toHaveLength(1)
    expect(f.rageClicks[0]).toMatchObject({ at: 1000, count: 3, target: 'button "Book a call"' })
  })
  it("counts a longer burst as one, with its full size", () => {
    const f = run([...burst(6, 10), move(9000), scroll(20_000, 0)])
    expect(f.rageClicks).toHaveLength(1)
    expect(f.rageClicks[0].count).toBe(6) // clicks 200 ms apart: all six fall inside the 1000 ms window
  })
  it("does not report two clicks, or three clicks spread over seconds", () => {
    expect(run([...burst(2, 10), move(9000), scroll(20_000, 0)]).rageClicks).toEqual([])
    expect(run([click(1000, 10), click(3000, 10), click(5000, 10), move(9000), scroll(20_000, 0)]).rageClicks).toEqual([])
  })
  it("does not report three quick clicks in different places", () => {
    expect(run([click(1000, 10, 0, 0), click(1200, 10, 400, 400), click(1400, 10, 800, 100), move(9000), scroll(20_000, 0)]).rageClicks).toEqual([])
  })
  it("reports two separate bursts", () => {
    const f = run([...burst(3, 10), ...Array.from({ length: 3 }, (_v, k) => click(8000 + k * 100, 20, 600, 600)), move(15_000), scroll(30_000, 0)])
    expect(f.rageClicks).toHaveLength(2)
  })
})

describe("scrolling and time", () => {
  it("works out how far down the page they got from the heartbeat's page height", () => {
    const f = run([scroll(2000, 1800), hb(5000, 1800, 4000, 800)])
    expect(f.maxScrollY).toBe(1800)
    expect(f.docHeight).toBe(4000)
    expect(f.maxScrollPct).toBe(65) // (1800 + 800) / 4000
  })
  it("has no scroll percentage without a page height", () => {
    const f = run([scroll(2000, 500)])
    expect(f.maxScrollPct).toBeNull()
  })
  it("caps the percentage at 100", () => {
    expect(run([scroll(2000, 9000), hb(5000, 9000, 4000, 800)]).maxScrollPct).toBe(100)
  })
  it("counts only gaps under the idle limit as time spent", () => {
    const f = run([move(1000), move(2000), move(3000), move(30_000), move(31_000)])
    expect(f.activeMs).toBe(3000) // 1s + 1s + 1s, the 27s gap left out; then 1s: 4 gaps, but 27s is idle
    expect(f.durationMs).toBe(31_000)
    expect(f.idleMs).toBe(31_000 - f.activeMs)
  })
  it("copes with events that arrive out of order", () => {
    const a = run([move(3000), move(1000), move(2000)])
    const b = run([move(1000), move(2000), move(3000)])
    expect(a.durationMs).toBe(b.durationMs)
    expect(a.activeMs).toBe(b.activeMs)
  })
})

describe("forms", () => {
  it("counts the fields touched without reading what was typed", () => {
    const f = run([input(1000, 50), input(1500, 50), input(2000, 51), move(9000)])
    expect(f.fieldsTouched).toBe(2)
    expect(f.exit).toBe("form_abandoned")
    expect(f.headline).toBe("Started filling in 2 fields, then left after 9s without finishing")
  })
  it("adds a moment for where the form was started", () => {
    expect(run([input(4000), move(9000)]).moments.find((m) => m.kind === "form")).toMatchObject({ at: 4000 })
  })
})

describe("why they left", () => {
  it("converted wins over everything", () => {
    expect(run([input(1000), ...[click(2000, 10), click(2100, 10), click(2200, 10)]], { converted: true }).exit).toBe("converted")
  })
  it("frustrated: a burst of clicks", () => {
    expect(run([click(5000, 10, 1, 1), click(5100, 10, 2, 1), click(5200, 10, 3, 1), move(20_000)]).exit).toBe("frustrated")
  })
  it("frustrated: two dead clicks on controls", () => {
    expect(run([click(1000, 10), click(5000, 40), move(30_000), scroll(31_000, 0)]).exit).toBe("frustrated")
  })
  it("frustrated: a dead click in the last seconds", () => {
    expect(run([click(20_000, 10), move(30_000)]).exit).toBe("frustrated")
  })
  it("not frustrated by one dead click on a picture long before leaving", () => {
    expect(run([click(1000, 20), scroll(5000, 500), move(60_000)]).exit).not.toBe("frustrated")
  })
  it("read through: scrolled most of the page", () => {
    const f = run([scroll(3000, 3000), hb(30_000, 3000, 4000, 800)])
    expect(f.exit).toBe("read_through")
    expect(f.headline).toBe("Scrolled 95% of the page over 30s, then left")
  })
  it("left early: a few seconds and some interaction", () => {
    const f = run([scroll(1000, 100), exitEv(4000, 100, 4000, 800)])
    expect(f.exit).toBe("left_early")
  })
  it("skimmed: stayed a while, scrolled little", () => {
    const f = run([scroll(3000, 400), hb(40_000, 400, 4000, 800)])
    expect(f.exit).toBe("skimmed")
    expect(f.headline).toBe("Skimmed 30% of the page over 40s, then left")
  })
  it("skimmed without a page height still reads well", () => {
    expect(run([scroll(3000, 400), move(40_000)]).headline).toBe("Skimmed for 40s, then left")
  })
  it("every reason has a label", () => {
    for (const k of ["converted", "form_abandoned", "frustrated", "bounced", "read_through", "left_early", "skimmed", "empty"] as const) expect(EXIT_LABEL[k]).toBeTruthy()
  })
})

describe("moments, in order, for the timeline", () => {
  it("lists dead clicks, a form start and the exit in time order", () => {
    const f = run([input(6000), click(1000, 10), move(9000), scroll(20_000, 0)])
    expect(f.moments.map((m) => m.kind)).toEqual(["dead", "form", "exit"])
    expect(f.moments.map((m) => m.at)).toEqual([...f.moments.map((m) => m.at)].sort((a, b) => a - b))
  })
  it("stays short on a recording full of dead clicks", () => {
    const many = Array.from({ length: 60 }, (_v, k) => click(1000 + k * 5000, 10))
    expect(run([...many, move(400_000)]).moments.length).toBeLessThanOrEqual(24)
  })
})

describe("big recordings", () => {
  it("handles a recording of tens of thousands of events quickly", () => {
    const many: Ev[] = []
    for (let i = 0; i < 40_000; i++) many.push(attrMutation(i * 2, 3, { class: "lenis-scrolling" }))
    for (let i = 0; i < 40; i++) many.push(click(i * 1500, 10))
    const t = Date.now()
    const f = run(many)
    expect(Date.now() - t).toBeLessThan(1500)
    expect(f.clicks).toBe(40)
  })
})

describe("plain words", () => {
  it("formats seconds and minutes", () => {
    expect(seconds(0)).toBe("0s")
    expect(seconds(59_400)).toBe("59s")
    expect(seconds(61_000)).toBe("1m 1s")
    expect(seconds(600_000)).toBe("10m 0s")
  })
  it("says the same thing for the same facts", () => {
    const f = run([move(9000)])
    expect(headlineOf(f)).toBe(f.headline)
  })
  it("names the control the visitor got stuck on", () => {
    const f = run([click(1000, 10), click(1100, 10), click(1200, 10), move(20_000)])
    expect(f.headline).toBe('Got stuck on button "Book a call" and left after 20s')
  })
})
