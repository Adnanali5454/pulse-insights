"use client"

import { useEffect, useRef, useState } from "react"

import { DEVICE_WIDTH, type Device } from "@/lib/track/devices"
import type { Shot } from "@/lib/track/heatmap-shot"
import type { HeatmapPoint } from "@/lib/track/reports"

const MAX_CANVAS_PX = 8000

/**
 * Clicks as a heat layer over the page, drawn at the width the clicks were made at.
 * Clicks are stored as a share of the page's width and a distance from its top in pixels
 * (at that device's layout), and the picture of the page is that layout's width too, so
 * one scale (box width over layout width) places the picture and every dot, whatever the
 * size of the box they sit in.
 */
export interface DeadPoint { x: number; y: number; kind: "no_response" | "unclickable" }
const MAX_DEAD_MARKS = 300

export function HeatmapCanvas({ points, height, device, shot, dead = [] }: { points: HeatmapPoint[]; height: number; device: Device; shot: Shot | null; dead?: DeadPoint[] }) {
  const outer = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [available, setAvailable] = useState(0)
  const [actualSize, setActualSize] = useState(false)
  const [showDead, setShowDead] = useState(true)

  const layoutW = DEVICE_WIDTH[device]
  useEffect(() => {
    const el = outer.current
    if (!el) return
    const read = () => setAvailable(Math.floor(el.clientWidth))
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // The box is as wide as the room allows (or the layout's own width in "actual size"), never wider than the layout.
  const boxW = actualSize ? layoutW : Math.max(1, Math.min(available || layoutW, layoutW))
  const scale = boxW / layoutW
  const pageH = Math.max(shot?.height ?? 0, height, 600)
  const boxH = Math.min(Math.round(pageH * scale), MAX_CANVAS_PX)

  useEffect(() => {
    const c = canvas.current
    if (!c) return
    c.width = boxW
    c.height = boxH
    const ctx = c.getContext("2d")
    if (!ctx) return
    ctx.clearRect(0, 0, c.width, c.height)
    const r = Math.max(14, Math.round(26 * Math.sqrt(scale)))
    const heat = document.createElement("canvas")
    heat.width = c.width
    heat.height = c.height
    const hctx = heat.getContext("2d")!
    for (const p of points) {
      const x = (p.x / 100) * boxW
      const y = p.y * scale
      if (y > boxH + r) continue
      const g = hctx.createRadialGradient(x, y, 0, x, y, r)
      g.addColorStop(0, "rgba(0,0,0,0.22)")
      g.addColorStop(1, "rgba(0,0,0,0)")
      hctx.fillStyle = g
      hctx.fillRect(x - r, y - r, r * 2, r * 2)
    }
    // Colour the accumulated alpha: blue (few) to red (many).
    const img = hctx.getImageData(0, 0, heat.width, heat.height)
    for (let i = 0; i < img.data.length; i += 4) {
      const a = img.data[i + 3] / 255
      if (a <= 0.02) continue
      const t = Math.min(1, a * 2.2)
      img.data[i] = Math.round(255 * t)
      img.data[i + 1] = Math.round(180 * (1 - Math.abs(t - 0.5) * 2))
      img.data[i + 2] = Math.round(255 * (1 - t))
      img.data[i + 3] = Math.round(Math.min(210, a * 520))
    }
    ctx.putImageData(img, 0, 0)
  }, [points, boxW, boxH, scale])

  return (
    <div>
      <div className="mb-2 flex items-center gap-2 text-xs text-gray-500">
        <span>
          Drawn at {layoutW}px wide{scale < 1 ? `, shown at ${Math.round(scale * 100)}%` : ""}
        </span>
        <button type="button" className="rounded border border-gray-200 px-2 py-0.5 hover:border-gray-400" onClick={() => setActualSize((v) => !v)} aria-pressed={actualSize}>
          {actualSize ? "Fit to window" : "Actual size"}
        </button>
        {dead.length > 0 && (
          <button type="button" className="rounded border border-gray-200 px-2 py-0.5 hover:border-gray-400" onClick={() => setShowDead((v) => !v)} aria-pressed={showDead}>
            {showDead ? "Hide" : "Show"} dead clicks ({dead.length})
          </button>
        )}
        {shot && <span className="ml-auto">Page picture taken {new Date(shot.takenAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</span>}
      </div>
      <div ref={outer} className="overflow-x-auto">
        <div
          className="relative overflow-hidden rounded-lg border border-gray-200 bg-[repeating-linear-gradient(0deg,#f8fafc,#f8fafc_39px,#eef2f7_40px)]"
          style={{ width: boxW, height: boxH }}
        >
          {shot && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shot.url} alt="The page under the heat layer" className="absolute left-0 top-0 select-none opacity-90" style={{ width: boxW, height: Math.round(shot.height * scale) }} draggable={false} />
          )}
          <canvas ref={canvas} className="absolute left-0 top-0" style={{ width: boxW, height: boxH }} />
          {showDead &&
            dead.slice(0, MAX_DEAD_MARKS).map((d, i) => (
              <span
                key={i}
                title={d.kind === "no_response" ? "Clicked a control that did nothing" : "Clicked something that is not clickable"}
                className={`pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 ${d.kind === "no_response" ? "border-red-600 bg-red-600/20" : "border-dashed border-amber-600 bg-amber-500/20"}`}
                style={{ left: (d.x / 100) * boxW, top: d.y * scale }}
              />
            ))}
          {!shot && (
            <p className="absolute bottom-2 left-3 rounded bg-white/90 px-2 py-1 text-xs text-gray-500">
              No picture of this page yet (they are taken after each release). Positions are to scale.
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
