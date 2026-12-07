import { afterEach, describe, expect, it, vi } from "vitest";
import { runCategoryEtl } from "./etl";
import {
  calculate24HourChanges,
  maxPriceMovementPercent,
  rejectExcessivePriceMovements,
  transformQuotes,
} from "./transform";
import { UnverifiedPsxDpsProvider } from "./providers/stock";
import type {
  MarketDataProvider,
  MarketDataRepository,
  MarketQuote,
  ScraperLog,
} from "./types";

const now = Date.parse("2026-12-02T06:00:00.000Z");

function quote(overrides: Partial<MarketQuote> = {}): MarketQuote {
  return {
    symbol: "XAU/USD/TROY_OUNCE",
    category: "gold",
    marketScope: "international",
    name: "Gold",
    price: 3600,
    currency: "USD",
    unit: "USD_per_troy_ounce",
    sourceName: "test-source",
    sourceUrl: "https://rates.example.test/gold",
    sourceTimestamp: new Date(now - 60_000).toISOString(),
    fetchedAt: new Date(now).toISOString(),
    priceUsd: 3600,
    ...overrides,
  };
}

function provider(
  id: string,
  role: MarketDataProvider["role"],
  records: unknown[],
  expectedSymbols?: readonly string[],
): MarketDataProvider {
  return {
    id,
    category: "gold",
    role,
    ...(expectedSymbols ? { expectedSymbols } : {}),
    extract: vi.fn(async () => records),
  };
}

function repository() {
  const rates: MarketQuote[][] = [];
  const logs: ScraperLog[] = [];
  const implementation: MarketDataRepository = {
    markCategoryStale: vi.fn(async () => {}),
    getLatestValidRates: vi.fn(async () => []),
    getRateBaselines: vi.fn(async () => []),
    upsertRates: vi.fn(async (quotes) => {
      rates.push(quotes);
    }),
    writeScraperLog: vi.fn(async (log) => {
      logs.push(log);
    }),
  };
  return { implementation, rates, logs };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("market quote transformation", () => {
  it("rejects zero, negative, malformed-symbol, invalid-unit, and invalid-scope quotes", () => {
    const result = transformQuotes(
      [
        quote({ price: 0 }),
        quote({ price: -1 }),
        quote({ symbol: "XAU/USD" }),
        quote({ unit: "ounces" }),
        quote({ marketScope: "sarafa" }),
      ],
      "gold",
      now,
      30 * 60 * 1000,
    );

    expect(result.quotes).toHaveLength(0);
    expect(result.rejected).toHaveLength(5);
  });

  it("rejects unexplained movements above the configured 30 percent limit", () => {
    const previous = {
      symbol: "XAU/USD/TROY_OUNCE",
      marketScope: "international" as const,
      price: 100,
      recordedAt: new Date(now - 60_000).toISOString(),
      currency: "USD",
      unit: "USD_per_troy_ounce",
    };
    const result = rejectExcessivePriceMovements(
      [quote({ symbol: "XAU/USD/TROY_OUNCE", price: 131 })],
      [previous],
      maxPriceMovementPercent("gold"),
    );

    expect(result.quotes).toHaveLength(0);
    expect(result.rejected[0]).toContain("moved 31.00%");
    expect(result.rejected[0]).toContain("limit 30%");
  });

  it("supports category-specific movement thresholds", () => {
    vi.stubEnv("MARKET_DATA_GOLD_MAX_PRICE_MOVEMENT_PERCENT", "40");
    expect(maxPriceMovementPercent("gold")).toBe(40);
  });

  it("calculates changes from the 24-hour snapshot and returns null without a baseline", () => {
    const current = quote({
      symbol: "USD/PKR",
      category: "currency",
      marketScope: "pakistan_interbank",
      price: 285,
      currency: "PKR",
      unit: "PKR_per_USD",
      changeValue: 1,
      changePercent: 0.35,
    });
    const baseline = {
      symbol: "USD/PKR",
      marketScope: "pakistan_interbank" as const,
      price: 280,
      recordedAt: new Date(now - 24 * 60 * 60 * 1000).toISOString(),
      currency: "PKR",
      unit: "PKR_per_USD",
    };

    expect(calculate24HourChanges([current], [baseline])[0]).toMatchObject({
      changeValue: 5,
      changePercent: (5 / 280) * 100,
    });
    expect(calculate24HourChanges([current], [])[0]).toMatchObject({
      changeValue: null,
      changePercent: null,
    });
  });

  it("rejects quotes without source timestamps instead of inventing one", () => {
    const result = transformQuotes(
      [quote({ sourceTimestamp: null })],
      "gold",
      now,
      30 * 60 * 1000,
    );

    expect(result.quotes).toHaveLength(0);
    expect(result.rejected[0]).toContain("no source timestamp");
  });

  it("does not promote a stale secondary quote to current data", () => {
    const result = transformQuotes(
      [quote({ sourceTimestamp: new Date(now - 31 * 60 * 1000).toISOString() })],
      "gold",
      now,
      30 * 60 * 1000,
    );

    expect(result.quotes).toHaveLength(0);
    expect(result.rejected[0]).toContain("stale");
  });

  it("normalizes symbols while retaining the source and fetch timestamps", () => {
    const result = transformQuotes(
      [quote({ symbol: "xau/usd/troy_ounce" })],
      "gold",
      now,
      30 * 60 * 1000,
    );

    expect(result.quotes[0]?.symbol).toBe("XAU/USD/TROY_OUNCE");
    expect(result.quotes[0]?.sourceTimestamp).toBe(quote().sourceTimestamp);
    expect(result.quotes[0]?.fetchedAt).toBe(quote().fetchedAt);
  });
});

describe("category ETL", () => {
  it("records a thrown primary provider failure before using a valid secondary", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "info").mockImplementation(() => {});
    const primary: MarketDataProvider = {
      ...provider("primary", "primary", []),
      extract: vi.fn(async () => {
        throw new Error("primary request timed out");
      }),
    };
    const secondary = provider("secondary", "secondary", [
      quote({ sourceName: "secondary-after-timeout" }),
    ]);
    const store = repository();

    const result = await runCategoryEtl(
      "gold",
      [primary, secondary],
      store.implementation,
      () => now,
    );

    expect(result.status).toBe("fallback_used");
    expect(store.rates[0]?.[0]?.sourceName).toBe("secondary-after-timeout");
    expect(store.logs.find((log) => log.job_name === "provider:gold:primary"))
      .toMatchObject({
        status: "failed",
        records_updated: 0,
        error_message: "primary request timed out",
      });
    expect(store.logs.find((log) => log.job_name === "provider:gold:secondary"))
      .toMatchObject({ status: "fallback_used", records_updated: 1 });
  });

  it("uses a fresh secondary only after the primary fails validation", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "info").mockImplementation(() => {});
    const primary = provider("primary", "primary", [
      quote({ sourceTimestamp: new Date(now - 60 * 60 * 1000).toISOString() }),
    ]);
    const secondary = provider("secondary", "secondary", [
      quote({ sourceName: "fresh-fallback" }),
    ]);
    const store = repository();

    const result = await runCategoryEtl(
      "gold",
      [primary, secondary],
      store.implementation,
      () => now,
    );

    expect(result.status).toBe("fallback_used");
    expect(result.records_updated).toBe(1);
    expect(store.rates[0]?.[0]?.sourceName).toBe("fresh-fallback");
    expect(store.rates[0]?.[0]?.sourceStatus).toBe("secondary");
    expect(store.rates[0]?.[0]?.fallbackUsed).toBe(true);
    expect(store.rates[0]?.[0]?.dataStatus).toBe("live");
    expect(store.logs.find((log) => log.job_name === "market-data:gold")?.status)
      .toBe("fallback_used");
    expect(
      store.logs.find((log) => log.job_name === "provider:gold:secondary")?.status,
    ).toBe("fallback_used");
    expect(store.implementation.markCategoryStale).toHaveBeenCalledWith("gold");
  });

  it("rejects an abnormal primary movement and falls back without replacing the snapshot", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "info").mockImplementation(() => {});
    const primary = provider("primary", "primary", [
      quote({
        price: 131,
        priceUsd: 131,
        sourceName: "abnormal-primary",
      }),
    ]);
    const secondary = provider("secondary", "secondary", [
      quote({
        price: 102,
        priceUsd: 102,
        sourceName: "valid-secondary",
      }),
    ]);
    const store = repository();
    vi.mocked(store.implementation.getLatestValidRates).mockResolvedValue([
      {
        symbol: "XAU/USD/TROY_OUNCE",
        marketScope: "international",
        price: 100,
        recordedAt: new Date(now - 60_000).toISOString(),
        currency: "USD",
        unit: "USD_per_troy_ounce",
      },
    ]);

    const result = await runCategoryEtl(
      "gold",
      [primary, secondary],
      store.implementation,
      () => now,
    );

    expect(result.status).toBe("fallback_used");
    expect(result.error_message).toContain("moved 31.00%");
    expect(store.rates[0]?.[0]).toMatchObject({
      price: 102,
      sourceName: "valid-secondary",
      fallbackUsed: true,
    });
    expect(primary.extract).toHaveBeenCalledOnce();
    expect(secondary.extract).toHaveBeenCalledOnce();
  });

  it("uses the secondary to fill symbols missing from a partial primary response", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const primary = provider(
      "primary",
      "primary",
      [quote()],
      ["XAU/USD/TROY_OUNCE", "XAG/USD/TROY_OUNCE"],
    );
    const secondary = provider(
      "secondary",
      "secondary",
      [
        quote({
          symbol: "XAU/USD/GRAM",
          name: "Gold per Gram",
          sourceName: "secondary-feed",
          currency: "USD",
          unit: "USD_per_gram",
          priceUsd: 115.75,
        }),
      ],
      ["XAU/USD/TROY_OUNCE", "XAU/USD/GRAM"],
    );
    const store = repository();

    const result = await runCategoryEtl(
      "gold",
      [primary, secondary],
      store.implementation,
      () => now,
    );

    expect(result.status).toBe("fallback_used");
    expect(store.rates[0]?.map((record) => record.symbol)).toEqual([
      "XAU/USD/TROY_OUNCE",
      "XAU/USD/GRAM",
    ]);
    expect(secondary.extract).toHaveBeenCalledOnce();
  });

  it("leaves current rates untouched when every source is stale", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    const stale = quote({
      sourceTimestamp: new Date(now - 60 * 60 * 1000).toISOString(),
    });
    const store = repository();

    const result = await runCategoryEtl(
      "gold",
      [
        provider("primary", "primary", [stale]),
        provider("secondary", "secondary", [stale]),
      ],
      store.implementation,
      () => now,
    );

    expect(result.status).toBe("failed");
    expect(store.implementation.markCategoryStale).toHaveBeenCalledWith("gold");
    expect(store.rates).toHaveLength(0);
    const categoryLog = store.logs.find((log) => log.job_name === "market-data:gold");
    expect(categoryLog?.status).toBe("failed");
    expect(categoryLog?.error_message).toContain("stale");
  });

  it("calculates 24-hour changes from persisted Pakistani currency snapshots", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const localQuote: MarketQuote = {
      symbol: "USD/PKR",
      category: "currency",
      marketScope: "pakistan_interbank",
      name: "US Dollar / PKR",
      price: 285,
      currency: "PKR",
      unit: "PKR_per_USD",
      sourceName: "Forex.pk",
      sourceStatus: "primary",
      sourceUrl: "https://www.forex.pk/inter_bank_rates.asp",
      sourceTimestamp: new Date(now - 60_000).toISOString(),
      fetchedAt: new Date(now).toISOString(),
      buyPrice: 284,
      sellPrice: 286,
      pricePkr: 285,
    };
    const localProvider: MarketDataProvider = {
      id: "interbank-primary",
      category: "currency",
      role: "primary",
      marketScope: "pakistan_interbank",
      expectedSymbols: ["USD/PKR"],
      extract: vi.fn(async () => [localQuote]),
    };
    const store = repository();
    vi.mocked(store.implementation.getLatestValidRates).mockResolvedValue([
      {
        symbol: "USD/PKR",
        marketScope: "pakistan_interbank",
        price: 284,
        recordedAt: new Date(now - 60_000).toISOString(),
        currency: "PKR",
        unit: "PKR_per_USD",
      },
    ]);
    vi.mocked(store.implementation.getRateBaselines).mockResolvedValue([
      {
        symbol: "USD/PKR",
        marketScope: "pakistan_interbank",
        price: 280,
        recordedAt: new Date(now - 25 * 60 * 60 * 1000).toISOString(),
        currency: "PKR",
        unit: "PKR_per_USD",
      },
    ]);

    await runCategoryEtl(
      "currency",
      [localProvider],
      store.implementation,
      () => now,
    );

    expect(store.implementation.getRateBaselines).toHaveBeenCalledWith(
      "currency",
      new Date(now - 22 * 60 * 60 * 1000).toISOString(),
      new Date(now - 26 * 60 * 60 * 1000).toISOString(),
    );
    expect(store.implementation.getLatestValidRates).toHaveBeenCalledWith("currency");
    expect(store.rates[0]?.[0]).toMatchObject({
      changeValue: 5,
      changePercent: (5 / 280) * 100,
    });
  });

  it("does not report a currency run as successful with international references only", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const reference: MarketQuote = {
      symbol: "USD/PKR",
      category: "currency",
      marketScope: "international",
      name: "US Dollar / PKR (international reference)",
      price: 280,
      currency: "PKR",
      unit: "PKR_per_USD",
      sourceName: "Currency API",
      sourceStatus: "reference",
      sourceUrl: "https://rates.example.test/usd.json",
      sourceTimestamp: new Date(now - 60_000).toISOString(),
      fetchedAt: new Date(now).toISOString(),
      pricePkr: 280,
    };
    const referenceProvider: MarketDataProvider = {
      id: "currency-reference",
      category: "currency",
      role: "primary",
      marketScope: "international",
      expectedSymbols: ["USD/PKR"],
      extract: vi.fn(async () => [reference]),
    };
    const store = repository();

    const result = await runCategoryEtl(
      "currency",
      [referenceProvider],
      store.implementation,
      () => now,
    );

    expect(result.status).toBe("failed");
    expect(result.error_message).toContain("missing required currency quotes");
    expect(store.rates[0]?.[0]?.marketScope).toBe("international");
  });

  it("fails petroleum synchronization when any required product is missing", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const products = [
      "PETROL_SUPER",
      "HIGH_SPEED_DIESEL",
      "KEROSENE_OIL",
    ];
    const records = products.map((symbol) => ({
      ...quote(),
      symbol,
      category: "petroleum" as const,
      marketScope: "pakistan_national" as const,
      name: symbol,
      price: 250,
      currency: "PKR",
      unit: "PKR_per_liter",
      sourceName: "PSO published fuel-price schedule",
      sourceStatus: "primary" as const,
      sourceUrl: "https://psopk.com/en/fuels/fuel-prices",
      sourceTimestamp: new Date(now - 60_000).toISOString(),
      fetchedAt: new Date(now).toISOString(),
      pricePkr: 250,
      isEstimate: false,
    }));
    const petroleumProvider: MarketDataProvider = {
      id: "pso-primary",
      category: "petroleum",
      role: "primary",
      marketScope: "pakistan_national",
      expectedSymbols: [
        "PETROL_SUPER",
        "HIGH_SPEED_DIESEL",
        "KEROSENE_OIL",
        "LIGHT_DIESEL_OIL",
      ],
      extract: vi.fn(async () => records),
    };
    const store = repository();

    const result = await runCategoryEtl(
      "petroleum",
      [petroleumProvider],
      store.implementation,
      () => now,
    );

    expect(result.status).toBe("failed");
    expect(result.error_message).toContain(
      "missing required petroleum products: LIGHT_DIESEL_OIL",
    );
    expect(store.rates[0]).toHaveLength(3);
    expect(store.logs[0]?.status).toBe("failed");
  });

  it("uses a secondary crypto quote when it supplies a missing PKR conversion", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const symbols = ["BTC", "ETH", "USDT"];
    const fxTimestamp = new Date(now - 60_000).toISOString();
    const cryptoQuote = (
      symbol: string,
      sourceName: string,
      converted: boolean,
    ): MarketQuote => ({
      ...quote({
        symbol,
        category: "crypto",
        marketScope: "international",
        name: symbol,
        price: symbol === "USDT" ? 0.999 : 100,
        currency: "USD",
        unit: "USD_per_coin",
        sourceName,
        sourceTimestamp: new Date(now - 60_000).toISOString(),
        priceUsd: symbol === "USDT" ? 0.999 : 100,
      }),
      ...(converted
        ? {
            pricePkr: symbol === "USDT" ? 279.72 : 28_000,
            conversionSourceUrl: "https://rates.example.test/interbank",
            conversionSourceTimestamp: fxTimestamp,
          }
        : { pricePkr: null }),
    });
    const makeProvider = (
      role: "primary" | "secondary",
      sourceName: string,
      converted: boolean,
    ): MarketDataProvider => ({
      id: `${role}-crypto`,
      category: "crypto",
      role,
      marketScope: "international",
      expectedSymbols: symbols,
      extract: vi.fn(async () =>
        symbols.map((symbol) => cryptoQuote(symbol, sourceName, converted)),
      ),
    });
    const store = repository();

    const result = await runCategoryEtl(
      "crypto",
      [
        makeProvider("primary", "CoinGecko", false),
        makeProvider("secondary", "Binance", true),
      ],
      store.implementation,
      () => now,
    );

    expect(result.status).toBe("fallback_used");
    expect(store.rates[0]).toHaveLength(3);
    expect(store.rates[0]?.every((record) => record.sourceName === "Binance")).toBe(true);
    expect(store.rates[0]?.every((record) => record.pricePkr !== null)).toBe(true);
  });

  it("stores fresh USD observations but fails the crypto job without live PKR conversions", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const symbols = ["BTC", "ETH", "USDT"];
    const provider: MarketDataProvider = {
      id: "coingecko-crypto",
      category: "crypto",
      role: "primary",
      marketScope: "international",
      expectedSymbols: symbols,
      extract: vi.fn(async () =>
        symbols.map((symbol) =>
          quote({
            symbol,
            category: "crypto",
            marketScope: "international",
            name: symbol,
            price: symbol === "USDT" ? 0.999 : 100,
            currency: "USD",
            unit: "USD_per_coin",
            sourceTimestamp: new Date(now - 60_000).toISOString(),
            priceUsd: symbol === "USDT" ? 0.999 : 100,
            pricePkr: null,
          }),
        ),
      ),
    };
    const store = repository();

    const result = await runCategoryEtl(
      "crypto",
      [provider],
      store.implementation,
      () => now,
    );

    expect(result.status).toBe("failed");
    expect(result.error_message).toContain(
      "missing validated PKR conversions for crypto: BTC, ETH, USDT",
    );
    expect(store.rates[0]).toHaveLength(3);
    expect(store.rates[0]?.every((record) => record.pricePkr === null)).toBe(true);
    expect(store.logs[0]?.status).toBe("failed");
  });

  it("fails and marks existing stock quotes stale when PSX access is unverified", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    const store = repository();

    const result = await runCategoryEtl(
      "stock",
      [new UnverifiedPsxDpsProvider()],
      store.implementation,
      () => now,
    );

    expect(result.status).toBe("failed");
    expect(result.error_message).toContain(
      "homepage and robots.txt failed with HTTP 462",
    );
    expect(result.error_message).toContain(
      "missing required stock index values: KSE-100",
    );
    expect(store.implementation.markCategoryStale).toHaveBeenCalledWith("stock");
    expect(store.rates).toHaveLength(0);
    expect(store.logs[0]?.status).toBe("failed");
  });

  it("uses a permitted KSE-100 secondary source when the PSX feed is unavailable", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "info").mockImplementation(() => {});
    const secondary: MarketDataProvider = {
      id: "licensed-kse100-secondary",
      category: "stock",
      role: "secondary",
      marketScope: "pakistan_national",
      expectedSymbols: ["KSE-100"],
      extract: vi.fn(async () => [
        quote({
          symbol: "KSE-100",
          category: "stock",
          marketScope: "pakistan_national",
          name: "PSX KSE-100 Index",
          price: 1100,
          previousClose: 1000,
          changeValue: 100,
          changePercent: 10,
          marketStatus: "closed",
          currency: "XXX",
          unit: "index_points",
          priceUsd: null,
          pricePkr: null,
          sourceName: "Licensed secondary",
          sourceStatus: "secondary",
        }),
      ]),
    };
    const store = repository();

    const result = await runCategoryEtl(
      "stock",
      [new UnverifiedPsxDpsProvider(), secondary],
      store.implementation,
      () => now,
    );

    expect(result.status).toBe("fallback_used");
    expect(store.rates[0]?.[0]).toMatchObject({
      symbol: "KSE-100",
      price: 1100,
      previousClose: 1000,
      sourceStatus: "secondary",
      dataStatus: "live",
      fallbackUsed: true,
    });
    expect(
      store.logs.find((log) => log.job_name === "market-data:stock")?.status,
    ).toBe("fallback_used");
  });
});
