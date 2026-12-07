# Market-data ETL

The server-side pipeline runs **extract → transform → load** independently for
gold, silver, currency, petroleum, crypto, and stock. Each category has ordered
primary and secondary providers implementing the shared
`MarketDataProvider` interface. Providers are isolated in their category
modules; the ETL engine and Supabase loader do not depend on a specific source.

## Included public API providers

- International gold and silver: [Gold API](https://gold-api.com/) is primary;
  [MetalpriceAPI](https://metalpriceapi.com/documentation) is secondary and
  requires `METALPRICE_API_KEY`.
- International reference rates: [Currency API](https://github.com/fawazahmed0/exchange-api)
  (CC0 data) via jsDelivr, with its documented Cloudflare Pages mirror as
  transport fallback. Its daily USD-base rates are cross-calculated to PKR and
  are reference-only, not Pakistani buy/sell quotations.
- BTC, ETH, and USDT: CoinGecko with Binance Spot direct-USD pairs as the
  secondary source.

The KSE-100 uses a strict adapter for explicitly configured JSON or permitted
HTML sources. The [PSX Data Portal](https://dps.psx.com.pk/) was not
inspectable through the available public request path: requests to its
homepage and `robots.txt` failed with HTTP 462 on December 4, 2026. Therefore,
no public API path, access permission, or reuse terms could be verified. The
implementation does not probe guessed endpoints or automate requests to the
portal. Until a source is verified and permitted, the stock job reports the
limitation and marks any existing quote stale. Petroleum has a built-in PSO
table adapter and a configurable secondary feed, described below.

## Pakistani currency rates

The currency module emits `USD`, `EUR`, `GBP`, `SAR`, and `AED` separately for
`pakistan_interbank` and `pakistan_open`. The built-in adapter understands Forex.pk's [reported interbank table](https://www.forex.pk/inter_bank_rates.asp)
(Bank Buying TT Clean / Bank Selling TT & OD) and [open-market table](https://www.forex.pk/open_market_rates.asp).
Both pages were observed publishing the required five currencies, their own
market timestamp, and separate buy/sell values. The timestamp is parsed as
Pakistan Standard Time (UTC+5) and stored as UTC. Forex.pk states its
interbank rates are indicative and disclaims transactional accuracy; these
are third-party market reports, not an SBP feed or executable dealer quotes.

The module includes an SBP Mark-to-Market (M2M) PDF parser for the official
[M2M publication](https://www.sbp.org.pk/economic-data/mark-to-market-revaluation-exchange-rate).
It reads only the READY tenor and emits a single `pakistan_interbank`
benchmark with null buy/sell values; it never substitutes the benchmark for a
retail or open-market quotation. The provider is disabled unless
`MARKET_DATA_SBP_M2M_PDF_URL` points to a manually selected official PDF under
`www.sbp.org.pk`. Automatic publication discovery is not implemented, and
live PDF retrieval was not verified from the development environment. The
source supplies a date but no publication time, so `source_timestamp` and
`effective_at` use midnight UTC only as a date anchor. Existing freshness
validation remains unchanged and rejects old publications.

The currency ETL still requires all five symbols in both `pakistan_interbank`
and `pakistan_open`. SBP M2M data alone can update the interbank scope, but the
overall currency job remains failed until all five open-market quotes are
available from a permitted provider. The provider does not fabricate or
substitute open-market data.

Although [Forex.pk's robots.txt](https://www.forex.pk/robots.txt) does not
disallow the two rate pages, its [Terms of Use](https://www.forex.pk/termsofuse.htm)
restrict commercial use without prior written consent. Consequently, the
built-in Forex.pk primary is disabled by default. Enable it only after
obtaining permission by setting
`MARKET_DATA_CURRENCY_FOREXPK_PERMITTED=true`; otherwise configure a separately
licensed source. The adapter can be replaced without changing the ETL engine.

The free, [CC0-licensed Currency API](https://github.com/fawazahmed0/exchange-api)
publishes daily mid/reference values without local
buy/sell spreads. The two configured mirrors carry the same upstream dataset;
the second improves transport availability but is not an independent price
source. These quotes use `market_scope=international` and
`source_status=reference`. They are never used as interbank or open-market
fallbacks. Currency API dated data can be delayed by a calendar day; the ETL
rejects data outside the currency freshness window rather than stamping it
with fetch time.

`ExchangeRate-API` is not used for persisted output because its [terms](https://www.exchangerate-api.com/terms)
prohibit redistribution and programmatic/automatic access to its rate data.

Each persisted quote includes `source_status`: `primary`, `secondary`,
`reference`, or `unknown`. A local secondary must be configured from a separately permitted source; it
is deliberately not synthesized from an international API. A primary custom
URL overrides the opt-in Forex.pk adapter. Configure each market independently:

```text
MARKET_DATA_CURRENCY_PAKISTAN_INTERBANK_SECONDARY_URL=https://rates.example.org/interbank
MARKET_DATA_CURRENCY_PAKISTAN_INTERBANK_SECONDARY_SOURCE_NAME=Licensed interbank feed
MARKET_DATA_CURRENCY_PAKISTAN_INTERBANK_SECONDARY_MARKET_SCOPE=pakistan_interbank
MARKET_DATA_CURRENCY_PAKISTAN_INTERBANK_SECONDARY_FORMAT=json
```

Replace `PAKISTAN_INTERBANK` with `PAKISTAN_OPEN` for the other market. JSON
feeds default to `{ "data": [{ "symbol": "USD", "buy": 280, "sell": 281,
"sourceTimestamp": "2026-12-03T05:00:00Z" }] }`. Map provider-specific fields
with `ROWS_PATH`, `SYMBOL_PATH`, `NAME_PATH`, `BUY_PRICE_PATH`,
`SELL_PRICE_PATH`, and `SOURCE_TIMESTAMP_PATH`. For HTML, use `FORMAT=html`
with `ROW_SELECTOR`, `SYMBOL_SELECTOR`, `BUY_PRICE_SELECTOR`,
`SELL_PRICE_SELECTOR`, and `SOURCE_TIMESTAMP_SELECTOR`. The custom host must
be in `MARKET_DATA_ALLOWED_HOSTS`; provide a distinct permitted source for a
real fallback.

The stored `price` for a local currency quote is the arithmetic midpoint of
the source's buy and sell values; the original `buy_price` and `sell_price`
remain separately stored. The central ETL calculates `change_value` and
`change_percent` against the closest valid historical midpoint in a window
centered 24 hours before the current run. If that baseline does not exist, the
change is null; weekends, first-day operation, and missing history do not
produce a fabricated delta. History snapshots preserve both bid/ask values.

## Cryptocurrency prices

The crypto module fetches BTC, ETH, and USDT USD prices from CoinGecko first
and Binance Spot second. CoinGecko's Simple Price request asks only for USD,
24-hour percentage change, and the provider's source update time; an optional
Demo API key is read from the server-only `COINGECKO_API_KEY` environment
variable and sent in the `x-cg-demo-api-key` header. Binance uses its 24-hour
ticker endpoint with the direct `BTCUSD`, `ETHUSD`, and `USDTUSD` symbols.
Both sources' observed 24-hour change values and source timestamps are
validated; the Binance percent change is cross-checked against its open and
last prices. The values stored in `change_value` and `change_percent` are
calculated by the central engine from a valid historical snapshot near 24
hours earlier; absent history produces null changes. These public endpoints
are subject to provider rate limits, availability, and market/access
restrictions. The shared HTTP client honors 429 retry guidance with bounded
retries; a missing direct-USD market or an unavailable provider triggers
fallback rather than substituting a different quote denomination.

USDT uses its observed `USDT/USD` market price from each provider. It is not
assumed to equal one USD; the quote name explicitly identifies it as a market
observation.

PKR is calculated only when a permitted/configured Pakistan interbank USD/PKR
provider returns a fresh, valid quote within the currency freshness window.
The source's USD/PKR midpoint is used, and the crypto quote retains the
interbank source URL and timestamp separately from its crypto source
attribution. International reference-rate APIs and open-market quotes are not
used for this conversion. If no current interbank quote is available, USD
observations remain available with `price_pkr=null`; the job logs the missing
conversions and fails instead of keeping or presenting a stale PKR value.
Primary crypto quotes are retained when already converted; Binance may fill
missing assets or replace a primary observation only when it supplies the
missing valid PKR conversion. The ETL requires fresh PKR conversions for all
three assets for a successful crypto job.

## Gold, silver, and Sarafa rates

The international providers return XAU/USD or XAG/USD per troy ounce. The
engine derives USD per gram using `1 troy ounce = 31.1034768 grams`. It derives
PKR per tola and PKR per 10 grams from the fresh international metal quote and
USD/PKR reference rate (`1 tola = 11.664 grams`). Gold estimates include 24K,
22K, 21K, and 18K purity factors (`karat / 24`).

Calculated rows use `market_scope=international`, `is_estimate=true`, distinct
`*-EST-*` symbols, and names/source attribution identifying them as estimates,
not Sarafa quotations. They retain both metal and FX source URLs and timestamps.
If no fresh FX reference is available, no PKR estimates are emitted. Estimates
are never copied into `market_scope=sarafa`.

Sarafa inputs are actual local quotations from an operator-configured,
permitted source. For each primary or secondary source, use
`MARKET_DATA_GOLD_SARAFA_PRIMARY_*` or
`MARKET_DATA_SILVER_SARAFA_PRIMARY_*` (replace `PRIMARY` with `SECONDARY` for
the fallback). JSON feeds default to:

```json
{
  "data": [
    {
      "karat": 24,
      "per_tola": 500000,
      "per_10_grams": 428500,
      "sourceTimestamp": "2026-12-03T06:00:00Z"
    }
  ]
}
```

For gold, include a real row for each quoted karat; for silver, omit `karat`.
Map source-specific fields with `ROWS_PATH`, `KARAT_PATH`, `PER_TOLA_PATH`,
`PER_10_GRAMS_PATH`, and `SOURCE_TIMESTAMP_PATH`. HTML table adapters use
`FORMAT=html` with `ROW_SELECTOR`, `KARAT_SELECTOR` (gold only),
`PER_TOLA_SELECTOR`, `PER_10_GRAMS_SELECTOR`, and
`SOURCE_TIMESTAMP_SELECTOR`. Missing local units or karats remain missing and
are not synthesized from international estimates.

## Pakistani petroleum prices

The built-in primary adapter parses the latest dated table from
[PSO's published fuel-price page](https://psopk.com/en/fuels/fuel-prices) using
Cheerio. It maps `PREMIER EURO 5` to petrol (Super), `HI-CETANE DIESEL EURO 5`
to high-speed diesel, `SKO` to kerosene, and `LDO` to light diesel oil. The
adapter reads the schedule's `Effective From` date as Pakistan Standard Time
(UTC+5), stores the equivalent UTC source timestamp, and never substitutes the
fetch time. The PSO page disclaims applicable freight charges and states that
retail prices include freight; these are PSO-published product schedule prices,
not a nationwide OGRA/Government of Pakistan notification. That distinction is
included in each quote's name and `source_name`.

[OGRA's notified oil-price pages](https://ogra.org.pk/latest-notified-oil-prices)
and [kerosene notifications](https://ogra.org.pk/kerosene-prices) list dated
PDF notifications rather than a stable machine-readable price table. The
[Petroleum Division](https://petroleum.gov.pk/) publishes dated notifications
and announcements, often as documents or images, but no documented API or
consistently structured four-product feed was found. [PakistanPetrolPrices.com](https://pakistanpetrolprices.com/) showed December 3
rates that disagreed with PSO's schedule for kerosene and LDO.
[CheckPrice.pk](https://checkprice.pk/petrol-price-in-pakistan-today/) showed a
November 7 PSO schedule while describing it as current in December. Neither is
used as a fallback. Public accessibility alone is not treated as permission to
republish or to interpret a PDF as a verified current rate.

An operator may configure a permitted official or reputable secondary JSON or
HTML source. For each tier, set `MARKET_DATA_PETROLEUM_PRIMARY_*` or
`MARKET_DATA_PETROLEUM_SECONDARY_*`; custom hosts must be added to
`MARKET_DATA_ALLOWED_HOSTS`. Require all four symbols:
`PETROL_SUPER,HIGH_SPEED_DIESEL,KEROSENE_OIL,LIGHT_DIESEL_OIL`, use scope
`pakistan_national`, currency `PKR`, and unit `PKR_per_liter`. The configured
primary can take precedence over PSO; the secondary fills missing symbols or
is used when the primary is unavailable. Generic HTML adapters require
source-timestamp selectors and do not infer a timestamp from the fetch time.

Petroleum prices are source-reported values only; no calculated or estimated
petroleum prices are emitted. `is_estimate` remains false. `source_status`
records whether the selected feed was primary or secondary, while
`is_stale=true` means a current quote could not be refreshed and the stored
value must not be presented as newly verified. All four products are required
for a successful petroleum job; any missing product keeps its previous value
stale and the job is logged as failed. The default effective-date freshness
window is 30 days, configurable with
`MARKET_DATA_PETROLEUM_MAX_AGE_MS`; a source date beyond that window is rejected
even if the page was fetched just now.

## PSX KSE-100 index

The required stock symbol is `KSE-100`, stored with
`market_scope=pakistan_national`, `currency=XXX`, and `unit=index_points`. The adapter
requires a positive current index value, positive previous close, daily point
and percentage changes, a recognized source market status, a source update
timestamp, and source attribution. If the permitted source provides current
value and previous close but omits daily changes, those two changes are
calculated from the observed values; supplied changes are checked against the
same calculation. Those feed values are validated before the central engine
sets its `change_value` and `change_percent` from the 24-hour historical
baseline. Missing previous close or market status rejects the record.

No automatic PSX DPS request is made because access could not be verified.
Inspection requests for the homepage and `robots.txt` each failed with HTTP
462; this does not establish whether the portal has an API or what reuse it
permits.
Configure a documented and permitted source as `MARKET_DATA_STOCK_PRIMARY_*`
and, if available, a distinct permitted backup as
`MARKET_DATA_STOCK_SECONDARY_*`. Both use the shared HTTPS/host allowlist,
timeout, retry, and response-size safeguards. The generic provider mappings
accept JSON or HTML; map source-specific fields/selectors as documented in
Configuration below. Never point these settings at a guessed or access-
restricted endpoint.

If no primary or secondary source returns a fresh, valid KSE-100 record, the
job fails with the source limitation in `scraper_logs`; any previous quote is
marked `is_stale=true`. No placeholder index price is inserted. The stored
`market_status` remains the last source-reported market state, so consumers
must treat `is_stale` as the current availability indicator. The source update
timestamp is retained separately from ETL fetch time. Default stock freshness
is 72 hours to accommodate weekends; configure
`MARKET_DATA_STOCK_MAX_AGE_MS` if the permitted source's publication cadence
or an exchange holiday requires a different window.

## Configuration

Set the following server-only values in the deployment environment:

```text
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
SUPABASE_SERVICE_ROLE_KEY
CRON_SECRET
MARKET_DATA_ADMIN_SECRET
METALPRICE_API_KEY
COINGECKO_API_KEY
MARKET_DATA_CURRENCY_FOREXPK_PERMITTED
```

Set `CRON_SECRET` to a random value of at least 16 characters in Vercel's
Production environment. Vercel sends it as a bearer token when invoking each
cron. `MARKET_DATA_ADMIN_SECRET` should be a separate administrator-only
secret. The previous `MARKET_DATA_CRON_SECRET` remains accepted only by the
legacy `/api/market-data/sync` route. Never prefix these variables with
`NEXT_PUBLIC_` or expose them to browser code. The built-in providers need no
credentials. Custom provider hosts must be explicitly allowlisted:

```text
MARKET_DATA_ALLOWED_HOSTS=prices.example.org,market.example.net
```

For either `petroleum` or `stock`, configure primary and/or secondary sources
using the following names (replace `PETROLEUM` with `STOCK`, and `PRIMARY` with
`SECONDARY` as needed):

```text
MARKET_DATA_PETROLEUM_PRIMARY_URL=https://prices.example.org/api/latest
MARKET_DATA_PETROLEUM_PRIMARY_SOURCE_NAME=Licensed provider name
MARKET_DATA_PETROLEUM_PRIMARY_MARKET_SCOPE=pakistan_national
MARKET_DATA_PETROLEUM_PRIMARY_CURRENCY=PKR
MARKET_DATA_PETROLEUM_PRIMARY_UNIT=PKR_per_liter
MARKET_DATA_PETROLEUM_PRIMARY_FORMAT=json
MARKET_DATA_PETROLEUM_PRIMARY_EXPECTED_SYMBOLS=PETROL_SUPER,HIGH_SPEED_DIESEL,KEROSENE_OIL,LIGHT_DIESEL_OIL
```

The JSON adapter defaults to a `{ "data": [...] }` response with `symbol`,
`name`, `price`, and `sourceTimestamp` properties. Configure dot-separated
paths if the permitted source uses different field names:

```text
MARKET_DATA_PETROLEUM_PRIMARY_ROWS_PATH=results.prices
MARKET_DATA_PETROLEUM_PRIMARY_SYMBOL_PATH=code
MARKET_DATA_PETROLEUM_PRIMARY_NAME_PATH=product
MARKET_DATA_PETROLEUM_PRIMARY_PRICE_PATH=amount
MARKET_DATA_PETROLEUM_PRIMARY_SOURCE_TIMESTAMP_PATH=updated_at
MARKET_DATA_PETROLEUM_PRIMARY_BUY_PRICE_PATH=buy
MARKET_DATA_PETROLEUM_PRIMARY_SELL_PRICE_PATH=sell
```

Optional mappings include `CURRENCY_PATH`, `PRICE_USD_PATH`, `PRICE_PKR_PATH`,
`CHANGE_VALUE_PATH`, and `CHANGE_PERCENT_PATH`. For endpoints that need a key,
use `..._API_KEY`; the default request header is `Authorization: Bearer <key>`.
Set `..._API_KEY_HEADER` to use a different header name. API keys must not be
embedded in the public source URL.
`..._EXPECTED_SYMBOLS` is a comma-separated list used to let a secondary source
fill symbols missing from a partial primary response.

For permitted HTML tables, set `..._FORMAT=html` and configure
`..._ROW_SELECTOR`, `..._SYMBOL_SELECTOR`, `..._PRICE_SELECTOR`, and
`..._SOURCE_TIMESTAMP_SELECTOR`. The selectors are evaluated relative to each
row. The source timestamp is required for a quote to be accepted.

The configured adapter rejects non-HTTPS URLs, redirects, hosts not present
in `MARKET_DATA_ALLOWED_HOSTS`, oversized responses, invalid values, and
unsupported market scopes. Do not configure sources whose reuse or automated
access is not permitted.

## Central validation and fallback

All providers pass through the same category, symbol, market-scope, unit,
positive-price, timestamp, and source-data validation before selection. Zero
and negative quote prices are rejected. The engine compares each incoming
quote with the latest valid current snapshot for the same symbol and scope;
movements exceeding 30% are rejected by default so the secondary provider can
be tried. Configure `MARKET_DATA_MAX_PRICE_MOVEMENT_PERCENT` globally or
`MARKET_DATA_<CATEGORY>_MAX_PRICE_MOVEMENT_PERCENT` for one category to change
the threshold. A change in currency or unit relative to the stored quote is
also rejected rather than compared as if it were the same price series.

The latest valid snapshot used for anomaly detection is separate from the
24-hour historical baseline. The latter is selected from valid history within
24 hours plus/minus `MARKET_DATA_24H_BASELINE_TOLERANCE_MS` (default: two
hours), choosing the snapshot nearest the 24-hour target. If none exists,
`change_value` and `change_percent` are null; the previous polling price is
never substituted. The baseline query excludes stale and unavailable history.

Accepted records retain `source_name`, `source_timestamp`, `fetched_at`,
`data_status`, and `fallback_used`. ETL selection sets `data_status` to `live`
or `estimated` and records whether the selected provider is the secondary.
When validation or all providers fail, invalid values are not upserted; the
last database value is preserved and marked stale. Terminal HTTP failures,
provider failures, validation rejections, fallback usage, and category job
outcomes are logged. The HTTP client uses a timeout, bounded retries, and
`Retry-After` for rate limits.

For a permitted KSE-100 source, set the stock tier fields to
`MARKET_SCOPE=pakistan_national`, `CURRENCY=XXX`, and `UNIT=index_points`.
JSON defaults to `data` rows with `symbol`, `price`, `previousClose`,
`marketStatus`, and `sourceTimestamp`; map other names with
`MARKET_DATA_STOCK_PRIMARY_ROWS_PATH`, `_SYMBOL_PATH`, `_PRICE_PATH`,
`_PREVIOUS_CLOSE_PATH`, `_MARKET_STATUS_PATH`, and `_SOURCE_TIMESTAMP_PATH`.
Optional `_CHANGE_VALUE_PATH` and `_CHANGE_PERCENT_PATH` map source-reported
daily changes. For permitted HTML, configure the usual stock row, symbol,
price, and source timestamp selectors plus
`MARKET_DATA_STOCK_PRIMARY_PREVIOUS_CLOSE_SELECTOR` and
`MARKET_DATA_STOCK_PRIMARY_MARKET_STATUS_SELECTOR`. Replace `PRIMARY` with
`SECONDARY` for the backup. The source must provide a KSE-100 symbol
(`KSE-100`, `KSE100`, or equivalent `... INDEX` spelling), a timestamp with
an explicit timezone, and a recognizable market status such as open, closed,
pre-open, post-close, or halted.

## Freshness and failure behavior

Every quote retains the provider's source timestamp and the actual fetch
timestamp. A missing or future source timestamp, or a quote beyond the
category's maximum age, is rejected; fetch time is never substituted for source
time. Defaults are 30 minutes for metals, 24 hours for currency, 30 days for
petroleum, 5 minutes for crypto, and 72 hours for stock (to accommodate market
closures). Override with `MARKET_DATA_<CATEGORY>_MAX_AGE_MS` when the selected
source's publication cadence warrants it.

The engine tries providers in primary/secondary order and only loads a source
that returns validated, fresh records. If both fail, the previous rate remains
unchanged in value but is marked stale; the failed job is written to
`scraper_logs`. Before a refresh, existing rows for the category are marked
stale, and only successfully refreshed symbols are marked current. Readers
should filter `latest_rates.is_stale = false`; public API, ticker, and admin
response mappers also compare the source and fetch timestamps against the
category freshness limit, because the database stale flag is not a time-to-live.
Direct database consumers must perform the same age check. Expired snapshots
are excluded from spike-validation baselines. The route reports partial
failure rather than presenting a stale fallback as a live quote.
Requests use native `fetch`, a timeout, bounded retries for network errors,
timeouts, 429s and server errors, `Retry-After`, per-host request spacing, and
a response-size limit. HTML parsing uses Cheerio.

## Cron and manual synchronization

Apply all ten database migrations, configure the environment, and deploy
`vercel.json`. Vercel invokes `/api/cron/sync` with an authenticated `GET`;
category is selected by its query parameter. The endpoint also accepts an
authenticated `POST` with an optional JSON body such as
`{"category":"crypto"}`. Omitting the category or using `"all"` runs all six
independent category jobs. Each category writes status, execution duration,
record count, and fallback use to the scraper log and quote history.

The synchronization function has a 300-second Vercel execution limit
(supported on Hobby, Pro, and Enterprise). Provider requests also have bounded
timeouts and retries. Database-backed 360-second category leases prevent
duplicate category runs; a conflicting request gets
HTTP 409. Full synchronization acquires every category lease before starting,
so it cannot overlap a category-specific run. Vercel does not retry failed
cron invocations; inspect the function and scraper logs, then retry with the
manual endpoint if needed.

The checked-in schedules run each category once daily, staggered four hours
apart, and the stock job on weekdays after the Pakistan market session. This
is intentionally compatible with Hobby: Hobby permits at most one execution
per cron job per day and scheduling precision is ±59 minutes. Pro and
Enterprise support once-per-minute schedules with per-minute precision. For
more current market data on those plans, change the relevant entries in
`vercel.json` to schedules such as:

| Category | Suggested Pro schedule (UTC) |
| --- | --- |
| Gold | `*/15 * * * *` |
| Silver | `*/15 * * * *` |
| Currency | `*/30 * * * *` |
| Petroleum | `0 7 * * *` |
| Cryptocurrency | `*/5 * * * *` |
| PSX KSE-100 | `0 11 * * 1-5` |

These are recommendations, not assumptions about a provider's update cadence.
The [Vercel Cron limits](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing)
and [Cron documentation](https://vercel.com/docs/schedules/cron-jobs) describe
plan restrictions and UTC scheduling.

For administrator-triggered full synchronization:

```powershell
Invoke-RestMethod `
  -Method Post `
  -Uri "https://<your-host>/api/admin/market-data/sync" `
  -Headers @{ Authorization = "Bearer $env:MARKET_DATA_ADMIN_SECRET" }
```

For a single category, send `{"category":"gold"}` (or another supported
category) as a JSON body. This route uses a distinct admin secret and the
server-only Supabase service role. The cron route uses only `CRON_SECRET`;
neither secret is sent to browser code.

The browser-based monitoring dashboard uses an eight-hour signed,
HTTP-only administrator session and private, no-store APIs. See
[Administrator Operations Console](./admin-operations.md) for access setup,
endpoint details, and status interpretation.
