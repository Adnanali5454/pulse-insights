import Link from "next/link"

import { FilterBar } from "@/components/admin/insights/filter-bar"
import { HeatmapCanvas } from "@/components/admin/insights/heatmap-canvas"
import { DataTable, Grid, Panel, Stat } from "@/components/admin/insights/ui"
import { DEVICES, DEVICE_LABEL, asDevice } from "@/lib/track/devices"
import { siteName } from "@/components/admin/insights/format"
import { findShot } from "@/lib/track/heatmap-shot"
import { DEFAULT_SITE, SITE_IDS } from "@/lib/sites"
import { deadClickPoints, heatmap, heatmapPaths, parseFilter } from "@/lib/track/reports"

export const metadata = { title: "Heatmaps" }

export default async function HeatmapsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const f = parseFilter(sp)
  const paths = await heatmapPaths(f)
  const asked = typeof sp.path === "string" && sp.path.startsWith("/") ? sp.path : null
  const path = asked ?? paths[0]?.path ?? null
  // Most visitors browse on a phone, so start there when the picked device is not asked for and the page has more phone than desktop clicks.
  const askedDevice = typeof sp.device === "string" ? asDevice(sp.device) : null
  let map = path ? await heatmap(f, path, askedDevice ?? "desktop") : null
  if (path && map && !askedDevice && map.byDevice.phone > map.byDevice.desktop && map.byDevice.phone >= map.byDevice.tablet) map = await heatmap(f, path, "phone")
  const device = map?.device ?? "desktop"
  const q = (p: string, d: string = device) => new URLSearchParams({ ...(sp.site ? { site: String(sp.site) } : {}), ...(sp.days ? { days: String(sp.days) } : {}), path: p, device: d }).toString()
  // The same address is a different page on each site: with all sites shown, the picture is the default site's.
  const shotSite = f.site === "all" ? DEFAULT_SITE : f.site
  const shot = path ? await findShot(shotSite, path, device) : null
  // Dead clicks come from the recordings, which are whatever screen size the visitor had, so they are drawn for the desktop layout only.
  const dead = path && device === "desktop" ? await deadClickPoints(f, path) : []
  return (
    <>
      <FilterBar />
      {!path && <p className="rounded-lg border border-gray-200 bg-white p-6 text-sm text-gray-500">No page views in this range yet.</p>}
      {path && map && (
        <>
          {f.site === "all" && SITE_IDS.length > 1 && <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">The same address can be a different page on each site. Choose one site above to see its own clicks on its own page.</p>}
          <div className="mb-3 flex gap-1.5" role="group" aria-label="Device">
            {DEVICES.map((d) => (
              <Link key={d} href={`?${q(path, d)}`} aria-current={d === device} className={`rounded-md border px-3 py-1.5 text-sm ${d === device ? "border-[#0C2340] bg-[#0C2340] text-white" : "border-gray-200 bg-white text-gray-700 hover:border-gray-400"}`}>
                {DEVICE_LABEL[d]} <span className="tabular-nums opacity-70">{map.byDevice[d].toLocaleString(undefined)}</span>
              </Link>
            ))}
          </div>
          <Grid cols={3}>
            <Stat label="Page" value={<code className="text-base">{path}</code>} note={f.site === "all" ? "All sites" : siteName(f.site)} />
            <Stat label={`Visitors who saw it on ${DEVICE_LABEL[device].toLowerCase()}`} value={map.viewers.toLocaleString(undefined)} />
            <Stat label="Clicks recorded" value={map.totalClicks.toLocaleString(undefined)} note={map.totalClicks >= 6000 ? "The latest 6,000 are drawn" : undefined} />
          </Grid>
          <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,980px)_minmax(0,1fr)]">
            <Panel title="Where people clicked" note="Warmer is more clicks. Red rings are clicks on a control that did nothing; dashed amber rings are clicks on something that is not clickable (desktop recordings only). Positions are a share of the page's width and a distance from its top.">
              <div className="p-4">
                <HeatmapCanvas points={map.points} height={map.height} device={device} shot={shot} dead={dead} />
              </div>
            </Panel>
            <div className="space-y-4">
              <Panel title="How far people scrolled" note="Share of visitors who reached each depth">
                <ul className="space-y-2 p-4">
                  {map.reach.map((r) => (
                    <li key={r.at} className="flex items-center gap-3 text-sm">
                      <span className="w-12 tabular-nums text-gray-600">{r.at}%</span>
                      <span className="h-3 flex-1 rounded bg-gray-100"><span className="block h-3 rounded bg-[#0C2340]" style={{ width: `${r.pct}%` }} /></span>
                      <span className="w-14 text-right tabular-nums">{r.pct}%</span>
                    </li>
                  ))}
                </ul>
              </Panel>
              <Panel title="Most clicked" note="By the name the tracker gave each control. Rage clicks are three or more fast clicks in one spot.">
                <DataTable
                  rows={map.topElements}
                  rowKey={(r) => r.name}
                  empty="No clicks on this page."
                  cols={[
                    { head: "Control", cell: (r) => r.name },
                    { head: "Clicks", align: "right", cell: (r) => r.clicks },
                    { head: "Rage", align: "right", cell: (r) => (r.rage ? <span className="text-red-700">{r.rage}</span> : "") },
                  ]}
                />
              </Panel>
            </div>
          </div>
        </>
      )}
      <Panel title="Pages" note="Choose a page to see its heatmap" className="mt-4">
        <DataTable
          rows={paths}
          rowKey={(r) => r.path}
          empty="No pages in this range."
          cols={[
            { head: "Page", cell: (r) => <Link href={`?${q(r.path)}`} className={`font-mono text-xs underline ${r.path === path ? "font-bold text-[#C9A227]" : "text-[#0C2340]"}`}>{r.path}</Link> },
            { head: "Views", align: "right", cell: (r) => r.views },
            { head: "Clicks", align: "right", cell: (r) => r.clicks },
          ]}
        />
      </Panel>
    </>
  )
}
