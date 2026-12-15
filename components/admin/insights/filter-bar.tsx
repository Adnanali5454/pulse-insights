"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"

import { SITE_IDS, SITE_LABEL } from "@/lib/sites"
import { RANGE_DAYS, DEFAULT_DAYS } from "@/lib/track/range"

const SITES = [{ id: "all", label: "All sites" }, ...SITE_IDS.map((id) => ({ id, label: SITE_LABEL[id] }))]

const RANGE_LABEL: Record<number, string> = { 1: "24 hours", 7: "7 days", 30: "30 days", 90: "90 days", 395: "13 months" }

/** Site and date range for every Insights page, kept in the address so a view can be shared and the back button works. */
export function FilterBar({ hideSite = false }: { hideSite?: boolean }) {
  const router = useRouter()
  const path = usePathname()
  const params = useSearchParams()
  const site = params.get("site") ?? "all"
  const days = Number(params.get("days")) || DEFAULT_DAYS

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params.toString())
    next.set(key, value)
    next.delete("page")
    router.push(`${path}?${next.toString()}`)
  }
  const btn = (active: boolean) =>
    `rounded-md border px-3 py-1.5 text-sm transition-colors ${active ? "border-[#0C2340] bg-[#0C2340] text-white" : "border-gray-200 bg-white text-gray-700 hover:border-gray-400"}`

  return (
    <div className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-3" role="group" aria-label="Filters">
      {!hideSite && (
        <div className="flex gap-1.5" role="group" aria-label="Site">
          {SITES.map((s) => (
            <button key={s.id} type="button" className={btn(site === s.id)} aria-pressed={site === s.id} onClick={() => set("site", s.id)}>
              {s.label}
            </button>
          ))}
        </div>
      )}
      <div className="flex gap-1.5" role="group" aria-label="Date range">
        {RANGE_DAYS.map((d) => (
          <button key={d} type="button" className={btn(days === d)} aria-pressed={days === d} onClick={() => set("days", String(d))}>
            {RANGE_LABEL[d]}
          </button>
        ))}
      </div>
    </div>
  )
}
