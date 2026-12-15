"use client"

import { useState } from "react"

import { flush, getVisitorId, rememberEmail, track } from "@/lib/track/client"

/** Demo of the lead flow: a "lead" conversion event plus /api/t/identify, which ties this visitor to the new lead. */
export function DemoLeadForm() {
  const [done, setDone] = useState(false)
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const email = String(data.get("email") ?? "")
    track("lead", { source: "demo_form" })
    flush()
    await rememberEmail(email)
    await fetch("/api/t/identify", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ name: data.get("name"), email, source: "demo_form", visitorId: getVisitorId() }),
    }).catch(() => {})
    setDone(true)
  }
  if (done) return <p className="mt-4 text-sm font-medium text-green-700">Thanks. Open Admin, then Leads, to see where this lead came from.</p>
  return (
    <form onSubmit={submit} className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
      <input name="name" placeholder="Name" className="h-10 rounded-md border border-gray-300 px-3" />
      <input name="email" type="email" required placeholder="you@example.com" className="h-10 rounded-md border border-gray-300 px-3" />
      <button type="submit" data-track="demo_submit" className="h-10 rounded-md bg-indigo-600 px-4 font-medium text-white">Send</button>
    </form>
  )
}
