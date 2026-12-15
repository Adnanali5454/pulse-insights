"use client"

import "rrweb-player/dist/style.css"

import { useEffect, useRef, useState } from "react"

import type { Moment } from "@/lib/track/replay-analysis"

interface Playing { $destroy?: () => void; goto?: (ms: number, play?: boolean) => void }

const MOMENT_STYLE: Record<Moment["kind"], string> = {
  dead: "border-red-200 bg-red-50 text-red-900",
  rage: "border-red-300 bg-red-100 text-red-900",
  form: "border-sky-200 bg-sky-50 text-sky-900",
  exit: "border-gray-200 bg-gray-50 text-gray-700",
}

const at = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`

/** Plays one recording with rrweb's player. Loaded in the browser only; the events come from the admin-only API. The moments, when given, jump the player to just before each one. */
export function ReplayPlayer({ id, moments = [] }: { id: string; moments?: Moment[] }) {
  const host = useRef<HTMLDivElement>(null)
  const player = useRef<Playing | null>(null)
  const [state, setState] = useState<"loading" | "ready" | "empty" | "error">("loading")

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch(`/api/admin/insights/replay/${encodeURIComponent(id)}`)
        if (!res.ok) return setState(res.status === 404 ? "empty" : "error")
        const { events } = (await res.json()) as { events: unknown[] }
        if (cancelled || !host.current) return
        const { default: RRWebPlayer } = await import("rrweb-player")
        host.current.innerHTML = ""
        const width = Math.min(host.current.clientWidth || 960, 1100)
        player.current = new RRWebPlayer({ target: host.current, props: { events: events as never[], width, height: Math.round(width * 0.58), autoPlay: false, skipInactive: true, showController: true } }) as unknown as Playing
        setState("ready")
      } catch {
        setState("error")
      }
    })()
    return () => {
      cancelled = true
      player.current?.$destroy?.()
      player.current = null
    }
  }, [id])

  return (
    <div>
      {moments.length > 0 && (
        <ol className="mb-3 flex flex-wrap gap-2" aria-label="Moments in this visit">
          {moments.map((m, i) => (
            <li key={i}>
              <button
                type="button"
                disabled={state !== "ready"}
                onClick={() => player.current?.goto?.(Math.max(0, m.at - 2000), true)}
                className={`rounded-md border px-2.5 py-1 text-left text-xs transition-colors hover:brightness-95 disabled:opacity-50 ${MOMENT_STYLE[m.kind]}`}
              >
                <span className="mr-1.5 font-mono tabular-nums">{at(m.at)}</span>
                {m.label}
              </button>
            </li>
          ))}
        </ol>
      )}
      {state === "loading" && <p className="p-4 text-sm text-gray-500">Loading the recording…</p>}
      {state === "empty" && <p className="p-4 text-sm text-gray-500">This recording has been deleted or does not exist.</p>}
      {state === "error" && <p className="p-4 text-sm text-red-700">The recording could not be played.</p>}
      <div ref={host} className="overflow-x-auto" />
    </div>
  )
}
