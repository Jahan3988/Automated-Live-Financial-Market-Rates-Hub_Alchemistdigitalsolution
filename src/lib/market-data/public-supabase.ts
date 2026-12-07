import {
  createSupabaseAdminClient,
  createSupabaseServerClient,
} from "@/lib/supabase/server";
import {
  marketCategories,
  marketScopes,
  type MarketCategory,
  type MarketScope,
} from "./types";

export type DatabaseRow = Record<string, unknown>;

const pageSize = 1000;
const maximumHistoryRows = 10_000;

export class HistoryResponseLimitError extends Error {
  constructor() {
    super("Rate-history query exceeded the 10,000-point response limit");
    this.name = "HistoryResponseLimitError";
  }
}

const rateFields = [
  "id",
  "category",
  "market_scope",
  "symbol",
  "name",
  "purity_karat",
  "unit",
  "buy_price",
  "sell_price",
  "price",
  "currency",
  "price_usd",
  "price_pkr",
  "change_value",
  "change_percent",
  "previous_close",
  "market_status",
  "source_name",
  "source_url",
  "source_status",
  "source_timestamp",
  "fetched_at",
  "country_code",
  "city",
  "is_calculated",
  "effective_at",
  "updated_at",
  "is_stale",
  "is_estimate",
  "data_status",
  "fallback_used",
].join(",");

const tickerFields = [
  "id",
  "category",
  "market_scope",
  "symbol",
  "name",
  "unit",
  "price",
  "currency",
  "change_value",
  "change_percent",
  "source_name",
  "source_url",
  "source_status",
  "source_timestamp",
  "fetched_at",
  "country_code",
  "city",
  "is_calculated",
  "effective_at",
  "is_stale",
  "data_status",
  "fallback_used",
].join(",");

function assertRows(data: unknown, operation: string): DatabaseRow[] {
  if (!Array.isArray(data)) {
    throw new Error(`${operation} returned an invalid response`);
  }
  return data.map((row) => {
    if (typeof row !== "object" || row === null || Array.isArray(row)) {
      throw new Error(`${operation} returned an invalid row`);
    }
    return row as DatabaseRow;
  });
}

function throwOnSupabaseError(error: { message: string } | null, operation: string): void {
  if (error) {
    throw new Error(`${operation} failed: ${error.message}`);
  }
}

export interface RateQuery {
  category?: MarketCategory;
  marketScope?: MarketScope;
  symbol?: string;
  includeStale: boolean;
  compact?: boolean;
}

export async function fetchLatestRateRows(
  queryOptions: RateQuery,
): Promise<DatabaseRow[]> {
  const client = createSupabaseServerClient();
  const selectedFields = queryOptions.compact ? tickerFields : rateFields;
  const rows: DatabaseRow[] = [];

  for (let offset = 0; ; offset += pageSize) {
    let query = client
      .from("latest_rates")
      .select(selectedFields)
      .order("category", { ascending: true })
      .order("market_scope", { ascending: true })
      .order("symbol", { ascending: true })
      .order("id", { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (queryOptions.category) {
      query = query.eq("category", queryOptions.category);
    }
    if (queryOptions.marketScope) {
      query = query.eq("market_scope", queryOptions.marketScope);
    }
    if (queryOptions.symbol) {
      query = query.eq("symbol", queryOptions.symbol);
    }
    if (!queryOptions.includeStale) {
      query = query.eq("is_stale", false);
    }

    const { data, error } = await query;
    throwOnSupabaseError(error, "Latest-rate query");
    const page = assertRows(data, "Latest-rate query");
    rows.push(...page);
    if (page.length < pageSize) {
      return rows;
    }
  }
}

export async function fetchRateIdentities(
  symbol: string,
  category?: MarketCategory,
  marketScope?: MarketScope,
): Promise<DatabaseRow[]> {
  let query = createSupabaseServerClient()
    .from("latest_rates")
    .select(
      "id,category,market_scope,symbol,name,unit,currency,is_stale,is_estimate,data_status,fallback_used,source_timestamp,fetched_at",
    )
    .eq("symbol", symbol)
    .order("category", { ascending: true })
    .order("market_scope", { ascending: true });
  if (category) {
    query = query.eq("category", category);
  }
  if (marketScope) {
    query = query.eq("market_scope", marketScope);
  }

  const { data, error } = await query;
  throwOnSupabaseError(error, "Rate identity query");
  return assertRows(data, "Rate identity query");
}

export async function fetchHistoryRows(
  rateIds: string[],
  since: string,
): Promise<DatabaseRow[]> {
  const client = createSupabaseServerClient();
  const rows: DatabaseRow[] = [];

  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client
      .from("rate_history")
      .select(
        "id,rate_id,price,price_usd,price_pkr,currency,unit,change_value,change_percent,previous_close,market_status,source_name,source_url,source_status,source_timestamp,fetched_at,recorded_at,is_estimate,data_status,fallback_used,country_code,city,is_calculated,effective_at",
      )
      .in("rate_id", rateIds)
      .gte("recorded_at", since)
      .in("data_status", ["live", "estimated"])
      .order("recorded_at", { ascending: true })
      .order("id", { ascending: true })
      .range(offset, offset + pageSize - 1);
    throwOnSupabaseError(error, "Rate-history query");
    const page = assertRows(data, "Rate-history query");
    if (rows.length + page.length > maximumHistoryRows) {
      throw new HistoryResponseLimitError();
    }
    rows.push(...page);
    if (page.length < pageSize) {
      return rows;
    }
  }
}

export async function fetchRecentScraperLogs(): Promise<DatabaseRow[]> {
  const { data, error } = await createSupabaseAdminClient()
    .from("scraper_logs")
    .select("job_name,status,records_updated,execution_ms,ran_at")
    .like("job_name", "market-data:%")
    .order("ran_at", { ascending: false })
    .limit(100);
  throwOnSupabaseError(error, "Scraper-health query");
  return assertRows(data, "Scraper-health query");
}

export function isMarketCategory(value: unknown): value is MarketCategory {
  return typeof value === "string" &&
    marketCategories.includes(value as MarketCategory);
}

export function isMarketScope(value: unknown): value is MarketScope {
  return typeof value === "string" && marketScopes.includes(value as MarketScope);
}
