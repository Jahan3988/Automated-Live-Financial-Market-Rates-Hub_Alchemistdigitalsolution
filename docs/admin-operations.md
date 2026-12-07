# Administrator Operations Console

The protected operations console is available at `/admin`. It reads provider
attempts, category synchronization outcomes, and the latest stored source
attribution from Supabase; it does not fabricate provider health or simulate
successful jobs.

## Configuration and access

Configure these server-only environment variables:

```text
MARKET_DATA_ADMIN_SECRET
NEXT_PUBLIC_SUPABASE_URL
SUPABASE_SERVICE_ROLE_KEY
```

Use a unique, high-entropy `MARKET_DATA_ADMIN_SECRET` distinct from
`CRON_SECRET`. Never add either secret to a `NEXT_PUBLIC_` variable. The
administrator supplies the secret over the same-origin sign-in form. The
server compares it in constant time and issues a signed, eight-hour
`HttpOnly; SameSite=Strict` session cookie (`Secure` in production). The
credential is not persisted in browser storage. Sign-in, sign-out, and
browser-triggered synchronization require an exact same-origin `Origin`.

The service-role key is used only in server-side admin database queries and
never reaches the browser. All admin API responses are `no-store`; the
administrative page is excluded from search indexing. If the required
environment is absent, the page or API reports that configuration is
unavailable instead of returning empty or simulated monitoring data.

## Admin API used by the console

All routes below require a valid administrator session, except the sign-in
request:

| Method and route | Purpose |
| --- | --- |
| `POST /api/admin/session` | Exchange the administrator credential for a session cookie. |
| `DELETE /api/admin/session` | Revoke the browser session cookie. |
| `GET /api/admin/market-data/overview` | Return category/provider health and latest stored source attribution. |
| `GET /api/admin/market-data/logs?page=1&category=gold&status=failed` | Return filtered, 25-row scraper-log pages. |
| `POST /api/admin/market-data/sync` | Start a full or category-specific synchronization. |

Supported log categories are `gold`, `silver`, `currency`, `petroleum`,
`crypto`, and `stock`; supported statuses are `success`, `fallback_used`, and
`failed`. Invalid or repeated query parameters are rejected. Private log error
messages are available only through the session-protected routes.

The browser sync action uses `{"category":"gold"}` for a single category or
`{"category":"all"}` for the full independent job set. Existing server-side
bearer access to the sync route remains available for automation; it is not
used by the browser. Cron authentication continues to use `CRON_SECRET` on
`/api/cron/sync`.

## Interpreting provider health

- Provider status and last-success/last-failure times come from persisted
  `provider:<category>:<provider-id>` attempt logs. A provider with no attempt
  recorded is shown as unknown, not healthy.
- Category outcomes come from `market-data:<category>` scraper logs.
- â€œFallback usedâ€ reflects the last category outcome or a stored secondary
  source attribution. It does not imply that the primary feed succeeded.
- Latest source attribution includes stored stale rows; an amber marker and
  the data status distinguish stale observations from currently valid data.
- The displayed source timestamp is supplied by the upstream source; the fetch
  timestamp is when the server retrieved it. Neither is substituted for the
  other.
- The synchronization progress indicator reports that the request is running;
  it does not estimate job completion. The result is displayed only after the
  protected sync endpoint responds and monitoring/log data is refreshed.
