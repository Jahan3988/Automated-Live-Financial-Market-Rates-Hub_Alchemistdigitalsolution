import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  client: {
    from: vi.fn(),
    rpc: vi.fn(),
  },
  query: {
    eq: vi.fn(),
    in: vi.fn(),
    gte: vi.fn(),
    not: vi.fn(),
    update: vi.fn(),
    upsert: vi.fn(),
    insert: vi.fn(),
  },
  result: { data: null as unknown, error: null as { message: string } | null },
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: vi.fn(() => mocks.client),
}));

import { SupabaseMarketDataRepository } from "./supabase-repository";
import type { MarketQuote, ScraperLog } from "./types";

function createQuery() {
  const query = {
    select: vi.fn(() => query),
    eq: mocks.query.eq.mockImplementation(() => query),
    in: mocks.query.in.mockImplementation(() => query),
    gte: mocks.query.gte.mockImplementation(() => query),
    not: mocks.query.not.mockImplementation(() => query),
    update: mocks.query.update.mockImplementation(() => query),
    upsert: mocks.query.upsert.mockImplementation(() => query),
    insert: mocks.query.insert.mockImplementation(() => query),
    then: (resolve: (value: typeof mocks.result) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(mocks.result).then(resolve, reject),
  };
  return query;
}

function quote(overrides: Partial<MarketQuote> = {}): MarketQuote {
  return {
    symbol: "BTC",
    category: "crypto",
    marketScope: "international",
    name: "Bitcoin",
    price: 68_000,
    currency: "USD",
    unit: "USD_per_coin",
    sourceName: "Mock market feed",
    sourceStatus: "secondary",
    dataStatus: "live",
    fallbackUsed: true,
    sourceUrl: "https://rates.example.test/btc",
    sourceTimestamp: "2026-12-05T00:00:00.000Z",
    fetchedAt: "2026-12-05T00:00:05.000Z",
    priceUsd: 68_000,
    pricePkr: 19_040_000,
    ...overrides,
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  mocks.result.data = null;
  mocks.result.error = null;
});

describe("Supabase market-data persistence adapter", () => {
  it("writes normalized rate values and preserves source/fallback provenance", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "unit-test-service-role");
    mocks.client.from.mockReturnValue(createQuery());
    const repository = new SupabaseMarketDataRepository();

    await repository.upsertRates([quote()]);

    expect(mocks.client.from).toHaveBeenCalledWith("latest_rates");
    expect(mocks.query.upsert).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          category: "crypto",
          market_scope: "international",
          symbol: "BTC",
          price: 68_000,
          price_usd: 68_000,
          price_pkr: 19_040_000,
          source_name: "Mock market feed",
          source_status: "secondary",
          data_status: "live",
          fallback_used: true,
          source_timestamp: "2026-12-05T00:00:00.000Z",
          fetched_at: "2026-12-05T00:00:05.000Z",
          is_stale: false,
        }),
      ],
      { onConflict: "category,market_scope,symbol" },
    );
  });

  it("persists market location, effective time, and calculated-value metadata", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "unit-test-service-role");
    mocks.client.from.mockReturnValue(createQuery());

    await new SupabaseMarketDataRepository().upsertRates([
      quote({
        countryCode: "PK",
        city: "Karachi",
        isCalculated: true,
        effectiveAt: "2026-12-05T00:00:00.000Z",
      }),
    ]);

    expect(mocks.query.upsert).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          country_code: "PK",
          city: "Karachi",
          is_calculated: true,
          effective_at: "2026-12-05T00:00:00.000Z",
        }),
      ],
      { onConflict: "category,market_scope,symbol" },
    );
  });

  it("marks the selected category stale without touching other rates", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "unit-test-service-role");
    const query = createQuery();
    mocks.client.from.mockReturnValue(query);

    await new SupabaseMarketDataRepository().markCategoryStale("gold");

    expect(mocks.query.update).toHaveBeenCalledWith({
      is_stale: true,
      data_status: "stale",
    });
    expect(mocks.query.eq).toHaveBeenNthCalledWith(1, "category", "gold");
    expect(mocks.query.eq).toHaveBeenNthCalledWith(2, "is_stale", false);
  });

  it("uses only snapshots within the category freshness window for spike baselines", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-05T00:00:00.000Z"));
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "unit-test-service-role");
    mocks.result.data = [];
    mocks.client.from.mockReturnValue(createQuery());

    await new SupabaseMarketDataRepository().getLatestValidRates("crypto");

    const freshnessCutoff = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    expect(mocks.query.gte).toHaveBeenNthCalledWith(
      1,
      "source_timestamp",
      freshnessCutoff,
    );
    expect(mocks.query.gte).toHaveBeenNthCalledWith(
      2,
      "fetched_at",
      freshnessCutoff,
    );
  });

  it("persists scraper job status and surfaces database write failures", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "unit-test-service-role");
    mocks.client.from.mockReturnValue(createQuery());
    const log: ScraperLog & { category: "gold" } = {
      category: "gold",
      job_name: "market-data:gold",
      status: "failed",
      records_updated: 0,
      error_message: "Primary provider unavailable",
      execution_ms: 145,
    };

    await new SupabaseMarketDataRepository().writeScraperLog(log);
    expect(mocks.client.from).toHaveBeenCalledWith("scraper_logs");
    expect(mocks.query.insert).toHaveBeenCalledWith({
      job_name: "market-data:gold",
      status: "failed",
      records_updated: 0,
      error_message: "Primary provider unavailable",
      execution_ms: 145,
    });

    mocks.result.error = { message: "database unavailable" };
    await expect(
      new SupabaseMarketDataRepository().writeScraperLog(log),
    ).rejects.toThrow("Supabase scraper-log insert failed: database unavailable");
  });
});
