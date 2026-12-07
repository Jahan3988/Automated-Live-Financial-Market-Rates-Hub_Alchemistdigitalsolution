# Data sources and limitations

## Source policy

Only quotes with a valid provider response, source attribution, source
timestamp, and fetch timestamp are eligible for persistence. The application
does not infer a provider timestamp from fetch time, invent missing prices, or
replace a local quotation with an international reference. Secondary providers
are independent only when documented as such; a mirror of the same upstream
dataset is a transport fallback, not an independent price source.

Source availability and terms can change. Confirm permission, rate limits, and
redistribution rights with the source before production use.

## Provider matrix

| Market data | Implemented source(s) | Scope and operational limitation |
| --- | --- | --- |
| International gold and silver | Gold API primary; optional MetalpriceAPI secondary | XAU/XAG in USD per troy ounce; normalized to USD per gram. MetalpriceAPI requires `METALPRICE_API_KEY`. External endpoint availability is not asserted by the adapter. |
| Pakistani gold and silver | Configurable primary and secondary JSON/HTML adapters | Actual local Sarafa observations only. No local feed is preconfigured; missing local values remain unavailable. |
| International FX references | CC0 Currency API via jsDelivr; Cloudflare Pages mirror as transport fallback | Daily USD-base reference rates cross-calculated to PKR. The mirror contains the same upstream dataset. Neither is a Pakistani interbank/open-market bid/ask feed. |
| Pakistani interbank and open-market FX | Configurable per-market primary/secondary adapters; optional built-in Forex.pk parser; manually configured SBP M2M PDF benchmark | The SBP adapter reads only the READY tenor and represents a single interbank benchmark, not buy/sell quotes. It is disabled until an official PDF URL is configured; automatic publication discovery and live retrieval have not been verified. Forex.pk remains permission-gated. |
| Petroleum | PSO published fuel-price page; configurable provider adapters | PSO table parser handles the latest dated schedule and four required products. It is not an OGRA or Government of Pakistan notification. No verified official/independent secondary feed is configured. |
| Cryptocurrency | CoinGecko primary; Binance Spot secondary | BTC, ETH, USDT observations in USD. CoinGecko demo key is optional. Binance direct USD market-symbol availability must be confirmed for the deployment. |
| Crypto PKR | Fresh Pakistani interbank USD/PKR provider quote | No international reference or open-market rate is substituted. If FX is unavailable, PKR conversion is absent and the category job reports failure. |
| PSX KSE-100 | Strict configurable primary/secondary source adapter; disabled DPS probe | DPS access and reuse could not be verified; prior public inspection returned HTTP 462 for the homepage and `robots.txt`. No endpoint is guessed or polled. Configure only a documented, permitted source. |
| Editorial news | No provider | The dashboard explicitly reports that no editorial feed is connected. It shows data-derived observations without inferring causes. |

## International metals

Gold and silver adapters read `https://api.gold-api.com/price/XAU` and
`https://api.gold-api.com/price/XAG`. An optional secondary uses
MetalpriceAPI. The code converts the observed USD/troy-ounce quote to USD/gram
using `31.1034768 grams per troy ounce`.

International-to-PKR calculations use a fresh international USD/PKR
**reference** rate. They are labeled estimates, retain both source timestamps
and URLs, and remain in `international` scope. Gold purity estimates use
`karat / 24`; a tola is exactly `11.664 grams`. No calculated amount is
substituted for a local Sarafa quotation.

## Pakistani FX

The free CC0 Currency API is a reference dataset. It provides daily mid/reference
values, not Pakistani buy/sell spreads. The two configured locations use the
same underlying dataset; the mirror improves transport availability only.

The optional Forex.pk adapter parses interbank and open-market tables
separately, retaining each page's reported buy, sell, and local publication
time. Its rates are indicative and not executable dealer quotations. Terms
restrict commercial use without prior written consent. Set
`MARKET_DATA_CURRENCY_FOREXPK_PERMITTED=true` only after obtaining that
permission. Otherwise, configure permitted primary and secondary sources under
`MARKET_DATA_CURRENCY_PAKISTAN_INTERBANK_*` and
`MARKET_DATA_CURRENCY_PAKISTAN_OPEN_*`.

No international reference fallback is allowed into either Pakistani scope.
The midpoint is used for the stored currency rate and 24-hour change; original
buy/sell values remain separately preserved.

The SBP M2M provider accepts only an explicitly configured official PDF URL
under `www.sbp.org.pk`; it does not discover newer publications. It reads the
READY tenor for USD, EUR, GBP, SAR, and AED and leaves buy/sell values null.
The source provides a publication date without a publication time; the
timestamp fields use midnight UTC solely as a date anchor, not as a claimed
publication time. Existing currency freshness validation still rejects an old
publication. Live retrieval has not been verified from the development
environment.

## Petroleum

The PSO page parser reads these products from the latest dated schedule:

- `PREMIER EURO 5` → Petrol (Super)
- `HI-CETANE DIESEL EURO 5` → High-Speed Diesel
- `SKO` → Kerosene Oil
- `LDO` → Light Diesel Oil

It records the schedule's effective date as the source timestamp and labels
each record as a PSO-published schedule, not an official government
notification. OGRA and Petroleum Division sources publish dated documents;
no stable machine-readable feed is included. Other public price trackers are
not used as fallback without source verification and reuse permission.

## Cryptocurrency and PSX

CoinGecko supplies BTC, ETH, and USDT USD prices, 24-hour movement, and update
timestamps. Binance's adapter requests `BTCUSD`, `ETHUSD`, and `USDTUSD` 24-hour
tickers. Missing or unavailable direct USD pairs fail validation; the system
does not silently substitute USDT-denominated markets. USDT is an observed
market value, not assumed to be exactly one USD.

KSE-100 records must have a positive current value and previous close, valid
daily movement, recognized market status, source timestamp, and attribution.
When no configured permitted source is available, the stored quote is marked
stale and the job fails; no placeholder index value is emitted.

## Configuration references

Built-in and generic provider configuration, JSON field mappings, permitted
HTML selectors, source freshness limits, movement thresholds, and retry rules
are documented in [market-data-etl.md](./market-data-etl.md). The reference
environment template is [`.env.example`](../.env.example); its values are
placeholders, not production credentials.
