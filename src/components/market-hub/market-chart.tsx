"use client";

import { motion, useReducedMotion } from "motion/react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts";
import { useId, useMemo, type ReactNode } from "react";
import { PAKISTAN_TIME_ZONE } from "@/lib/time-zone";
import { EmptyState, Skeleton } from "./components";
import {
  formatAmount,
  formatShortDate,
  formatTimestamp,
  getUnitLabel,
  safeNumber,
} from "./format";
import type { HistoryPoint, HistorySeries, MarketRate } from "./types";

export type HistoryRange = "24h" | 7 | 30;

export interface ChartDatum {
  timestamp: string;
  amount: number | null;
  source: HistoryPoint["source"];
  status: HistoryPoint["status"];
}

export type ChartValueCurrency = "primary" | "USD" | "PKR";

const maximumPlottedPoints = 1200;

interface MarketChartProps {
  rate: MarketRate | null;
  series: HistorySeries | null;
  loading: boolean;
  error: string | null;
  days: HistoryRange;
  now: number | null;
  onDaysChange: (days: HistoryRange) => void;
  missingRateTitle?: string;
  missingRateDescription?: string;
  description?: string;
  panelTitle?: string;
  toolbar?: ReactNode;
  valueCurrency?: "USD" | "PKR";
}

export function filterHistoryPoints(
  points: HistoryPoint[],
  range: HistoryRange,
  now: number | null,
): HistoryPoint[] {
  if (range !== "24h") {
    return points;
  }
  if (now === null) {
    return [];
  }
  const cutoff = now - 24 * 60 * 60 * 1000;
  return points.filter((point) => {
    const recordedAt = Date.parse(point.recordedAt);
    return Number.isFinite(recordedAt) && recordedAt >= cutoff && recordedAt <= now;
  });
}

export function getHistoryPointValue(
  point: HistoryPoint,
  currency: ChartValueCurrency,
): number | null {
  if (currency === "PKR") {
    return safeNumber(point.pricePkr);
  }
  if (currency === "USD") {
    return safeNumber(point.priceUsd ?? (point.currency === "USD" ? point.price : null));
  }
  return safeNumber(point.price ?? point.pricePkr ?? point.priceUsd);
}

export function downsampleChartPoints(
  points: ChartDatum[],
  maximumPoints = maximumPlottedPoints,
): ChartDatum[] {
  const limit = Number.isFinite(maximumPoints)
    ? Math.max(3, Math.floor(maximumPoints))
    : maximumPlottedPoints;
  if (points.length <= limit) {
    return points;
  }

  const bucketCount = Math.max(1, Math.floor((limit - 2) / 2));
  const bucketSize = (points.length - 2) / bucketCount;
  const selectedIndices = new Set<number>([0, points.length - 1]);

  for (let bucket = 0; bucket < bucketCount; bucket += 1) {
    const start = 1 + Math.floor(bucket * bucketSize);
    const end = Math.min(points.length - 1, 1 + Math.floor((bucket + 1) * bucketSize));
    let minimumIndex = -1;
    let maximumIndex = -1;

    for (let index = start; index < end; index += 1) {
      const amount = points[index].amount;
      if (amount === null) {
        continue;
      }
      const currentMinimum = minimumIndex === -1 ? null : points[minimumIndex].amount;
      const currentMaximum = maximumIndex === -1 ? null : points[maximumIndex].amount;
      if (currentMinimum === null || amount < currentMinimum) {
        minimumIndex = index;
      }
      if (currentMaximum === null || amount > currentMaximum) {
        maximumIndex = index;
      }
    }

    if (minimumIndex !== -1) {
      selectedIndices.add(minimumIndex);
      selectedIndices.add(maximumIndex);
    }
  }

  let inMissingRun = false;
  for (let index = 0; index < points.length; index += 1) {
    if (points[index].amount === null) {
      if (!inMissingRun) {
        selectedIndices.add(index);
      }
      inMissingRun = true;
    } else {
      inMissingRun = false;
    }
  }

  return [...selectedIndices]
    .sort((left, right) => left - right)
    .map((index) => points[index]);
}

function formatAxisTime(value: string, range: HistoryRange): string {
  if (range !== "24h") {
    return formatShortDate(value);
  }
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime())) {
    return "—";
  }
  return new Intl.DateTimeFormat("en", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: PAKISTAN_TIME_ZONE,
  }).format(timestamp);
}

function ChartTooltip({
  active,
  payload,
  currency,
}: TooltipContentProps & { currency: string | null }) {
  if (!active || !payload?.length) {
    return null;
  }
  const datum = payload[0].payload as ChartDatum;
  if (datum.amount === null) {
    return null;
  }
  return (
    <div className="chart-tooltip">
      <span className="chart-tooltip__date">{formatTimestamp(datum.timestamp)}</span>
      <strong className="financial-amount">
        {currency ? `${currency} ` : ""}{formatAmount(datum.amount, datum.amount < 1 ? 6 : 2)}
      </strong>
      {datum.source.name ? <span className="chart-tooltip__source">{datum.source.name}</span> : null}
      {datum.source.timestamp
        ? <span className="chart-tooltip__source">Source time · {formatTimestamp(datum.source.timestamp)}</span>
        : null}
      {datum.status.isEstimate ? <span className="chart-tooltip__status">Calculated estimate</span> : null}
      {datum.status.fallbackUsed ? <span className="chart-tooltip__status">Fallback source</span> : null}
      {datum.status.data === "stale" ? <span className="chart-tooltip__status">Stale snapshot</span> : null}
      {datum.source.url ? (
        <a href={datum.source.url} target="_blank" rel="noopener noreferrer">
          Source details
        </a>
      ) : null}
    </div>
  );
}

export function MarketChart({
  rate,
  series,
  loading,
  error,
  days,
  now,
  onDaysChange,
  missingRateTitle = "Choose an instrument",
  missingRateDescription = "Select a row or market card to load recorded price history.",
  description,
  panelTitle = "Price history",
  toolbar,
  valueCurrency,
}: MarketChartProps) {
  const reduceMotion = useReducedMotion();
  const generatedId = useId().replaceAll(":", "");
  const titleId = `market-chart-title-${generatedId}`;
  const gradientId = `market-chart-fill-${generatedId}`;
  const activeSeries =
    series && rate
      ? series.symbol === rate.symbol &&
        series.category === rate.category &&
        series.marketScope === rate.marketScope &&
        series.unit === rate.unit
        ? series
        : null
      : null;
  const visibleHistory = useMemo(
    () => filterHistoryPoints(activeSeries?.points ?? [], days, now),
    [activeSeries, days, now],
  );
  const points = useMemo(
    () => visibleHistory.map((point) => ({
      timestamp: point.recordedAt,
      amount: getHistoryPointValue(point, valueCurrency ?? "primary"),
      source: point.source,
      status: point.status,
    })),
    [valueCurrency, visibleHistory],
  );
  const plottedPoints = useMemo(() => downsampleChartPoints(points), [points]);
  const validPoints = useMemo(
    () => points.filter(
      (point): point is ChartDatum & { amount: number } => point.amount !== null,
    ),
    [points],
  );
  const firstPoint = validPoints[0] ?? null;
  const latestPoint = validPoints[validPoints.length - 1] ?? null;
  const periodChange = firstPoint && latestPoint
    ? latestPoint.amount - firstPoint.amount
    : null;
  const periodChangePercent = firstPoint && latestPoint && firstPoint.amount !== 0
    ? ((latestPoint.amount - firstPoint.amount) / firstPoint.amount) * 100
    : null;
  const trend = periodChange === null || periodChange === 0
    ? "neutral"
    : periodChange > 0
      ? "positive"
      : "negative";
  const trendColor = trend === "positive"
    ? "var(--positive)"
    : trend === "negative"
      ? "var(--negative)"
      : "var(--text-muted)";
  const currency = rate?.category === "stock"
    ? null
    : valueCurrency ?? activeSeries?.currency ?? rate?.currency ?? null;
  const precision = rate?.category === "currency" || rate?.category === "crypto"
    ? 4
    : 2;
  const latestObservation = useMemo(() => {
    const observations = activeSeries?.points ?? [];
    for (let index = observations.length - 1; index >= 0; index -= 1) {
      if (getHistoryPointValue(observations[index], valueCurrency ?? "primary") !== null) {
        return observations[index];
      }
    }
    return null;
  }, [activeSeries, valueCurrency]);
  const available24HourPoints = useMemo(
    () => filterHistoryPoints(activeSeries?.points ?? [], "24h", now).filter((point) => {
      return getHistoryPointValue(point, valueCurrency ?? "primary") !== null;
    }).length,
    [activeSeries, now, valueCurrency],
  );
  const has24HourHistory = available24HourPoints >= 2;
  const plottedObservationCount = plottedPoints.filter((point) => point.amount !== null).length;

  return (
    <section className="panel chart-panel" id="price-history" aria-labelledby={titleId}>
      <div className="chart-panel__heading">
        <div className="chart-panel__heading-main">
          <div className="eyebrow"><span className="eyebrow__dash" />HISTORICAL PERFORMANCE</div>
          <h2 id={titleId}>{rate ? `${rate.symbol} price history` : panelTitle}</h2>
          <p>
            {rate
              ? description ?? `${rate.name} · ${getUnitLabel(rate.unit)} · sourced snapshots only`
              : missingRateDescription}
          </p>
        </div>
        {periodChange === null || firstPoint === null || latestPoint === null ? null : (
          <div className="chart-period-summary" aria-label="Change over selected period">
            <span>PERIOD MOVE</span>
            <strong className={`chart-period-summary__value chart-period-summary__value--${trend}`}>
              {periodChange > 0 ? "+" : ""}{currency ? `${currency} ` : ""}
              {formatAmount(periodChange, precision)}
              {periodChangePercent === null
                ? ""
                : ` · ${periodChangePercent > 0 ? "+" : ""}${formatAmount(periodChangePercent, 2)}%`}
            </strong>
          </div>
        )}
      </div>

      <div className="chart-panel__toolbar">
        {toolbar ? <div className="chart-panel__custom-toolbar">{toolbar}</div> : null}
        <div className="segmented-control" role="group" aria-label="History range">
          {(["24h", 7, 30] as const).map((range) => (
            <button
              className={days === range ? "is-active" : ""}
              type="button"
              key={String(range)}
              onClick={() => onDaysChange(range)}
              aria-pressed={days === range}
              disabled={range === "24h" && !has24HourHistory}
              title={range === "24h" && !has24HourHistory
                ? "Requires at least two recorded observations in the last 24 hours"
                : undefined}
            >
              {range === "24h" ? "24H" : `${range}D`}
            </button>
          ))}
        </div>
      </div>

      <div className="chart-panel__content">
        {!rate ? (
          <EmptyState
            icon="chart"
            title={missingRateTitle}
            description={missingRateDescription}
          />
        ) : loading ? (
          <div className="chart-skeleton" role="status" aria-label="Loading historical prices">
            <Skeleton className="chart-skeleton__line" />
            <Skeleton className="chart-skeleton__line chart-skeleton__line--short" />
            <Skeleton className="chart-skeleton__line chart-skeleton__line--mid" />
          </div>
        ) : error ? (
          <div className="chart-message chart-message--error" role="status">
            <span>{error}</span>
          </div>
        ) : validPoints.length === 0 ? (
          <EmptyState
            icon="chart"
            title={valueCurrency ? `No ${valueCurrency} history available` : "History is not available yet"}
            description={days === "24h"
              ? "Fewer than two source-attributed observations are available in the last 24 hours."
              : "No published snapshots with a valid price were found for this instrument and period."}
          />
        ) : (
          <motion.div
            className="chart-canvas"
            key={`${rate.id}:${days}:${valueCurrency ?? "primary"}`}
            initial={reduceMotion ? false : { opacity: 0, y: 7 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.3 }}
          >
            <div className="chart-y-label">{currency ?? getUnitLabel(rate.unit)}</div>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={plottedPoints}
                margin={{ top: 16, right: 12, bottom: 0, left: 0 }}
              >
                <defs>
                  <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={trendColor} stopOpacity={0.24} />
                    <stop offset="96%" stopColor={trendColor} stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  vertical={false}
                  stroke="var(--chart-grid)"
                  strokeDasharray="3 5"
                />
                <XAxis
                  dataKey="timestamp"
                  axisLine={false}
                  tickLine={false}
                  tickMargin={12}
                  minTickGap={36}
                  tick={{ fill: "var(--text-subtle)", fontSize: 11 }}
                  tickFormatter={(value: string) => formatAxisTime(value, days)}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  width={72}
                  tickMargin={8}
                  domain={["auto", "auto"]}
                  tick={{ fill: "var(--text-subtle)", fontSize: 11 }}
                  tickFormatter={(value: number) => formatAmount(value, precision)}
                />
                <Tooltip
                  content={(props) => <ChartTooltip {...props} currency={currency} />}
                  cursor={{ stroke: "var(--chart-crosshair)", strokeDasharray: "4 4" }}
                />
                <Area
                  type="linear"
                  dataKey="amount"
                  stroke={trendColor}
                  strokeWidth={2}
                  fill={`url(#${gradientId})`}
                  activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--panel)", fill: trendColor }}
                  dot={plottedObservationCount <= 1
                    ? { r: 3, strokeWidth: 2, fill: "var(--panel)" }
                    : false}
                  isAnimationActive={!reduceMotion}
                  animationDuration={520}
                  connectNulls={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </motion.div>
        )}
      </div>
      <div className="chart-panel__footer">
        <span className="chart-source-note">
          Rate-history observations · PKT
          {plottedPoints.length < points.length ? ` · ${plottedObservationCount.toLocaleString()} of ${validPoints.length.toLocaleString()} plotted` : ""}
          {validPoints.some((point) => point.status.isEstimate) ? " · estimates marked in tooltips" : ""}
        </span>
        <span className="chart-latest-observation">
          Latest available observation · {latestObservation ? formatTimestamp(latestObservation.recordedAt) : "Unavailable"}
        </span>
      </div>
    </section>
  );
}
