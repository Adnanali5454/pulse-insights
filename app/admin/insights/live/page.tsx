import { AutoRefresh } from "@/components/admin/insights/auto-refresh"
import { FilterBar } from "@/components/admin/insights/filter-bar"
import { ago } from "@/components/admin/insights/format"
import { DataTable, Panel, SiteBadge, Stat } from "@/components/admin/insights/ui"
import { live, parseFilter } from "@/lib/track/reports"

export const metadata = { title: "Live visitors" }

export default async function LivePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const f = parseFilter(await searchParams)
  const rows = await live(f.site)
  const now = Date.now()
  return (
    <>
      <AutoRefresh seconds={15} />
      <FilterBar />
      <div className="mb-4 max-w-xs">
        <Stat label="On the sites right now" value={rows.length} note="Active in the last 30 minutes. Refreshes by itself." />
      </div>
      <Panel title="Visits in progress">
        <DataTable
          rows={rows}
          rowKey={(r) => r.sessionId}
          empty="Nobody is on either site right now."
          cols={[
            { head: "Site", cell: (r) => <SiteBadge site={r.site} /> },
            { head: "Now on", cell: (r) => <code className="text-xs">{r.path}</code> },
            { head: "Last action", cell: (r) => r.lastType.replace(/_/g, " ") },
            { head: "From", cell: (r) => r.source },
            { head: "Device", cell: (r) => [r.device, r.country].filter(Boolean).join(" · ") || "unknown" },
            { head: "Seen", align: "right", cell: (r) => ago(r.lastSeen, now) },
          ]}
        />
      </Panel>
    </>
  )
}
