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

class GoldApiSilverProvider implements MarketDataProvider {
  readonly id = "gold-api-silver";
  readonly category = "silver" as const;
  readonly role = "primary" as const;
  readonly marketScope = "international" as const;
  readonly expectedSymbols = internationalMetalSymbols("silver");

  async extract(): Promise<unknown[]> {
    const requestUrl = "https://api.gold-api.com/price/XAG";
    const url = assertAllowedSourceUrl(requestUrl, ["api.gold-api.com"]);
    const payload = await fetchSourceJson(url);
    if (!isJsonRecord(payload)) {
      throw new Error("Silver API returned an invalid response");
    }

    const price = toNumber(payload.price);
    const currency =
      typeof payload.currency === "string" ? payload.currency.toUpperCase() : "";
    if (price === null || price <= 0 || currency !== "USD") {
      throw new Error("Gold API did not return a valid XAG/USD spot price");
    }

    const sourceTimestamp = toIsoTimestamp(payload.updatedAt);
    const fetchedAt = new Date().toISOString();
    const usdPkr = await fetchUsdPkrForMetalEstimate("silver", this.id);
    return buildInternationalMetalQuotes({
      category: "silver",
      priceUsdPerTroyOunce: price,
      sourceName: "Gold API",
      sourceUrl: publicSourceUrl(requestUrl),
      sourceTimestamp,
      fetchedAt,
      usdPkr,
    });
  }
}

export const silverProviders: MarketDataProvider[] = [
  new GoldApiSilverProvider(),
  new MetalPriceApiProvider("silver"),
  new SarafaMarketDataProvider("silver", "primary"),
  new SarafaMarketDataProvider("silver", "secondary"),
];
