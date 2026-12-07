# Production-readiness audit

## Executive result

The repository contains a substantial, source-attributed implementation of the
market hub, including migrations, provider adapters, validation, APIs, UI,
administration, and deterministic tests. It is **not yet verified as a live
production system**: this environment has no Supabase, cron, administrator, or
optional provider secrets in its process environment, and no local Supabase
PostgreSQL is listening. Several domestic feeds are intentionally disabled
until an accessible and permitted source is configured.

The most important operational gap is synchronization cadence. The cron jobs
run once daily, while the ETL freshness limits are 5 minutes for crypto, 30
minutes for metals, and 24 hours for currency. Current APIs now calculate
freshness from source and fetch timestamps rather than trusting only the
persisted stale flag. That prevents old rates being labelled live, but does
not make the feeds update more often.

## Requirement-to-implementation compliance

| Area | Requirement | Classification | Evidence and remaining gap |
| --- | --- | --- | --- |
| Database | Mandatory `latest_rates`, `rate_history`, and `scraper_logs` tables and requested columns | Fully implemented | Defined in [`supabase/migrations/20261202000000_create_market_rates_schema.sql`](../supabase/migrations/20261202000000_create_market_rates_schema.sql); later migrations add provenance, status, and index fields. |
| Database | Categories, market scopes, statuses, keys, numeric precision, timestamps, indexes, constraints, and cascading history relationship | Fully implemented | Core checks and indexes are in the initial migration; `pakistan_national` is an additive scope for local petroleum schedules. `rate_history.rate_id` cascades on delete/update. |
| Database | Historical snapshots and query support for 7- and 30-day charts | Fully implemented | Trigger migrations capture quote changes; `(rate_id, recorded_at DESC)` supports per-rate history. Public history queries are bounded and cap responses. |
| Database | RLS and separation of public reads from trusted writes | Fully implemented | Public roles receive read access only to rates/history; scraper-log table access and writes use the server-side service role. Deployment grants/policies could not be exercised without PostgreSQL credentials. |
| Database | Apply and execute every migration against PostgreSQL | Partially implemented | Ten SQL migrations are present and were reviewed, but `supabase db lint` could not connect to `127.0.0.1:54322` (`ECONNREFUSED`). The migrations have not been applied or tested against a live project in this audit. |
| ETL architecture | Extract/transform/load stages, independent providers, common provider interface, and Supabase persistence | Fully implemented | See [`src/lib/market-data/etl.ts`](../src/lib/market-data/etl.ts), [`src/lib/market-data/types.ts`](../src/lib/market-data/types.ts), provider registry, and repository adapter. |
| ETL architecture | Native Fetch, permitted Cheerio parsing, request timeout, retries, rate-limit handling, source attribution, and logging | Fully implemented | [`src/lib/market-data/http.ts`](../src/lib/market-data/http.ts) applies HTTPS/host allowlists, 10-second request timeouts, bounded responses, retries, `Retry-After`, and per-host throttling. HTML adapters use Cheerio. |
| ETL architecture | Every accepted quote has valid source/fetch times and is not silently treated as fresh when stale | Fully implemented | Zod and category contracts validate quote shape and timestamps; current public/admin representations now derive stale status from category age limits as well as persisted state. |
| Gold and silver | International XAU/USD and XAG/USD per troy ounce and gram | Partially implemented | Gold API primary and MetalpriceAPI secondary adapters normalize ounce/gram quotes. MetalpriceAPI requires `METALPRICE_API_KEY`; external live availability was not tested. |
| Gold and silver | Pakistani 24K/22K/21K/18K and silver per tola/10 grams from actual Sarafa quotations | Blocked by external provider limitations | Configurable primary/secondary Sarafa adapters exist, but no permitted local feed is configured by default. Missing quotations remain missing; calculated estimates do not substitute for Sarafa. |
| Gold and silver | Tola conversion, purity factors, international-to-PKR calculated estimates, and provenance | Fully implemented | Uses 11.664 grams per tola and explicit karat factors. Estimate rows have separate FX provenance and remain in `international` scope, never Sarafa. |
| Pakistani currency | USD/EUR/GBP/SAR/AED reference rates normalized to PKR with primary/secondary APIs | Fully implemented | The free currency API and its mirror are adapted as `international` reference rates, not represented as Pakistani quotes. |
| Pakistani currency | Actual interbank and open-market buy/sell rates, source timestamp/status, and distinct scopes | Blocked by external provider limitations | Separate primary/secondary local-market adapters exist. Built-in Forex.pk access is disabled unless `MARKET_DATA_CURRENCY_FOREXPK_PERMITTED=true`; no local market endpoint is configured in the current process. The SBP is not an implemented live quote adapter. |
| Pakistani currency | 24-hour changes and fallback without confusing reference prices with local quotes | Fully implemented | Local quotes preserve buy/sell and market scope; baseline calculations are scope/symbol/unit matched. Reference-source status remains `reference`. |
| Petroleum | Petrol, HSD, kerosene, and LDO in PKR/liter with effective date and historical snapshots | Partially implemented | A PSO HTML adapter parses the latest published schedule and its effective date; validated changes are stored historically. Live page parsing was not verified in this environment. |
| Petroleum | OGRA/government notification as an official source and independent secondary source | Partially implemented | PSO is explicitly labelled as a PSO-published schedule, not a government notification. No verified OGRA/government notification adapter or preconfigured independent secondary source is available; generic configured fallback adapters can be supplied. |
| Cryptocurrency | BTC, ETH, and USDT USD observations, CoinGecko primary, Binance secondary, 24-hour values | Partially implemented | Both adapters and validation are present. Binance pair availability and live provider responses were not independently verified; provider credentials/rate limits may affect CoinGecko. |
| Cryptocurrency | PKR prices only from a fresh validated interbank USD/PKR quote; observed USDT price, not assumed parity | Blocked by external provider limitations | PKR conversion requires a fresh local interbank quote and records its source/time. Local FX adapters are disabled until configured/permitted. USDT is represented as an observed market quote. |
| PSX | KSE-100 value, previous close, daily point/percent change, market state, source timestamp, and history | Blocked by external provider limitations | A strict configured-source adapter validates all required fields. The public DPS source was not verified (prior inspection returned HTTP 462 for the homepage and robots file), so the adapter is deliberately disabled and reports unavailable rather than inventing values. |
| Validation | Reject missing, zero, negative, malformed-symbol/unit/scope, stale, and invalid timestamp data | Fully implemented | [`src/lib/market-data/transform.ts`](../src/lib/market-data/transform.ts) and category schemas/contracts reject invalid quotes before persistence. |
| Validation | Configurable movement thresholds, reject unexplained moves over 30%, and preserve valid snapshots | Fully implemented | Category/global thresholds default to 30%; invalid quotes are skipped, old rows are retained and marked stale on failed refreshes. Expired snapshots are also excluded as movement baselines. |
| Validation | Retry, failed-request logs, fallback logs, 24-hour baseline, safe missing-history behavior | Fully implemented | Provider attempts and category outcomes are persisted. Baselines are selected from a tolerance window and changes remain null when unavailable. |
| Synchronization | Protected cron endpoint, category/full sync, independent jobs, duration and outcome logs | Fully implemented | `/api/cron/sync` uses `CRON_SECRET`; jobs are category-aware and persist durations, counts, fallback, and failures. |
| Synchronization | Prevent overlap and bound execution | Fully implemented | Atomic per-category lock RPCs and 300-second route limits are configured; outbound requests have individual timeouts. Deployment runtime limits still need confirmation. |
| Synchronization | Schedules for six categories that satisfy plan restrictions and live freshness needs | Partially implemented | [`vercel.json`](../vercel.json) uses staggered once-daily schedules and weekdays for PSX. This is conservative for cron-plan limits, but does not meet 5/30-minute crypto/metals freshness. Use a plan/provider that permits more frequent execution or an authorized external scheduler; do not extend freshness limits to hide the gap. |
| Synchronization | Protected administrator-triggered sync; secrets never sent to browser | Fully implemented | Admin sync uses an expiring signed HttpOnly session derived from `MARKET_DATA_ADMIN_SECRET`; `CRON_SECRET` remains server-side. |
| REST API | Required rates, history, ticker, health, and cron endpoints with consistent JSON, validation, errors, and timestamps | Fully implemented | Route handlers exist for all required paths; API behavior is covered by mocked route tests. |
| REST API | Real Supabase reads, no unauthorized writes, caching, CORS, source/fallback/stale metadata | Partially implemented | Public handlers use the anon key and public-read policies; writes use server-only service role. CORS/cache controls and provenance are implemented. No live Supabase request could be made; public CORS is `*` unless an allowlist is configured. |
| REST API | Enforce actual age-based freshness, including `include_stale=false` | Fully implemented | Current rates, ticker entries, history-series current status, and admin source status now apply category freshness limits to both source and fetch timestamps. Expired quotes are excluded from fresh-only reads. |
| Design system | Dark/light themes, tokens, responsive reusable components, status/error/loading states | Fully implemented | Tokens, shared components, and responsive behaviors are documented in [`docs/design-system.md`](./design-system.md) and implemented in `src/app/globals.css` and `src/components/market-hub/`. |
| Design system | Purposeful Motion animations and reduced-motion behavior | Fully implemented | Uses `motion/react`, reduced-motion preferences, and CSS animation safeguards; build and lint validate the frontend code. |
| Dashboard | Ten requested market instruments, quote provenance/freshness, movements, health, loading/error/empty states | Fully implemented | Dashboard data comes from public APIs; cards do not provide sample prices. Expired quotes show stale status after the freshness correction. |
| Dashboard | Verified market news and non-causal observations | Partially implemented | Derived observations use valid live 24-hour changes and make no causal claim. The news panel explicitly reports that no editorial feed is connected; no headlines are fabricated. |
| Market pages | Gold, silver, currency, petroleum, cryptocurrency, and PSX dedicated pages | Fully implemented | Routes and shared market views exist for all six categories; unavailable provider data is shown as unavailable rather than synthesized. |
| Calculators | Gold purity/weight/source, silver weight, and currency conversion by market and buy/sell side | Fully implemented | Validated calculation helpers use actual selected quotes, proper gram/tola conversion, and do not accept stale/estimated rates as current calculation inputs. |
| Charts | Real Supabase history, 24-hour/7-day/30-day controls, tooltips, responsive states, no fake/interpolated data | Fully implemented | Chart requests use the historical API; 24-hour mode requires enough observations, and downsampling retains actual records. |
| Ticker | Standalone six-instrument widget, API polling, true-change animation, stale labels, reduced motion, themes, iframe example | Fully implemented | `/widget/ticker` consumes `/api/ticker`; repeated tape elements are inaccessible duplicates. Framing policy is scoped to the widget route. |
| Administration | Authenticated controls, provider/category health, attempts, last success/failure, fallback, logs/filter/pagination, real sync results | Fully implemented | Session-protected APIs and UI use persisted logs and latest sources; unknown/disabled providers are not shown as healthy. A single shared admin secret is used rather than per-user identity or MFA. |
| Testing | Vitest calculations, validation, fallback, persistence, API/history/ticker, auth, invalid/stale cases, mocked external calls | Fully implemented | Final full suite result is recorded below. Tests do not depend on live market APIs. |
| Verification | `npm.cmd run lint`, `npm.cmd run build`, `npm.cmd run test` | Fully implemented | All three required project commands pass after the freshness correction. |
| Verification | Live provider, Supabase/RLS, deployed cron, and migration execution checks | Partially implemented | Not verifiable in this workspace: required environment variables are absent and local PostgreSQL is not running. Deployment verification remains a release prerequisite. |
| Documentation | Schema, ETL/source limits, API, design system, ticker embed, admin operations, compliance audit | Fully implemented | See the linked `docs/` pages; this file records classification and outstanding production gaps. |

## Validation performed

| Check | Result |
| --- | --- |
| `npm.cmd run lint` | Passed (exit code 0). |
| `npm.cmd run build` | Passed (exit code 0); Next.js production build and TypeScript completed, and required routes were emitted. |
| `npm.cmd run test` | Passed; 100 tests across 18 files. |
| `supabase db lint` | Could not run: local database connection to `127.0.0.1:54322` was refused. |
| Live Supabase/provider checks | Not run: required secrets were absent from the current process environment. |

## Release prerequisites

1. Apply all ten migrations to a disposable PostgreSQL/Supabase project and
   run Supabase migration lint there; then apply them to the production project
   through the normal reviewed deployment process.
2. Configure and verify permitted local Sarafa and Pakistani FX sources,
   official/independent petroleum sources, and an authorized PSX feed.
3. Configure an eligible execution plan or scheduler cadence that can meet the
   category freshness windows. Keep the existing age-based stale checks.
4. Run authenticated deployment smoke tests for public reads, write isolation,
   admin session/sync/logs, cron authorization, lock conflicts, and scheduled
   jobs using non-production credentials.
5. Decide whether the shared administrator secret is sufficient for the
   deployment's access-control requirements; use per-user identity and stronger
   controls if required.
