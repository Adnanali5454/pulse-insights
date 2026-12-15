import type { FunnelStep } from "@/lib/track/reports"

/** The funnel as horizontal bars, each as wide as its share of the first step, with the drop to the next below it. */
export function FunnelBars({ steps }: { steps: FunnelStep[] }) {
  const top = steps[0]?.visitors ?? 0
  return (
    <ol className="space-y-1 p-4">
      {steps.map((s, i) => (
        <li key={s.key}>
          {i > 0 && s.dropped > 0 && (
            <p className="py-1 pl-2 text-xs text-red-700">
              ↓ {s.dropped.toLocaleString(undefined)} did not continue ({(100 - s.stepRate).toFixed(1)}% of the step before)
            </p>
          )}
          <div className="flex items-center gap-3">
            <div className="w-44 shrink-0 text-sm text-gray-700">
              <p className="font-medium text-[#0C2340]">{s.label}</p>
              <p className="text-xs text-gray-500">{s.note}</p>
            </div>
            <div className="relative h-9 flex-1 rounded bg-gray-100" role="img" aria-label={`${s.label}: ${s.visitors} visitors, ${s.overallRate}% of those who visited`}>
              <div className="h-full rounded bg-[#0C2340]" style={{ width: `${top > 0 ? Math.max(s.visitors > 0 ? 1.5 : 0, (s.visitors / top) * 100) : 0}%` }} />
              <span className="absolute inset-y-0 left-2 flex items-center text-sm font-semibold text-white mix-blend-difference">{s.visitors.toLocaleString(undefined)}</span>
            </div>
            <div className="w-24 shrink-0 text-right text-sm tabular-nums text-gray-700">
              {s.overallRate}%
              {i > 0 && <span className="block text-xs text-gray-500">{s.stepRate}% of last</span>}
            </div>
          </div>
        </li>
      ))}
    </ol>
  )
}
