# Production deployment runbook

This runbook prepares the application for Vercel and Supabase. It does not
create a Supabase project, set Vercel secrets, or deploy on your behalf.
Production credentials must be entered directly into the trusted provider
dashboards and must never be committed to this repository.

## 1. Prepare Supabase production

1. Create a dedicated Supabase production project and record its project ref.
2. Obtain the project URL, publishable key, and server-only service key from the Supabase
   project settings.
3. Keep the service-role key server-only. Do not set it as a `NEXT_PUBLIC_*`
   variable or send it to the browser.
4. Authenticate the Supabase CLI, link the intended project, and inspect the
   migration plan before applying:

   ```powershell
   node .\node_modules\supabase\dist\supabase.js login
   node .\node_modules\supabase\dist\supabase.js link --project-ref <project-ref>
   node .\node_modules\supabase\dist\supabase.js db push
   ```

5. Apply all ten migrations to a disposable Supabase/PostgreSQL project
   first. Confirm the expected tables, indexes, triggers, grants, RLS policies,
   and security-definer lock functions before applying to production.
6. Do not run `db push` against production until the CLI is linked to the
   intended project and the change plan has been reviewed.

The migrations configure public read-only access to rates/history. Scraper
logs and ETL/admin writes use the server-only service role. See
[database-schema.md](./database-schema.md).

## 2. Configure deployment environment

Add these values as **Production** environment variables in Vercel. Use
separate Supabase projects and separate secrets for Preview where preview
deployments are enabled.

| Variable | Required | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Production Supabase project URL. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Yes | Used by public read handlers under RLS. |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Server-only ETL/admin writes, scraper-log reads, and lock RPCs. |
| `CRON_SECRET` | Yes | High-entropy bearer value for Vercel Cron. Use at least 16 characters; generate a random value. |
| `MARKET_DATA_ADMIN_SECRET` | Yes for admin | High-entropy and distinct from `CRON_SECRET`. Protects administrator login/session and manual sync. |
| `MARKET_DATA_CORS_ORIGINS` | Recommended | Comma-separated exact origins, no trailing slash; e.g. `https://publisher.example,https://client.example`. |
| `METALPRICE_API_KEY` | Optional | Enables the secondary metals provider. |
| `COINGECKO_API_KEY` | Optional | CoinGecko demo key, if configured. |
| `MARKET_DATA_CURRENCY_FOREXPK_PERMITTED` | Conditional | Set `true` only after obtaining prior written permission for commercial use. |
| `MARKET_DATA_SBP_M2M_PDF_URL` | Optional | Manually selected official SBP M2M PDF URL; automatic publication discovery is not implemented. |
| `MARKET_DATA_ALLOWED_HOSTS` | Conditional | Comma-separated hostnames for configured external adapters. |

The SBP PDF parser uses PDF.js and requires Node.js 20.16 or newer.

Use the placeholder-only [`.env.example`](../.env.example) for local setup.
Provider URLs, field paths/selectors, expected symbol lists, freshness
overrides, and movement thresholds are documented in
[market-data-etl.md](./market-data-etl.md). Never place API keys in provider
URLs; configured adapters sanitize query credentials from attribution URLs.

Generate `CRON_SECRET` and `MARKET_DATA_ADMIN_SECRET` independently using a
trusted password manager or secret generator. Do not share either secret in
chat, source control, deployment logs, or browser code.

## 3. Deploy to Vercel

1. Import the repository into Vercel and select the repository root as the
   project root.
2. Use the detected Next.js framework settings. The build command is
   `npm run build`; the package scripts include lint and Vitest checks.
3. Add the environment variables above to the Production environment before
   the first production deployment. Redeploy after changing environment
   settings.
4. Review the project plan's function duration and Cron limits. The sync
   handlers declare `maxDuration = 300`; the deployed plan must permit that
   duration.
5. Deploy and wait for the production build to complete. Confirm the domain,
   TLS, and environment scope before testing.

## 4. Cron schedules and synchronization

`vercel.json` registers these schedules (UTC):

| Category | Schedule |
| --- | --- |
| Gold | 00:00 daily |
| Silver | 04:00 daily |
| Currency | 08:00 daily |
| Petroleum | 12:00 daily |
| Cryptocurrency | 16:00 daily |
| PSX | 20:00 Monday–Friday |

Vercel Cron invokes `GET /api/cron/sync?category=...`; the handler authenticates
the bearer token against `CRON_SECRET`. The endpoint also accepts protected
`POST` requests for category or full synchronization. Database leases prevent
overlapping category/full jobs, and job/provider outcomes are written to
`scraper_logs`.

These checked-in schedules are daily and are not a real-time refresh cadence.
Default acceptance ages are five minutes for crypto, 30 minutes for metals,
24 hours for currency, 30 days for petroleum, and 72 hours for stock. An
expired observation is shown as stale. If the deployment needs current
crypto/metals data, select a plan or authorized scheduler that can run jobs
frequently enough; do not extend freshness thresholds to make old data appear
live. Vercel's published Cron limits list Hobby at once daily per cron job with
±59-minute precision, and Pro/Enterprise at once per minute with per-minute
precision; the six checked-in jobs fit the Hobby frequency limit. Cron
invocations also count against function usage and duration limits. See
[Cron usage and pricing](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing)
and [Function limits](https://vercel.com/docs/functions/limitations) before
selecting a plan or updating schedules.

## 5. Configure CORS

Public read handlers allow `GET` and `OPTIONS`, do not allow credentials, and
default to `Access-Control-Allow-Origin: *` when
`MARKET_DATA_CORS_ORIGINS` is unset or empty. For production integrations,
configure an explicit comma-separated allowlist of exact origins.

The ticker iframe itself loads as a page; CORS is relevant to API access from
external JavaScript clients, not ordinary iframe rendering. Admin and sync
routes do not enable public CORS.

## 6. External ticker embedding

The widget-only response header permits HTTP/HTTPS parent origins via
`Content-Security-Policy: frame-ancestors http: https:`. It is scoped to
`/widget/ticker`, not API/admin routes. The widget calls only public
`/api/ticker`; it does not expose a secret or service-role key.

Embed with the deployed host:

```html
<iframe
  src="https://YOUR_DEPLOYED_HOST/widget/ticker?theme=dark"
  title="Financial market ticker"
  loading="lazy"
  referrerpolicy="strict-origin-when-cross-origin"
  style="display:block;width:100%;height:101px;border:0"
></iframe>
```

Use `?theme=light` for a light background. A publisher using a restrictive CSP
must allow the deployment host in its `frame-src`. The deployment's framing
header can be narrowed to named parent origins if the widget should not be
embeddable by every HTTP/HTTPS site.

## 7. Production smoke tests

Set a local shell variable `BASE_URL` to the deployed HTTPS origin. Do not
paste credentials into a shared shell or log them. Public endpoint checks:

```powershell
$base = "https://YOUR_DEPLOYED_HOST"
Invoke-RestMethod "$base/api/rates/all"
Invoke-RestMethod "$base/api/rates/gold?include_stale=false"
Invoke-RestMethod "$base/api/rates/history/BTC?days=7"
Invoke-RestMethod "$base/api/ticker"
Invoke-RestMethod "$base/api/health/scrapers"
Invoke-WebRequest "$base/widget/ticker?theme=dark"
```

Check the corresponding light widget theme as well. If there are no rates yet,
an empty response is expected until the first valid sync. If Supabase is not
configured, public APIs return `503`, not sample data.

Security and operational checks:

1. Request `GET /api/cron/sync` without authorization and confirm `401`.
2. Trigger a protected category sync with `CRON_SECRET` from a trusted
   administrator shell; confirm the returned job status and `scraper_logs`.
3. Submit an invalid category and confirm a `400`; attempt a parallel run and
   confirm lock conflicts return `409`.
4. Verify `/api/admin/market-data/overview`, `/logs`, and `/sync` reject
   unauthenticated requests. Sign in through the admin page and verify logs,
   provider attempts, and errors reflect database records.
5. Confirm public browser/API clients cannot insert/update/delete rates or
   read private scraper error details. Verify no service-role key or cron
   secret appears in client bundles, HTML, or network responses.
6. From a non-allowlisted origin, verify that CORS does not grant access when
   an explicit `MARKET_DATA_CORS_ORIGINS` list is set.
7. Verify quote timestamps, stale/estimate/fallback labels, ticker source
   links, and historical points against actual provider and database values.
8. Confirm each Vercel Cron entry ran in the deployment and that failures are
   visible in Vercel function logs and `scraper_logs`.
9. Configure Vercel/platform edge or WAF request limits for expected public
   traffic and administrator sign-in abuse; the application does not implement
   per-client request throttling.

Use the endpoint examples and response contracts in
[api-documentation.md](./api-documentation.md). Unit tests use mocks and do not
replace these production smoke checks.

## 8. Security release checklist

- [ ] Production keys exist only in Vercel server environment variables.
- [ ] Preview uses isolated database credentials or has production secrets
  disabled.
- [ ] `CRON_SECRET` and `MARKET_DATA_ADMIN_SECRET` are distinct and rotated
  through the secret manager if exposed.
- [ ] Supabase RLS is enabled and migration grants/policies match the intended
  access model.
- [ ] `MARKET_DATA_CORS_ORIGINS` lists only required origins.
- [ ] Public and admin responses do not include private provider credentials
  or service-role data.
- [ ] The actual Vercel plan supports the configured route duration and Cron
  frequency.
- [ ] Edge/WAF limits are configured for public API abuse and admin sign-in
  attempts.
- [ ] Permitted source terms, attribution, rate limits, freshness windows, and
  secondary independence have been confirmed.
- [ ] Production migrations, API smoke tests, administrator sign-in, cron
  authorization, and lock behavior have been verified.

## Current verification boundary

Build, lint, and mocked Vitest suites can run without production credentials.
They do not prove a live Supabase connection, successful external provider
response, actual RLS grants, production Cron invocation, or migration
application. Run the smoke tests above after configuring the production
project. In the current local production-server smoke check, rendered
application pages returned HTTP 200; public data APIs returned the expected
HTTP 503 because Supabase configuration is absent; cron and administrator
operations rejected unauthenticated requests with HTTP 401. This verifies the
local built app's route behavior, not a production database connection.
