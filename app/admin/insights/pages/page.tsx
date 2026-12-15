import { FilterBar } from "@/components/admin/insights/filter-bar"
import { fmtDuration } from "@/components/admin/insights/format"
import { DataTable, Panel } from "@/components/admin/insights/ui"
import { pages, parseFilter } from "@/lib/track/reports"

export const metadata = { title: "Pages" }

export default async function PagesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const f = parseFilter(await searchParams)
  const rows = await pages(f)
  return (
    <>
      <FilterBar />
      <Panel title="Pages" note="Views, how long people stayed, how far they scrolled, and how often a visit ended there">
        <DataTable
          rows={rows}
          rowKey={(r) => r.path}
          cols={[
            { head: "Page", cell: (r) => <code className="text-xs">{r.path}</code> },
            { head: "Views", align: "right", cell: (r) => r.views },
            { head: "Visitors", align: "right", cell: (r) => r.visitors },
            { head: "Time on page", align: "right", cell: (r) => fmtDuration(r.avgSeconds) },
            { head: "Scrolled", align: "right", cell: (r) => `${r.avgScroll}%` },
            { head: "Visits ended here", align: "right", cell: (r) => `${r.exits} (${r.exitRate}%)` },
          ]}
        />
      </Panel>
    </>
  )
}
