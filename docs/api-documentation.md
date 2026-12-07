# API documentation

The public read APIs are Next.js Route Handlers backed by Supabase PostgreSQL.
Rate and history reads use the server-side
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` under public-read RLS policies.
Scraper-health summaries use a server-side service-role query and expose only
the redacted API response; direct table access remains restricted. The
handlers never expose the service-role key. Monetary and index values are serialized
as decimal strings to avoid clients rounding financial values. Example values
below are illustrative; endpoints return only database query results.

All responses use this envelope:

```json
{
  "success": true,
  "data": [],
  "meta": {
    "lastUpdated": "2026-12-04T02:00:00.000Z",
    "count": 0
  }
}
```

Errors use the same structure with `success: false`, `data: null`, an
`error.code` and `error.message`, and `meta.lastUpdated: null`. Error messages
are suitable for clients and do not include database diagnostics.
Synchronization failures retain per-category results in `data` for diagnosis;
validation, authentication, and lock errors use `data: null`.

## Latest rates

### `GET /api/rates/all`

Returns all current rate rows, including stale rows with their stale status.
Optional query parameters:

| Parameter | Values | Default |
| --- | --- | --- |
| `category` | `gold`, `silver`, `currency`, `petroleum`, `crypto`, `stock` | all |
| `market_scope` | `international`, `pakistan_interbank`, `pakistan_open`, `pakistan_national`, `sarafa` | all |
| `include_stale` | `true`, `false` | `true` |

Example request: `GET /api/rates/all?category=crypto&include_stale=false`.
The response uses the rate object and envelope shown in the category example
below.

### `GET /api/rates/{category}`

Returns the same rate objects filtered to one supported category. Optional
query parameters are `market_scope` and `include_stale` with the values above.
Unsupported categories return 404. Pass `include_stale=false` if the consumer
must exclude stale quotes.

Rate objects include the current and normalized prices, currency, unit,
buy/sell values where available, 24-hour changes, `source` attribution,
`fetchedAt`, `updatedAt`, and:

```json
{
  "status": {
    "data": "live",
    "isStale": false,
    "isEstimate": false,
    "fallbackUsed": true
  }
}
```

Example:

```http
GET /api/rates/gold?market_scope=sarafa&include_stale=false
```

```json
{
  "success": true,
  "data": [
    {
      "symbol": "XAU-PKR-24K-TOLA",
      "name": "24K Gold per Tola",
      "price": "452500",
      "currency": "PKR",
      "unit": "PKR_per_tola",
      "changeValue": "2500",
      "changePercent": "0.55",
      "source": {
        "name": "Sarafa feed",
        "url": "https://rates.example.test/gold",
        "status": "primary",
        "timestamp": "2026-12-04T02:00:00.000Z"
      },
      "fetchedAt": "2026-12-04T02:00:02.000Z",
      "status": {
        "data": "live",
        "isStale": false,
        "isEstimate": false,
        "fallbackUsed": false
      }
    }
  ],
  "meta": {
    "lastUpdated": "2026-12-04T02:00:02.000Z",
    "count": 1
  }
}
```

The `meta.lastUpdated` value is the newest successful fetch time, not the
database row's `updated_at` (which can change when a row is marked stale).
Current-rate and ticker responses also apply each category's configured
freshness limit to both source and fetch timestamps. Expired records are
returned as stale even if no later synchronization has updated the database
stale flag; `include_stale=false` excludes them.

## Historical rates

### `GET /api/rates/history/{symbol}?days=7`

`days` accepts only `7` or `30` and defaults to `7`. Optional `category` and
`market_scope` query parameters disambiguate symbols used in multiple markets.
Symbols containing `/` must be URL-encoded, for example
`USD%2FPKR` or `XAU%2FUSD%2FTROY_OUNCE`.

The response contains a `series` array, one per matching rate identity
`(symbol, category, market_scope, unit)`. Each series identifies its current
stale/fallback state and has chronological `points` with price, timestamp,
source attribution, and historical data/fallback status. Stale and unavailable
history rows are not used as chart points. An oversized result returns 413;
narrow it with `category` or `market_scope`. `source.name` is null for
historical snapshots created before provider names were added to history; the
source URL/status remain available where they were captured.

Example:

```http
GET /api/rates/history/BTC?days=7
```

```json
{
  "success": true,
  "data": {
    "symbol": "BTC",
    "days": 7,
    "series": [
      {
        "symbol": "BTC",
        "category": "crypto",
        "marketScope": "international",
        "unit": "USD_per_coin",
        "currency": "USD",
        "status": {
          "data": "live",
          "isStale": false,
          "isEstimate": false,
          "fallbackUsed": false
        },
        "points": [
          {
            "recordedAt": "2026-12-03T02:00:00.000Z",
            "price": "91000",
            "priceUsd": "91000",
            "pricePkr": "25480000",
            "changeValue": "1200",
            "changePercent": "1.33",
            "source": {
              "name": "CoinGecko",
              "status": "primary",
              "timestamp": "2026-12-03T01:59:58.000Z"
            },
            "status": {
              "data": "live",
              "isEstimate": false,
              "fallbackUsed": false
            }
          }
        ]
      }
    ]
  },
  "meta": {
    "lastUpdated": "2026-12-03T02:00:00.000Z",
    "count": 1
  }
}
```

## Ticker

### `GET /api/ticker`

Returns a compact array for embeds and external websites. It includes symbol,
category, market scope, price/currency/unit, change, source, timestamp, and
stale/fallback status. No API key is required; consumers must not treat a
quote with `status.isStale: true` as current.

```http
GET /api/ticker
```

```json
{
  "success": true,
  "data": [
    {
      "symbol": "BTC",
      "category": "crypto",
      "marketScope": "international",
      "price": "91000",
      "currency": "USD",
      "unit": "USD_per_coin",
      "changePercent": "1.33",
      "source": { "name": "CoinGecko", "status": "primary" },
      "updatedAt": "2026-12-04T02:00:02.000Z",
      "status": { "data": "live", "isStale": false, "fallbackUsed": false }
    }
  ],
  "meta": { "lastUpdated": "2026-12-04T02:00:02.000Z", "count": 1 }
}
```

The standalone, embeddable ticker is available at `/widget/ticker` with
`?theme=dark` or `?theme=light`. It consumes this public endpoint and does not
call administrator or synchronization APIs. See
[`ticker-widget.md`](./ticker-widget.md) for iframe examples and the
widget-only framing headers.

## Scraper health

### `GET /api/health/scrapers`

Returns the latest recorded synchronization status for each category,
including record count, execution duration, and last-run timestamp. The public
response excludes internal error messages; the database grants this API
column-level access to health fields only. Categories with no run are marked
`unknown`; overall health is `healthy`, `degraded`, `failed`, or `unknown`.

```http
GET /api/health/scrapers
```

```json
{
  "success": true,
  "data": {
    "status": "degraded",
    "categories": [
      {
        "category": "gold",
        "status": "fallback_used",
        "recordsUpdated": 12,
        "executionMs": 1840,
        "lastRunAt": "2026-12-04T02:00:02.000Z"
      }
    ]
  },
  "meta": { "lastUpdated": "2026-12-04T02:00:02.000Z", "count": 6 }
}
```

The health example shows one category for readability; the response always
contains all six supported categories.

## Cron and administrator synchronization

### `POST /api/cron/sync`

Requires `Authorization: Bearer <CRON_SECRET>`. Vercel Cron itself calls this
route with authenticated `GET`; `POST` is also supported for protected manual
automation. Send an optional category as `{"category":"gold"}`. Omit it or use
`{"category":"all"}` for a full sync. The cron route is also category-aware
through its query parameter.

```http
POST /api/cron/sync
Authorization: Bearer <CRON_SECRET>
Content-Type: application/json

{"category":"gold"}
```

The response contains the category `success`, `fallback_used`, or `failed`
result, including `records_updated`, `execution_ms`, and any error summary.
For synchronization responses, `meta.lastUpdated` is the job completion time;
quote publication and fetch timestamps remain in the returned job data.

```json
{
  "success": true,
  "data": {
    "category": "gold",
    "job_name": "market-data:gold",
    "status": "fallback_used",
    "records_updated": 12,
    "error_message": null,
    "execution_ms": 1840
  },
  "meta": {
    "lastUpdated": "2026-12-04T02:00:02.000Z",
    "count": 12
  }
}
```

### `POST /api/admin/market-data/sync`

For administrator-triggered synchronization, use the separate
`MARKET_DATA_ADMIN_SECRET` bearer token. The optional JSON `category` works as
above; omitting it runs all categories. The legacy
`POST /api/market-data/sync` remains available with the admin secret or the
previous `MARKET_DATA_CRON_SECRET`.

Every category persists its own scraper-log result, duration, updated record
count, and `success`, `fallback_used`, or `failed` status. Valid previous
prices are preserved and marked stale when no valid refresh is available.
Successful fallback data is explicitly identified in the response and
history. Requests conflicting with an active category/full-sync lease return
409. A failed or partial sync returns HTTP 500 while retaining per-category
results in the response and database logs.

Public reads support `GET` and CORS preflight `OPTIONS`; they send no cookies
and do not allow credentials. Set `MARKET_DATA_CORS_ORIGINS` to a
comma-separated origin allowlist. If unset, public read endpoints allow
`Access-Control-Allow-Origin: *`. Protected sync routes do not enable CORS.

Read response cache lifetimes are 15 seconds for rates, 10 seconds for ticker
and health, and 60 seconds for history, each with stale-while-revalidate.
Invalid queries return 400, unsupported categories/symbols return 404,
missing Supabase configuration returns 503, and unexpected database failures
return 500.
