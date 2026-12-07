import { load } from "cheerio";
import {
  assertAllowedSourceUrl,
  fetchSourceJson,
  fetchSourceText,
} from "../http";
import type {
  MarketDataProvider,
  MarketQuote,
  ProviderRole,
} from "../types";
import {
  getPath,
  isJsonRecord,
  publicSourceUrl,
  toIsoTimestamp,
  toNumber,
} from "./common";

export const pakistaniCurrencyCodes = ["USD", "EUR", "GBP", "SAR", "AED"] as const;

const currencyNames: Record<(typeof pakistaniCurrencyCodes)[number], string> = {
  USD: "US Dollar",
  EUR: "Euro",
  GBP: "British Pound",
  SAR: "Saudi Riyal",
  AED: "UAE Dirham",
};

const forexPkUrls: Record<
  "pakistan_interbank" | "pakistan_open",
  string
> = {
  pakistan_interbank: "https://www.forex.pk/inter_bank_rates.asp",
  pakistan_open: "https://www.forex.pk/open_market_rates.asp",
};

function isPakistaniCurrencyCode(
  value: string,
): value is (typeof pakistaniCurrencyCodes)[number] {
  return pakistaniCurrencyCodes.some((code) => code === value);
}

export function parsePakistaniMarketTimestamp(value: string): string | null {
  const directTimestamp = toIsoTimestamp(value.trim());
  if (directTimestamp) {
    return directTimestamp;
  }

  const match = value.match(
    /as on\s+\w{3},\s+([a-z]{3})\s+(\d{1,2})\s+(\d{4}),\s+(\d{1,2}):(\d{2})\s+pst\s+\(gmt\+5\)/i,
  );
  if (!match) {
    return null;
  }

  const months = [
    "jan", "feb", "mar", "apr", "may", "jun",
    "jul", "aug", "sep", "oct", "nov", "dec",
  ];
  const month = months.indexOf(match[1].toLowerCase());
  const day = Number(match[2]);
  const year = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  if (
    month < 0 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59
  ) {
    return null;
  }

  const timestamp = Date.UTC(year, month, day, hour - 5, minute);
  const parsed = new Date(timestamp);
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month ||
    parsed.getUTCDate() !== day
  ) {
    return null;
  }
  return parsed.toISOString();
}

function buildLocalQuote(input: {
  symbol: string;
  marketScope: "pakistan_interbank" | "pakistan_open";
  role: ProviderRole;
  name?: string;
  buyPrice: number | null;
  sellPrice: number | null;
  sourceName: string;
  sourceUrl: string;
  sourceTimestamp: string | null;
  fetchedAt: string;
}): MarketQuote | null {
  const symbol = input.symbol.trim().toUpperCase();
  if (
    !isPakistaniCurrencyCode(symbol) ||
    input.buyPrice === null ||
    input.sellPrice === null ||
    input.buyPrice <= 0 ||
    input.sellPrice < input.buyPrice
  ) {
    return null;
  }

  const price = Number(((input.buyPrice + input.sellPrice) / 2).toFixed(10));
  return {
    symbol: `${symbol}/PKR`,
    category: "currency",
    marketScope: input.marketScope,
    name: `${input.name?.trim() || currencyNames[symbol]} / PKR`,
    price,
    currency: "PKR",
    unit: `PKR_per_${symbol}`,
    sourceName: input.sourceName,
    sourceStatus: input.role,
    sourceUrl: input.sourceUrl,
    sourceTimestamp: input.sourceTimestamp,
    fetchedAt: input.fetchedAt,
    buyPrice: input.buyPrice,
    sellPrice: input.sellPrice,
    pricePkr: price,
  };
}

export function normalizePakistaniCurrencyRows(input: {
  rows: unknown[];
  marketScope: "pakistan_interbank" | "pakistan_open";
  role: ProviderRole;
  symbolPath: string;
  namePath?: string;
  buyPricePath: string;
  sellPricePath: string;
  sourceTimestampPath: string;
  sourceName: string;
  sourceUrl: string;
  fetchedAt: string;
}): MarketQuote[] {
  const quotes: MarketQuote[] = [];

  for (const row of input.rows) {
    if (!isJsonRecord(row)) {
      continue;
    }

    const symbolValue = getPath(row, input.symbolPath);
    if (typeof symbolValue !== "string") {
      continue;
    }

    const nameValue = input.namePath ? getPath(row, input.namePath) : undefined;
    const quote = buildLocalQuote({
      symbol: symbolValue,
      marketScope: input.marketScope,
      role: input.role,
      name: typeof nameValue === "string" ? nameValue : undefined,
      buyPrice: toNumber(getPath(row, input.buyPricePath)),
      sellPrice: toNumber(getPath(row, input.sellPricePath)),
      sourceName: input.sourceName,
      sourceUrl: input.sourceUrl,
      sourceTimestamp: parsePakistaniMarketTimestamp(
        String(getPath(row, input.sourceTimestampPath) ?? ""),
      ),
      fetchedAt: input.fetchedAt,
    });
    if (quote) {
      quotes.push(quote);
    }
  }

  return quotes;
}

export function normalizeForexPkHtml(
  html: string,
  input: {
    marketScope: "pakistan_interbank" | "pakistan_open";
    role: ProviderRole;
    sourceName: string;
    sourceUrl: string;
    fetchedAt: string;
  },
): MarketQuote[] {
  const $ = load(html);
  const pageText = $("body").text();
  const timestampMatch = pageText.match(
    /as on\s+\w{3},\s+[a-z]{3}\s+\d{1,2}\s+\d{4},\s+\d{1,2}:\d{2}\s+pst\s+\(gmt\+5\)/i,
  );
  const sourceTimestamp = timestampMatch
    ? parsePakistaniMarketTimestamp(timestampMatch[0])
    : null;
  const quotesBySymbol = new Map<string, MarketQuote>();
  const processedTables = new WeakSet<object>();

  $("tr").each((_, headerRow) => {
    const headerCells = $(headerRow).children("td, th");
    const headers = headerCells
      .map((__, cell) => $(cell).text().replace(/\s+/g, " ").trim().toLowerCase())
      .get();
    const symbolIndex = headers.findIndex((header) => header === "symbol");
    const buyIndex = headers.findIndex((header) => header.includes("buying"));
    const sellIndex = headers.findIndex((header) => header.includes("selling"));
    if (symbolIndex < 0 || buyIndex < 0 || sellIndex < 0) {
      return;
    }

    const table = $(headerRow).closest("table");
    const tableElement = table.get(0);
    if (!tableElement || processedTables.has(tableElement)) {
      return;
    }
    processedTables.add(tableElement);

    table.find("tr").each((__, row) => {
      if ($(row).closest("table").get(0) !== tableElement) {
        return;
      }

      const cells = $(row).children("td, th");
      const symbol = cells.eq(symbolIndex).text().trim().toUpperCase();
      const quote = buildLocalQuote({
        symbol,
        marketScope: input.marketScope,
        role: input.role,
        buyPrice: toNumber(cells.eq(buyIndex).text()),
        sellPrice: toNumber(cells.eq(sellIndex).text()),
        sourceName: input.sourceName,
        sourceUrl: input.sourceUrl,
        sourceTimestamp,
        fetchedAt: input.fetchedAt,
      });
      if (quote && !quotesBySymbol.has(quote.symbol)) {
        quotesBySymbol.set(quote.symbol, quote);
      }
    });
  });

  return [...quotesBySymbol.values()];
}

function readConfiguredPath(prefix: string, suffix: string, fallback: string): string {
  return process.env[`${prefix}_${suffix}`]?.trim() || fallback;
}

function isForexPkUrl(value: string): boolean {
  try {
    const hostname = new URL(value).hostname.toLowerCase();
    return hostname === "forex.pk" || hostname.endsWith(".forex.pk");
  } catch {
    return false;
  }
}

function forexPkAccessPermitted(): boolean {
  return process.env.MARKET_DATA_CURRENCY_FOREXPK_PERMITTED?.trim().toLowerCase() === "true";
}

export class PakistaniCurrencyProvider implements MarketDataProvider {
  readonly id: string;
  readonly category = "currency" as const;
  readonly expectedSymbols = pakistaniCurrencyCodes.map((code) => `${code}/PKR`);

  constructor(
    readonly marketScope: "pakistan_interbank" | "pakistan_open",
    readonly role: ProviderRole,
  ) {
    this.id = `pakistani-currency-${marketScope}-${role}`;
  }

  private get prefix(): string {
    return `MARKET_DATA_CURRENCY_${this.marketScope.toUpperCase()}_${this.role.toUpperCase()}`;
  }

  isEnabled(): boolean {
    const configuredUrl = process.env[`${this.prefix}_URL`]?.trim();
    if (configuredUrl) {
      if (
        isForexPkUrl(configuredUrl) &&
        !forexPkAccessPermitted()
      ) {
        return false;
      }
      return true;
    }
    return (
      this.role === "primary" &&
      forexPkAccessPermitted()
    );
  }

  async extract(): Promise<unknown[]> {
    const configuredScope = process.env[`${this.prefix}_MARKET_SCOPE`]?.trim();
    if (configuredScope && configuredScope !== this.marketScope) {
      throw new Error(
        `${this.prefix}_MARKET_SCOPE must match ${this.marketScope}`,
      );
    }

    const configuredUrl = process.env[`${this.prefix}_URL`]?.trim();
    const endpoint =
      configuredUrl ||
      (this.role === "primary" &&
      process.env.MARKET_DATA_CURRENCY_FOREXPK_PERMITTED === "true"
        ? forexPkUrls[this.marketScope]
        : "");
    if (!endpoint) {
      throw new Error(`${this.prefix}_URL is required for this fallback provider`);
    }

    const builtInUrl = !configuredUrl;
    const isForexPk = isForexPkUrl(endpoint);
    if (
      isForexPk &&
      !forexPkAccessPermitted()
    ) {
      throw new Error(
        "Forex.pk may only be accessed after prior written permission is obtained",
      );
    }
    const allowedHosts = isForexPk
      ? [new URL(endpoint).hostname]
      : (process.env.MARKET_DATA_ALLOWED_HOSTS ?? "")
          .split(",")
          .map((host) => host.trim().toLowerCase())
          .filter(Boolean);
    const url = assertAllowedSourceUrl(endpoint, allowedHosts);
    const sourceUrl = publicSourceUrl(url.toString());
    const sourceName =
      process.env[`${this.prefix}_SOURCE_NAME`]?.trim() ||
      (builtInUrl && isForexPk ? "Forex.pk" : "");
    if (!sourceName) {
      throw new Error(`${this.prefix}_SOURCE_NAME is required`);
    }

    const apiKey = process.env[`${this.prefix}_API_KEY`]?.trim();
    const apiKeyHeader = process.env[`${this.prefix}_API_KEY_HEADER`] ?? "authorization";
    const headers: HeadersInit = apiKey
      ? {
          [apiKeyHeader]:
            apiKeyHeader.toLowerCase() === "authorization" ? `Bearer ${apiKey}` : apiKey,
        }
      : {};
    const format = (
      process.env[`${this.prefix}_FORMAT`] ??
      (builtInUrl && isForexPk ? "forex-pk-html" : "json")
    ).toLowerCase();

    if (format === "forex-pk-html") {
      if (!isForexPk) {
        throw new Error(`${this.prefix}_FORMAT=forex-pk-html is reserved for the built-in adapter`);
      }
      const htmlHeaders = new Headers(headers);
      htmlHeaders.set("accept", "text/html");
      const html = await fetchSourceText(url, htmlHeaders);
      return normalizeForexPkHtml(html, {
        marketScope: this.marketScope,
        role: this.role,
        sourceName,
        sourceUrl,
        fetchedAt: new Date().toISOString(),
      });
    }

    if (format === "html") {
      return this.extractConfiguredHtml(url, headers, {
        sourceName,
        sourceUrl,
      });
    }

    if (format === "json") {
      const payload = await fetchSourceJson(url, headers);
      const rowsPath = readConfiguredPath(this.prefix, "ROWS_PATH", "data");
      const rows = getPath(payload, rowsPath);
      if (!Array.isArray(rows)) {
        throw new Error(`${this.id} expected an array at ${rowsPath}`);
      }

      return normalizePakistaniCurrencyRows({
        rows,
        marketScope: this.marketScope,
        role: this.role,
        symbolPath: readConfiguredPath(this.prefix, "SYMBOL_PATH", "symbol"),
        namePath: process.env[`${this.prefix}_NAME_PATH`]?.trim(),
        buyPricePath: readConfiguredPath(this.prefix, "BUY_PRICE_PATH", "buy"),
        sellPricePath: readConfiguredPath(this.prefix, "SELL_PRICE_PATH", "sell"),
        sourceTimestampPath: readConfiguredPath(
          this.prefix,
          "SOURCE_TIMESTAMP_PATH",
          "sourceTimestamp",
        ),
        sourceName,
        sourceUrl,
        fetchedAt: new Date().toISOString(),
      });
    }

    throw new Error(`${this.prefix}_FORMAT must be json or html`);
  }

  private async extractConfiguredHtml(
    url: URL,
    headers: HeadersInit,
    source: { sourceName: string; sourceUrl: string },
  ): Promise<MarketQuote[]> {
    const rowSelector = process.env[`${this.prefix}_ROW_SELECTOR`]?.trim();
    const symbolSelector = process.env[`${this.prefix}_SYMBOL_SELECTOR`]?.trim();
    const buySelector = process.env[`${this.prefix}_BUY_PRICE_SELECTOR`]?.trim();
    const sellSelector = process.env[`${this.prefix}_SELL_PRICE_SELECTOR`]?.trim();
    const timestampSelector =
      process.env[`${this.prefix}_SOURCE_TIMESTAMP_SELECTOR`]?.trim();
    if (!rowSelector || !symbolSelector || !buySelector || !sellSelector || !timestampSelector) {
      throw new Error(`${this.prefix} requires row, symbol, buy, sell, and timestamp selectors`);
    }

    const htmlHeaders = new Headers(headers);
    htmlHeaders.set("accept", "text/html");
    const html = await fetchSourceText(url, htmlHeaders);
    const $ = load(html);
    const fetchedAt = new Date().toISOString();
    const timestamp = parsePakistaniMarketTimestamp(
      $(timestampSelector).first().text().trim(),
    );
    const rows: unknown[] = [];
    $(rowSelector)
      .slice(0, 1000)
      .each((_, row) => {
        const element = $(row);
        rows.push({
          symbol: element.find(symbolSelector).first().text().trim(),
          buy: element.find(buySelector).first().text().trim(),
          sell: element.find(sellSelector).first().text().trim(),
          sourceTimestamp: timestamp,
        });
      });

    return normalizePakistaniCurrencyRows({
      rows,
      marketScope: this.marketScope,
      role: this.role,
      symbolPath: "symbol",
      buyPricePath: "buy",
      sellPricePath: "sell",
      sourceTimestampPath: "sourceTimestamp",
      ...source,
      fetchedAt,
    });
  }
}
