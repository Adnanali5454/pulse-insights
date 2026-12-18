<p align="center">
  <img src="docs/assets/banner.svg" alt="Pulse Insights" width="100%" />
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-0ea5e9?style=flat-square" alt="MIT license" /></a>
  <img src="https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=nextdotjs&logoColor=white" alt="Next.js 16" />
  <img src="https://img.shields.io/badge/PostgreSQL-16-336791?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL" />
  <img src="https://img.shields.io/badge/session%20replay-rrweb-f97316?style=flat-square" alt="rrweb" />
  <img src="https://img.shields.io/badge/tracker-~12%20KB-22c55e?style=flat-square" alt="Tracker size" />
  <img src="https://img.shields.io/badge/tests-204-22c55e?style=flat-square" alt="Tests" />
</p>

<h3 align="center">Self-hosted, privacy-first analytics with session replay, click heatmaps, funnels and lead attribution.</h3>

<p align="center">
One Next.js app and one Postgres database. A 12 KB first-party tracker that needs no tagging.<br/>
Your data stays on your server, visitors who have not consented are counted without identifiers, and every field a visitor types is masked before it leaves the browser.
</p>

---

## Table of contents

- [Why Pulse](#why-pulse)
- [What you get](#what-you-get)
- [How it works](#how-it-works)
- [Quick start](#quick-start)
- [Add it to your site](#add-it-to-your-site)
- [Configuration](#configuration)
- [Privacy and consent](#privacy-and-consent)
- [Scheduled jobs](#scheduled-jobs)
- [Heatmap page pictures](#heatmap-page-pictures)
- [Data model](#data-model)
- [Testing](#testing)
- [Deployment](#deployment)
- [Project layout](#project-layout)
- [Known limits](#known-limits)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [License and credit](#license-and-credit)

---

## Why Pulse

Most teams end up stitching together three products: a page-view counter, a session replay tool and a heatmap tool, each with its own script, its own cookie banner entry and its own copy of your visitors' data. Pulse is all three in one small, self-hosted app.

| | Hosted analytics + replay SaaS | Pulse Insights |
|---|---|---|
| **Where data lives** | Vendor's cloud | Your Postgres |
| **Scripts on your page** | Two or three third-party scripts | One first-party script, ~12 KB, replay loaded lazily |
| **Ad blockers** | Often blocked | Served from your own domain (proxy `/api/t`) |
| **Consent** | Bolted on | Built in: opt-in where the law asks for it, page-view-only counting until then |
| **Tagging** | Manual events | Automatic capture of clicks, fields, sections, videos, scroll and Web Vitals |
| **Leads** | Separate CRM integration | Leads tied to the visitor journey: first source, entry page, visits before converting |
| **Multi-site** | Per-site billing | Any number of sites in one install, one person across them |
| **Cost** | Per-session pricing | Your server |

---

## What you get

### Dashboards (admin → Insights)

| Page | What it answers |
|---|---|
| **Overview** | Visitors, visits, pages per visit, time on site, conversion rate, daily chart, top sources and entry pages, funnel at a glance |
| **Live** | Who is on the site right now, on which page, from which source |
| **Visitors** | Every person (stitched across sites and devices of the same browser), with their full timeline |
| **Sessions** | Every visit, filterable by page, exit reason and frustration signals, each with a **session replay** |
| **Pages** | Views, unique visitors, average time, scroll depth and exits per page |
| **Sources** | Referrers and UTM campaigns, with the leads each one produced |
| **Funnel** | Furthest step reached per visitor, per site, and where visits ended without a lead |
| **Heatmaps** | Click heatmaps per page and device over a real picture of the page, with dead and rage clicks marked |
| **Leads** | Every lead with first source, first campaign, entry page and how many visits it took |
| **Health** | Is each site still being counted? Freshness, consent share and key pages with no views |

### Session replay that tells you what happened

- Recorded with [rrweb](https://github.com/rrweb-io/rrweb), loaded only after the page is idle and only for visitors who allowed full tracking.
- **Every input is masked in the browser** before anything is sent.
- Each recording is analysed automatically: **dead clicks** (nothing answered), **rage clicks**, fields touched, how far the visitor scrolled and why they left.
- Optional **plain-English notes** for each recording from any LLM: Anthropic, OpenAI, or a local model through an OpenAI-compatible server such as Ollama.
- Per-recording and total storage caps, 30-day retention.

### Automatic capture, no tagging

Clicks on anything interactive, form starts and field focus (never values), sections viewed, video plays and completions, scroll depth, outbound links, Core Web Vitals and route changes in single-page apps. Name any element with `data-track="name"` for a stable label; otherwise its `aria-label` or text is used.

---

## How it works

```mermaid
flowchart LR
  subgraph Browser
    T[trk.js / Tracker component<br/>auto-capture, consent, batching]
    R[Replay recorder<br/>rrweb, inputs masked]
  end

  subgraph Pulse["Pulse (Next.js 16)"]
    I[/api/t<br/>events/]
    RP[/api/t/replay<br/>recordings/]
    ID[/api/t/identify<br/>leads/]
    A[Admin: Insights<br/>10 dashboards]
    C[Cron: analysis + retention]
  end

  DB[(PostgreSQL)]
  LLM[Optional LLM<br/>replay notes]
  META[Optional Meta CAPI]

  T -- batched every 3s / on exit --> I
  R -- lazy, consented only --> RP
  T -. your form .-> ID
  I --> DB
  RP --> DB
  ID --> DB
  A --> DB
  C --> DB
  C --> LLM
  I -. consented events .-> META
```

- Events are batched (every 3 seconds, at 20 events, and with `sendBeacon` when the page is hidden) and written in **one round trip per batch**.
- Bots and signed-in admins are dropped at the door, so the numbers mean real visitors.
- A visitor gets a random id in local storage, mirrored in a server-set cookie so cleared storage does not create a new person.
- **Cross-site identity**: links between your configured sites carry a short-lived HMAC-signed token, so the same person is counted once across `example.com` and `docs.example.com`.

---

## Quick start

**Requirements:** Node 20+, PostgreSQL 14+ (Docker works).

```bash
git clone https://github.com/Adnanali5454/pulse-insights.git
cd pulse-insights
npm install
docker compose up -d db              # PostgreSQL on localhost:5432 (user/password/db: app)
cp .env.example .env                 # set ADMIN_PASSWORD, SESSION_SECRET and CRON_SECRET
npm run dev                          # http://localhost:3000
```

The schema is created automatically on the first request. Open http://localhost:3000, accept tracking, click around the demo page and fill in the demo form. Then sign in at http://localhost:3000/admin with your `ADMIN_PASSWORD` and open **Insights**: your own visit is there, with a replay, a heatmap and a lead.

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Builds the standalone tracker (`public/trk/trk.js`), then the app |
| `npm start` | Production server |
| `npm test` | 204 unit and route tests, no database needed |
| `npm run typecheck` | TypeScript, strict |
| `npm run build:tracker` | Rebuild only the standalone tracker |
| `npm run heatmap-shots` | Take the page pictures behind the heatmaps |
| `npm run backfill:replays` | Analyse old recordings after a rules change |

---

## Add it to your site

### Option A: any website (one script tag)

```html
<script type="module" src="https://analytics.example.com/trk/trk.js"></script>
```

The script sends data back to the host it was loaded from. Add every site that embeds it to `NEXT_PUBLIC_TRACK_SITES` so the CORS check lets it through and its sessions are labelled with the right site.

### Option B: first-party proxy (recommended)

Serve the tracker from your own domain so ad blockers and privacy extensions treat it as part of your site. Proxy two paths to Pulse:

```nginx
location /trk/   { proxy_pass https://analytics.example.com/trk/; }
location /api/t  { proxy_pass https://analytics.example.com/api/t; proxy_set_header X-Forwarded-Host $host; }
```

Then load `<script type="module" src="/trk/trk.js"></script>`. Same origin, no CORS, and the visitor cookie works too. With Next.js, the same thing is two `rewrites()` entries.

### Option C: inside a Next.js app

Copy `components/track/` and `lib/track/` into your app and mount `<Tracker />` and `<ConsentBanner />` in the root layout, exactly as `app/layout.tsx` does here.

### Recording leads

When a visitor submits a form, tell Pulse who they became:

```js
track("lead", { source: "contact_form" })            // the conversion event, from lib/track/client
await fetch("/api/t/identify", {
  method: "POST",
  headers: { "Content-Type": "text/plain" },
  body: JSON.stringify({ email, name, source: "contact_form", visitorId: localStorage.getItem("trk_v") }),
})
```

Or call `recordLead()` from `lib/track/contacts.ts` on the server. The Leads page then shows the first source, campaign, entry page and visits before converting for each lead.

---

## Configuration

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `ADMIN_PASSWORD` | yes | Admin sign-in |
| `SESSION_SECRET` | yes | HMAC key for the admin session cookie (32+ characters) |
| `CRON_SECRET` | yes | Bearer token for `/api/cron/*`, also signs cross-site links |
| `NEXT_PUBLIC_SITE_URL` | yes | The default site's URL when only one site is tracked |
| `NEXT_PUBLIC_TRACK_SITES` | no | `main=https://example.com,docs=https://docs.example.com`: several sites, first is the default |
| `TRACK_KEY_PAGES` | no | `main=/,/pricing;docs=/,/guides`: pages the Health page watches |
| `NEXT_PUBLIC_INSIGHTS_TZ` / `_LOCALE` | no | Time zone and number format of the dashboards (default UTC, en-US) |
| `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` / `LLM_BASE_URL` | no | Plain-English replay notes (Anthropic, OpenAI or a local OpenAI-compatible server) |
| `META_PIXEL_ID`, `META_CAPI_TOKEN` | no | Server-side Meta Conversions API for consented conversion events |
| `LOCAL_STORAGE_DIR` | no | Where heatmap page pictures are kept |

`NEXT_PUBLIC_*` values are compiled into the browser tracker at build time, so rebuild after changing them.

---

## Privacy and consent

- **Opt-in where the law asks for it.** Visitors from the EU, EEA, UK and Switzerland, and anyone whose country is unknown, see a consent banner. Until they agree, only anonymous page views are counted: no visitor id, no session, no replay.
- **Opt-out everywhere else**, with a "Tracking choices" link that reopens the banner at any time.
- Country comes from your edge's header (Cloudflare, Vercel, CloudFront or your own proxy); Pulse never looks up IP addresses.
- **Inputs are masked in the browser** in every recording. Admin, portal, checkout and unsubscribe pages are never recorded.
- Email and phone given to the browser tracker are **hashed** before being kept for matching; nothing is sent in the clear.
- Retention: events and sessions 13 months, recordings 30 days, with a total storage cap for recordings.
- Third-party forwarding (Meta Pixel, Google tag) happens only if your page already loads those tags and only for consented visitors.

---

## Scheduled jobs

Call these with `Authorization: Bearer $CRON_SECRET` from any scheduler (cron, systemd timer, GitHub Actions, a hosted cron service):

| Endpoint | Suggested schedule | What it does |
|---|---|---|
| `GET /api/cron/replay-analysis` | every 5 minutes | Analyses finished recordings (dead and rage clicks, exit reason) and writes optional AI notes |
| `GET /api/cron/tracking-cleanup` | daily | Applies retention, caps replay storage, removes orphaned summaries |

```cron
*/5 * * * * curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://analytics.example.com/api/cron/replay-analysis
15 3 * * *  curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://analytics.example.com/api/cron/tracking-cleanup
```

---

## Heatmap page pictures

Heatmaps are drawn over a full-page screenshot of the page, taken at the exact width the clicks were recorded for (phone, tablet, desktop). Take them after each deploy:

```bash
npx playwright install chromium     # once
npm run heatmap-shots               # every viewed page of every site, three devices each
```

The headless browser identifies itself as a robot, so these visits are never counted.

---

## Data model

| Table | Holds |
|---|---|
| `trk_sessions` | One row per visit: entry page, referrer, UTM, device, country, counts, scroll, converted |
| `trk_events` | One row per event (JSON props), written in batches |
| `trk_visitors` | One row per visitor id, with first touch and the canonical id that joins the same person across sites |
| `trk_replays` | Recording chunks (rrweb events), per page view |
| `trk_replay_summary` | What each recording shows, plus the optional AI note |
| `contacts` | Leads, linked from `trk_visitors.contact_id` |

All statements are idempotent and run on boot, so upgrades need no migration step. One events table is fine to tens of millions of rows; partition by time beyond that.

---

## Testing

```bash
npm test
```

204 tests cover the event and replay validators, consent rules, signed cross-site links, multi-site labelling and CORS, report filters, replay analysis (dead and rage clicks, exit reasons), retention, the ingest routes (bots, admins, size limits, rate limiting, database failures) and the browser client's batching. No database or network is needed.

---

## Deployment

```bash
docker compose --profile full up -d --build
```

The image is a standalone Next.js build running as a non-root user. Mount a volume at `/app/public/uploads` to keep heatmap pictures (the compose file does). Put it behind any HTTPS reverse proxy, point your sites at it with Option A or B above, and add the two cron calls.

---

## Project layout

```
app/
  api/t/              ingest: events, replay, identify, config, cross-site link
  api/cron/           replay analysis and retention
  admin/insights/     the ten dashboards
components/
  track/              Tracker, consent banner, tracking choices, demo lead form
  admin/insights/     charts, filter bar, funnel bars, heatmap canvas, replay player
lib/
  track/              client, auto-capture, replay, analysis, reports, consent, visitor identity, schema
  sites.ts            multi-site configuration
  ai/llm.ts           provider-agnostic LLM call for replay notes
  meta/               optional Meta Conversions API
scripts/              tracker build, heatmap pictures, replay backfill
tests/                Vitest
```

---

## Known limits

Being upfront saves you time:

- **One admin only.** Multi-user admin with roles is on the roadmap.
- **Not built yet:** goals and custom funnels defined in the admin, a weekly email digest, and CSV export or a read-only API.
- **Traffic size.** One events table is fine to tens of millions of rows. Beyond that you should partition it by time.
- **Needs Node 20+ and PostgreSQL 14+.**

Found a gap? [Open an issue](https://github.com/Adnanali5454/pulse-insights/issues).

## Roadmap

- [ ] Goals and custom funnels defined in the admin
- [ ] Weekly email digest
- [ ] Time-partitioned events table for very high traffic
- [ ] Export to CSV and a read-only API
- [ ] Multi-user admin with roles

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Keep `npm run typecheck` and `npm test` green, add tests beside the code you change, and never commit real visitor data.

---

## License and credit

Released under the [MIT License](LICENSE). Copyright © 2026 **Syed Ali Adnan**.

You are free to use, modify and distribute this software, including commercially. If you use Pulse Insights or build on it, please credit **Syed Ali Adnan** with a link to [github.com/Adnanali5454](https://github.com/Adnanali5454) and keep the copyright notice in copies of the code.
