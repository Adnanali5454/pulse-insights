/**
 * The plain-English line under a replay. The rules in replay-analysis.ts decide what happened; the model only puts it into
 * a sentence or two, and what it writes is thrown away unless it holds nothing the facts did not. Pure (the model call is
 * passed in by the caller), so the prompt and the guard are tested without one.
 */
import { EXIT_LABEL, seconds, type ReplayFacts } from "@/lib/track/replay-analysis"

export const NARRATE_SYSTEM = `You write one short note for a website owner about a single visit, from the facts you are given and nothing else.
Rules: at most two sentences and 300 characters. Plain words. Say what the visitor did and where it stopped. Do not guess why, do not guess feelings, do not suggest fixes, do not invent anything that is not in the facts. Use the numbers and times exactly as written in the facts. Do not use bullet points, quotes or the word "user"; say "the visitor".`

/** The facts as the model sees them: formatted the way the note should repeat them. */
export function narrationFacts(f: ReplayFacts, path: string): string {
  const lines = [
    `Page: ${path}`,
    `Time on the page: ${seconds(f.durationMs)}`,
    `How it ended: ${EXIT_LABEL[f.exit]}`,
    `Clicks: ${f.clicks}`,
    `Scroll events: ${f.scrolls}`,
    f.maxScrollPct !== null ? `Scrolled: ${f.maxScrollPct}% of the page` : "Scrolled: unknown",
    `Form fields touched: ${f.fieldsTouched}`,
  ]
  for (const d of f.deadClicks.slice(0, 5)) lines.push(`Click that did nothing at ${seconds(d.at)}: ${d.target}${d.kind === "unclickable" ? " (not clickable)" : ""}`)
  for (const r of f.rageClicks.slice(0, 3)) lines.push(`Burst of ${r.count} clicks at ${seconds(r.at)} on ${r.target}`)
  return lines.join("\n")
}

const NUMBER = /\d+(?:\.\d+)?/g

/**
 * The model's note, if it can be trusted: short, one block of plain text, and every number in it is a number the facts
 * contained. Anything else is null, and the page shows the rule-based headline alone.
 */
export function cleanNarration(raw: string, facts: string): string | null {
  const text = raw.replace(/<think>[\s\S]*?<\/think>/g, "").replace(/\s+/g, " ").trim().replace(/^["“']+|["”']+$/g, "")
  if (text.length < 20 || text.length > 360) return null
  if (/^\s*([-*•]|\d+[.)])\s/m.test(raw)) return null // a list, not a note
  const allowed = new Set(facts.match(NUMBER) ?? [])
  for (const n of text.match(NUMBER) ?? []) if (!allowed.has(n)) return null
  return text
}
