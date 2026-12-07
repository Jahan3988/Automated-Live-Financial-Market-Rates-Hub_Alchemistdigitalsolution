import { load } from "cheerio";
import {
  assertAllowedSourceUrl,
  fetchSourceJson,
  fetchSourceText,
} from "../http";
import type {
  MarketCategory,
  MarketDataProvider,
  MarketScope,
  ProviderRole,
  StockMarketStatus,
} from "../types";

export type JsonRecord = Record<string, unknown>;

const petroleumSymbols = [
  "PETROL_SUPER",
  "HIGH_SPEED_DIESEL",
  "KEROSENE_OIL",
  "LIGHT_DIESEL_OIL",
];
const stockSymbols = ["KSE-100"];

export function normalizeMarketStatus(value: unknown): StockMarketStatus | null {
  if (typeof value !== "string" || !value.trim()) {
    return null;
  }

  const status = value.trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
  if (["open", "market open", "trading", "trading open", "continuous trading"].includes(status)) {
    return "open";
  }
  if (["closed", "market closed", "trading closed"].includes(status)) {
    return "closed";
  }
  if (["pre open", "preopening", "pre opening"].includes(status)) {
    return "pre_open";
  }
  if (["post close", "post market", "after hours"].includes(status)) {
    return "post_close";
  }
  if (["halted", "suspended", "suspension"].includes(status)) {
    return "halted";
  }
  if (status === "unknown") {
    return "unknown";
  }
  if (status === "unavailable") {
    return "unavailable";
  }
  return null;
}

export function isJsonRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function getPath(value: unknown, path: string): unknown {
  if (!path) {
    return value;
  }
  return path.split(".").reduce<unknown>((current, key) => {
    if (!isJsonRecord(current)) {
      return undefined;
    }
    return current[key];
  }, value);
}

export function toNumber(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value !== "string") {
    return null;
  }

  const cleaned = value.trim().replace(/^[^\d+-]+|[^\d.)]+$/g, "");
  if (!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(cleaned)) {
    return null;
  }
  const parsed = Number(cleaned.replace(/,/g, ""));
  return Number.isFinite(parsed) ? parsed : null;
}

export function toIsoTimestamp(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") {
    return null;
  }

  if (typeof value === "number" || /^\d{10,13}$/.test(value)) {
    const numeric = Number(value);
    const milliseconds = numeric < 100_000_000_000 ? numeric * 1000 : numeric;
    const date = new Date(milliseconds);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }

  const dateValue = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? `${value}T00:00:00Z`
    : value;
  if (!/(?:Z|[+-]\d{2}:\d{2})$/i.test(dateValue)) {
    return null;
  }
  const date = new Date(dateValue);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function publicSourceUrl(value: string): string {
  const url = new URL(value);
  url.username = "";
  url.password = "";
  for (const key of [...url.searchParams.keys()]) {
    if (/^(?:api[_-]?key|key|token|access[_-]?token|authorization)$/i.test(key)) {
      url.searchParams.delete(key);
    }
  }
  url.hash = "";
  return url.toString();
}

function requiredEnvironment(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is required for this provider`);
  }
  return value;
}

function optionalNumber(record: unknown, path: string | undefined): number | null {
  if (!path) {
    return null;
  }
  return toNumber(getPath(record, path));
}

export class ConfiguredMarketDataProvider implements MarketDataProvider {
  readonly id: string;

  constructor(
    readonly category: MarketCategory,
    readonly role: ProviderRole,
  ) {
    this.id = `configured-${category}-${role}`;
  }

  isEnabled(): boolean {
    return Boolean(
      process.env[`MARKET_DATA_${this.category.toUpperCase()}_${this.role.toUpperCase()}_URL`]
        ?.trim(),
    );
  }

  get marketScope(): MarketScope | undefined {
    const scope =
      process.env[
        `MARKET_DATA_${this.category.toUpperCase()}_${this.role.toUpperCase()}_MARKET_SCOPE`
      ];
    return scope === "international" ||
      scope === "pakistan_interbank" ||
      scope === "pakistan_open" ||
      scope === "pakistan_national" ||
      scope === "sarafa"
      ? scope
      : undefined;
  }

  get expectedSymbols(): string[] {
    const prefix = `MARKET_DATA_${this.category.toUpperCase()}_${this.role.toUpperCase()}`;
    const configuredSymbols = (process.env[`${prefix}_EXPECTED_SYMBOLS`] ?? "")
      .split(",")
      .map((symbol) => symbol.trim().toUpperCase())
      .filter(Boolean);
    return configuredSymbols.length > 0
      ? configuredSymbols
      : this.category === "petroleum"
        ? petroleumSymbols
        : this.category === "stock"
          ? stockSymbols
        : [];
  }

  async extract(): Promise<unknown[]> {
    const prefix = `MARKET_DATA_${this.category.toUpperCase()}_${this.role.toUpperCase()}`;
    const endpoint = requiredEnvironment(`${prefix}_URL`);
    const allowedHosts = (process.env.MARKET_DATA_ALLOWED_HOSTS ?? "")
      .split(",")
      .map((host) => host.trim().toLowerCase())
      .filter(Boolean);
    const url = assertAllowedSourceUrl(endpoint, allowedHosts);
    const format = (process.env[`${prefix}_FORMAT`] ?? "json").toLowerCase();
    const sourceName = requiredEnvironment(`${prefix}_SOURCE_NAME`);
    const marketScope = requiredEnvironment(`${prefix}_MARKET_SCOPE`);
    const currency = requiredEnvironment(`${prefix}_CURRENCY`).toUpperCase();
    const unit = requiredEnvironment(`${prefix}_UNIT`);
    const apiKey = process.env[`${prefix}_API_KEY`]?.trim();
    const apiKeyHeader = process.env[`${prefix}_API_KEY_HEADER`] ?? "authorization";
    const headers: HeadersInit = apiKey
      ? {
          [apiKeyHeader]:
            apiKeyHeader.toLowerCase() === "authorization" ? `Bearer ${apiKey}` : apiKey,
        }
      : {};
    const sourceUrl = publicSourceUrl(url.toString());

    if (format === "json") {
      const payload = await fetchSourceJson(url, headers);
      const rowsPath = process.env[`${prefix}_ROWS_PATH`] ?? "data";
      const rows = getPath(payload, rowsPath);
      if (!Array.isArray(rows)) {
        throw new Error(`${this.id} expected an array at ${rowsPath}`);
      }

      const symbolPath = process.env[`${prefix}_SYMBOL_PATH`] ?? "symbol";
      const namePath = process.env[`${prefix}_NAME_PATH`] ?? "name";
      const pricePath = process.env[`${prefix}_PRICE_PATH`] ?? "price";
      const sourceTimestampPath =
        process.env[`${prefix}_SOURCE_TIMESTAMP_PATH`] ?? "sourceTimestamp";
      const fetchedAt = new Date().toISOString();

      return rows.map((row) => {
        const symbolValue = getPath(row, symbolPath);
        const symbol = typeof symbolValue === "string" ? symbolValue.trim() : "";
        const nameValue = getPath(row, namePath);
        const name = typeof nameValue === "string" && nameValue.trim() ? nameValue.trim() : symbol;
        const price = toNumber(getPath(row, pricePath));
        const previousClose =
          this.category === "stock"
            ? optionalNumber(
                row,
                process.env[`${prefix}_PREVIOUS_CLOSE_PATH`] ?? "previousClose",
              )
            : null;
        const marketStatus =
          this.category === "stock"
            ? normalizeMarketStatus(
                getPath(
                  row,
                  process.env[`${prefix}_MARKET_STATUS_PATH`] ?? "marketStatus",
                ),
              )
            : null;
        const sourceChangeValue = optionalNumber(
          row,
          process.env[`${prefix}_CHANGE_VALUE_PATH`],
        );
        const sourceChangePercent = optionalNumber(
          row,
          process.env[`${prefix}_CHANGE_PERCENT_PATH`],
        );
        const quoteCurrencyValue = getPath(row, process.env[`${prefix}_CURRENCY_PATH`] ?? "");
        const quoteCurrency =
          typeof quoteCurrencyValue === "string"
            ? quoteCurrencyValue.toUpperCase()
            : currency;
        const sourceTimestamp = toIsoTimestamp(getPath(row, sourceTimestampPath));

        return {
          symbol,
          category: this.category,
          marketScope,
          name,
          price,
          currency: quoteCurrency,
          unit,
          sourceName,
          sourceStatus: this.role,
          sourceUrl,
          sourceTimestamp,
          fetchedAt,
          priceUsd:
            optionalNumber(row, process.env[`${prefix}_PRICE_USD_PATH`]) ??
            (quoteCurrency === "USD" ? price : null),
          pricePkr:
            optionalNumber(row, process.env[`${prefix}_PRICE_PKR_PATH`]) ??
            (quoteCurrency === "PKR" ? price : null),
          buyPrice: optionalNumber(row, process.env[`${prefix}_BUY_PRICE_PATH`]),
          sellPrice: optionalNumber(row, process.env[`${prefix}_SELL_PRICE_PATH`]),
          changeValue:
            this.category === "stock" && price !== null && previousClose !== null
              ? sourceChangeValue ?? price - previousClose
              : sourceChangeValue,
          changePercent:
            this.category === "stock" && price !== null && previousClose !== null && previousClose > 0
              ? sourceChangePercent ?? ((price - previousClose) / previousClose) * 100
              : sourceChangePercent,
          ...(this.category === "stock" ? { previousClose, marketStatus } : {}),
        };
      });
    }

    if (format === "html") {
      return this.extractHtml(url, headers, {
        prefix,
        marketScope,
        sourceName,
        sourceUrl,
        currency,
        unit,
      });
    }

    throw new Error(`${prefix}_FORMAT must be either json or html`);
  }

  private async extractHtml(
    url: URL,
    headers: HeadersInit,
    metadata: {
      prefix: string;
      marketScope: string;
      sourceName: string;
      sourceUrl: string;
      currency: string;
      unit: string;
    },
  ): Promise<unknown[]> {
    const rowSelector = requiredEnvironment(`${metadata.prefix}_ROW_SELECTOR`);
    const symbolSelector = requiredEnvironment(`${metadata.prefix}_SYMBOL_SELECTOR`);
    const priceSelector = requiredEnvironment(`${metadata.prefix}_PRICE_SELECTOR`);
    const timestampSelector = requiredEnvironment(
      `${metadata.prefix}_SOURCE_TIMESTAMP_SELECTOR`,
    );
    const previousCloseSelector =
      this.category === "stock"
        ? process.env[`${metadata.prefix}_PREVIOUS_CLOSE_SELECTOR`]?.trim()
        : undefined;
    const marketStatusSelector =
      this.category === "stock"
        ? process.env[`${metadata.prefix}_MARKET_STATUS_SELECTOR`]?.trim()
        : undefined;
    const htmlHeaders = new Headers(headers);
    htmlHeaders.set("accept", "text/html");
    const body = await fetchSourceText(url, htmlHeaders);
    const $ = load(body);
    const fetchedAt = new Date().toISOString();
    const records: unknown[] = [];

    $(rowSelector)
      .slice(0, 1000)
      .each((_, row) => {
        const element = $(row);
        const symbol = element.find(symbolSelector).first().text().trim();
        const price = toNumber(element.find(priceSelector).first().text());
        const timestampText = element.find(timestampSelector).first().text().trim();
        const sourceTimestamp = toIsoTimestamp(timestampText);
        if (!symbol || price === null) {
          return;
        }

        const previousClose = previousCloseSelector
          ? toNumber(element.find(previousCloseSelector).first().text())
          : null;
        const marketStatus = marketStatusSelector
          ? normalizeMarketStatus(
              element.find(marketStatusSelector).first().text().trim(),
            )
          : null;
        records.push({
          symbol,
          category: this.category,
          marketScope: metadata.marketScope,
          name: symbol,
          price,
          currency: metadata.currency,
          unit: metadata.unit,
          sourceName: metadata.sourceName,
          sourceStatus: this.role,
          sourceUrl: metadata.sourceUrl,
          sourceTimestamp,
          fetchedAt,
          priceUsd: metadata.currency === "USD" ? price : null,
          pricePkr: metadata.currency === "PKR" ? price : null,
          ...(this.category === "stock"
            ? {
                previousClose,
                marketStatus,
                changeValue:
                  previousClose === null ? null : price - previousClose,
                changePercent:
                  previousClose === null || previousClose <= 0
                    ? null
                    : ((price - previousClose) / previousClose) * 100,
              }
            : {}),
        });
      });

    return records;
  }
}
