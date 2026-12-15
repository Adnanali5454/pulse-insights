import Link from "next/link"

import { FilterBar } from "@/components/admin/insights/filter-bar"
import { fmtDateTime, shortId } from "@/components/admin/insights/format"
import { DataTable, Pager, Panel, SiteBadge, baseParams, pageParam } from "@/components/admin/insights/ui"
import { PAGE_SIZE, parseFilter, visitors } from "@/lib/track/reports"

export const metadata = { title: "Visitors" }

export default async function VisitorsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const f = parseFilter(sp)
  const page = pageParam(sp.page)
  const { rows, total } = await visitors(f, page)
  return (
    <>
      <FilterBar />
      <Panel title="Visitors" note="Each person once, newest activity first. The ID is theirs alone, the same on all sites when they came from one to the other.">
        <DataTable
          rows={rows}
          rowKey={(r) => r.person}
          empty="No visitors in this range."
          cols={[
            { head: "Visitor", cell: (r) => <Link href={`/admin/insights/visitors/${encodeURIComponent(r.person)}`} title={r.person} className="font-mono text-xs text-[#0C2340] underline">{shortId(r.person)}</Link> },
            { head: "Who", cell: (r) => (r.contactId ? <Link href={`/admin/crm/${r.contactId}`} className="underline">{r.contactName || r.contactEmail || r.contactPhone}</Link> : <span className="text-gray-400">Not identified</span>) },
            { head: "Sites", cell: (r) => <span className="flex gap-1">{r.sites.map((s) => <SiteBadge key={s} site={s} />)}</span> },
            { head: "Visits", align: "right", cell: (r) => r.sessions },
            { head: "Pages", align: "right", cell: (r) => r.pageViews },
            { head: "First came from", cell: (r) => r.source },
            { head: "Device", cell: (r) => [r.device, r.country].filter(Boolean).join(" · ") || "unknown" },
            { head: "Lead", cell: (r) => (r.converted ? "Yes" : "") },
            { head: "Last seen", align: "right", cell: (r) => fmtDateTime(r.lastSeen) },
          ]}
        />
        <Pager page={page} total={total} size={PAGE_SIZE} base={baseParams(sp)} />
      </Panel>
    </>
  )
}
