/**
 * The visitor's country (ISO 3166-1 alpha-2) from whichever edge put it on the request:
 * Cloudflare (CF-IPCountry), Vercel (X-Vercel-IP-Country), Fastly / CloudFront style
 * (CloudFront-Viewer-Country), or a header your own proxy sets (X-Country-Code).
 * Null when none is present, which the consent rules treat as "ask first".
 */
const HEADERS = ["cf-ipcountry", "x-vercel-ip-country", "cloudfront-viewer-country", "x-country-code"]

export function countryOf(request: Request): string | null {
  for (const h of HEADERS) {
    const v = request.headers.get(h)
    if (v && /^[A-Za-z]{2}$/.test(v.trim())) return v.trim().toUpperCase()
  }
  return null
}
