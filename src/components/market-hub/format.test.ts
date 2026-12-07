import { describe, expect, it } from "vitest";
import {
  formatQuotePrice,
  formatShortDate,
  formatTime,
  formatTimestamp,
  isLiveQuote,
} from "./format";
import type { MarketRate } from "./types";

function rate(overrides: Partial<MarketRate> = {}): MarketRate {
  return {
    id: "rate-id",
    category: "stock",
    marketScope: "pakistan_national",
    symbol: "KSE-100",
    name: "PSX KSE-100 Index",
    purityKarat: null,
    unit: "index_points",
    price: "81234.5",
    currency: "XXX",
    buyPrice: null,
    sellPrice: null,
    priceUsd: null,
    pricePkr: null,
    changeValue: "120.5",
    changePercent: "0.15",
    previousClose: "81114",
    marketStatus: "closed",
    source: {
      name: "Public market feed",
      url: null,
      status: "primary",
      timestamp: null,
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

describe("market display formatting", () => {
  it("does not render a currency code for index-point values", () => {
    expect(formatQuotePrice(rate())).toEqual({
      amount: "81,234.5",
      currency: null,
    });
  });

  it("leaves a missing index quote unavailable", () => {
    expect(
      formatQuotePrice(rate({ price: null, currency: "XXX" })),
    ).toEqual({ amount: "—", currency: null });
  });

  it("formats timestamps using Pakistan's local date and clock time", () => {
    const formatted = formatTimestamp("2026-12-07T01:00:00.000Z");
    expect(formatted).toContain("2026");
    expect(formatted).toContain("06:00");
    expect(formatted).toContain("PKT");
    expect(formatTime("2026-12-07T01:00:00.000Z")).toContain("06:00");
    expect(formatShortDate("2026-12-06T20:00:00.000Z")).toContain("Dec 7");
  });

  it("handles invalid timestamps without throwing", () => {
    expect(formatTimestamp("not-a-date")).toBe("Time unavailable");
  });

  it("does not classify stale or estimated snapshots as live", () => {
    expect(isLiveQuote(rate())).toBe(true);
    expect(isLiveQuote(rate({ status: { ...rate().status, isStale: true } }))).toBe(
      false,
    );
    expect(
      isLiveQuote(rate({ status: { ...rate().status, isEstimate: true } })),
    ).toBe(false);
  });
});
