# Mausam — Operations runbook

Last verified: 2026-11-30. Target: all links operational through January 2027 (judging ~Jan 19).

## Live endpoints

- Web: https://mausam-16i.pages.dev/ (Cloudflare Pages project `mausam`, production branch `main`)
- Backend: https://mausam-backend-0jc3.onrender.com/health (Render web service `srv-daono15g1s2s738vfbqg`, `rootDir: backend`, auto-deploys from `main`)
- APK: https://github.com/shivv23/MausamSIH2026/releases/latest/download/Mausam-2.0-Android.apk (release tag `v2.0.0-demo`, asset overwritten in place)

## Keep-awake (two independent layers)

- **Primary (authoritative):** Cloudflare Worker `mausam-keepawake` — cron `*/10 * * * *`, pings `/health`, except during a deliberate nightly pause **16:00–23:00 UTC (21:30–04:30 IST)**. No expiry, no inactivity rule; runs indefinitely.
- **Redundant:** GitHub Actions `.github/workflows/keep-awake.yml` — cron `*/5 0-15,23 * * *` (same nightly pause). GitHub auto-disables scheduled workflows after 60 days of repo inactivity, so `.github/workflows/repo-heartbeat.yml` pushes a weekly commit to the dedicated `mausam-heartbeat` branch (no backend redeploy) and re-enables `keep-awake.yml` via the Actions API every Monday. If both GHA layers ever fail, the CF Worker alone keeps the service awake.
- Purpose: the Render free web service spins down after 15 min idle; pings prevent cold starts during demo hours. In the nightly pause it spins down and the first request after 23:00 UTC takes ~1 minute (Render shows a loading page).
- **Render free quota: 750 instance-hours per WORKSPACE per month, shared by all free services** (this workspace has 9 services). 24/7 uptime would spend ~744 h and leave almost no room for the other services; if the workspace runs out, Render suspends *all* free web services until the next month. The nightly pause reduces our usage to ~527 h/month, leaving ~223 h of headroom. Check https://dashboard.render.com/billing#included-usage monthly.

## Database

- Primary DB: **Neon free Postgres** (project `mausam`, US West Oregon, PG 18), set as `DATABASE_URL` on Render — no expiry. Use the **direct** endpoint (not `-pooler`) so asyncpg prepared statements work.
- Neon free: 100 CU-hours/month and 5 GB egress/month, no project expiry. Compute scales to zero after 5 min idle; the first real query after that takes ~1 s to wake it.
- `/health` does **not** query the database (it reads a cached startup probe flag), so the 10-min keep-alive pings do not wake Neon or consume its CU-hour allowance. Only real traffic (logins/profile sync) does.
- `DATABASE_URL` (Render env var) is the single source of truth for the backend connection; alembic migrations run automatically at container start.
- The migration installs PostGIS (`CREATE EXTENSION IF NOT EXISTS postgis`) — Render and Neon both allow it.
- The old Render free DB expired 2026-10-21 and is no longer used. Render free has no backups — the pre-migration data dump is at `D:\MausamBackups\mausam_backup_2026-10-18.sql` (verified SHA-256), keep an external dump before any DB change.

## Re-deploy playbooks

- Web: `cd mobile`, remove `dist` + `.expo`, then
  `npx expo export --platform web --output-dir dist --clear` and
  `npx wrangler pages deploy dist --project-name mausam --branch main`
  (must be `--branch main` — `--branch production` only updates a preview alias; set `CLOUDFLARE_API_TOKEN`).
- Backend: push to `main` (auto-deploy is configured), or `POST /v1/services/<id>/deploys` with a Render PAT, then poll deploy status. The last few docs-only pushes did **not** create a Render deploy, so after any real backend change confirm a new deploy appears; if not, trigger it with the API.
- Android release: JDK 17 required (`org.gradle.java.installations.paths` in `android/gradle.properties`, machine-local, not committed), then `gradlew assembleRelease` and
  `gh release upload v2.0.0-demo <apk> --clobber`.

## Known gotchas

- `mobile/.env` changes are cached by Metro — always `--clear` on export, otherwise the old baked URL ships.
- The Docker CMD silences alembic errors (`2>/dev/null`); after any DB change, verify `/health` reports `"storage":"postgres"` **and** run a login round-trip instead of trusting the deploy.
