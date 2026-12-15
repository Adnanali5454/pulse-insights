"use client"

import { reopenConsent } from "@/lib/track/client"

/** Footer button: lets anyone change their mind about tracking, wherever they are. */
export function TrackingChoices() {
  return (
    <button type="button" onClick={reopenConsent} data-track="tracking_choices" style={{ background: "none", border: 0, padding: 0, font: "inherit", color: "inherit", textDecoration: "underline", cursor: "pointer" }}>
      Tracking choices
    </button>
  )
}
