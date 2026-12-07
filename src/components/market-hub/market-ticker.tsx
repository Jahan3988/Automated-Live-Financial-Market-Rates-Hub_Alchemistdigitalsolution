"use client";

import { useEffect, useRef, useState } from "react";
import {
  formatTickerChange,
  formatTickerTime,
  formatTickerValue,
  getLatestTickerTimestamp,
  getTickerDirection,
  getTickerStatus,
  parseTickerApiPayload,
  selectTickerQuotes,
  type SelectedTicker,
  type TickerQuote,
} from "./ticker-utils";

type MarketTickerProps = {
  theme: "dark" | "light";
};

const refreshIntervalMs = 15_000;
const requestTimeoutMs = 8_000;

export function MarketTicker({ theme }: MarketTickerProps) {
  const [quotes, setQuotes] = useState<TickerQuote[]>([]);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [hasAttempted, setHasAttempted] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const selectedTickers = selectTickerQuotes(quotes);
  const staleCount = selectedTickers.filter(
    ({ quote }) => quote && (quote.status.isStale || quote.status.data === "stale"),
  ).length;
  const availableCount = selectedTickers.filter(
    ({ quote }) => quote && quote.price !== null,
  ).length;

  useEffect(() => {
    let stopped = false;
    let retryTimer: number | undefined;
    let requestController: AbortController | null = null;
    let requestTimer: number | undefined;

    const poll = async () => {
      if (stopped) {
        return;
      }
      requestController = new AbortController();
      requestTimer = window.setTimeout(
        () => requestController?.abort(),
        requestTimeoutMs,
      );

      try {
        const response = await fetch("/api/ticker", {
          method: "GET",
          headers: { Accept: "application/json" },
          cache: "no-store",
          signal: requestController.signal,
        });
        const payload: unknown = await response.json();
        if (!response.ok) {
          const parsed = parseTickerApiPayload(payload);
          throw new Error(
            `Ticker feed request failed (${response.status}); received ${parsed.data.length} records.`,
          );
        }
        const parsed = parseTickerApiPayload(payload);
        if (!stopped) {
          setQuotes(parsed.data);
          setLastUpdated(
            parsed.meta?.lastUpdated ?? getLatestTickerTimestamp(parsed.data),
          );
          setRefreshError(null);
        }
      } catch (error) {
        if (!stopped) {
          setRefreshError(
            requestController.signal.aborted
              ? "Market data refresh timed out."
              : error instanceof Error
                ? error.message
                : "Market data could not be refreshed.",
          );
        }
      } finally {
        if (requestTimer !== undefined) {
          window.clearTimeout(requestTimer);
        }
        if (!stopped) {
          setHasAttempted(true);
          retryTimer = window.setTimeout(poll, refreshIntervalMs);
        }
      }
    };

    void poll();
    return () => {
      stopped = true;
      if (retryTimer !== undefined) {
        window.clearTimeout(retryTimer);
      }
      if (requestTimer !== undefined) {
        window.clearTimeout(requestTimer);
      }
      requestController?.abort();
    };
  }, []);

  const topStatus = !hasAttempted
    ? "CONNECTING"
    : refreshError
      ? quotes.length > 0
        ? "REFRESH DELAYED"
        : "FEED UNAVAILABLE"
      : availableCount === 0
        ? "NO PUBLISHED QUOTES"
        : staleCount > 0
          ? `${staleCount} DELAYED`
          : "FEED CONNECTED";
  const topStatusTone = refreshError || staleCount > 0 ? "warning" : "neutral";

  return (
    <main className="ticker-widget" data-theme={theme}>
      <header className="ticker-widget__masthead">
        <div className="ticker-widget__brand" aria-label="Meridian market ticker">
          <span className="ticker-widget__brand-mark" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span className="ticker-widget__brand-name">MERIDIAN</span>
          <span className="ticker-widget__brand-divider" aria-hidden="true" />
          <span className="ticker-widget__brand-detail">MARKET TAPE</span>
        </div>
        <div className="ticker-widget__masthead-meta">
          <span
            className={`ticker-widget__connection ticker-widget__connection--${topStatusTone}`}
            role="status"
            aria-live="polite"
            title={refreshError ?? undefined}
          >
            <span className="ticker-widget__connection-dot" aria-hidden="true" />
            {topStatus}
          </span>
          <span className="ticker-widget__updated">
            <span>LAST UPDATE</span>
            <time dateTime={lastUpdated ?? undefined}>
              {formatTickerTime(lastUpdated)}
            </time>
          </span>
        </div>
      </header>

      <section
        className="ticker-widget__viewport"
        aria-label="Financial market ticker"
      >
        <div className="ticker-widget__track">
          {[0, 1, 2, 3].map((copy) => (
            <TickerSequence
              key={copy}
              copy={copy}
              tickers={selectedTickers}
              refreshFailed={refreshError !== null}
            />
          ))}
        </div>
      </section>
      <span className="ticker-widget__screen-reader-status" role="status">
        {refreshError
          ? `Market data refresh issue: ${refreshError}`
          : hasAttempted
            ? `${availableCount} of 6 requested markets have prices.`
            : "Loading market data."}
      </span>
    </main>
  );
}

function TickerSequence({
  copy,
  tickers,
  refreshFailed,
}: {
  copy: number;
  tickers: SelectedTicker[];
  refreshFailed: boolean;
}) {
  return (
    <ul
      className="ticker-widget__sequence"
      aria-label={copy === 0 ? "Market quotes" : undefined}
      aria-hidden={copy === 0 ? undefined : true}
      inert={copy === 0 ? undefined : true}
    >
      {tickers.map(({ instrument, quote }) => (
        <TickerItem
          key={`${copy}-${instrument.symbol}`}
          instrument={instrument}
          quote={quote}
          refreshFailed={refreshFailed}
        />
      ))}
    </ul>
  );
}

function TickerItem({
  instrument,
  quote,
  refreshFailed,
}: SelectedTicker & { refreshFailed: boolean }) {
  const previousPrice = useRef<number | null>(null);
  const [priceDirection, setPriceDirection] = useState<"up" | "down" | null>(
    null,
  );
  const price = quote?.price ?? null;

  useEffect(() => {
    const currentPrice = price === null ? null : Number(price);
    const previous = previousPrice.current;
    previousPrice.current = currentPrice;
    if (
      currentPrice === null ||
      previous === null ||
      currentPrice === previous ||
      refreshFailed ||
      quote?.status.isStale
    ) {
      return;
    }

    setPriceDirection(currentPrice > previous ? "up" : "down");
    const timer = window.setTimeout(() => setPriceDirection(null), 900);
    return () => window.clearTimeout(timer);
  }, [price, quote?.status.isStale, refreshFailed]);

  const status = getTickerStatus(quote, refreshFailed);
  const direction = getTickerDirection(quote?.changePercent ?? null);
  const statusClass = status.toLowerCase().replaceAll(" ", "-");
  const sourceTime = quote?.sourceTimestamp
    ? `Source time ${quote.sourceTimestamp}`
    : "Source time unavailable";
  const fetchTime = quote?.updatedAt
    ? `Last fetched ${quote.updatedAt}`
    : "Fetch time unavailable";

  return (
    <li
      className="ticker-widget__item"
      title={`${instrument.label} · ${instrument.symbol} · ${quote?.source.name ?? "No source"} · ${sourceTime} · ${fetchTime}`}
    >
      <div className="ticker-widget__item-heading">
        <span className="ticker-widget__item-symbol">{instrument.shortLabel}</span>
        <span className="ticker-widget__item-unit">{instrument.unitLabel}</span>
      </div>
      <div className="ticker-widget__item-values">
        <strong
          className={`ticker-widget__price${priceDirection ? ` ticker-widget__price--${priceDirection}` : ""}`}
        >
          {quote?.price === null || !quote
            ? "—"
            : `${instrument.category === "stock" ? "" : `${quote.currency ?? ""} `}${formatTickerValue(quote.price, instrument.precision)}`}
        </strong>
        <span
          className={`ticker-widget__change ticker-widget__change--${direction}`}
          aria-label={`24-hour change ${formatTickerChange(quote?.changePercent ?? null)}`}
        >
          <span aria-hidden="true">
            {direction === "up" ? "▲" : direction === "down" ? "▼" : "•"}
          </span>
          {formatTickerChange(quote?.changePercent ?? null)}
        </span>
      </div>
      <div className="ticker-widget__item-footer">
        {quote?.source.url ? (
          <a
            className="ticker-widget__source"
            href={quote.source.url}
            target="_blank"
            rel="noopener noreferrer"
            tabIndex={0}
          >
            {quote.source.name}
          </a>
        ) : (
          <span className="ticker-widget__source">
            {quote?.source.name ?? "SOURCE N/A"}
          </span>
        )}
        <span
          className={`ticker-widget__quote-status ticker-widget__quote-status--${statusClass}`}
        >
          {status}
        </span>
        <time
          className="ticker-widget__quote-time"
          dateTime={quote?.updatedAt ?? undefined}
        >
          {formatTickerTime(quote?.updatedAt ?? null)}
        </time>
      </div>
    </li>
  );
}
