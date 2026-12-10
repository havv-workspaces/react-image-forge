# Deploying react-image-forge

Deployment is manual and owner-only. Nothing here runs automatically, and no agent runs `--remote` commands.

## Free-plan check (Cloudflare docs, read 2026-12-08)

Source: <https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/>

- Requests for static assets are free and unlimited; only requests that invoke Worker code count toward the Free plan limit of 100,000 per day.
- With `run_worker_first = ["/api/*"]` (set in `wrangler.toml`), only `/api/*` requests invoke the Worker. If the daily limit is exceeded, those requests get 429; static files keep being served from the platform.
- `public/_headers` applies to Worker static assets: verified locally with `wrangler dev --local` (the CSP, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` and HSTS headers were present on `/`, and the e2e test `security headers present` passed against `http://127.0.0.1:8788`). The docs page above does not state it explicitly, so the headers were also checked on the live URL after the first deploy (2026-12-09, `https://image-forge.havv-tools.workers.dev`): `GET /` returns 200 with the same CSP, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` and HSTS headers; `/assets/*` (js, worker, `.wasm` as `application/wasm`) is `public, max-age=31536000, immutable`; `GET /api/foo` is 404, `GET` and `PUT` on `/api/events` are 405 with `Allow: POST`, and an empty `POST` is 400.

Result: the single-Worker setup stays; the Cloudflare Pages fallback is not needed.

## Local integration (Windows, no Docker)

```
pnpm install --ignore-workspace
pnpm forge:fetch            # forge.version = "local" copies ../../../rust/apps/image-forge builds
pnpm build
pnpm exec wrangler d1 migrations apply image-forge --local
pnpm exec wrangler dev --local --port 8788
# in another shell
# cmd.exe:    set "PLAYWRIGHT_BASE_URL=http://127.0.0.1:8788" && pnpm exec playwright test
# PowerShell: $env:PLAYWRIGHT_BASE_URL='http://127.0.0.1:8788'; pnpm exec playwright test
# bash:       PLAYWRIGHT_BASE_URL=http://127.0.0.1:8788 pnpm exec playwright test
pnpm exec wrangler d1 execute image-forge --local --command "SELECT * FROM daily_stats"
```

Ports: 4180 (preview), 8788 (wrangler). Never 5173.

## First deploy (owner)

1. `pnpm exec wrangler login` (or create an API token, below).
2. Create the D1 database `image-forge` (dashboard: Storage & databases > D1, or `pnpm exec wrangler d1 create image-forge`) and put its `database_id` in `wrangler.toml`. Done for the owner's account: the committed id is the real production database. It is an identifier, not a secret, but any `--remote` command (and `wrangler deploy`) now touches production, so only the owner or the manual Deploy workflow runs them. Local runs (`wrangler dev --local`, `d1 ... --local`) never reach Cloudflare. A fork must replace the id with its own database.
3. Cloudflare dashboard > My Profile > API Tokens > Create Token (custom): permissions `Account / Workers Scripts / Edit` and `Account / D1 / Edit`, scoped to your account only. No zone permissions are needed until you add a custom domain.
4. GitHub repo > Settings > Secrets and variables > Actions: add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Create an environment `production` limited to the `main` branch.
5. Pin the release: set `forge.version` to the release tag of `havv-workspaces/rust-image-forge`, run `pnpm forge:fetch --pin`, compare the hashes in `forge.sha256` with the Release page, then commit it. CI and Deploy also run `forge:fetch --verify-attestation` (`gh attestation verify` of each tarball against the Rust repo's release workflow; needs the workflow's `GH_TOKEN`), which works from v0.2.0 on. `forge:fetch` trusts only this committed file, not the Release's own `SHA256SUMS`, so replacing release assets later cannot ship code to production. (Not `local`; CI fails fast on `local` because a runner cannot see this machine's Rust build, so CI stays red until the first Release of the Rust repo exists and its tag is committed here), merge `dev` into `main`, then run the **Deploy** workflow by hand.

The deploy workflow runs the CI job, applies D1 migrations with `--remote`, then `wrangler deploy`.

## Reading the stats

```
wrangler d1 execute image-forge --remote --command "SELECT day, src, dst, ok, failed FROM daily_stats ORDER BY day DESC"
```

Rows older than 7 days are removed by the daily cron (`17 3 * * *`). Only counters are stored: no IP, user agent, file name or size.

## Status (2026-12-09)

Deployed once by the owner with the manual **Deploy** workflow: `https://image-forge.havv-tools.workers.dev` (Worker `image-forge`, D1 database `image-forge`). Nothing deploys on push or merge: `deploy.yml` runs only on `workflow_dispatch`, on `main`, in the `production` environment (secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, allowed branch `main`). `ci.yml` runs on pushes to `dev` and on pull requests only.

To ship a change: work on `dev` (CI must be green), open a pull request `dev` to `main`, merge it, then run **Actions > Deploy** on `main`. A change in the Rust repo reaches the site only through a new Release of `rust-image-forge`, then `forge.version` and `forge.sha256` here (`pnpm forge:fetch --pin`, compare the hashes with the Release page), then a Deploy.

## Abuse protection

`POST /api/events` is unauthenticated by design (no IP or User-Agent is read or stored). A script could burn the free 100,000 Worker requests per day (over the limit only `/api/*` answers 429; static files and conversion keep working) and add junk counters. Counters are advisory only; losing beacons never affects conversion.

Not configured yet. Cloudflare's WAF rate-limiting rules are zone-level and the site runs on a `workers.dev` address, which is not a zone of the account, so the dashboard rule suggested earlier probably cannot be created until a custom domain is attached (not verified: confirm in the dashboard under Security > WAF, which needs a domain to be selected). Options when it matters: a custom domain plus a WAF rate-limiting rule for `URI Path starts with /api/`, or the Workers Rate Limiting binding (`[[ratelimits]]` in `wrangler.toml`, called from the Worker; needs a change in the Rust Worker and a new Release).

## Dependency updates (Dependabot)

Dependabot opens weekly pull requests against `dev` in both repos and security updates against the default branch. Merging one into `dev` only changes `dev`; it does not publish or deploy anything. Rules of thumb:

- Merge only when CI is green. Development-only packages (for example `criterion`, benchmarks) are low risk.
- The SVG packages (`resvg`, `usvg`, `svgtypes`, `roxmltree`) are the security boundary for SVG input (see the core repo's SVG limits): update them together in one change and re-run the whole SVG test suite and the fuzz smoke test before merging. Do not merge them one by one.
- A major version of a tool (for example `vitest` 4 to 5) needs its own check; if CI is red, leave it.
