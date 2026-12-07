import type { MarketCategory, MarketRate } from "./types";
import { PAKISTAN_TIME_ZONE, PAKISTAN_TIME_ZONE_LABEL } from "@/lib/time-zone";

const categoryLabels: Record<MarketCategory, string> = {
  gold: "Gold",
  silver: "Silver",
  currency: "FX",
  petroleum: "Energy",
  crypto: "Crypto",
  stock: "Equities",
};

const scopeLabels: Record<string, string> = {
  international: "International",
  pakistan_interbank: "Pakistan · Interbank",
  pakistan_open: "Pakistan · Open market",
  pakistan_national: "Pakistan · National",
  sarafa: "Pakistan · Sarafa",
};

export function getCategoryLabel(category: MarketCategory): string {
  return categoryLabels[category];
}

export function getScopeLabel(scope: string): string {
  return scopeLabels[scope] ?? scope.replaceAll("_", " ");
}

export function getUnitLabel(unit: string): string {
  const knownUnits: Record<string, string> = {
    USD_per_troy_ounce: "USD / troy oz",
    USD_per_gram: "USD / gram",
    PKR_per_tola: "PKR / tola",
    PKR_per_10_grams: "PKR / 10 g",
    PKR_per_USD: "PKR / USD",
    PKR_per_EUR: "PKR / EUR",
    PKR_per_GBP: "PKR / GBP",
    PKR_per_SAR: "PKR / SAR",
    PKR_per_AED: "PKR / AED",
    PKR_per_liter: "PKR / liter",
    USD_per_coin: "USD / coin",
    PKR_per_coin: "PKR / coin",
    index_points: "index points",
  };
  return knownUnits[unit] ?? unit.replaceAll("_", " ");
}

export function formatAmount(
  value: string | number | null | undefined,
  maximumFractionDigits = 2,
): string {
  if (value === null || value === undefined || value === "") {
    return "—";
  }
  const numericValue = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numericValue)) {
    return "—";
  }
  return new Intl.NumberFormat("en-US", {
    maximumFractionDigits,
    minimumFractionDigits: 0,
  }).format(numericValue);
}

export function formatQuotePrice(rate: MarketRate): {
  amount: string;
  currency: string | null;
} {
  const maximumFractionDigits =
    rate.category === "currency" || rate.category === "crypto" ? 4 : 2;
  if (rate.price !== null) {
    return {
      amount: formatAmount(rate.price, maximumFractionDigits),
      currency: rate.category === "stock" ? null : rate.currency,
    };
  }
  if (rate.pricePkr !== null) {
    return {
      amount: formatAmount(rate.pricePkr, maximumFractionDigits),
      currency: rate.category === "stock" ? null : "PKR",
    };
  }
  if (rate.priceUsd !== null) {
    return {
      amount: formatAmount(rate.priceUsd, maximumFractionDigits),
      currency: rate.category === "stock" ? null : "USD",
    };
  }
  return {
    amount: "—",
    currency: rate.category === "stock" ? null : rate.currency,
  };
}

export function formatTimestamp(value: string | null | undefined): string {
  if (!value) {
    return "Time unavailable";
  }
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime())) {
    return "Time unavailable";
  }
  const formatted = new Intl.DateTimeFormat("en", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: PAKISTAN_TIME_ZONE,
  }).format(timestamp);
  return `${formatted} ${PAKISTAN_TIME_ZONE_LABEL}`;
}

export function formatTime(value: string | null | undefined): string {
  if (!value) {
    return "—";
  }
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime())) {
    return "—";
  }
  const formatted = new Intl.DateTimeFormat("en", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: PAKISTAN_TIME_ZONE,
  }).format(timestamp);
  return `${formatted} ${PAKISTAN_TIME_ZONE_LABEL}`;
}

export function formatShortDate(value: string): string {
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime())) {
    return "—";
  }
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    timeZone: PAKISTAN_TIME_ZONE,
  }).format(timestamp);
}

export function formatDelta(value: string | null): {
  label: string;
  direction: "positive" | "negative" | "neutral";
} {
  if (value === null) {
    return { label: "No 24h baseline", direction: "neutral" };
  }
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) {
    return { label: "Change unavailable", direction: "neutral" };
  }
  const direction =
    numericValue > 0 ? "positive" : numericValue < 0 ? "negative" : "neutral";
  const sign = numericValue > 0 ? "+" : "";
  return {
    label: `${sign}${formatAmount(numericValue)}%`,
    direction,
  };
}

export function formatAbsoluteChange(rate: MarketRate): string | null {
  const numericValue = safeNumber(rate.changeValue);
  if (numericValue === null) {
    return null;
  }
  const precision = rate.category === "currency" || rate.category === "crypto" ? 4 : 2;
  const unit = rate.category === "stock"
    ? "pts"
    : formatQuotePrice(rate).currency;
  const sign = numericValue > 0 ? "+" : "";
  return `${sign}${formatAmount(numericValue, precision)}${unit ? ` ${unit}` : ""}`;
}

export function getQuoteStatusLabel(rate: MarketRate): string {
  if (rate.status.isStale || rate.status.data === "stale") {
    return "Delayed";
  }
  if (rate.status.isEstimate || rate.status.data === "estimated") {
    return "Estimate";
  }
  if (rate.status.data === "unavailable") {
    return "Unavailable";
  }
  return rate.status.fallbackUsed ? "Fallback source" : "Live";
}

export function isLiveQuote(rate: MarketRate): boolean {
  return (
    !rate.status.isStale &&
    !rate.status.isEstimate &&
    rate.status.data === "live"
  );
}

export function isMarketRate(value: unknown): value is MarketRate {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const rate = value as Partial<MarketRate>;
  const source = rate.source;
  const status = rate.status;
  const nullableString = (item: unknown) =>
    item === null || typeof item === "string";
  return (
    typeof rate.id === "string" &&
    typeof rate.symbol === "string" &&
    typeof rate.name === "string" &&
    typeof rate.category === "string" &&
    ["gold", "silver", "currency", "petroleum", "crypto", "stock"].includes(rate.category) &&
    typeof rate.marketScope === "string" &&
    typeof rate.unit === "string" &&
    typeof rate.updatedAt === "string" &&
    nullableString(rate.price) &&
    nullableString(rate.currency) &&
    nullableString(rate.buyPrice) &&
    nullableString(rate.sellPrice) &&
    nullableString(rate.priceUsd) &&
    nullableString(rate.pricePkr) &&
    nullableString(rate.changeValue) &&
    nullableString(rate.changePercent) &&
    typeof source === "object" &&
    source !== null &&
    typeof source.name === "string" &&
    ["primary", "secondary", "reference", "unknown"].includes(source.status) &&
    nullableString(source.url) &&
    nullableString(source.timestamp) &&
    typeof status === "object" &&
    status !== null &&
    ["live", "stale", "estimated", "unavailable"].includes(status.data) &&
    typeof status.isStale === "boolean" &&
    typeof status.isEstimate === "boolean" &&
    typeof status.fallbackUsed === "boolean"
  );
}

export function safeNumber(value: string | null): number | null {
  if (value === null) {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}
