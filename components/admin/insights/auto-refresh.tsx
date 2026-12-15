"use client"

import { useRouter } from "next/navigation"
import { useEffect } from "react"

/** Re-reads the page's data every few seconds (the Live page). Pauses while the tab is hidden. */
export function AutoRefresh({ seconds = 15 }: { seconds?: number }) {
  const router = useRouter()
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === "visible" && router.refresh(), seconds * 1000)
    return () => clearInterval(t)
  }, [router, seconds])
  return null
}
