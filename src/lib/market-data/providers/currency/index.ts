import { assertAllowedSourceUrl, fetchSourceJson } from "../../http";
import type { MarketDataProvider } from "../../types";
import {
  getPath,
  isJsonRecord,
  publicSourceUrl,
  toIsoTimestamp,
  toNumber,
} from "../common";
import {
  PakistaniCurrencyProvider,
  pakistaniCurrencyCodes,
} from "../pakistani-currency";
import { SbpM2mCurrencyProvider } from "./sbp-m2m";

const currencyNames: Record<(typeof pakistaniCurrencyCodes)[number], string> = {
  USD: "US Dollar",
  EUR: "Euro",
  GBP: "British Pound",
  SAR: "Saudi Riyal",
  AED: "UAE Dirham",
};

const currencySymbols = pakistaniCurrencyCodes.map((code) => `${code}/PKR`);

class CurrencyApiProvider implements MarketDataProvider {
  readonly id: string;
  readonly category = "currency" as const;
  readonly marketScope = "international" as const;
  readonly expectedSymbols = currencySymbols;

  constructor(
    readonly role: "primary" | "secondary",
    private readonly apiUrl: string,
    private readonly sourceName: string,
    private readonly allowedHost: string,
  ) {
    this.id = `currency-api-${role}-${allowedHost}`;
  }

  async extract(): Promise<unknown[]> {
    const url = assertAllowedSourceUrl(this.apiUrl, [this.allowedHost]);
    const payload = await fetchSourceJson(url);
    if (!isJsonRecord(payload) || !isJsonRecord(payload.usd)) {
      throw new Error("Currency API returned an invalid USD-base response");
    }

    const usdRates = payload.usd;
    const pkrPerUsd = toNumber(getPath(usdRates, "pkr"));
    if (pkrPerUsd === null || pkrPerUsd <= 0) {
      throw new Error("Currency API did not return a valid USD/PKR reference");
    }

    const fetchedAt = new Date().toISOString();
    const sourceTimestamp = toIsoTimestamp(payload.date);
    return pakistaniCurrencyCodes.map((code) => {
      const unitsPerUsd =
        code === "USD" ? 1 : toNumber(getPath(usdRates, code.toLowerCase()));
      const price = unitsPerUsd && unitsPerUsd > 0 ? pkrPerUsd / unitsPerUsd : null;
      return {
        symbol: `${code}/PKR`,
        category: this.category,
        marketScope: this.marketScope,
        name: `${currencyNames[code]} / PKR (international reference)`,
        price,
        currency: "PKR",
        unit: `PKR_per_${code}`,
        sourceName: this.sourceName,
        sourceStatus: "reference",
        sourceUrl: publicSourceUrl(this.apiUrl),
        sourceTimestamp,
        fetchedAt,
        pricePkr: price,
      };
    });
  }
}

export const internationalCurrencyProviders: MarketDataProvider[] = [
  new CurrencyApiProvider(
    "primary",
    "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json",
    "Currency API (jsDelivr)",
    "cdn.jsdelivr.net",
  ),
  new CurrencyApiProvider(
    "secondary",
    "https://latest.currency-api.pages.dev/v1/currencies/usd.json",
    "Currency API (Cloudflare Pages mirror)",
    "latest.currency-api.pages.dev",
  ),
];

export const pakistaniCurrencyProviders: MarketDataProvider[] = [
  new SbpM2mCurrencyProvider(),
  new PakistaniCurrencyProvider("pakistan_interbank", "primary"),
  new PakistaniCurrencyProvider("pakistan_interbank", "secondary"),
  new PakistaniCurrencyProvider("pakistan_open", "primary"),
  new PakistaniCurrencyProvider("pakistan_open", "secondary"),
];

export const currencyProviders: MarketDataProvider[] = [
  ...internationalCurrencyProviders,
  ...pakistaniCurrencyProviders,
];
