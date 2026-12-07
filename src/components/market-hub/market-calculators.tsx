"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Calculator, CircleAlert, Scale } from "lucide-react";
import { useId, useMemo, useState, type ReactNode } from "react";
import { AnimatedValue, QuoteStatus } from "./components";
import {
  calculateCurrencyConversion,
  calculateMetalValue,
  isUsableCalculationRate,
  type CurrencySide,
  type FxCurrency,
  type WeightUnit,
} from "./market-calculations";
import {
  formatAmount,
  formatTimestamp,
} from "./format";
import type { MarketRate } from "./types";

const weightOptions: Array<{ value: WeightUnit; label: string }> = [
  { value: "gram", label: "Grams" },
  { value: "tola", label: "Tola" },
  { value: "10_grams", label: "10-gram units" },
];

function chooseRate(candidates: MarketRate[]): MarketRate | null {
  return [...candidates].sort((left, right) => {
    const liveOrder = Number(isUsableCalculationRate(right)) - Number(isUsableCalculationRate(left));
    if (liveOrder !== 0) {
      return liveOrder;
    }
    return left.unit.localeCompare(right.unit);
  })[0] ?? null;
}

function getInternationalMetalRate(
  rates: MarketRate[],
  category: "gold" | "silver",
): MarketRate | null {
  return chooseRate(
    rates.filter(
      (rate) =>
        rate.category === category &&
        rate.marketScope === "international" &&
        (rate.symbol === (category === "gold" ? "XAU/USD/GRAM" : "XAG/USD/GRAM") ||
          rate.symbol === (category === "gold" ? "XAU/USD/TROY_OUNCE" : "XAG/USD/TROY_OUNCE")),
    ),
  );
}

function getSarafaMetalRate(
  rates: MarketRate[],
  category: "gold" | "silver",
  purity: number | null,
): MarketRate | null {
  return chooseRate(
    rates.filter(
      (rate) =>
        rate.category === category &&
        rate.marketScope === "sarafa" &&
        (purity === null || Number(rate.purityKarat) === purity),
    ),
  );
}

function ResultValue({
  resultKey,
  value,
  currency,
  detail,
}: {
  resultKey: string;
  value: number;
  currency: string;
  detail: ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        className="calculator-result"
        key={resultKey}
        initial={reduceMotion ? false : { opacity: 0, y: 7 }}
        animate={{ opacity: 1, y: 0 }}
        exit={reduceMotion ? undefined : { opacity: 0, y: -5 }}
        transition={{ duration: reduceMotion ? 0 : 0.18 }}
      >
        <span className="calculator-result__label">CALCULATED VALUE</span>
        <strong className="calculator-result__value">
          <span>{currency}</span> <AnimatedValue value={formatAmount(value, currency === "PKR" ? 2 : 4)} />
        </strong>
        {detail}
      </motion.div>
    </AnimatePresence>
  );
}

export function MetalCalculator({
  category,
  rates,
}: {
  category: "gold" | "silver";
  rates: MarketRate[];
}) {
  const formId = useId();
  const [purity, setPurity] = useState("24");
  const [weight, setWeight] = useState("1");
  const [unit, setUnit] = useState<WeightUnit>("gram");
  const [source, setSource] = useState<"international" | "sarafa">("international");
  const reduceMotion = useReducedMotion();
  const selectedPurity = category === "gold" ? Number(purity) : null;
  const quote = useMemo(
    () => source === "international"
      ? getInternationalMetalRate(rates, category)
      : getSarafaMetalRate(rates, category, selectedPurity),
    [category, rates, selectedPurity, source],
  );
  const amount = weight.trim() === "" ? Number.NaN : Number(weight);
  const purityFactor = source === "international" && category === "gold"
    ? Number(purity) / 24
    : 1;
  const result = quote
    ? calculateMetalValue(quote, amount, unit, purityFactor)
    : null;
  const freshQuote = Boolean(quote && isUsableCalculationRate(quote));
  const sourceLabel = source === "international"
    ? "International spot"
    : "Pakistan Sarafa quotation";

  return (
    <section className="panel calculator-panel" aria-labelledby={`${formId}-title`}>
      <div className="panel-heading calculator-panel__heading">
        <div>
          <div className="eyebrow"><span className="eyebrow__dash" />LIVE-RATE CALCULATOR</div>
          <h2 id={`${formId}-title`}>{category === "gold" ? "Gold value calculator" : "Silver weight calculator"}</h2>
          <p>Calculations use only fresh, validated market quotes.</p>
        </div>
        <span className="calculator-panel__icon"><Calculator size={17} aria-hidden="true" /></span>
      </div>

      <div className="calculator-layout">
        <div className="calculator-fields">
          {category === "gold" ? (
            <label className="calculator-field" htmlFor={`${formId}-purity`}>
              <span>Purity</span>
              <select id={`${formId}-purity`} value={purity} onChange={(event) => setPurity(event.currentTarget.value)}>
                {["24", "22", "21", "18"].map((karat) => (
                  <option value={karat} key={karat}>{karat}K</option>
                ))}
              </select>
            </label>
          ) : (
            <div className="calculator-field calculator-field--static">
              <span>Material</span>
              <strong>Silver</strong>
            </div>
          )}

          <label className="calculator-field" htmlFor={`${formId}-weight`}>
            <span>Weight</span>
            <input
              id={`${formId}-weight`}
              type="number"
              inputMode="decimal"
              min="0.001"
              step="any"
              value={weight}
              onChange={(event) => setWeight(event.currentTarget.value)}
            />
          </label>

          <label className="calculator-field" htmlFor={`${formId}-unit`}>
            <span>Measurement unit</span>
            <select id={`${formId}-unit`} value={unit} onChange={(event) => setUnit(event.currentTarget.value as WeightUnit)}>
              {weightOptions.map((option) => (
                <option value={option.value} key={option.value}>{option.label}</option>
              ))}
            </select>
          </label>

          <label className="calculator-field" htmlFor={`${formId}-source`}>
            <span>Market price source</span>
            <select id={`${formId}-source`} value={source} onChange={(event) => setSource(event.currentTarget.value as typeof source)}>
              <option value="international">International spot</option>
              <option value="sarafa">Pakistan Sarafa quotation</option>
            </select>
          </label>
        </div>

        <div className="calculator-output" aria-live="polite">
          {result && quote ? (
            <ResultValue
              resultKey={`${quote.id}:${weight}:${unit}:${purity}`}
              value={result.value}
              currency={result.currency}
              detail={
                <>
                  <div className="calculator-breakdown">
                    <span><Scale size={13} aria-hidden="true" /> Weight converted</span>
                    <strong>{formatAmount(result.gramWeight, 3)} g</strong>
                    {category === "gold" ? (
                      <>
                        <span>Purity adjustment</span>
                        <strong>{source === "international" ? `${purity}/24` : "Published Sarafa purity"}</strong>
                      </>
                    ) : null}
                    <span>Calculated rate</span>
                    <strong>{formatAmount(result.pricePerGram, 4)} {result.currency} / g</strong>
                  </div>
                  <div className="calculator-source">
                    <QuoteStatus rate={quote} />
                    <span>{quote.source.name} · {formatTimestamp(quote.source.timestamp ?? quote.fetchedAt ?? quote.updatedAt)}</span>
                    {quote.source.url ? (
                      <a href={quote.source.url} target="_blank" rel="noopener noreferrer">Source</a>
                    ) : null}
                  </div>
                </>
              }
            />
          ) : (
            <div className="calculator-unavailable" role="status">
              <CircleAlert size={17} aria-hidden="true" />
              <div>
                <strong>
                  {!freshQuote
                    ? `Fresh ${sourceLabel.toLowerCase()} data unavailable`
                    : "Enter a positive weight to calculate"}
                </strong>
                <span>
                  {!freshQuote
                    ? "Stale and estimated rates are not used for calculator results."
                    : "Weight must be greater than zero."}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      <p className="calculator-disclaimer">
        {source === "international"
          ? "International spot output is a purity-adjusted estimate, not a local Sarafa or retail quotation."
          : "Calculated from the selected Sarafa quote; excludes workmanship, taxes, and other dealer charges."}
      </p>
      <motion.div
        className="calculator-motion-rule"
        initial={reduceMotion ? false : { scaleX: 0 }}
        animate={{ scaleX: 1 }}
        transition={{ duration: reduceMotion ? 0 : 0.35 }}
      />
    </section>
  );
}

const fxCurrencies: FxCurrency[] = ["PKR", "USD", "EUR", "GBP", "SAR", "AED"];
const fxCurrencyNames: Record<FxCurrency, string> = {
  PKR: "Pakistani Rupee",
  USD: "US Dollar",
  EUR: "Euro",
  GBP: "British Pound",
  SAR: "Saudi Riyal",
  AED: "UAE Dirham",
};

function conversionBreakdown(
  amount: number,
  from: FxCurrency,
  to: FxCurrency,
  side: CurrencySide,
  breakdown: Array<{ currency: Exclude<FxCurrency, "PKR">; rate: number }>,
): string {
  if (from === to) {
    return "Same currency; no exchange rate applied.";
  }
  const rateFor = (currency: FxCurrency) =>
    breakdown.find((item) => item.currency === currency)?.rate;
  if (from === "PKR") {
    const targetRate = rateFor(to);
    return targetRate === undefined
      ? "PKR amount converted using the selected market quote."
      : `${formatAmount(amount, 4)} PKR ÷ ${formatAmount(targetRate, 4)} PKR/${to} (${side} quote)`;
  }
  const fromRate = rateFor(from);
  if (to === "PKR") {
    return fromRate === undefined
      ? "Foreign currency converted using the selected market quote."
      : `${formatAmount(amount, 4)} ${from} × ${formatAmount(fromRate, 4)} PKR/${from} (${side} quote)`;
  }
  const toRate = rateFor(to);
  return fromRate === undefined || toRate === undefined
    ? "Cross-rate calculated through the selected Pakistani market."
    : `${formatAmount(amount, 4)} ${from} × ${formatAmount(fromRate, 4)} ÷ ${formatAmount(toRate, 4)} (${side} quotes)`;
}

export function CurrencyConverter({ rates }: { rates: MarketRate[] }) {
  const formId = useId();
  const [amount, setAmount] = useState("1");
  const [from, setFrom] = useState<FxCurrency>("USD");
  const [to, setTo] = useState<FxCurrency>("PKR");
  const [marketScope, setMarketScope] = useState<"pakistan_interbank" | "pakistan_open">("pakistan_interbank");
  const [side, setSide] = useState<CurrencySide>("mid");
  const reduceMotion = useReducedMotion();
  const numericAmount = amount.trim() === "" ? Number.NaN : Number(amount);
  const conversion = calculateCurrencyConversion({
    amount: numericAmount,
    from,
    to,
    side,
    marketScope,
    rates,
  });

  return (
    <section className="panel calculator-panel currency-converter" aria-labelledby={`${formId}-title`}>
      <div className="panel-heading calculator-panel__heading">
        <div>
          <div className="eyebrow"><span className="eyebrow__dash" />CROSS-RATE TOOL</div>
          <h2 id={`${formId}-title`}>Currency converter</h2>
          <p>Uses published buy, sell, or midpoint quotes from one Pakistani market.</p>
        </div>
        <span className="calculator-panel__icon"><Calculator size={17} aria-hidden="true" /></span>
      </div>

      <div className="currency-converter__fields">
        <label className="calculator-field" htmlFor={`${formId}-amount`}>
          <span>Amount</span>
          <input
            id={`${formId}-amount`}
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={amount}
            onChange={(event) => setAmount(event.currentTarget.value)}
          />
        </label>
        <label className="calculator-field" htmlFor={`${formId}-from`}>
          <span>From</span>
          <select id={`${formId}-from`} value={from} onChange={(event) => setFrom(event.currentTarget.value as FxCurrency)}>
            {fxCurrencies.map((currency) => <option value={currency} key={currency}>{currency} · {fxCurrencyNames[currency]}</option>)}
          </select>
        </label>
        <span className="currency-converter__arrow" aria-hidden="true">→</span>
        <label className="calculator-field" htmlFor={`${formId}-to`}>
          <span>To</span>
          <select id={`${formId}-to`} value={to} onChange={(event) => setTo(event.currentTarget.value as FxCurrency)}>
            {fxCurrencies.map((currency) => <option value={currency} key={currency}>{currency} · {fxCurrencyNames[currency]}</option>)}
          </select>
        </label>
      </div>

      <div className="currency-converter__controls">
        <label className="calculator-field" htmlFor={`${formId}-market`}>
          <span>Market</span>
          <select
            id={`${formId}-market`}
            value={marketScope}
            onChange={(event) => setMarketScope(event.currentTarget.value as typeof marketScope)}
          >
            <option value="pakistan_interbank">Pakistan interbank</option>
            <option value="pakistan_open">Pakistan open market</option>
          </select>
        </label>
        <label className="calculator-field" htmlFor={`${formId}-side`}>
          <span>Rate side</span>
          <select id={`${formId}-side`} value={side} onChange={(event) => setSide(event.currentTarget.value as CurrencySide)}>
            <option value="mid">Published midpoint</option>
            <option value="buy">Buy rates</option>
            <option value="sell">Sell rates</option>
          </select>
        </label>
      </div>

      <div className="currency-converter__result" aria-live="polite">
        {conversion ? (
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              className="calculator-result"
              key={`${from}:${to}:${marketScope}:${side}:${conversion.value}`}
              initial={reduceMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduceMotion ? undefined : { opacity: 0, y: -4 }}
              transition={{ duration: reduceMotion ? 0 : 0.18 }}
            >
              <span className="calculator-result__label">CONVERTED AMOUNT · {marketScope === "pakistan_open" ? "OPEN MARKET" : "INTERBANK"}</span>
              <strong className="calculator-result__value">
                <span>{to}</span> <AnimatedValue value={formatAmount(conversion.value, to === "PKR" ? 2 : 4)} />
              </strong>
              <span className="calculator-result__breakdown">
                {conversionBreakdown(numericAmount, from, to, side, conversion.breakdown)}
              </span>
            </motion.div>
          </AnimatePresence>
        ) : (
          <div className="calculator-unavailable" role="status">
            <CircleAlert size={17} aria-hidden="true" />
            <div>
              <strong>Required market quote unavailable</strong>
              <span>Fresh rates for the selected currency pair, market, and side are required. No other market is substituted.</span>
            </div>
          </div>
        )}
      </div>
      <p className="calculator-disclaimer">
        Cross-currency conversions use the selected market’s PKR quotes for both currencies. Results are indicative and source-dependent.
      </p>
    </section>
  );
}
