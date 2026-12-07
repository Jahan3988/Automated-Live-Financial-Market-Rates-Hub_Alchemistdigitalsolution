import { afterEach, describe, expect, it, vi } from "vitest";
import { transformQuotes } from "../transform";
import { normalizePsoFuelPrices } from "./petroleum/pso";

const fetchedAt = "2026-12-03T06:00:00.000Z";
const schedule = `
  <div class="tabsContainer">
    <ul class="tabSec">
      <li>
        <div class="accordList">
          <ul>
            <li>
              <a class="uk-accordion-title">Effective From: December 03, 2026</a>
              <div class="uk-accordion-content">
                <table><tbody>
                  <tr><td>PREMIER EURO 5</td><td>Rs.312/Ltr</td></tr>
                  <tr><td>HI-CETANE DIESEL EURO 5</td><td>Rs.340/Ltr</td></tr>
                  <tr><td>LDO</td><td>Rs.207.27/Ltr</td></tr>
                  <tr><td>SKO</td><td>Rs.257.67/Ltr</td></tr>
                </tbody></table>
              </div>
            </li>
          </ul>
        </div>
      </li>
    </ul>
  </div>`;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("PSO petroleum provider", () => {
  it("normalizes the latest dated PSO schedule without relabeling it as a government quote", () => {
    const quotes = normalizePsoFuelPrices(schedule, fetchedAt);
    const transformed = transformQuotes(
      quotes,
      "petroleum",
      Date.parse(fetchedAt),
      30 * 24 * 60 * 60 * 1000,
    );

    expect(transformed.rejected).toEqual([]);
    expect(transformed.quotes).toHaveLength(4);
    expect(transformed.quotes.map(({ symbol, price }) => [symbol, price])).toEqual([
      ["PETROL_SUPER", 312],
      ["HIGH_SPEED_DIESEL", 340],
      ["LIGHT_DIESEL_OIL", 207.27],
      ["KEROSENE_OIL", 257.67],
    ]);
    expect(transformed.quotes[0]).toMatchObject({
      marketScope: "pakistan_national",
      unit: "PKR_per_liter",
      sourceStatus: "primary",
      sourceName:
        "PSO-published fuel-price schedule (not a Government of Pakistan notification)",
      sourceTimestamp: "2026-12-02T19:00:00.000Z",
      fetchedAt,
      isEstimate: false,
    });
    expect(transformed.quotes[0]?.name).toContain("published product price");
  });

  it("does not invent missing products or accept an undated schedule", () => {
    const incomplete = schedule.replace(
      /<tr><td>SKO<\/td><td>Rs\.257\.67\/Ltr<\/td><\/tr>/,
      "",
    );
    expect(normalizePsoFuelPrices(incomplete, fetchedAt)).toHaveLength(3);

    expect(() =>
      normalizePsoFuelPrices(schedule.replace("December 03, 2026", "Unknown"), fetchedAt),
    ).toThrow("no valid effective date");
  });

  it("rejects zero, malformed, and duplicate product prices", () => {
    expect(() =>
      normalizePsoFuelPrices(schedule.replace("Rs.312/Ltr", "Rs.0/Ltr"), fetchedAt),
    ).toThrow("invalid PETROL_SUPER price");
    expect(() =>
      normalizePsoFuelPrices(
        schedule.replace("Rs.312/Ltr", "price unavailable"),
        fetchedAt,
      ),
    ).toThrow("invalid PETROL_SUPER price");
    expect(() =>
      normalizePsoFuelPrices(
        schedule.replace(
          "</tbody>",
          "<tr><td>SKO</td><td>Rs.258/Ltr</td></tr></tbody>",
        ),
        fetchedAt,
      ),
    ).toThrow("duplicate KEROSENE_OIL rows");
  });

  it("rejects petroleum quotes outside the national PKR-per-liter feed contract", () => {
    const quotes = normalizePsoFuelPrices(schedule, fetchedAt);
    const result = transformQuotes(
      [
        {
          ...quotes[0],
          marketScope: "pakistan_open",
        },
        {
          ...quotes[1],
          isEstimate: true,
        },
      ],
      "petroleum",
      Date.parse(fetchedAt),
      30 * 24 * 60 * 60 * 1000,
    );

    expect(result.quotes).toHaveLength(0);
    expect(result.rejected).toHaveLength(2);
    expect(result.rejected[0]).toContain("valid petroleum quote");
  });

  it("rejects an old effective date even when the page was fetched recently", () => {
    const oldSchedule = schedule.replace("December 03, 2026", "November 01, 2026");
    const quotes = normalizePsoFuelPrices(oldSchedule, fetchedAt);
    const result = transformQuotes(
      quotes,
      "petroleum",
      Date.parse(fetchedAt),
      30 * 24 * 60 * 60 * 1000,
    );

    expect(result.quotes).toHaveLength(0);
    expect(result.rejected[0]).toContain("stale");
  });
});
