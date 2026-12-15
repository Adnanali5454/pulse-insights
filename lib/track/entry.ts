/**
 * Standalone tracker for any website, framework or not.
 * Built into public/trk/trk.js by scripts/build-tracker.mjs. Add it to a page with
 *
 *   <script type="module" src="https://analytics.example.com/trk/trk.js"></script>
 *
 * It sends data back to the host it was loaded from. When your site proxies /api/t to
 * this app (recommended: first-party, ad-blocker friendly), add data-same-origin to the
 * script tag... or simply load the script through the proxy too, and the origin matches.
 * Same capture, consent rules and batching as the Next integration (lib/track/auto.ts,
 * lib/track/client.ts).
 *
 * Single-page apps change routes with the History API, so route changes are seen by
 * wrapping pushState and replaceState and listening for popstate.
 */
import { pageChanged, startAutoTracking } from "@/lib/track/auto"
import { setEndpoint } from "@/lib/track/endpoint"
import { captureUtm } from "@/lib/track/utm"

declare global {
  interface Window {
    __trkLoaded?: boolean
  }
}

function configureEndpoint() {
  try {
    const own = new URL(import.meta.url).origin
    const sameOrigin = document.querySelector("script[data-same-origin][src*='/trk/trk.js']")
    if (!sameOrigin && own !== location.origin) setEndpoint(own)
  } catch {
    // keep the same-origin default
  }
}

function boot() {
  if (window.__trkLoaded) return
  window.__trkLoaded = true
  configureEndpoint()
  captureUtm()
  startAutoTracking()

  let last = ""
  const report = () => {
    const path = location.pathname
    if (path === last) return // replaceState for a hash or query change is not a new page
    last = path
    captureUtm()
    pageChanged(path)
  }
  for (const method of ["pushState", "replaceState"] as const) {
    const original = history[method]
    history[method] = function (this: History, ...args: Parameters<History["pushState"]>) {
      const result = original.apply(this, args)
      queueMicrotask(report)
      return result
    } as typeof original
  }
  window.addEventListener("popstate", report)
  report()
}

if (typeof window !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, { once: true })
  else boot()
}
