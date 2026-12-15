import Link from "next/link"
import { redirect } from "next/navigation"

import { requireAdmin } from "@/lib/admin-auth"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

const NAV = [
  ["Overview", "/admin/insights"],
  ["Live", "/admin/insights/live"],
  ["Visitors", "/admin/insights/visitors"],
  ["Sessions", "/admin/insights/sessions"],
  ["Pages", "/admin/insights/pages"],
  ["Sources", "/admin/insights/sources"],
  ["Funnel", "/admin/insights/funnel"],
  ["Heatmaps", "/admin/insights/heatmaps"],
  ["Leads", "/admin/insights/leads"],
  ["Health", "/admin/insights/health"],
] as const

/** Every Insights page reads private visitor data, so the check is made once here, before any query runs. */
export default async function InsightsLayout({ children }: { children: React.ReactNode }) {
  const auth = await requireAdmin()
  if (auth) redirect("/admin/login")
  return (
    <div className="min-h-screen">
      <header className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 md:px-8">
          <Link href="/admin/insights" className="text-base font-semibold text-[#0C2340]">
            Pulse Insights
          </Link>
          <nav className="flex flex-wrap gap-1 text-sm">
            {NAV.map(([label, href]) => (
              <Link key={href} href={href} className="rounded-md px-2.5 py-1.5 text-gray-600 hover:bg-gray-100 hover:text-gray-900">
                {label}
              </Link>
            ))}
          </nav>
        </div>
      </header>
      <div className="mx-auto w-full max-w-7xl px-4 py-6 md:px-8">{children}</div>
    </div>
  )
}
