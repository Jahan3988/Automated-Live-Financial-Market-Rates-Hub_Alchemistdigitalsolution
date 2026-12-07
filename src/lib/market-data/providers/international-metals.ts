import { logEvent } from "../logger";
import { internationalCurrencyProviders } from "./currency";
import { maxAgeForCategory, transformQuotes } from "../transform";
import type { MarketCategory, MarketQuote } from "../types";

export const troyOunceGrams = 31.1034768;
export const tolaGrams = 11.664;

const goldPurities = [24, 22, 21, 18] as const;

export function internationalMetalSymbols(category: "gold" | "silver"): string[] {
  const prefix = category === "gold" ? "XAU" : "XAG";
  const symbols = [
    `${prefix}/USD/TROY_OUNCE`,
    `${prefix}/USD/GRAM`,
  ];

  if (category === "gold") {
    for (const karat of goldPurities) {
      symbols.push(
        `${prefix}-PKR-EST-${karat}K-TOLA`,
        `${prefix}-PKR-EST-${karat}K-10G`,
      );
    }
  } else {
    symbols.push(`${prefix}-PKR-EST-TOLA`, `${prefix}-PKR-EST-10G`);
  }
  return symbols;
}

export async function fetchFreshUsdPkrReference(): Promise<MarketQuote> {
  const errors: string[] = [];

  for (const provider of internationalCurrencyProviders) {
    try {
      const currentTime = Date.now();
      const transformed = transformQuotes(
        await provider.extract(),
        "currency",
        currentTime,
        maxAgeForCategory("currency"),
      );
      const reference = transformed.quotes.find(
        (quote) =>
          quote.symbol === "USD/PKR" &&
          quote.marketScope === "international" &&
          quote.sourceStatus === "reference" &&
          quote.currency === "PKR" &&
          quote.price > 0 &&
          quote.sourceTimestamp !== null &&
          quote.sourceUrl !== null,
      );
      if (reference) {
        return reference;
      }
      errors.push(`${provider.id}: no fresh USD/PKR quote`);
    } catch (error) {
      errors.push(
        `${provider.id}: ${error instanceof Error ? error.message : "source error"}`,
      );
    }
  }

  throw new Error(`No fresh USD/PKR reference is available (${errors.join("; ")})`);
}

function roundedPrice(value: number): number {
  return Number(value.toFixed(10));
}

export function buildInternationalMetalQuotes(input: {
  category: "gold" | "silver";
  priceUsdPerTroyOunce: number;
  sourceName: string;
  sourceUrl: string;
  sourceTimestamp: string | null;
  fetchedAt: string;
  usdPkr?: MarketQuote;
}): MarketQuote[] {
  const { category, priceUsdPerTroyOunce } = input;
  const prefix = category === "gold" ? "XAU" : "XAG";
  const priceUsdPerGram = priceUsdPerTroyOunce / troyOunceGrams;
  const quotes: MarketQuote[] = [
    {
      symbol: `${prefix}/USD/TROY_OUNCE`,
      category,
      marketScope: "international",
      name: `${prefix}/USD (USD per troy ounce)`,
      price: priceUsdPerTroyOunce,
      currency: "USD",
      unit: "USD_per_troy_ounce",
      sourceName: input.sourceName,
      sourceUrl: input.sourceUrl,
      sourceTimestamp: input.sourceTimestamp,
      fetchedAt: input.fetchedAt,
      priceUsd: priceUsdPerTroyOunce,
    },
    {
      symbol: `${prefix}/USD/GRAM`,
      category,
      marketScope: "international",
      name: `${prefix}/USD (USD per gram)`,
      price: roundedPrice(priceUsdPerGram),
      currency: "USD",
      unit: "USD_per_gram",
      sourceName: input.sourceName,
      sourceUrl: input.sourceUrl,
      sourceTimestamp: input.sourceTimestamp,
      fetchedAt: input.fetchedAt,
      priceUsd: roundedPrice(priceUsdPerGram),
    },
  ];

  const fx = input.usdPkr;
  if (
    !fx ||
    fx.currency !== "PKR" ||
    fx.price <= 0 ||
    !fx.sourceTimestamp ||
    !fx.sourceUrl
  ) {
    return quotes;
  }

  const sourceName =
    `${input.sourceName} + ${fx.sourceName} ` +
    "(calculated estimate; not a Sarafa quotation)";
  const commonEstimateFields = {
    category,
    marketScope: "international" as const,
    currency: "PKR" as const,
    sourceName,
    sourceUrl: input.sourceUrl,
    sourceTimestamp: input.sourceTimestamp,
    conversionSourceUrl: fx.sourceUrl,
    conversionSourceTimestamp: fx.sourceTimestamp,
    fetchedAt: input.fetchedAt,
    isEstimate: true,
  };
  const purityRows =
    category === "gold"
      ? goldPurities.map((purityKarat) => ({
          purityKarat,
          purityFactor: purityKarat / 24,
          suffix: `-${purityKarat}K`,
          label: `${purityKarat}K Gold`,
        }))
      : [{ purityKarat: null, purityFactor: 1, suffix: "", label: "Silver" }];

  for (const purity of purityRows) {
    for (const unit of [
      { suffix: "TOLA", label: "per Tola", grams: tolaGrams, unit: "PKR_per_tola" },
      {
        suffix: "10G",
        label: "per 10 Grams",
        grams: 10,
        unit: "PKR_per_10_grams",
      },
    ]) {
      const priceUsd = roundedPrice(
        priceUsdPerGram * purity.purityFactor * unit.grams,
      );
      const pricePkr = roundedPrice(priceUsd * fx.price);
      const estimateSymbol =
        `${prefix}-PKR-EST${purity.suffix}-${unit.suffix}`;

      quotes.push({
        ...commonEstimateFields,
        symbol: estimateSymbol,
        name: `${purity.label} ${unit.label} (calculated international estimate)`,
        purityKarat: purity.purityKarat,
        price: pricePkr,
        priceUsd,
        pricePkr,
        unit: unit.unit,
      });
    }
  }

  return quotes;
}

export async function fetchUsdPkrForMetalEstimate(
  category: MarketCategory,
  providerId: string,
): Promise<MarketQuote | undefined> {
  try {
    return await fetchFreshUsdPkrReference();
  } catch (error) {
    logEvent("warn", "metal_pkr_estimate_unavailable", {
      category,
      provider: providerId,
      reason: error instanceof Error ? error.message : "No fresh FX quote",
    });
    return undefined;
  }
}
