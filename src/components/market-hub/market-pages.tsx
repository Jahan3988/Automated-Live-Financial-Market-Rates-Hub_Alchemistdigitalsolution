"use client";

import {
  AnimatePresence,
  MotionConfig,
  motion,
  useReducedMotion,
} from "motion/react";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  ChevronDown,
  CircleAlert,
  Clock3,
  ExternalLink,
  Fuel,
  Gem,
  Landmark,
  Radio,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  AnimatedValue,
  Button,
  Drawer,
  ErrorState,
  LiveIndicator,
  LoadingState,
  QuoteStatus,
  StatusBadge,
} from "./components";
import { Icon } from "./icons";
import {
  formatAbsoluteChange,
  formatAmount,
  formatDelta,
  formatTimestamp,
  formatTime,
  getUnitLabel,
  isLiveQuote,
  isMarketRate,
  safeNumber,
} from "./format";
import {
  getPricePerGram,
  getRatePrice,
  isUsableCalculationRate,
  tolaGrams,
} from "./market-calculations";
import { CurrencyConverter, MetalCalculator } from "./market-calculators";
import { MarketHistoryChart } from "./market-history-chart";
import { MarketStatusBadge } from "./market-widgets";
import { SideNavigation } from "./navigation";
import {
  getServerThemeSnapshot,
  getThemeSnapshot,
  subscribeTheme,
  updateTheme,
} from "./theme-store";
import type {
  MarketCategory,
  MarketRate,
  ScraperHealth,
} from "./types";

export type MarketPageKey =
  | "gold"
  | "silver"
  | "currency"
  | "petroleum"
  | "cryptocurrency"
  | "psx";

type MarketScope = "international" | "sarafa" | "pakistan_interbank" | "pakistan_open" | "pakistan_national";

const pageConfig: Record<MarketPageKey, { title: string; eyebrow: string; description: string }> = {
  gold: {
    title: "Gold markets",
    eyebrow: "PRECIOUS METALS · GOLD",
    description: "International XAU/USD spot and source-attributed Pakistani Sarafa quotations.",
  },
  silver: {
    title: "Silver markets",
    eyebrow: "PRECIOUS METALS · SILVER",
    description: "International XAG/USD spot alongside published Pakistani Sarafa prices.",
  },
  currency: {
    title: "Currency markets",
    eyebrow: "FOREIGN EXCHANGE · PAKISTAN",
    description: "Compare published interbank and open-market buy and sell quotations.",
  },
  petroleum: {
    title: "Petroleum prices",
    eyebrow: "ENERGY · PAKISTAN",
    description: "Published product prices with effective dates and provider attribution.",
  },
  cryptocurrency: {
    title: "Digital assets",
    eyebrow: "CRYPTOCURRENCY · USD & PKR",
    description: "Observed BTC, ETH, and USDT market prices with recorded USD and PKR values.",
  },
  psx: {
    title: "PSX KSE-100",
    eyebrow: "PAKISTAN EQUITIES · INDEX",
    description: "Published index level, daily movement, market status, and stored historical performance.",
  },
};

const currencyCodes = ["USD", "EUR", "GBP", "SAR", "AED"] as const;
const goldKarats = [24, 22, 21, 18] as const;
const categoryIcons: Record<MarketCategory, LucideIcon> = {
  gold: Gem,
  silver: Activity,
  currency: Landmark,
  petroleum: Fuel,
  crypto: Activity,
  stock: Landmark,
};
const categoryValues: MarketCategory[] = [
  "gold",
  "silver",
  "currency",
  "petroleum",
  "crypto",
  "stock",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isHealth(value: unknown): value is ScraperHealth {
  return (
    isRecord(value) &&
    ["healthy", "degraded", "failed", "unknown"].includes(String(value.status)) &&
    Array.isArray(value.categories) &&
    value.categories.every(
      (item) =>
        isRecord(item) &&
        categoryValues.includes(item.category as MarketCategory) &&
        ["success", "fallback_used", "failed", "unknown"].includes(String(item.status)) &&
        (item.recordsUpdated === null ||
          (typeof item.recordsUpdated === "number" && Number.isInteger(item.recordsUpdated))) &&
        (item.executionMs === null ||
          (typeof item.executionMs === "number" && Number.isInteger(item.executionMs))) &&
        (item.lastRunAt === null || typeof item.lastRunAt === "string"),
    )
  );
}

async function readApiData<T>(
  response: Response,
  isData: (value: unknown) => value is T,
): Promise<{ data: T; lastUpdated: string | null }> {
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error("The market-data service returned an unreadable response.");
  }
  if (!isRecord(payload)) {
    throw new Error("The market-data service returned an invalid response.");
  }
  if (!response.ok || payload.success !== true || !isData(payload.data)) {
    const message = isRecord(payload.error) && typeof payload.error.message === "string"
      ? payload.error.message
      : "Market data could not be loaded.";
    throw new Error(message);
  }
  return {
    data: payload.data,
    lastUpdated:
      isRecord(payload.meta) && typeof payload.meta.lastUpdated === "string"
        ? payload.meta.lastUpdated
        : null,
  };
}

function findRate(
  rates: MarketRate[],
  category: MarketCategory,
  symbol: string,
  marketScope: MarketScope,
): MarketRate | null {
  return rates.find(
    (rate) =>
      rate.category === category &&
      rate.symbol.toUpperCase() === symbol &&
      rate.marketScope === marketScope,
  ) ?? null;
}

function findBestRate(rates: MarketRate[]): MarketRate | null {
  return [...rates].sort(
    (left, right) =>
      Number(isUsableCalculationRate(right)) - Number(isUsableCalculationRate(left)),
  )[0] ?? null;
}

function findByUnit(
  rates: MarketRate[],
  category: MarketCategory,
  symbol: string,
  marketScope: MarketScope,
  unit: string,
): MarketRate | null {
  return rates.find(
    (rate) =>
      rate.category === category &&
      rate.symbol.toUpperCase() === symbol &&
      rate.marketScope === marketScope &&
      rate.unit === unit,
  ) ?? null;
}

function DetailQuoteCard({
  category,
  title,
  rate,
  unitLabel,
  note,
  index = 0,
}: {
  category: MarketCategory;
  title: string;
  rate: MarketRate | null;
  unitLabel?: string;
  note?: string;
  index?: number;
}) {
  const reduceMotion = useReducedMotion();
  const CategoryIcon = categoryIcons[category];
  const price = rate ? getRatePrice(rate) : null;
  const currency = rate?.category === "stock" ? null : rate?.currency ?? null;
  const precision = category === "currency" || category === "crypto" ? 4 : 2;
  const displayTime = rate
    ? rate.fetchedAt ?? rate.source.timestamp ?? rate.updatedAt
    : null;

  return (
    <motion.article
      className="market-detail-card"
      initial={reduceMotion ? false : { opacity: 0, y: 9 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduceMotion ? 0 : 0.24, delay: reduceMotion ? 0 : index * 0.035 }}
      whileHover={reduceMotion ? undefined : { y: -2 }}
    >
      <div className="market-detail-card__heading">
        <span className="market-detail-card__icon"><CategoryIcon size={16} aria-hidden="true" /></span>
        <div className="market-detail-card__title">
          <h3>{title}</h3>
          <span>{rate?.symbol ?? note ?? "No published quotation"}</span>
        </div>
        {rate ? <QuoteStatus rate={rate} /> : <StatusBadge tone="unknown">No quote</StatusBadge>}
      </div>
      <div className="market-detail-card__price">
        {price === null ? "—" : (
          <>
            {currency ? <small>{currency}</small> : null}
            <AnimatedValue value={formatAmount(price, precision)} />
          </>
        )}
      </div>
      <div className="market-detail-card__unit">{unitLabel ?? (rate ? getUnitLabel(rate.unit) : "Unit unavailable")}</div>
      {rate ? (
        <div className="market-detail-card__movement">
          <span>24H</span>
          <span className={`market-detail-card__absolute market-detail-card__absolute--${formatDelta(rate.changePercent).direction}`}>
            {formatAbsoluteChange(rate) ?? "Absolute change unavailable"}
          </span>
          <span className="market-detail-card__percent">{formatDelta(rate.changePercent).label}</span>
        </div>
      ) : (
        <div className="market-detail-card__movement"><span>24H movement unavailable</span></div>
      )}
      {note ? <p className="market-detail-card__note">{note}</p> : null}
      <footer className="market-detail-card__footer">
        {rate?.source.url ? (
          <a href={rate.source.url} target="_blank" rel="noopener noreferrer">
            {rate.source.name}<ExternalLink size={11} aria-hidden="true" />
          </a>
        ) : (
          <span>{rate?.source.name ?? "Source unavailable"}</span>
        )}
        <time dateTime={displayTime ?? undefined}>
          {displayTime ? formatTimestamp(displayTime) : "Timestamp unavailable"}
        </time>
      </footer>
    </motion.article>
  );
}

function PanelHeading({
  eyebrow,
  title,
  description,
  id,
}: {
  eyebrow: string;
  title: string;
  description: string;
  id?: string;
}) {
  return (
    <div className="panel-heading market-detail-panel__heading">
      <div>
        <div className="eyebrow"><span className="eyebrow__dash" />{eyebrow}</div>
        <h2 id={id}>{title}</h2>
        <p>{description}</p>
      </div>
    </div>
  );
}

function PriceText({ rate, unit }: { rate: MarketRate | null; unit: string }) {
  const price = rate ? getRatePrice(rate) : null;
  return (
    <span className="market-price-text">
      {price === null
        ? "—"
        : `${rate?.currency ?? "—"} ${formatAmount(price, rate?.category === "currency" ? 4 : 2)}`}
      <small>{unit}</small>
    </span>
  );
}

function SourceLabel({ rate }: { rate: MarketRate | null }) {
  if (!rate) {
    return <span className="table-secondary">No source recorded</span>;
  }
  return (
    <div className="market-source-cell">
      {rate.source.url ? (
        <a href={rate.source.url} target="_blank" rel="noopener noreferrer">
          {rate.source.name}<ExternalLink size={11} aria-hidden="true" />
        </a>
      ) : <span>{rate.source.name}</span>}
      <span>{formatTimestamp(rate.source.timestamp ?? rate.fetchedAt ?? rate.updatedAt)}</span>
    </div>
  );
}

function GoldComparison({ rates }: { rates: MarketRate[] }) {
  const international = findBestRate(rates.filter(
    (rate) =>
      rate.category === "gold" &&
      rate.marketScope === "international" &&
      ["XAU/USD/GRAM", "XAU/USD/TROY_OUNCE"].includes(rate.symbol.toUpperCase()),
  ));
  const usdPkr = findRate(rates, "currency", "USD/PKR", "pakistan_interbank");
  const sarafa24k = findBestRate(rates.filter(
    (rate) =>
      rate.category === "gold" &&
      rate.marketScope === "sarafa" &&
      ["XAU-PKR-24K-10G", "XAU-PKR-24K-TOLA"].includes(rate.symbol.toUpperCase()),
  ));

  const internationalUsdPerGram =
    international && isUsableCalculationRate(international)
      ? getPricePerGram(international)
      : null;
  const fx = usdPkr && isUsableCalculationRate(usdPkr) ? getRatePrice(usdPkr) : null;
  const internationalPkrPerGram =
    internationalUsdPerGram !== null && fx !== null
      ? internationalUsdPerGram * fx
      : null;
  const localPkrPerGram =
    sarafa24k && isUsableCalculationRate(sarafa24k)
      ? getPricePerGram(sarafa24k)
      : null;
  const difference =
    internationalPkrPerGram !== null && localPkrPerGram !== null
      ? localPkrPerGram - internationalPkrPerGram
      : null;
  const differencePercent =
    difference !== null && internationalPkrPerGram !== null
      ? (difference / internationalPkrPerGram) * 100
      : null;

  return (
    <section className="panel market-detail-panel" aria-labelledby="gold-comparison-title">
      <PanelHeading
        id="gold-comparison-title"
        eyebrow="CROSS-MARKET VIEW"
        title="International vs Pakistan"
        description="A per-gram comparison. The international PKR equivalent is a calculated spot estimate, not a local Sarafa quotation."
      />
      <div className="comparison-grid">
        <div className="comparison-value">
          <span>International spot · USD / gram</span>
          <strong>{internationalUsdPerGram === null ? "—" : `USD ${formatAmount(internationalUsdPerGram, 2)}`}</strong>
          <small>{international?.source.name ?? "International source unavailable"}</small>
          <StatusBadge tone={internationalUsdPerGram === null ? "unknown" : "live"}>
            {internationalUsdPerGram === null ? "Unavailable" : "Observed spot"}
          </StatusBadge>
        </div>
        <div className="comparison-value comparison-value--estimate">
          <span>Spot equivalent · PKR / gram</span>
          <strong>{internationalPkrPerGram === null ? "—" : `PKR ${formatAmount(internationalPkrPerGram, 2)}`}</strong>
          <small>
            {international && usdPkr
              ? `${international.source.name} × ${usdPkr.source.name}`
              : "Requires a fresh XAU/USD and USD/PKR interbank quote"}
          </small>
          <StatusBadge tone="estimate">
            {internationalPkrPerGram === null ? "Estimate unavailable" : "Calculated estimate"}
          </StatusBadge>
        </div>
        <div className="comparison-value">
          <span>Pakistan Sarafa · 24K / gram</span>
          <strong>{localPkrPerGram === null ? "—" : `PKR ${formatAmount(localPkrPerGram, 2)}`}</strong>
          <small>
            {sarafa24k
              ? `Derived from ${getUnitLabel(sarafa24k.unit)} · ${sarafa24k.source.name}`
              : "No published 24K Sarafa quotation"}
          </small>
          {sarafa24k ? <QuoteStatus rate={sarafa24k} /> : <StatusBadge tone="unknown">Unavailable</StatusBadge>}
        </div>
        <div className="comparison-value comparison-value--difference">
          <span>Sarafa vs spot estimate</span>
          <strong>
            {difference === null || differencePercent === null
              ? "—"
              : `${difference > 0 ? "+" : ""}PKR ${formatAmount(difference, 2)} / g`}
          </strong>
          <small>
            {differencePercent === null
              ? "Difference unavailable until both fresh inputs exist"
              : `${differencePercent > 0 ? "+" : ""}${formatAmount(differencePercent, 2)}% versus international estimate`}
          </small>
          <span className="comparison-value__caution">Calculated comparison only</span>
        </div>
      </div>
      <p className="market-detail-disclaimer">
        Comparison uses fresh, non-estimated inputs only. It excludes local premiums, making charges, taxes, and dealer terms.
      </p>
    </section>
  );
}

function GoldSarafaTable({ rates }: { rates: MarketRate[] }) {
  const [expanded, setExpanded] = useState(true);
  const reduceMotion = useReducedMotion();
  const rows = goldKarats.map((karat) => {
    const perTola = findByUnit(rates, "gold", `XAU-PKR-${karat}K-TOLA`, "sarafa", "PKR_per_tola");
    const perTenGrams = findByUnit(rates, "gold", `XAU-PKR-${karat}K-10G`, "sarafa", "PKR_per_10_grams");
    const gramBasis = findBestRate(
      [perTenGrams, perTola].filter((rate): rate is MarketRate => rate !== null),
    );
    return { karat, perTola, perTenGrams, gramBasis };
  });

  return (
    <section className="panel market-detail-panel" aria-labelledby="gold-sarafa-title">
      <div className="market-detail-heading-row">
        <PanelHeading
          id="gold-sarafa-title"
          eyebrow="LOCAL MARKET"
          title="Pakistani Sarafa quotations"
          description="Published local rates by purity. Per-gram values are derived from the displayed Sarafa quote."
        />
        <Button
          variant="quiet"
          className="market-detail-expand-button"
          aria-expanded={expanded}
          aria-controls="gold-sarafa-data"
          aria-label={`${expanded ? "Collapse" : "Expand"} Sarafa quotations`}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? "Collapse table" : "Expand table"}
          <motion.span
            animate={{ rotate: expanded ? 180 : 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.18, ease: "easeOut" }}
            aria-hidden="true"
          >
            <ChevronDown size={14} />
          </motion.span>
        </Button>
      </div>
      <AnimatePresence initial={false}>
        {expanded ? (
          <motion.div
            id="gold-sarafa-data"
            initial={reduceMotion ? false : { height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={reduceMotion ? undefined : { height: 0, opacity: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.2, ease: "easeOut" }}
            style={{ overflow: "hidden" }}
          >
            <div className="table-scroll">
              <table className="financial-table market-detail-table">
                <thead>
                  <tr>
                    <th scope="col">Purity</th>
                    <th scope="col" className="align-right">Per Tola</th>
                    <th scope="col" className="align-right">Per 10 Grams</th>
                    <th scope="col" className="align-right">Derived / Gram</th>
                    <th scope="col">Source / status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ karat, perTola, perTenGrams, gramBasis }) => {
                    const perGram = gramBasis ? getPricePerGram(gramBasis) : null;
                    const statusRate = perTenGrams ?? perTola;
                    return (
                      <tr key={karat}>
                        <td><span className="table-primary">{karat}K Gold</span></td>
                        <td className="align-right"><PriceText rate={perTola} unit="PKR / tola" /></td>
                        <td className="align-right"><PriceText rate={perTenGrams} unit="PKR / 10 g" /></td>
                        <td className="align-right">
                          <span className="table-primary financial-amount">
                            {perGram === null ? "—" : `PKR ${formatAmount(perGram, 2)}`}
                          </span>
                          <span className="table-secondary">Calculated from quote</span>
                        </td>
                        <td>
                          <SourceLabel rate={statusRate} />
                          {statusRate ? <QuoteStatus rate={statusRate} /> : <StatusBadge tone="unknown">No quote</StatusBadge>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="market-detail-disclaimer">
              Tola conversions use 1 tola = {tolaGrams} grams. Missing local quotations are never replaced with international estimates.
            </p>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </section>
  );
}

function GoldPageContent({ rates }: { rates: MarketRate[] }) {
  const ounce = findRate(rates, "gold", "XAU/USD/TROY_OUNCE", "international");
  const gram = findRate(rates, "gold", "XAU/USD/GRAM", "international");
  return (
    <>
      <section className="market-detail-section">
        <PanelHeading
          eyebrow="GLOBAL MARKET OVERVIEW"
          title="International XAU/USD"
          description="Observed USD spot prices. Source and freshness are retained with each quote."
        />
        <div className="market-detail-grid market-detail-grid--2">
          <DetailQuoteCard category="gold" title="XAU / USD · Troy ounce" rate={ounce} unitLabel="USD per troy ounce" />
          <DetailQuoteCard category="gold" title="XAU / USD · Gram" rate={gram} unitLabel="USD per gram" index={1} />
        </div>
      </section>
      <GoldComparison rates={rates} />
      <GoldSarafaTable rates={rates} />
      <MarketHistoryChart
        category="gold"
        rates={rates}
        title="Gold history"
        description="Select an international XAU/USD or Pakistani Sarafa series; their units and scopes stay distinct."
        preferredSymbol="XAU/USD/TROY_OUNCE"
        preferredScope="international"
      />
      <MetalCalculator category="gold" rates={rates} />
    </>
  );
}

function SilverPageContent({ rates }: { rates: MarketRate[] }) {
  const ounce = findRate(rates, "silver", "XAG/USD/TROY_OUNCE", "international");
  const gram = findRate(rates, "silver", "XAG/USD/GRAM", "international");
  const tola = findRate(rates, "silver", "XAG-PKR-TOLA", "sarafa");
  const tenGrams = findRate(rates, "silver", "XAG-PKR-10G", "sarafa");
  return (
    <>
      <section className="market-detail-section">
        <PanelHeading
          eyebrow="GLOBAL MARKET OVERVIEW"
          title="International XAG/USD"
          description="Observed silver spot prices with source attribution."
        />
        <div className="market-detail-grid market-detail-grid--2">
          <DetailQuoteCard category="silver" title="XAG / USD · Troy ounce" rate={ounce} unitLabel="USD per troy ounce" />
          <DetailQuoteCard category="silver" title="XAG / USD · Gram" rate={gram} unitLabel="USD per gram" index={1} />
        </div>
      </section>
      <section className="market-detail-section">
        <PanelHeading
          eyebrow="LOCAL MARKET"
          title="Pakistani Sarafa silver"
          description="Local quotations are kept distinct from international spot prices."
        />
        <div className="market-detail-grid market-detail-grid--2">
          <DetailQuoteCard category="silver" title="Silver · Per Tola" rate={tola} unitLabel="PKR per tola" />
          <DetailQuoteCard category="silver" title="Silver · Per 10 Grams" rate={tenGrams} unitLabel="PKR per 10 grams" index={1} />
        </div>
      </section>
      <MarketHistoryChart
        category="silver"
        rates={rates}
        title="Silver history"
        description="Select an international spot or local Sarafa series with its original unit and market scope."
        preferredSymbol="XAG/USD/TROY_OUNCE"
        preferredScope="international"
      />
      <MetalCalculator category="silver" rates={rates} />
    </>
  );
}

function CurrencyRatesTable({
  rates,
  marketScope,
}: {
  rates: MarketRate[];
  marketScope: "pakistan_interbank" | "pakistan_open";
}) {
  const marketLabel = marketScope === "pakistan_interbank" ? "Interbank" : "Open market";
  const rows = currencyCodes.map((code) => ({
    code,
    rate: findRate(rates, "currency", `${code}/PKR`, marketScope),
  }));
  return (
    <div className="table-scroll">
      <table className="financial-table market-detail-table">
        <thead>
          <tr>
            <th scope="col">Currency</th>
            <th scope="col" className="align-right">Buy · PKR</th>
            <th scope="col" className="align-right">Sell · PKR</th>
            <th scope="col" className="align-right">Midpoint</th>
            <th scope="col">Source / status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ code, rate }) => (
            <tr key={code}>
              <td>
                <span className="table-primary">{code}</span>
                <span className="table-secondary">{rate?.name ?? `${code} / PKR · ${marketLabel}`}</span>
              </td>
              <td className="align-right">
                <span className="table-primary financial-amount">
                  {rate && (safeNumber(rate.buyPrice) ?? 0) > 0
                    ? `PKR ${formatAmount(rate.buyPrice, 4)}`
                    : "—"}
                </span>
              </td>
              <td className="align-right">
                <span className="table-primary financial-amount">
                  {rate && (safeNumber(rate.sellPrice) ?? 0) > 0
                    ? `PKR ${formatAmount(rate.sellPrice, 4)}`
                    : "—"}
                </span>
              </td>
              <td className="align-right">
                <PriceText rate={rate} unit={getUnitLabel(rate?.unit ?? `PKR_per_${code}`)} />
              </td>
              <td>
                <SourceLabel rate={rate} />
                {rate ? <QuoteStatus rate={rate} /> : <StatusBadge tone="unknown">No quote</StatusBadge>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CurrencyPageContent({ rates }: { rates: MarketRate[] }) {
  const [marketScope, setMarketScope] = useState<"pakistan_interbank" | "pakistan_open">("pakistan_interbank");
  const reduceMotion = useReducedMotion();
  return (
    <>
      <section className="panel market-detail-panel" aria-labelledby="currency-board-title">
        <div className="market-detail-heading-row">
          <PanelHeading
            id="currency-board-title"
            eyebrow="PAKISTANI FOREX"
            title="Buy and sell rates"
            description="Interbank and open-market observations are separate; no international reference is substituted."
          />
          <div className="segmented-control" role="group" aria-label="Pakistani currency market">
            {([
              ["pakistan_interbank", "Interbank"],
              ["pakistan_open", "Open market"],
            ] as const).map(([scope, label]) => (
              <button
                type="button"
                key={scope}
                aria-pressed={marketScope === scope}
                className={marketScope === scope ? "is-active" : ""}
                onClick={() => setMarketScope(scope)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={marketScope}
            initial={reduceMotion ? false : { opacity: 0, y: 5 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -4 }}
            transition={{ duration: reduceMotion ? 0 : 0.16 }}
            aria-live="polite"
          >
            <CurrencyRatesTable rates={rates} marketScope={marketScope} />
          </motion.div>
        </AnimatePresence>
      </section>
      <MarketHistoryChart
        category="currency"
        rates={rates}
        title="Currency history"
        description="Plots the recorded PKR midpoint. Choose a currency and market scope; interbank and open-market history are never combined."
        preferredSymbol="USD/PKR"
        preferredScope="pakistan_interbank"
      />
      <CurrencyConverter rates={rates} />
    </>
  );
}

const petroleumProducts = [
  { symbol: "PETROL_SUPER", title: "Petrol (Super)" },
  { symbol: "HIGH_SPEED_DIESEL", title: "High-Speed Diesel" },
  { symbol: "KEROSENE_OIL", title: "Kerosene Oil" },
  { symbol: "LIGHT_DIESEL_OIL", title: "Light Diesel Oil" },
] as const;

function PetroleumPageContent({ rates }: { rates: MarketRate[] }) {
  return (
    <section className="market-detail-section">
      <PanelHeading
        eyebrow="PAKISTAN · PKR PER LITER"
        title="Published petroleum prices"
        description="Petroleum rates change periodically. Each product keeps its own source timestamp and effective-date context."
      />
      <div className="market-detail-grid market-detail-grid--2">
        {petroleumProducts.map((product, index) => {
          const rate = findRate(rates, "petroleum", product.symbol, "pakistan_national");
          const sourceTimestamp = rate?.source.timestamp ?? null;
          return (
            <DetailQuoteCard
              key={product.symbol}
              category="petroleum"
              title={product.title}
              rate={rate}
              unitLabel="PKR per liter"
              note={sourceTimestamp
                ? `Source timestamp · ${formatTimestamp(sourceTimestamp)}; effective date not separately returned`
                : "Effective date and source timestamp unavailable"}
              index={index}
            />
          );
        })}
      </div>
      <p className="market-detail-disclaimer">
        A stored price is not a newly verified government notification. Confirm the effective date and attributed source before use.
      </p>
    </section>
  );
}

const cryptoAssets = [
  { symbol: "BTC", title: "Bitcoin" },
  { symbol: "ETH", title: "Ethereum" },
  { symbol: "USDT", title: "Tether" },
] as const;

function CryptoQuoteCard({ rate, symbol, title, index }: {
  rate: MarketRate | null;
  symbol: string;
  title: string;
  index: number;
}) {
  const reduceMotion = useReducedMotion();
  const usdCandidate = rate ? safeNumber(rate.priceUsd) : null;
  const pkrCandidate = rate ? safeNumber(rate.pricePkr) : null;
  const usd = usdCandidate !== null && usdCandidate > 0 ? usdCandidate : null;
  const pkr = pkrCandidate !== null && pkrCandidate > 0 ? pkrCandidate : null;
  return (
    <motion.article
      className="market-detail-card crypto-quote-card"
      initial={reduceMotion ? false : { opacity: 0, y: 9 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduceMotion ? 0 : 0.24, delay: reduceMotion ? 0 : index * 0.04 }}
    >
      <div className="market-detail-card__heading">
        <span className="market-detail-card__icon"><Activity size={16} aria-hidden="true" /></span>
        <div className="market-detail-card__title">
          <h3>{title}</h3>
          <span>{rate?.name ?? symbol}</span>
        </div>
        {rate ? <QuoteStatus rate={rate} /> : <StatusBadge tone="unknown">No quote</StatusBadge>}
      </div>
      <div className="crypto-price-grid">
        <div>
          <span>USD market price</span>
          <strong>{usd === null ? "—" : `USD ${formatAmount(usd, 4)}`}</strong>
          <small>USD per coin</small>
        </div>
        <div>
          <span>PKR equivalent</span>
          <strong>{pkr === null ? "—" : `PKR ${formatAmount(pkr, 2)}`}</strong>
          <small>{pkr === null ? "No validated conversion stored" : "Provider-calculated cross-rate"}</small>
        </div>
      </div>
      <div className="market-detail-card__movement">
        {rate ? (
          <>
            <span>24H</span>
            <span className={`market-detail-card__absolute market-detail-card__absolute--${formatDelta(rate.changePercent).direction}`}>
              {formatAbsoluteChange(rate) ?? "Absolute change unavailable"}
            </span>
            <span className="market-detail-card__percent">{formatDelta(rate.changePercent).label}</span>
          </>
        ) : <span>24H movement unavailable</span>}
      </div>
      <footer className="market-detail-card__footer">
        {rate?.source.url ? (
          <a href={rate.source.url} target="_blank" rel="noopener noreferrer">
            {rate.source.name}<ExternalLink size={11} aria-hidden="true" />
          </a>
        ) : <span>{rate?.source.name ?? "Source unavailable"}</span>}
        <time dateTime={rate?.source.timestamp ?? rate?.fetchedAt ?? undefined}>
          {formatTimestamp(rate?.source.timestamp ?? rate?.fetchedAt ?? rate?.updatedAt)}
        </time>
      </footer>
    </motion.article>
  );
}

function CryptoPageContent({ rates }: { rates: MarketRate[] }) {
  return (
    <section className="market-detail-section">
      <PanelHeading
        eyebrow="DIGITAL ASSETS · OBSERVED MARKETS"
        title="Crypto prices"
        description="USD values reflect provider market observations. PKR values appear only when the validated conversion is stored."
      />
      <div className="market-detail-grid market-detail-grid--3">
        {cryptoAssets.map((asset, index) => (
          <CryptoQuoteCard
            key={asset.symbol}
            rate={findRate(rates, "crypto", asset.symbol, "international")}
            symbol={asset.symbol}
            title={asset.title}
            index={index}
          />
        ))}
      </div>
      <MarketHistoryChart
        category="crypto"
        rates={rates}
        title="Crypto history"
        description="Choose BTC, ETH, or USDT. PKR mode plots only PKR values stored with historical snapshots."
        preferredSymbol="BTC"
        preferredScope="international"
      />
      <p className="market-detail-disclaimer">
        USDT is shown at its observed market price; it is not assumed to equal USD.
      </p>
    </section>
  );
}

function PsxPageContent({
  rates,
}: {
  rates: MarketRate[];
}) {
  const rate = findRate(rates, "stock", "KSE-100", "pakistan_national");
  const current = rate ? getRatePrice(rate) : null;
  const previousClose = rate ? safeNumber(rate.previousClose) : null;
  const change = rate ? safeNumber(rate.changeValue) : null;
  const changePercent = rate ? formatDelta(rate.changePercent) : null;
  return (
    <>
      <section className="panel market-detail-panel psx-overview" aria-labelledby="psx-index-title">
        <div className="psx-overview__main">
          <div className="eyebrow"><span className="eyebrow__dash" />PSX · KSE-100 INDEX</div>
          <h2 id="psx-index-title">KSE-100</h2>
          <div className="psx-overview__value">
            {current === null ? "—" : <AnimatedValue value={formatAmount(current, 2)} />}
            <span>index points</span>
          </div>
          <div className={`psx-overview__change psx-overview__change--${changePercent?.direction ?? "neutral"}`}>
            {changePercent?.direction === "positive"
              ? <ArrowUpRight size={16} aria-hidden="true" />
              : changePercent?.direction === "negative"
                ? <ArrowDownRight size={16} aria-hidden="true" />
                : null}
            <strong>
              {change === null ? "Daily points unavailable" : `${change > 0 ? "+" : ""}${formatAmount(change, 2)} pts`}
            </strong>
            <span>{changePercent?.label ?? "Daily percentage unavailable"}</span>
          </div>
        </div>
        <div className="psx-overview__side">
          <div>
            <span>Previous close</span>
            <strong>{previousClose === null ? "—" : formatAmount(previousClose, 2)}</strong>
            <small>Index points</small>
          </div>
          <div>
            <span>Last available update</span>
            <strong>{formatTimestamp(rate?.source.timestamp ?? rate?.fetchedAt ?? rate?.updatedAt)}</strong>
          </div>
          <div>
            <span>Market status</span>
            <MarketStatusBadge status={rate?.marketStatus ?? null} />
          </div>
          <div>
            <span>Provider</span>
            {rate ? <QuoteStatus rate={rate} /> : <StatusBadge tone="unknown">No quote</StatusBadge>}
          </div>
          <div className="psx-overview__source"><span>Data source</span><SourceLabel rate={rate} /></div>
        </div>
      </section>
      <MarketHistoryChart
        category="stock"
        rates={rates}
        title="KSE-100 history"
        description="Historical index observations from the selected PSX series."
        preferredSymbol="KSE-100"
        preferredScope="pakistan_national"
        fixedInstrument
      />
      <p className="market-detail-disclaimer">
        The index and chart show published values only. Unavailable or stale data is not reconstructed.
      </p>
    </>
  );
}

function MarketPageShell({
  section,
  rates,
  health,
  healthError,
  lastUpdated,
  ratesLoading,
  refreshing,
  ratesError,
  onRefresh,
  children,
}: {
  section: MarketPageKey;
  rates: MarketRate[];
  health: ScraperHealth | null;
  healthError: string | null;
  lastUpdated: string | null;
  ratesLoading: boolean;
  refreshing: boolean;
  ratesError: string | null;
  onRefresh: () => void;
  children: ReactNode;
}) {
  const config = pageConfig[section];
  const reduceMotion = useReducedMotion();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const theme = useSyncExternalStore(subscribeTheme, getThemeSnapshot, getServerThemeSnapshot);
  const liveCount = rates.filter(isLiveQuote).length;
  const staleCount = rates.filter((rate) => rate.status.isStale || rate.status.data === "stale").length;
  const availableFeeds = health?.categories.filter(
    (category) => category.status === "success" || category.status === "fallback_used",
  ).length;
  const latestRunAt = health?.categories
    .map((category) => category.lastRunAt)
    .filter((timestamp): timestamp is string => timestamp !== null)
    .sort((left, right) => Date.parse(right) - Date.parse(left))[0] ?? null;
  const tone = ratesError && rates.length === 0
    ? "failed"
    : ratesError || staleCount > 0
      ? "delayed"
      : liveCount > 0
        ? "live"
        : "idle";

  return (
    <MotionConfig reducedMotion="user">
      <div className="app-shell">
        <aside className="sidebar" aria-label="Application sidebar">
          <SideNavigation active={null} health={health} />
        </aside>
        <div className="workspace">
          <header className="topbar">
            <button
              type="button"
              className="icon-button mobile-menu-button"
              aria-label="Open navigation"
              onClick={() => setMobileNavOpen(true)}
            >
              <Icon name="menu" size={19} />
            </button>
            <div className="topbar__context">
              <span className="topbar__section">MARKET DATA</span>
              <span className="topbar__divider" />
              <span className="topbar__date">{config.title.toUpperCase()}</span>
            </div>
            <div className="topbar__actions">
              <LiveIndicator
                label={tone === "live" ? "LIVE DATA" : tone === "delayed" ? "DELAYED DATA" : tone === "failed" ? "FEED UNAVAILABLE" : "NO LIVE QUOTES"}
                tone={tone}
              />
              <Button
                variant="icon"
                icon={theme === "dark" ? "sun" : "moon"}
                aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
                title={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
                onClick={() => updateTheme(theme === "dark" ? "light" : "dark")}
              />
            </div>
          </header>
          <main className="main-content">
            <motion.div
              className="page-content market-page-content"
              initial={reduceMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: reduceMotion ? 0 : 0.26 }}
            >
              <section className="page-intro">
                <div>
                  <div className="eyebrow"><span className="eyebrow__dash" />{config.eyebrow}</div>
                  <h1>{config.title}<span className="page-intro__period">.</span></h1>
                  <p>{config.description}</p>
                </div>
                <div className="page-intro__actions">
                  <div className="updated-note">
                    <span className="updated-note__label">LATEST DATABASE UPDATE</span>
                    <strong>{lastUpdated ? formatTime(lastUpdated) : "—"}</strong>
                  </div>
                  <Button
                    variant="primary"
                    icon="refresh"
                    onClick={onRefresh}
                    disabled={refreshing}
                    className={refreshing ? "is-refreshing" : ""}
                  >
                    {refreshing ? "Refreshing" : "Refresh"}
                  </Button>
                </div>
              </section>

              {ratesError ? (
                <ErrorState
                  title={rates.length > 0 ? "Showing the last loaded snapshot" : "Market feed unavailable"}
                  description={rates.length > 0
                    ? `${ratesError} The displayed data is not confirmed by this refresh.`
                    : ratesError}
                  action={rates.length === 0 ? (
                    <Button variant="secondary" icon="refresh" onClick={onRefresh}>Try again</Button>
                  ) : <StatusBadge tone="delayed">Refresh failed</StatusBadge>}
                />
              ) : null}
              <section className="market-page-status" aria-label="Market data status">
                <div>
                  <Clock3 size={15} aria-hidden="true" />
                  <span>Last synchronization</span>
                  <strong>{latestRunAt ? formatTimestamp(latestRunAt) : "No recorded run"}</strong>
                </div>
                <div>
                  <Radio size={15} aria-hidden="true" />
                  <span>Available data feeds</span>
                  <strong>{availableFeeds === undefined ? "—" : `${availableFeeds} / ${health?.categories.length ?? 0}`}</strong>
                </div>
                <div className={staleCount > 0 ? "market-page-status__warning" : ""}>
                  <CircleAlert size={15} aria-hidden="true" />
                  <span>Stale data warnings</span>
                  <strong>{rates.length === 0 ? "—" : staleCount === 0 ? "None reported" : `${staleCount} stale quote${staleCount === 1 ? "" : "s"}`}</strong>
                </div>
                <div>
                  <ShieldCheck size={15} aria-hidden="true" />
                  <span>Provider health</span>
                  <strong>{health?.status ?? (healthError ? "Unavailable" : "Unknown")}</strong>
                </div>
                {healthError ? <p role="status">Provider health could not be loaded: {healthError}</p> : null}
              </section>

              {ratesLoading && rates.length === 0
                ? <LoadingState label={`Loading ${config.title.toLowerCase()}`} rows={3} />
                : children}

              <footer className="page-footer">
                <span>PAK MARKET INTELLIGENCE</span>
                <span>Published data only · verify local quotations with the attributed source</span>
                <span>All timestamps shown in Pakistan time (PKT)</span>
              </footer>
            </motion.div>
          </main>
        </div>
        <Drawer open={mobileNavOpen} onClose={() => setMobileNavOpen(false)} title="Navigation">
          <SideNavigation
            active={null}
            health={health}
            onNavigate={() => setMobileNavOpen(false)}
            onMarketNavigate={() => setMobileNavOpen(false)}
          />
        </Drawer>
      </div>
    </MotionConfig>
  );
}

export function MarketPage({ section }: { section: MarketPageKey }) {
  const [rates, setRates] = useState<MarketRate[]>([]);
  const [health, setHealth] = useState<ScraperHealth | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [ratesLoading, setRatesLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [ratesError, setRatesError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const hasLoaded = useRef(false);

  const loadRates = useCallback(async () => {
    const firstLoad = !hasLoaded.current;
    setRatesLoading(firstLoad);
    setRefreshing(!firstLoad);
    try {
      const response = await fetch("/api/rates/all?include_stale=true", {
        headers: { accept: "application/json" },
        cache: "no-store",
      });
      const payload = await readApiData(
        response,
        (value): value is MarketRate[] =>
          Array.isArray(value) && value.every(isMarketRate),
      );
      setRates(payload.data);
      setLastUpdated(payload.lastUpdated);
      setRatesError(null);
      hasLoaded.current = true;
    } catch (error) {
      setRatesError(error instanceof Error ? error.message : "Market data could not be loaded.");
    } finally {
      hasLoaded.current = true;
      setRatesLoading(false);
      setRefreshing(false);
    }
  }, []);

  const loadHealth = useCallback(async () => {
    try {
      const response = await fetch("/api/health/scrapers", {
        headers: { accept: "application/json" },
        cache: "no-store",
      });
      const payload = await readApiData(response, isHealth);
      setHealth(payload.data);
      setHealthError(null);
    } catch (error) {
      setHealth(null);
      setHealthError(error instanceof Error ? error.message : "Provider health could not be loaded.");
    }
  }, []);

  useEffect(() => {
    const initial = window.setTimeout(() => {
      void loadRates();
      void loadHealth();
    }, 0);
    const interval = window.setInterval(() => {
      void loadRates();
      void loadHealth();
    }, 60_000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(interval);
    };
  }, [loadHealth, loadRates]);

  const content = (() => {
    switch (section) {
      case "gold":
        return <GoldPageContent rates={rates} />;
      case "silver":
        return <SilverPageContent rates={rates} />;
      case "currency":
        return <CurrencyPageContent rates={rates} />;
      case "petroleum":
        return <PetroleumPageContent rates={rates} />;
      case "cryptocurrency":
        return <CryptoPageContent rates={rates} />;
      case "psx":
        return <PsxPageContent rates={rates} />;
    }
  })();
  const refreshPage = () => {
    void loadRates();
    void loadHealth();
  };

  return (
    <MarketPageShell
      section={section}
      rates={rates}
      health={health}
      healthError={healthError}
      lastUpdated={lastUpdated}
      ratesLoading={ratesLoading}
      refreshing={refreshing}
      ratesError={ratesError}
      onRefresh={refreshPage}
    >
      {content}
    </MarketPageShell>
  );
}
