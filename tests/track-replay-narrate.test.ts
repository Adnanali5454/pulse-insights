import { describe, expect, it } from "vitest"

import { analyzeReplay } from "@/lib/track/replay-analysis"
import { NARRATE_SYSTEM, cleanNarration, narrationFacts } from "@/lib/track/replay-narrate"
import { worthNarrating } from "@/lib/track/replay-summary"

const T0 = 1_700_000_000_000
const page = [
  { type: 4, timestamp: T0, data: { href: "https://x.test/", width: 1280, height: 800 } },
  { type: 2, timestamp: T0, data: { node: { id: 1, type: 0, childNodes: [{ id: 2, type: 2, tagName: "html", attributes: {}, childNodes: [{ id: 4, type: 2, tagName: "body", attributes: {}, childNodes: [{ id: 10, type: 2, tagName: "button", attributes: {}, childNodes: [{ id: 11, type: 3, textContent: "Book a call" }] }] }] }] } } },
]
const clickAt = (ms: number) => ({ type: 3, timestamp: T0 + ms, data: { source: 2, type: 2, id: 10, x: 5, y: 5 } })
const beat = (ms: number) => ({ type: 5, timestamp: T0 + ms, data: { tag: "exit", payload: { t: ms, sy: 0, dh: 4000, vh: 800 } } })
const facts = analyzeReplay([...page, clickAt(1000), clickAt(1200), clickAt(1400), beat(25_000)])
const prompt = narrationFacts(facts, "/for/crm/india")

describe("what the model is told", () => {
  it("is the facts, with the times written the way the note should repeat them", () => {
    expect(prompt).toContain("Page: /for/crm/india")
    expect(prompt).toContain("Time on the page: 25s")
    expect(prompt).toContain('Burst of 3 clicks at 1s on button "Book a call"')
    expect(prompt).toContain("Clicks: 3")
  })
  it("tells the model not to guess", () => {
    expect(NARRATE_SYSTEM).toMatch(/do not guess/i)
    expect(NARRATE_SYSTEM).toMatch(/do not invent/i)
  })
  it("never carries anything a visitor typed", () => {
    expect(prompt).not.toMatch(/@|\*\*\*/)
  })
})

describe("the guard on what the model writes", () => {
  it("keeps a short note that uses only the facts' numbers", () => {
    const note = "The visitor stayed 25s and clicked Book a call 3 times in a row, and nothing seemed to happen."
    expect(cleanNarration(note, prompt)).toBe(note)
  })
  it("throws away a note with a number the facts did not contain", () => {
    expect(cleanNarration("The visitor stayed 90s and clicked the button 3 times in a row on the page.", prompt)).toBeNull()
  })
  it("throws away a note that is too short, too long, or a list", () => {
    expect(cleanNarration("Left.", prompt)).toBeNull()
    expect(cleanNarration("x ".repeat(400), prompt)).toBeNull()
    expect(cleanNarration("- stayed 25s\n- clicked 3 times on the button", prompt)).toBeNull()
  })
  it("strips quotes and a thinking block", () => {
    expect(cleanNarration('<think>hm</think>"The visitor stayed 25s and clicked 3 times on the button."', prompt)).toBe("The visitor stayed 25s and clicked 3 times on the button.")
  })
  it("collapses whitespace into one line", () => {
    expect(cleanNarration("The visitor stayed 25s\nand clicked 3 times on the button.", prompt)).toBe("The visitor stayed 25s and clicked 3 times on the button.")
  })
})

describe("which recordings get a note", () => {
  it("skips a bounce and writes one for a visit with clicks", () => {
    expect(worthNarrating(analyzeReplay(page))).toBe(false)
    expect(worthNarrating(facts)).toBe(true)
  })
  it("writes one for a long quiet visit", () => {
    expect(worthNarrating(analyzeReplay([...page, beat(40_000)]))).toBe(true)
  })
})
