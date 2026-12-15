import Link from "next/link"

import { ReplayPlayer } from "@/components/admin/insights/replay-player"
import { Grid, Panel, Stat } from "@/components/admin/insights/ui"
import { EXIT_LABEL, seconds } from "@/lib/track/replay-analysis"
import { replaySummary } from "@/lib/track/reports"

export const metadata = { title: "Session replay" }

export default async function ReplayPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const pageId = decodeURIComponent(id)
  const sum = await replaySummary(pageId)
  const f = sum?.facts
  return (
    <>
      <p className="mb-3 text-sm"><Link href="/admin/insights/sessions" className="text-[#0C2340] underline">← All recordings</Link></p>
      {f && sum && (
        <Panel title={EXIT_LABEL[f.exit]} note={sum.path}>
          <div className="space-y-4 p-4">
            <p className="text-base text-gray-900">{f.headline}</p>
            {sum.note && <p className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700">{sum.note}</p>}
            <Grid cols={4}>
              <Stat label="Time on the page" value={seconds(f.durationMs)} note={f.idleMs > 0 ? `${seconds(f.activeMs)} active` : undefined} />
              <Stat label="Clicks" value={f.clicks} note={f.deadClicks.length ? `${f.deadClicks.length} did nothing` : undefined} />
              <Stat label="Scrolled" value={f.maxScrollPct === null ? "unknown" : `${f.maxScrollPct}%`} />
              <Stat label="Form fields touched" value={f.fieldsTouched} />
            </Grid>
          </div>
        </Panel>
      )}
      <div className="mt-4">
        <Panel title="Recording" note="What the visitor saw: the page, their scrolling and pointer. Typed text is masked. Click a moment to jump to it.">
          <div className="p-4"><ReplayPlayer id={pageId} moments={f?.moments ?? []} /></div>
        </Panel>
      </div>
      {!f && <p className="mt-3 text-sm text-gray-500">This recording has not been analysed yet. That happens about ten minutes after the visit ends.</p>}
    </>
  )
}
