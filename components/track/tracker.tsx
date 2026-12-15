"use client"

/**
 * Attaches the first-party tracker and reports route changes. Renders nothing.
 * Mounted once in the root layout. The capture itself lives in lib/track/auto.ts
 * so the standalone script (public/trk/trk.js) uses the same code.
 */
import { useEffect } from "react"
import { usePathname } from "next/navigation"

import { pageChanged, startAutoTracking } from "@/lib/track/auto"

export function Tracker() {
  const pathname = usePathname()

  useEffect(() => startAutoTracking(), [])
  useEffect(() => {
    if (pathname) pageChanged(pathname)
  }, [pathname])

  return null
}
