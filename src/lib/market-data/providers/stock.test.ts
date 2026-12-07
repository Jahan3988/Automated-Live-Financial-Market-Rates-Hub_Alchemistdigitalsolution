import { afterEach, describe, expect, it, vi } from "vitest";
import { maxAgeForCategory, transformQuotes } from "../transform";
import {
  ConfiguredKse100Provider,
  UnverifiedPsxDpsProvider,
} from "./stock";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function configureStockSource(): void {
  vi.stubEnv("MARKET_DATA_STOCK_PRIMARY_URL", "https://prices.example.test/kse100");
  vi.stubEnv("MARKET_DATA_STOCK_PRIMARY_SOURCE_NAME", "Licensed index feed");
  vi.stubEnv("MARKET_DATA_STOCK_PRIMARY_MARKET_SCOPE", "pakistan_national");
  vi.stubEnv("MARKET_DATA_STOCK_PRIMARY_CURRENCY", "XXX");
  vi.stubEnv("MARKET_DATA_STOCK_PRIMARY_UNIT", "index_points");
  vi.stubEnv("MARKET_DATA_STOCK_PRIMARY_FORMAT", "json");
  vi.stubEnv("MARKET_DATA_ALLOWED_HOSTS", "prices.example.test");
}

function sourceRecord(overrides: Record<string, unknown> = {}) {
  return {
    symbol: "KSE 100",
    price: 118_000.25,
    previousClose: 117_800,
    marketStatus: "Market Open",
    sourceTimestamp: new Date(Date.now() - 30_000).toISOString(),
    ...overrides,
  };
}

describe("KSE-100 provider adapter", () => {
  it("normalizes the index, derives daily changes from observed closes, and retains attribution", async () => {
    configureStockSource();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ data: [sourceRecord()] })),
    );

    const quotes = await new ConfiguredKse100Provider("primary").extract();
    const result = transformQuotes(
      quotes,
      "stock",
      Date.now(),
      maxAgeForCategory("stock"),
    );

    expect(result.rejected).toEqual([]);
    expect(result.quotes).toHaveLength(1);
    expect(result.quotes[0]).toMatchObject({
      symbol: "KSE-100",
      category: "stock",
      marketScope: "pakistan_national",
      price: 118_000.25,
      previousClose: 117_800,
      changeValue: 200.25,
      changePercent: (200.25 / 117_800) * 100,
      marketStatus: "open",
      currency: "XXX",
      unit: "index_points",
      sourceName: "Licensed index feed",
      sourceStatus: "primary",
    });
  });

  it("rejects incomplete or internally inconsistent source values", async () => {
    configureStockSource();
    vi.stubEnv("MARKET_DATA_STOCK_PRIMARY_CHANGE_VALUE_PATH", "changeValue");
    vi.stubEnv("MARKET_DATA_STOCK_PRIMARY_CHANGE_PERCENT_PATH", "changePercent");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          data: [
            sourceRecord({
              changeValue: 300,
              changePercent: 0.1,
            }),
            sourceRecord({
              marketStatus: "not a recognized state",
            }),
          ],
        }),
      ),
    );

    const quotes = await new ConfiguredKse100Provider("primary").extract();
    const result = transformQuotes(
      quotes,
      "stock",
      Date.now(),
      maxAgeForCategory("stock"),
    );

    expect(result.quotes).toHaveLength(0);
    expect(result.rejected.some((reason) => reason.includes("inconsistent KSE-100"))).toBe(
      true,
    );
    expect(result.rejected.some((reason) => reason.includes("missing valid KSE-100"))).toBe(
      true,
    );
  });

  it("does not request unverified PSX endpoints and reports the access limitation", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(new UnverifiedPsxDpsProvider().extract()).rejects.toThrow(
      "homepage and robots.txt failed with HTTP 462",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
