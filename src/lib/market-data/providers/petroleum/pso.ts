import { load } from "cheerio";
import {
  assertAllowedSourceUrl,
  fetchSourceText,
} from "../../http";
import type { MarketDataProvider, MarketQuote } from "../../types";
import { toNumber } from "../common";

const psoFuelPricesUrl = "https://psopk.com/en/fuels/fuel-prices";

const products = new Map([
  [
    "PREMIER EURO 5",
    {
      symbol: "PETROL_SUPER",
      name: "Petrol (Super) - PSO Premier Euro 5 published product price",
    },
  ],
  [
    "HI-CETANE DIESEL EURO 5",
    {
      symbol: "HIGH_SPEED_DIESEL",
      name: "High-Speed Diesel - PSO Hi-Cetane Diesel Euro 5 published product price",
    },
  ],
  [
    "SKO",
    {
      symbol: "KEROSENE_OIL",
      name: "Kerosene Oil - PSO SKO published product price",
    },
  ],
  [
    "LDO",
    {
      symbol: "LIGHT_DIESEL_OIL",
      name: "Light Diesel Oil - PSO LDO published product price",
    },
  ],
]);

const petroleumSymbols = [...products.values()].map(({ symbol }) => symbol);

function effectiveDateTimestamp(value: string): string | null {
  const dateText = value.match(
    /(?:effective\s+from\s*:?\s*)?([a-z]+\s+\d{1,2},?\s+\d{4}|\d{4}-\d{2}-\d{2})/i,
  )?.[1];
  if (!dateText) {
    return null;
  }

  let year: number;
  let month: number;
  let day: number;
  const isoDate = dateText.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoDate) {
    year = Number(isoDate[1]);
    month = Number(isoDate[2]);
    day = Number(isoDate[3]);
  } else {
    const englishDate = dateText.match(/^([a-z]+)\s+(\d{1,2}),?\s+(\d{4})$/i);
    if (!englishDate) {
      return null;
    }
    const monthIndex = [
      "january",
      "february",
      "march",
      "april",
      "may",
      "june",
      "july",
      "august",
      "september",
      "october",
      "november",
      "december",
    ].indexOf(englishDate[1]!.toLowerCase());
    if (monthIndex < 0) {
      return null;
    }
    year = Number(englishDate[3]);
    month = monthIndex + 1;
    day = Number(englishDate[2]);
  }

  const midnightUtc = Date.UTC(year, month - 1, day);
  const date = new Date(midnightUtc);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return new Date(midnightUtc - 5 * 60 * 60 * 1000).toISOString();
}

export function normalizePsoFuelPrices(
  html: string,
  fetchedAt: string,
): MarketQuote[] {
  const $ = load(html);
  const latestSchedule = $(".tabsContainer .tabSec > li")
    .first()
    .find(".accordList > ul > li")
    .first();
  const title = latestSchedule.find(".uk-accordion-title").first().text().trim();
  const sourceTimestamp = effectiveDateTimestamp(title);
  if (!sourceTimestamp) {
    throw new Error("PSO fuel schedule has no valid effective date");
  }

  const sourceUrl = psoFuelPricesUrl;
  const records: MarketQuote[] = [];
  const seenSymbols = new Set<string>();

  latestSchedule.find("table tbody tr").each((_, row) => {
    const cells = $(row).find("td");
    const productName = cells.eq(0).text().replace(/\s+/g, " ").trim().toUpperCase();
    const product = products.get(productName);
    if (!product) {
      return;
    }

    if (seenSymbols.has(product.symbol)) {
      throw new Error(`PSO fuel schedule contains duplicate ${product.symbol} rows`);
    }

    const price = toNumber(cells.eq(1).text());
    if (price === null || price <= 0 || price > 5000) {
      throw new Error(`PSO fuel schedule has an invalid ${product.symbol} price`);
    }

    seenSymbols.add(product.symbol);
    records.push({
      symbol: product.symbol,
      category: "petroleum",
      marketScope: "pakistan_national",
      name: product.name,
      price,
      currency: "PKR",
      unit: "PKR_per_liter",
      sourceName:
        "PSO-published fuel-price schedule (not a Government of Pakistan notification)",
      sourceStatus: "primary",
      sourceUrl,
      sourceTimestamp,
      fetchedAt,
      pricePkr: price,
      isEstimate: false,
    });
  });

  if (records.length === 0) {
    throw new Error("PSO latest fuel schedule contains none of the supported products");
  }

  return records;
}

export class PsoFuelPricesProvider implements MarketDataProvider {
  readonly id = "pso-fuel-prices-primary";
  readonly category = "petroleum" as const;
  readonly role = "primary" as const;
  readonly marketScope = "pakistan_national" as const;
  readonly expectedSymbols = petroleumSymbols;

  async extract(): Promise<unknown[]> {
    const url = assertAllowedSourceUrl(psoFuelPricesUrl, ["psopk.com"]);
    const body = await fetchSourceText(
      url,
      new Headers({ accept: "text/html" }),
    );
    return normalizePsoFuelPrices(body, new Date().toISOString());
  }
}
