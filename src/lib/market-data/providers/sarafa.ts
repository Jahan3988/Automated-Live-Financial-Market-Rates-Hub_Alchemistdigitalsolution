import { load } from "cheerio";
import {
  assertAllowedSourceUrl,
  fetchSourceJson,
  fetchSourceText,
} from "../http";
import type { MarketCategory, MarketDataProvider, ProviderRole } from "../types";
import {
  getPath,
  isJsonRecord,
  publicSourceUrl,
  toIsoTimestamp,
  toNumber,
} from "./common";

type SarafaCategory = Extract<MarketCategory, "gold" | "silver">;
type SarafaInput = Omit<
  Parameters<typeof normalizeSarafaRows>[2],
  "fetchedAt"
>;

const goldKarats = [24, 22, 21, 18] as const;

function configuredValue(prefix: string, suffix: string): string {
  const value = process.env[`${prefix}_${suffix}`]?.trim();
  if (!value) {
    throw new Error(`${prefix}_${suffix} is required for this Sarafa provider`);
  }
  return value;
}

function goldSymbol(karat: number, unit: "TOLA" | "10G"): string {
  return `XAU-PKR-${karat}K-${unit}`;
}

export function expectedSarafaSymbols(category: SarafaCategory): string[] {
  if (category === "silver") {
    return ["XAG-PKR-TOLA", "XAG-PKR-10G"];
  }
  return goldKarats.flatMap((karat) => [
    goldSymbol(karat, "TOLA"),
    goldSymbol(karat, "10G"),
  ]);
}

export function normalizeSarafaRows(
  category: SarafaCategory,
  rows: unknown[],
  input: {
    sourceName: string;
    sourceUrl: string;
    fetchedAt: string;
    karatPath?: string;
    tolaPricePath: string;
    tenGramPricePath: string;
    sourceTimestampPath: string;
  },
): unknown[] {
  const normalized: unknown[] = [];

  for (const row of rows) {
    if (!isJsonRecord(row)) {
      continue;
    }

    const sourceTimestamp = toIsoTimestamp(
      getPath(row, input.sourceTimestampPath),
    );
    if (category === "gold") {
      const karat = toNumber(getPath(row, input.karatPath ?? "karat"));
      if (karat === null || !goldKarats.some((validKarat) => validKarat === karat)) {
        continue;
      }

      const label = `${karat}K Gold`;
      const tolaPrice = toNumber(getPath(row, input.tolaPricePath));
      const tenGramPrice = toNumber(getPath(row, input.tenGramPricePath));
      if (tolaPrice !== null && tolaPrice > 0) {
        normalized.push({
          symbol: goldSymbol(karat, "TOLA"),
          category,
          marketScope: "sarafa",
          name: `${label} per Tola (Sarafa quotation)`,
          price: tolaPrice,
          currency: "PKR",
          unit: "PKR_per_tola",
          sourceName: input.sourceName,
          sourceUrl: input.sourceUrl,
          sourceTimestamp,
          fetchedAt: input.fetchedAt,
          pricePkr: tolaPrice,
          purityKarat: karat,
        });
      }
      if (tenGramPrice !== null && tenGramPrice > 0) {
        normalized.push({
          symbol: goldSymbol(karat, "10G"),
          category,
          marketScope: "sarafa",
          name: `${label} per 10 Grams (Sarafa quotation)`,
          price: tenGramPrice,
          currency: "PKR",
          unit: "PKR_per_10_grams",
          sourceName: input.sourceName,
          sourceUrl: input.sourceUrl,
          sourceTimestamp,
          fetchedAt: input.fetchedAt,
          pricePkr: tenGramPrice,
          purityKarat: karat,
        });
      }
      continue;
    }

    const tolaPrice = toNumber(getPath(row, input.tolaPricePath));
    const tenGramPrice = toNumber(getPath(row, input.tenGramPricePath));
    if (tolaPrice !== null && tolaPrice > 0) {
      normalized.push({
        symbol: "XAG-PKR-TOLA",
        category,
        marketScope: "sarafa",
        name: "Silver per Tola (Sarafa quotation)",
        price: tolaPrice,
        currency: "PKR",
        unit: "PKR_per_tola",
        sourceName: input.sourceName,
        sourceUrl: input.sourceUrl,
        sourceTimestamp,
        fetchedAt: input.fetchedAt,
        pricePkr: tolaPrice,
      });
    }
    if (tenGramPrice !== null && tenGramPrice > 0) {
      normalized.push({
        symbol: "XAG-PKR-10G",
        category,
        marketScope: "sarafa",
        name: "Silver per 10 Grams (Sarafa quotation)",
        price: tenGramPrice,
        currency: "PKR",
        unit: "PKR_per_10_grams",
        sourceName: input.sourceName,
        sourceUrl: input.sourceUrl,
        sourceTimestamp,
        fetchedAt: input.fetchedAt,
        pricePkr: tenGramPrice,
      });
    }
  }

  return normalized;
}

export class SarafaMarketDataProvider implements MarketDataProvider {
  readonly id: string;
  readonly marketScope = "sarafa" as const;
  readonly expectedSymbols: string[];

  constructor(
    readonly category: SarafaCategory,
    readonly role: ProviderRole,
  ) {
    this.id = `sarafa-${category}-${role}`;
    this.expectedSymbols = expectedSarafaSymbols(category);
  }

  private get prefix(): string {
    return `MARKET_DATA_${this.category.toUpperCase()}_SARAFA_${this.role.toUpperCase()}`;
  }

  isEnabled(): boolean {
    return Boolean(process.env[`${this.prefix}_URL`]?.trim());
  }

  async extract(): Promise<unknown[]> {
    const endpoint = configuredValue(this.prefix, "URL");
    const allowedHosts = (process.env.MARKET_DATA_ALLOWED_HOSTS ?? "")
      .split(",")
      .map((host) => host.trim().toLowerCase())
      .filter(Boolean);
    const url = assertAllowedSourceUrl(endpoint, allowedHosts);
    const sourceName = configuredValue(this.prefix, "SOURCE_NAME");
    const sourceUrl = publicSourceUrl(url.toString());
    const apiKey = process.env[`${this.prefix}_API_KEY`]?.trim();
    const apiKeyHeader = process.env[`${this.prefix}_API_KEY_HEADER`] ?? "authorization";
    const headers: HeadersInit = apiKey
      ? {
          [apiKeyHeader]:
            apiKeyHeader.toLowerCase() === "authorization" ? `Bearer ${apiKey}` : apiKey,
        }
      : {};
    const format = (process.env[`${this.prefix}_FORMAT`] ?? "json").toLowerCase();
    const input = {
      sourceName,
      sourceUrl,
      karatPath: process.env[`${this.prefix}_KARAT_PATH`] ?? "karat",
      tolaPricePath: process.env[`${this.prefix}_PER_TOLA_PATH`] ?? "per_tola",
      tenGramPricePath:
        process.env[`${this.prefix}_PER_10_GRAMS_PATH`] ?? "per_10_grams",
      sourceTimestampPath:
        process.env[`${this.prefix}_SOURCE_TIMESTAMP_PATH`] ?? "sourceTimestamp",
    };

    if (format === "json") {
      const payload = await fetchSourceJson(url, headers);
      const rowsPath = process.env[`${this.prefix}_ROWS_PATH`] ?? "data";
      const rows = getPath(payload, rowsPath);
      if (!Array.isArray(rows)) {
        throw new Error(`${this.id} expected an array at ${rowsPath}`);
      }
      return normalizeSarafaRows(this.category, rows, {
        ...input,
        fetchedAt: new Date().toISOString(),
      });
    }

    if (format === "html") {
      return this.extractHtml(url, headers, input);
    }

    throw new Error(`${this.prefix}_FORMAT must be either json or html`);
  }

  private async extractHtml(
    url: URL,
    headers: HeadersInit,
    input: SarafaInput,
  ): Promise<unknown[]> {
    const rowSelector = configuredValue(this.prefix, "ROW_SELECTOR");
    const timestampSelector = configuredValue(this.prefix, "SOURCE_TIMESTAMP_SELECTOR");
    const tolaSelector = configuredValue(this.prefix, "PER_TOLA_SELECTOR");
    const tenGramSelector = configuredValue(this.prefix, "PER_10_GRAMS_SELECTOR");
    const karatSelector =
      this.category === "gold"
        ? configuredValue(this.prefix, "KARAT_SELECTOR")
        : undefined;
    const htmlHeaders = new Headers(headers);
    htmlHeaders.set("accept", "text/html");
    const body = await fetchSourceText(url, htmlHeaders);
    const fetchedAt = new Date().toISOString();
    const $ = load(body);
    const rows: unknown[] = [];

    $(rowSelector)
      .slice(0, 1000)
      .each((_, row) => {
        const element = $(row);
        const record: Record<string, unknown> = {
          per_tola: element.find(tolaSelector).first().text().trim(),
          per_10_grams: element.find(tenGramSelector).first().text().trim(),
          sourceTimestamp: element.find(timestampSelector).first().text().trim(),
        };
        if (karatSelector) {
          record.karat = element.find(karatSelector).first().text().trim();
        }
        rows.push(record);
      });

    return normalizeSarafaRows(this.category, rows, {
      ...input,
      fetchedAt,
      karatPath: "karat",
      tolaPricePath: "per_tola",
      tenGramPricePath: "per_10_grams",
      sourceTimestampPath: "sourceTimestamp",
    });
  }
}
