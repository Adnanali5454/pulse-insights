/**
 * Match data and descriptors for Meta events, shared by the browser Pixel and the server (Conversions API) so both send the
 * same thing. Pure: no browser or server APIs.
 */

/** Country calling codes for a bare national number, by the market the form was shown for. */
const DIAL: Record<string, string> = { india: "91", us: "1" }

/**
 * A phone number as Meta wants it before hashing: digits only, with the country code, no "+" and no leading zeros.
 * A number typed without "+" and with 10 digits gets the market's code; anything else is kept as typed. Null when it cannot be a number.
 */
export function metaPhone(phone: string, market?: string): string | null {
  const digits = phone.replace(/\D/g, "").replace(/^0+/, "")
  if (digits.length < 8 || digits.length > 15) return null
  const cc = DIAL[market ?? ""]
  if (!phone.trim().startsWith("+") && digits.length === 10 && cc) return cc + digits
  return digits
}

const CATEGORY: Record<string, string> = { lead: "lead", schedule: "booking", contact: "contact", subscribe: "newsletter", registration: "registration" }

/**
 * Meta's own descriptor fields for a standard event, taken from what the event already says (offer, meeting type, source).
 * Anything the caller set stays. page_view and our custom events are left alone.
 */
export function withMetaContent(type: string, props?: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...props }
  const category = CATEGORY[type]
  if (!category) return out
  const name = [props?.offer, props?.event, props?.source].find((v) => typeof v === "string" && v.length > 0)
  if (out.content_name === undefined && typeof name === "string") out.content_name = name
  if (out.content_category === undefined) out.content_category = category
  return out
}
