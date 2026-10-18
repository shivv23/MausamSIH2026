# Mausam — Operations runbook

Last verified: 2026-10-18.

## Live endpoints

- Web: https://mausam-16i.pages.dev/ (Cloudflare Pages project `mausam`, production branch `main`)
- Backend: https://mausam-backend-0jc3.onrender.com/health (Render web service `srv-daono15g1s2s738vfbqg`, `rootDir: backend`, auto-deploys from `main`)
- APK: https://github.com/shivv23/MausamSIH2026/releases/latest/download/Mausam-2.0-Android.apk (release tag `v2.0.0-demo`, asset overwritten in place)

## Keep-awake (two independent layers)

- Cloudflare Worker `mausam-keepawake` — cron `*/10 * * * *`, pings `/health`. Runs indefinitely; no inactivity rules.
- GitHub Actions `.github/workflows/keep-awake.yml` — cron `*/5 * * * *`, pings `/health`. **GitHub auto-disables scheduled workflows after 60 days of repo inactivity** (re-enable manually in the Actions tab if it stops).
- Purpose: the Render free web service spins down after 15 min idle; the pings prevent cold starts.

## Database

- `DATABASE_URL` (Render env var) is the single source of truth for the backend connection; alembic migrations run automatically at container start.
- The migration installs PostGIS (`CREATE EXTENSION IF NOT EXISTS postgis`) — the target Postgres must allow it (Render does; Neon does).
- **Render free Postgres expires 30 days after creation** (`expiresAt` via Render API), then a 14-day grace, then the DB and all data are deleted. Render free has no backups.
- Back up all tables before any DB change (asyncpg/pg_dump export of the `public` schema).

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
