/**
 * Works out what every existing recording shows (dead clicks, why the visitor left) and stores it in trk_replay_summary.
 * The replay-analysis cron does this for new recordings; run this once for the ones made before it existed, or again after
 * ANALYSIS_VERSION is raised (lib/track/replay-summary.ts).
 *
 *   npx tsx scripts/backfill-replay-summary.ts            # dry run: how many are waiting
 *   npx tsx scripts/backfill-replay-summary.ts --write    # analyse them (no plain-English notes: the cron writes those)
 *
 * Safe to repeat: a recording already analysed under the current rules is skipped, and nothing is deleted.
 */

import { sql } from "@/lib/db"
import { initTrackingSchema } from "@/lib/track/schema"
import { dueRecordings, runReplayAnalysis } from "@/lib/track/replay-summary"

async function main() {
  await initTrackingSchema()
  const waiting = (await dueRecordings(100_000)).length
  console.log(`Recordings waiting to be analysed: ${waiting}`)
  if (!process.argv.includes("--write")) return console.log("Dry run. Nothing changed. Add --write to analyse them.")
  let analysed = 0
  for (;;) {
    const run = await runReplayAnalysis(25, false)
    analysed += run.analyzed
    console.log(`  +${run.analyzed} (${run.failed} failed) in ${run.ms} ms`)
    if (run.analyzed === 0) break
  }
  const [{ n }] = (await sql`SELECT COUNT(*)::int AS n FROM trk_replay_summary`) as unknown as { n: number }[]
  console.log(`Analysed ${analysed}. Summaries in the table: ${n}.`)
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1) })
