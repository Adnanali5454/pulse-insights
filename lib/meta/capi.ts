/**
 * Meta Conversions API: the server-side twin of the browser Pixel.
 *
 * The browser fires fbq with an eventID and the tracker sends the same id to
 * /api/t, which forwards it here. Meta counts an id once, so the two paths
 * cover each other (ad blockers, tab closed early) without double counting.
 */
import { createHash } from "node:crypto"
import { META_EVENTS } from "@/lib/meta/events"
import { withMetaContent } from "@/lib/meta/match"

// Graph API versions expire about two years after release. Check
// developers.facebook.com/docs/graph-api/changelog when the account is created.
const GRAPH_VERSION = process.env.META_GRAPH_VERSION || "v23.0"

export const sha256 = (s: string) => createHash("sha256").update(s.trim().toLowerCase()).digest("hex")

export interface CapiInput {
  type: string
  eventId?: string
  /** Seconds since epoch. */
  time: number
  url: string
  ip: string | null
  userAgent: string | null
  fbp?: string
  fbc?: string
  /** Already hashed with SHA-256. */
  em?: string
  /** Already hashed with SHA-256. */
  ph?: string
  /** The visitor id (hashed here): lets Meta match a visit that has no email or phone yet. */
  visitorId?: string
  custom?: Record<string, unknown>
}

/** Pure: the request body for one event, or null when the type is not one Meta gets. */
export function buildCapiBody(input: CapiInput, testEventCode?: string | null) {
  const meta = META_EVENTS[input.type]
  if (!meta) return null
  const userData: Record<string, unknown> = {}
  if (input.ip && input.ip !== "unknown") userData.client_ip_address = input.ip
  if (input.userAgent) userData.client_user_agent = input.userAgent
  if (input.fbp) userData.fbp = input.fbp
  if (input.fbc) userData.fbc = input.fbc
  if (input.em) userData.em = [input.em]
  if (input.ph) userData.ph = [input.ph]
  if (input.visitorId) userData.external_id = [sha256(input.visitorId)]
  const custom = withMetaContent(input.type, input.custom)
  return {
    data: [
      {
        event_name: meta[0],
        event_time: input.time,
        ...(input.eventId ? { event_id: input.eventId } : {}),
        event_source_url: input.url,
        action_source: "website",
        user_data: userData,
        ...(Object.keys(custom).length ? { custom_data: custom } : {}),
      },
    ],
    ...(testEventCode ? { test_event_code: testEventCode } : {}),
  }
}

/** Meta Conversions API settings come from the environment; all optional. */
async function credentials() {
  return {
    pixel_id: process.env.META_PIXEL_ID || "",
    capi_token: process.env.META_CAPI_TOKEN || "",
    test_event_code: process.env.META_TEST_EVENT_CODE || "",
  }
}

/**
 * Sends one event. Never throws: tracking must not break a request. Returns
 * false when Meta is not configured or the call failed.
 */
export async function sendCapiEvent(input: CapiInput): Promise<boolean> {
  try {
    const { pixel_id, capi_token, test_event_code } = await credentials()
    if (!pixel_id || !capi_token) return false
    const body = buildCapiBody(input, test_event_code)
    if (!body) return false
    const res = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(pixel_id)}/events?access_token=${encodeURIComponent(capi_token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(3000),
    })
    if (!res.ok) console.error("[meta capi]", res.status, (await res.text()).slice(0, 200))
    return res.ok
  } catch (err) {
    console.error("[meta capi]", err instanceof Error ? err.message : err)
    return false
  }
}
