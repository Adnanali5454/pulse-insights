import { FilterBar } from "@/components/admin/insights/filter-bar"
import { DataTable, Grid, Panel } from "@/components/admin/insights/ui"
import { campaigns, countries, devices, parseFilter, sources, type SourceRow } from "@/lib/track/reports"

export const metadata = { title: "Sources" }

const cols = (head: string) => [
  { head, cell: (r: SourceRow) => r.key },
  { head: "Visitors", align: "right" as const, cell: (r: SourceRow) => r.visitors },
  { head: "Visits", align: "right" as const, cell: (r: SourceRow) => r.sessions },
  { head: "Leads", align: "right" as const, cell: (r: SourceRow) => r.leads },
  { head: "Rate", align: "right" as const, cell: (r: SourceRow) => `${r.conversion}%` },
]

export default async function SourcesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const f = parseFilter(await searchParams)
  const [src, camp, ctry, dev] = await Promise.all([sources(f), campaigns(f), countries(f), devices(f)])
  return (
    <>
      <FilterBar />
      <Panel title="Sources" note="Where visitors came from: the campaign's source, else the site that sent them, else direct. Rate is the share of visitors who became a lead.">
        <DataTable rows={src} rowKey={(r) => r.key} cols={cols("Source")} />
      </Panel>
      <div className="mt-4">
        <Panel title="Campaigns" note="Visits that arrived with a campaign name (the utm_campaign in the ad link)">
          <DataTable rows={camp} rowKey={(r) => r.key} cols={cols("Campaign")} empty="No campaign links were used in this range." />
        </Panel>
      </div>
      <div className="mt-4">
        <Grid>
          <Panel title="Countries">
            <DataTable rows={ctry} rowKey={(r) => r.key} cols={cols("Country")} />
          </Panel>
          <Panel title="Devices">
            <DataTable rows={dev} rowKey={(r) => r.key} cols={cols("Device")} />
          </Panel>
        </Grid>
      </div>
    </>
  )
}
