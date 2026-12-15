import { sql } from "@/lib/db"
import { initTrackingSchema } from "@/lib/track/schema"

/** Idempotent schema. Every statement must be safe to run on every boot. */
export async function initializeSchema(): Promise<void> {
  await sql`CREATE EXTENSION IF NOT EXISTS pgcrypto`
  // Leads, for the Leads report (lib/track/contacts.ts). Kept minimal on purpose: Pulse is analytics, not a CRM.
  await sql`
    CREATE TABLE IF NOT EXISTS contacts (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name TEXT,
      email TEXT,
      phone TEXT,
      source TEXT NOT NULL DEFAULT 'website',
      tags TEXT[] NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS uq_contacts_email ON contacts(email) WHERE email IS NOT NULL`
  await sql`CREATE INDEX IF NOT EXISTS idx_contacts_created ON contacts(created_at DESC)`
  await initTrackingSchema()
}
