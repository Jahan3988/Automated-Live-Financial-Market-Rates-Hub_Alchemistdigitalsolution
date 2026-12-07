"use client";

import {
  AnimatePresence,
  MotionConfig,
  motion,
  useReducedMotion,
} from "motion/react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  useState,
  type ChangeEvent,
} from "react";
import {
  Button,
  Drawer,
  EmptyState,
  ErrorState,
  LiveIndicator,
  Modal,
  Skeleton,
  StatusBadge,
  Toast,
} from "./components";
import { Icon } from "./icons";
import { PAKISTAN_TIME_ZONE } from "@/lib/time-zone";
import {
  formatTime,
  getCategoryLabel,
  isLiveQuote,
  isMarketRate,
} from "./format";
import { MarketChart } from "./market-chart";
import { MarketInsights } from "./market-insights";
import {
  CategoryFilter,
  FinancialTable,
  MarketCard,
  TableSkeleton,
} from "./market-widgets";
import {
  SideNavigation,
  type SectionKey,
} from "./navigation";
import {
  getServerThemeSnapshot,
  getThemeSnapshot,
  subscribeTheme,
  updateTheme,
} from "./theme-store";
import type {
  HistorySeries,
  MarketCategory,
  MarketRate,
  ScraperHealth,
} from "./types";

type CategoryFilterValue = MarketCategory | "all";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isScraperHealth(value: unknown): value is ScraperHealth {
  return (
    isRecord(value) &&
    ["healthy", "degraded", "failed", "unknown"].includes(String(value.status)) &&
    Array.isArray(value.categories) &&
    value.categories.every(
      (item) =>
        isRecord(item) &&
        typeof item.symbol === "string" &&
        categoryOrder.includes(item.category as MarketCategory) &&
        ["success", "fallback_used", "failed", "unknown"].includes(String(item.status)) &&
        (item.recordsUpdated === null ||
          (typeof item.recordsUpdated === "number" && Number.isInteger(item.recordsUpdated))) &&
        (item.executionMs === null ||
          (typeof item.executionMs === "number" && Number.isInteger(item.executionMs))) &&
        (item.lastRunAt === null || typeof item.lastRunAt === "string"),
    )
  );
}

function isHistoryPayload(value: unknown): value is { series: HistorySeries[] } {
  return (
    isRecord(value) &&
    Array.isArray(value.series) &&
    value.series.every((item) => {
      return (
        isRecord(item) &&
        categoryOrder.includes(item.category as MarketCategory) &&
        typeof item.marketScope === "string" &&
        typeof item.unit === "string" &&
        (item.currency === null || typeof item.currency === "string") &&
        Array.isArray(item.points) &&
        item.points.every(
          (point) =>
            isRecord(point) &&
            typeof point.recordedAt === "string" &&
            typeof point.unit === "string" &&
            (point.price === null || typeof point.price === "string") &&
            (point.priceUsd === null || typeof point.priceUsd === "string") &&
            (point.pricePkr === null || typeof point.pricePkr === "string"),
        )
      );
    })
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

const categoryOrder: MarketCategory[] = [
  "gold",
  "silver",
  "currency",
  "petroleum",
  "crypto",
  "stock",
];

interface MarketCardSpec {
  category: MarketCategory;
  title: string;
  symbol: string;
  marketScope: string;
}

const marketCardOrder: MarketCardSpec[] = [
  { category: "gold", title: "International Gold", symbol: "XAU/USD/TROY_OUNCE", marketScope: "international" },
  { category: "silver", title: "International Silver", symbol: "XAG/USD/TROY_OUNCE", marketScope: "international" },
  { category: "currency", title: "USD / PKR", symbol: "USD/PKR", marketScope: "pakistan_interbank" },
  { category: "currency", title: "EUR / PKR", symbol: "EUR/PKR", marketScope: "pakistan_interbank" },
  { category: "currency", title: "GBP / PKR", symbol: "GBP/PKR", marketScope: "pakistan_interbank" },
  { category: "petroleum", title: "Petrol", symbol: "PETROL_SUPER", marketScope: "pakistan_national" },
  { category: "petroleum", title: "High-Speed Diesel", symbol: "HIGH_SPEED_DIESEL", marketScope: "pakistan_national" },
  { category: "crypto", title: "Bitcoin", symbol: "BTC", marketScope: "international" },
  { category: "crypto", title: "Ethereum", symbol: "ETH", marketScope: "international" },
  { category: "stock", title: "KSE-100", symbol: "KSE-100", marketScope: "pakistan_national" },
];

function findPreferredRate(
  rates: MarketRate[],
  spec: MarketCardSpec,
): MarketRate | null {
  return rates.find(
    (rate) =>
      rate.category === spec.category &&
      rate.symbol.toUpperCase() === spec.symbol &&
      rate.marketScope === spec.marketScope,
  ) ?? null;
}

function healthTone(status: ScraperHealth["status"]): "healthy" | "degraded" | "failed" | "unknown" {
  return status;
}

function categoryHealthTone(
  status: ScraperHealth["categories"][number]["status"],
): "healthy" | "degraded" | "failed" | "unknown" {
  if (status === "success") {
    return "healthy";
  }
  if (status === "fallback_used") {
    return "degraded";
  }
  if (status === "failed") {
    return "failed";
  }
  return "unknown";
}

function categoryHealthLabel(status: ScraperHealth["categories"][number]["status"]): string {
  if (status === "success") return "Successful";
  if (status === "fallback_used") return "Fallback used";
  if (status === "failed") return "Failed";
  return "No run recorded";
}

function sourceHealthMessage(status: ScraperHealth["status"]): string {
  if (status === "healthy") return "All scheduled categories reported success";
  if (status === "degraded") return "Some categories used a fallback or have no run";
  if (status === "failed") return "One or more category synchronizations failed";
  return "No synchronization history is available";
}

function HeaderSearch({
  value,
  onChange,
}: {
  value: string;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
}) {
  return (
    <label className="header-search">
      <Icon name="search" size={16} />
      <input
        aria-label="Search instruments"
        type="search"
        placeholder="Search instruments"
        value={value}
        onChange={onChange}
      />
      <kbd>/</kbd>
    </label>
  );
}

function FeedMonitor({
  health,
  error,
  loading,
}: {
  health: ScraperHealth | null;
  error: string | null;
  loading: boolean;
}) {
  return (
    <section className="panel feed-panel" id="data-sources" aria-labelledby="feed-title">
      <div className="panel-heading feed-panel__heading">
        <div>
          <div className="eyebrow"><span className="eyebrow__dash" />PROVENANCE MONITOR</div>
          <h2 id="feed-title">Source health</h2>
        </div>
        {health ? (
          <StatusBadge tone={healthTone(health.status)}>
            {health.status === "healthy"
              ? "Operational"
              : health.status === "unknown"
                ? "No history"
                : health.status === "failed"
                  ? "Attention"
                  : "Degraded"}
          </StatusBadge>
        ) : null}
      </div>
      <p className="feed-panel__summary">
        {health ? sourceHealthMessage(health.status) : "Latest recorded synchronization by category."}
      </p>

      {error ? (
        <div className="feed-panel__error" role="status">
          <Icon name="info" size={15} />
          <span>{error}</span>
        </div>
      ) : null}

      {loading ? (
        <div className="feed-list" role="status" aria-label="Loading source health">
          {categoryOrder.slice(0, 4).map((category) => (
            <div className="feed-row feed-row--skeleton" key={category}>
              <Skeleton className="skeleton--avatar" />
              <Skeleton className="skeleton--line" />
              <Skeleton className="skeleton--value" />
            </div>
          ))}
        </div>
      ) : health ? (
        <div className="feed-list">
          {health.categories.map((item) => (
            <div className="feed-row" key={item.category}>
              <span className="feed-row__icon">
                <Icon
                  name={
                    item.category === "gold"
                      ? "gold"
                      : item.category === "silver"
                        ? "silver"
                        : item.category === "currency"
                          ? "currency"
                          : item.category === "petroleum"
                            ? "fuel"
                            : item.category === "crypto"
                              ? "crypto"
                              : "stock"
                  }
                  size={15}
                />
              </span>
              <span className="feed-row__name">{getCategoryLabel(item.category)}</span>
              <span className="feed-row__meta">
                {item.lastRunAt ? `${formatTime(item.lastRunAt)} · ${item.recordsUpdated ?? 0} rows` : "No recorded run"}
              </span>
              <StatusBadge tone={categoryHealthTone(item.status)}>
                {categoryHealthLabel(item.status)}
              </StatusBadge>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState
          icon="database"
          title="Source status unavailable"
          description="The health endpoint did not return synchronization records."
        />
      )}
      <div className="feed-panel__footer">
        <span><Icon name="shield" size={14} /> Source-attributed snapshots</span>
        <span>Errors remain private</span>
      </div>
    </section>
  );
}

export default function MarketDashboard() {
  const reduceMotion = useReducedMotion();
  const [rates, setRates] = useState<MarketRate[]>([]);
  const [health, setHealth] = useState<ScraperHealth | null>(null);
  const [ratesLoading, setRatesLoading] = useState(true);
  const [healthLoading, setHealthLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [ratesError, setRatesError] = useState<string | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [clientSnapshotStale, setClientSnapshotStale] = useState(false);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<CategoryFilterValue>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [historyDays, setHistoryDays] = useState<"24h" | 7 | 30>(7);
  const [historySeries, setHistorySeries] = useState<HistorySeries | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<SectionKey>("overview");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [dataNoteOpen, setDataNoteOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: "success" | "warning" | "error" } | null>(null);
  const [now, setNow] = useState<Date | null>(null);
  const theme = useSyncExternalStore(
    subscribeTheme,
    getThemeSnapshot,
    getServerThemeSnapshot,
  );
  const ratesRef = useRef<MarketRate[]>([]);
  const hasLoadedRates = useRef(false);

  const selectedRate = useMemo(
    () => rates.find((rate) => rate.id === selectedId) ?? null,
    [rates, selectedId],
  );
  const featuredRates = useMemo(
    () =>
      marketCardOrder.map((item) => ({
        ...item,
        rate: findPreferredRate(rates, item),
      })),
    [rates],
  );
  const filteredRates = useMemo(() => {
    const query = search.trim().toLowerCase();
    return rates.filter((rate) => {
      const matchesCategory = category === "all" || rate.category === category;
      const matchesQuery =
        query.length === 0 ||
        [
          rate.symbol,
          rate.name,
          rate.category,
          rate.marketScope,
          rate.source.name,
        ].some((value) => value.toLowerCase().includes(query));
      return matchesCategory && matchesQuery;
    });
  }, [category, rates, search]);
  const liveCount = rates.filter(isLiveQuote).length;
  const delayedCount = rates.filter(
    (rate) => rate.status.isStale || rate.status.data === "stale",
  ).length;

  const loadRates = useCallback(async (notify = false) => {
    const firstLoad = !hasLoadedRates.current;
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
      ratesRef.current = payload.data;
      hasLoadedRates.current = true;
      setLastUpdated(payload.lastUpdated);
      setRatesError(null);
      setClientSnapshotStale(false);
      setSelectedId((current) =>
        current && payload.data.some((rate) => rate.id === current)
          ? current
          : payload.data[0]?.id ?? null,
      );
      if (notify) {
        setToast({ message: "Latest database snapshots reloaded.", tone: "success" });
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Market data could not be loaded.";
      setRatesError(message);
      setClientSnapshotStale(ratesRef.current.length > 0);
      if (notify) {
        setToast({
          message: ratesRef.current.length > 0
            ? "Refresh failed. Showing the last loaded snapshot."
            : "Market data could not be loaded.",
          tone: "error",
        });
      }
    } finally {
      setRatesLoading(false);
      setRefreshing(false);
    }
  }, []);

  const loadHealth = useCallback(async () => {
    setHealthLoading(true);
    try {
      const response = await fetch("/api/health/scrapers", {
        headers: { accept: "application/json" },
        cache: "no-store",
      });
      const payload = await readApiData(response, isScraperHealth);
      setHealth(payload.data);
      setHealthError(null);
    } catch (error) {
      setHealthError(
        error instanceof Error ? error.message : "Source health could not be loaded.",
      );
    } finally {
      setHealthLoading(false);
    }
  }, []);

  useEffect(() => {
    const firstClockUpdate = window.setTimeout(() => setNow(new Date()), 0);
    const clock = window.setInterval(() => setNow(new Date()), 60_000);
    return () => {
      window.clearTimeout(firstClockUpdate);
      window.clearInterval(clock);
    };
  }, []);

  useEffect(() => {
    function focusSearchShortcut(event: KeyboardEvent) {
      if (
        event.key === "/" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !(event.target instanceof HTMLElement && (
          event.target.isContentEditable ||
          ["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName)
        ))
      ) {
        event.preventDefault();
        document.querySelector<HTMLInputElement>(".header-search input")?.focus();
      }
    }
    window.addEventListener("keydown", focusSearchShortcut);
    return () => window.removeEventListener("keydown", focusSearchShortcut);
  }, []);

  useEffect(() => {
    const initialLoad = window.setTimeout(() => {
      void loadRates();
      void loadHealth();
    }, 0);
    const interval = window.setInterval(() => {
      void loadRates();
      void loadHealth();
    }, 60_000);
    return () => {
      window.clearTimeout(initialLoad);
      window.clearInterval(interval);
    };
  }, [loadHealth, loadRates]);

  const historyQueryDays = historyDays === 30 ? 30 : 7;

  useEffect(() => {
    if (!selectedRate) {
      return;
    }
    const controller = new AbortController();
    const params = new URLSearchParams({
      days: String(historyQueryDays),
      category: selectedRate.category,
      market_scope: selectedRate.marketScope,
    });
    const path = `/api/rates/history/${encodeURIComponent(selectedRate.symbol)}?${params}`;
    const request = window.setTimeout(() => {
      setHistoryLoading(true);
      setHistoryError(null);
      setHistorySeries(null);
      void fetch(path, {
        headers: { accept: "application/json" },
        cache: "no-store",
        signal: controller.signal,
      })
        .then((response) => readApiData(response, isHistoryPayload))
        .then(({ data }) => {
          const series = data.series.find(
            (item) =>
              item.symbol === selectedRate.symbol &&
              item.category === selectedRate.category &&
              item.marketScope === selectedRate.marketScope &&
              item.unit === selectedRate.unit,
          );
          setHistorySeries(series ?? null);
        })
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === "AbortError") {
            return;
          }
          setHistoryError(
            error instanceof Error
              ? error.message
              : "Historical data could not be loaded.",
          );
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setHistoryLoading(false);
          }
        });
    }, 0);

    return () => {
      window.clearTimeout(request);
      controller.abort();
    };
  }, [historyQueryDays, selectedRate]);

  useEffect(() => {
    if (!toast) {
      return;
    }
    const timeout = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  const handleThemeToggle = () => {
    updateTheme(theme === "dark" ? "light" : "dark");
  };

  const handleSelectRate = (rate: MarketRate) => {
    setSelectedId(rate.id);
    document.getElementById("price-history")?.scrollIntoView({
      behavior: reduceMotion ? "auto" : "smooth",
      block: "start",
    });
  };

  const handleNavigation = (section: SectionKey) => {
    setActiveSection(section);
    setMobileNavOpen(false);
  };

  const onSearchChange = (event: ChangeEvent<HTMLInputElement>) => {
    setSearch(event.currentTarget.value);
  };

  const headerDate = now
    ? new Intl.DateTimeFormat("en", {
        weekday: "long",
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: PAKISTAN_TIME_ZONE,
      }).format(now)
    : "—";
  const headerTime = now ? formatTime(now.toISOString()) : "—";
  const currentFeedTone = ratesError && rates.length === 0
    ? "failed"
    : clientSnapshotStale || delayedCount > 0
      ? "delayed"
      : liveCount > 0
        ? "live"
        : "idle";

  return (
    <MotionConfig reducedMotion="user">
      <div className="app-shell">
        <aside className="sidebar" aria-label="Application sidebar">
          <SideNavigation
            active={activeSection}
            health={health}
            onNavigate={handleNavigation}
          />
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
              <span className="topbar__section">MARKET OVERVIEW</span>
              <span className="topbar__divider" />
              <span className="topbar__date">{headerDate}</span>
            </div>
            <div className="topbar__actions">
              <HeaderSearch value={search} onChange={onSearchChange} />
              <LiveIndicator
                label={
                  currentFeedTone === "live"
                    ? "LIVE DATA"
                    : currentFeedTone === "delayed"
                      ? "SESSION SNAPSHOT"
                      : currentFeedTone === "failed"
                        ? "FEED UNAVAILABLE"
                        : "NO LIVE QUOTES"
                }
                tone={currentFeedTone}
              />
              <span className="topbar__clock"><Icon name="clock" size={14} />{headerTime}</span>
              <Button
                variant="icon"
                icon="search"
                className="mobile-search-button"
                onClick={() => setMobileSearchOpen((open) => !open)}
                aria-label={mobileSearchOpen ? "Close instrument search" : "Open instrument search"}
                aria-expanded={mobileSearchOpen}
              />
              <Button
                variant="icon"
                icon={theme === "dark" ? "sun" : "moon"}
                onClick={handleThemeToggle}
                aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
                title={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
              />
              <Button
                variant="icon"
                icon="info"
                onClick={() => setDataNoteOpen(true)}
                aria-label="About market data"
                title="About market data"
              />
            </div>
            <AnimatePresence>
              {mobileSearchOpen ? (
                <motion.div
                  className="mobile-search-popover"
                  initial={reduceMotion ? false : { opacity: 0, y: -5 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduceMotion ? undefined : { opacity: 0, y: -4 }}
                  transition={{ duration: reduceMotion ? 0 : 0.16 }}
                >
                  <HeaderSearch value={search} onChange={onSearchChange} />
                </motion.div>
              ) : null}
            </AnimatePresence>
          </header>

          <main className="main-content">
            <motion.div
              className="page-content"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: reduceMotion ? 0 : 0.3 }}
            >
              <section className="page-intro" id="market-overview">
                <div>
                  <div className="eyebrow"><span className="eyebrow__dash" />GLOBAL MARKETS · PAKISTAN</div>
                  <h1>Market overview<span className="page-intro__period">.</span></h1>
                  <p>
                    A clear view of published prices, market movement, and source
                    quality across global and Pakistani markets.
                  </p>
                </div>
                <div className="page-intro__actions">
                  <div className="updated-note">
                    <span className="updated-note__label">LATEST DATABASE UPDATE</span>
                    <strong>{lastUpdated ? formatTime(lastUpdated) : "—"}</strong>
                  </div>
                  <Button
                    variant="primary"
                    icon="refresh"
                    onClick={() => void loadRates(true)}
                    disabled={refreshing}
                    className={refreshing ? "is-refreshing" : ""}
                  >
                    {refreshing ? "Refreshing" : "Refresh"}
                  </Button>
                </div>
              </section>

              {ratesError && rates.length > 0 ? (
                <ErrorState
                  title="Showing the last loaded snapshot"
                  description={`${ratesError} The displayed data is not confirmed by this refresh.`}
                  action={<StatusBadge tone="delayed">Refresh failed</StatusBadge>}
                />
              ) : null}
              {ratesError && rates.length === 0 ? (
                <ErrorState
                  title="Market feed could not be reached"
                  description={ratesError}
                  action={
                    <Button variant="secondary" icon="refresh" onClick={() => void loadRates(true)}>
                      Try again
                    </Button>
                  }
                />
              ) : null}

              {ratesLoading && rates.length === 0 ? (
                <section className="market-card-grid" aria-label="Market snapshots loading">
                  {Array.from({ length: marketCardOrder.length }, (_, index) => (
                    <div className="market-card market-card--skeleton" key={index}>
                      <div className="market-card__top"><Skeleton className="skeleton--avatar" /><Skeleton className="skeleton--short" /></div>
                      <Skeleton className="skeleton--line" />
                      <Skeleton className="market-card__skeleton-value" />
                      <Skeleton className="skeleton--short" />
                    </div>
                  ))}
                </section>
              ) : (
                <section className="market-card-grid" aria-label="Global market overview">
                  {featuredRates.map((item, index) => (
                    <MarketCard
                      key={`${item.category}:${item.symbol}`}
                      category={item.category}
                      title={item.title}
                      rate={item.rate}
                      index={index}
                      onSelect={handleSelectRate}
                    />
                  ))}
                </section>
              )}

              <div className="market-summary-strip" aria-label="Market data summary">
                <div className="market-summary-strip__item">
                  <span className="market-summary-strip__label">TRACKED INSTRUMENTS</span>
                  <strong className="financial-amount">
                    {rates.length === 0 && (ratesLoading || ratesError) ? "—" : rates.length}
                  </strong>
                </div>
                <div className="market-summary-strip__item">
                  <span className="market-summary-strip__label">CURRENTLY LIVE</span>
                  <strong className="financial-amount">
                    {rates.length === 0 && (ratesLoading || ratesError) ? "—" : liveCount}
                  </strong>
                </div>
                <div className="market-summary-strip__item">
                  <span className="market-summary-strip__label">MARKED STALE</span>
                  <strong className="financial-amount">
                    {rates.length === 0 && (ratesLoading || ratesError) ? "—" : delayedCount}
                  </strong>
                </div>
                <div className="market-summary-strip__note">
                  <Icon name="shield" size={16} />
                  <span>Every quote retains source attribution and status</span>
                </div>
              </div>

              <MarketInsights
              rates={rates}
              health={health}
              lastUpdated={lastUpdated}
              />

              <div className="analysis-grid">
                <MarketChart
                  rate={selectedRate}
                  series={historySeries}
                  loading={historyLoading}
                  error={historyError}
                  days={historyDays}
                  now={now?.getTime() ?? null}
                  onDaysChange={setHistoryDays}
                />
                <FeedMonitor
                  health={health}
                  error={healthError}
                  loading={healthLoading}
                />
              </div>

              <section className="panel market-table-panel" id="market-table" aria-labelledby="market-table-title">
                <div className="panel-heading market-table-panel__heading">
                  <div>
                    <div className="eyebrow"><span className="eyebrow__dash" />LIVE INSTRUMENT UNIVERSE</div>
                    <h2 id="market-table-title">Market data</h2>
                    <p>Source-attributed current snapshots with calculated 24-hour movement.</p>
                  </div>
                  <div className="market-table-panel__controls">
                    <span className="table-count">
                      {rates.length === 0 && (ratesLoading || ratesError)
                        ? ratesError ? "Unavailable" : "Loading"
                        : `${filteredRates.length} ${filteredRates.length === 1 ? "instrument" : "instruments"}`}
                    </span>
                    <CategoryFilter value={category} onChange={setCategory} />
                  </div>
                </div>
                {ratesLoading && rates.length === 0 ? (
                  <TableSkeleton />
                ) : ratesError && rates.length === 0 ? (
                  <EmptyState
                    icon="database"
                    title="No database connection"
                    description="Market rows appear here once the public rates API is configured and returns Supabase snapshots."
                  />
                ) : (
                  <FinancialTable
                    rates={filteredRates}
                    selectedId={selectedId}
                    onSelect={handleSelectRate}
                  />
                )}
                <div className="market-table-panel__footer">
                  <span><Icon name="clock" size={14} />Timestamp shown in Pakistan time (PKT)</span>
                  <span>Previous 24h baseline · not previous poll</span>
                  {ratesError ? (
                    <span className="market-table-panel__warning">
                      {clientSnapshotStale
                        ? "Refresh issue · last snapshot retained"
                        : "Rate service unavailable"}
                    </span>
                  ) : null}
                </div>
              </section>

              <footer className="page-footer">
                <span>PAK MARKET INTELLIGENCE</span>
                <span>Reference information only · verify local quotations with the attributed source</span>
                <span>PKT {now ? new Intl.DateTimeFormat("en", {
                  year: "numeric",
                  timeZone: PAKISTAN_TIME_ZONE,
                }).format(now) : ""}</span>
              </footer>
            </motion.div>
          </main>
        </div>

        <Drawer
          open={mobileNavOpen}
          onClose={() => setMobileNavOpen(false)}
          title="Navigation"
        >
          <SideNavigation
            active={activeSection}
            health={health}
            onNavigate={handleNavigation}
          />
        </Drawer>

        <Modal
          open={dataNoteOpen}
          onClose={() => setDataNoteOpen(false)}
          title="Market data standards"
        >
          <div className="data-note">
            <div className="data-note__item">
              <span className="data-note__icon"><Icon name="shield" size={18} /></span>
              <div><strong>Provenance first</strong><p>Each displayed quote carries its provider, source timestamp, and fetch status.</p></div>
            </div>
            <div className="data-note__item">
              <span className="data-note__icon"><Icon name="clock" size={18} /></span>
              <div><strong>Stale is not live</strong><p>Delayed snapshots remain labeled and are never presented as newly verified prices.</p></div>
            </div>
            <div className="data-note__item">
              <span className="data-note__icon"><Icon name="chart" size={18} /></span>
              <div><strong>History is observed</strong><p>Charts use stored snapshots only. No synthetic observations are added.</p></div>
            </div>
            <div className="data-note__footer">
              API status · {ratesError ? "Unavailable" : rates.length > 0 ? "Connected" : "Awaiting database data"}
            </div>
          </div>
        </Modal>

        <div className="toast-region" aria-live="polite" aria-atomic="true">
          <AnimatePresence>
            {toast ? (
              <Toast
                message={toast.message}
                tone={toast.tone}
                onDismiss={() => setToast(null)}
              />
            ) : null}
          </AnimatePresence>
        </div>
      </div>
    </MotionConfig>
  );
}
