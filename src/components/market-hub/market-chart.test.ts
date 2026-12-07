import { describe, expect, it } from "vitest";
import {
  downsampleChartPoints,
  filterHistoryPoints,
  getHistoryPointValue,
  type ChartDatum,
} from "./market-chart";
import type { HistoryPoint } from "./types";

const now = Date.parse("2026-12-04T00:00:00.000Z");

function historyPoint(recordedAt: string): HistoryPoint {
  return {
    recordedAt,
    price: "100",
    priceUsd: "100",
    pricePkr: null,
    currency: "USD",
    unit: "USD_per_coin",
    source: {
      name: "Test provider",
      url: null,
      status: "primary",
      timestamp: recordedAt,
    },
    fetchedAt: recordedAt,
    status: {
      data: "live",
      isEstimate: false,
      fallbackUsed: false,
    },
  };
}

function chartPoint(index: number, amount: number | null): ChartDatum {
  const point = historyPoint(new Date(now + index * 60_000).toISOString());
  return {
    timestamp: point.recordedAt,
    amount,
    source: point.source,
    status: point.status,
  };
}

describe("filterHistoryPoints", () => {
  it("limits the 24-hour chart to valid observations inside the rolling window", () => {
    const points = [
      historyPoint("2026-12-02T23:59:59.999Z"),
      historyPoint("2026-12-03T00:00:00.000Z"),
      historyPoint("2026-12-03T23:59:00.000Z"),
      historyPoint("2026-12-04T00:00:00.001Z"),
      historyPoint("not-a-timestamp"),
    ];

    expect(
      filterHistoryPoints(points, "24h", now).map((point) => point.recordedAt),
    ).toEqual([
      "2026-12-03T00:00:00.000Z",
      "2026-12-03T23:59:00.000Z",
    ]);
  });

  it("leaves the API's 7-day and 30-day result windows intact", () => {
    const points = [historyPoint("2026-12-01T00:00:00.000Z")];

    expect(filterHistoryPoints(points, 7, now)).toBe(points);
    expect(filterHistoryPoints(points, 30, now)).toBe(points);
  });
});

describe("downsampleChartPoints", () => {
  it("limits dense charts while keeping extrema and real source observations", () => {
    const points = Array.from({ length: 1_000 }, (_, index) =>
      chartPoint(index, index === 477 ? 100_000 : 100 + (index % 17)),
    );
    const sampled = downsampleChartPoints(points, 32);

    expect(sampled.length).toBeLessThanOrEqual(32);
    expect(sampled[0]).toBe(points[0]);
    expect(sampled[sampled.length - 1]).toBe(points[points.length - 1]);
    expect(sampled).toContain(points[477]);
    expect(sampled.every((point) => points.includes(point))).toBe(true);
  });

  it("retains actual missing-value markers as chart gaps", () => {
    const points = Array.from({ length: 40 }, (_, index) =>
      chartPoint(index, index >= 15 && index <= 18 ? null : index),
    );
    const sampled = downsampleChartPoints(points, 10);

    expect(sampled).toContain(points[15]);
    expect(sampled.some((point) => point.amount === null)).toBe(true);
    expect(sampled.every((point) => points.includes(point))).toBe(true);
  });
});

describe("getHistoryPointValue", () => {
  it("uses only the explicitly stored currency field for crypto chart modes", () => {
    const usdOnly = historyPoint("2026-12-03T00:00:00.000Z");
    const pkrOnly = {
      ...usdOnly,
      price: "27500",
      priceUsd: null,
      pricePkr: "27500",
      currency: "PKR",
    };

    expect(getHistoryPointValue(usdOnly, "USD")).toBe(100);
    expect(getHistoryPointValue(usdOnly, "PKR")).toBeNull();
    expect(getHistoryPointValue(pkrOnly, "PKR")).toBe(27_500);
    expect(getHistoryPointValue(pkrOnly, "USD")).toBeNull();
  });
});
