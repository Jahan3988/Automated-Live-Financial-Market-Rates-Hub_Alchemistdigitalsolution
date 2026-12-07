import { logEvent } from "../../logger";
import { assertAllowedSourceUrl, fetchSourceJson } from "../../http";
import { maxAgeForCategory, transformQuotes } from "../../transform";
import type { MarketDataProvider, MarketQuote, ProviderRole } from "../../types";
import { PakistaniCurrencyProvider } from "../pakistani-currency";
import {
  isJsonRecord,
  publicSourceUrl,
  toIsoTimestamp,
  toNumber,
} from "../common";

const assets = [
  { id: "bitcoin", symbol: "BTC", name: "Bitcoin", binanceSymbol: "BTCUSD", maxUsd: 10_000_000 },
  { id: "ethereum", symbol: "ETH", name: "Ethereum", binanceSymbol: "ETHUSD", maxUsd: 1_000_000 },
  { id: "tether", symbol: "USDT", name: "Tether", binanceSymbol: "USDTUSD", maxUsd: 10 },
] as const;

const assetByBinanceSymbol = new Map<string, (typeof assets)[number]>(
  assets.map((asset) => [asset.binanceSymbol, asset]),
);

function roundPrice(price: number): number {
  return Number(price.toFixed(10));
}

function validPrice(assetSymbol: string, price: number): boolean {
  const asset = assets.find(({ symbol }) => symbol === assetSymbol);
  return Boolean(asset && Number.isFinite(price) && price > 0 && price <= asset.maxUsd);
}

function quoteFromSource(input: {
  assetSymbol: string;
  name: string;
  priceUsd: number;
  changeValue: number;
  changePercent: number;
  sourceName: string;
  sourceUrl: string;
  sourceTimestamp: string;
  fetchedAt: string;
  role: ProviderRole;
}): MarketQuote {
  return {
    symbol: input.assetSymbol,
    category: "crypto",
    marketScope: "international",
    name: input.name,
    price: input.priceUsd,
    currency: "USD",
    unit: "USD_per_coin",
    sourceName: input.sourceName,
    sourceStatus: input.role,
    sourceUrl: input.sourceUrl,
    sourceTimestamp: input.sourceTimestamp,
    fetchedAt: input.fetchedAt,
    priceUsd: input.priceUsd,
    changeValue: input.changeValue,
    changePercent: input.changePercent,
  };
}

export function normalizeCoinGeckoPrices(
  payload: unknown,
  input: { sourceUrl: string; fetchedAt: string },
): MarketQuote[] {
  if (!isJsonRecord(payload)) {
    throw new Error("CoinGecko returned an invalid response");
  }

  return assets.flatMap((asset) => {
    const row = payload[asset.id];
    if (!isJsonRecord(row)) {
      return [];
    }

    const priceUsd = toNumber(row.usd);
    const changePercent = toNumber(row.usd_24h_change);
    const sourceTimestamp = toIsoTimestamp(row.last_updated_at);
    if (
      priceUsd === null ||
      !validPrice(asset.symbol, priceUsd) ||
      changePercent === null ||
      changePercent <= -100 ||
      sourceTimestamp === null
    ) {
      return [];
    }

    const changeValue = (priceUsd * changePercent) / (100 + changePercent);
    if (!Number.isFinite(changeValue)) {
      return [];
    }

    return [
      quoteFromSource({
        assetSymbol: asset.symbol,
        name:
          asset.symbol === "USDT"
            ? "Tether (USDT/USD market observation)"
            : asset.name,
        priceUsd,
        changeValue: roundPrice(changeValue),
        changePercent,
        sourceName: "CoinGecko",
        sourceUrl: input.sourceUrl,
        sourceTimestamp,
        fetchedAt: input.fetchedAt,
        role: "primary",
      }),
    ];
  });
}

export function normalizeBinanceTickers(
  payload: unknown,
  input: { sourceUrl: string; fetchedAt: string },
): MarketQuote[] {
  if (!Array.isArray(payload)) {
    throw new Error("Binance returned an invalid 24-hour ticker response");
  }

  return payload.flatMap((value) => {
    if (!isJsonRecord(value) || typeof value.symbol !== "string") {
      return [];
    }
    const asset = assetByBinanceSymbol.get(value.symbol);
    if (!asset) {
      return [];
    }

    const priceUsd = toNumber(value.lastPrice);
    const changeValue = toNumber(value.priceChange);
    const changePercent = toNumber(value.priceChangePercent);
    const openPrice = toNumber(value.openPrice);
    const sourceTimestamp = toIsoTimestamp(value.closeTime);
    if (
      priceUsd === null ||
      !validPrice(asset.symbol, priceUsd) ||
      changeValue === null ||
      changePercent === null ||
      changePercent <= -100 ||
      openPrice === null ||
      openPrice <= 0 ||
      sourceTimestamp === null
    ) {
      return [];
    }

    const calculatedChange = priceUsd - openPrice;
    const calculatedPercent = (calculatedChange / openPrice) * 100;
    const priceTolerance = Math.max(0.00000001, priceUsd * 0.00000001);
    if (
      Math.abs(calculatedChange - changeValue) > priceTolerance ||
      Math.abs(calculatedPercent - changePercent) > 0.1
    ) {
      return [];
    }

    return [
      quoteFromSource({
        assetSymbol: asset.symbol,
        name:
          asset.symbol === "USDT"
            ? "Tether (USDT/USD market observation)"
            : asset.name,
        priceUsd,
        changeValue,
        changePercent,
        sourceName: "Binance Spot USD market",
        sourceUrl: input.sourceUrl,
        sourceTimestamp,
        fetchedAt: input.fetchedAt,
        role: "secondary",
      }),
    ];
  });
}

export function buildCryptoQuotes(
  usdQuotes: MarketQuote[],
  usdPkr?: MarketQuote,
): MarketQuote[] {
  const hasValidFx =
    usdPkr?.symbol === "USD/PKR" &&
    usdPkr.marketScope === "pakistan_interbank" &&
    (usdPkr.sourceStatus === "primary" || usdPkr.sourceStatus === "secondary") &&
    usdPkr.currency === "PKR" &&
    usdPkr.price > 0 &&
    usdPkr.sourceUrl !== null &&
    usdPkr.sourceTimestamp !== null;

  if (!hasValidFx || !usdPkr) {
    return usdQuotes.map((quote) => ({
      ...quote,
      name: `${quote.name} (PKR conversion unavailable: no fresh interbank USD/PKR quote)`,
      pricePkr: null,
      conversionSourceUrl: null,
      conversionSourceTimestamp: null,
    }));
  }

  return usdQuotes.map((quote) => ({
    ...quote,
    name: `${quote.name} (PKR equivalent calculated from interbank USD/PKR)`,
    sourceName: `${quote.sourceName}; PKR conversion via ${usdPkr.sourceName}`,
    pricePkr: roundPrice(quote.price * usdPkr.price),
    conversionSourceUrl: usdPkr.sourceUrl,
    conversionSourceTimestamp: usdPkr.sourceTimestamp,
  }));
}

export async function fetchFreshUsdPkrInterbank(): Promise<MarketQuote> {
  const errors: string[] = [];

  for (const role of ["primary", "secondary"] as const) {
    const provider = new PakistaniCurrencyProvider("pakistan_interbank", role);
    if (!provider.isEnabled()) {
      continue;
    }

    try {
      const transformed = transformQuotes(
        await provider.extract(),
        "currency",
        Date.now(),
        maxAgeForCategory("currency"),
      );
      const quote = transformed.quotes.find(
        (candidate) =>
          candidate.symbol === "USD/PKR" &&
          candidate.marketScope === "pakistan_interbank" &&
          candidate.currency === "PKR" &&
          candidate.price > 0 &&
          candidate.sourceStatus === role &&
          candidate.sourceTimestamp !== null &&
          candidate.sourceUrl !== null,
      );
      if (quote) {
        return quote;
      }

      errors.push(
        `${provider.id}: no fresh valid USD/PKR interbank quote` +
          (transformed.rejected[0] ? ` (${transformed.rejected[0]})` : ""),
      );
    } catch (error) {
      errors.push(
        `${provider.id}: ${error instanceof Error ? error.message : "source error"}`,
      );
    }
  }

  const detail =
    errors.length > 0
      ? errors.join("; ")
      : "no permitted interbank primary or secondary source is configured";
  throw new Error(`No fresh USD/PKR interbank quote is available (${detail})`);
}

async function addInterbankPkrConversion(quotes: MarketQuote[]): Promise<MarketQuote[]> {
  try {
    return buildCryptoQuotes(quotes, await fetchFreshUsdPkrInterbank());
  } catch (error) {
    logEvent("warn", "crypto_pkr_conversion_unavailable", {
      reason: error instanceof Error ? error.message : "No fresh interbank USD/PKR quote",
    });
    return buildCryptoQuotes(quotes);
  }
}

export class CoinGeckoCryptoProvider implements MarketDataProvider {
  readonly id = "coingecko-crypto";
  readonly category = "crypto" as const;
  readonly role = "primary" as const;
  readonly marketScope = "international" as const;
  readonly expectedSymbols = assets.map((asset) => asset.symbol);

  async extract(): Promise<unknown[]> {
    const url = new URL("https://api.coingecko.com/api/v3/simple/price");
    url.searchParams.set("ids", assets.map((asset) => asset.id).join(","));
    url.searchParams.set("vs_currencies", "usd");
    url.searchParams.set("include_24hr_change", "true");
    url.searchParams.set("include_last_updated_at", "true");
    const allowedUrl = assertAllowedSourceUrl(url.toString(), ["api.coingecko.com"]);
    const apiKey = process.env.COINGECKO_API_KEY?.trim();
    const headers: HeadersInit = apiKey
      ? { "x-cg-demo-api-key": apiKey }
      : {};
    const payload = await fetchSourceJson(allowedUrl, headers);
    const fetchedAt = new Date().toISOString();
    const quotes = normalizeCoinGeckoPrices(payload, {
      sourceUrl: publicSourceUrl(allowedUrl.toString()),
      fetchedAt,
    });
    if (quotes.length === 0) {
      throw new Error("CoinGecko returned no valid BTC, ETH, or USDT USD prices");
    }
    return addInterbankPkrConversion(quotes);
  }
}

export class BinanceCryptoProvider implements MarketDataProvider {
  readonly id = "binance-crypto";
  readonly category = "crypto" as const;
  readonly role = "secondary" as const;
  readonly marketScope = "international" as const;
  readonly expectedSymbols = assets.map((asset) => asset.symbol);

  async extract(): Promise<unknown[]> {
    const url = new URL("https://api.binance.com/api/v3/ticker/24hr");
    url.searchParams.set(
      "symbols",
      JSON.stringify(assets.map((asset) => asset.binanceSymbol)),
    );
    const allowedUrl = assertAllowedSourceUrl(url.toString(), ["api.binance.com"]);
    const payload = await fetchSourceJson(allowedUrl);
    const fetchedAt = new Date().toISOString();
    const quotes = normalizeBinanceTickers(payload, {
      sourceUrl: publicSourceUrl(allowedUrl.toString()),
      fetchedAt,
    });
    if (quotes.length === 0) {
      throw new Error("Binance returned no valid BTC, ETH, or USDT USD tickers");
    }
    return addInterbankPkrConversion(quotes);
  }
}

export const cryptoProviders: MarketDataProvider[] = [
  new CoinGeckoCryptoProvider(),
  new BinanceCryptoProvider(),
];
