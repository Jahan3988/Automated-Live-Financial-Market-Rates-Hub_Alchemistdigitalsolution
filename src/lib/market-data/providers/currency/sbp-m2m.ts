import {
  assertAllowedSourceUrl,
  fetchSourceBytes,
} from "../../http";
import type { MarketDataProvider, MarketQuote } from "../../types";
import { publicSourceUrl } from "../common";
import { pakistaniCurrencyCodes } from "../pakistani-currency";

const sourceName = "State Bank of Pakistan (M2M benchmark)";
const urlEnvironmentVariable = "MARKET_DATA_SBP_M2M_PDF_URL";
const maximumPdfBytes = 2 * 1024 * 1024;
const expectedRateColumns = [
  "READY",
  "1-WEEK",
  "2-WEEK",
  "1-MONTH",
  "2-MONTH",
  "3-MONTH",
  "4-MONTH",
  "5-MONTH",
  "6-MONTH",
  "9-MONTH",
  "1-YEAR",
] as const;
const currencyNames: Record<(typeof pakistaniCurrencyCodes)[number], string> = {
  USD: "US Dollar",
  EUR: "Euro",
  GBP: "British Pound",
  SAR: "Saudi Riyal",
  AED: "UAE Dirham",
};

export interface SbpM2mPdfTextItem {
  text: string;
  x: number;
  y: number;
}

export interface SbpM2mPublication {
  publicationDate: string;
  readyRates: Record<(typeof pakistaniCurrencyCodes)[number], number>;
}

interface TextLine {
  y: number;
  items: SbpM2mPdfTextItem[];
}

function groupTextLines(items: readonly SbpM2mPdfTextItem[]): TextLine[] {
  const sortedItems = items
    .filter(
      (item) =>
        item.text.trim().length > 0 &&
        Number.isFinite(item.x) &&
        Number.isFinite(item.y),
    )
    .slice()
    .sort((left, right) => right.y - left.y || left.x - right.x);
  const lines: TextLine[] = [];

  for (const item of sortedItems) {
    const currentLine = lines[lines.length - 1];
    if (!currentLine || Math.abs(currentLine.y - item.y) > 0.75) {
      lines.push({ y: item.y, items: [item] });
    } else {
      currentLine.items.push(item);
    }
  }

  return lines;
}

function lineText(line: TextLine): string[] {
  return line.items
    .slice()
    .sort((left, right) => left.x - right.x)
    .map((item) => item.text.trim())
    .filter(Boolean);
}

function parsePublicationDate(value: string): string {
  const match = /^(\d{1,2})-([A-Za-z]{3})-(\d{2}|\d{4})$/.exec(value);
  if (!match) {
    throw new Error("SBP M2M publication date has an unsupported format");
  }

  const months = [
    "jan", "feb", "mar", "apr", "may", "jun",
    "jul", "aug", "sep", "oct", "nov", "dec",
  ];
  const month = months.indexOf(match[2].toLowerCase());
  const day = Number(match[1]);
  const yearText = match[3];
  const year = yearText.length === 2 ? 2000 + Number(yearText) : Number(yearText);
  const date = new Date(Date.UTC(year, month, day));
  if (
    month < 0 ||
    year < 2000 ||
    year > 2100 ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month ||
    date.getUTCDate() !== day
  ) {
    throw new Error("SBP M2M publication date is invalid");
  }

  return date.toISOString().slice(0, 10);
}

function isRequiredCurrency(
  value: string,
): value is (typeof pakistaniCurrencyCodes)[number] {
  return pakistaniCurrencyCodes.some((code) => code === value);
}

export function parseSbpM2mTextItems(
  items: readonly SbpM2mPdfTextItem[],
): SbpM2mPublication {
  const lines = groupTextLines(items);
  const headerLines = lines.filter((line) => lineText(line).includes("CURRENCY"));
  const noteLines = lines.filter((line) => lineText(line).includes("Note:"));
  if (headerLines.length !== 1 || noteLines.length !== 1) {
    throw new Error("SBP M2M PDF has an unexpected table layout");
  }

  const headerLine = headerLines[0];
  const noteLine = noteLines[0];
  if (!headerLine || !noteLine || noteLine.y >= headerLine.y) {
    throw new Error("SBP M2M PDF has an unexpected table layout");
  }

  const header = lineText(headerLine);
  if (
    header.length !== expectedRateColumns.length + 1 ||
    header[0] !== "CURRENCY" ||
    expectedRateColumns.some((column, index) => header[index + 1] !== column)
  ) {
    throw new Error("SBP M2M PDF has an unsupported tenor table layout");
  }

  const dateItems = items
    .map((item) => item.text.trim())
    .filter((text) => /^\d{1,2}-[A-Za-z]{3}-\d{2,4}$/.test(text));
  if (dateItems.length !== 1 || !dateItems[0]) {
    throw new Error("SBP M2M PDF is missing its publication date");
  }
  const publicationDate = parsePublicationDate(dateItems[0]);

  const tableLines = lines.filter(
    (line) => line.y < headerLine.y && line.y > noteLine.y,
  );
  const ratesByCurrency = new Map<string, number>();
  const seenCurrencyCodes = new Set<string>();
  for (const line of tableLines) {
    const cells = lineText(line);
    const currencyCode = cells[0];
    if (!currencyCode || !/^[A-Z]{3}$/.test(currencyCode)) {
      throw new Error("SBP M2M PDF has a missing or invalid currency code");
    }
    if (cells.length !== expectedRateColumns.length + 1) {
      throw new Error("SBP M2M PDF has an incomplete or unsupported currency row");
    }
    if (seenCurrencyCodes.has(currencyCode)) {
      throw new Error(`SBP M2M PDF contains duplicate ${currencyCode} rows`);
    }
    seenCurrencyCodes.add(currencyCode);
    if (!isRequiredCurrency(currencyCode)) {
      continue;
    }

    const readyText = cells[1];
    if (!readyText || !/^\d+(?:\.\d+)?$/.test(readyText)) {
      throw new Error(`SBP M2M ${currencyCode} row is missing a valid READY value`);
    }
    const readyRate = Number(readyText);
    if (!Number.isFinite(readyRate) || readyRate <= 0) {
      throw new Error(`SBP M2M ${currencyCode} READY value must be positive`);
    }
    ratesByCurrency.set(currencyCode, readyRate);
  }

  function requiredReadyRate(
    currencyCode: (typeof pakistaniCurrencyCodes)[number],
  ): number {
    const rate = ratesByCurrency.get(currencyCode);
    if (rate === undefined) {
      throw new Error(`SBP M2M publication is missing ${currencyCode}`);
    }
    return rate;
  }

  return {
    publicationDate,
    readyRates: {
      USD: requiredReadyRate("USD"),
      EUR: requiredReadyRate("EUR"),
      GBP: requiredReadyRate("GBP"),
      SAR: requiredReadyRate("SAR"),
      AED: requiredReadyRate("AED"),
    },
  };
}

export async function extractSbpM2mPdfTextItems(
  pdfBytes: Uint8Array,
): Promise<SbpM2mPdfTextItem[]> {
  if (
    pdfBytes.byteLength < 8 ||
    pdfBytes.byteLength > maximumPdfBytes ||
    new TextDecoder().decode(pdfBytes.subarray(0, 5)) !== "%PDF-"
  ) {
    throw new Error("SBP M2M response is not a valid PDF within the size limit");
  }

  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const loadingTask = pdfjs.getDocument({
    data: pdfBytes.slice(),
    disableFontFace: true,
    isEvalSupported: false,
    stopAtErrors: true,
    useSystemFonts: true,
    useWasm: false,
    verbosity: 0,
  });
  let document: Awaited<typeof loadingTask.promise> | undefined;

  try {
    document = await loadingTask.promise;
    if (document.numPages !== 1) {
      throw new Error("SBP M2M PDF has an unsupported page count");
    }

    const page = await document.getPage(1);
    const textContent = await page.getTextContent();
    const textItems: SbpM2mPdfTextItem[] = [];
    for (const item of textContent.items) {
      if (!("str" in item) || !("transform" in item)) {
        continue;
      }
      const x = item.transform[4];
      const y = item.transform[5];
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        throw new Error("SBP M2M PDF contains invalid text positioning");
      }
      textItems.push({ text: item.str, x, y });
    }
    if (textItems.length === 0) {
      throw new Error("SBP M2M PDF contains no readable text");
    }
    return textItems;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("SBP M2M PDF has an unsupported")) {
      throw error;
    }
    throw new Error("SBP M2M PDF is malformed or its text layer is unreadable", {
      cause: error,
    });
  } finally {
    if (document) {
      await document.destroy();
    } else {
      await loadingTask.destroy();
    }
  }
}

export async function parseSbpM2mPdf(
  pdfBytes: Uint8Array,
): Promise<SbpM2mPublication> {
  const textItems = await extractSbpM2mPdfTextItems(pdfBytes);
  return parseSbpM2mTextItems(textItems);
}

function sourcePdfUrl(): URL | null {
  const value = process.env[urlEnvironmentVariable]?.trim();
  if (!value) {
    return null;
  }

  const url = assertAllowedSourceUrl(value, ["www.sbp.org.pk"]);
  if (
    url.search ||
    url.hash ||
    !/^\/assets\/document\/mark-to-market-revaluation-exchange-rate-[\w-]+\.pdf$/i.test(
      url.pathname,
    )
  ) {
    throw new Error(
      `${urlEnvironmentVariable} must point to an official SBP M2M PDF`,
    );
  }
  return url;
}

export class SbpM2mCurrencyProvider implements MarketDataProvider {
  readonly id = "sbp-m2m-pakistan-interbank";
  readonly category = "currency" as const;
  readonly role = "primary" as const;
  readonly marketScope = "pakistan_interbank" as const;
  readonly expectedSymbols = pakistaniCurrencyCodes.map((code) => `${code}/PKR`);

  isEnabled(): boolean {
    return Boolean(process.env[urlEnvironmentVariable]?.trim());
  }

  async extract(): Promise<unknown[]> {
    const url = sourcePdfUrl();
    if (!url) {
      throw new Error(`${urlEnvironmentVariable} is required for the SBP M2M provider`);
    }

    const sourceUrl = publicSourceUrl(url.toString());
    const pdfBytes = await fetchSourceBytes(url, { accept: "application/pdf" });
    const publication = await parseSbpM2mPdf(pdfBytes);
    const fetchedAt = new Date().toISOString();
    const sourceDateAnchor = `${publication.publicationDate}T00:00:00.000Z`;

    return pakistaniCurrencyCodes.map((currencyCode): MarketQuote => ({
      symbol: `${currencyCode}/PKR`,
      category: this.category,
      marketScope: this.marketScope,
      name: `${currencyNames[currencyCode]} / PKR (SBP M2M benchmark; publication date ${publication.publicationDate})`,
      price: publication.readyRates[currencyCode],
      currency: "PKR",
      unit: `PKR_per_${currencyCode}`,
      sourceName,
      sourceStatus: "primary",
      sourceUrl,
      sourceTimestamp: sourceDateAnchor,
      effectiveAt: sourceDateAnchor,
      fetchedAt,
      pricePkr: publication.readyRates[currencyCode],
      buyPrice: null,
      sellPrice: null,
    }));
  }
}
