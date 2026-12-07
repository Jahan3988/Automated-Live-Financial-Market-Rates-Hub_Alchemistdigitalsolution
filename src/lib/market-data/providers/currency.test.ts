import { afterEach, describe, expect, it, vi } from "vitest";
import { transformQuotes } from "../transform";
import { currencyProviders } from "./currency";
import {
  normalizeForexPkHtml,
  normalizePakistaniCurrencyRows,
  parsePakistaniMarketTimestamp,
} from "./pakistani-currency";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("international currency reference providers", () => {
  it("normalizes free USD-base data to PKR without presenting it as local bid/ask", async () => {
    const today = new Date().toISOString().slice(0, 10);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          date: today,
          usd: {
            usd: 1,
            pkr: 280,
            eur: 0.8,
            gbp: 0.7,
            sar: 3.75,
            aed: 3.67,
          },
        }),
      ),
    );

    const primary = currencyProviders.find((provider) => provider.id.includes("primary"));
    if (!primary) {
      throw new Error("Missing primary currency reference provider");
    }

    const quotes = await primary.extract();
    const transformed = transformQuotes(
      quotes,
      "currency",
      Date.now(),
      24 * 60 * 60 * 1000,
    );

    expect(transformed.quotes).toHaveLength(5);
    const euro = transformed.quotes.find((quote) => quote.symbol === "EUR/PKR");
    expect(euro).toMatchObject({
      price: 350,
      marketScope: "international",
      sourceStatus: "reference",
    });
    expect(euro?.buyPrice).toBeUndefined();
    expect(euro?.sellPrice).toBeUndefined();
    expect(
      transformed.quotes.every(
        (quote) =>
          quote.marketScope === "international" &&
          quote.buyPrice === undefined &&
          quote.sellPrice === undefined,
      ),
    ).toBe(true);
  });
});

describe("Pakistani currency source adapters", () => {
  it("keeps the restricted Forex.pk source disabled until explicitly permitted", () => {
    const interbank = currencyProviders.find(
      (provider) => provider.id === "pakistani-currency-pakistan_interbank-primary",
    );
    if (!interbank?.isEnabled) {
      throw new Error("Missing Forex.pk interbank primary");
    }

    vi.stubEnv("MARKET_DATA_CURRENCY_FOREXPK_PERMITTED", "false");
    expect(interbank.isEnabled()).toBe(false);
    vi.stubEnv(
      "MARKET_DATA_CURRENCY_PAKISTAN_INTERBANK_PRIMARY_URL",
      "https://www.forex.pk/inter_bank_rates.asp",
    );
    expect(interbank.isEnabled()).toBe(false);
    vi.stubEnv("MARKET_DATA_CURRENCY_FOREXPK_PERMITTED", "true");
    expect(interbank.isEnabled()).toBe(true);
  });

  it("parses Forex.pk Pakistan Standard Time market timestamps as UTC", () => {
    expect(
      parsePakistaniMarketTimestamp("As on Thu, Dec 03 2026, 10:52 PST (GMT+5)"),
    ).toBe("2026-12-03T05:52:00.000Z");
  });

  it("extracts local buy and sell quotations for the exact required currencies", () => {
    const html = `
      <html><body>
        <span>As on Thu, Dec 03 2026, 10:52 PST (GMT+5)</span>
        <table>
          <tr><td>Currency</td><td>Symbol</td><td>Bank Buying TT Clean</td><td>Bank Selling TT &amp; OD</td></tr>
          <tr><td>Euro</td><td><a>EUR</a></td><td>298.90</td><td>299.44</td></tr>
          <tr><td>Saudi Riyal</td><td><a>SAR</a></td><td>73.62</td><td>73.75</td></tr>
          <tr><td>UAE Dirham</td><td><a>AED</a></td><td>75.22</td><td>75.36</td></tr>
          <tr><td>British Pound</td><td><a>GBP</a></td><td>358.38</td><td>359.03</td></tr>
          <tr><td>US Dollar remittance</td><td><a>USD-DD</a></td><td>277.25</td><td>280.15</td></tr>
          <tr><td>US Dollar</td><td><a>USD</a></td><td>276.25</td><td>276.75</td></tr>
        </table>
      </body></html>`;

    const quotes = normalizeForexPkHtml(html, {
      marketScope: "pakistan_interbank",
      role: "primary",
      sourceName: "Forex.pk",
      sourceUrl: "https://www.forex.pk/inter_bank_rates.asp",
      fetchedAt: "2026-12-03T05:53:00.000Z",
    });

    expect(quotes).toHaveLength(5);
    expect(quotes.find((quote) => quote.symbol === "USD/PKR")).toMatchObject({
      price: 276.5,
      buyPrice: 276.25,
      sellPrice: 276.75,
      marketScope: "pakistan_interbank",
      sourceStatus: "primary",
      sourceTimestamp: "2026-12-03T05:52:00.000Z",
    });
    expect(quotes.some((quote) => quote.symbol === "USD-DD/PKR")).toBe(false);
  });

  it("rejects invalid local prices and preserves the configured secondary tier", () => {
    const quotes = normalizePakistaniCurrencyRows({
      rows: [
        { symbol: "USD", buy: 280, sell: 279, sourceTimestamp: "2026-12-03T05:00:00Z" },
        { symbol: "EUR", buy: 300, sell: 301, sourceTimestamp: "2026-12-03T05:00:00Z" },
      ],
      marketScope: "pakistan_open",
      role: "secondary",
      symbolPath: "symbol",
      buyPricePath: "buy",
      sellPricePath: "sell",
      sourceTimestampPath: "sourceTimestamp",
      sourceName: "Configured secondary",
      sourceUrl: "https://rates.example.test/pakistan",
      fetchedAt: "2026-12-03T05:01:00Z",
    });

    expect(quotes).toHaveLength(1);
    expect(quotes[0]).toMatchObject({
      symbol: "EUR/PKR",
      marketScope: "pakistan_open",
      sourceStatus: "secondary",
      buyPrice: 300,
      sellPrice: 301,
    });
  });
});
