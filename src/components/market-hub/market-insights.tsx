"use client";

import { motion, useReducedMotion } from "motion/react";
import {
  ArrowDownRight,
  ArrowUpRight,
  Clock3,
  Newspaper,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Signal,
} from "lucide-react";
import {
  formatAbsoluteChange,
  formatDelta,
  formatTimestamp,
  getScopeLabel,
  isLiveQuote,
  safeNumber,
} from "./format";
import type { MarketRate, ScraperHealth } from "./types";

interface MarketInsightsProps {
  rates: MarketRate[];
  health: ScraperHealth | null;
  lastUpdated: string | null;
}

function latestSynchronization(health: ScraperHealth | null): string | null {
  const timestamps = health?.categories
    .map((category) => category.lastRunAt)
    .filter((timestamp): timestamp is string => timestamp !== null)
    .map((timestamp) => Date.parse(timestamp))
    .filter(Number.isFinite) ?? [];
  const latest = Math.max(...timestamps);
  return Number.isFinite(latest) ? new Date(latest).toISOString() : null;
}

function MarketMove({ rate, direction }: { rate: MarketRate; direction: "up" | "down" }) {
  const change = formatDelta(rate.changePercent);
  const Icon = direction === "up" ? ArrowUpRight : ArrowDownRight;
  return (
    <div className="insight-move">
      <span className={`insight-move__icon insight-move__icon--${direction}`}>
        <Icon size={16} aria-hidden="true" />
      </span>
      <span className="insight-move__instrument">
        <strong>{rate.name}</strong>
        <small>{rate.symbol} · {getScopeLabel(rate.marketScope)}</small>
      </span>
      <span className={`insight-move__values insight-move__values--${change.direction}`}>
        <strong>{change.label}</strong>
        <small>{formatAbsoluteChange(rate) ?? "Absolute change unavailable"}</small>
      </span>
    </div>
  );
}

export function MarketInsights({
  rates,
  health,
  lastUpdated,
}: MarketInsightsProps) {
  const reduceMotion = useReducedMotion();
  const movers = rates
    .filter(isLiveQuote)
    .map((rate) => ({ rate, change: safeNumber(rate.changePercent) }))
    .filter((item): item is { rate: MarketRate; change: number } => item.change !== null)
    .sort((left, right) => right.change - left.change);
  const largestRise = movers.find((item) => item.change > 0)?.rate ?? null;
  const largestFall = [...movers].reverse().find((item) => item.change < 0)?.rate ?? null;
  const staleCount = rates.filter(
    (rate) => rate.status.isStale || rate.status.data === "stale",
  ).length;
  const attributedCount = rates.filter((rate) => rate.source.name.trim().length > 0).length;
  const availableFeeds = health?.categories.filter(
    (category) => category.status === "success" || category.status === "fallback_used",
  ).length;
  const syncTime = latestSynchronization(health);
  const healthLabel = health
    ? health.status === "healthy"
      ? "Healthy"
      : health.status === "degraded"
        ? "Degraded"
        : health.status === "failed"
          ? "Needs attention"
          : "Unknown"
    : "Unavailable";
  const healthIcon = health?.status === "healthy"
    ? ShieldCheck
    : health?.status === "failed"
      ? ShieldAlert
      : Signal;
  const HealthIcon = healthIcon;

  return (
    <motion.section
      className="panel insights-panel"
      aria-labelledby="insights-title"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduceMotion ? 0 : 0.28, delay: reduceMotion ? 0 : 0.12 }}
    >
      <div className="panel-heading insights-panel__heading">
        <div>
          <div className="eyebrow"><span className="eyebrow__dash" />MARKET NEWS / INSIGHTS</div>
          <h2 id="insights-title">Market status &amp; observations</h2>
        </div>
        <span className={`insights-health insights-health--${health?.status ?? "unknown"}`}>
          <HealthIcon size={14} aria-hidden="true" />
          Provider health · {healthLabel}
        </span>
      </div>

      <div className="insights-status-grid" aria-label="Market status summary">
        <div className="insights-status">
          <Clock3 size={15} aria-hidden="true" />
          <span>Last synchronization</span>
          <strong>{syncTime ? formatTimestamp(syncTime) : "No recorded sync"}</strong>
        </div>
        <div className="insights-status">
          <Radio size={15} aria-hidden="true" />
          <span>Available data feeds</span>
          <strong>{availableFeeds === undefined ? "—" : `${availableFeeds} / ${health?.categories.length ?? 0}`}</strong>
        </div>
        <div className={`insights-status ${staleCount > 0 ? "insights-status--warning" : ""}`}>
          {staleCount > 0
            ? <ShieldAlert size={15} aria-hidden="true" />
            : <ShieldCheck size={15} aria-hidden="true" />}
          <span>Stale data warnings</span>
          <strong>
            {rates.length === 0
              ? "No published rates"
              : staleCount > 0
                ? `${staleCount} stale quote${staleCount === 1 ? "" : "s"}`
                : "None reported"}
          </strong>
        </div>
        <div className="insights-status">
          <Signal size={15} aria-hidden="true" />
          <span>Source-attributed rates</span>
          <strong>{rates.length === 0 ? "—" : `${attributedCount} / ${rates.length}`}</strong>
        </div>
      </div>

      <div className="insights-content">
        <div className="insights-news">
          <span className="insights-news__icon"><Newspaper size={17} aria-hidden="true" /></span>
          <div>
            <h3>Verified market updates</h3>
            <p>No editorial news feed is connected. Headlines are not synthesized.</p>
            {lastUpdated ? (
              <small>Latest rate snapshot · {formatTimestamp(lastUpdated)}</small>
            ) : null}
          </div>
        </div>
        <div className="insights-movers">
          <div className="insights-movers__heading">
            <h3>System-generated observations</h3>
            <span>Live quotes with a 24h baseline</span>
          </div>
          {largestRise || largestFall ? (
            <div className="insights-movers__list">
              {largestRise ? <MarketMove rate={largestRise} direction="up" /> : null}
              {largestFall ? <MarketMove rate={largestFall} direction="down" /> : null}
            </div>
          ) : (
            <p className="insights-movers__empty">
              {rates.length === 0
                ? "Observations will appear when published market data is available."
                : "No live quote currently has a valid 24-hour movement baseline."}
            </p>
          )}
        </div>
      </div>
      <p className="insights-disclaimer">
        Price observations describe recorded values only; no movement cause is inferred.
      </p>
    </motion.section>
  );
}
