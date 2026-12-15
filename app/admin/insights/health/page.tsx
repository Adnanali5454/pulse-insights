import { DataTable, Grid, Panel, Stat } from "@/components/admin/insights/ui"
import { siteName } from "@/components/admin/insights/format"
import { keyPages, anonShare, freshness, pagesWithoutViews } from "@/lib/track/health"
import { trackingHealth } from "@/lib/track/reports"

export const metadata = { title: "Tracking health" }
export const dynamic = "force-dynamic"

const STATE = {
  ok: { text: "Counting", cls: "text-green-700" },
  quiet: { text: "Quiet for hours", cls: "text-amber-700" },
  silent: { text: "Nothing for 2+ days: check the tracker", cls: "text-red-700" },
  never: { text: "Nothing recorded yet", cls: "text-red-700" },
} as const

export default async function TrackingHealthPage() {
  const sites = await trackingHealth()
  return (
    <div className="space-y-6">
      <p className="text-sm text-gray-600">Is each site still being counted? This looks at the last day and the last week, whatever range you picked elsewhere.</p>
      {sites.map((s) => {
        const f = freshness(s.lastEvent)
        const missing = pagesWithoutViews(s.site, s.viewedPages7d)
        return (
          <Panel key={s.site} title={siteName(s.site)} note={s.lastEvent ? `Last event ${new Date(s.lastEvent).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}` : "No events yet"}>
            <div className="p-4">
              <p className={`mb-4 text-sm font-medium ${STATE[f].cls}`}>{STATE[f].text}</p>
              <Grid cols={4}>
                <Stat label="Events, 24 hours" value={s.events24h.toLocaleString(undefined)} />
                <Stat label="Visits, 24 hours" value={s.sessions24h.toLocaleString(undefined)} />
                <Stat label="Counted without consent" value={`${anonShare(s.anonEvents24h, s.events24h)}%`} note="Visitors who have not agreed: page views only" />
                <Stat label="Recorded pages, 24 hours" value={s.replayPages24h.toLocaleString(undefined)} />
              </Grid>
              <h3 className="mb-2 mt-6 text-sm font-semibold">Main pages, last 7 days</h3>
              <DataTable
                rows={keyPages(s.site).map((p) => ({ path: p, seen: !missing.includes(p) }))}
                rowKey={(r) => r.path}
                empty=""
                cols={[
                  { head: "Page", cell: (r) => <code className="text-xs">{r.path}</code> },
                  { head: "Viewed", align: "right", cell: (r) => (r.seen ? <span className="text-green-700">Yes</span> : <span className="text-red-700">No views</span>) },
                ]}
              />
              {missing.length > 0 && <p className="mt-3 text-sm text-amber-800">{missing.length} main page(s) had no views this week. That is normal on a quiet site; on a busy one it means the page is not being counted.</p>}
            </div>
          </Panel>
        )
      })}
    </div>
  )
}
