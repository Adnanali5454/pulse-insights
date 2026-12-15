/**
 * Database side of visitor identity (see lib/track/visitor.ts for the idea).
 * Called from the ingest route and from lead capture.
 */
import { sql } from "@/lib/db"
import { DEFAULT_SITE } from "@/lib/sites"

export interface VisitorFirstTouch {
  site: string | null
  referrer?: string | null
  utmSource?: string | null
  utmCampaign?: string | null
}

/** Make sure a visitor row exists. The first writer wins, so the first touch is never overwritten. */
export async function ensureVisitor(id: string, first: VisitorFirstTouch): Promise<void> {
  await sql`
    INSERT INTO trk_visitors (id, first_site, first_referrer, first_utm_source, first_utm_campaign)
    VALUES (${id}, ${first.site}, ${first.referrer ?? null}, ${first.utmSource ?? null}, ${first.utmCampaign ?? null})
    ON CONFLICT (id) DO NOTHING`
}

/**
 * Record that two visitor ids are one person: `newId` (made on this domain) is `linkedId` (made on the other).
 * `newId` takes the linked visitor's canonical id; anything already pointing at `newId` follows it. A visitor
 * that already has a canonical id keeps it (the first link wins), and a link back to itself changes nothing.
 */
export async function linkVisitors(newId: string, linkedId: string, site: string | null): Promise<void> {
  if (newId === linkedId) return
  await ensureVisitor(linkedId, { site: null })
  await ensureVisitor(newId, { site })
  const [row] = await sql`SELECT COALESCE(canonical_id, id) AS canonical FROM trk_visitors WHERE id = ${linkedId}`
  const canonical: string | undefined = row?.canonical
  if (!canonical || canonical === newId) return
  const updated = await sql`UPDATE trk_visitors SET canonical_id = ${canonical} WHERE id = ${newId} AND canonical_id IS NULL RETURNING id`
  if (updated.length) await sql`UPDATE trk_visitors SET canonical_id = ${canonical} WHERE canonical_id = ${newId}`
}

export interface ContactVisit {
  id: string
  site: string
  firstSeen: string
  entryPath: string | null
  pages: number
  source: string
  device: string | null
  country: string | null
  /** Screen recordings kept for this visit, one for each page watched, in the order visited (at most 5). */
  recordings: { pageId: string; path: string }[]
}

/**
 * Every visit by the person a contact is, on either site, newest first (at most 30). A contact is tied to a
 * visitor id when they gave their details (attachContact); that id's canonical person owns all linked ids.
 */
export async function contactVisits(contactId: string): Promise<ContactVisit[]> {
  const rows = await sql`
    SELECT s.id, COALESCE(s.site, ${DEFAULT_SITE}::text) AS site, s.first_seen, s.entry_path, s.page_count, s.device, s.country,
           COALESCE(NULLIF(s.utm_source, ''), CASE WHEN s.referrer IS NULL OR s.referrer = '' THEN 'direct'
                    ELSE replace(split_part(split_part(s.referrer, '//', 2), '/', 1), 'www.', '') END) AS source,
           (SELECT COALESCE(json_agg(json_build_object('pageId', x.page_id, 'path', x.path) ORDER BY x.at), '[]'::json)
              FROM (SELECT r.page_id, MIN(r.path) AS path, MIN(r.ts) AS at FROM trk_replays r
                     WHERE r.session_id = s.id GROUP BY r.page_id ORDER BY MIN(r.ts) LIMIT 5) x) AS recordings
      FROM trk_sessions s
     WHERE s.visitor_id IN (
             SELECT t.id FROM trk_visitors t
              WHERE COALESCE(t.canonical_id, t.id) IN (SELECT COALESCE(c.canonical_id, c.id) FROM trk_visitors c WHERE c.contact_id = ${contactId}))
     ORDER BY s.first_seen DESC LIMIT 30`
  return (rows as Record<string, unknown>[]).map((r) => ({
    id: String(r.id),
    site: String(r.site),
    firstSeen: new Date(r.first_seen as string).toISOString(),
    entryPath: (r.entry_path as string | null) ?? null,
    pages: Number(r.page_count ?? 0),
    source: String(r.source),
    device: (r.device as string | null) ?? null,
    country: (r.country as string | null) ?? null,
    recordings: recordingsOf(r.recordings),
  }))
}

/** The recordings column as a list, whether the driver hands back JSON text or the parsed value. Anything else is no recordings. */
export function recordingsOf(v: unknown): { pageId: string; path: string }[] {
  let list: unknown = v
  if (typeof v === "string") { try { list = JSON.parse(v) } catch { return [] } }
  if (!Array.isArray(list)) return []
  return list.flatMap((x) => (x && typeof x === "object" && typeof (x as { pageId?: unknown }).pageId === "string" && (x as { pageId: string }).pageId
    ? [{ pageId: (x as { pageId: string }).pageId, path: typeof (x as { path?: unknown }).path === "string" ? (x as { path: string }).path : "" }] : []))
}

/** Tie a visitor to the contact they became, so the contact page can show everything they did before. */
export async function attachContact(visitorId: string, contactId: string, site: string | null): Promise<void> {
  await ensureVisitor(visitorId, { site })
  await sql`UPDATE trk_visitors SET contact_id = ${contactId} WHERE id = ${visitorId} AND contact_id IS DISTINCT FROM ${contactId}`
}
