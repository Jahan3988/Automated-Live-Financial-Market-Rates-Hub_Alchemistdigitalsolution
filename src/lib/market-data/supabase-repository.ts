import { createSupabaseAdminClient } from "@/lib/supabase/server";
import type {
  MarketDataRepository,
  MarketCategory,
  MarketRateBaseline,
  MarketQuote,
  MarketScope,
  ScraperLog,
} from "./types";
import { maxAgeForCategory } from "./transform";

const validMarketScopes = new Set([
  "international",
  "pakistan_interbank",
  "pakistan_open",
  "pakistan_national",
  "sarafa",
]);

function isMarketScope(value: unknown): value is MarketScope {
  return typeof value === "string" && validMarketScopes.has(value);
}

export async function acquireMarketDataSyncLock(
  category: MarketCategory,
  ownerToken: string,
): Promise<boolean> {
  const { data, error } = await createSupabaseAdminClient().rpc(
    "try_acquire_market_sync_lock",
    {
      p_lock_key: category,
      p_owner_token: ownerToken,
      p_ttl_seconds: 360,
    },
  );
  if (error) {
    throw new Error(`Supabase market-sync lock acquisition failed: ${error.message}`);
  }
  if (typeof data !== "boolean") {
    throw new Error("Supabase market-sync lock acquisition returned an invalid response");
  }
  return data;
}

export async function releaseMarketDataSyncLock(
  category: MarketCategory,
  ownerToken: string,
): Promise<void> {
  const { data, error } = await createSupabaseAdminClient().rpc(
    "release_market_sync_lock",
    {
      p_lock_key: category,
      p_owner_token: ownerToken,
    },
  );
  if (error) {
    throw new Error(`Supabase market-sync lock release failed: ${error.message}`);
  }
  if (data !== true) {
    throw new Error("Supabase market-sync lock was not released by its owner");
  }
}

function databaseRow(quote: MarketQuote) {
  return {
    category: quote.category,
    market_scope: quote.marketScope,
    symbol: quote.symbol,
    name: quote.name,
    purity_karat: quote.purityKarat ?? null,
    unit: quote.unit,
    buy_price: quote.buyPrice ?? null,
    sell_price: quote.sellPrice ?? null,
    price_usd: quote.priceUsd ?? (quote.currency === "USD" ? quote.price : null),
    price_pkr: quote.pricePkr ?? (quote.currency === "PKR" ? quote.price : null),
    change_value: quote.changeValue ?? null,
    change_percent: quote.changePercent ?? null,
    previous_close: quote.previousClose ?? null,
    market_status: quote.marketStatus ?? null,
    data_status:
      quote.dataStatus ?? (quote.isEstimate === true ? "estimated" : "live"),
    fallback_used: quote.fallbackUsed ?? quote.sourceStatus === "secondary",
    source_name: quote.sourceName,
    source_status: quote.sourceStatus ?? "unknown",
    source_url: quote.sourceUrl,
    source_timestamp: quote.sourceTimestamp,
    country_code: quote.countryCode ?? null,
    city: quote.city ?? null,
    is_calculated: quote.isCalculated ?? quote.isEstimate ?? false,
    effective_at: quote.effectiveAt ?? null,
    conversion_source_url: quote.conversionSourceUrl ?? null,
    conversion_source_timestamp: quote.conversionSourceTimestamp ?? null,
    fetched_at: quote.fetchedAt,
    price: quote.price,
    currency: quote.currency,
    is_stale: false,
    is_estimate: quote.isEstimate ?? false,
  };
}

export class SupabaseMarketDataRepository implements MarketDataRepository {
  constructor(
    private readonly client = createSupabaseAdminClient(),
  ) {}

  async markCategoryStale(category: MarketCategory): Promise<void> {
    const { error } = await this.client
      .from("latest_rates")
      .update({ is_stale: true, data_status: "stale" })
      .eq("category", category)
      .eq("is_stale", false);
    if (error) {
      throw new Error(`Supabase stale-rate update failed: ${error.message}`);
    }
  }

  async getLatestValidRates(
    category: MarketCategory,
  ): Promise<MarketRateBaseline[]> {
    const freshnessCutoff = new Date(
      Date.now() - maxAgeForCategory(category),
    ).toISOString();
    const { data, error } = await this.client
      .from("latest_rates")
      .select("symbol, market_scope, price, updated_at, currency, unit")
      .eq("category", category)
      .eq("is_stale", false)
      .in("data_status", ["live", "estimated"])
      .not("price", "is", null)
      .gte("source_timestamp", freshnessCutoff)
      .gte("fetched_at", freshnessCutoff);
    if (error) {
      throw new Error(`Supabase latest-valid-rate query failed: ${error.message}`);
    }

    if (!Array.isArray(data)) {
      throw new Error("Supabase latest-valid-rate query returned an invalid response");
    }

    return data.map((row: unknown) => {
      if (typeof row !== "object" || row === null) {
        throw new Error("Supabase latest-valid-rate query returned an invalid row");
      }

      const record = row as Record<string, unknown>;
      const price =
        typeof record.price === "number"
          ? record.price
          : typeof record.price === "string"
            ? Number(record.price)
            : Number.NaN;
      if (
        typeof record.symbol !== "string" ||
        !isMarketScope(record.market_scope) ||
        !Number.isFinite(price) ||
        price <= 0 ||
        typeof record.updated_at !== "string" ||
        !Number.isFinite(Date.parse(record.updated_at)) ||
        typeof record.currency !== "string" ||
        typeof record.unit !== "string"
      ) {
        throw new Error("Supabase latest-valid-rate query returned an invalid row");
      }

      return {
        symbol: record.symbol,
        marketScope: record.market_scope,
        price,
        recordedAt: record.updated_at,
        currency: record.currency,
        unit: record.unit,
      };
    });
  }

  async getRateBaselines(
    category: MarketCategory,
    before: string,
    since: string,
  ): Promise<MarketRateBaseline[]> {
    const { data, error } = await this.client.rpc("get_rate_baselines", {
      p_category: category,
      p_before: before,
      p_since: since,
    });
    if (error) {
      throw new Error(`Supabase rate-baseline query failed: ${error.message}`);
    }

    if (!Array.isArray(data)) {
      throw new Error("Supabase rate-baseline query returned an invalid response");
    }

    return data.map((row: unknown) => {
      if (typeof row !== "object" || row === null) {
        throw new Error("Supabase rate-baseline query returned an invalid row");
      }

      const record = row as Record<string, unknown>;
      const price = typeof record.price === "number"
        ? record.price
        : typeof record.price === "string"
          ? Number(record.price)
          : Number.NaN;
      if (
        typeof record.symbol !== "string" ||
        !isMarketScope(record.market_scope) ||
        !Number.isFinite(price) ||
        price <= 0 ||
        typeof record.recorded_at !== "string" ||
        !Number.isFinite(Date.parse(record.recorded_at)) ||
        typeof record.currency !== "string" ||
        typeof record.unit !== "string"
      ) {
        throw new Error("Supabase rate-baseline query returned an invalid row");
      }

      return {
        symbol: record.symbol,
        marketScope: record.market_scope,
        price,
        recordedAt: record.recorded_at,
        currency: record.currency,
        unit: record.unit,
      };
    });
  }

  async upsertRates(quotes: MarketQuote[]): Promise<void> {
    if (quotes.length === 0) {
      return;
    }

    const { error } = await this.client
      .from("latest_rates")
      .upsert(quotes.map(databaseRow), {
        onConflict: "category,market_scope,symbol",
      });
    if (error) {
      throw new Error(`Supabase latest-rate upsert failed: ${error.message}`);
    }
  }

  async writeScraperLog(log: ScraperLog): Promise<void> {
    const { error } = await this.client.from("scraper_logs").insert({
      job_name: log.job_name,
      status: log.status,
      records_updated: log.records_updated,
      error_message: log.error_message,
      execution_ms: log.execution_ms,
    });
    if (error) {
      throw new Error(`Supabase scraper-log insert failed: ${error.message}`);
    }
  }
}
