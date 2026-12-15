/**
 * Tiny, dependency-free user-agent parser. Just enough to surface a
 * friendly device label on the admin views log and to flag bots
 * server-side so they don't pollute the recipient open count.
 *
 * No regex perfection — no UA library is. The goal is to make the
 * difference between "Sarah on her iPhone" and "LinkedInBot warming the
 * link preview" obvious at a glance.
 */

export interface ParsedUA {
  browser: string
  os: string
  device: "desktop" | "mobile" | "tablet" | "bot" | "unknown"
  isBot: boolean
  /** A human-friendly one-liner, e.g. "Chrome on macOS · desktop". */
  label: string
}

const BOT_PATTERNS = [
  /bot/i,
  /spider/i,
  /crawler/i,
  /slurp/i,
  /facebookexternalhit/i,
  /facebookcatalog/i,
  /linkedinbot/i,
  /twitterbot/i,
  /slackbot/i,
  /discordbot/i,
  /whatsapp/i,
  /telegrambot/i,
  /pinterest/i,
  /redditbot/i,
  /skypeuripreview/i,
  /msnbot/i,
  /bingpreview/i,
  /applebot/i,
  /yandex/i,
  /duckduckgo/i,
  /vercelbot/i,
  /headlesschrome/i,
  /lighthouse/i,
  /chrome-lighthouse/i,
  /pagespeedinsights/i,
  /uptimerobot/i,
  /pingdom/i,
  /python-requests/i,
  /node-fetch/i,
  /axios/i,
  /curl\//i,
  /wget/i,
]

export function isBotUA(ua: string | null | undefined): boolean {
  if (!ua) return false
  return BOT_PATTERNS.some((re) => re.test(ua))
}

export function parseUA(ua: string | null | undefined): ParsedUA {
  if (!ua) {
    return { browser: "Unknown", os: "Unknown", device: "unknown", isBot: false, label: "Unknown client" }
  }

  if (isBotUA(ua)) {
    const name = pickBotName(ua)
    return {
      browser: name,
      os: "—",
      device: "bot",
      isBot: true,
      label: `${name} (link-preview / crawler)`,
    }
  }

  const os = pickOS(ua)
  const browser = pickBrowser(ua)
  const device = pickDevice(ua)
  const label = `${browser} on ${os} · ${device}`
  return { browser, os, device, isBot: false, label }
}

function pickBotName(ua: string): string {
  const m = ua.match(/(LinkedInBot|facebookexternalhit|Twitterbot|Slackbot|Discordbot|TelegramBot|WhatsApp|Pinterest|RedditBot|Applebot|Bingbot|Googlebot|YandexBot|DuckDuckBot|HeadlessChrome|Lighthouse)/i)
  return m ? m[1] : "Crawler"
}

function pickOS(ua: string): string {
  // iPhone / iPad UAs contain "like Mac OS X" — check iOS first.
  if (/iPhone|iPad|iPod/i.test(ua)) return "iOS"
  if (/Android/i.test(ua)) return "Android"
  if (/Windows NT 10/i.test(ua)) return "Windows 10/11"
  if (/Windows NT/i.test(ua)) return "Windows"
  if (/Macintosh|Mac OS X/i.test(ua)) return "macOS"
  if (/CrOS/i.test(ua)) return "ChromeOS"
  if (/Linux/i.test(ua)) return "Linux"
  return "Unknown OS"
}

function pickBrowser(ua: string): string {
  if (/Edg\//.test(ua)) return "Edge"
  if (/OPR\/|Opera/i.test(ua)) return "Opera"
  if (/Firefox\//i.test(ua)) return "Firefox"
  if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) return "Chrome"
  if (/Chromium\//i.test(ua)) return "Chromium"
  if (/Version\/[\d.]+ Safari/i.test(ua) || /Safari/i.test(ua)) return "Safari"
  return "Browser"
}

function pickDevice(ua: string): ParsedUA["device"] {
  if (/iPad/i.test(ua)) return "tablet"
  if (/Tablet/i.test(ua) && /Android/i.test(ua)) return "tablet"
  if (/Mobile|iPhone|Android/i.test(ua)) return "mobile"
  return "desktop"
}
