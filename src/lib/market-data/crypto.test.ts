import { afterEach, describe, expect, it, vi } from "vitest";
import { transformQuotes } from "./transform";
import {
  BinanceCryptoProvider,
  buildCryptoQuotes,
  CoinGeckoCryptoProvider,
  normalizeBinanceTickers,
  normalizeCoinGeckoPrices,
} from "./providers/crypto";
import type { MarketQuote } from "./types";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function fxQuote(): MarketQuote {
  const timestamp = new Date(Date.now() - 60_000).toISOString();
  return {
    symbol: "USD/PKR",
    category: "currency",
    marketScope: "pakistan_interbank",
    name: "US Dollar / PKR",
    price: 280,
    currency: "PKR",
    unit: "PKR_per_USD",
    sourceName: "Licensed interbank feed",
    sourceStatus: "primary",
    sourceUrl: "https://rates.example.test/interbank",
    sourceTimestamp: timestamp,
    fetchedAt: new Date().toISOString(),
    buyPrice: 279,
    sellPrice: 281,
    pricePkr: 280,
  };
}

function coinGeckoPayload(): Record<string, unknown> {
  const sourceTimestamp = Math.floor((Date.now() - 30_000) / 1000);
  return {
    bitcoin: { usd: 68_000, usd_24h_change: 2, last_updated_at: sourceTimestamp },
    ethereum: { usd: 3_500, usd_24h_change: -1, last_updated_at: sourceTimestamp },
    tether: { usd: 0.9988, usd_24h_change: -0.02, last_updated_at: sourceTimestamp },
  };
}

describe("crypto market data providers", () => {
  it("normalizes CoinGecko prices and preserves the observed USDT/USD quote", () => {
    const quotes = normalizeCoinGeckoPrices(coinGeckoPayload(), {
      sourceUrl: "https://api.coingecko.com/api/v3/simple/price",
      fetchedAt: new Date().toISOString(),
    });

    expect(quotes.map(({ symbol }) => symbol)).toEqual(["BTC", "ETH", "USDT"]);
    expect(quotes.find(({ symbol }) => symbol === "USDT")).toMatchObject({
      price: 0.9988,
      currency: "USD",
      sourceName: "CoinGecko",
      name: "Tether (USDT/USD market observation)",
    });

    const converted = buildCryptoQuotes(quotes, fxQuote());
    expect(converted.find(({ symbol }) => symbol === "USDT")).toMatchObject({
      price: 0.9988,
      pricePkr: 279.664,
      conversionSourceUrl: "https://rates.example.test/interbank",
    });
  });

  it("normalizes Binance direct-USD tickers and ignores non-USD pairs", () => {
    const sourceTimestamp = Date.now() - 30_000;
    const quotes = normalizeBinanceTickers(
      [
        {
          symbol: "BTCUSD",
          openPrice: "100",
          lastPrice: "110",
          priceChange: "10",
          priceChangePercent: "10",
          closeTime: sourceTimestamp,
        },
        {
          symbol: "ETHUSD",
          openPrice: "2000",
          lastPrice: "2100",
          priceChange: "100",
          priceChangePercent: "5",
          closeTime: sourceTimestamp,
        },
        {
          symbol: "USDTUSD",
          openPrice: "0.998",
          lastPrice: "0.999",
          priceChange: "0.001",
          priceChangePercent: ((0.999 - 0.998) / 0.998) * 100,
          closeTime: sourceTimestamp,
        },
        {
          symbol: "BTCUSDT",
          openPrice: "100",
          lastPrice: "110",
          priceChange: "10",
          priceChangePercent: "10",
          closeTime: sourceTimestamp,
        },
      ],
      {
        sourceUrl: "https://api.binance.com/api/v3/ticker/24hr",
        fetchedAt: new Date().toISOString(),
      },
    );

    expect(quotes.map(({ symbol }) => symbol)).toEqual(["BTC", "ETH", "USDT"]);
    expect(quotes.find(({ symbol }) => symbol === "USDT")).toMatchObject({
      price: 0.999,
      sourceName: "Binance Spot USD market",
      sourceStatus: "secondary",
    });
  });

  it("rejects PKR conversions based on stale interbank quotes", () => {
    const quotes = normalizeCoinGeckoPrices(coinGeckoPayload(), {
      sourceUrl: "https://api.coingecko.com/api/v3/simple/price",
      fetchedAt: new Date().toISOString(),
    });
    const staleFx = {
      ...fxQuote(),
      sourceTimestamp: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString(),
    };

    const transformed = transformQuotes(
      buildCryptoQuotes(quotes, staleFx),
      "crypto",
      Date.now(),
      5 * 60 * 1000,
    );

    expect(transformed.quotes).toHaveLength(0);
    expect(transformed.rejected.every((reason) => reason.includes("PKR conversion"))).toBe(
      true,
    );
  });

  it("requests CoinGecko USD observations and converts using a fresh interbank quote", async () => {
    vi.stubEnv("COINGECKO_API_KEY", "demo-key");
    vi.stubEnv(
      "MARKET_DATA_CURRENCY_PAKISTAN_INTERBANK_PRIMARY_URL",
      "https://rates.example.test/interbank",
    );
    vi.stubEnv(
      "MARKET_DATA_CURRENCY_PAKISTAN_INTERBANK_PRIMARY_SOURCE_NAME",
      "Licensed interbank feed",
    );
    vi.stubEnv("MARKET_DATA_ALLOWED_HOSTS", "rates.example.test");
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.hostname === "api.coingecko.com") {
        expect(url.searchParams.get("vs_currencies")).toBe("usd");
        expect(url.searchParams.get("vs_currencies")).not.toContain("pkr");
        expect(new Headers(init?.headers).get("x-cg-demo-api-key")).toBe("demo-key");
        return Response.json(coinGeckoPayload());
      }

      return Response.json({
        data: [
          {
            symbol: "USD",
            buy: 279,
            sell: 281,
            sourceTimestamp: new Date(Date.now() - 60_000).toISOString(),
          },
        ],
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const quotes = await new CoinGeckoCryptoProvider().extract();
    const tether = quotes.find(
      (quote): quote is MarketQuote =>
        typeof quote === "object" &&
        quote !== null &&
        "symbol" in quote &&
        quote.symbol === "USDT",
    );

    expect(tether).toMatchObject({
      price: 0.9988,
      pricePkr: 279.664,
      sourceName: expect.stringContaining("Licensed interbank feed"),
      conversionSourceUrl: "https://rates.example.test/interbank",
    });
    expect(tether?.sourceUrl).not.toContain("demo-key");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps USD prices with null PKR when no permitted fresh interbank source exists", async () => {
    vi.stubEnv("MARKET_DATA_CURRENCY_FOREXPK_PERMITTED", "false");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(coinGeckoPayload())),
    );

    const quotes = await new CoinGeckoCryptoProvider().extract();
    const transformed = transformQuotes(quotes, "crypto", Date.now(), 5 * 60 * 1000);

    expect(transformed.quotes).toHaveLength(3);
    expect(transformed.quotes.every((quote) => quote.pricePkr === null)).toBe(true);
    expect(transformed.quotes.every((quote) => quote.currency === "USD")).toBe(true);
  });

  it("fetches Binance secondary ticker observations without manufacturing PKR", async () => {
    vi.stubEnv("MARKET_DATA_CURRENCY_FOREXPK_PERMITTED", "false");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const sourceTimestamp = Date.now() - 30_000;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      expect(url.hostname).toBe("api.binance.com");
      expect(url.searchParams.get("symbols")).toBe('["BTCUSD","ETHUSD","USDTUSD"]');
      return Response.json([
        {
          symbol: "BTCUSD",
          openPrice: "100",
          lastPrice: "110",
          priceChange: "10",
          priceChangePercent: "10",
          closeTime: sourceTimestamp,
        },
        {
          symbol: "ETHUSD",
          openPrice: "2000",
          lastPrice: "2100",
          priceChange: "100",
          priceChangePercent: "5",
          closeTime: sourceTimestamp,
        },
        {
          symbol: "USDTUSD",
          openPrice: "0.998",
          lastPrice: "0.999",
          priceChange: "0.001",
          priceChangePercent: ((0.999 - 0.998) / 0.998) * 100,
          closeTime: sourceTimestamp,
        },
      ]);
    });
    vi.stubGlobal("fetch", fetchMock);

    const quotes = await new BinanceCryptoProvider().extract();
    const transformed = transformQuotes(quotes, "crypto", Date.now(), 5 * 60 * 1000);

    expect(transformed.quotes).toHaveLength(3);
    expect(transformed.quotes.find((quote) => quote.symbol === "USDT")).toMatchObject({
      price: 0.999,
      pricePkr: null,
      sourceStatus: "secondary",
    });
  });
});
