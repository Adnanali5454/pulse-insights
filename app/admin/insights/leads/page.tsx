import Link from "next/link"

import { FilterBar } from "@/components/admin/insights/filter-bar"
import { fmtDateTime, shortId } from "@/components/admin/insights/format"
import { DataTable, Pager, Panel, SiteBadge, baseParams, pageParam } from "@/components/admin/insights/ui"
import { PAGE_SIZE, leads, parseFilter } from "@/lib/track/reports"

export const metadata = { title: "Leads" }

export default async function LeadsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const f = parseFilter(sp)
  const page = pageParam(sp.page)
  const { rows, total } = await leads(f, page)
  return (
    <>
      <FilterBar />
      <Panel title="Leads" note="People who became a contact in this range, with how they found the site. A lead with no visit on record gave their details without tracking being allowed.">
        <DataTable
          rows={rows}
          rowKey={(r) => r.id}
          empty="No leads in this range."
          cols={[
            { head: "When", cell: (r) => fmtDateTime(r.createdAt) },
            { head: "Who", cell: (r) => <Link href={`/admin/crm/${r.id}`} className="underline">{r.name || r.email || r.phone}</Link> },
            { head: "Contact", cell: (r) => r.email ?? r.phone ?? "" },
            { head: "Site", cell: (r) => (r.site ? <SiteBadge site={r.site} /> : "") },
            { head: "How", cell: (r) => r.source.replace(/_/g, " ") },
            { head: "Came from", cell: (r) => [r.firstUtmSource, r.firstUtmCampaign].filter(Boolean).join(" / ") || r.firstReferrer || "direct or unknown" },
            { head: "First page", cell: (r) => (r.entryPath ? <code className="text-xs">{r.entryPath}</code> : "") },
            { head: "Visits before", align: "right", cell: (r) => (r.person ? r.sessionsBefore : "–") },
            { head: "Visitor", cell: (r) => (r.person ? <Link href={`/admin/insights/visitors/${encodeURIComponent(r.person)}`} title={r.person} className="font-mono text-xs underline">{shortId(r.person)}</Link> : "") },
          ]}
        />
        <Pager page={page} total={total} size={PAGE_SIZE} base={baseParams(sp)} />
      </Panel>
    </>
  )
}
