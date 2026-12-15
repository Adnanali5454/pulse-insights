import Link from "next/link"

import { DemoLeadForm } from "@/components/track/demo-lead-form"
import { TrackingChoices } from "@/components/track/tracking-choices"

/**
 * A small public demo page. It is tracked like any other page, so after a few clicks the admin
 * shows real data: Overview, Live, Sessions with replay, Heatmaps, Funnel and Leads.
 */
export default function Home() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-16">
      <p className="text-sm font-medium uppercase tracking-wide text-indigo-600">Pulse Insights</p>
      <h1 className="mt-2 text-4xl font-bold tracking-tight">This page is being measured.</h1>
      <p className="mt-4 text-lg text-gray-600">
        Click around, scroll, fill in the form, then open the <Link href="/admin/insights" className="font-medium text-indigo-600 underline">admin</Link> to see your own
        visit: the live view, a session replay, a click heatmap and the funnel.
      </p>

      <section className="mt-10 grid gap-4 sm:grid-cols-3">
        {["Pricing", "Features", "Docs"].map((label) => (
          <button key={label} type="button" data-track={`demo_${label.toLowerCase()}`} className="rounded-xl border border-gray-200 bg-white p-5 text-left shadow-sm transition hover:border-indigo-300">
            <span className="block text-base font-semibold">{label}</span>
            <span className="mt-1 block text-sm text-gray-500">A button the tracker names from data-track.</span>
          </button>
        ))}
      </section>

      <section className="mt-10 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
        <h2 className="text-xl font-semibold">Become a lead</h2>
        <p className="mt-1 text-sm text-gray-500">Field values never leave the browser in a recording; they are masked before anything is sent.</p>
        <DemoLeadForm />
      </section>

      <div className="mt-16 space-y-4 text-gray-600">
        {Array.from({ length: 6 }, (_, i) => (
          <p key={i}>
            Section {i + 1}. Scroll depth, time on page and the sections people actually read are measured automatically, with no tagging. Keep scrolling to see the
            scroll-depth chart move.
          </p>
        ))}
      </div>

      <footer className="mt-16 border-t border-gray-200 pt-6 text-sm text-gray-500">
        <TrackingChoices />
      </footer>
    </main>
  )
}
