import { describe, expect, it } from "vitest"

import { DEVICES, DEVICE_RANGE, asDevice, deviceOfWidth } from "@/lib/track/devices"
import { shotKey } from "@/lib/track/heatmap-shot"

describe("deviceOfWidth", () => {
  it("splits at 640 and 1024", () => {
    expect(deviceOfWidth(390)).toBe("phone")
    expect(deviceOfWidth(639)).toBe("phone")
    expect(deviceOfWidth(640)).toBe("tablet")
    expect(deviceOfWidth(1023)).toBe("tablet")
    expect(deviceOfWidth(1024)).toBe("desktop")
    expect(deviceOfWidth(2560)).toBe("desktop")
  })
  it("counts a missing, zero or odd width as desktop, because older clicks did not record one", () => {
    for (const v of [undefined, null, "", 0, -5, Number.NaN, "wide"]) expect(deviceOfWidth(v), String(v)).toBe("desktop")
    expect(deviceOfWidth("390")).toBe("phone") // a number that arrived as text
  })
  it("has ranges that meet with no gap and no overlap, so every click lands in exactly one device", () => {
    expect(DEVICE_RANGE.phone[1]).toBe(DEVICE_RANGE.tablet[0])
    expect(DEVICE_RANGE.tablet[1]).toBe(DEVICE_RANGE.desktop[0])
    for (const w of [1, 389, 640, 800, 1024, 1920]) expect(DEVICES.filter((d) => deviceOfWidth(w) === d)).toHaveLength(1)
  })
  it("reads a device from the address, falling back to desktop", () => {
    expect(asDevice("phone")).toBe("phone")
    expect(asDevice("watch")).toBe("desktop")
    expect(asDevice(undefined)).toBe("desktop")
  })
})

describe("shotKey", () => {
  it("is stable, readable and separate per site, page and device", () => {
    expect(shotKey("main", "/", "desktop")).toBe(shotKey("main", "/", "desktop"))
    expect(shotKey("main", "/", "desktop")).toMatch(/^heatmaps\/main\/home-[0-9a-f]{6}-desktop\.jpg$/)
    expect(new Set([shotKey("main", "/", "desktop"), shotKey("docs", "/", "desktop"), shotKey("main", "/", "phone"), shotKey("main", "/about", "desktop")]).size).toBe(4)
  })
  it("keeps pages that differ only in punctuation apart, and never escapes its folder", () => {
    expect(shotKey("docs", "/guides/setup/linux", "phone")).not.toBe(shotKey("docs", "/guides/setup-linux", "phone"))
    const key = shotKey("main", "/../../etc/passwd", "desktop")
    expect(key).not.toContain("..")
    expect(key.startsWith("heatmaps/main/")).toBe(true)
  })
})

