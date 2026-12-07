"use client";

import {
  Activity,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  CircleHelp,
  Database,
  FileClock,
  KeyRound,
  LogOut,
  Menu,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sun,
  X,
  XCircle,
  Zap,
} from "lucide-react";
import { AnimatePresence, motion, MotionConfig, useReducedMotion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PAKISTAN_TIME_ZONE, PAKISTAN_TIME_ZONE_LABEL } from "@/lib/time-zone";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  getServerThemeSnapshot,
  getThemeSnapshot,
  subscribeTheme,
  updateTheme,
} from "@/components/market-hub/theme-store";
import type {
  AdminCategoryHealth,
  AdminScraperLog,
} from "@/lib/admin/admin-data";
import type { MarketCategory } from "@/lib/market-data/types";

type RunCategory = MarketCategory | "all";
type AdminEnvelope<T> = {
  success: boolean;
  data: T | null;
  error?: { code: string; message: string };
  meta?: { count?: number; total?: number; page?: number; pages?: number };
};
type AdminOverview = {
  status: "healthy" | "degraded" | "failed" | "unknown";
  categories: AdminCategoryHealth[];
};
type LogsPage = {
  logs: AdminScraperLog[];
  page: number;
  pageSize: number;
  total: number;
  pages: number;
};
type ToastMessage = { tone: "success" | "warning" | "error"; message: string };

const categoryLabels: Record<MarketCategory, string> = {
  gold: "Gold",
  silver: "Silver",
  currency: "Currency",
  petroleum: "Petroleum",
  crypto: "Cryptocurrency",
  stock: "PSX · KSE-100",
};
const categoryOrder: MarketCategory[] = [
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

function parseEnvelope<T>(value: unknown, status: number): AdminEnvelope<T> {
  if (!isRecord(value) || typeof value.success !== "boolean" || !("data" in value)) {
    throw new AdminRequestError(
      `Administrator API returned an invalid response (${status}).`,
      status,
    );
  }
  return value as AdminEnvelope<T>;
}

class AdminRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "AdminRequestError";
  }
}

async function requestAdminData<T>(
  url: string,
  init?: RequestInit,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      cache: "no-store",
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
        ...init?.headers,
      },
    });
  } catch {
    throw new AdminRequestError("Could not reach the administrator API.", 0);
  }

  let payload: AdminEnvelope<T>;
  try {
    payload = parseEnvelope(await response.json(), response.status);
  } catch {
    throw new AdminRequestError(`Administrator API returned an invalid response (${response.status}).`, response.status);
  }
  if (!response.ok || payload.success !== true || payload.data === null) {
    const errorMessage =
      isRecord(payload.error) && typeof payload.error.message === "string"
        ? payload.error.message
        : `Administrator request failed (${response.status}).`;
    throw new AdminRequestError(
      errorMessage,
      response.status,
    );
  }
  return payload.data;
}

function displayTime(value: string | null): string {
  if (!value) {
    return "Not recorded";
  }
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    return "Time unavailable";
  }
  return `${new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZone: PAKISTAN_TIME_ZONE,
  }).format(date)} ${PAKISTAN_TIME_ZONE_LABEL}`;
}

function displayDuration(value: number | null): string {
  if (value === null) {
    return "—";
  }
  return value >= 1000 ? `${(value / 1000).toFixed(1)} s` : `${value} ms`;
}

function formatProviderId(id: string): string {
  return id
    .replace(/-(?:gold|silver|currency|petroleum|crypto|stock)$/i, "")
    .replaceAll("-", " ")
    .replace(/\b(api|pso|psx|binance|coingecko|metalpriceapi|sarafa)\b/gi, (part) =>
      part.toUpperCase(),
    );
}

function statusLabel(status: string): string {
  const labels: Record<string, string> = {
    success: "Success",
    fallback_used: "Fallback used",
    failed: "Failed",
    unknown: "No request recorded",
    disabled: "Disabled",
  };
  return labels[status] ?? status.replaceAll("_", " ");
}

function statusTone(status: string): "healthy" | "degraded" | "failed" | "unknown" {
  if (status === "success") {
    return "healthy";
  }
  if (status === "fallback_used" || status === "degraded") {
    return "degraded";
  }
  if (status === "failed") {
    return "failed";
  }
  return "unknown";
}

export function AdminLogin({
  configured,
  message,
}: {
  configured: boolean;
  message?: string;
}) {
  const [credential, setCredential] = useState("");
  const [error, setError] = useState(message ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [showCredential, setShowCredential] = useState(false);
  const router = useRouter();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!configured || submitting) {
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await requestAdminData<{ authenticated: boolean }>("/api/admin/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: credential }),
      });
      setCredential("");
      router.refresh();
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Administrator sign-in failed.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="admin-auth-shell">
      <motion.section
        className="admin-login"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28 }}
      >
        <div className="admin-login__brand">
          <span className="admin-login__mark" aria-hidden="true">
            <i /><i /><i />
          </span>
          <span>
            <strong>PAK MARKET</strong>
            <small>OPERATIONS CONSOLE</small>
          </span>
        </div>
        <div className="admin-login__icon"><ShieldCheck size={21} /></div>
        <div className="admin-login__eyebrow">RESTRICTED ACCESS</div>
        <h1>Administrator sign-in</h1>
        <p>
          Verify your operator credential to view synchronization health,
          provider attempts, and private scraper logs.
        </p>
        {error ? (
          <div className="admin-alert admin-alert--error" role="alert">
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        ) : null}
        {configured ? (
          <form className="admin-login__form" onSubmit={submit}>
            <label htmlFor="admin-credential">Administrator credential</label>
            <div className="admin-login__input-wrap">
              <KeyRound size={16} aria-hidden="true" />
              <input
                id="admin-credential"
                name="credential"
                type={showCredential ? "text" : "password"}
                value={credential}
                onChange={(event) => setCredential(event.target.value)}
                autoComplete="current-password"
                required
                maxLength={1024}
                disabled={submitting}
                autoFocus
              />
              <button
                type="button"
                className="admin-login__reveal"
                onClick={() => setShowCredential((current) => !current)}
                aria-label={showCredential ? "Hide credential" : "Show credential"}
              >
                {showCredential ? "HIDE" : "SHOW"}
              </button>
            </div>
            <button
              className="admin-button admin-button--primary admin-login__submit"
              type="submit"
              disabled={submitting || credential.length === 0}
            >
              {submitting ? <RefreshCw size={15} className="is-spinning" /> : <ShieldCheck size={15} />}
              {submitting ? "Verifying access" : "Enter operations"}
            </button>
            <span className="admin-login__privacy">
              Credential is sent only to this server and is not stored in the browser.
            </span>
          </form>
        ) : null}
        <div className="admin-login__footer">
          <span><Database size={13} /> Server-authorized monitoring</span>
          <Link href="/">Return to market overview</Link>
        </div>
      </motion.section>
    </main>
  );
}

export function AdminConsole() {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const theme = useSyncExternalStore(
    subscribeTheme,
    getThemeSnapshot,
    getServerThemeSnapshot,
  );
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [overviewError, setOverviewError] = useState("");
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [logs, setLogs] = useState<LogsPage | null>(null);
  const [logsError, setLogsError] = useState("");
  const [logsLoading, setLogsLoading] = useState(true);
  const [logCategory, setLogCategory] = useState<MarketCategory | "all">("all");
  const [logStatus, setLogStatus] = useState<"all" | "success" | "fallback_used" | "failed">("all");
  const [logPage, setLogPage] = useState(1);
  const [activeJob, setActiveJob] = useState<RunCategory | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const loadOverview = useCallback(async (silent = false) => {
    if (!silent) {
      setOverviewLoading(true);
    }
    try {
      const data = await requestAdminData<AdminOverview>(
        "/api/admin/market-data/overview",
      );
      setOverview(data);
      setOverviewError("");
    } catch (error) {
      if (error instanceof AdminRequestError && error.status === 401) {
        router.refresh();
        return;
      }
      setOverviewError(
        error instanceof Error ? error.message : "Monitoring overview unavailable.",
      );
    } finally {
      if (!silent) {
        setOverviewLoading(false);
      }
    }
  }, [router]);

  const loadLogs = useCallback(async (silent = false) => {
    if (!silent) {
      setLogsLoading(true);
    }
    const search = new URLSearchParams({ page: String(logPage) });
    if (logCategory !== "all") {
      search.set("category", logCategory);
    }
    if (logStatus !== "all") {
      search.set("status", logStatus);
    }
    try {
      const data = await requestAdminData<LogsPage>(
        `/api/admin/market-data/logs?${search.toString()}`,
      );
      setLogs(data);
      setLogsError("");
    } catch (error) {
      if (error instanceof AdminRequestError && error.status === 401) {
        router.refresh();
        return;
      }
      setLogsError(error instanceof Error ? error.message : "Scraper logs unavailable.");
    } finally {
      if (!silent) {
        setLogsLoading(false);
      }
    }
  }, [logCategory, logPage, logStatus, router]);

  useEffect(() => {
    const initialRequest = window.setTimeout(() => void loadOverview(), 0);
    const timer = window.setInterval(() => void loadOverview(true), 30_000);
    return () => {
      window.clearTimeout(initialRequest);
      window.clearInterval(timer);
    };
  }, [loadOverview]);

  useEffect(() => {
    const initialRequest = window.setTimeout(() => void loadLogs(), 0);
    return () => window.clearTimeout(initialRequest);
  }, [loadLogs]);

  useEffect(() => {
    if (!toast) {
      return;
    }
    const timer = window.setTimeout(() => setToast(null), 6_000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const latestSyncTime = useMemo(() => {
    const timestamps = overview?.categories
      .map((item) => item.lastSyncedAt)
      .filter((value): value is string => value !== null) ?? [];
    return timestamps.sort((left, right) => Date.parse(right) - Date.parse(left))[0] ?? null;
  }, [overview]);

  async function refreshAll() {
    await Promise.all([loadOverview(), loadLogs()]);
  }

  async function runSync(category: RunCategory) {
    if (activeJob !== null) {
      return;
    }
    setActiveJob(category);
    setToast({
      tone: "warning",
      message: category === "all"
        ? "Full synchronization started. Waiting for provider and scraper-log results."
        : `${categoryLabels[category]} synchronization started.`,
    });
    try {
      const response = await fetch("/api/admin/market-data/sync", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ category }),
        cache: "no-store",
      });
      let       payload: AdminEnvelope<unknown>;
      try {
      payload = parseEnvelope(await response.json(), response.status);
      } catch {
        throw new AdminRequestError(
          `Synchronization endpoint returned an invalid response (${response.status}).`,
          response.status,
        );
      }
      if (response.status === 401) {
        router.refresh();
        return;
      }
      const message =
        (isRecord(payload.error) && typeof payload.error.message === "string"
          ? payload.error.message
          : response.ok
            ? "Synchronization completed."
            : `Synchronization failed (${response.status}).`) +
        (response.ok && typeof payload.meta?.count === "number"
          ? ` ${payload.meta.count.toLocaleString("en-US")} records updated.`
          : "");
      setToast({
        tone: response.ok && payload.success ? "success" : "error",
        message,
      });
    } catch (error) {
      setToast({
        tone: "error",
        message: error instanceof Error ? error.message : "Synchronization request failed.",
      });
    } finally {
      setActiveJob(null);
      await Promise.all([loadOverview(true), loadLogs(true)]);
    }
  }

  async function signOut() {
    try {
      await fetch("/api/admin/session", {
        method: "DELETE",
        credentials: "same-origin",
        cache: "no-store",
      });
    } finally {
      router.refresh();
    }
  }

  const motionDuration = reduceMotion ? 0 : 0.25;
  return (
    <MotionConfig reducedMotion="user">
      <div className="admin-app">
        <AdminSidebar
          mobile={false}
          activeJob={activeJob}
          onSignOut={signOut}
        />
        <AnimatePresence>
          {mobileNavOpen ? (
            <div className="admin-mobile-overlay">
              <motion.button
                className="admin-mobile-overlay__backdrop"
                aria-label="Close navigation"
                onClick={() => setMobileNavOpen(false)}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              />
              <motion.div
                className="admin-mobile-overlay__panel"
                initial={{ x: -280 }}
                animate={{ x: 0 }}
                exit={{ x: -280 }}
                transition={{ duration: motionDuration }}
              >
                <AdminSidebar
                  mobile
                  activeJob={activeJob}
                  onNavigate={() => setMobileNavOpen(false)}
                  onSignOut={signOut}
                />
              </motion.div>
            </div>
          ) : null}
        </AnimatePresence>

        <div className="admin-workspace">
          <header className="admin-topbar">
            <button
              className="admin-icon-button admin-mobile-menu"
              type="button"
              aria-label={mobileNavOpen ? "Close navigation" : "Open navigation"}
              aria-expanded={mobileNavOpen}
              onClick={() => setMobileNavOpen((current) => !current)}
            >
              {mobileNavOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
            <div className="admin-topbar__context">
              <span>OPERATIONS</span>
              <span className="admin-topbar__slash">/</span>
              <strong>MARKET DATA</strong>
            </div>
            <div className="admin-topbar__actions">
              <span className="admin-topbar__last-sync">
                <span>LAST SYNC</span>
                <time dateTime={latestSyncTime ?? undefined}>{displayTime(latestSyncTime)}</time>
              </span>
              <button
                className="admin-icon-button"
                type="button"
                onClick={() => updateTheme(theme === "dark" ? "light" : "dark")}
                aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
                title={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
              >
                {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
              </button>
              <button
                className="admin-button admin-button--quiet admin-refresh"
                type="button"
                onClick={refreshAll}
                disabled={overviewLoading || logsLoading}
              >
                <RefreshCw size={14} className={overviewLoading ? "is-spinning" : ""} />
                <span>Refresh</span>
              </button>
              <button
                className="admin-icon-button admin-topbar__signout"
                type="button"
                onClick={signOut}
                aria-label="Sign out"
                title="Sign out"
              >
                <LogOut size={16} />
              </button>
            </div>
          </header>

          <main className="admin-main">
            <section className="admin-page-heading">
              <div>
                <div className="admin-eyebrow"><span /> MARKET INFRASTRUCTURE</div>
                <h1>Operations center</h1>
                <p>Synchronization health, provider attempts, and controlled market-data jobs.</p>
              </div>
              <button
                className="admin-button admin-button--primary"
                type="button"
                onClick={() => void runSync("all")}
                disabled={activeJob !== null}
              >
                {activeJob === "all"
                  ? <RefreshCw size={15} className="is-spinning" />
                  : <Zap size={15} />}
                {activeJob === "all" ? "Synchronizing all" : "Synchronize all"}
              </button>
            </section>

            {overviewError ? (
              <div className="admin-alert admin-alert--error" role="alert">
                <AlertCircle size={16} />
                <span>{overviewError}</span>
                <button type="button" onClick={() => void loadOverview()}>
                  Retry
                </button>
              </div>
            ) : null}

            {activeJob ? (
              <div className="admin-progress" role="status" aria-live="polite">
                <span className="admin-progress__icon"><RefreshCw size={15} className="is-spinning" /></span>
                <span>
                  <strong>
                    {activeJob === "all"
                      ? "Full synchronization is running"
                      : `${categoryLabels[activeJob]} synchronization is running`}
                  </strong>
                  <small>Waiting for provider responses and persisted scraper logs; no progress is estimated.</small>
                </span>
                <span className="admin-progress__track"><i /></span>
              </div>
            ) : null}

            <section className="admin-summary-grid" aria-label="Synchronization summary">
              <SummaryCard
                icon={<Activity size={17} />}
                label="System health"
                value={overview ? statusLabel(overview.status) : overviewLoading ? "Loading" : "Unavailable"}
                tone={overview ? statusTone(overview.status) : overviewLoading ? "unknown" : "failed"}
                note={overview
                  ? `${overview.categories.filter((item) => item.status !== "unknown").length} of 6 categories reporting`
                  : overviewLoading
                    ? "Reading scraper logs"
                    : "Monitoring query unavailable"}
                loading={overviewLoading && !overview}
              />
              <SummaryCard
                icon={<Database size={17} />}
                label="Provider attempts"
                value={overview
                  ? String(overview.categories.reduce((total, item) => total + item.providers.filter((provider) => provider.lastAttemptAt).length, 0))
                  : overviewLoading ? "Loading" : "Unavailable"}
                tone="unknown"
                note={overview ? "Recorded attempts across configured providers" : "Private monitoring query"}
                loading={overviewLoading && !overview}
              />
              <SummaryCard
                icon={<Zap size={17} />}
                label="Fallback activity"
                value={overview
                  ? String(overview.categories.filter((item) => item.fallbackUsed).length)
                  : overviewLoading ? "Loading" : "Unavailable"}
                tone={overview
                  ? overview.categories.some((item) => item.fallbackUsed) ? "degraded" : "unknown"
                  : overviewLoading ? "unknown" : "failed"}
                note={overview ? "Categories using an alternate source" : "Private monitoring query"}
                loading={overviewLoading && !overview}
              />
              <SummaryCard
                icon={<FileClock size={17} />}
                label="Failed categories"
                value={overview
                  ? String(overview.categories.filter((item) => item.status === "failed").length)
                  : overviewLoading ? "Loading" : "Unavailable"}
                tone={overview
                  ? overview.categories.some((item) => item.status === "failed") ? "failed" : "unknown"
                  : overviewLoading ? "unknown" : "failed"}
                note={overview ? "Most recent synchronization outcome" : "Private monitoring query"}
                loading={overviewLoading && !overview}
              />
            </section>

            <section className="admin-section" id="provider-health">
              <div className="admin-section-heading">
                <div>
                  <div className="admin-eyebrow"><span /> PROVIDER MONITOR</div>
                  <h2>Feed health by category</h2>
                </div>
                <span className="admin-section-heading__caption">
                  Status derives from persisted category and provider attempt logs.
                </span>
              </div>
              {overviewLoading && !overview ? (
                <CategorySkeletons />
              ) : overview?.categories.length ? (
                <motion.div
                  className="admin-category-grid"
                  initial="hidden"
                  animate="visible"
                  variants={{
                    hidden: {},
                    visible: { transition: { staggerChildren: reduceMotion ? 0 : 0.045 } },
                  }}
                >
                  {categoryOrder.map((category) => {
                    const data = overview.categories.find((item) => item.category === category);
                    return data ? (
                      <CategoryCard
                        key={category}
                        category={category}
                        data={data}
                        syncing={activeJob === category}
                        disabled={activeJob !== null}
                        onSync={() => void runSync(category)}
                      />
                    ) : null;
                  })}
                </motion.div>
              ) : (
                <EmptyPanel
                  title="Provider health unavailable"
                  detail="No monitoring response was returned. Refresh to retry the protected status endpoint."
                  onRetry={() => void loadOverview()}
                />
              )}
            </section>

            <section className="admin-section" id="scraper-logs">
              <div className="admin-section-heading admin-section-heading--logs">
                <div>
                  <div className="admin-eyebrow"><span /> AUDIT TRAIL</div>
                  <h2>Scraper logs</h2>
                  <p>Category outcomes and individual provider attempts from the protected database log.</p>
                </div>
                <div className="admin-log-filters">
                  <label>
                    <span className="sr-only">Filter logs by category</span>
                    <select
                      value={logCategory}
                      onChange={(event) => {
                        setLogCategory(event.target.value as MarketCategory | "all");
                        setLogPage(1);
                      }}
                    >
                      <option value="all">All categories</option>
                      {categoryOrder.map((category) => (
                        <option value={category} key={category}>{categoryLabels[category]}</option>
                      ))}
                    </select>
                    <ChevronDown size={13} aria-hidden="true" />
                  </label>
                  <label>
                    <span className="sr-only">Filter logs by status</span>
                    <select
                      value={logStatus}
                      onChange={(event) => {
                        setLogStatus(event.target.value as typeof logStatus);
                        setLogPage(1);
                      }}
                    >
                      <option value="all">All statuses</option>
                      <option value="success">Success</option>
                      <option value="fallback_used">Fallback used</option>
                      <option value="failed">Failed</option>
                    </select>
                    <ChevronDown size={13} aria-hidden="true" />
                  </label>
                </div>
              </div>
              {logsError ? (
                <div className="admin-alert admin-alert--error" role="alert">
                  <AlertCircle size={16} /><span>{logsError}</span>
                  <button type="button" onClick={() => void loadLogs()}>Retry</button>
                </div>
              ) : null}
              <LogTable
                logs={logs?.logs ?? []}
                loading={logsLoading && !logs}
                page={logs?.page ?? logPage}
                pages={logs?.pages ?? 0}
                total={logs?.total ?? 0}
                error={logsError}
                onPageChange={setLogPage}
              />
            </section>
            <footer className="admin-footer">
              <span><ShieldCheck size={13} /> Server-authorized · private logs</span>
              <span>All timestamps shown in Pakistan time (PKT)</span>
            </footer>
          </main>
        </div>
        <Toast message={toast} onDismiss={() => setToast(null)} />
      </div>
    </MotionConfig>
  );
}

function AdminSidebar({
  mobile,
  activeJob,
  onNavigate,
  onSignOut,
}: {
  mobile: boolean;
  activeJob: RunCategory | null;
  onNavigate?: () => void;
  onSignOut: () => void;
}) {
  return (
    <aside className={`admin-sidebar${mobile ? " admin-sidebar--mobile" : ""}`}>
      <Link className="admin-brand" href="/admin" onClick={onNavigate}>
        <span className="admin-brand__mark" aria-hidden="true"><i /><i /><i /></span>
        <span><strong>PAK MARKET</strong><small>OPERATIONS</small></span>
      </Link>
      <div className="admin-sidebar__label">CONTROL ROOM</div>
      <nav className="admin-nav" aria-label="Operations navigation">
        <a className="is-active" href="#provider-health" onClick={onNavigate}>
          <Activity size={16} /><span>Provider health</span><i />
        </a>
        <a href="#scraper-logs" onClick={onNavigate}>
          <FileClock size={16} /><span>Scraper logs</span>
        </a>
      </nav>
      <div className="admin-sidebar__label">MARKET COVERAGE</div>
      <nav className="admin-nav admin-nav--categories" aria-label="Market categories">
        {categoryOrder.map((category) => (
          <a href="#provider-health" key={category} onClick={onNavigate}>
            <span className={`admin-category-dot admin-category-dot--${category}`} />
            <span>{categoryLabels[category]}</span>
          </a>
        ))}
      </nav>
      <div className="admin-sidebar__bottom">
        <div className="admin-sidebar__secure">
          <ShieldCheck size={16} />
          <span><strong>Protected workspace</strong><small>Admin session · HTTP-only</small></span>
        </div>
        {activeJob ? (
          <div className="admin-sidebar__job">
            <RefreshCw size={13} className="is-spinning" />
            {activeJob === "all" ? "Full sync running" : `${categoryLabels[activeJob]} sync running`}
          </div>
        ) : null}
        <Link className="admin-sidebar__market-link" href="/">
          <ArrowLeft size={14} /> Return to market hub
        </Link>
        <button className="admin-sidebar__signout" type="button" onClick={onSignOut}>
          <LogOut size={14} /> Sign out
        </button>
      </div>
    </aside>
  );
}

function SummaryCard({
  icon,
  label,
  value,
  tone,
  note,
  loading,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  tone: string;
  note: string;
  loading: boolean;
}) {
  return (
    <div className="admin-summary-card">
      <div className={`admin-summary-card__icon admin-summary-card__icon--${tone}`}>{icon}</div>
      <span className="admin-summary-card__label">{label}</span>
      {loading ? (
        <span className="admin-skeleton admin-skeleton--summary" />
      ) : (
        <strong className={`admin-summary-card__value admin-summary-card__value--${tone}`}>{value}</strong>
      )}
      <small>{note}</small>
    </div>
  );
}

function CategoryCard({
  category,
  data,
  syncing,
  disabled,
  onSync,
}: {
  category: MarketCategory;
  data: AdminCategoryHealth;
  syncing: boolean;
  disabled: boolean;
  onSync: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const categoryStatus = data.status;
  return (
    <motion.article
      className="admin-category-card"
      variants={{
        hidden: reduceMotion ? { opacity: 1 } : { opacity: 0, y: 10 },
        visible: { opacity: 1, y: 0 },
      }}
      transition={{ duration: reduceMotion ? 0 : 0.24 }}
    >
      <div className="admin-category-card__top">
        <div>
          <span className={`admin-category-card__icon admin-category-card__icon--${category}`}>
            {category === "gold" ? <CircleHelp size={17} /> : category === "silver" ? <CircleHelp size={17} /> : category === "currency" ? <Activity size={17} /> : category === "petroleum" ? <Zap size={17} /> : category === "crypto" ? <Database size={17} /> : <Activity size={17} />}
          </span>
          <h3>{categoryLabels[category]}</h3>
        </div>
        <StatusPill status={categoryStatus} />
      </div>
      <div className="admin-category-card__sync">
        <span>LAST SYNCHRONIZED</span>
        <time dateTime={data.lastSyncedAt ?? undefined}>{displayTime(data.lastSyncedAt)}</time>
      </div>
      <div className="admin-category-card__facts">
        <div><span>Last success</span><strong>{displayTime(data.lastSuccessfulAt)}</strong></div>
        <div><span>Last failure</span><strong>{displayTime(data.lastFailedAt)}</strong></div>
        <div>
          <span>Records updated</span>
          <strong>{data.recordsUpdated === null ? "—" : data.recordsUpdated.toLocaleString("en-US")}</strong>
        </div>
        <div><span>Execution</span><strong>{displayDuration(data.executionMs)}</strong></div>
      </div>
      <div className={`admin-fallback-state${data.fallbackUsed ? " is-active" : ""}`}>
        <span className="admin-fallback-state__dot" />
        Fallback {data.fallbackUsed ? "used in latest data" : "not recorded"}
      </div>
      {data.errorMessage ? (
        <details className="admin-error-detail">
          <summary><AlertCircle size={13} /> Latest synchronization notice</summary>
          <p>{data.errorMessage}</p>
        </details>
      ) : null}
      <div className="admin-provider-list">
        <div className="admin-provider-list__heading">
          <span>PROVIDER ATTEMPTS</span>
          <span>LAST SUCCESS / FAILURE</span>
        </div>
        {data.providers.length > 0 ? data.providers.map((provider) => (
          <div className="admin-provider-row" key={provider.id}>
            <div className="admin-provider-row__identity">
              <span className={`admin-role admin-role--${provider.role}`}>{provider.role}</span>
              <strong title={provider.id}>{formatProviderId(provider.id)}</strong>
              {!provider.enabled ? <span className="admin-provider-row__disabled">disabled</span> : null}
              {provider.marketScope ? <small>{provider.marketScope.replaceAll("_", " ")}</small> : null}
            </div>
            <div className="admin-provider-row__activity">
              <StatusPill status={provider.status} compact />
              <span title={`Last provider request ${displayTime(provider.lastAttemptAt)}`}>
                S {displayTime(provider.lastSuccessfulAt)}
              </span>
              <span title={provider.lastError ?? "No failed provider request recorded"}>
                F {displayTime(provider.lastFailedAt)}
              </span>
            </div>
          </div>
        )) : (
          <div className="admin-empty-inline">No provider adapters are registered for this category.</div>
        )}
      </div>
      <div className="admin-current-sources">
        <span className="admin-current-sources__label">LATEST STORED SOURCE ATTRIBUTION</span>
        {data.latestSources.length ? data.latestSources.map((source) => (
          <div className="admin-current-source" key={`${source.name}-${source.marketScope}`}>
            <span className={`admin-current-source__state${source.isStale ? " is-stale" : ""}`} />
            <span className="admin-current-source__name" title={source.name}>{source.name}</span>
            <small>
              {source.marketScope.replaceAll("_", " ")} · {source.status} · {source.dataStatus}
              {source.fallbackUsed ? " · fallback" : ""}
            </small>
            <time
              dateTime={source.sourceTimestamp ?? undefined}
              title={`Upstream timestamp: ${displayTime(source.sourceTimestamp)}`}
            >
              SRC {displayTime(source.sourceTimestamp)}
            </time>
            <time
              dateTime={source.fetchedAt ?? undefined}
              title={`Server fetch timestamp: ${displayTime(source.fetchedAt)}`}
            >
              FETCH {displayTime(source.fetchedAt)}
            </time>
          </div>
        )) : <span className="admin-empty-inline">No stored rate source is available.</span>}
      </div>
      <button
        className="admin-button admin-button--category"
        type="button"
        disabled={disabled}
        onClick={onSync}
      >
        {syncing ? <RefreshCw size={14} className="is-spinning" /> : <RefreshCw size={14} />}
        {syncing ? "Synchronization running" : "Synchronize category"}
      </button>
    </motion.article>
  );
}

function StatusPill({ status, compact = false }: { status: string; compact?: boolean }) {
  const tone = statusTone(status);
  return (
    <span className={`admin-status-pill admin-status-pill--${tone}${compact ? " admin-status-pill--compact" : ""}`}>
      <span />
      {statusLabel(status)}
    </span>
  );
}

function CategorySkeletons() {
  return (
    <div className="admin-category-grid" aria-label="Loading provider health" role="status">
      {Array.from({ length: 6 }, (_, index) => (
        <div className="admin-category-skeleton" key={index}>
          <span className="admin-skeleton admin-skeleton--title" />
          <span className="admin-skeleton admin-skeleton--line" />
          <span className="admin-skeleton admin-skeleton--line" />
          <span className="admin-skeleton admin-skeleton--line" />
        </div>
      ))}
    </div>
  );
}

function EmptyPanel({
  title,
  detail,
  onRetry,
}: {
  title: string;
  detail: string;
  onRetry: () => void;
}) {
  return (
    <div className="admin-empty-panel">
      <AlertCircle size={20} />
      <strong>{title}</strong>
      <p>{detail}</p>
      <button className="admin-button admin-button--quiet" type="button" onClick={onRetry}>
        <RefreshCw size={14} /> Retry
      </button>
    </div>
  );
}

function LogTable({
  logs,
  loading,
  page,
  pages,
  total,
  error,
  onPageChange,
}: {
  logs: AdminScraperLog[];
  loading: boolean;
  page: number;
  pages: number;
  total: number;
  error: string;
  onPageChange: (page: number) => void;
}) {
  if (loading) {
    return (
      <div className="admin-log-skeleton" role="status" aria-label="Loading scraper logs">
        {Array.from({ length: 6 }, (_, index) => <span className="admin-skeleton admin-skeleton--log" key={index} />)}
      </div>
    );
  }
  if (error && logs.length === 0) {
    return <div className="admin-empty-inline admin-empty-inline--panel">Log query failed. Resolve the connection issue and retry.</div>;
  }
  if (logs.length === 0) {
    return (
      <div className="admin-empty-panel admin-empty-panel--logs">
        <FileClock size={20} />
        <strong>No scraper logs match these filters</strong>
        <p>Log entries appear after a category or provider request has been recorded.</p>
      </div>
    );
  }
  return (
    <>
      <div className="admin-log-table-wrap">
        <table className="admin-log-table">
          <thead>
            <tr>
              <th scope="col">Job / Provider</th>
              <th scope="col">Status</th>
              <th scope="col">Records</th>
              <th scope="col">Duration</th>
              <th scope="col">Error / notice</th>
              <th scope="col">Run time · PKT</th>
            </tr>
          </thead>
          <tbody>
            {logs.map((log) => (
              <tr key={log.id}>
                <td>
                  <strong>{formatLogJob(log.job_name)}</strong>
                  <small>{log.job_name}</small>
                </td>
                <td><StatusPill status={log.status} compact /></td>
                <td className="admin-log-table__number">{log.records_updated.toLocaleString("en-US")}</td>
                <td>{displayDuration(log.execution_ms)}</td>
                <td className="admin-log-table__error">
                  {log.error_message ? (
                    <details>
                      <summary><AlertCircle size={12} /> View details</summary>
                      <p>{log.error_message}</p>
                    </details>
                  ) : <span className="admin-log-table__none">No error reported</span>}
                </td>
                <td><time dateTime={log.ran_at}>{displayTime(log.ran_at)}</time></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="admin-log-pagination">
        <span>{total.toLocaleString("en-US")} records · page {page} of {Math.max(pages, 1)}</span>
        <div>
          <button
            type="button"
            className="admin-icon-button"
            onClick={() => onPageChange(Math.max(1, page - 1))}
            disabled={page <= 1}
            aria-label="Previous logs page"
          ><ArrowLeft size={15} /></button>
          <button
            type="button"
            className="admin-icon-button"
            onClick={() => onPageChange(Math.min(pages, page + 1))}
            disabled={pages === 0 || page >= pages}
            aria-label="Next logs page"
          ><ArrowRight size={15} /></button>
        </div>
      </div>
    </>
  );
}

function formatLogJob(jobName: string): string {
  const providerMatch = /^provider:([^:]+):(.+)$/.exec(jobName);
  if (providerMatch) {
    const category = providerMatch[1] as MarketCategory;
    return `${categoryLabels[category] ?? category} provider · ${formatProviderId(providerMatch[2] ?? "")}`;
  }
  const categoryMatch = /^market-data:(.+)$/.exec(jobName);
  if (categoryMatch) {
    const category = categoryMatch[1] as MarketCategory;
    return `${categoryLabels[category] ?? category} synchronization`;
  }
  return jobName;
}

function Toast({
  message,
  onDismiss,
}: {
  message: ToastMessage | null;
  onDismiss: () => void;
}) {
  const IconComponent = message?.tone === "success"
    ? CheckCircle2
    : message?.tone === "error"
      ? XCircle
      : AlertCircle;
  return (
    <AnimatePresence>
      {message ? (
        <motion.div
          className={`admin-toast admin-toast--${message.tone}`}
          role={message.tone === "error" ? "alert" : "status"}
          initial={{ opacity: 0, y: 12, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 8 }}
          transition={{ duration: 0.2 }}
        >
          <IconComponent size={17} />
          <span>{message.message}</span>
          <button type="button" onClick={onDismiss} aria-label="Dismiss notification">
            <X size={15} />
          </button>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
