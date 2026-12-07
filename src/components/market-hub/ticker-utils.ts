import type { MarketCategory } from "./types";
import { PAKISTAN_TIME_ZONE, PAKISTAN_TIME_ZONE_LABEL } from "@/lib/time-zone";

export type TickerQuote = {
  symbol: string;
  category: MarketCategory;
  marketScope: string;
  name: string;
  price: string | null;
  currency: string | null;
  unit: string;
  changePercent: string | null;
  source: {
    name: string;
    url: string | null;
    status: "primary" | "secondary" | "reference" | "unknown";
  };
  sourceTimestamp: string | null;
  updatedAt: string | null;
  status: {
    data: "live" | "stale" | "estimated" | "unavailable";
    isStale: boolean;
    fallbackUsed: boolean;
  };
};

export type TickerInstrument = {
  symbol: string;
  category: MarketCategory;
  marketScope: string;
  unit: string;
  label: string;
  shortLabel: string;
  unitLabel: string;
  precision: number;
};

export const tickerInstruments: readonly TickerInstrument[] = [
  {
    symbol: "XAU/USD/TROY_OUNCE",
    category: "gold",
    marketScope: "international",
    unit: "USD_per_troy_ounce",
    label: "International Gold",
    shortLabel: "XAU / USD",
    unitLabel: "USD / TROY OZ",
    precision: 2,
  },
  {
    symbol: "XAU-PKR-24K-TOLA",
    category: "gold",
    marketScope: "sarafa",
    unit: "PKR_per_tola",
    label: "Pakistan Gold 24K",
    shortLabel: "GOLD 24K",
    unitLabel: "PKR / TOLA",
    precision: 2,
  },
  {
    symbol: "USD/PKR",
    category: "currency",
    marketScope: "pakistan_interbank",
    unit: "PKR_per_USD",
    label: "US Dollar / Pakistani Rupee",
    shortLabel: "USD / PKR",
    unitLabel: "INTERBANK",
    precision: 4,
  },
  {
    symbol: "PETROL_SUPER",
    category: "petroleum",
    marketScope: "pakistan_national",
    unit: "PKR_per_liter",
    label: "Petrol (Super)",
    shortLabel: "PETROL",
    unitLabel: "PKR / LITER",
    precision: 2,
  },
  {
    symbol: "BTC",
    category: "crypto",
    marketScope: "international",
    unit: "USD_per_coin",
    label: "Bitcoin",
    shortLabel: "BITCOIN",
    unitLabel: "USD / BTC",
    precision: 2,
  },
  {
    symbol: "KSE-100",
    category: "stock",
    marketScope: "pakistan_national",
    unit: "index_points",
    label: "KSE-100 Index",
    shortLabel: "KSE-100",
    unitLabel: "INDEX POINTS",
    precision: 2,
  },
];

export type SelectedTicker = {
  instrument: TickerInstrument;
  quote: TickerQuote | null;
};

type TickerApiPayload = {
  success: true;
  data: TickerQuote[];
  meta: {
    lastUpdated: string | null;
  } | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isValidDate(value: string | null): boolean {
  return value === null || Number.isFinite(Date.parse(value));
}

function isTickerQuote(value: unknown): value is TickerQuote {
  if (!isRecord(value) || !isRecord(value.source) || !isRecord(value.status)) {
    return false;
  }
  const { source, status } = value;
  const validPrice =
    value.price === null ||
    (typeof value.price === "string" &&
      /^-?\d+(?:\.\d+)?$/.test(value.price) &&
      Number.isFinite(Number(value.price)) &&
      Number(value.price) > 0);
  const validChange =
    value.changePercent === null ||
    (typeof value.changePercent === "string" &&
      /^-?\d+(?:\.\d+)?$/.test(value.changePercent) &&
      Number.isFinite(Number(value.changePercent)));
  const validSourceUrl =
    source.url === null ||
    (typeof source.url === "string" &&
      (() => {
        try {
          const url = new URL(source.url);
          return url.protocol === "https:" || url.protocol === "http:";
        } catch {
          return false;
        }
      })());

  return (
    typeof value.symbol === "string" &&
    typeof value.category === "string" &&
    ["gold", "silver", "currency", "petroleum", "crypto", "stock"].includes(
      value.category,
    ) &&
    typeof value.marketScope === "string" &&
    typeof value.name === "string" &&
    validPrice &&
    isNullableString(value.currency) &&
    typeof value.unit === "string" &&
    validChange &&
    typeof source.name === "string" &&
    validSourceUrl &&
    ["primary", "secondary", "reference", "unknown"].includes(
      String(source.status),
    ) &&
    isNullableString(value.sourceTimestamp) &&
    isValidDate(value.sourceTimestamp) &&
    isNullableString(value.updatedAt) &&
    isValidDate(value.updatedAt) &&
    ["live", "stale", "estimated", "unavailable"].includes(
      String(status.data),
    ) &&
    typeof status.isStale === "boolean" &&
    typeof status.fallbackUsed === "boolean"
  );
}

export function parseTickerApiPayload(value: unknown): TickerApiPayload {
  if (!isRecord(value)) {
    throw new Error("Ticker feed returned an invalid response.");
  }
  if (value.success !== true) {
    const error = isRecord(value.error) ? value.error.message : null;
    throw new Error(
      typeof error === "string" ? error : "Ticker feed is unavailable.",
    );
  }
  if (!Array.isArray(value.data) || !value.data.every(isTickerQuote)) {
    throw new Error("Ticker feed returned invalid market data.");
  }

  const meta = isRecord(value.meta) ? value.meta : null;
  const lastUpdated =
    meta && isNullableString(meta.lastUpdated) && isValidDate(meta.lastUpdated)
      ? meta.lastUpdated
      : null;

  return { success: true, data: value.data, meta: { lastUpdated } };
}

export function selectTickerQuotes(quotes: TickerQuote[]): SelectedTicker[] {
  return tickerInstruments.map((instrument) => ({
    instrument,
    quote:
      quotes.find(
        (quote) =>
          quote.symbol === instrument.symbol &&
          quote.category === instrument.category &&
          quote.marketScope === instrument.marketScope &&
          quote.unit === instrument.unit,
      ) ?? null,
  }));
}

export function getTickerDirection(
  value: string | null,
): "up" | "down" | "neutral" {
  if (value === null || value.trim() === "") {
    return "neutral";
  }
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) {
    return "neutral";
  }
  return numericValue > 0 ? "up" : numericValue < 0 ? "down" : "neutral";
}

export function formatTickerValue(
  value: string | null,
  precision: number,
): string {
  if (value === null) {
    return "—";
  }
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) {
    return "—";
  }
  return new Intl.NumberFormat("en-US", {
    maximumFractionDigits: precision,
    minimumFractionDigits: 0,
  }).format(numericValue);
}

export function formatTickerChange(value: string | null): string {
  if (value === null || !Number.isFinite(Number(value))) {
    return "—";
  }
  const numericValue = Number(value);
  const sign = numericValue > 0 ? "+" : "";
  return `${sign}${numericValue.toFixed(2)}%`;
}

export function formatTickerTime(value: string | null): string {
  if (!value) {
    return "TIME N/A";
  }
  const timestamp = new Date(value);
  if (!Number.isFinite(timestamp.getTime())) {
    return "TIME N/A";
  }
  return `${new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZone: PAKISTAN_TIME_ZONE,
  }).format(timestamp)} ${PAKISTAN_TIME_ZONE_LABEL}`;
}

export function getTickerStatus(
  quote: TickerQuote | null,
  refreshFailed: boolean,
): string {
  if (!quote) {
    return "NO QUOTE";
  }
  if (refreshFailed) {
    return "UNCONFIRMED";
  }
  if (quote.status.isStale || quote.status.data === "stale") {
    return "DELAYED";
  }
  if (quote.status.data === "unavailable") {
    return "UNAVAILABLE";
  }
  if (quote.status.data === "estimated") {
    return "ESTIMATE";
  }
  if (quote.status.fallbackUsed || quote.source.status === "secondary") {
    return "ALT SOURCE";
  }
  return "LIVE";
}

export function getLatestTickerTimestamp(
  quotes: TickerQuote[],
): string | null {
  return quotes.reduce<string | null>((latest, quote) => {
    const timestamp = quote.updatedAt;
    if (!timestamp) {
      return latest;
    }
    if (!latest || Date.parse(timestamp) > Date.parse(latest)) {
      return timestamp;
    }
    return latest;
  }, null);
}
