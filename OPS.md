# Mausam — Operations runbook

Last verified: 2026-11-30. Target: all links operational through January 2027 (judging ~Jan 19).

## Live endpoints

- Web: https://mausam-16i.pages.dev/ (Cloudflare Pages project `mausam`, production branch `main`)
- Backend: https://mausam-backend-0jc3.onrender.com/health (Render web service `srv-daono15g1s2s738vfbqg`, `rootDir: backend`, auto-deploys from `main`)
- APK: https://github.com/shivv23/MausamSIH2026/releases/latest/download/Mausam-2.0-Android.apk (release tag `v2.0.0-demo`, asset overwritten in place)

## Keep-awake (two independent layers)

- **Primary (authoritative):** Cloudflare Worker `mausam-keepawake` — cron `*/10 * * * *`, pings `/health`. No expiry, no inactivity rule; runs indefinitely.
- **Redundant:** GitHub Actions `.github/workflows/keep-awake.yml` — cron `*/5 * * * *`, pings `/health`. GitHub auto-disables scheduled workflows after 60 days of repo inactivity, so `.github/workflows/repo-heartbeat.yml` pushes a weekly commit to the dedicated `mausam-heartbeat` branch (no backend redeploy) to keep the repo active through January 2027. If it is ever disabled anyway, the CF Worker alone keeps the service awake.
- Purpose: the Render free web service spins down after 15 min idle; the pings prevent cold starts.
- Render free quota: **750 instance-hours per workspace per month**. Keeping the service awake 24/7 uses at most ~744 h in a 31-day month — under the cap, but little headroom; if usage alerts appear, add a short nightly no-ping window in the Worker (cold starts only in that window).

## Database

- Primary DB: **Neon free Postgres** (project `mausam`, US West Oregon, PG 18), set as `DATABASE_URL` on Render — no expiry. Use the **direct** endpoint (not `-pooler`) so asyncpg prepared statements work.
- Neon free: 100 CU-hours/month and 5 GB egress/month, no project expiry. Compute scales to zero after 5 min idle; the first real query after that takes ~1 s to wake it.
- `/health` does **not** query the database (it reads a cached startup probe flag), so the 10-min keep-alive pings do not wake Neon or consume its CU-hour allowance. Only real traffic (logins/profile sync) does.
- `DATABASE_URL` (Render env var) is the single source of truth for the backend connection; alembic migrations run automatically at container start.
- The migration installs PostGIS (`CREATE EXTENSION IF NOT EXISTS postgis`) — Render and Neon both allow it.
- The old Render free DB expires 30 days after creation (2026-10-21 here), then a 14-day grace, then data deleted. Render free has no backups — keep an external data dump before any DB change (asyncpg/pg_dump export of the `public` schema).

## Re-deploy playbooks

- Web: `cd mobile`, remove `dist` + `.expo`, then
  `npx expo export --platform web --output-dir dist --clear` and
  `npx wrangler pages deploy dist --project-name mausam --branch main`
  (must be `--branch main` — `--branch production` only updates a preview alias; set `CLOUDFLARE_API_TOKEN`).
- Backend: push to `main` (auto-deploy), or `POST /v1/services/<id>/deploys` with a Render PAT, then poll deploy status.
- Android release: JDK 17 required (`org.gradle.java.installations.paths` in `android/gradle.properties`, machine-local, not committed), then `gradlew assembleRelease` and
  `gh release upload v2.0.0-demo <apk> --clobber`.

## Known gotchas

- `mobile/.env` changes are cached by Metro — always `--clear` on export, otherwise the old baked URL ships.
- The Docker CMD silences alembic errors (`2>/dev/null`); after any DB change, verify `/health` reports `"storage":"postgres"` **and** run a login round-trip instead of trusting the deploy.
