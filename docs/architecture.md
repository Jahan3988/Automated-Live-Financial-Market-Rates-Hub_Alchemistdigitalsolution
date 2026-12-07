# Architecture

## System context

```mermaid
flowchart LR
  Browser[Dashboard / market pages / ticker] -->|Public GET| Routes[Next.js Route Handlers]
  Routes -->|Anon key + RLS| DB[(Supabase PostgreSQL)]
  Vercel[Vercel Cron] -->|Bearer CRON_SECRET| Sync[Protected sync handler]
  Admin[Admin browser] -->|Signed HttpOnly session| AdminRoutes[Protected admin handlers]
  AdminRoutes --> Sync
  Sync --> Locks[Category sync leases]
  Sync --> ETL[Independent category ETL]
  ETL --> Providers[Primary / secondary providers]
  Providers --> Transform[Normalize, validate, freshness, movement checks]
  Transform -->|Valid observations only| Repository[Server-side repository]
  Repository -->|Service role| DB
  DB --> History[History trigger]
  DB --> Logs[Scraper and provider attempt logs]
```

## Runtime components

### Next.js App Router

- `/` is the dashboard; dedicated market routes are `/gold`, `/silver`,
  `/currency`, `/petroleum`, `/cryptocurrency`, and `/psx`.
- `/widget/ticker` is a standalone, externally embeddable page without the
  primary site navigation.
- `/admin` is protected by a server-verified administrator session.
- Public Route Handlers provide rates, history, ticker payloads, and redacted
  scraper health. They use the server-side Supabase anon key, not the
  service-role key.
- Protected admin and synchronization handlers use server-only credentials.

### ETL providers and orchestration

Each provider implements `MarketDataProvider` in `src/lib/market-data/types.ts`.
The registry selects separate provider lists for gold, silver, currency,
petroleum, crypto, and stock. The ETL engine invokes providers in primary then
secondary order, grouped by market scope so an international reference cannot
fill a local market quotation.

The pipeline is:

1. **Extract:** provider-specific native Fetch API calls or permitted Cheerio
   parsing. Requests are HTTPS-only and constrained to explicit host
   allowlists, with bounded response sizes, timeouts, throttling, and retries.
2. **Transform:** normalize provider records into the shared quote shape and
   canonical symbols, currencies, units, scopes, source metadata, and UTC
   timestamps.
3. **Validate:** Zod shape checks, category contract checks, source/fetch time
   freshness, positive prices, currency/unit consistency, expected symbols,
   and movement thresholds. Invalid or stale provider records are rejected.
4. **Load:** only valid observations are upserted into `latest_rates`. A failed
   refresh preserves the previous price, marks it stale, records the failed
   attempt, and returns a failed job result.

Providers remain independent of the ETL engine. New sources are added by
implementing the provider interface and registering the adapter in the
category registry.

### Database and snapshots

Supabase PostgreSQL is the persistence boundary. Upserts use the unique
`(category, market_scope, symbol)` key. Database triggers capture relevant
quote/status changes into `rate_history`; separate logs record each provider
attempt and category job. A leased lock row per category prevents overlapping
cron/admin sync work.

All database times are `timestamptz` instants. Provider source timestamps are
preserved independently from ETL `fetched_at`; UI timestamps are formatted
from those absolute instants.

## Security boundaries

- Browser code receives public API data only; secrets and Supabase client
  credentials remain server-side.
- Rate/history reads use `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` plus RLS.
  Public browser writes are not granted by migrations.
- ETL/admin writes use `SUPABASE_SERVICE_ROLE_KEY` only on the server.
- Scraper-health summaries query logs server-side; direct public table access
  is not granted.
- `/api/cron/sync` accepts only bearer-authenticated requests using
  `CRON_SECRET`.
- Admin access uses a separate `MARKET_DATA_ADMIN_SECRET` to create a signed,
  expiring HttpOnly, SameSite=Strict cookie. Admin APIs are no-store and check
  session/origin requirements where applicable.
- Public API CORS can be restricted with `MARKET_DATA_CORS_ORIGINS`; it does
  not allow credentialed requests.
- Only `/widget/ticker` receives the external iframe `frame-ancestors` policy.

## Data state and fallback semantics

- `live`: validated source observation within the configured freshness window.
- `estimated`: explicitly calculated international metal-to-PKR estimate with
  both metal and FX provenance.
- `stale`: a retained prior observation outside freshness limits or whose
  refresh failed.
- `unavailable`: no current valid observation is available.
- `fallback_used`: selected data came from a secondary provider.
- `source_status=reference` identifies reference data, not a local interbank or
  open-market quotation.

Current APIs, ticker, and admin source views check both source and fetch
timestamps against the category age limit, in addition to the stored stale
flag. This prevents a daily job schedule from causing an old row to be
mislabelled live. ETL spike baselines also exclude expired current snapshots.

Default maximum ages are five minutes for crypto, 30 minutes for gold/silver,
24 hours for currency, 30 days for petroleum, and 72 hours for stock. These
are validation cutoffs, not promises that a provider updates at that rate.
Override via `MARKET_DATA_<CATEGORY>_MAX_AGE_MS` only where a source's
publication cadence warrants it.

## Synchronization and deployment

`vercel.json` schedules staggered once-daily category jobs, with stock on
weekdays. The daily cadence is plan-conservative but cannot satisfy crypto and
metals freshness limits; choose an eligible plan or authorized scheduler for
more frequent refreshes. Do not mask an infrequent schedule by widening quote
freshness limits.

See [deployment.md](./deployment.md) for production setup and smoke checks,
[data-sources.md](./data-sources.md) for provider coverage, and
[database-schema.md](./database-schema.md) for table and RLS details.
