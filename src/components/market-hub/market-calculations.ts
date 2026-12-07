import type { MarketRate } from "./types";

export const troyOunceGrams = 31.1034768;
export const tolaGrams = 11.664;

export type WeightUnit = "gram" | "tola" | "10_grams";
export type CurrencySide = "buy" | "sell" | "mid";
export type FxCurrency = "PKR" | "USD" | "EUR" | "GBP" | "SAR" | "AED";

function positiveNumber(value: string | null): number | null {
  if (value === null) {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function isUsableCalculationRate(rate: MarketRate): boolean {
  return (
    rate.status.data === "live" &&
    !rate.status.isStale &&
    !rate.status.isEstimate &&
    rate.source.name.trim().length > 0 &&
    Number.isFinite(Date.parse(rate.updatedAt))
  );
}

export function getRatePrice(rate: MarketRate): number | null {
  return (
    positiveNumber(rate.price) ??
    positiveNumber(rate.pricePkr) ??
    positiveNumber(rate.priceUsd)
  );
}

export function getRateUnitGrams(unit: string): number | null {
  switch (unit) {
    case "USD_per_troy_ounce":
      return troyOunceGrams;
    case "USD_per_gram":
      return 1;
    case "PKR_per_tola":
      return tolaGrams;
    case "PKR_per_10_grams":
      return 10;
    default:
      return null;
  }
}

export function weightToGrams(weight: number, unit: WeightUnit): number | null {
  if (!Number.isFinite(weight) || weight <= 0) {
    return null;
  }
  const multiplier = unit === "tola" ? tolaGrams : unit === "10_grams" ? 10 : 1;
  const grams = weight * multiplier;
  return Number.isFinite(grams) && grams > 0 ? grams : null;
}

export function getPricePerGram(rate: MarketRate): number | null {
  const price = getRatePrice(rate);
  const quoteGrams = getRateUnitGrams(rate.unit);
  if (price === null || quoteGrams === null) {
    return null;
  }
  const perGram = price / quoteGrams;
  return Number.isFinite(perGram) && perGram > 0 ? perGram : null;
}

export function calculateMetalValue(
  rate: MarketRate,
  weight: number,
  unit: WeightUnit,
  purityFactor = 1,
): { value: number; gramWeight: number; pricePerGram: number; currency: string } | null {
  if (
    !isUsableCalculationRate(rate) ||
    !Number.isFinite(purityFactor) ||
    purityFactor <= 0 ||
    purityFactor > 1
  ) {
    return null;
  }
  const grams = weightToGrams(weight, unit);
  const basePricePerGram = getPricePerGram(rate);
  if (grams === null || basePricePerGram === null || !rate.currency) {
    return null;
  }
  const pricePerGram = basePricePerGram * purityFactor;
  const value = pricePerGram * grams;
  if (!Number.isFinite(pricePerGram) || !Number.isFinite(value)) {
    return null;
  }
  return { value, gramWeight: grams, pricePerGram, currency: rate.currency };
}

function fxQuotePrice(rate: MarketRate, side: CurrencySide): number | null {
  if (!isUsableCalculationRate(rate)) {
    return null;
  }
  if (side === "buy") {
    return positiveNumber(rate.buyPrice);
  }
  if (side === "sell") {
    return positiveNumber(rate.sellPrice);
  }
  const midpoint = positiveNumber(rate.price);
  if (midpoint !== null) {
    return midpoint;
  }
  const buy = positiveNumber(rate.buyPrice);
  const sell = positiveNumber(rate.sellPrice);
  return buy !== null && sell !== null ? (buy + sell) / 2 : null;
}

export function calculateCurrencyConversion(input: {
  amount: number;
  from: FxCurrency;
  to: FxCurrency;
  side: CurrencySide;
  marketScope: "pakistan_interbank" | "pakistan_open";
  rates: MarketRate[];
}): { value: number; breakdown: Array<{ currency: Exclude<FxCurrency, "PKR">; rate: number }> } | null {
  if (!Number.isFinite(input.amount) || input.amount < 0) {
    return null;
  }
  if (input.from === input.to) {
    return { value: input.amount, breakdown: [] };
  }

  const getCurrencyRate = (currency: Exclude<FxCurrency, "PKR">): number | null => {
    const quote = input.rates.find(
      (rate) =>
        rate.category === "currency" &&
        rate.symbol === `${currency}/PKR` &&
        rate.marketScope === input.marketScope,
    );
    return quote ? fxQuotePrice(quote, input.side) : null;
  };

  const fromRate = input.from === "PKR" ? null : getCurrencyRate(input.from);
  const toRate = input.to === "PKR" ? null : getCurrencyRate(input.to);
  if (
    (input.from !== "PKR" && fromRate === null) ||
    (input.to !== "PKR" && toRate === null)
  ) {
    return null;
  }

  const valueInPkr = input.from === "PKR"
    ? input.amount
    : fromRate === null
      ? null
      : input.amount * fromRate;
  if (valueInPkr === null) {
    return null;
  }
  const value = input.to === "PKR"
    ? valueInPkr
    : toRate === null
      ? null
      : valueInPkr / toRate;
  if (value === null) {
    return null;
  }
  if (!Number.isFinite(value) || value < 0) {
    return null;
  }

  const breakdown: Array<{ currency: Exclude<FxCurrency, "PKR">; rate: number }> = [];
  if (input.from !== "PKR" && fromRate !== null) {
    breakdown.push({ currency: input.from, rate: fromRate });
  }
  if (input.to !== "PKR" && toRate !== null && input.to !== input.from) {
    breakdown.push({ currency: input.to, rate: toRate });
  }
  return { value, breakdown };
}
