"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { MarketChart, type HistoryRange } from "./market-chart";
import { getScopeLabel, getUnitLabel, isLiveQuote } from "./format";
import type {
  HistorySeries,
  MarketCategory,
  MarketRate,
} from "./types";

interface HistoryState {
  key: string;
  series: HistorySeries | null;
  error: string | null;
  loading: boolean;
}

interface HistoryResponse {
  series: HistorySeries[];
}

interface MarketHistoryChartProps {
  category: MarketCategory;
  rates: MarketRate[];
  title?: string;
  description?: string;
  preferredSymbol?: string;
  preferredScope?: string;
  fixedInstrument?: boolean;
}

const sourceStatuses = ["primary", "secondary", "reference", "unknown"] as const;
const dataStatuses = ["live", "stale", "estimated", "unavailable"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSource(value: unknown): boolean {
  return isRecord(value) &&
    (value.name === null || typeof value.name === "string") &&
    (value.url === null || typeof value.url === "string") &&
    sourceStatuses.includes(value.status as (typeof sourceStatuses)[number]) &&
    (value.timestamp === null || typeof value.timestamp === "string");
}

function isHistoryPoint(value: unknown): boolean {
  return isRecord(value) &&
    typeof value.recordedAt === "string" &&
    Number.isFinite(Date.parse(value.recordedAt)) &&
    (value.price === null || typeof value.price === "string") &&
    (value.priceUsd === null || typeof value.priceUsd === "string") &&
    (value.pricePkr === null || typeof value.pricePkr === "string") &&
    (value.currency === null || typeof value.currency === "string") &&
    typeof value.unit === "string" &&
    isSource(value.source) &&
    (value.fetchedAt === null || typeof value.fetchedAt === "string") &&
    isRecord(value.status) &&
    dataStatuses.includes(value.status.data as (typeof dataStatuses)[number]) &&
    typeof value.status.isEstimate === "boolean" &&
    typeof value.status.fallbackUsed === "boolean";
}

function isHistorySeries(value: unknown): value is HistorySeries {
  return isRecord(value) &&
    typeof value.symbol === "string" &&
    ["gold", "silver", "currency", "petroleum", "crypto", "stock"].includes(String(value.category)) &&
    typeof value.marketScope === "string" &&
    typeof value.unit === "string" &&
    (value.currency === null || typeof value.currency === "string") &&
    isRecord(value.status) &&
    dataStatuses.includes(value.status.data as (typeof dataStatuses)[number]) &&
    typeof value.status.isStale === "boolean" &&
    typeof value.status.isEstimate === "boolean" &&
    typeof value.status.fallbackUsed === "boolean" &&
    Array.isArray(value.points) &&
    value.points.every(isHistoryPoint);
}

function isHistoryResponse(value: unknown): value is HistoryResponse {
  return isRecord(value) &&
    Array.isArray(value.series) &&
    value.series.every(isHistorySeries);
}

function optionLabel(rate: MarketRate): string {
  return [
    rate.name,
    getScopeLabel(rate.marketScope),
    getUnitLabel(rate.unit),
  ].join(" · ");
}

export function MarketHistoryChart({
  category,
  rates,
  title = "Historical market prices",
  description = "Source-attributed historical observations from the selected market.",
  preferredSymbol,
  preferredScope,
  fixedInstrument = false,
}: MarketHistoryChartProps) {
  const instrumentSelectId = useId();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [range, setRange] = useState<HistoryRange>(7);
  const [priceCurrency, setPriceCurrency] = useState<"USD" | "PKR">("USD");
  const [now, setNow] = useState<number | null>(null);
  const [historyState, setHistoryState] = useState<HistoryState | null>(null);

  const options = useMemo(
    () => rates
      .filter((rate) => rate.category === category)
      .sort((left, right) =>
        optionLabel(left).localeCompare(optionLabel(right), undefined, { numeric: true }),
      ),
    [category, rates],
  );
  const selectedRate =
    options.find((rate) => rate.id === selectedId) ??
    options.find((rate) =>
      rate.symbol === preferredSymbol &&
      (preferredScope === undefined || rate.marketScope === preferredScope),
    ) ??
    options.find(isLiveQuote) ??
    options[0] ??
    null;
  const apiDays = range === 30 ? 30 : 7;
  const requestKey = selectedRate ? `${selectedRate.id}:${apiDays}` : null;
  const currentHistoryState =
    requestKey && historyState?.key === requestKey ? historyState : null;

  useEffect(() => {
    const timer = window.setTimeout(() => setNow(Date.now()), 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!selectedRate || !requestKey) {
      return;
    }

    const controller = new AbortController();
    const params = new URLSearchParams({
      days: String(apiDays),
      category: selectedRate.category,
      market_scope: selectedRate.marketScope,
    });
    const path = `/api/rates/history/${encodeURIComponent(selectedRate.symbol)}?${params}`;
    const timer = window.setTimeout(() => {
      setHistoryState({
        key: requestKey,
        series: null,
        error: null,
        loading: true,
      });
      void fetch(path, {
        headers: { accept: "application/json" },
        cache: "no-store",
        signal: controller.signal,
      })
        .then(async (response) => {
          const payload: unknown = await response.json();
          if (!isRecord(payload)) {
            throw new Error("Historical market data returned an invalid response.");
          }
          if (!response.ok || payload.success !== true || !isHistoryResponse(payload.data)) {
            const message = isRecord(payload.error) &&
              typeof payload.error.message === "string"
              ? payload.error.message
              : "Historical market data could not be loaded.";
            throw new Error(message);
          }
          return payload.data;
        })
        .then((data) => {
          const matchingSeries = data.series.find((series) =>
            series.symbol === selectedRate.symbol &&
            series.category === selectedRate.category &&
            series.marketScope === selectedRate.marketScope &&
            series.unit === selectedRate.unit,
          ) ?? null;
          setHistoryState({
            key: requestKey,
            series: matchingSeries,
            error: null,
            loading: false,
          });
        })
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === "AbortError") {
            return;
          }
          setHistoryState({
            key: requestKey,
            series: null,
            error: error instanceof Error
              ? error.message
              : "Historical market data could not be loaded.",
            loading: false,
          });
        });
    }, 0);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [apiDays, requestKey, selectedRate]);

  const toolbar = (
    <>
      {fixedInstrument ? (
        <span className="chart-instrument-chip">{selectedRate?.name ?? title}</span>
      ) : (
        <label className="chart-select-control" htmlFor={instrumentSelectId}>
          <span>Instrument</span>
          <select
            id={instrumentSelectId}
            aria-label="Historical chart instrument"
            value={selectedRate?.id ?? ""}
            disabled={options.length === 0}
            onChange={(event) => setSelectedId(event.target.value)}
          >
            {options.length === 0 ? (
              <option value="">No published instruments</option>
            ) : options.map((rate) => (
              <option key={rate.id} value={rate.id}>{optionLabel(rate)}</option>
            ))}
          </select>
        </label>
      )}
      {category === "crypto" ? (
        <div className="segmented-control" role="group" aria-label="Cryptocurrency chart currency">
          {(["USD", "PKR"] as const).map((currency) => (
            <button
              key={currency}
              type="button"
              className={priceCurrency === currency ? "is-active" : ""}
              aria-pressed={priceCurrency === currency}
              onClick={() => setPriceCurrency(currency)}
            >
              {currency}
            </button>
          ))}
        </div>
      ) : null}
    </>
  );

  return (
    <MarketChart
      rate={selectedRate}
      series={currentHistoryState?.series ?? null}
      loading={Boolean(selectedRate && (!currentHistoryState || currentHistoryState.loading))}
      error={currentHistoryState?.error ?? null}
      days={range}
      now={now}
      onDaysChange={setRange}
      description={description}
      panelTitle={title}
      toolbar={toolbar}
      valueCurrency={category === "crypto" ? priceCurrency : undefined}
      missingRateTitle={`${title} unavailable`}
      missingRateDescription={options.length === 0
        ? "No published rate series is available to request historical observations."
        : description}
    />
  );
}
