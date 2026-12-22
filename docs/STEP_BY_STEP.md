# Set up Pulse Insights, step by step

Pulse Insights is session replays, heatmaps and funnels on your own server. It is free and open source. This guide is for people who have not done this before.

## 1. Install three free tools

| Tool | Why you need it | Check it works |
|---|---|---|
| [Git](https://git-scm.com/downloads) | Downloads the code | `git --version` |
| [Node.js](https://nodejs.org) 20 or newer | Runs the app | `node -v` |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) | Runs the database | `docker ps` |

Open Docker Desktop once and leave it running. Then open a terminal: **Terminal** on Mac or Linux, **Git Bash** on Windows (it comes with Git).

## 2. Download Pulse Insights

```bash
git clone https://github.com/Adnanali5454/pulse-insights.git
cd pulse-insights
```

## 3. Make your settings file

```bash
cp .env.example .env
```

Open the new `.env` file in any text editor and set these lines:

| Line | What to put |
|---|---|
| `ADMIN_PASSWORD` | A long password only you know. You sign in with it. |
| `SESSION_SECRET` | A long random value (see below). |
| `CRON_SECRET` | Another long random value. |

To make a long random value, run this and copy the result:

```bash
openssl rand -hex 32
```

Never share your `.env` file or upload it to GitHub.

## 4. Start it

```bash
docker compose up -d db
npm ci
npm run dev
```

The first page takes a few seconds to open. The database tables are created for you.

## 5. Open it

- Demo page: http://localhost:3000
- Admin: http://localhost:3000/admin (sign in with your `ADMIN_PASSWORD`)

## 6. Your first five minutes

1. Open the demo page, accept tracking, click around and fill in the form.
2. Sign in to the admin and open **Insights**.
3. Open **Sessions** and play back your own visit.
4. Open **Heatmaps** to see where you clicked.
5. Open **Funnel** to see how far you got.

## 7. When you are ready for real people

The app has to run on a computer that is always on, such as a small cloud server. On that server set `NEXT_PUBLIC_SITE_URL` to your real https address and choose a new `ADMIN_PASSWORD`. Change the database password in `docker-compose.yml` (it is there twice), then run:

```bash
docker compose --profile full up -d --build
```

Put it behind https (Caddy, Nginx or a Cloudflare Tunnel all work) and back up the database. To track another website, follow the tracker section in the [README](../README.md). Tell your visitors what you record and ask for consent where the law needs it.

## If something goes wrong

| What you see | What to do |
|---|---|
| `Cannot connect to the Docker daemon` | Open Docker Desktop, wait until it says it is running, then try again. |
| `port is already allocated` (5432) | Another database is using that port. In `docker-compose.yml` change `"5432:5432"` to `"5433:5432"`, and in `.env` change `localhost:5432` to `localhost:5433`. |
| `Port 3000 is in use` | Next.js picks the next free port and prints it. Use the address it prints, and set the same one in `.env`. |

## Good to know

- One admin login.
- No CSV export or weekly email yet.

The steps up to opening the app were run on a clean copy on 22 December 2026, with a separate test database.

## Stuck?

- Open an [issue](https://github.com/Adnanali5454/pulse-insights/issues) and say which step you were on.
- Want it set up for you? Visit [landingease.com](https://landingease.com).
