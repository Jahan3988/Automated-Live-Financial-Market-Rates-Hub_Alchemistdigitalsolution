import { describe, expect, it } from "vitest";
import {
  formatTickerChange,
  formatTickerTime,
  formatTickerValue,
  getTickerDirection,
  getTickerStatus,
  parseTickerApiPayload,
  selectTickerQuotes,
  tickerInstruments,
  type TickerQuote,
} from "./ticker-utils";

function quote(overrides: Partial<TickerQuote> = {}): TickerQuote {
  return {
    symbol: "XAU/USD/TROY_OUNCE",
    category: "gold",
    marketScope: "international",
    name: "International gold",
    price: "3025.5",
    currency: "USD",
    unit: "USD_per_troy_ounce",
    changePercent: "0.5",
    source: {
      name: "Primary provider",
      url: "https://example.test/markets",
      status: "primary",
    },
    sourceTimestamp: "2026-12-04T00:00:00.000Z",
    updatedAt: "2026-12-04T00:00:05.000Z",
    status: {
      data: "live",
      isStale: false,
      fallbackUsed: false,
    },
    ...overrides,
  };
}

describe("standalone ticker helpers", () => {
  it("selects only the six exact market identities, leaving missing quotes unavailable", () => {
    const selected = selectTickerQuotes([
      quote(),
      quote({
        symbol: "USD/PKR",
        category: "currency",
        marketScope: "pakistan_open",
        unit: "PKR_per_USD",
      }),
    ]);

    expect(tickerInstruments).toHaveLength(6);
    expect(selected[0]?.quote?.symbol).toBe("XAU/USD/TROY_OUNCE");
    expect(selected[2]?.quote).toBeNull();
    expect(selected.slice(1).filter(({ quote: value }) => value)).toHaveLength(0);
  });

  it("keeps direction neutral for missing and zero changes", () => {
    expect(getTickerDirection(null)).toBe("neutral");
    expect(getTickerDirection("0")).toBe("neutral");
    expect(getTickerDirection("1.2")).toBe("up");
    expect(getTickerDirection("-0.4")).toBe("down");
    expect(getTickerDirection("not-a-number")).toBe("neutral");
  });

  it("formats financial values without inventing a missing amount", () => {
    expect(formatTickerValue("3025.5", 2)).toBe("3,025.5");
    expect(formatTickerValue(null, 2)).toBe("—");
    expect(formatTickerChange("0.5")).toBe("+0.50%");
    expect(formatTickerChange(null)).toBe("—");
  });

  it("formats ticker timestamps in Pakistan Standard Time", () => {
    expect(formatTickerTime("2026-12-07T01:00:00.000Z")).toBe("06:00:00 PKT");
  });

  it("labels stale and unconfirmed quotes instead of presenting them as live", () => {
    const staleQuote = quote({
      status: { data: "stale", isStale: true, fallbackUsed: false },
    });

    expect(getTickerStatus(staleQuote, false)).toBe("DELAYED");
    expect(getTickerStatus(staleQuote, true)).toBe("UNCONFIRMED");
    expect(
      getTickerStatus(quote({ status: { data: "estimated", isStale: false, fallbackUsed: false } }), false),
    ).toBe("ESTIMATE");
  });

  it("rejects malformed or partial ticker responses instead of silently dropping rows", () => {
    expect(() =>
      parseTickerApiPayload({
        success: true,
        data: [quote(), { symbol: "BTC" }],
        meta: { lastUpdated: null },
      }),
    ).toThrow("Ticker feed returned invalid market data.");
    expect(() =>
      parseTickerApiPayload({
        success: true,
        data: [quote({ price: "0" })],
        meta: { lastUpdated: null },
      }),
    ).toThrow("Ticker feed returned invalid market data.");
    expect(() => parseTickerApiPayload({ success: false })).toThrow(
      "Ticker feed is unavailable.",
    );
  });
});
