/**
 * Works out what each recording shows and keeps the answer in trk_replay_summary, so the admin list never reads the events.
 * Run by the replay-analysis cron every few minutes (a recording is analysed once it has been quiet for QUIET_MINUTES) and by
 * the one-off backfill. The rules are in replay-analysis.ts; the optional plain-English note is in replay-narrate.ts.
 */
import { callLLM } from "@/lib/ai/llm"
import { sql } from "@/lib/db"
import { initTrackingSchema } from "@/lib/track/schema"
import { analyzeReplay, type ReplayFacts } from "@/lib/track/replay-analysis"
import { NARRATE_SYSTEM, cleanNarration, narrationFacts } from "@/lib/track/replay-narrate"
import { REPLAY_RETENTION_DAYS } from "@/lib/track/replay"

/** Bump when the rules change: every recording is analysed again under the new rules. */
export const ANALYSIS_VERSION = 1
/** A recording that has had no new batch for this long is finished. */
export const QUIET_MINUTES = 10
/** Recordings analysed per run, one at a time: the biggest has tens of thousands of events. */
export const BATCH_SIZE = 25
/** Plain-English notes written per run, so the local model is never busy for long. */
export const NARRATE_PER_RUN = 5

interface Due { page_id: string }

/** Recordings that are finished and have no summary, an old one, or one made before their last batch arrived. */
export async function dueRecordings(limit: number = BATCH_SIZE): Promise<string[]> {
  const rows = (await sql`
    WITH g AS (
      SELECT page_id, MAX(ts) AS last_ts, COUNT(*)::int AS n FROM trk_replays GROUP BY page_id
    )
    SELECT g.page_id FROM g LEFT JOIN trk_replay_summary s ON s.page_id = g.page_id
     WHERE g.last_ts < NOW() - make_interval(mins => ${QUIET_MINUTES})
       AND (s.page_id IS NULL OR s.batches <> g.n OR s.version < ${ANALYSIS_VERSION})
     ORDER BY g.last_ts DESC
     LIMIT ${limit}`) as unknown as Due[]
  return rows.map((r) => r.page_id)
}

/** Analyses one recording and stores the result. Returns the facts, or null when the recording is gone. */
export async function analyzeRecording(pageId: string): Promise<ReplayFacts | null> {
  const parts = (await sql`
    SELECT r.events, r.session_id, r.site, r.path, r.ts, r.bytes, COALESCE(s.converted, FALSE) AS converted
      FROM trk_replays r LEFT JOIN trk_sessions s ON s.id = r.session_id
     WHERE r.page_id = ${pageId} ORDER BY r.seq`) as unknown as { events: unknown; session_id: string; site: string | null; path: string; ts: string; bytes: number; converted: boolean }[]
  if (!parts.length) return null
  const events = parts.flatMap((p) => (Array.isArray(p.events) ? (p.events as unknown[]) : []))
  const facts = analyzeReplay(events, { converted: parts.some((p) => p.converted) })
  const head = parts[0]
  const bytes = parts.reduce((n, p) => n + p.bytes, 0)
  await sql`
    INSERT INTO trk_replay_summary (page_id, session_id, site, path, started_at, batches, bytes, version, had_snapshot, duration_ms, active_ms,
                                    clicks, scrolls, fields_touched, dead_clicks, rage_clicks, max_scroll_pct, exit_reason, headline, facts)
    VALUES (${pageId}, ${head.session_id}, ${head.site}, ${head.path}, ${head.ts}, ${parts.length}, ${bytes}, ${ANALYSIS_VERSION}, ${facts.hadSnapshot},
            ${Math.round(facts.durationMs)}, ${Math.round(facts.activeMs)}, ${facts.clicks}, ${facts.scrolls}, ${facts.fieldsTouched},
            ${facts.deadClicks.length}, ${facts.rageClicks.length}, ${facts.maxScrollPct}, ${facts.exit}, ${facts.headline}, ${JSON.stringify(facts)}::jsonb)
    ON CONFLICT (page_id) DO UPDATE SET
      batches = EXCLUDED.batches, bytes = EXCLUDED.bytes, version = EXCLUDED.version, had_snapshot = EXCLUDED.had_snapshot,
      duration_ms = EXCLUDED.duration_ms, active_ms = EXCLUDED.active_ms, clicks = EXCLUDED.clicks, scrolls = EXCLUDED.scrolls,
      fields_touched = EXCLUDED.fields_touched, dead_clicks = EXCLUDED.dead_clicks, rage_clicks = EXCLUDED.rage_clicks,
      max_scroll_pct = EXCLUDED.max_scroll_pct, exit_reason = EXCLUDED.exit_reason, headline = EXCLUDED.headline, facts = EXCLUDED.facts,
      ai_summary = NULL, ai_at = NULL, analyzed_at = NOW()`
  return facts
}

/** A note is worth writing when there is something to say beyond "left without touching the page". */
export const worthNarrating = (f: ReplayFacts): boolean => f.hadSnapshot && (f.clicks > 0 || f.fieldsTouched > 0 || f.deadClicks.length > 0 || f.rageClicks.length > 0 || f.durationMs >= 20_000)

export async function narrateRecording(pageId: string, call: typeof callLLM = callLLM): Promise<boolean> {
  const [row] = (await sql`SELECT path, facts FROM trk_replay_summary WHERE page_id = ${pageId} AND ai_summary IS NULL`) as unknown as { path: string; facts: ReplayFacts }[]
  if (!row) return false
  const prompt = narrationFacts(row.facts, row.path)
  const out = await call({ task: "short-form-copy", callerId: "replay-narrate", system: NARRATE_SYSTEM, maxTokens: 160, temperature: 0.2, messages: [{ role: "user", content: prompt }] })
  const note = cleanNarration(out.text, prompt)
  // A note that failed the check is not stored; the headline stands in. A marker stops the same recording being asked again every run.
  await sql`UPDATE trk_replay_summary SET ai_summary = ${note ?? ""}, ai_at = NOW() WHERE page_id = ${pageId}`
  return note !== null
}

export interface AnalysisRun { analyzed: number; narrated: number; failed: number; ms: number }

/** One run of the cron: analyse what is due, then write a few notes. A failure on one recording never stops the rest. */
export async function runReplayAnalysis(limit: number = BATCH_SIZE, narrate: boolean = true): Promise<AnalysisRun> {
  const t = Date.now()
  await initTrackingSchema()
  let analyzed = 0
  let failed = 0
  for (const id of await dueRecordings(limit)) {
    try {
      if (await analyzeRecording(id)) analyzed++
    } catch (err) {
      failed++
      console.error("[replay-analysis] failed:", id, err instanceof Error ? err.message : err)
    }
  }
  let narrated = 0
  if (narrate) {
    const pending = (await sql`
      SELECT page_id, facts FROM trk_replay_summary WHERE ai_summary IS NULL AND had_snapshot
         AND (clicks > 0 OR fields_touched > 0 OR dead_clicks > 0 OR rage_clicks > 0 OR duration_ms >= 20000)
       ORDER BY started_at DESC LIMIT ${NARRATE_PER_RUN}`) as unknown as { page_id: string; facts: ReplayFacts }[]
    for (const p of pending) {
      try {
        if (await narrateRecording(p.page_id)) narrated++
      } catch (err) {
        // The model is busy or off. Leave the note empty (null) so a later run tries again, and stop for this run.
        console.warn("[replay-analysis] note skipped:", err instanceof Error ? err.message : err)
        break
      }
    }
  }
  return { analyzed, narrated, failed, ms: Date.now() - t }
}

/** Summaries whose recording has been deleted (age or size cap) go too: they describe a visit that is no longer kept. */
export async function purgeOrphanSummaries(): Promise<number> {
  await initTrackingSchema()
  const gone = await sql`
    DELETE FROM trk_replay_summary s
     WHERE s.started_at < NOW() - make_interval(days => ${REPLAY_RETENTION_DAYS})
        OR NOT EXISTS (SELECT 1 FROM trk_replays r WHERE r.page_id = s.page_id)
    RETURNING 1`
  return gone.length
}
