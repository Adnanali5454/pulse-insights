/**
 * Leads: the people who identified themselves (a form, a booking, a sign-up). Pulse keeps only what the Leads report
 * needs, and ties each lead to the visitor who became it, so the report can say where they first came from and how many
 * visits it took. Your own app calls recordLead() (server side) or posts to /api/t/identify.
 */
import { sql } from "@/lib/db"
import { attachContact } from "@/lib/track/visitor-db"
import { VISITOR_ID_RE } from "@/lib/track/visitor"

export interface LeadInput {
  name?: string | null
  email?: string | null
  phone?: string | null
  source?: string | null
  visitorId?: string | null
  site?: string | null
}

const clip = (v: unknown, n: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : null)
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Create (or reuse, by email) a lead and link the visitor to it. Returns the contact id, or null when the input has no email or phone. */
export async function recordLead(input: LeadInput): Promise<string | null> {
  const email = clip(input.email, 200)?.toLowerCase() ?? null
  const phone = clip(input.phone, 40)
  if ((!email || !EMAIL_RE.test(email)) && !phone) return null
  const tags = input.site ? [`site-${input.site}`] : []
  const [row] = (await sql`
    INSERT INTO contacts (name, email, phone, source, tags)
    VALUES (${clip(input.name, 120)}, ${email && EMAIL_RE.test(email) ? email : null}, ${phone}, ${clip(input.source, 60) ?? "website"}, ${tags})
    ON CONFLICT (email) WHERE email IS NOT NULL DO UPDATE SET
      name = COALESCE(contacts.name, EXCLUDED.name),
      phone = COALESCE(contacts.phone, EXCLUDED.phone),
      tags = (SELECT ARRAY(SELECT DISTINCT unnest(contacts.tags || EXCLUDED.tags)))
    RETURNING id
  `) as { id: string }[]
  const visitorId = input.visitorId && VISITOR_ID_RE.test(input.visitorId) ? input.visitorId : null
  if (row && visitorId) {
    await attachContact(visitorId, row.id, input.site ?? null)
  }
  return row?.id ?? null
}
