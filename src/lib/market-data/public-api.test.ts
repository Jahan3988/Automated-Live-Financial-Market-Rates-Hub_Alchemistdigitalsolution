import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  fetchLatestRateRows: vi.fn(),
  fetchRateIdentities: vi.fn(),
  fetchHistoryRows: vi.fn(),
  fetchRecentScraperLogs: vi.fn(),
}));

vi.mock("@/lib/market-data/public-supabase", () => ({
  ...mocks,
  HistoryResponseLimitError: class HistoryResponseLimitError extends Error {},
}));

import {
  GET as getAllRates,
  OPTIONS as optionsAllRates,
} from "../../app/api/rates/all/route";
import { GET as getCategoryRates } from "../../app/api/rates/[category]/route";
import { GET as getHistory } from "../../app/api/rates/history/[symbol]/route";
import { GET as getTicker } from "../../app/api/ticker/route";
import { GET as getScraperHealth } from "../../app/api/health/scrapers/route";

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

const fetchedAt = new Date().toISOString();
const rateId = "aaaaaaaa-aaaa-0aaa-0aaa-aaaaaaaaaaaa";

function latestRateRow() {
  return {
    id: rateId,
    category: "gold",
    market_scope: "sarafa",
    symbol: "XAU-PKR-24K-TOLA",
    name: "24K Gold per Tola",
    purity_karat: "24",
    unit: "PKR_per_tola",
    buy_price: "450000",
    sell_price: "455000",
    price: "452500",
    currency: "PKR",
    price_usd: null,
    price_pkr: "452500",
    change_value: "2500",
    change_percent: "0.55",
    previous_close: null,
    market_status: null,
    source_name: "Sarafa feed",
    source_url: "https://rates.example.test/gold",
    source_status: "primary",
    source_timestamp: fetchedAt,
    fetched_at: fetchedAt,
    updated_at: fetchedAt,
    is_stale: false,
    is_estimate: false,
    data_status: "live",
    fallback_used: false,
  };
}

function authorizedRequest(url: string): Request {
  return new Request(`https://hub.example.test${url}`, {
    headers: { origin: "https://client.example.test" },
  });
}

describe("public market-data API", () => {
  it("returns latest rates in a consistent envelope with provenance and CORS", async () => {
    vi.stubEnv("MARKET_DATA_CORS_ORIGINS", "");
    mocks.fetchLatestRateRows.mockResolvedValue([latestRateRow()]);

    const response = await getAllRates(authorizedRequest("/api/rates/all"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(response.headers.get("cache-control")).toContain("s-maxage=15");
    expect(body).toMatchObject({
      success: true,
      data: [
        {
          symbol: "XAU-PKR-24K-TOLA",
          price: "452500",
          source: { name: "Sarafa feed", status: "primary" },
          fetchedAt,
          status: { isStale: false, fallbackUsed: false },
        },
      ],
      meta: { lastUpdated: fetchedAt, count: 1 },
    });
  });

  it("rejects duplicated or unsupported rate query parameters", async () => {
    const duplicate = await getAllRates(
      authorizedRequest("/api/rates/all?category=gold&category=silver"),
    );
    const unknown = await getCategoryRates(
      authorizedRequest("/api/rates/gold?region=local"),
      { params: Promise.resolve({ category: "gold" }) },
    );

    expect(duplicate.status).toBe(400);
    expect(unknown.status).toBe(400);
    expect(mocks.fetchLatestRateRows).not.toHaveBeenCalled();
  });

  it("marks expired quotes stale and excludes them when stale data is disabled", async () => {
    const expiredAt = new Date(Date.now() - 31 * 60 * 1000).toISOString();
    mocks.fetchLatestRateRows.mockResolvedValue([
      { ...latestRateRow(), source_timestamp: expiredAt, fetched_at: expiredAt },
    ]);

    const includeStale = await getAllRates(
      authorizedRequest("/api/rates/all?include_stale=true"),
    );
    const includedBody = await includeStale.json();
    expect(includedBody.data[0].status).toMatchObject({
      data: "stale",
      isStale: true,
    });

    const freshOnly = await getAllRates(
      authorizedRequest("/api/rates/all?include_stale=false"),
    );
    const freshBody = await freshOnly.json();
    expect(freshBody.data).toEqual([]);
    expect(freshBody.meta.count).toBe(0);
  });

  it("returns 404 for unsupported category paths", async () => {
    const response = await getCategoryRates(
      authorizedRequest("/api/rates/forex"),
      { params: Promise.resolve({ category: "forex" }) },
    );

    expect(response.status).toBe(404);
    expect(mocks.fetchLatestRateRows).not.toHaveBeenCalled();
  });

  it("validates 7/30-day history and includes source/fallback metadata", async () => {
    vi.stubEnv("MARKET_DATA_CORS_ORIGINS", "https://client.example.test");
    mocks.fetchRateIdentities.mockResolvedValue([
      {
        id: rateId,
        category: "gold",
        market_scope: "sarafa",
        symbol: "XAU-PKR-24K-TOLA",
        name: "24K Gold per Tola",
        unit: "PKR_per_tola",
        currency: "PKR",
        is_stale: false,
        is_estimate: false,
        data_status: "live",
        fallback_used: true,
        source_timestamp: fetchedAt,
        fetched_at: fetchedAt,
      },
    ]);
    mocks.fetchHistoryRows.mockResolvedValue([
      {
        rate_id: rateId,
        price: "452500",
        price_usd: null,
        price_pkr: "452500",
        currency: "PKR",
        unit: "PKR_per_tola",
        change_value: "2500",
        change_percent: "0.55",
        previous_close: null,
        market_status: null,
        source_name: "Secondary Sarafa feed",
        source_url: "https://rates.example.test/gold",
        source_status: "secondary",
        source_timestamp: fetchedAt,
        fetched_at: fetchedAt,
        recorded_at: fetchedAt,
        is_estimate: false,
        data_status: "live",
        fallback_used: true,
      },
    ]);

    const response = await getHistory(
      authorizedRequest("/api/rates/history/XAU-PKR-24K-TOLA?days=30"),
      { params: Promise.resolve({ symbol: "XAU-PKR-24K-TOLA" }) },
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe(
      "https://client.example.test",
    );
    expect(body).toMatchObject({
      success: true,
      data: {
        days: 30,
        series: [
          {
            points: [
              {
                source: { name: "Secondary Sarafa feed", status: "secondary" },
                status: { fallbackUsed: true },
              },
            ],
          },
        ],
      },
      meta: { lastUpdated: fetchedAt, count: 1 },
    });

    const invalidDays = await getHistory(
      authorizedRequest("/api/rates/history/BTC?days=14"),
      { params: Promise.resolve({ symbol: "BTC" }) },
    );
    expect(invalidDays.status).toBe(400);
  });

  it("returns a compact ticker and excludes internal scraper error details", async () => {
    mocks.fetchLatestRateRows.mockResolvedValue([latestRateRow()]);
    mocks.fetchRecentScraperLogs.mockResolvedValue([
      {
        job_name: "market-data:gold",
        status: "fallback_used",
        records_updated: 10,
        execution_ms: 1234,
        ran_at: fetchedAt,
      },
    ]);

    const tickerResponse = await getTicker(authorizedRequest("/api/ticker"));
    const ticker = await tickerResponse.json();
    expect(ticker.data[0]).toMatchObject({
      symbol: "XAU-PKR-24K-TOLA",
      price: "452500",
      status: { isStale: false, fallbackUsed: false },
    });
    expect(ticker.data[0]).not.toHaveProperty("buyPrice");

    const healthResponse = await getScraperHealth(
      authorizedRequest("/api/health/scrapers"),
    );
    const health = await healthResponse.json();
    expect(health.data.categories[0]).toMatchObject({
      category: "gold",
      status: "fallback_used",
      recordsUpdated: 10,
      executionMs: 1234,
    });
    expect(JSON.stringify(health)).not.toContain("error_message");
  });

  it("marks expired ticker quotes stale based on their category freshness limit", async () => {
    const expiredAt = new Date(Date.now() - 6 * 60 * 1000).toISOString();
    mocks.fetchLatestRateRows.mockResolvedValue([
      {
        ...latestRateRow(),
        category: "crypto",
        market_scope: "international",
        symbol: "BTC",
        unit: "USD_per_coin",
        currency: "USD",
        source_timestamp: expiredAt,
        fetched_at: expiredAt,
      },
    ]);

    const response = await getTicker(authorizedRequest("/api/ticker"));
    const body = await response.json();

    expect(body.data[0].status).toMatchObject({
      data: "stale",
      isStale: true,
    });
  });

  it("reports failed scraper jobs even if other categories have no run yet", async () => {
    mocks.fetchRecentScraperLogs.mockResolvedValue([
      {
        job_name: "market-data:crypto",
        status: "failed",
        records_updated: 0,
        execution_ms: 900,
        ran_at: fetchedAt,
      },
    ]);

    const response = await getScraperHealth(
      authorizedRequest("/api/health/scrapers"),
    );
    const body = await response.json();

    expect(body.data.status).toBe("failed");
  });

  it("supports preflight without exposing credentialed CORS", () => {
    const response = optionsAllRates(
      new Request("https://hub.example.test/api/rates/all", {
        method: "OPTIONS",
        headers: { origin: "https://client.example.test" },
      }),
    );

    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-methods")).toBe("GET, OPTIONS");
    expect(response.headers.get("access-control-allow-credentials")).toBeNull();
  });
});
