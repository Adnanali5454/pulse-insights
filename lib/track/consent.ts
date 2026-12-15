/**
 * Where tracking needs an opt-in first: the EU, the rest of the EEA, the UK and
 * Switzerland. Everywhere else it is on by default, with an opt-out.
 * Country comes from the edge's country header (lib/track/country.ts), ISO 3166-1 alpha-2.
 */
const CONSENT_FIRST = new Set([
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
  "IS", "LI", "NO", // EEA, not EU
  "GB", "CH",
])

/**
 * True when an unknown or missing country should be treated as needing consent.
 * Unknown means we cannot tell, and wrongly tracking a European is the worse
 * mistake, so it asks.
 */
export function needsConsent(country: string | null | undefined): boolean {
  const c = (country ?? "").trim().toUpperCase()
  if (!/^[A-Z]{2}$/.test(c)) return true
  // Cloudflare uses XX for "unknown" and T1 for Tor.
  if (c === "XX") return true
  return CONSENT_FIRST.has(c)
}
