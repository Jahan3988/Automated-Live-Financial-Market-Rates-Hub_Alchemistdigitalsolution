"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  useId,
  useState,
  type MouseEvent,
} from "react";
import {
  AnimatedValue,
  ChangeIndicator,
  EmptyState,
  QuoteStatus,
  Skeleton,
  StatusBadge,
  Tooltip,
} from "./components";
import { Icon, type IconName } from "./icons";
import {
  formatAmount,
  formatAbsoluteChange,
  formatDelta,
  formatQuotePrice,
  formatTime,
  getCategoryLabel,
  getQuoteStatusLabel,
  getScopeLabel,
  getUnitLabel,
} from "./format";
import type { MarketCategory, MarketRate } from "./types";

const categoryIcons: Record<MarketCategory, IconName> = {
  gold: "gold",
  silver: "silver",
  currency: "currency",
  petroleum: "fuel",
  crypto: "crypto",
  stock: "stock",
};

interface MarketCardProps {
  category: MarketCategory;
  title: string;
  rate: MarketRate | null;
  index: number;
  onSelect: (rate: MarketRate) => void;
}

export function MarketCard({
  category,
  title,
  rate,
  index,
  onSelect,
}: MarketCardProps) {
  const reduceMotion = useReducedMotion();
  const categoryLabel = getCategoryLabel(category);
  const price = rate ? formatQuotePrice(rate) : null;
  const instrumentTitle = rate ? rate.name : `No ${categoryLabel.toLowerCase()} quotation`;
  const absoluteChange = rate ? formatAbsoluteChange(rate) : null;
  const delta = rate ? formatDelta(rate.changePercent) : null;

  return (
    <motion.button
      type="button"
      className={`market-card ${rate ? "market-card--interactive" : "market-card--empty"}`}
      onClick={() => rate && onSelect(rate)}
      disabled={!rate}
      initial={reduceMotion ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduceMotion ? 0 : 0.32, delay: reduceMotion ? 0 : index * 0.055 }}
      whileHover={rate && !reduceMotion ? { y: -3 } : undefined}
      whileTap={rate && !reduceMotion ? { scale: 0.99 } : undefined}
      aria-label={
        rate
          ? `View ${title}, ${price?.currency ? `${price.currency} ` : ""}${price?.amount ?? "price unavailable"}, ${getQuoteStatusLabel(rate)}, history`
          : `${title}: no published quotation`
      }
    >
      <div className="market-card__top">
        <span className="market-card__icon"><Icon name={categoryIcons[category]} size={18} /></span>
        <span className="market-card__category">{categoryLabel}</span>
        {rate ? <QuoteStatus rate={rate} /> : <StatusBadge tone="unknown">No quote</StatusBadge>}
      </div>
      <div className="market-card__name" title={instrumentTitle}>{title}</div>
      {rate ? (
        <div className="market-card__unit">
          {rate.symbol} <span aria-hidden="true">·</span> {getUnitLabel(rate.unit)}
        </div>
      ) : null}
      <div className="market-card__value-row">
        <span className="market-card__value">
          {price ? (
            <>
              {price.currency ? <small>{price.currency}</small> : null}
              <AnimatedValue value={price.amount} />
            </>
          ) : "—"}
        </span>
        {rate ? <ChangeIndicator value={rate.changePercent} compact /> : null}
      </div>
      {rate ? (
        <div className={`market-card__absolute-change market-card__absolute-change--${delta?.direction ?? "neutral"}`}>
          <span>24H MOVE</span>
          <strong>{absoluteChange ?? "Unavailable"}</strong>
        </div>
      ) : null}
      <div className="market-card__footer">
        <span title={rate ? `${rate.source.name} · ${getScopeLabel(rate.marketScope)}` : undefined}>
          {rate ? `${rate.source.name} · ${getScopeLabel(rate.marketScope)}` : "Awaiting a source"}
        </span>
        <span title={rate?.source.timestamp ? `Source timestamp ${rate.source.timestamp}` : undefined}>
          {rate ? formatTime(rate.fetchedAt ?? rate.updatedAt) : "—"}
        </span>
      </div>
    </motion.button>
  );
}

export function MarketStatusBadge({ status }: { status: string | null }) {
  if (!status || status === "unknown" || status === "unavailable") {
    return <StatusBadge tone="unknown">Market status unknown</StatusBadge>;
  }
  if (status === "open" || status === "pre_open") {
    return <StatusBadge tone="healthy">{status === "open" ? "Market open" : "Pre-open"}</StatusBadge>;
  }
  if (status === "halted") {
    return <StatusBadge tone="failed">Halted</StatusBadge>;
  }
  return <StatusBadge tone="degraded">{status === "post_close" ? "Post-close" : "Market closed"}</StatusBadge>;
}

export function CategoryFilter({
  value,
  onChange,
}: {
  value: MarketCategory | "all";
  onChange: (value: MarketCategory | "all") => void;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const options: Array<{ value: MarketCategory | "all"; label: string }> = [
    { value: "all", label: "All markets" },
    { value: "gold", label: "Gold" },
    { value: "silver", label: "Silver" },
    { value: "currency", label: "Currency" },
    { value: "petroleum", label: "Petroleum" },
    { value: "crypto", label: "Crypto" },
    { value: "stock", label: "Equities" },
  ];
  const selectedLabel = options.find((option) => option.value === value)?.label ?? "All markets";

  return (
    <div
      className="filter-dropdown"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        className="filter-dropdown__trigger"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((current) => !current)}
      >
        <Icon name="filter" size={15} />
        <span>{selectedLabel}</span>
        <Icon name="chevron" size={14} className={open ? "is-rotated" : ""} />
      </button>
      <AnimatePresence>
        {open ? (
          <motion.div
            id={id}
            className="filter-dropdown__menu"
            role="listbox"
            aria-label="Filter by market category"
            initial={{ opacity: 0, y: -5, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.14 }}
          >
            {options.map((option) => (
              <button
                type="button"
                role="option"
                aria-selected={value === option.value}
                className={`filter-dropdown__option ${value === option.value ? "is-selected" : ""}`}
                key={option.value}
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
              >
                <span>{option.label}</span>
                {value === option.value ? <Icon name="check" size={14} /> : null}
              </button>
            ))}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

interface FinancialTableProps {
  rates: MarketRate[];
  selectedId: string | null;
  onSelect: (rate: MarketRate) => void;
}

export function FinancialTable({
  rates,
  selectedId,
  onSelect,
}: FinancialTableProps) {
  if (rates.length === 0) {
    return (
      <EmptyState
        icon="search"
        title="No matching market data"
        description="Try another search or category. Rows appear only when a source has published a database snapshot."
      />
    );
  }

  return (
    <div className="table-scroll">
      <table className="financial-table">
        <thead>
          <tr>
            <th scope="col">Instrument</th>
            <th scope="col">Market</th>
            <th scope="col" className="align-right">Last price</th>
            <th scope="col">24h move</th>
            <th scope="col">Source</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {rates.map((rate) => {
            const price = formatQuotePrice(rate);
            const delta = formatDelta(rate.changePercent);
            const isSelected = selectedId === rate.id;
            const sourceLabel = `${rate.source.name} · ${rate.source.status}`;
            const timestamp = rate.source.timestamp ?? rate.fetchedAt;
            const rowLabel = `Select ${rate.name}, ${rate.symbol}`;

            return (
              <tr
                key={rate.id}
                className={isSelected ? "is-selected" : ""}
                onClick={() => onSelect(rate)}
              >
                <td>
                  <button
                    className="instrument-cell"
                    type="button"
                    aria-label={rowLabel}
                    aria-pressed={isSelected}
                    onClick={(event: MouseEvent<HTMLButtonElement>) => {
                      event.stopPropagation();
                      onSelect(rate);
                    }}
                  >
                    <span className="instrument-cell__symbol">{rate.symbol}</span>
                    <span className="instrument-cell__name">{rate.name}</span>
                  </button>
                </td>
                <td>
                  <span className="table-primary">{getCategoryLabel(rate.category)}</span>
                  <span className="table-secondary">{getScopeLabel(rate.marketScope)}</span>
                </td>
                <td className="align-right">
                  <span className="table-primary financial-amount">
                    {price.currency ? `${price.currency} ` : ""}{price.amount}
                  </span>
                  <span className="table-secondary">{getUnitLabel(rate.unit)}</span>
                </td>
                <td>
                  <span className={`table-change table-change--${delta.direction}`}>
                    {delta.label}
                  </span>
                  {rate.changeValue !== null ? (
                    <span className="table-secondary">
                      {formatAmount(rate.changeValue, rate.category === "currency" ? 4 : 2)}{" "}
                      {rate.category === "stock" ? "pts" : price.currency ?? ""}
                    </span>
                  ) : null}
                </td>
                <td>
                  <Tooltip label={`${sourceLabel}${timestamp ? ` · ${timestamp}` : ""}`}>
                    {rate.source.url ? (
                      <a
                        className="source-link"
                        href={rate.source.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <span className="source-link__name">{rate.source.name}</span>
                        <Icon name="external" size={12} />
                      </a>
                    ) : (
                      <span className="source-link source-link--static">
                        <span className="source-link__name">{rate.source.name}</span>
                      </span>
                    )}
                  </Tooltip>
                  <span className="table-secondary">{formatTime(timestamp)}</span>
                </td>
                <td>
                  <QuoteStatus rate={rate} />
                  {rate.marketStatus ? <MarketStatusBadge status={rate.marketStatus} /> : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function TableSkeleton() {
  return (
    <div className="table-skeleton" aria-label="Loading market table" role="status">
      {Array.from({ length: 5 }, (_, index) => (
        <div className="table-skeleton__row" key={index}>
          <Skeleton className="skeleton--line" />
          <Skeleton className="skeleton--value" />
          <Skeleton className="skeleton--value" />
        </div>
      ))}
    </div>
  );
}
