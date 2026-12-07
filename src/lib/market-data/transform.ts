import {
  marketQuoteSchema,
  type MarketCategory,
  type MarketQuote,
  type MarketRateBaseline,
} from "./types";

export interface TransformResult {
  quotes: MarketQuote[];
  rejected: string[];
}

const maxPriceMovementPercentDefault = 30;
const dayMs = 24 * 60 * 60 * 1000;
const baselineToleranceDefaultMs = 2 * 60 * 60 * 1000;

function isValidQuoteContract(quote: MarketQuote): boolean {
  switch (quote.category) {
    case "gold": {
      if (quote.marketScope === "international") {
        if (/^XAU\/USD\/(?:TROY_OUNCE|GRAM)$/.test(quote.symbol)) {
          return (
            quote.currency === "USD" &&
            (quote.unit === "USD_per_troy_ounce" || quote.unit === "USD_per_gram") &&
            quote.isEstimate !== true
          );
        }
        return (
          /^XAU-PKR-EST-(?:24|22|21|18)K-(?:TOLA|10G)$/.test(quote.symbol) &&
          quote.currency === "PKR" &&
          (quote.unit === "PKR_per_tola" || quote.unit === "PKR_per_10_grams") &&
          quote.isEstimate === true
        );
      }
      return (
        quote.marketScope === "sarafa" &&
        /^XAU-PKR-(?:24|22|21|18)K-(?:TOLA|10G)$/.test(quote.symbol) &&
        quote.currency === "PKR" &&
        (quote.unit === "PKR_per_tola" || quote.unit === "PKR_per_10_grams") &&
        quote.isEstimate !== true
      );
    }
    case "silver": {
      if (quote.marketScope === "international") {
        if (/^XAG\/USD\/(?:TROY_OUNCE|GRAM)$/.test(quote.symbol)) {
          return (
            quote.currency === "USD" &&
            (quote.unit === "USD_per_troy_ounce" || quote.unit === "USD_per_gram") &&
            quote.isEstimate !== true
          );
        }
        return (
          /^XAG-PKR-EST-(?:TOLA|10G)$/.test(quote.symbol) &&
          quote.currency === "PKR" &&
          (quote.unit === "PKR_per_tola" || quote.unit === "PKR_per_10_grams") &&
          quote.isEstimate === true
        );
      }
      return (
        quote.marketScope === "sarafa" &&
        /^XAG-PKR-(?:TOLA|10G)$/.test(quote.symbol) &&
        quote.currency === "PKR" &&
        (quote.unit === "PKR_per_tola" || quote.unit === "PKR_per_10_grams") &&
        quote.isEstimate !== true
      );
    }
    case "currency": {
      const match = /^(USD|EUR|GBP|SAR|AED)\/PKR$/.exec(quote.symbol);
      return Boolean(
        match &&
          ["international", "pakistan_interbank", "pakistan_open"].includes(
            quote.marketScope,
          ) &&
          quote.currency === "PKR" &&
          quote.unit === `PKR_per_${match[1]}`,
      );
    }
    case "petroleum":
      return (
        quote.marketScope === "pakistan_national" &&
        ["PETROL_SUPER", "HIGH_SPEED_DIESEL", "KEROSENE_OIL", "LIGHT_DIESEL_OIL"].includes(
          quote.symbol,
        ) &&
        quote.currency === "PKR" &&
        quote.unit === "PKR_per_liter"
      );
    case "crypto":
      return (
        quote.marketScope === "international" &&
        ["BTC", "ETH", "USDT"].includes(quote.symbol) &&
        quote.currency === "USD" &&
        quote.unit === "USD_per_coin"
      );
    case "stock":
      return (
        quote.marketScope === "pakistan_national" &&
        quote.symbol === "KSE-100" &&
        quote.currency === "XXX" &&
        quote.unit === "index_points"
      );
  }
}

export function maxPriceMovementPercent(category: MarketCategory): number {
  const configured =
    process.env[`MARKET_DATA_${category.toUpperCase()}_MAX_PRICE_MOVEMENT_PERCENT`]
      ?.trim() || process.env.MARKET_DATA_MAX_PRICE_MOVEMENT_PERCENT?.trim();
  if (!configured) {
    return maxPriceMovementPercentDefault;
  }

  const value = Number(configured);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(
      `MARKET_DATA_${category.toUpperCase()}_MAX_PRICE_MOVEMENT_PERCENT must be a positive finite number`,
    );
  }
  return value;
}

export function twentyFourHourBaselineWindow(now: number): {
  since: string;
  before: string;
} {
  const configured = process.env.MARKET_DATA_24H_BASELINE_TOLERANCE_MS;
  const toleranceMs = configured ? Number(configured) : baselineToleranceDefaultMs;
  if (
    !Number.isSafeInteger(toleranceMs) ||
    toleranceMs <= 0 ||
    toleranceMs >= dayMs
  ) {
    throw new Error(
      "MARKET_DATA_24H_BASELINE_TOLERANCE_MS must be a positive integer less than 24 hours",
    );
  }

  return {
    since: new Date(now - dayMs - toleranceMs).toISOString(),
    before: new Date(now - dayMs + toleranceMs).toISOString(),
  };
}

export function rejectExcessivePriceMovements(
  quotes: MarketQuote[],
  previousValid: MarketRateBaseline[],
  thresholdPercent: number,
): TransformResult {
  const previousByKey = new Map(
    previousValid.map((baseline) => [
      `${baseline.marketScope}\u0000${baseline.symbol}`,
      baseline,
    ]),
  );
  const accepted: MarketQuote[] = [];
  const rejected: string[] = [];

  for (const quote of quotes) {
    const key = `${quote.marketScope}\u0000${quote.symbol}`;
    const previous = previousByKey.get(key);
    if (!previous) {
      accepted.push(quote);
      continue;
    }
    if (previous.currency !== quote.currency || previous.unit !== quote.unit) {
      rejected.push(
        `${quote.symbol} changed unit or currency since its last valid snapshot`,
      );
      continue;
    }

    const movementPercent =
      (Math.abs(quote.price - previous.price) / previous.price) * 100;
    if (!Number.isFinite(movementPercent) || movementPercent > thresholdPercent) {
      rejected.push(
        `${quote.symbol} moved ${Number.isFinite(movementPercent) ? movementPercent.toFixed(2) : "an invalid amount"}% from its last valid snapshot (limit ${thresholdPercent}%)`,
      );
      continue;
    }
    accepted.push(quote);
  }

  return { quotes: accepted, rejected };
}

export function calculate24HourChanges(
  quotes: MarketQuote[],
  baselines: MarketRateBaseline[],
): MarketQuote[] {
  const baselineByKey = new Map(
    baselines.map((baseline) => [
      `${baseline.marketScope}\u0000${baseline.symbol}`,
      baseline,
    ]),
  );

  return quotes.map((quote) => {
    const baseline = baselineByKey.get(
      `${quote.marketScope}\u0000${quote.symbol}`,
    );
    if (
      !baseline ||
      baseline.price <= 0 ||
      baseline.currency !== quote.currency ||
      baseline.unit !== quote.unit
    ) {
      return { ...quote, changeValue: null, changePercent: null };
    }

    const changeValue = quote.price - baseline.price;
    const changePercent = (changeValue / baseline.price) * 100;
    if (!Number.isFinite(changeValue) || !Number.isFinite(changePercent)) {
      return { ...quote, changeValue: null, changePercent: null };
    }
    return { ...quote, changeValue, changePercent };
  });
}

export function transformQuotes(
  records: unknown[],
  category: MarketCategory,
  now: number,
  maxAgeMs: number,
): TransformResult {
  const quotes: MarketQuote[] = [];
  const rejected: string[] = [];

  records.forEach((record, index) => {
    const parsed = marketQuoteSchema.safeParse(record);
    if (!parsed.success) {
      rejected.push(`record ${index + 1} failed validation`);
      return;
    }

    const quote = {
      ...parsed.data,
      dataStatus: parsed.data.isEstimate ? "estimated" as const : "live" as const,
    };
    if (quote.category !== category) {
      rejected.push(`record ${index + 1} has the wrong category`);
      return;
    }
    if (
      quote.isEstimate &&
      (quote.marketScope !== "international" ||
        quote.currency !== "PKR" ||
        !quote.sourceUrl ||
        !quote.conversionSourceUrl ||
        !quote.conversionSourceTimestamp)
    ) {
      rejected.push(`record ${index + 1} has incomplete estimate attribution`);
      return;
    }
    if (!isValidQuoteContract(quote)) {
      rejected.push(
        quote.category === "petroleum"
          ? `record ${index + 1} is not a valid petroleum quote`
          : `record ${index + 1} has an invalid symbol, unit, currency, or market scope`,
      );
      return;
    }
    if (
      (quote.buyPrice !== null &&
        quote.buyPrice !== undefined &&
        quote.sellPrice !== null &&
        quote.sellPrice !== undefined &&
        quote.sellPrice < quote.buyPrice) ||
      (quote.buyPrice !== null &&
        quote.buyPrice !== undefined &&
        quote.sellPrice === null) ||
      (quote.sellPrice !== null &&
        quote.sellPrice !== undefined &&
        quote.buyPrice === null)
    ) {
      rejected.push(`record ${index + 1} has an invalid buy/sell price pair`);
      return;
    }
    if (
      category === "petroleum" &&
      (quote.marketScope !== "pakistan_national" ||
        quote.currency !== "PKR" ||
        quote.unit !== "PKR_per_liter" ||
        quote.price <= 0 ||
        quote.price > 5000 ||
        quote.isEstimate === true ||
        ![
          "PETROL_SUPER",
          "HIGH_SPEED_DIESEL",
          "KEROSENE_OIL",
          "LIGHT_DIESEL_OIL",
        ].includes(quote.symbol))
    ) {
      rejected.push(`record ${index + 1} is not a valid petroleum quote`);
      return;
    }
    if (
      category === "stock" &&
      (quote.marketScope !== "pakistan_national" ||
        quote.symbol !== "KSE-100" ||
        quote.currency !== "XXX" ||
        quote.unit !== "index_points" ||
        quote.price <= 0 ||
        quote.previousClose === null ||
        quote.previousClose === undefined ||
        quote.previousClose <= 0 ||
        quote.changeValue === null ||
        quote.changeValue === undefined ||
        quote.changePercent === null ||
        quote.changePercent === undefined ||
        quote.marketStatus === null ||
        quote.marketStatus === undefined ||
        quote.marketStatus === "unavailable")
    ) {
      rejected.push(`record ${index + 1} is missing valid KSE-100 index values or market status`);
      return;
    }
    if (category === "stock") {
      const previousClose = quote.previousClose;
      const changeValue = quote.changeValue;
      const changePercent = quote.changePercent;
      if (
        previousClose === null ||
        previousClose === undefined ||
        changeValue === null ||
        changeValue === undefined ||
        changePercent === null ||
        changePercent === undefined
      ) {
        rejected.push(`record ${index + 1} is missing required KSE-100 daily values`);
        return;
      }

      const expectedChange = quote.price - previousClose;
      const expectedPercent = (expectedChange / previousClose) * 100;
      if (
        Math.abs(changeValue - expectedChange) > Math.max(0.01, quote.price * 1e-8) ||
        Math.abs(changePercent - expectedPercent) > 0.02
      ) {
        rejected.push(`record ${index + 1} has inconsistent KSE-100 daily changes`);
        return;
      }
    }
    if (!quote.sourceTimestamp) {
      rejected.push(`record ${index + 1} has no source timestamp`);
      return;
    }

    const sourceTime = Date.parse(quote.sourceTimestamp);
    const fetchedTime = Date.parse(quote.fetchedAt);
    if (!Number.isFinite(sourceTime) || !Number.isFinite(fetchedTime)) {
      rejected.push(`record ${index + 1} has an invalid timestamp`);
      return;
    }
    if (sourceTime > now + 5 * 60 * 1000 || fetchedTime > now + 5 * 60 * 1000) {
      rejected.push(`record ${index + 1} has a future timestamp`);
      return;
    }
    if (now - sourceTime > maxAgeMs) {
      rejected.push(`record ${index + 1} is stale`);
      return;
    }
    if (quote.isEstimate) {
      const conversionSourceTimestamp = quote.conversionSourceTimestamp;
      if (!conversionSourceTimestamp) {
        rejected.push(`record ${index + 1} has incomplete estimate attribution`);
        return;
      }

      const conversionTime = Date.parse(conversionSourceTimestamp);
      if (
        !Number.isFinite(conversionTime) ||
        conversionTime > now + 5 * 60 * 1000 ||
        now - conversionTime > maxAgeForCategory("currency")
      ) {
        rejected.push(`record ${index + 1} has a stale conversion source`);
        return;
      }
    }
    if (category === "crypto" && quote.pricePkr !== null && quote.pricePkr !== undefined) {
      if (!quote.conversionSourceUrl || !quote.conversionSourceTimestamp) {
        rejected.push(`record ${index + 1} has incomplete PKR conversion attribution`);
        return;
      }

      const conversionTime = Date.parse(quote.conversionSourceTimestamp);
      if (
        !Number.isFinite(conversionTime) ||
        conversionTime > now + 5 * 60 * 1000 ||
        now - conversionTime > maxAgeForCategory("currency")
      ) {
        rejected.push(`record ${index + 1} has a stale or invalid PKR conversion source`);
        return;
      }
    }

    quotes.push(quote);
  });

  return { quotes, rejected };
}

export function maxAgeForCategory(category: MarketCategory): number {
  const defaults: Record<MarketCategory, number> = {
    gold: 30 * 60 * 1000,
    silver: 30 * 60 * 1000,
    currency: 24 * 60 * 60 * 1000,
    petroleum: 30 * 24 * 60 * 60 * 1000,
    crypto: 5 * 60 * 1000,
    stock: 72 * 60 * 60 * 1000,
  };
  const override = process.env[`MARKET_DATA_${category.toUpperCase()}_MAX_AGE_MS`];
  if (!override) {
    return defaults[category];
  }

  const parsed = Number(override);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(
      `MARKET_DATA_${category.toUpperCase()}_MAX_AGE_MS must be a positive integer`,
    );
  }
  return parsed;
}
