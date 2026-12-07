# Automated Live Financial & Market Rates Hub

A source-attributed financial market information platform for international
metals, Pakistani rates, cryptocurrency, petroleum, and the PSX KSE-100. The
application is built to distinguish verified observations, calculated
estimates, stale quotes, and unavailable feeds. It does not invent market
prices or use stale values as live data.

> Market information is provided for informational use, not as investment,
> trading, or financial advice. Availability and freshness depend on the
> upstream provider and the configured synchronization schedule.

## Objectives

- Aggregate normalized market observations through independent primary and
  secondary adapters.
- Preserve source attribution, source and fetch timestamps, market scope, and
  fallback status with every published quote.
- Store current values, snapshots, and synchronization outcomes in Supabase
  PostgreSQL.
- Expose read-only APIs and a responsive market dashboard, calculators,
  historical charts, standalone ticker, and protected administrator console.
- Fail safely: invalid or stale provider responses do not overwrite a valid
  price as current.

## Technology stack

- Next.js App Router 16 and TypeScript
- React 19 and Tailwind CSS 4
- Supabase PostgreSQL and `@supabase/supabase-js`
- Zod validation and Cheerio HTML parsing
- `motion/react`, Recharts, and Lucide React
- Vitest
- Vercel deployment and Vercel Cron Jobs

## Architecture overview

```text
Browser ── public GET APIs ──> Next.js Route Handlers ── anon/RLS reads ──> Supabase
                                      ▲
Vercel Cron / protected admin sync ──┘
                                      │
                              category ETL jobs
                       extract → validate/transform → load
                           ▲                         │
                     provider adapters        service-role writes
                                                     │
                                  latest_rates, rate_history, scraper_logs
```

The UI never accesses the service-role key. Public reads use server-side
Supabase anon-key requests and row-level security. Cron and administrator
operations use server-only credentials and per-category database locks.

See [docs/architecture.md](./docs/architecture.md) for the detailed component
and data-flow description.

## Supported financial categories

| Category | Implemented instruments / scopes |
| --- | --- |
| Gold | International XAU/USD per troy ounce and gram; configured Pakistani Sarafa 24K, 22K, 21K, and 18K quotes per tola and 10 grams; separately identified calculated PKR estimates. |
| Silver | International XAG/USD per troy ounce and gram; configured Pakistani Sarafa quotes per tola and 10 grams; separately identified calculated PKR estimates. |
| Currency | USD, EUR, GBP, SAR, and AED references; separate Pakistani interbank and open-market scopes; optional manually configured SBP M2M READY benchmarks (single values, not buy/sell quotes). |
| Petroleum | Petrol (Super), high-speed diesel, kerosene, and light diesel oil, PKR per liter. PSO is the built-in published schedule source. |
| Cryptocurrency | BTC, ETH, and USDT observed in USD; PKR equivalent only with a fresh, validated interbank USD/PKR quote. |
| Stock | KSE-100 adapter contract. No public PSX feed is enabled until a permitted, reliable source is configured. |

`pakistan_national` is an additional database scope for national schedules such
as petroleum. It does not imply a government-notified price.

## External data sources

Included adapters use Gold API, optional MetalpriceAPI, the CC0 Currency API
and its transport mirror, the SBP M2M PDF parser, CoinGecko, Binance Spot
direct-USD symbols, PSO's published fuel-price page, and configurable local
source adapters. The SBP provider requires a manually selected official PDF
URL; automatic discovery and live retrieval have not been verified. Local
Sarafa and Pakistani FX feeds require a permitted source configuration;
Forex.pk's built-in adapter is opt-in. The PSX DPS source is deliberately not
queried because public access and reuse permission could not be verified.

Provider presence in code does not guarantee current availability. Read
[docs/data-sources.md](./docs/data-sources.md) and
[docs/market-data-etl.md](./docs/market-data-etl.md) for attribution, limits,
and per-provider configuration.

## Database schema

Supabase PostgreSQL stores:

- `public.latest_rates`: the current normalized quote, unique by category,
  market scope, and symbol.
- `public.rate_history`: source-attributed observations linked to their
  current rate. History is automatically recorded by database triggers.
- `public.scraper_logs`: category and provider attempt outcomes.
- `public.market_sync_locks`: short-lived leases preventing overlapping jobs.

All migrations are in `supabase/migrations/`; apply them in timestamp order
with the Supabase CLI. RLS allows public reads of rate data, while scraper
logs and writes are restricted to trusted server code. See
[docs/database-schema.md](./docs/database-schema.md).

## ETL pipeline

Each category has independent providers implementing the shared
`MarketDataProvider` interface:

1. **Extract** from an HTTPS-allowlisted API or permitted HTML source with
   request timeouts, bounded retries, response limits, and rate-limit handling.
2. **Transform** through Zod and category-specific contracts; normalize
   symbols, units, scopes, currencies, timestamps, calculations, and source
   attribution.
3. **Validate** freshness and prices, reject invalid values and unexplained
   movements over the configured threshold, and try the secondary provider if
   the primary cannot fill the expected set.
4. **Load** validated quotes using idempotent Supabase upserts. Database
   triggers capture snapshots; failed refreshes preserve prior values and mark
   them stale.

24-hour changes use a valid historical baseline near 24 hours earlier. Missing
history produces null changes rather than a polling-to-polling substitute.
Current API responses also re-evaluate quote age using the category freshness
limit, even if the stored row has not yet been marked stale by a later job.

## API endpoints

All public responses use a consistent JSON envelope and include source,
timestamps, and freshness/fallback state as applicable.

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/api/rates/all` | Current rates; supports category, scope, and `include_stale` filters. |
| GET | `/api/rates/{category}` | Current rates for one supported category. |
| GET | `/api/rates/history/{symbol}?days=7` | Actual 7- or 30-day history; URL-encode symbols containing `/`. |
| GET | `/api/ticker` | Compact public payload for ticker integrations. |
| GET | `/api/health/scrapers` | Public, redacted category synchronization health. |
| GET | `/api/health/supabase` | Checks the Supabase REST API using a zero-row query on `latest_rates`; reports API connectivity separately from table availability. |
| GET/POST | `/api/cron/sync` | Vercel Cron and protected category/full synchronization; requires `CRON_SECRET`. |
| GET/POST/DELETE | `/api/admin/session` | Administrator session status, sign-in, and sign-out. |
| GET | `/api/admin/market-data/overview` | Protected provider and category monitoring. |
| GET | `/api/admin/market-data/logs` | Protected, filterable scraper logs. |
| POST | `/api/admin/market-data/sync` | Protected manual category or full synchronization. |

See [docs/api-documentation.md](./docs/api-documentation.md) for request,
response, status-code, caching, and CORS details.

## Environment configuration

Copy the safe template for local development:

```powershell
Copy-Item .env.example .env.local
```

Replace placeholders only in your local ignored `.env.local` or deployment
secret manager. Never commit secrets, place service-role or synchronization
secrets in `NEXT_PUBLIC_*`, or use production Supabase credentials in untrusted
Preview deployments.

Required server-side variables:

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public browser/server read-only client key; database access remains controlled by RLS. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only ETL and admin access; accepts a legacy service-role JWT or a current `sb_secret_` key. |
| `CRON_SECRET` | Bearer authentication for `/api/cron/sync`; Vercel sends it to cron jobs. |
| `MARKET_DATA_ADMIN_SECRET` | Separate administrator sign-in/sync credential. |

Optional variables include `MARKET_DATA_CORS_ORIGINS`, `METALPRICE_API_KEY`,
`COINGECKO_API_KEY`, and source-specific provider settings. Full mappings and
freshness/threshold overrides are in
[docs/market-data-etl.md](./docs/market-data-etl.md).

After setting the Supabase variables, start the app and request
`http://localhost:3000/api/health/supabase`. It issues a zero-row query to
`latest_rates` with the publishable key in the `apikey` header. A `200`
response with `connected: true` confirms the API accepted the key. If the
table is not present, the endpoint still reports API connectivity while
marking `databaseQuery` as `failed`. It never uses the service-role key or
returns credentials.

## Local installation

Requirements: Node.js compatible with the lockfile and npm. From the project
root in PowerShell:

```powershell
npm.cmd ci
Copy-Item .env.example .env.local
# Add local Supabase credentials and unique local secrets to .env.local.
npm.cmd run dev
```

Open `http://localhost:3000`. Without valid Supabase configuration, public
data APIs intentionally return a configuration error instead of sample rates.
Hosted Supabase can be used without running Docker locally. A local Supabase
stack requires Docker.

## Database migrations

First authenticate the Supabase CLI and confirm the project ref is the intended
target. The CLI is included as a project dependency:

```powershell
node .\node_modules\supabase\dist\supabase.js login
node .\node_modules\supabase\dist\supabase.js link --project-ref <project-ref>
node .\node_modules\supabase\dist\supabase.js db push
```

Review the migration plan before applying to production. Use a disposable
project to validate migrations first. Never paste a database password or
access token into source files or commit them.

## Local sample data

`supabase/seed.sql` provides clearly labeled, deterministic test records for
the current-rate, history-chart, and scraper-health paths. Sample quotes have
`SAMPLE DATA (NOT LIVE)` as their source, `reference` provenance, and `stale`
status; they are not verified market quotations. The seeder aborts if a
requested current-rate key belongs to a non-sample source, does not delete
existing rows, and uses stable sample identifiers. Historical snapshots are
generated for 30 prior UTC days, with one snapshot per asset per day.
`is_estimate` remains false because the schema reserves it for attributed
international-to-PKR metal estimates; the synthetic rows instead use
`is_calculated = true`, `data_status = stale`, and `is_stale = true`.

Run this only against the local Supabase stack from the project root. Start
Docker and the local stack if needed, then apply pending migrations and run the
seed file:

```powershell
node .\node_modules\supabase\dist\supabase.js start
node .\node_modules\supabase\dist\supabase.js migration up
node .\node_modules\supabase\dist\supabase.js db query --file .\supabase\seed.sql
```

`migration up` and `db query` target the local database by default. Do not add
`--remote` or run this against the linked production project. The SQL does not
disable RLS; it is executed through the local Supabase database connection,
not through browser code or a service-role key. It is safe to run repeatedly:
the 32 current-rate keys are upserted only when already sample-owned,
historical rows are deduplicated by rate and timestamp, and the five scraper
examples use stable IDs. The script runs integrity checks and returns sample
counts. On a clean database, the first run reports 32 current rates, 992
history snapshots, and 5 scraper logs; subsequent runs can add new daily
history snapshots as the 30-day window advances.

## Testing and verification

```powershell
npm.cmd run lint
npm.cmd run test
npm.cmd run build
```

Vitest uses mocks for external providers and database operations; the suite
does not require live market APIs. Production database and provider smoke
tests must still be run after configuring deployment secrets. See
[docs/deployment.md](./docs/deployment.md).

## Vercel deployment and Cron

Import the repository into Vercel, configure the required environment
variables for the Production environment, apply the database migrations, and
deploy. `vercel.json` contains six staggered daily category schedules; PSX is
scheduled weekdays. Schedules use UTC. Check current plan limits before
deployment. The once-daily schedule does not meet crypto or metals freshness
windows; use a plan or authorized scheduler with a suitable frequency rather
than weakening stale-data checks.

The route enforces `CRON_SECRET`, per-category sync locks, and a 300-second
route limit. See [docs/deployment.md](./docs/deployment.md) for the setup and
smoke-test checklist.

## Ticker embedding

The standalone widget supports:

- `https://<deployed-host>/widget/ticker?theme=dark`
- `https://<deployed-host>/widget/ticker?theme=light`

```html
<iframe
  src="https://<deployed-host>/widget/ticker?theme=dark"
  title="Financial market ticker"
  loading="lazy"
  referrerpolicy="strict-origin-when-cross-origin"
  style="display:block;width:100%;height:101px;border:0"
></iframe>
```

The route has a widget-only framing policy and reads the public ticker API.
See [docs/ticker-widget.md](./docs/ticker-widget.md) for themes, parent CSP,
freshness states, and accessibility behavior.

## Known limitations

- Production Supabase connection, RLS behavior, Vercel deployment, and Cron
  execution must be verified with the actual deployment project.
- No local Sarafa or licensed Pakistani interbank/open-market provider is
  configured by default. International reference rates are not local buy/sell
  quotations.
- PSX DPS is not automatically queried; configure a documented, permitted
  KSE-100 source before presenting live index values.
- PSO provides a published fuel schedule, not an OGRA/Government of Pakistan
  notification. A verified official secondary adapter is not preconfigured.
- CoinGecko and Binance availability, API limits, and direct-USD market support
  depend on the providers.
- The checked-in Vercel schedules are daily and cannot keep crypto/metals
  quotes within their five-/30-minute freshness limits.
- The application has no per-client request throttling for public API or admin
  sign-in requests; configure platform edge/WAF protections appropriate to the
  expected traffic.
- Administrator access currently uses one shared secret, not per-user identity
  or MFA.
- No editorial news feed is connected. The dashboard shows data-derived
  observations only and does not infer price-movement causes.

## Documentation index

- [Architecture](./docs/architecture.md)
- [Database schema](./docs/database-schema.md)
- [API documentation](./docs/api-documentation.md)
- [Data sources and limitations](./docs/data-sources.md)
- [Deployment runbook](./docs/deployment.md)
- [ETL configuration](./docs/market-data-etl.md)
- [Design system](./docs/design-system.md)
- [Admin operations](./docs/admin-operations.md)
- [Production-readiness audit](./docs/production-readiness-audit.md)
