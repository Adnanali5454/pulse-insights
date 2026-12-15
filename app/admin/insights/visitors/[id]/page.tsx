import Link from "next/link"

import { fmtDateTime, fmtTime, shortId } from "@/components/admin/insights/format"
import { Empty, Panel, SiteBadge } from "@/components/admin/insights/ui"
import { timeline } from "@/lib/track/reports"

export const metadata = { title: "Visitor" }

const PLAIN: Record<string, string> = {
  page_view: "Opened",
  page_leave: "Left",
  click: "Clicked",
  outbound: "Followed a link out to",
  form_start: "Started a form",
  field_focus: "Touched a field",
  form_submit: "Sent a form",
  form_abandon: "Left a form unfinished",
  lead: "Left their details",
  subscribe: "Subscribed",
  contact: "Sent a message",
  schedule: "Booked a call",
  intake_start: "Started the scoping questions",
  intake_step: "Answered a scoping question",
  outline_viewed: "Saw their outline",
  view_content: "Viewed the offer",
  rage_click: "Clicked repeatedly",
  copy: "Copied text",
  error: "Hit an error",
}

function detail(type: string, props: Record<string, unknown> | null): string {
  if (!props) return ""
  const v = (k: string) => (props[k] != null ? String(props[k]) : "")
  if (type === "click") return v("name") || v("text")
  if (type === "page_leave") return `after ${Math.round(Number(props.ms ?? 0) / 1000)}s, scrolled ${v("scroll")}%`
  if (type === "outbound") return v("href")
  if (type.startsWith("form") || type === "field_focus") return [v("form"), v("field")].filter(Boolean).join(" · ")
  if (type === "intake_step") return `step ${v("step")}`
  return Object.entries(props).slice(0, 3).map(([k, x]) => `${k}: ${x}`).join(", ")
}

export default async function VisitorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const t = await timeline(decodeURIComponent(id))
  return (
    <>
      <p className="mb-3 text-sm"><Link href="/admin/insights/visitors" className="text-[#0C2340] underline">← All visitors</Link></p>
      <div className="mb-4 rounded-lg border border-gray-200 bg-white p-4">
        <p className="text-xs uppercase tracking-wide text-gray-500">Visitor</p>
        <p className="font-mono text-lg text-[#0C2340]" title={t.person}>{shortId(t.person)}</p>
        <p className="mt-1 break-all text-xs text-gray-500">{t.ids.length > 1 ? `Seen as ${t.ids.length} ids: ${t.ids.join(", ")}` : t.person}</p>
        <p className="mt-2 text-sm">
          {t.contact ? (
            <>Became a contact: <Link href={`/admin/crm/${t.contact.id}`} className="font-medium underline">{t.contact.name || t.contact.email || t.contact.phone}</Link>{t.contact.email && t.contact.name ? ` (${t.contact.email})` : ""}</>
          ) : (
            <span className="text-gray-500">Has not given any details.</span>
          )}
        </p>
      </div>
      {t.sessions.length === 0 && <Empty>No visits recorded for this id.</Empty>}
      <div className="space-y-4">
        {t.sessions.map((s) => (
          <Panel key={s.id} title={`${fmtDateTime(s.firstSeen)} · from ${s.source}`} note={[s.device, s.country, s.entryPath && `entered on ${s.entryPath}`].filter(Boolean).join(" · ")}>
            <div className="flex items-center gap-2 px-4 pt-3"><SiteBadge site={s.site} /></div>
            <ol className="px-4 py-3 text-sm">
              {s.events.length === 0 && <li className="text-gray-500">No actions recorded.</li>}
              {s.events.map((e, i) => (
                <li key={i} className="flex gap-3 border-b border-gray-50 py-1.5 last:border-0">
                  <time className="w-24 shrink-0 text-xs tabular-nums text-gray-500">{fmtTime(e.ts)}</time>
                  <span className="w-48 shrink-0">{PLAIN[e.type] ?? e.type.replace(/_/g, " ")}</span>
                  <code className="min-w-0 flex-1 break-all text-xs">{e.path}</code>
                  <span className="min-w-0 flex-1 break-words text-xs text-gray-500">{detail(e.type, e.props)}</span>
                </li>
              ))}
            </ol>
          </Panel>
        ))}
      </div>
    </>
  )
}
