import Link from "next/link"

import { FilterBar } from "@/components/admin/insights/filter-bar"
import { fmtDateTime, fmtDuration } from "@/components/admin/insights/format"
import { DataTable, Pager, Panel, SiteBadge, baseParams, pageParam } from "@/components/admin/insights/ui"
import { EXIT_LABEL, type ExitReason } from "@/lib/track/replay-analysis"
import { REPLAY_RETENTION_DAYS } from "@/lib/track/replay"
import { PAGE_SIZE, parseFilter, parseReplayOptions, replayInsights, replays } from "@/lib/track/reports"

export const metadata = { title: "Session replays" }

const REASONS: ExitReason[] = ["converted", "form_abandoned", "frustrated", "read_through", "skimmed", "left_early"]
const TONE: Partial<Record<ExitReason, string>> = {
  converted: "bg-emerald-50 text-emerald-800 border-emerald-200",
  form_abandoned: "bg-sky-50 text-sky-800 border-sky-200",
  frustrated: "bg-red-50 text-red-800 border-red-200",
}

const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : "0%")

export default async function SessionsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams
  const f = parseFilter(sp)
  const opts = parseReplayOptions(sp)
  const page = pageParam(sp.page)
  const [{ rows, total, hiddenEmpty }, insights] = await Promise.all([replays(f, page, opts), replayInsights(f)])

  /** This page's address with some filters changed; changing a filter goes back to page one. */
  const href = (change: Record<string, string | null>) => {
    const p = baseParams(sp)
    p.delete("page")
    for (const [k, v] of Object.entries(change)) v === null ? p.delete(k) : p.set(k, v)
    const qs = p.toString()
    return qs ? `?${qs}` : "?"
  }
  const chip = (active: boolean) => `rounded-md border px-3 py-1.5 text-sm transition-colors ${active ? "border-[#0C2340] bg-[#0C2340] text-white" : "border-gray-200 bg-white text-gray-700 hover:border-gray-400"}`
  const exitCount = (r: ExitReason) => insights.byExit.find((e) => e.reason === r)?.n ?? 0

  return (
    <>
      <FilterBar />

      <Panel title="Where visitors leave" note="From every analysed recording in this range, page by page. A bounce is a visit where nothing was touched. A dead end is a click on something that did nothing, or a burst of repeated clicks.">
        <DataTable
          rows={insights.pages}
          rowKey={(r) => `${r.site}${r.path}`}
          empty="Nothing analysed in this range yet. Recordings are analysed about ten minutes after a visit ends."
          cols={[
            { head: "Page", cell: (r) => <Link href={href({ path: r.path })} className="text-[#0C2340] underline"><code className="text-xs">{r.path}</code></Link> },
            { head: "Site", cell: (r) => <SiteBadge site={r.site} /> },
            { head: "Visits", align: "right", cell: (r) => r.visits },
            { head: "Bounced", align: "right", cell: (r) => pct(r.bounced, r.visits) },
            { head: "Left a form", align: "right", cell: (r) => pct(r.formAbandoned, r.visits) },
            { head: "Dead end", align: "right", cell: (r) => pct(r.frustrated, r.visits) },
            { head: "Read it", align: "right", cell: (r) => pct(r.readThrough, r.visits) },
            { head: "Converted", align: "right", cell: (r) => pct(r.converted, r.visits) },
            { head: "Clicks that did nothing", align: "right", cell: (r) => r.deadClicks + r.rageClicks },
            { head: "Average stay", align: "right", cell: (r) => fmtDuration(r.avgSeconds) },
          ]}
        />
      </Panel>

      {insights.deadTargets.length > 0 && (
        <div className="mt-4">
          <Panel title="Clicks that did nothing" note="What visitors clicked and the page never answered. Fix these first: a control that looks clickable and is not, or one that is broken.">
            <DataTable
              rows={insights.deadTargets}
              rowKey={(r) => `${r.site}${r.path}${r.target}${r.kind}`}
              cols={[
                { head: "What was clicked", cell: (r) => <code className="text-xs">{r.target}</code> },
                { head: "Kind", cell: (r) => (r.kind === "no_response" ? "A control that did nothing" : "Not clickable") },
                { head: "Page", cell: (r) => <code className="text-xs">{r.path}</code> },
                { head: "Site", cell: (r) => <SiteBadge site={r.site} /> },
                { head: "Clicks", align: "right", cell: (r) => r.clicks },
                { head: "Recordings", align: "right", cell: (r) => r.recordings },
              ]}
            />
          </Panel>
        </div>
      )}

      <div className="mb-3 mt-6 flex flex-wrap items-center gap-2" role="group" aria-label="Why they left">
        <Link href={href({ exit: null, empty: null })} className={chip(!opts.exit && !opts.empty)}>All with activity</Link>
        {REASONS.map((r) => (
          <Link key={r} href={href({ exit: r, empty: null })} aria-current={opts.exit === r} className={chip(opts.exit === r)}>
            {EXIT_LABEL[r]} <span className="tabular-nums opacity-70">{exitCount(r)}</span>
          </Link>
        ))}
        <Link href={href({ exit: null, empty: opts.empty ? null : "1" })} aria-pressed={!!opts.empty} className={`${chip(!!opts.empty || opts.exit === "bounced")} ml-auto`}>
          {opts.empty ? "Hide" : "Show"} visits with no activity <span className="tabular-nums opacity-70">{opts.empty ? "" : hiddenEmpty}</span>
        </Link>
        {opts.path && <Link href={href({ path: null })} className={chip(true)}>Page: {opts.path} ×</Link>}
      </div>

      <Panel
        title="Session replays"
        note={`Recordings of visits to every public page of all sites, for visitors who allowed tracking. Anything typed into a field is masked in the visitor's browser, so it never reaches us. Kept ${REPLAY_RETENTION_DAYS} days.`}
      >
        <DataTable
          rows={rows}
          rowKey={(r) => r.pageId}
          empty="No recordings match. Visits appear here about ten minutes after they end."
          cols={[
            { head: "When", cell: (r) => <Link href={`/admin/insights/sessions/${encodeURIComponent(r.pageId)}`} className="text-[#0C2340] underline">{fmtDateTime(r.startedAt)}</Link> },
            { head: "Site", cell: (r) => <SiteBadge site={r.site} /> },
            { head: "Page", cell: (r) => <code className="text-xs">{r.path}</code> },
            {
              head: "What happened",
              cell: (r) => (
                <div className="max-w-md space-y-1">
                  <span className={`inline-block rounded border px-1.5 py-0.5 text-xs ${TONE[r.exit] ?? "bg-gray-50 text-gray-700 border-gray-200"}`}>{EXIT_LABEL[r.exit]}</span>
                  <p className="text-sm text-gray-800">{r.headline}</p>
                  {r.note && <p className="text-xs text-gray-500">{r.note}</p>}
                </div>
              ),
            },
            { head: "Dead clicks", align: "right", cell: (r) => (r.deadClicks + r.rageClicks ? <span className="font-medium text-red-700">{r.deadClicks + r.rageClicks}</span> : "") },
            { head: "Stay", align: "right", cell: (r) => fmtDuration(r.seconds) },
            { head: "From", cell: (r) => r.source },
            { head: "Device", cell: (r) => [r.device, r.country].filter(Boolean).join(" · ") || "unknown" },
            { head: "Lead", cell: (r) => (r.converted ? "Yes" : "") },
          ]}
        />
        <Pager page={page} total={total} size={PAGE_SIZE} base={baseParams(sp)} />
      </Panel>
    </>
  )
}
