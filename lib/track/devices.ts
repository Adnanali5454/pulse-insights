/**
 * Screen sizes the heatmaps are drawn for. A click is stored as a share of the
 * page's width plus a distance from its top in pixels, so clicks from a phone and
 * a desktop cannot share one picture: each device is drawn on that device's layout.
 * Pure (no database), so the admin page, the screenshot script and the report all
 * agree on where one device ends and the next begins.
 */
export const DEVICES = ["desktop", "tablet", "phone"] as const
export type Device = (typeof DEVICES)[number]

/** Width (px) of the page layout drawn for each device. */
export const DEVICE_WIDTH: Record<Device, number> = { desktop: 1440, tablet: 820, phone: 390 }
/** Height (px) of the screen used when taking the page's picture. */
export const DEVICE_SCREEN_HEIGHT: Record<Device, number> = { desktop: 900, tablet: 1180, phone: 844 }
export const DEVICE_LABEL: Record<Device, string> = { desktop: "Desktop", tablet: "Tablet", phone: "Phone" }

/** Browser widths [from, to) that count as each device. */
export const DEVICE_RANGE: Record<Device, readonly [number, number]> = { phone: [0, 640], tablet: [640, 1024], desktop: [1024, 100_000] }

/** The device a browser window of this width is. A missing or unusable width counts as desktop (older clicks did not record it). */
export function deviceOfWidth(vw: unknown): Device {
  const w = typeof vw === "number" ? vw : Number(vw)
  if (!Number.isFinite(w) || w <= 0) return "desktop"
  if (w < DEVICE_RANGE.phone[1]) return "phone"
  if (w < DEVICE_RANGE.tablet[1]) return "tablet"
  return "desktop"
}

export const asDevice = (v: unknown): Device => (DEVICES as readonly string[]).includes(v as string) ? (v as Device) : "desktop"
