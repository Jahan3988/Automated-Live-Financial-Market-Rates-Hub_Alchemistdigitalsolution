import { describe, expect, it } from "vitest";
import {
  calculateCurrencyConversion,
  calculateMetalValue,
  tolaGrams,
} from "./market-calculations";
import type { MarketRate } from "./types";

function rate(overrides: Partial<MarketRate>): MarketRate {
  return {
    id: "rate-1",
    category: "gold",
    marketScope: "international",
    symbol: "XAU/USD/TROY_OUNCE",
    name: "XAU/USD spot",
    purityKarat: null,
    unit: "USD_per_troy_ounce",
    price: "31.1034768",
    currency: "USD",
    buyPrice: null,
    sellPrice: null,
    priceUsd: "31.1034768",
    pricePkr: null,
    changeValue: null,
    changePercent: null,
    previousClose: null,
    marketStatus: null,
    source: {
      name: "Verified provider",
      url: "https://provider.example/rates",
      status: "primary",
      timestamp: "2026-12-04T00:00:00.000Z",
    },
    fetchedAt: "2026-12-04T00:00:00.000Z",
    updatedAt: "2026-12-04T00:00:00.000Z",
    status: {
      data: "live",
      isStale: false,
      isEstimate: false,
      fallbackUsed: false,
    },
    ...overrides,
  };
}

describe("market calculations", () => {
  it("uses the standard tola conversion and applies selected international purity", () => {
    const result = calculateMetalValue(
      rate({}),
      2,
      "tola",
      18 / 24,
    );

    expect(tolaGrams).toBe(11.664);
    expect(result?.gramWeight).toBe(23.328);
    expect(result?.value).toBeCloseTo(17.496);
    expect(result?.currency).toBe("USD");
  });

  it("calculates international gold per gram and applies each supported purity", () => {
    const gold = rate({
      price: "3100",
      priceUsd: "3100",
      unit: "USD_per_troy_ounce",
      currency: "USD",
    });
    const pureGold = calculateMetalValue(gold, 1, "gram");
    const twentyTwoK = calculateMetalValue(gold, 10, "gram", 22 / 24);
    const twentyOneK = calculateMetalValue(gold, 1, "10_grams", 21 / 24);
    const eighteenK = calculateMetalValue(gold, 1, "gram", 18 / 24);

    expect(pureGold?.value).toBeCloseTo(3100 / 31.1034768);
    expect(twentyTwoK?.value).toBeCloseTo((3100 / 31.1034768) * 10 * (22 / 24));
    expect(twentyOneK?.value).toBeCloseTo((3100 / 31.1034768) * 10 * (21 / 24));
    expect(eighteenK?.value).toBeCloseTo((3100 / 31.1034768) * (18 / 24));
  });

  it("converts local silver quotes between PKR per tola and gram weights", () => {
    const silver = rate({
      category: "silver",
      marketScope: "sarafa",
      symbol: "XAG-PKR-TOLA",
      name: "Silver per Tola",
      unit: "PKR_per_tola",
      price: "3600",
      currency: "PKR",
      priceUsd: null,
      pricePkr: "3600",
    });
    const oneTola = calculateMetalValue(silver, 1, "tola");
    const tenGrams = calculateMetalValue(silver, 10, "gram");

    expect(oneTola).toMatchObject({ value: 3600, gramWeight: 11.664, currency: "PKR" });
    expect(tenGrams?.value).toBeCloseTo((3600 / 11.664) * 10);
  });

  it("rejects invalid weights and purity factors rather than returning a value", () => {
    const gold = rate({});
    expect(calculateMetalValue(gold, 0, "gram")).toBeNull();
    expect(calculateMetalValue(gold, Number.NaN, "gram")).toBeNull();
    expect(calculateMetalValue(gold, 1, "gram", 0)).toBeNull();
    expect(calculateMetalValue(gold, 1, "gram", 1.01)).toBeNull();
  });

  it("does not calculate from stale or estimated metal quotes", () => {
    const result = calculateMetalValue(
      rate({
        status: {
          data: "stale",
          isStale: true,
          isEstimate: false,
          fallbackUsed: true,
        },
      }),
      1,
      "gram",
    );

    expect(result).toBeNull();
    expect(calculateMetalValue(
      rate({
        status: {
          data: "estimated",
          isStale: false,
          isEstimate: true,
          fallbackUsed: false,
        },
      }),
      1,
      "gram",
    )).toBeNull();
  });

  it("converts through the selected Pakistani market's actual buy or sell quotes", () => {
    const quotes = [
      rate({
        id: "usd",
        category: "currency",
        marketScope: "pakistan_interbank",
        symbol: "USD/PKR",
        unit: "PKR_per_USD",
        price: "280",
        currency: "PKR",
        buyPrice: "275",
        sellPrice: "285",
        priceUsd: null,
        pricePkr: "280",
      }),
      rate({
        id: "eur",
        category: "currency",
        marketScope: "pakistan_interbank",
        symbol: "EUR/PKR",
        unit: "PKR_per_EUR",
        price: "305",
        currency: "PKR",
        buyPrice: "300",
        sellPrice: "310",
        priceUsd: null,
        pricePkr: "305",
      }),
    ];

    const crossRate = calculateCurrencyConversion({
      amount: 100,
      from: "USD",
      to: "EUR",
      side: "buy",
      marketScope: "pakistan_interbank",
      rates: quotes,
    });
    const sellValue = calculateCurrencyConversion({
      amount: 100,
      from: "USD",
      to: "PKR",
      side: "sell",
      marketScope: "pakistan_interbank",
      rates: quotes,
    });

    expect(crossRate?.value).toBeCloseTo(100 * 275 / 300);
    expect(sellValue?.value).toBe(28_500);
  });

  it("does not substitute an interbank quote for missing open-market data", () => {
    const result = calculateCurrencyConversion({
      amount: 100,
      from: "PKR",
      to: "USD",
      side: "mid",
      marketScope: "pakistan_open",
      rates: [
        rate({
          category: "currency",
          symbol: "USD/PKR",
          marketScope: "pakistan_interbank",
          unit: "PKR_per_USD",
          currency: "PKR",
          buyPrice: "275",
          sellPrice: "285",
        }),
      ],
    });

    expect(result).toBeNull();
  });

  it("rejects negative and non-finite currency conversion amounts", () => {
    const rates = [
      rate({
        category: "currency",
        marketScope: "pakistan_interbank",
        symbol: "USD/PKR",
        unit: "PKR_per_USD",
        price: "280",
        currency: "PKR",
        priceUsd: null,
        pricePkr: "280",
        buyPrice: "275",
        sellPrice: "285",
      }),
    ];
    expect(calculateCurrencyConversion({
      amount: -1,
      from: "USD",
      to: "PKR",
      side: "mid",
      marketScope: "pakistan_interbank",
      rates,
    })).toBeNull();
    expect(calculateCurrencyConversion({
      amount: Number.POSITIVE_INFINITY,
      from: "USD",
      to: "PKR",
      side: "mid",
      marketScope: "pakistan_interbank",
      rates,
    })).toBeNull();
  });
});
