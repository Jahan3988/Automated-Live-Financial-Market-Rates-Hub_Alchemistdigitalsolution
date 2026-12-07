import { z } from "zod";
import type { DatabaseRow } from "./public-supabase";
import {
  dataStatuses,
  marketCategories,
  marketScopes,
  sourceStatuses,
  stockMarketStatuses,
} from "./types";
import { maxAgeForCategory } from "./transform";

const decimal = z.union([
  z.number().finite().transform(String),
  z.string().regex(/^-?\d+(?:\.\d+)?$/),
]).nullable();
const optionalDate = z.string().datetime({ offset: true }).nullable();
// PostgreSQL UUID columns also allow values without RFC version/variant bits.
const postgresUuid = z
  .string()
  .regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);

const rateRowSchema = z.object({
  id: postgresUuid,
  category: z.enum(marketCategories),
  market_scope: z.enum(marketScopes),
  symbol: z.string(),
  name: z.string(),
  purity_karat: decimal,
  unit: z.string(),
  buy_price: decimal,
  sell_price: decimal,
  price: decimal,
  currency: z.string().nullable(),
  price_usd: decimal,
  price_pkr: decimal,
  change_value: decimal,
  change_percent: decimal,
  previous_close: decimal,
  market_status: z.enum(stockMarketStatuses).nullable(),
  source_name: z.string(),
  source_url: z.string().url().nullable(),
  source_status: z.enum(sourceStatuses),
  source_timestamp: optionalDate,
  fetched_at: optionalDate,
  country_code: z.string().regex(/^[A-Z]{2}$/).nullable().optional(),
  city: z.string().nullable().optional(),
  is_calculated: z.boolean().optional(),
  effective_at: optionalDate.optional(),
  updated_at: z.string().datetime({ offset: true }),
  is_stale: z.boolean(),
  is_estimate: z.boolean(),
  data_status: z.enum(dataStatuses),
  fallback_used: z.boolean(),
});

const tickerRowSchema = z.object({
  id: postgresUuid,
  category: z.enum(marketCategories),
  market_scope: z.enum(marketScopes),
  symbol: z.string(),
  name: z.string(),
  unit: z.string(),
  price: decimal,
  currency: z.string().nullable(),
  change_value: decimal,
  change_percent: decimal,
  source_name: z.string(),
  source_url: z.string().url().nullable(),
  source_status: z.enum(sourceStatuses),
  source_timestamp: optionalDate,
  fetched_at: optionalDate,
  country_code: z.string().regex(/^[A-Z]{2}$/).nullable().optional(),
  city: z.string().nullable().optional(),
  is_calculated: z.boolean().optional(),
  effective_at: optionalDate.optional(),
  is_stale: z.boolean(),
  data_status: z.enum(dataStatuses),
  fallback_used: z.boolean(),
});

export const rateIdentitySchema = z.object({
  id: postgresUuid,
  category: z.enum(marketCategories),
  market_scope: z.enum(marketScopes),
  symbol: z.string(),
  name: z.string(),
  unit: z.string(),
  currency: z.string().nullable(),
  is_stale: z.boolean(),
  is_estimate: z.boolean(),
  data_status: z.enum(dataStatuses),
  fallback_used: z.boolean(),
  source_timestamp: optionalDate,
  fetched_at: optionalDate,
});

export const historyRowSchema = z.object({
  rate_id: postgresUuid,
  price: decimal,
  price_usd: decimal,
  price_pkr: decimal,
  currency: z.string().nullable(),
  unit: z.string(),
  change_value: decimal,
  change_percent: decimal,
  previous_close: decimal,
  market_status: z.enum(stockMarketStatuses).nullable(),
  source_name: z.string().nullable(),
  source_url: z.string().url().nullable(),
  source_status: z.enum(sourceStatuses),
  source_timestamp: optionalDate,
  fetched_at: optionalDate,
  recorded_at: z.string().datetime({ offset: true }),
  is_estimate: z.boolean(),
  data_status: z.enum(dataStatuses),
  fallback_used: z.boolean(),
  country_code: z.string().regex(/^[A-Z]{2}$/).nullable().optional(),
  city: z.string().nullable().optional(),
  is_calculated: z.boolean().optional(),
  effective_at: optionalDate.optional(),
});

function parseRow<T extends z.ZodType>(
  schema: T,
  row: DatabaseRow,
  label: string,
): z.infer<T> {
  const parsed = schema.safeParse(row);
  if (!parsed.success) {
    throw new Error(`${label} contained an invalid database row`);
  }
  return parsed.data;
}

export function isCurrentQuoteStale(
  input: {
    category: (typeof marketCategories)[number];
    sourceTimestamp: string | null;
    fetchedAt: string | null;
    isStale: boolean;
    dataStatus: (typeof dataStatuses)[number];
  },
  now = Date.now(),
): boolean {
  if (
    input.isStale ||
    input.dataStatus === "stale" ||
    input.dataStatus === "unavailable"
  ) {
    return true;
  }

  const maxAge = maxAgeForCategory(input.category);
  const isFreshTimestamp = (value: string | null): boolean => {
    if (!value) {
      return false;
    }
    const timestamp = Date.parse(value);
    return (
      Number.isFinite(timestamp) &&
      timestamp <= now + 5 * 60 * 1000 &&
      now - timestamp <= maxAge
    );
  };

  return !isFreshTimestamp(input.sourceTimestamp) || !isFreshTimestamp(input.fetchedAt);
}

function currentDataStatus(
  dataStatus: (typeof dataStatuses)[number],
  isStale: boolean,
): (typeof dataStatuses)[number] {
  return isStale && dataStatus !== "unavailable" ? "stale" : dataStatus;
}

export function mapRate(row: DatabaseRow) {
  const value = parseRow(rateRowSchema, row, "Rate response");
  const isStale = isCurrentQuoteStale({
    category: value.category,
    sourceTimestamp: value.source_timestamp,
    fetchedAt: value.fetched_at,
    isStale: value.is_stale,
    dataStatus: value.data_status,
  });
  return {
    id: value.id,
    category: value.category,
    marketScope: value.market_scope,
    symbol: value.symbol,
    name: value.name,
    purityKarat: value.purity_karat,
    unit: value.unit,
    price: value.price,
    currency: value.currency,
    buyPrice: value.buy_price,
    sellPrice: value.sell_price,
    priceUsd: value.price_usd,
    pricePkr: value.price_pkr,
    changeValue: value.change_value,
    changePercent: value.change_percent,
    previousClose: value.previous_close,
    marketStatus: value.market_status,
    source: {
      name: value.source_name,
      url: value.source_url,
      status: value.source_status,
      timestamp: value.source_timestamp,
    },
    fetchedAt: value.fetched_at,
    countryCode: value.country_code ?? null,
    city: value.city ?? null,
    isCalculated: value.is_calculated ?? value.is_estimate,
    effectiveAt: value.effective_at ?? null,
    updatedAt: value.updated_at,
    status: {
      data: currentDataStatus(value.data_status, isStale),
      isStale,
      isEstimate: value.is_estimate,
      fallbackUsed: value.fallback_used,
    },
  };
}

export function mapTicker(row: DatabaseRow) {
  const value = parseRow(tickerRowSchema, row, "Ticker response");
  const isStale = isCurrentQuoteStale({
    category: value.category,
    sourceTimestamp: value.source_timestamp,
    fetchedAt: value.fetched_at,
    isStale: value.is_stale,
    dataStatus: value.data_status,
  });
  return {
    symbol: value.symbol,
    category: value.category,
    marketScope: value.market_scope,
    name: value.name,
    price: value.price,
    currency: value.currency,
    unit: value.unit,
    changeValue: value.change_value,
    changePercent: value.change_percent,
    source: {
      name: value.source_name,
      url: value.source_url,
      status: value.source_status,
    },
    sourceTimestamp: value.source_timestamp,
    updatedAt: value.fetched_at,
    countryCode: value.country_code ?? null,
    city: value.city ?? null,
    isCalculated: value.is_calculated ?? false,
    effectiveAt: value.effective_at ?? null,
    status: {
      data: currentDataStatus(value.data_status, isStale),
      isStale,
      fallbackUsed: value.fallback_used,
    },
  };
}

export function mapRateIdentity(row: DatabaseRow) {
  const value = parseRow(rateIdentitySchema, row, "Rate identity");
  const isStale = isCurrentQuoteStale({
    category: value.category,
    sourceTimestamp: value.source_timestamp,
    fetchedAt: value.fetched_at,
    isStale: value.is_stale,
    dataStatus: value.data_status,
  });
  return {
    id: value.id,
    category: value.category,
    marketScope: value.market_scope,
    symbol: value.symbol,
    name: value.name,
    unit: value.unit,
    currency: value.currency,
    fetchedAt: value.fetched_at,
    status: {
      data: currentDataStatus(value.data_status, isStale),
      isStale,
      isEstimate: value.is_estimate,
      fallbackUsed: value.fallback_used,
    },
  };
}

export function mapHistoryPoint(row: DatabaseRow) {
  const value = parseRow(historyRowSchema, row, "Rate-history response");
  return {
    recordedAt: value.recorded_at,
    price: value.price,
    priceUsd: value.price_usd,
    pricePkr: value.price_pkr,
    currency: value.currency,
    unit: value.unit,
    changeValue: value.change_value,
    changePercent: value.change_percent,
    previousClose: value.previous_close,
    marketStatus: value.market_status,
    source: {
      name: value.source_name,
      url: value.source_url,
      status: value.source_status,
      timestamp: value.source_timestamp,
    },
    fetchedAt: value.fetched_at,
    countryCode: value.country_code ?? null,
    city: value.city ?? null,
    isCalculated: value.is_calculated ?? value.is_estimate,
    effectiveAt: value.effective_at ?? null,
    status: {
      data: value.data_status,
      isEstimate: value.is_estimate,
      fallbackUsed: value.fallback_used,
    },
  };
}
