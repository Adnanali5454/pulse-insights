import { siteName } from "@/components/admin/insights/format"
import { FilterBar } from "@/components/admin/insights/filter-bar"
import { FunnelBars } from "@/components/admin/insights/funnel-bars"
import { DataTable, Grid, Panel } from "@/components/admin/insights/ui"
import { SITE_IDS } from "@/lib/sites"
import { dropOffPages, funnel, parseFilter } from "@/lib/track/reports"

export const metadata = { title: "Funnel" }

export default async function FunnelPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const f = parseFilter(await searchParams)
  const perSite = SITE_IDS.length > 1 && f.site === "all"
  const [steps, drops, ...bySite] = await Promise.all([funnel(f), dropOffPages(f), ...(perSite ? SITE_IDS.map((site) => funnel({ ...f, site })) : [])])
  return (
    <>
      <FilterBar />
      <Panel title="Funnel" note="Each visitor counted once at the furthest step they reached. A visitor who came to several sites is one person.">
        <FunnelBars steps={steps} />
      </Panel>
      {perSite && (
        <div className="mt-4">
          <Grid>
            {SITE_IDS.map((site, i) => (
              <Panel key={site} title={siteName(site)} note="Same steps, this site only">
                <FunnelBars steps={bySite[i]} />
              </Panel>
            ))}
          </Grid>
        </div>
      )}
      <div className="mt-4">
        <Panel title="Where visits ended without a lead" note="The last page viewed in visits that did not become a lead">
          <DataTable
            rows={drops}
            rowKey={(r) => r.path}
            empty="No drop-offs in this range."
            cols={[
              { head: "Page", cell: (r) => <code className="text-xs">{r.path}</code> },
              { head: "Visits ended here", align: "right", cell: (r) => r.sessions },
            ]}
          />
        </Panel>
      </div>
    </>
  )
}
