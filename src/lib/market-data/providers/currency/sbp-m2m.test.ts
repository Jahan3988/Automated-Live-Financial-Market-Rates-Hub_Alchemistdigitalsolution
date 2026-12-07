import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { transformQuotes } from "../../transform";
import { marketQuoteSchema } from "../../types";
import { currencyProviders } from "./index";
import {
  extractSbpM2mPdfTextItems,
  parseSbpM2mPdf,
  parseSbpM2mTextItems,
  type SbpM2mPdfTextItem,
} from "./sbp-m2m";

const officialPdfUrl =
  "https://www.sbp.org.pk/assets/document/mark-to-market-revaluation-exchange-rate-04-december-2026.pdf";
const fixturePath = fileURLToPath(
  new URL(
    "../../../../../tests/fixtures/market-data/sbp-m2m-2026-12-04.pdf",
    import.meta.url,
  ),
);
const expectedRates = {
  USD: 276.3531,
  EUR: 298.5996,
  GBP: 357.3799,
  AED: 75.2452,
  SAR: 73.6245,
};

let fixtureBytes: Uint8Array;
let fixtureTextItems: SbpM2mPdfTextItem[];

function cloneItems(items: readonly SbpM2mPdfTextItem[]): SbpM2mPdfTextItem[] {
  return items.map((item) => ({ ...item }));
}

function lineItems(
  items: readonly SbpM2mPdfTextItem[],
  text: string,
): SbpM2mPdfTextItem[] {
  const marker = items.find((item) => item.text.trim() === text);
  if (!marker) {
    throw new Error(`Fixture does not contain ${text}`);
  }
  return items.filter((item) => Math.abs(item.y - marker.y) <= 0.75);
}

function nonEmptyByX(items: readonly SbpM2mPdfTextItem[]): SbpM2mPdfTextItem[] {
  return items
    .filter((item) => item.text.trim())
    .slice()
    .sort((left, right) => left.x - right.x);
}

beforeAll(async () => {
  fixtureBytes = new Uint8Array(await readFile(fixturePath));
  fixtureTextItems = await extractSbpM2mPdfTextItems(fixtureBytes);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("SBP M2M PDF parser", () => {
  it("extracts the publication date and only the five READY rates", async () => {
    const publication = await parseSbpM2mPdf(fixtureBytes);

    expect(publication.publicationDate).toBe("2026-12-04");
    expect(publication.readyRates).toEqual(expectedRates);
  });

  it("ignores every tenor column other than READY", () => {
    const changedTenors = cloneItems(fixtureTextItems);
    const currencyHeader = changedTenors.find(
      (item) => item.text.trim() === "CURRENCY",
    );
    const noteMarker = changedTenors.find((item) => item.text.trim() === "Note:");
    if (!currencyHeader || !noteMarker) {
      throw new Error("Fixture is missing its table boundaries");
    }

    const rows = new Map<number, SbpM2mPdfTextItem[]>();
    for (const item of changedTenors) {
      if (item.y < currencyHeader.y && item.y > noteMarker.y) {
        const row = rows.get(item.y) ?? [];
        row.push(item);
        rows.set(item.y, row);
      }
    }
    for (const row of rows.values()) {
      for (const cell of nonEmptyByX(row).slice(2)) {
        cell.text = "999999.0000";
      }
    }

    expect(parseSbpM2mTextItems(changedTenors).readyRates).toEqual(expectedRates);
  });

  it("rejects a zero READY rate", () => {
    const items = cloneItems(fixtureTextItems);
    const readyCell = nonEmptyByX(lineItems(items, "USD"))
      .filter((item) => /^\d+(?:\.\d+)?$/.test(item.text.trim()))[0];
    if (!readyCell) {
      throw new Error("Fixture USD row is missing its READY value");
    }
    readyCell.text = "0.0000";

    expect(() => parseSbpM2mTextItems(items)).toThrow(/READY value must be positive/);
  });

  it("rejects a missing READY value", () => {
    const items = cloneItems(fixtureTextItems);
    const readyCell = nonEmptyByX(lineItems(items, "USD"))
      .filter((item) => /^\d+(?:\.\d+)?$/.test(item.text.trim()))[0];
    if (!readyCell) {
      throw new Error("Fixture USD row is missing its READY value");
    }
    const readyCellIndex = items.indexOf(readyCell);
    items.splice(readyCellIndex, 1);

    expect(() => parseSbpM2mTextItems(items)).toThrow(
      /incomplete or unsupported currency row/,
    );
  });

  it("rejects a missing required currency", () => {
    const items = cloneItems(fixtureTextItems);
    const usdRowY = lineItems(items, "USD")[0]?.y;
    if (usdRowY === undefined) {
      throw new Error("Fixture is missing its USD row");
    }

    const withoutUsd = items.filter((item) => Math.abs(item.y - usdRowY) > 0.75);
    expect(() => parseSbpM2mTextItems(withoutUsd)).toThrow(
      /publication is missing USD/,
    );
  });

  it("rejects a currency row without its code", () => {
    const items = cloneItems(fixtureTextItems);
    const currencyCode = lineItems(items, "USD").find(
      (item) => item.text.trim() === "USD",
    );
    if (!currencyCode) {
      throw new Error("Fixture is missing its USD currency code");
    }
    currencyCode.text = "";

    expect(() => parseSbpM2mTextItems(items)).toThrow(
      /missing or invalid currency code/,
    );
  });

  it("rejects duplicate currency rows", () => {
    const items = cloneItems(fixtureTextItems);
    const usdRow = lineItems(items, "USD");
    items.push(...usdRow.map((item) => ({ ...item, y: 501 })));

    expect(() => parseSbpM2mTextItems(items)).toThrow(/duplicate USD rows/);
  });

  it("rejects invalid publication dates", () => {
    const items = cloneItems(fixtureTextItems);
    const dateItem = items.find((item) => item.text.trim() === "4-Dec-26");
    if (!dateItem) {
      throw new Error("Fixture is missing its publication date");
    }
    dateItem.text = "31-Feb-26";

    expect(() => parseSbpM2mTextItems(items)).toThrow(/publication date is invalid/);
  });

  it("rejects malformed PDFs and unsupported table layouts", async () => {
    await expect(
      parseSbpM2mPdf(new TextEncoder().encode("%PDF-1.7")),
    ).rejects.toThrow(/malformed|unreadable|valid PDF/);

    const items = cloneItems(fixtureTextItems);
    const tenor = items.find((item) => item.text.trim() === "1-WEEK");
    if (!tenor) {
      throw new Error("Fixture is missing its tenor header");
    }
    tenor.text = "NEXT TENOR";
    expect(() => parseSbpM2mTextItems(items)).toThrow(/unsupported tenor table layout/);
  });
});

describe("SBP M2M currency provider", () => {
  it("is registered, attributes benchmark quotes, leaves bid/ask empty, and preserves freshness checks", async () => {
    vi.stubEnv("MARKET_DATA_SBP_M2M_PDF_URL", officialPdfUrl);
    const responseBody = new ArrayBuffer(fixtureBytes.byteLength);
    new Uint8Array(responseBody).set(fixtureBytes);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(responseBody, {
        status: 200,
        headers: { "content-type": "application/pdf" },
      })),
    );

    const provider = currencyProviders.find(
      (candidate) => candidate.id === "sbp-m2m-pakistan-interbank",
    );
    if (!provider) {
      throw new Error("SBP M2M provider is not registered");
    }

    expect(provider.isEnabled?.()).toBe(true);
    const extractedQuotes = (await provider.extract()).map((quote) =>
      marketQuoteSchema.parse(quote),
    );
    expect(extractedQuotes).toHaveLength(5);
    expect(extractedQuotes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          symbol: "USD/PKR",
          marketScope: "pakistan_interbank",
          currency: "PKR",
          unit: "PKR_per_USD",
          price: expectedRates.USD,
          buyPrice: null,
          sellPrice: null,
          sourceName: "State Bank of Pakistan (M2M benchmark)",
          sourceStatus: "primary",
          sourceUrl: officialPdfUrl,
          sourceTimestamp: "2026-12-04T00:00:00.000Z",
          effectiveAt: "2026-12-04T00:00:00.000Z",
        }),
      ]),
    );
    expect(
      extractedQuotes.every(
        (quote) =>
          quote.name.includes("SBP M2M benchmark") &&
          quote.buyPrice === null &&
          quote.sellPrice === null,
      ),
    ).toBe(true);

    const freshQuotes = extractedQuotes.map((quote) => ({
      ...quote,
      fetchedAt: "2026-12-04T12:00:00.000Z",
    }));
    expect(
      transformQuotes(
        freshQuotes,
        "currency",
        Date.parse("2026-12-04T12:00:00.000Z"),
        24 * 60 * 60 * 1000,
      ).quotes,
    ).toHaveLength(5);

    const weekendQuotes = extractedQuotes.map((quote) => ({
      ...quote,
      fetchedAt: "2026-12-06T12:00:00.000Z",
    }));
    const weekendResult = transformQuotes(
      weekendQuotes,
      "currency",
      Date.parse("2026-12-06T12:00:00.000Z"),
      24 * 60 * 60 * 1000,
    );
    expect(weekendResult.quotes).toHaveLength(0);
    expect(weekendResult.rejected).toHaveLength(5);
    expect(weekendResult.rejected.every((reason) => reason.includes("is stale"))).toBe(
      true,
    );
  });

  it("remains disabled until an official PDF URL is manually configured", () => {
    vi.stubEnv("MARKET_DATA_SBP_M2M_PDF_URL", "");
    const provider = currencyProviders.find(
      (candidate) => candidate.id === "sbp-m2m-pakistan-interbank",
    );
    expect(provider?.isEnabled?.()).toBe(false);
  });
});
