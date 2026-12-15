import Link from "next/link"

import { DaysChart } from "@/components/admin/insights/charts"
import { FilterBar } from "@/components/admin/insights/filter-bar"
import { FunnelBars } from "@/components/admin/insights/funnel-bars"
import { fmtDuration, fmtNumber } from "@/components/admin/insights/format"
import { DataTable, Grid, Panel, Stat } from "@/components/admin/insights/ui"
import { entryPages, funnel, overview, parseFilter, sources } from "@/lib/track/reports"

export const metadata = { title: "Insights" }

export default async function InsightsOverview({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const f = parseFilter(sp)
  const [o, src, entry, steps] = await Promise.all([overview(f), sources(f), entryPages(f), funnel(f)])
  return (
    <>
      <FilterBar />
      <Grid cols={4}>
        <Stat label="Visitors" value={fmtNumber(o.visitors)} note="People, counted once across all sites" />
        <Stat label="Visits" value={fmtNumber(o.sessions)} note={`${fmtNumber(o.pageViews)} page views`} />
        <Stat label="Became a lead" value={fmtNumber(o.leadVisitors)} note={`${o.conversion}% of visitors`} />
        <Stat label="Left after one page" value={`${o.bounceRate}%`} note={`Average visit ${fmtDuration(o.avgSeconds)}`} />
      </Grid>
      <Panel title="Visitors, visits and leads by day" className="mt-4">
        <div className="p-4">
          <DaysChart data={o.byDay} />
        </div>
      </Panel>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title="Where visitors came from" note="Campaign source, else the site that sent them">
          <DataTable
            rows={src.slice(0, 8)}
            rowKey={(r) => r.key}
            cols={[
              { head: "Source", cell: (r) => r.key },
              { head: "Visitors", align: "right", cell: (r) => r.visitors },
              { head: "Leads", align: "right", cell: (r) => r.leads },
              { head: "Rate", align: "right", cell: (r) => `${r.conversion}%` },
            ]}
          />
          <p className="px-4 pb-3 text-sm"><Link href={`/admin/insights/sources?${new URLSearchParams({ site: f.site }).toString()}`} className="text-[#0C2340] underline">All sources and campaigns</Link></p>
        </Panel>
        <Panel title="Where visits started" note="The first page of each visit, and how many of those people became leads">
          <DataTable
            rows={entry.slice(0, 8)}
            rowKey={(r) => r.key}
            cols={[
              { head: "Page", cell: (r) => <code className="text-xs">{r.key}</code> },
              { head: "Visitors", align: "right", cell: (r) => r.visitors },
              { head: "Leads", align: "right", cell: (r) => r.leads },
              { head: "Rate", align: "right", cell: (r) => `${r.conversion}%` },
            ]}
          />
        </Panel>
      </div>
      <Panel title="Funnel" note="Visitors, each counted once, step by step" className="mt-4">
        <FunnelBars steps={steps} />
        <p className="px-4 pb-3 text-sm"><Link href={`/admin/insights/funnel?${new URLSearchParams({ site: f.site }).toString()}`} className="text-[#0C2340] underline">Where people dropped, page by page</Link></p>
      </Panel>
    </>
  )
}
