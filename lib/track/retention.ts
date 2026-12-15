import { sql } from "@/lib/db"
import { initTrackingSchema } from "@/lib/track/schema"
import { REPLAY_MAX_TOTAL_BYTES, REPLAY_RETENTION_DAYS } from "@/lib/track/replay"

/** The privacy policy promises this; change the policy text when this changes. */
export const TRACKING_RETENTION_MONTHS = 13

/**
 * Deletes our own analytics older than the retention period: events first, then
 * the sessions they belonged to. Anonymous counts ("anon" session) go with them.
 * Runs from the daily session-cleanup job. Returns how many rows went.
 */
export async function purgeOldTracking(months: number = TRACKING_RETENTION_MONTHS): Promise<{ events: number; sessions: number; replays: number }> {
  // The tables are created on first use; a site that has not recorded anything yet has nothing to purge.
  await initTrackingSchema()
  const events = await sql`DELETE FROM trk_events WHERE ts < NOW() - make_interval(months => ${months}) RETURNING 1`
  const sessions = await sql`DELETE FROM trk_sessions WHERE last_seen < NOW() - make_interval(months => ${months}) RETURNING 1`
  // Recordings are kept for a much shorter time than the counts: they show what a person saw.
  const replays = await sql`DELETE FROM trk_replays WHERE ts < NOW() - make_interval(days => ${REPLAY_RETENTION_DAYS}) RETURNING 1`
  return { events: events.length, sessions: sessions.length, replays: replays.length }
}

/**
 * Keeps recordings under a total size: when they pass the limit the oldest go first.
 * Recording every page makes the age limit alone too loose when an ad sends a crowd.
 * Returns how many rows went.
 */
export async function capReplayStorage(maxBytes: number = REPLAY_MAX_TOTAL_BYTES): Promise<number> {
  await initTrackingSchema()
  const gone = await sql`
    DELETE FROM trk_replays WHERE id IN (
      SELECT id FROM (SELECT id, SUM(bytes) OVER (ORDER BY ts DESC, id DESC) AS running FROM trk_replays) newest_first
       WHERE running > ${maxBytes}
    ) RETURNING 1`
  return gone.length
}
