import { assertAllowedSourceUrl, fetchSourceJson } from "../http";
import type { MarketDataProvider } from "../types";
import {
  buildInternationalMetalQuotes,
  fetchUsdPkrForMetalEstimate,
  internationalMetalSymbols,
} from "./international-metals";
import { isJsonRecord, publicSourceUrl, toIsoTimestamp, toNumber } from "./common";

export class MetalPriceApiProvider implements MarketDataProvider {
  readonly id: string;
  readonly role = "secondary" as const;
  readonly marketScope = "international" as const;
  readonly expectedSymbols: string[];

  constructor(
    readonly category: "gold" | "silver",
  ) {
    this.id = `metalpriceapi-${category}`;
    this.expectedSymbols = internationalMetalSymbols(category);
  }

  isEnabled(): boolean {
    return Boolean(process.env.METALPRICE_API_KEY?.trim());
  }

  async extract(): Promise<unknown[]> {
    const apiKey = process.env.METALPRICE_API_KEY?.trim();
    if (!apiKey) {
      throw new Error("METALPRICE_API_KEY is required for the secondary metals provider");
    }

    const requestUrl =
      "https://api.metalpriceapi.com/v1/latest?base=USD&currencies=XAU%2CXAG";
    const url = assertAllowedSourceUrl(requestUrl, ["api.metalpriceapi.com"]);
    const payload = await fetchSourceJson(url, { "X-API-KEY": apiKey });
    if (!isJsonRecord(payload) || payload.success !== true || !isJsonRecord(payload.rates)) {
      throw new Error("MetalpriceAPI returned an invalid response");
    }

    const metalSymbol = this.category === "gold" ? "XAU" : "XAG";
    const directPrice = toNumber(payload.rates[`USD${metalSymbol}`]);
    const reciprocalRate = toNumber(payload.rates[metalSymbol]);
    const priceUsdPerTroyOunce =
      directPrice !== null && directPrice > 0
        ? directPrice
        : reciprocalRate !== null && reciprocalRate > 0
          ? 1 / reciprocalRate
          : null;
    if (priceUsdPerTroyOunce === null || priceUsdPerTroyOunce <= 0) {
      throw new Error(`MetalpriceAPI did not return a valid ${metalSymbol}/USD rate`);
    }

    const fetchedAt = new Date().toISOString();
    const sourceTimestamp = toIsoTimestamp(payload.timestamp);
    const fx = await fetchUsdPkrForMetalEstimate(this.category, this.id);
    return buildInternationalMetalQuotes({
      category: this.category,
      priceUsdPerTroyOunce,
      sourceName: "MetalpriceAPI",
      sourceUrl: publicSourceUrl(requestUrl),
      sourceTimestamp,
      fetchedAt,
      usdPkr: fx,
    });
  }
}
