import { z } from "zod";

export const marketCategories = [
  "gold",
  "silver",
  "currency",
  "petroleum",
  "crypto",
  "stock",
] as const;

export const marketScopes = [
  "international",
  "pakistan_interbank",
  "pakistan_open",
  "pakistan_national",
  "sarafa",
] as const;

export const sourceStatuses = ["primary", "secondary", "reference", "unknown"] as const;
export const dataStatuses = ["live", "stale", "estimated", "unavailable"] as const;
export const stockMarketStatuses = [
  "open",
  "closed",
  "pre_open",
  "post_close",
  "halted",
  "unknown",
  "unavailable",
] as const;

export const marketQuoteSchema = z.object({
  symbol: z.string().trim().min(1).transform((value) => value.toUpperCase()),
  category: z.enum(marketCategories),
  marketScope: z.enum(marketScopes),
  name: z.string().trim().min(1),
  price: z.number().finite().positive(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  unit: z.string().trim().min(1),
  sourceName: z.string().trim().min(1),
  sourceStatus: z.enum(sourceStatuses).optional(),
  dataStatus: z.enum(dataStatuses).optional(),
  fallbackUsed: z.boolean().optional(),
  sourceUrl: z.string().url().nullable(),
  sourceTimestamp: z.string().datetime({ offset: true }).nullable(),
  countryCode: z.string().regex(/^[A-Z]{2}$/).nullable().optional(),
  city: z.string().trim().min(1).nullable().optional(),
  isCalculated: z.boolean().optional(),
  effectiveAt: z.string().datetime({ offset: true }).nullable().optional(),
  conversionSourceUrl: z.string().url().nullable().optional(),
  conversionSourceTimestamp: z.string().datetime({ offset: true }).nullable().optional(),
  fetchedAt: z.string().datetime({ offset: true }),
  isEstimate: z.boolean().optional(),
  priceUsd: z.number().finite().positive().nullable().optional(),
  pricePkr: z.number().finite().positive().nullable().optional(),
  buyPrice: z.number().finite().positive().nullable().optional(),
  sellPrice: z.number().finite().positive().nullable().optional(),
  purityKarat: z.number().finite().positive().max(24).nullable().optional(),
  changeValue: z.number().finite().nullable().optional(),
  changePercent: z.number().finite().nullable().optional(),
  previousClose: z.number().finite().nonnegative().nullable().optional(),
  marketStatus: z.enum(stockMarketStatuses).nullable().optional(),
});

export type MarketCategory = (typeof marketCategories)[number];
export type MarketScope = (typeof marketScopes)[number];
export type StockMarketStatus = (typeof stockMarketStatuses)[number];
export type MarketRateBaseline = {
  symbol: string;
  marketScope: MarketScope;
  price: number;
  recordedAt: string;
  currency: string;
  unit: string;
};
export type MarketQuote = z.infer<typeof marketQuoteSchema>;

export type ProviderRole = "primary" | "secondary";

export interface MarketDataProvider {
  readonly id: string;
  readonly category: MarketCategory;
  readonly role: ProviderRole;
  readonly marketScope?: MarketScope;
  readonly expectedSymbols?: readonly string[];
  isEnabled?(): boolean;
  extract(): Promise<unknown[]>;
}

export interface MarketDataRepository {
  markCategoryStale(category: MarketCategory): Promise<void>;
  getLatestValidRates(category: MarketCategory): Promise<MarketRateBaseline[]>;
  getRateBaselines(
    category: MarketCategory,
    before: string,
    since: string,
  ): Promise<MarketRateBaseline[]>;
  upsertRates(quotes: MarketQuote[]): Promise<void>;
  writeScraperLog(log: ScraperLog): Promise<void>;
}

export interface ScraperLog {
  job_name: string;
  status: "success" | "fallback_used" | "failed";
  records_updated: number;
  error_message: string | null;
  execution_ms: number;
}

export interface CategoryJobResult extends ScraperLog {
  category: MarketCategory;
}

export interface MarketDataRunResult {
  status: "success" | "partial_failure";
  jobs: CategoryJobResult[];
}
