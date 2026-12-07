export const marketCategories = [
  "gold",
  "silver",
  "currency",
  "petroleum",
  "crypto",
  "stock",
] as const;

export type MarketCategory = (typeof marketCategories)[number];
export type DataStatus = "live" | "stale" | "estimated" | "unavailable";
export type SourceStatus = "primary" | "secondary" | "reference" | "unknown";

export interface MarketRate {
  id: string;
  category: MarketCategory;
  marketScope: string;
  symbol: string;
  name: string;
  purityKarat: string | null;
  unit: string;
  price: string | null;
  currency: string | null;
  buyPrice: string | null;
  sellPrice: string | null;
  priceUsd: string | null;
  pricePkr: string | null;
  changeValue: string | null;
  changePercent: string | null;
  previousClose: string | null;
  marketStatus: string | null;
  source: {
    name: string;
    url: string | null;
    status: SourceStatus;
    timestamp: string | null;
  };
  fetchedAt: string | null;
  updatedAt: string;
  status: {
    data: DataStatus;
    isStale: boolean;
    isEstimate: boolean;
    fallbackUsed: boolean;
  };
}

export interface HistoryPoint {
  recordedAt: string;
  price: string | null;
  priceUsd: string | null;
  pricePkr: string | null;
  currency: string | null;
  unit: string;
  source: {
    name: string | null;
    url: string | null;
    status: SourceStatus;
    timestamp: string | null;
  };
  fetchedAt: string | null;
  status: {
    data: DataStatus;
    isEstimate: boolean;
    fallbackUsed: boolean;
  };
}

export interface HistorySeries {
  symbol: string;
  category: MarketCategory;
  marketScope: string;
  unit: string;
  currency: string | null;
  status: MarketRate["status"];
  points: HistoryPoint[];
}

export interface ScraperHealth {
  status: "healthy" | "degraded" | "failed" | "unknown";
  categories: Array<{
    category: MarketCategory;
    status: "success" | "fallback_used" | "failed" | "unknown";
    recordsUpdated: number | null;
    executionMs: number | null;
    lastRunAt: string | null;
  }>;
}

export interface ApiEnvelope<T> {
  success: boolean;
  data: T | null;
  error?: {
    code: string;
    message: string;
  };
  meta?: {
    lastUpdated: string | null;
    count?: number;
  };
}
