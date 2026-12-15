import type { Metadata } from "next"
import { Suspense } from "react"

import { ConsentBanner } from "@/components/track/consent-banner"
import { Tracker } from "@/components/track/tracker"
import "./globals.css"

export const metadata: Metadata = {
  title: { default: "Pulse Insights", template: "%s · Pulse Insights" },
  description: "Self-hosted, privacy-first analytics with session replay, heatmaps and funnels.",
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-gray-50 font-sans text-gray-900">
        {children}
        <Suspense fallback={null}>
          <Tracker />
        </Suspense>
        <ConsentBanner />
      </body>
    </html>
  )
}
