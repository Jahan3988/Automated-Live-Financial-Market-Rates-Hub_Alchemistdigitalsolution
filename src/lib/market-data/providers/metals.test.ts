import { afterEach, describe, expect, it, vi } from "vitest";
import { transformQuotes } from "../transform";
import type { MarketQuote } from "../types";
import { buildInternationalMetalQuotes, tolaGrams } from "./international-metals";
import { MetalPriceApiProvider } from "./metalprice-api";
import { normalizeSarafaRows } from "./sarafa";

const now = Date.parse("2026-12-03T06:00:00.000Z");
const sourceTimestamp = new Date(now - 60_000).toISOString();
const conversionSourceTimestamp = new Date(now - 4 * 60 * 60 * 1000).toISOString();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function fxQuote(overrides: Partial<MarketQuote> = {}): MarketQuote {
  return {
    symbol: "USD/PKR",
    category: "currency",
    marketScope: "international",
    name: "US Dollar / Pakistani Rupee",
    price: 280,
    currency: "PKR",
    unit: "PKR_per_USD",
    sourceName: "ExchangeRate-API",
    sourceUrl: "https://open.er-api.com/v6/latest/USD",
    sourceTimestamp: conversionSourceTimestamp,
    fetchedAt: new Date(now).toISOString(),
    priceUsd: 1,
    pricePkr: 280,
    ...overrides,
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("international metals normalization", () => {
  it("calculates USD per gram from a troy-ounce quote and creates PKR estimates", () => {
    const spotPrice = 3000;
    const quotes = buildInternationalMetalQuotes({
      category: "gold",
      priceUsdPerTroyOunce: spotPrice,
      sourceName: "Gold API",
      sourceUrl: "https://api.gold-api.com/price/XAU",
      sourceTimestamp,
      fetchedAt: new Date(now).toISOString(),
      usdPkr: fxQuote(),
    });

    expect(quotes).toHaveLength(10);
    expect(quotes.find((quote) => quote.symbol === "XAU/USD/GRAM")?.price).toBeCloseTo(
      spotPrice / 31.1034768,
      9,
    );
    expect(quotes.find((quote) => quote.symbol === "XAU/USD/TROY_OUNCE")?.price).toBe(
      spotPrice,
    );

    const pureGoldTola = quotes.find(
      (quote) => quote.symbol === "XAU-PKR-EST-24K-TOLA",
    );
    expect(pureGoldTola?.price).toBeCloseTo(
      (spotPrice / 31.1034768) * tolaGrams * 280,
      6,
    );
    expect(pureGoldTola).toMatchObject({
      marketScope: "international",
      isEstimate: true,
      purityKarat: 24,
      unit: "PKR_per_tola",
    });
    expect(pureGoldTola?.name).toContain("calculated international estimate");
    expect(pureGoldTola?.name).not.toContain("Sarafa quotation");
    expect(pureGoldTola?.conversionSourceUrl).toBe(
      "https://open.er-api.com/v6/latest/USD",
    );
  });

  it("applies 22K, 21K, and 18K purity factors without changing quoted Sarafa prices", () => {
    const spotPrice = 3000;
    const quotes = buildInternationalMetalQuotes({
      category: "gold",
      priceUsdPerTroyOunce: spotPrice,
      sourceName: "Gold API",
      sourceUrl: "https://api.gold-api.com/price/XAU",
      sourceTimestamp,
      fetchedAt: new Date(now).toISOString(),
      usdPkr: fxQuote(),
    });
    const basePerTola = (spotPrice / 31.1034768) * tolaGrams * 280;

    for (const purity of [22, 21, 18]) {
      const estimate = quotes.find(
        (quote) => quote.symbol === `XAU-PKR-EST-${purity}K-TOLA`,
      );
      expect(estimate?.price).toBeCloseTo(basePerTola * (purity / 24), 6);
      expect(estimate?.purityKarat).toBe(purity);
    }

    const local = normalizeSarafaRows(
      "gold",
      [{ karat: 24, per_tola: 500000, per_10_grams: 428500, sourceTimestamp }],
      {
        sourceName: "Licensed Sarafa feed",
        sourceUrl: "https://sarafa.example.test/rates",
        fetchedAt: new Date(now).toISOString(),
        tolaPricePath: "per_tola",
        tenGramPricePath: "per_10_grams",
        sourceTimestampPath: "sourceTimestamp",
      },
    ) as Array<Record<string, unknown>>;
    expect(local).toHaveLength(2);
    expect(local.every((quote) => quote.marketScope === "sarafa")).toBe(true);
    expect(
      local.some(
        (quote) => typeof quote.symbol === "string" && quote.symbol.includes("22K"),
      ),
    ).toBe(false);
  });

  it("calculates silver PKR per tola and per 10 grams using the exact tola conversion", () => {
    const spotPrice = 35;
    const quotes = buildInternationalMetalQuotes({
      category: "silver",
      priceUsdPerTroyOunce: spotPrice,
      sourceName: "Gold API",
      sourceUrl: "https://api.gold-api.com/price/XAG",
      sourceTimestamp,
      fetchedAt: new Date(now).toISOString(),
      usdPkr: fxQuote(),
    });

    expect(quotes).toHaveLength(4);
    expect(
      quotes.find((quote) => quote.symbol === "XAG-PKR-EST-TOLA")?.price,
    ).toBeCloseTo((spotPrice / 31.1034768) * 11.664 * 280, 6);
    expect(
      quotes.find((quote) => quote.symbol === "XAG-PKR-EST-10G")?.price,
    ).toBeCloseTo((spotPrice / 31.1034768) * 10 * 280, 6);
  });

  it("does not create PKR estimates when no fresh FX quote is available", () => {
    const quotes = buildInternationalMetalQuotes({
      category: "silver",
      priceUsdPerTroyOunce: 35,
      sourceName: "Gold API",
      sourceUrl: "https://api.gold-api.com/price/XAG",
      sourceTimestamp,
      fetchedAt: new Date(now).toISOString(),
    });

    expect(quotes).toHaveLength(2);
    expect(
      quotes.some((quote) => isRecord(quote) && quote.isEstimate === true),
    ).toBe(false);
  });

  it("rejects stale FX inputs and any estimate assigned to the Sarafa scope", () => {
    const estimates = buildInternationalMetalQuotes({
      category: "silver",
      priceUsdPerTroyOunce: 35,
      sourceName: "Gold API",
      sourceUrl: "https://api.gold-api.com/price/XAG",
      sourceTimestamp,
      fetchedAt: new Date(now).toISOString(),
      usdPkr: fxQuote({
        sourceTimestamp: new Date(now - 25 * 60 * 60 * 1000).toISOString(),
      }),
    });
    const staleFx = transformQuotes(estimates, "silver", now, 30 * 60 * 1000);
    expect(staleFx.quotes).toHaveLength(2);
    expect(staleFx.rejected).toHaveLength(2);

    const estimate = buildInternationalMetalQuotes({
      category: "silver",
      priceUsdPerTroyOunce: 35,
      sourceName: "Gold API",
      sourceUrl: "https://api.gold-api.com/price/XAG",
      sourceTimestamp,
      fetchedAt: new Date(now).toISOString(),
      usdPkr: fxQuote(),
    }).find((quote) => isRecord(quote) && quote.isEstimate === true);
    if (!isRecord(estimate)) {
      throw new Error("Expected an international PKR estimate");
    }
    const localScopeAttempt = transformQuotes(
      [{ ...estimate, marketScope: "sarafa" }],
      "silver",
      now,
      30 * 60 * 1000,
    );
    expect(localScopeAttempt.quotes).toHaveLength(0);
    expect(localScopeAttempt.rejected[0]).toContain("estimate attribution");
  });
});

describe("MetalpriceAPI secondary provider", () => {
  it("reads USD-per-troy-ounce rates and uses the API key header", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(now));
    vi.stubEnv("METALPRICE_API_KEY", "unit-test-key");
    const fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const url = new URL(input instanceof Request ? input.url : input.toString());
        if (url.hostname === "api.metalpriceapi.com") {
          expect(new Headers(init?.headers).get("X-API-KEY")).toBe("unit-test-key");
          expect(url.searchParams.has("api_key")).toBe(false);
          return Response.json({
            success: true,
            timestamp: Math.floor((now - 60_000) / 1000),
            rates: { USDXAU: 3000 },
          });
        }
        if (
          url.hostname === "cdn.jsdelivr.net" ||
          url.hostname === "latest.currency-api.pages.dev"
        ) {
          return Response.json({
            date: new Date(now - 4 * 60 * 60 * 1000).toISOString().slice(0, 10),
            usd: { usd: 1, pkr: 280 },
          });
        }
        throw new Error("Unexpected provider URL");
      },
    );
    vi.stubGlobal("fetch", fetch);

    const provider = new MetalPriceApiProvider("gold");
    const quotes = await provider.extract();

    expect(quotes).toHaveLength(10);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
