# Standalone market ticker widget

The ticker is available at `/widget/ticker` and is designed to be embedded as
an iframe without loading the Pak Market navigation or dashboard shell.

## Themes and data

- `/widget/ticker?theme=dark` is the default dark terminal theme.
- `/widget/ticker?theme=light` selects the light theme.
- The widget reads only `GET /api/ticker`, a compact public read endpoint.
- Quotes are matched by symbol, category, market scope, and unit. Missing
  records remain unavailable; the widget never substitutes another market or
  creates a price.
- Values, change indicators, source attribution, and fetch times come from the
  API response. Stale, estimated, alternate-source, unavailable, and
  unconfirmed-after-refresh-failure states are labeled.
- The browser polls every 15 seconds. The API's own cache remains in effect.
  A price animation runs only when a subsequent response contains a different
  numeric price for that quote.

The tape contains International Gold USD/Troy Ounce, Pakistan Gold 24K/Tola,
USD/PKR Interbank, Petrol (Super), Bitcoin USD, and KSE-100.

## Embed example

Replace `markets.example.com` with the deployed public host:

```html
<iframe
  src="https://markets.example.com/widget/ticker?theme=dark"
  title="Live financial market ticker"
  loading="lazy"
  referrerpolicy="strict-origin-when-cross-origin"
  style="display:block;width:100%;height:101px;border:0"
></iframe>
```

For a light news-site theme, use:

```html
<iframe
  src="https://markets.example.com/widget/ticker?theme=light"
  title="Financial market ticker"
  loading="lazy"
  referrerpolicy="strict-origin-when-cross-origin"
  style="display:block;width:100%;height:101px;border:0"
></iframe>
```

If the publisher sets a Content Security Policy, its `frame-src` must allow
the deployed Pak Market host. The widget response sends
`Content-Security-Policy: frame-ancestors http: https:` only on the widget
route so it can be embedded by external news sites. The API and administrative
routes do not receive this framing policy. The widget does not use or expose
administrator endpoints, secrets, cookies, or service-role credentials.

The ticker pauses on hover or keyboard focus. With reduced motion enabled, the
automatic loop and price effects stop; the single tape remains horizontally
scrollable. Each repeated visual segment is hidden from assistive technology
and cannot receive focus.
