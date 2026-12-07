import { logEvent } from "./logger";
import { providersFor } from "./registry";
import {
  calculate24HourChanges,
  maxAgeForCategory,
  maxPriceMovementPercent,
  rejectExcessivePriceMovements,
  transformQuotes,
  twentyFourHourBaselineWindow,
} from "./transform";
import { SupabaseMarketDataRepository } from "./supabase-repository";
import type {
  CategoryJobResult,
  MarketCategory,
  MarketDataProvider,
  MarketDataRepository,
  MarketDataRunResult,
  MarketRateBaseline,
  MarketQuote,
  ScraperLog,
} from "./types";
import { marketCategories } from "./types";

function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : "Unexpected provider error";
  return message.replace(/https?:\/\/[^\s)]+/g, (value) => {
    try {
      return `${new URL(value).origin}/[redacted]`;
    } catch {
      return "[redacted URL]";
    }
  });
}

function hasConvertedCryptoPrice(quote: MarketQuote | undefined): boolean {
  return Boolean(
    quote &&
      quote.pricePkr !== null &&
      quote.pricePkr !== undefined &&
      quote.pricePkr > 0 &&
      quote.conversionSourceUrl &&
      quote.conversionSourceTimestamp,
  );
}

export async function runCategoryEtl(
  category: MarketCategory,
  providers: MarketDataProvider[],
  repository: MarketDataRepository,
  now: () => number = Date.now,
): Promise<CategoryJobResult> {
  const startedAt = now();
  const providerErrors: string[] = [];
  const groupedProviders = new Map<string, MarketDataProvider[]>();
  for (const provider of providers) {
    if (provider.isEnabled && !provider.isEnabled()) {
      continue;
    }
    const scopeKey = provider.marketScope ?? "*";
    const group = groupedProviders.get(scopeKey) ?? [];
    group.push(provider);
    groupedProviders.set(scopeKey, group);
  }

  let latestValidSnapshots: MarketRateBaseline[] = [];
  let snapshotLookupError: string | null = null;
  try {
    latestValidSnapshots = await repository.getLatestValidRates(category);
  } catch (error) {
    snapshotLookupError = `Unable to validate against the latest valid snapshot: ${errorText(error)}`;
    providerErrors.push(snapshotLookupError);
    logEvent("error", "market_snapshot_validation_unavailable", {
      category,
      reason: errorText(error),
    });
  }

  const selectedQuotes = new Map<string, MarketQuote>();
  let usedSecondary = false;
  let providerLogFailure = false;
  let rejectedCount = 0;
  const missingRequiredCurrencySymbols: string[] = [];
  const missingRequiredPetroleumSymbols: string[] = [];
  const missingRequiredCryptoPkrSymbols: string[] = [];
  const missingRequiredStockSymbols: string[] = [];

  const providerGroups = snapshotLookupError ? [] : [...groupedProviders.values()];
  for (const group of providerGroups) {
    const orderedProviders = [...group].sort((left, right) => {
      if (left.role === right.role) {
        return left.id.localeCompare(right.id);
      }
      return left.role === "primary" ? -1 : 1;
    });

    for (const [providerIndex, provider] of orderedProviders.entries()) {
      const providerStartedAt = now();
      let completedExpectedSet = false;
      let providerAttempt: ScraperLog;
      try {
        const extracted = await provider.extract();
        const transformed = transformQuotes(
          extracted,
          category,
          now(),
          maxAgeForCategory(category),
        );
        const movementValidation = rejectExcessivePriceMovements(
          transformed.quotes,
          latestValidSnapshots,
          maxPriceMovementPercent(category),
        );
        if (movementValidation.rejected.length > 0) {
          logEvent("warn", "market_quote_movement_rejected", {
            category,
            provider: provider.id,
            rejected: movementValidation.rejected.join("; "),
          });
        }
        const scopedQuotes = provider.marketScope
          ? movementValidation.quotes.filter(
              (quote) => quote.marketScope === provider.marketScope,
            )
          : movementValidation.quotes;
        const scopeMismatchCount =
          movementValidation.quotes.length - scopedQuotes.length;
        const matchingScopeQuotes = scopedQuotes.map((quote) => ({
          ...quote,
          sourceStatus:
            provider.role === "secondary"
              ? "secondary" as const
              : quote.sourceStatus ?? provider.role,
          dataStatus: quote.isEstimate === true ? "estimated" as const : "live" as const,
          fallbackUsed:
            provider.role === "secondary" || quote.fallbackUsed === true,
        }));
        if (matchingScopeQuotes.length === 0) {
          const detail =
            transformed.rejected[0] ??
            movementValidation.rejected[0] ??
            "provider returned no records for its scope";
          throw new Error(`No fresh valid quotes: ${detail}`);
        }

        let addedRecords = 0;
        for (const quote of matchingScopeQuotes) {
          const key = `${quote.marketScope}\u0000${quote.symbol}`;
          const existingQuote = selectedQuotes.get(key);
          if (
            !existingQuote ||
            (category === "crypto" &&
              !hasConvertedCryptoPrice(existingQuote) &&
              hasConvertedCryptoPrice(quote))
          ) {
            selectedQuotes.set(key, quote);
            addedRecords += 1;
          }
        }
        rejectedCount +=
          transformed.rejected.length +
          movementValidation.rejected.length +
          scopeMismatchCount;
        usedSecondary ||= provider.role === "secondary" && addedRecords > 0;

        const missingExpectedSymbols = (provider.expectedSymbols ?? []).filter(
          (symbol) => {
            const quote = selectedQuotes.get(
              `${provider.marketScope ?? matchingScopeQuotes[0]?.marketScope ?? "*"}\u0000${symbol}`,
            );
            return (
              !quote ||
              (category === "crypto" && !hasConvertedCryptoPrice(quote))
            );
          },
        );
        if (providerIndex === orderedProviders.length - 1) {
          rejectedCount += missingExpectedSymbols.length;
        }
        completedExpectedSet = missingExpectedSymbols.length === 0;
        providerAttempt = {
          job_name: `provider:${category}:${provider.id}`,
          status:
            missingExpectedSymbols.length > 0
              ? "failed"
              : provider.role === "secondary" && addedRecords > 0
                ? "fallback_used"
                : "success",
          records_updated: addedRecords,
          error_message:
            missingExpectedSymbols.length > 0
              ? `Provider did not return expected symbols: ${missingExpectedSymbols.join(", ")}`
              : null,
          execution_ms: Math.max(0, Math.round(now() - providerStartedAt)),
        };
      } catch (error) {
        const reason = errorText(error);
        const message = `${provider.id}: ${reason}`;
        providerErrors.push(message);
        logEvent("warn", "market_provider_failed", {
          category,
          provider: provider.id,
          reason,
        });
        providerAttempt = {
          job_name: `provider:${category}:${provider.id}`,
          status: "failed",
          records_updated: 0,
          error_message: reason.slice(0, 4000),
          execution_ms: Math.max(0, Math.round(now() - providerStartedAt)),
        };
      }

      try {
        await repository.writeScraperLog(providerAttempt);
      } catch (error) {
        const reason = errorText(error);
        providerLogFailure = true;
        providerErrors.push(
          `${provider.id}: unable to persist provider request log: ${reason}`,
        );
        logEvent("error", "market_provider_attempt_log_failed", {
          category,
          provider: provider.id,
          reason,
        });
      }
      if (completedExpectedSet) {
        break;
      }
    }
  }

  if (category === "currency") {
    for (const marketScope of ["pakistan_interbank", "pakistan_open"] as const) {
      for (const symbol of ["USD/PKR", "EUR/PKR", "GBP/PKR", "SAR/PKR", "AED/PKR"]) {
        if (!selectedQuotes.has(`${marketScope}\u0000${symbol}`)) {
          missingRequiredCurrencySymbols.push(`${marketScope}:${symbol}`);
        }
      }
    }
  }
  if (category === "petroleum") {
    for (const symbol of [
      "PETROL_SUPER",
      "HIGH_SPEED_DIESEL",
      "KEROSENE_OIL",
      "LIGHT_DIESEL_OIL",
    ]) {
      if (!selectedQuotes.has(`pakistan_national\u0000${symbol}`)) {
        missingRequiredPetroleumSymbols.push(symbol);
      }
    }
  }
  if (category === "crypto") {
    for (const symbol of ["BTC", "ETH", "USDT"]) {
      if (!hasConvertedCryptoPrice(selectedQuotes.get(`international\u0000${symbol}`))) {
        missingRequiredCryptoPkrSymbols.push(symbol);
      }
    }
  }
  if (category === "stock" && !selectedQuotes.has("pakistan_national\u0000KSE-100")) {
    missingRequiredStockSymbols.push("KSE-100");
  }

  let status: CategoryJobResult["status"] = "failed";
  let recordsUpdated = 0;
  let errorMessage: string | null = null;

  if (selectedQuotes.size === 0) {
    const errors = [
      providerErrors.join("; ") || "No providers are configured",
      ...(missingRequiredCurrencySymbols.length > 0
        ? [`missing required currency quotes: ${missingRequiredCurrencySymbols.join(", ")}`]
        : []),
      ...(missingRequiredPetroleumSymbols.length > 0
        ? [`missing required petroleum products: ${missingRequiredPetroleumSymbols.join(", ")}`]
        : []),
      ...(missingRequiredCryptoPkrSymbols.length > 0
        ? [`missing validated PKR conversions for crypto: ${missingRequiredCryptoPkrSymbols.join(", ")}`]
        : []),
      ...(missingRequiredStockSymbols.length > 0
        ? [`missing required stock index values: ${missingRequiredStockSymbols.join(", ")}`]
        : []),
    ];
    errorMessage = errors.join("; ").slice(0, 4000);
    try {
      await repository.markCategoryStale(category);
    } catch (error) {
      errorMessage = `${errorMessage}; unable to mark existing rates stale: ${errorText(error)}`.slice(
        0,
        4000,
      );
    }
  } else {
    try {
      let quotesToUpsert = [...selectedQuotes.values()];
      let historyError: string | null = null;
      let baselines: MarketRateBaseline[] = [];
      try {
        const window = twentyFourHourBaselineWindow(now());
        baselines = await repository.getRateBaselines(
          category,
          window.before,
          window.since,
        );
      } catch (error) {
        historyError = `24-hour change calculation unavailable: ${errorText(error)}`;
      }
      quotesToUpsert = calculate24HourChanges(quotesToUpsert, baselines);
      await repository.markCategoryStale(category);
      await repository.upsertRates(quotesToUpsert);
      status =
        providerLogFailure ||
        missingRequiredCurrencySymbols.length > 0 ||
        missingRequiredPetroleumSymbols.length > 0 ||
        missingRequiredCryptoPkrSymbols.length > 0 ||
        missingRequiredStockSymbols.length > 0 ||
        historyError !== null
          ? "failed"
          : usedSecondary
            ? "fallback_used"
            : "success";
      recordsUpdated = selectedQuotes.size;
      const notices = [
        ...providerErrors,
        ...(providerLogFailure
          ? ["one or more provider request logs could not be persisted"]
          : []),
        ...(historyError ? [historyError] : []),
        ...(missingRequiredCurrencySymbols.length > 0
          ? [`missing required currency quotes: ${missingRequiredCurrencySymbols.join(", ")}`]
          : []),
        ...(missingRequiredPetroleumSymbols.length > 0
          ? [`missing required petroleum products: ${missingRequiredPetroleumSymbols.join(", ")}`]
          : []),
        ...(missingRequiredCryptoPkrSymbols.length > 0
          ? [`missing validated PKR conversions for crypto: ${missingRequiredCryptoPkrSymbols.join(", ")}`]
          : []),
        ...(missingRequiredStockSymbols.length > 0
          ? [`missing required stock index values: ${missingRequiredStockSymbols.join(", ")}`]
          : []),
        ...(rejectedCount > 0 ? [`${rejectedCount} invalid or stale records were skipped`] : []),
      ];
      errorMessage = notices.length > 0 ? notices.join("; ").slice(0, 4000) : null;
    } catch (error) {
      errorMessage = `Market-data history or Supabase refresh failed: ${errorText(error)}`.slice(
        0,
        4000,
      );
    }
  }

  const executionMs = Math.max(0, Math.round(now() - startedAt));
  const result: CategoryJobResult = {
    category,
    job_name: `market-data:${category}`,
    status,
    records_updated: recordsUpdated,
    error_message: errorMessage,
    execution_ms: executionMs,
  };

  await repository.writeScraperLog(result);
  logEvent(status === "failed" ? "error" : "info", "market_etl_category_complete", {
    category,
    status,
    records_updated: recordsUpdated,
    execution_ms: executionMs,
    error_message: errorMessage,
  });
  return result;
}

export async function runMarketDataEtl(
  repository: MarketDataRepository = new SupabaseMarketDataRepository(),
  providerSelector: (category: MarketCategory) => MarketDataProvider[] = providersFor,
): Promise<MarketDataRunResult> {
  const results = await Promise.allSettled(
    marketCategories.map((category) =>
      runCategoryEtl(category, providerSelector(category), repository),
    ),
  );
  const loggingFailures = results.filter(
    (result): result is PromiseRejectedResult => result.status === "rejected",
  );
  if (loggingFailures.length > 0) {
    throw new Error(
      `${loggingFailures.length} ETL job(s) could not persist their scraper logs`,
      { cause: loggingFailures[0].reason },
    );
  }

  const jobs = results.flatMap((result) =>
    result.status === "fulfilled" ? [result.value] : [],
  );
  return {
    status: jobs.some((job) => job.status === "failed")
      ? "partial_failure"
      : "success",
    jobs,
  };
}
