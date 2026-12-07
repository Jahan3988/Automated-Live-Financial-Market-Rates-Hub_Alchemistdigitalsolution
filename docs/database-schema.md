# Database schema

The database is Supabase PostgreSQL. Apply all ten migrations with the Supabase
CLI after linking the project:

```powershell
node .\node_modules\supabase\dist\supabase.js link --project-ref <project-ref>
node .\node_modules\supabase\dist\supabase.js db push
```

## Tables

### Column inventory

The original required columns are retained; later migrations add the
provenance, state, and market-specific fields listed after them.

| Table | Columns |
| --- | --- |
| `latest_rates` | `id`, `category`, `market_scope`, `symbol`, `name`, `purity_karat`, `unit`, `buy_price`, `sell_price`, `price_usd`, `price_pkr`, `change_value`, `change_percent`, `source_name`, `updated_at`; extensions: `price`, `currency`, `source_url`, `source_timestamp`, `fetched_at`, `is_stale`, `conversion_source_url`, `conversion_source_timestamp`, `is_estimate`, `source_status`, `previous_close`, `market_status`, `data_status`, `fallback_used`, `country_code`, `city`, `is_calculated`, `effective_at`. |
| `rate_history` | `id`, `rate_id`, `price_usd`, `price_pkr`, `recorded_at`; extensions: `price`, `currency`, `source_url`, `source_timestamp`, `fetched_at`, `buy_price`, `sell_price`, `conversion_source_url`, `conversion_source_timestamp`, `is_estimate`, `source_status`, `previous_close`, `market_status`, `change_value`, `change_percent`, `unit`, `data_status`, `fallback_used`, `source_name`, `country_code`, `city`, `is_calculated`, `effective_at`. |
| `scraper_logs` | `id`, `job_name`, `status`, `records_updated`, `error_message`, `execution_ms`, `ran_at`. |

### `public.latest_rates`

Stores one current quote for each `(category, market_scope, symbol)` tuple.
Symbols are normalized to uppercase. Supported categories are `gold`, `silver`,
`currency`, `petroleum`, `crypto`, and `stock`; supported market scopes are
`international`, `pakistan_interbank`, `pakistan_open`, `pakistan_national`,
and `sarafa`. `pakistan_national` is also retained for domestic national
schedules such as Pakistan petroleum prices; it does not imply a government
notification.

All monetary fields use `numeric(28,10)` to avoid floating-point rounding.
`purity_karat` uses `numeric(4,2)`. `change_value` and `change_percent` hold
24-hour deltas in the feed's canonical unit and percentage, respectively.
Changes are calculated from a valid stored snapshot near 24 hours earlier;
when history is unavailable, both change fields remain null. The price
columns and `buy_price` / `sell_price` allow assets whose rates are quoted in
USD, PKR, or both, as well as currency buy/sell spreads.

Use descriptive `unit` values such as `troy_ounce`, `gram`, `PKR_per_liter`,
`USD`, or `index_points`. `purity_karat` is nullable for non-karat products.
`source_name` identifies the upstream provider/source.

The provenance migration adds `price` and `currency` for the unconverted quote,
`source_url` for attribution, `source_timestamp` from the provider, and
`fetched_at` from the ETL process. Direct quotes do not receive fabricated
currency conversions. Gold and silver PKR calculations are stored only as
explicitly attributed estimates, as described below.
`is_stale` defaults to `true` for existing rows and is cleared only for
successfully validated current quotes. The flag is not an automatic database
TTL: public API, ticker, and admin response mappers also compare both
`source_timestamp` and `fetched_at` against the category freshness limit.
Direct database consumers must apply equivalent age logic rather than relying
on `is_stale = false` alone.

The rate-location migration adds optional `country_code` (uppercase ISO
3166-1 alpha-2) and `city`, an `is_calculated` flag, and optional `effective_at`
to current rates and their history snapshots. Existing `is_estimate` values
initialize `is_calculated`; future quote writes may set `is_calculated`
explicitly. `effective_at` is distinct from source, fetch, and record times.

The estimate-provenance migration adds `is_estimate`,
`conversion_source_url`, and `conversion_source_timestamp`. Estimate rows are
constrained to international gold/silver quotes in PKR, and retain attribution
and timestamps for both the metal and FX inputs. They are never stored as
`sarafa` quotations.

The currency-market migration adds `source_status`, identifying the selected
source tier (`primary`, `secondary`, `reference`, or `unknown`) and snapshots
that value in `rate_history`. This field describes ETL priority, not government
authority; `source_name` and `source_url` identify the actual publisher.
Pakistani currency `change_value` and `change_percent` are calculated from the
quote midpoint and a historical midpoint within the configured 24-hour window.

The petroleum-scope migration adds `pakistan_national` for domestic price
schedules that are neither interbank nor open-market quotations.

The stock-index migration adds nullable `previous_close` and `market_status`
fields and stores daily change values in the history table. KSE-100 rows use
`unit=index_points` and `currency=XXX`; the latter means the value is not a
monetary price. `market_status` is constrained to
`open`, `closed`, `pre_open`, `post_close`, `halted`, `unknown`, or
`unavailable`. Missing or unverified feeds do not create placeholder index
rows; the ETL logs failure and marks any existing quote stale.

The centralized-validation migration adds `data_status` (`live`, `stale`,
`estimated`, or `unavailable`) and `fallback_used` to current and history
records. The ETL sets these values from its validated result and selected
provider tier. Historical rows also preserve `unit`, allowing safe
like-for-like price comparisons. Stale/unavailable history entries are
excluded from baseline calculations.

### `public.rate_history`

Stores timestamped native, USD, and PKR price snapshots, currency buy/sell
quotes, stock previous closes and market status, provider-name and URL
provenance, estimate flags, source tier, data status, and fallback usage,
keyed to `latest_rates.id`. New snapshots retain the provider name; it is null
for older history where the name was not captured. An insert into
`latest_rates` creates an initial snapshot.
Updates create a snapshot when a quoted price, currency, buy/sell quote,
provider source timestamp or status, previous close, market status, daily
change, unit, data status, fallback use, location, calculated flag, or
effective time changes, avoiding history growth
from metadata-only refreshes. Stale-only status updates are not added to
historical price snapshots or future baselines.
Deleting a current rate cascades to its history.
Both `recorded_at` and the other database timestamps are `timestamptz`; values
represent instants and are stored independently of the connection time zone.
Keep stored/API timestamps in UTC and convert them to Pakistan Standard Time
(`Asia/Karachi`, PKT) when displaying them in the interface.

### `public.scraper_logs`

Stores job name, outcome (`success`, `fallback_used`, or `failed`), number of
updated records, optional execution duration, error details, and run time. A
failed job must include a non-empty error message. Logs are retained when a
rate is deleted. Direct table access is restricted to the service role. The
public scraper-health API uses a server-side query and returns only its
redacted category-health response.

### `public.market_sync_locks`

Stores one expiring lease per market category. Cron and administrator sync
handlers use atomic security-definer RPCs to acquire and release leases.
Category jobs have independent locks; a full sync acquires all category locks
before starting. Row-level security is enabled, and only the service role can
execute the lock RPCs or access the table. Expired leases can be reclaimed if
a function is terminated before it releases its lock.

## Relationships and indexes

- `rate_history.rate_id` references `latest_rates.id` with `ON DELETE CASCADE`
  and `ON UPDATE CASCADE`.
- `(category, market_scope, symbol)` is unique, supporting idempotent upserts.
- `(category, market_scope, updated_at DESC)` supports filtered current-rate
  lists.
- `(rate_id, recorded_at DESC)` supports per-asset 7-day and 30-day charts;
  `recorded_at DESC` supports time-window scans across assets.
- Scraper log time and `(job_name, ran_at DESC)` indexes support operational
  history queries.

Example chart query (provide the selected rate ID and a 7- or 30-day interval):

```sql
select recorded_at, price, currency, price_usd, price_pkr, buy_price, sell_price
from public.rate_history
where rate_id = $1
  and recorded_at >= now() - interval '7 days'
order by recorded_at asc;
```

For a 30-day chart, replace `7 days` with `30 days`. The `(rate_id,
recorded_at DESC)` index serves both windows.

## Access control

Row-level security is enabled on all three tables. `anon` and `authenticated`
may read current rates and history, but have no write privileges. Scraper logs
have no public policy or table/column grants. Trusted ingestion and operational
code use the Supabase `service_role`, which has table privileges and bypasses
RLS. Keep its key exclusively on the server; never expose it to browser code.

## Supported market examples

The category/scope and quote columns support international gold and silver,
Sarafa gold and silver, interbank and open-market currency buy/sell quotes,
petroleum prices, cryptocurrency pairs, and the PSX KSE-100 index. Use stable
symbols such as `XAU`, `XAG`, `USD/PKR`, `BTC-USD`, or `KSE-100`, and identify
the quote source in `source_name`.
