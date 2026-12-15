import { NextResponse } from "next/server"

import { llmConfigured } from "@/lib/ai/llm"
import { sanitizeErrorMessage } from "@/lib/api-response"
import { cronAuthorized } from "@/lib/cron-auth"
import { runReplayAnalysis } from "@/lib/track/replay-summary"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 120

/**
 * Every 5 minutes: work out what each finished recording shows (dead clicks, rage clicks, why the visitor left) and store it
 * in trk_replay_summary, then, when an LLM is configured, write a few plain-English notes. 25 recordings a run by default.
 * `?limit=` raises the batch for a one-off backfill; `?notes=off` skips the notes.
 */
export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  try {
    const url = new URL(request.url)
    const limit = Math.min(500, Math.max(1, Number(url.searchParams.get("limit")) || 25))
    const run = await runReplayAnalysis(limit, url.searchParams.get("notes") !== "off" && llmConfigured())
    return NextResponse.json({ ok: run.failed === 0, ...run })
  } catch (err) {
    return NextResponse.json({ error: sanitizeErrorMessage(err) }, { status: 500 })
  }
}
