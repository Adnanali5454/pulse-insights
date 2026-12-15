import Link from "next/link"
import type { ReactNode } from "react"
import { SITE_IDS } from "@/lib/sites"

import { siteName } from "@/components/admin/insights/format"

export function Stat({ label, value, note }: { label: string; value: ReactNode; note?: string }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-[#0C2340]">{value}</p>
      {note && <p className="mt-0.5 text-xs text-gray-500">{note}</p>}
    </div>
  )
}

export function Panel({ title, note, children, className = "" }: { title: string; note?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-lg border border-gray-200 bg-white ${className}`}>
      <header className="border-b border-gray-100 px-4 py-3">
        <h2 className="text-sm font-semibold text-[#0C2340]">{title}</h2>
        {note && <p className="mt-0.5 text-xs text-gray-500">{note}</p>}
      </header>
      <div className="overflow-x-auto">{children}</div>
    </section>
  )
}

export function Grid({ cols = 2, children }: { cols?: 2 | 3 | 4; children: ReactNode }) {
  const c = cols === 4 ? "lg:grid-cols-4" : cols === 3 ? "lg:grid-cols-3" : "lg:grid-cols-2"
  return <div className={`grid gap-4 ${cols === 4 ? "grid-cols-2" : ""} sm:grid-cols-2 ${c}`}>{children}</div>
}

export function Empty({ children = "Nothing in this range yet." }: { children?: ReactNode }) {
  return <p className="px-4 py-6 text-sm text-gray-500">{children}</p>
}

export function SiteBadge({ site }: { site: string }) {
  const le = SITE_IDS.indexOf(site) % 2 === 1
  return <span className={`inline-block rounded px-1.5 py-0.5 text-xs font-medium ${le ? "bg-emerald-50 text-emerald-800" : "bg-[#0C2340]/10 text-[#0C2340]"}`}>{siteName(site)}</span>
}

type Col<T> = { head: string; cell: (row: T) => ReactNode; align?: "right"; width?: string }
/** A plain table: a header row and one row per item. Kept deliberately simple so every Insights page looks the same. */
export function DataTable<T>({ rows, cols, empty, rowKey }: { rows: T[]; cols: Col<T>[]; empty?: string; rowKey: (row: T, i: number) => string }) {
  if (rows.length === 0) return <Empty>{empty}</Empty>
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-gray-100 text-left text-xs uppercase tracking-wide text-gray-500">
          {cols.map((c) => (
            <th key={c.head} scope="col" className={`px-4 py-2 font-medium ${c.align === "right" ? "text-right" : ""}`} style={c.width ? { width: c.width } : undefined}>
              {c.head}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={rowKey(r, i)} className="border-b border-gray-50 last:border-0 hover:bg-gray-50/60">
            {cols.map((c) => (
              <td key={c.head} className={`px-4 py-2 align-top ${c.align === "right" ? "text-right tabular-nums" : ""}`}>
                {c.cell(r)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** Previous / next links for a list paged on the server. `base` is the address with the filter already in it. */
export function Pager({ page, total, size, base }: { page: number; total: number; size: number; base: URLSearchParams }) {
  const pages = Math.max(1, Math.ceil(total / size))
  const href = (p: number) => {
    const q = new URLSearchParams(base.toString())
    if (p > 0) q.set("page", String(p))
    else q.delete("page")
    return `?${q.toString()}`
  }
  return (
    <nav className="flex items-center justify-between px-4 py-3 text-sm text-gray-600" aria-label="Pages">
      <span>
        {total === 0 ? "0" : `${page * size + 1}–${Math.min(total, (page + 1) * size)}`} of {total.toLocaleString(undefined)}
      </span>
      <span className="flex gap-3">
        {page > 0 ? <Link href={href(page - 1)} className="text-[#0C2340] underline">Previous</Link> : <span className="text-gray-300">Previous</span>}
        {page + 1 < pages ? <Link href={href(page + 1)} className="text-[#0C2340] underline">Next</Link> : <span className="text-gray-300">Next</span>}
      </span>
    </nav>
  )
}

export const pageParam = (v: string | string[] | undefined): number => {
  const n = Number(Array.isArray(v) ? v[0] : v)
  return Number.isInteger(n) && n > 0 && n < 10_000 ? n : 0
}

/** The filter parts of the current address, for building pager links. */
export const baseParams = (sp: Record<string, string | string[] | undefined>): URLSearchParams => {
  const q = new URLSearchParams()
  for (const k of ["site", "days"]) {
    const v = Array.isArray(sp[k]) ? sp[k]![0] : sp[k]
    if (v) q.set(k, v as string)
  }
  return q
}
