import { assertAllowedSourceUrl, fetchSourceJson } from "../../http";
import {
  buildInternationalMetalQuotes,
  fetchUsdPkrForMetalEstimate,
  internationalMetalSymbols,
} from "../international-metals";
import { isJsonRecord, publicSourceUrl, toIsoTimestamp, toNumber } from "../common";
import { MetalPriceApiProvider } from "../metalprice-api";
import { SarafaMarketDataProvider } from "../sarafa";
import type { MarketDataProvider } from "../../types";

class GoldApiProvider implements MarketDataProvider {
  readonly id = "gold-api-gold";
  readonly category = "gold" as const;
  readonly role = "primary" as const;
  readonly marketScope = "international" as const;
  readonly expectedSymbols = internationalMetalSymbols("gold");

  async extract(): Promise<unknown[]> {
    const requestUrl = "https://api.gold-api.com/price/XAU";
    const url = assertAllowedSourceUrl(requestUrl, ["api.gold-api.com"]);
    const payload = await fetchSourceJson(url);
    if (!isJsonRecord(payload)) {
      throw new Error("Gold API returned an invalid response");
    }

    const price = toNumber(payload.price);
    const currency =
      typeof payload.currency === "string" ? payload.currency.toUpperCase() : "";
    if (price === null || price <= 0 || currency !== "USD") {
      throw new Error("Gold API did not return a valid XAU/USD spot price");
    }

    const sourceTimestamp = toIsoTimestamp(payload.updatedAt);
    const fetchedAt = new Date().toISOString();
    const usdPkr = await fetchUsdPkrForMetalEstimate("gold", this.id);
    return buildInternationalMetalQuotes({
      category: "gold",
      priceUsdPerTroyOunce: price,
      sourceName: "Gold API",
      sourceUrl: publicSourceUrl(requestUrl),
      sourceTimestamp,
      fetchedAt,
      usdPkr,
    });
  }
}

export const goldProviders: MarketDataProvider[] = [
  new GoldApiProvider(),
  new MetalPriceApiProvider("gold"),
  new SarafaMarketDataProvider("gold", "primary"),
  new SarafaMarketDataProvider("gold", "secondary"),
];
