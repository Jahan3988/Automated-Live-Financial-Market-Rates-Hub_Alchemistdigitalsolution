import type {
  MarketDataProvider,
  ProviderRole,
} from "../../types";
import {
  ConfiguredMarketDataProvider,
  isJsonRecord,
  normalizeMarketStatus,
  toNumber,
} from "../common";

const expectedSymbols = ["KSE-100"] as const;
const kse100Aliases = new Set([
  "KSE-100",
  "KSE100",
  "KSE-100-INDEX",
  "KSE100-INDEX",
]);

function normalizeKse100Quote(record: unknown): unknown {
  if (!isJsonRecord(record)) {
    return record;
  }

  const sourceSymbol =
    typeof record.symbol === "string"
      ? record.symbol.trim().toUpperCase().replace(/[\s_]+/g, "-")
      : "";
  const isKse100 = kse100Aliases.has(sourceSymbol);
  const price = toNumber(record.price);
  const previousClose = toNumber(record.previousClose);
  const sourceChangeValue = toNumber(record.changeValue);
  const sourceChangePercent = toNumber(record.changePercent);
  const changeValue =
    sourceChangeValue ??
    (price !== null && previousClose !== null ? price - previousClose : null);
  const changePercent =
    sourceChangePercent ??
    (price !== null && previousClose !== null && previousClose > 0
      ? ((price - previousClose) / previousClose) * 100
      : null);

  return {
    ...record,
    symbol: isKse100 ? "KSE-100" : sourceSymbol,
    category: "stock",
    marketScope: "pakistan_national",
    name: "PSX KSE-100 Index",
    price,
    currency: "XXX",
    unit: "index_points",
    priceUsd: null,
    pricePkr: null,
    previousClose,
    changeValue,
    changePercent,
    marketStatus: normalizeMarketStatus(record.marketStatus),
  };
}

export class ConfiguredKse100Provider extends ConfiguredMarketDataProvider {
  override readonly id: string;

  constructor(role: ProviderRole) {
    super("stock", role);
    this.id = `configured-kse100-${role}`;
  }

  override get expectedSymbols(): string[] {
    return [...expectedSymbols];
  }

  override async extract(): Promise<unknown[]> {
    const records = await super.extract();
    return records.map(normalizeKse100Quote);
  }
}

export class UnverifiedPsxDpsProvider implements MarketDataProvider {
  readonly id = "psx-dps-public-source-unavailable";
  readonly category = "stock" as const;
  readonly role = "primary" as const;
  readonly marketScope = "pakistan_national" as const;
  readonly expectedSymbols = expectedSymbols;

  async extract(): Promise<unknown[]> {
    throw new Error(
      "PSX DPS public access could not be verified: inspection requests for the homepage and robots.txt failed with HTTP 462. No endpoint or reuse permission was verified, so automated PSX requests are disabled; configure a documented, permitted source.",
    );
  }
}

export const stockProviders: MarketDataProvider[] = [
  new ConfiguredKse100Provider("primary"),
  new UnverifiedPsxDpsProvider(),
  new ConfiguredKse100Provider("secondary"),
];
