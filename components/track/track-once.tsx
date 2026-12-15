"use client"

import { useEffect, useRef } from "react"

import { track } from "@/lib/track/client"

/**
 * Records one tracker event when the page it sits on is shown (for example
 * `view_content` with the offer and market on a landing page). Renders nothing.
 * Once per mount, so a re-render does not count twice.
 */
export function TrackOnce({ type, props }: { type: string; props?: Record<string, string | number | boolean> }) {
  const done = useRef(false)
  useEffect(() => {
    if (done.current) return
    done.current = true
    track(type, props)
    // props are fixed for the life of the page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return null
}
