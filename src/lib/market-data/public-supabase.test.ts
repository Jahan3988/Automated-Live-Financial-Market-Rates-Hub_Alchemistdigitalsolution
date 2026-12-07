import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  client: { from: vi.fn() },
  calls: [] as Array<[string, ...unknown[]]>,
  rows: [] as unknown[],
  error: null as { message: string } | null,
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: vi.fn(() => mocks.client),
}));

import {
  fetchHistoryRows,
  fetchRecentScraperLogs,
  HistoryResponseLimitError,
} from "./public-supabase";

const historyRow = {
  id: 44,
  rate_id: "rate-uuid",
  price: "68000",
  price_usd: "68000",
  price_pkr: "19040000",
  currency: "USD",
  unit: "USD_per_coin",
  change_value: "1200",
  change_percent: "1.79",
  previous_close: null,
  market_status: null,
  source_name: "Mock provider",
  source_url: "https://rates.example.test/btc",
  source_status: "primary",
  source_timestamp: "2026-12-05T00:00:00.000Z",
  fetched_at: "2026-12-05T00:00:05.000Z",
  recorded_at: "2026-12-05T00:00:05.000Z",
  is_estimate: false,
  data_status: "live",
  fallback_used: false,
};

function queryBuilder() {
  const chain = {
    select: vi.fn((...args: unknown[]) => {
      mocks.calls.push(["select", ...args]);
      return chain;
    }),
    in: vi.fn((...args: unknown[]) => {
      mocks.calls.push(["in", ...args]);
      return chain;
    }),
    gte: vi.fn((...args: unknown[]) => {
      mocks.calls.push(["gte", ...args]);
      return chain;
    }),
    order: vi.fn((...args: unknown[]) => {
      mocks.calls.push(["order", ...args]);
      return chain;
    }),
    like: vi.fn((...args: unknown[]) => {
      mocks.calls.push(["like", ...args]);
      return chain;
    }),
    limit: vi.fn((...args: unknown[]) => {
      mocks.calls.push(["limit", ...args]);
      return chain;
    }),
    range: vi.fn((...args: unknown[]) => {
      mocks.calls.push(["range", ...args]);
      return chain;
    }),
    then: (resolve: (value: { data: unknown[]; error: typeof mocks.error }) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve({ data: mocks.rows, error: mocks.error }).then(resolve, reject),
  };
  return chain;
}

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  mocks.calls = [];
  mocks.rows = [];
  mocks.error = null;
});

describe("Supabase historical data retrieval", () => {
  it("requests only actual live/estimated points in the selected window and preserves provenance", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "unit-test-publishable-key");
    mocks.rows = [historyRow];
    mocks.client.from.mockReturnValue(queryBuilder());
    const since = "2026-11-28T00:00:00.000Z";

    const rows = await fetchHistoryRows(["rate-uuid"], since);

    expect(rows).toEqual([historyRow]);
    expect(mocks.client.from).toHaveBeenCalledWith("rate_history");
    expect(mocks.calls).toContainEqual(["in", "rate_id", ["rate-uuid"]]);
    expect(mocks.calls).toContainEqual(["gte", "recorded_at", since]);
    expect(mocks.calls).toContainEqual(["in", "data_status", ["live", "estimated"]]);
    expect(mocks.calls).toContainEqual(["order", "recorded_at", { ascending: true }]);
    expect(mocks.calls).toContainEqual(["range", 0, 999]);
    expect(rows[0]).toMatchObject({
      source_name: "Mock provider",
      source_timestamp: "2026-12-05T00:00:00.000Z",
      fetched_at: "2026-12-05T00:00:05.000Z",
      recorded_at: "2026-12-05T00:00:05.000Z",
    });

  });

  it("reads only the redacted scraper-health fields with the server admin client", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "unit-test-service-role");
    mocks.rows = [{
      job_name: "market-data:gold",
      status: "success",
      records_updated: 4,
      execution_ms: 120,
      ran_at: "2026-12-05T00:00:05.000Z",
    }];
    mocks.client.from.mockReturnValue(queryBuilder());

    const rows = await fetchRecentScraperLogs();

    expect(rows).toEqual(mocks.rows);
    expect(mocks.client.from).toHaveBeenCalledWith("scraper_logs");
    expect(mocks.calls).toContainEqual([
      "select",
      "job_name,status,records_updated,execution_ms,ran_at",
    ]);
    expect(mocks.calls).toContainEqual(["like", "job_name", "market-data:%"]);
    expect(mocks.calls).toContainEqual(["limit", 100]);
  });

  it("reports Supabase errors instead of returning success-shaped empty history", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "unit-test-publishable-key");
    mocks.client.from.mockReturnValue(queryBuilder());
    mocks.error = { message: "permission denied" };

    await expect(fetchHistoryRows(["rate-uuid"], "2026-11-28T00:00:00.000Z"))
      .rejects.toThrow("Rate-history query failed: permission denied");
  });

  it("rejects malformed rows and protects the history response-size limit", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "unit-test-publishable-key");
    mocks.client.from.mockReturnValue(queryBuilder());
    mocks.rows = [null];
    await expect(fetchHistoryRows(["rate-uuid"], "2026-11-28T00:00:00.000Z"))
      .rejects.toThrow("Rate-history query returned an invalid row");

    mocks.rows = Array.from({ length: 1000 }, (_, index) => ({ id: index }));
    mocks.client.from.mockImplementation(() => {
      const query = queryBuilder();
      query.range.mockImplementation((...args: unknown[]) => {
        mocks.calls.push(["range", ...args]);
        mocks.rows =
          args[0] === 0
            ? Array.from({ length: 1000 }, (_, index) => ({ id: index }))
            : Array.from({ length: 1000 }, (_, index) => ({ id: index + 1000 }));
        return query;
      });
      return query;
    });
    await expect(fetchHistoryRows(["rate-uuid"], "2026-11-28T00:00:00.000Z"))
      .rejects.toBeInstanceOf(HistoryResponseLimitError);
  });
});
