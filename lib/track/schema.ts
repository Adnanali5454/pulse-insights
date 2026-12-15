/**
 * First-party visitor analytics: one row per session, one row per event.
 * Written by /api/t, read by the Insights admin pages.
 *
 * shortcut: one events table, not partitioned by month. Fine to tens of
 * millions of rows; partition by ts (or roll up into a daily table) before then.
 */
import { sql } from "@/lib/db"
import { DEFAULT_SITE } from "@/lib/sites"

export async function initTrackingSchema(): Promise<void> {
  await sql`
    CREATE TABLE IF NOT EXISTS trk_sessions (
      id TEXT PRIMARY KEY,
      visitor_id TEXT NOT NULL,
      first_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      entry_path TEXT,
      referrer TEXT,
      utm_source TEXT,
      utm_medium TEXT,
      utm_campaign TEXT,
      utm_content TEXT,
      utm_term TEXT,
      fbclid TEXT,
      country TEXT,
      device TEXT,
      browser TEXT,
      os TEXT,
      viewport_w INTEGER,
      event_count INTEGER NOT NULL DEFAULT 0,
      page_count INTEGER NOT NULL DEFAULT 0,
      max_scroll INTEGER NOT NULL DEFAULT 0,
      converted BOOLEAN NOT NULL DEFAULT FALSE
    )
  `
  // Which site the session was on (lib/sites.ts); rows from before multi-site tracking have none and count as the default site.
  await sql`ALTER TABLE trk_sessions ADD COLUMN IF NOT EXISTS site TEXT`
  await sql`CREATE INDEX IF NOT EXISTS idx_trk_sessions_first ON trk_sessions(first_seen DESC)`
  await sql`CREATE INDEX IF NOT EXISTS idx_trk_sessions_visitor ON trk_sessions(visitor_id, first_seen DESC)`
  await sql`CREATE INDEX IF NOT EXISTS idx_trk_sessions_campaign ON trk_sessions(utm_campaign, first_seen DESC) WHERE utm_campaign IS NOT NULL`

  // session_id is "anon" for visitors who have not agreed where consent is required.
  await sql`
    CREATE TABLE IF NOT EXISTS trk_events (
      id BIGSERIAL PRIMARY KEY,
      ts TIMESTAMPTZ NOT NULL,
      session_id TEXT NOT NULL,
      visitor_id TEXT,
      type TEXT NOT NULL,
      path TEXT NOT NULL,
      props JSONB
    )
  `
  await sql`CREATE INDEX IF NOT EXISTS idx_trk_events_session ON trk_events(session_id, ts)`
  await sql`CREATE INDEX IF NOT EXISTS idx_trk_events_type ON trk_events(type, ts DESC)`
  await sql`CREATE INDEX IF NOT EXISTS idx_trk_events_ts ON trk_events(ts DESC)`
  // Which site an event happened on (older rows: read it from the session). Indexed for per-site reports.
  await sql`ALTER TABLE trk_events ADD COLUMN IF NOT EXISTS site TEXT`
  await sql`CREATE INDEX IF NOT EXISTS idx_trk_events_site_ts ON trk_events(site, ts DESC)`
  await sql`CREATE INDEX IF NOT EXISTS idx_trk_events_visitor_ts ON trk_events(visitor_id, ts DESC)`

  // One row per visitor id (each domain makes its own). canonical_id points two ids that are one person
  // (they followed a signed link from one site to the other) at the first one; reports group on
  // COALESCE(canonical_id, id). contact_id is set when the visitor gives their details.
  await sql`
    CREATE TABLE IF NOT EXISTS trk_visitors (
      id TEXT PRIMARY KEY,
      canonical_id TEXT,
      first_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      first_site TEXT,
      first_referrer TEXT,
      first_utm_source TEXT,
      first_utm_campaign TEXT,
      contact_id UUID
    )
  `
  await sql`CREATE INDEX IF NOT EXISTS idx_trk_visitors_canonical ON trk_visitors(canonical_id) WHERE canonical_id IS NOT NULL`
  await sql`CREATE INDEX IF NOT EXISTS idx_trk_visitors_contact ON trk_visitors(contact_id) WHERE contact_id IS NOT NULL`
  // Session replay: one row per batch of a page load's recording (lib/track/replay.ts). Events are rrweb's own format,
  // with typed text masked in the browser. Deleted after REPLAY_RETENTION_DAYS.
  await sql`
    CREATE TABLE IF NOT EXISTS trk_replays (
      id BIGSERIAL PRIMARY KEY,
      page_id TEXT NOT NULL,
      session_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      path TEXT NOT NULL,
      site TEXT,
      ts TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      first_event_ts BIGINT NOT NULL,
      last_event_ts BIGINT NOT NULL,
      bytes INTEGER NOT NULL,
      events JSONB NOT NULL,
      UNIQUE (page_id, seq)
    )
  `
  await sql`CREATE INDEX IF NOT EXISTS idx_trk_replays_session ON trk_replays(session_id)`
  await sql`CREATE INDEX IF NOT EXISTS idx_trk_replays_ts ON trk_replays(ts DESC)`
  // What each recording shows, worked out once from its events (lib/track/replay-analysis.ts) so the list, the filters and the
  // per-page drop-off report never read the events themselves. Deleted with the recording it describes.
  await sql`
    CREATE TABLE IF NOT EXISTS trk_replay_summary (
      page_id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      site TEXT,
      path TEXT NOT NULL,
      started_at TIMESTAMPTZ NOT NULL,
      batches INTEGER NOT NULL,
      bytes INTEGER NOT NULL,
      version INTEGER NOT NULL,
      had_snapshot BOOLEAN NOT NULL,
      duration_ms INTEGER NOT NULL,
      active_ms INTEGER NOT NULL,
      clicks INTEGER NOT NULL DEFAULT 0,
      scrolls INTEGER NOT NULL DEFAULT 0,
      fields_touched INTEGER NOT NULL DEFAULT 0,
      dead_clicks INTEGER NOT NULL DEFAULT 0,
      rage_clicks INTEGER NOT NULL DEFAULT 0,
      max_scroll_pct INTEGER,
      exit_reason TEXT NOT NULL,
      headline TEXT NOT NULL,
      facts JSONB NOT NULL,
      ai_summary TEXT,
      ai_at TIMESTAMPTZ,
      analyzed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `
  await sql`CREATE INDEX IF NOT EXISTS idx_trk_replay_summary_started ON trk_replay_summary(started_at DESC)`
  await sql`CREATE INDEX IF NOT EXISTS idx_trk_replay_summary_path ON trk_replay_summary(site, path, started_at DESC)`
  // Visitors seen before this table existed: one row each, from their first session. Only when the table is empty.
  await sql`
    INSERT INTO trk_visitors (id, first_seen, first_site, first_referrer, first_utm_source, first_utm_campaign)
    SELECT DISTINCT ON (visitor_id) visitor_id, first_seen, COALESCE(site, ${DEFAULT_SITE}::text), referrer, utm_source, utm_campaign
      FROM trk_sessions
     WHERE NOT EXISTS (SELECT 1 FROM trk_visitors)
     ORDER BY visitor_id, first_seen
    ON CONFLICT (id) DO NOTHING
  `
}
