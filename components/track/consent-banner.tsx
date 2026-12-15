"use client"

/**
 * Shown only where consent is required first (the tracker decides). Until the
 * visitor chooses, only anonymous page counts are recorded.
 * Above every other floating piece (the lead bar is z 9998), or its buttons cannot be tapped.
 * Paper and ink in both themes: a legal notice must stay readable, so it does not follow the dark twin.
 */
import { useEffect, useRef, useState } from "react"

import { onConsentNeeded, setConsent } from "@/lib/track/client"

export function ConsentBanner() {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => onConsentNeeded(() => setOpen(true)), [])
  // Publishes the notice's height (and its gap to the edge) so a full-screen hero can leave room for it on phones.
  useEffect(() => {
    const el = box.current
    if (!open || !el) return
    const root = document.documentElement
    const set = () => root.style.setProperty("--consent-h", `${el.offsetHeight + 16}px`)
    set()
    const ro = new ResizeObserver(set)
    ro.observe(el)
    return () => { ro.disconnect(); root.style.removeProperty("--consent-h") }
  }, [open])
  if (!open) return null
  const choose = (granted: boolean) => {
    setConsent(granted)
    setOpen(false)
  }
  return (
    <div ref={box} role="dialog" aria-label="Cookies and tracking" className="fixed inset-x-4 bottom-4 z-[10000] mx-auto max-w-xl rounded-2xl border border-[rgba(20,35,59,.18)] bg-[#fdfbf7] p-4 text-sm text-[#14233b] shadow-[0_8px_24px_rgba(20,35,59,.12)]">
      <p>
        We use cookies to see which pages help and to measure our ads. Nothing is recorded about you until you agree. <a href="/privacy" className="underline">Privacy</a>
      </p>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={() => choose(true)} data-track="consent_accept" className="h-10 rounded-[10px] bg-[#14233b] px-4 text-[#f7f4ee]">Accept</button>
        <button type="button" onClick={() => choose(false)} data-track="consent_decline" className="h-10 rounded-[10px] border border-[rgba(20,35,59,.18)] px-4">Decline</button>
      </div>
    </div>
  )
}
