import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import { providersFor } from "@/lib/market-data/registry";
import { isCurrentQuoteStale } from "@/lib/market-data/public-api-mappers";
import { marketCategories, type MarketCategory } from "@/lib/market-data/types";

const logStatuses = ["success", "fallback_used", "failed"] as const;
const sourceStatuses = ["primary", "secondary", "reference", "unknown"] as const;
const dataStatuses = ["live", "stale", "estimated", "unavailable"] as const;
const logFields =
  "id,job_name,status,records_updated,error_message,execution_ms,ran_at";
const monitoringLogSchema = z.object({
  id: z.union([z.number().int().nonnegative(), z.string().regex(/^\d+$/)]).transform(String),
  job_name: z.string().min(1),
  status: z.enum(logStatuses),
  records_updated: z.number().int().nonnegative(),
  error_message: z.string().nullable(),
  execution_ms: z.number().int().nonnegative().nullable(),
  ran_at: z.string().datetime({ offset: true }),
});
const sourceRowSchema = z.object({
  category: z.enum(marketCategories),
  market_scope: z.string(),
  symbol: z.string(),
  source_name: z.string(),
  source_status: z.enum(sourceStatuses),
  source_url: z.string().url().nullable(),
  source_timestamp: z.string().datetime({ offset: true }).nullable(),
  fetched_at: z.string().datetime({ offset: true }).nullable(),
  is_stale: z.boolean(),
  data_status: z.enum(dataStatuses),
  fallback_used: z.boolean(),
});

export type AdminScraperLog = z.infer<typeof monitoringLogSchema>;

export type AdminProviderHealth = {
  id: string;
  role: "primary" | "secondary";
  marketScope: string | null;
  enabled: boolean;
  status: "success" | "fallback_used" | "failed" | "unknown" | "disabled";
  lastAttemptAt: string | null;
  lastSuccessfulAt: string | null;
  lastFailedAt: string | null;
  lastError: string | null;
  executionMs: number | null;
};

export type AdminCategoryHealth = {
  category: MarketCategory;
  status: "success" | "fallback_used" | "failed" | "unknown";
  lastSyncedAt: string | null;
  lastSuccessfulAt: string | null;
  lastFailedAt: string | null;
  fallbackUsed: boolean;
  recordsUpdated: number | null;
  executionMs: number | null;
  errorMessage: string | null;
  providers: AdminProviderHealth[];
  latestSources: Array<{
    name: string;
    status: (typeof sourceStatuses)[number];
    marketScope: string;
    sourceTimestamp: string | null;
    fetchedAt: string | null;
    isStale: boolean;
    fallbackUsed: boolean;
    dataStatus: (typeof dataStatuses)[number];
  }>;
};

function parseLogRows(rows: unknown): AdminScraperLog[] {
  if (!Array.isArray(rows)) {
    throw new Error("Administrator log query returned an invalid response.");
  }
  return rows.map((row) => {
    const parsed = monitoringLogSchema.safeParse(row);
    if (!parsed.success) {
      throw new Error("Administrator log query returned an invalid row.");
    }
    return parsed.data;
  });
}

function parseSourceRows(rows: unknown) {
  if (!Array.isArray(rows)) {
    throw new Error("Administrator source query returned an invalid response.");
  }
  return rows.map((row) => {
    const parsed = sourceRowSchema.safeParse(row);
    if (!parsed.success) {
      throw new Error("Administrator source query returned an invalid row.");
    }
    return parsed.data;
  });
}

function latestLog(
  logs: AdminScraperLog[],
  jobName: string,
): AdminScraperLog | null {
  return logs.find((log) => log.job_name === jobName) ?? null;
}

function latestMatchingLog(
  logs: AdminScraperLog[],
  predicate: (log: AdminScraperLog) => boolean,
): AdminScraperLog | null {
  return logs.find(predicate) ?? null;
}

function uniqueLatestSources(
  rows: ReturnType<typeof parseSourceRows>,
): AdminCategoryHealth["latestSources"] {
  const seen = new Set<string>();
  return rows
    .filter((row) => {
      const key = `${row.source_name}\u0000${row.source_status}\u0000${row.market_scope}`;
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    })
    .map((row) => {
      const isStale = isCurrentQuoteStale({
        category: row.category,
        sourceTimestamp: row.source_timestamp,
        fetchedAt: row.fetched_at,
        isStale: row.is_stale,
        dataStatus: row.data_status,
      });
      return {
        name: row.source_name,
        status: row.source_status,
        marketScope: row.market_scope,
        sourceTimestamp: row.source_timestamp,
        fetchedAt: row.fetched_at,
        isStale,
        fallbackUsed: row.fallback_used,
        dataStatus:
          isStale && row.data_status !== "unavailable"
            ? "stale" as const
            : row.data_status,
      };
    });
}

export async function fetchAdminMonitoring(): Promise<{
  status: "healthy" | "degraded" | "failed" | "unknown";
  categories: AdminCategoryHealth[];
}> {
  const client = createSupabaseAdminClient();
  const providers = new Map(
    marketCategories.map((category) => [category, providersFor(category)]),
  );
  const [categoryLogs, sourceResult] = await Promise.all([
    Promise.all(
      marketCategories.map(async (category) => {
        const jobNames = [
          `market-data:${category}`,
          ...(providers.get(category) ?? []).map(
            (provider) => `provider:${category}:${provider.id}`,
          ),
        ];
        const { data, error } = await client
          .from("scraper_logs")
          .select(logFields)
          .in("job_name", jobNames)
          .order("ran_at", { ascending: false })
          .order("id", { ascending: false })
          .limit(500);
        if (error) {
          throw new Error(`Administrator monitoring logs query failed: ${error.message}`);
        }
        return [category, parseLogRows(data)] as const;
      }),
    ),
    client
      .from("latest_rates")
      .select(
        "category,market_scope,symbol,source_name,source_status,source_url,source_timestamp,fetched_at,is_stale,data_status,fallback_used",
      )
      .in("category", [...marketCategories])
      .order("fetched_at", { ascending: false, nullsFirst: false })
      .order("updated_at", { ascending: false })
      .limit(1000),
  ]);
  if (sourceResult.error) {
    throw new Error(`Administrator source query failed: ${sourceResult.error.message}`);
  }
  const logsByCategory = new Map<MarketCategory, AdminScraperLog[]>(categoryLogs);
  const sourceRows = parseSourceRows(sourceResult.data);

  const categories: AdminCategoryHealth[] = marketCategories.map((category) => {
    const logs = logsByCategory.get(category) ?? [];
    const categoryJob = `market-data:${category}`;
    const sync = latestLog(logs, categoryJob);
    const lastSuccessfulSync = latestMatchingLog(
      logs,
      (log) =>
        log.job_name === categoryJob &&
        (log.status === "success" || log.status === "fallback_used"),
    );
    const lastFailedSync = latestMatchingLog(
      logs,
      (log) => log.job_name === categoryJob && log.status === "failed",
    );
    const sources = uniqueLatestSources(
      sourceRows.filter((row) => row.category === category),
    );
    const categoryProviders = (providers.get(category) ?? []).map((provider) => {
      const enabled = provider.isEnabled?.() ?? true;
      const jobName = `provider:${category}:${provider.id}`;
      const latestAttempt = latestLog(logs, jobName);
      const lastSuccess = latestMatchingLog(
        logs,
        (log) =>
          log.job_name === jobName &&
          (log.status === "success" || log.status === "fallback_used"),
      );
      const lastFailure = latestMatchingLog(
        logs,
        (log) => log.job_name === jobName && log.status === "failed",
      );
      const providerStatus: AdminProviderHealth["status"] = enabled
        ? latestAttempt?.status ?? "unknown"
        : "disabled";
      return {
        id: provider.id,
        role: provider.role,
        marketScope: provider.marketScope ?? null,
        enabled,
        status: providerStatus,
        lastAttemptAt: latestAttempt?.ran_at ?? null,
        lastSuccessfulAt: lastSuccess?.ran_at ?? null,
        lastFailedAt: lastFailure?.ran_at ?? null,
        lastError: lastFailure?.error_message ?? null,
        executionMs: latestAttempt?.execution_ms ?? null,
      };
    });

    return {
      category,
      status: sync?.status ?? "unknown",
      lastSyncedAt: sync?.ran_at ?? null,
      lastSuccessfulAt: lastSuccessfulSync?.ran_at ?? null,
      lastFailedAt: lastFailedSync?.ran_at ?? null,
      fallbackUsed:
        sync?.status === "fallback_used" ||
        sources.some(
          (source) =>
            source.fallbackUsed || source.status === "secondary",
        ),
      recordsUpdated: sync?.records_updated ?? null,
      executionMs: sync?.execution_ms ?? null,
      errorMessage: sync?.error_message ?? null,
      providers: categoryProviders,
      latestSources: sources,
    };
  });
  const known = categories.filter((item) => item.status !== "unknown");
  const status =
    known.length === 0
      ? "unknown"
      : categories.some((item) => item.status === "failed")
        ? "failed"
        : known.length < categories.length ||
            categories.some((item) => item.status === "fallback_used")
          ? "degraded"
          : "healthy";

  return { status, categories };
}

export async function fetchAdminScraperLogs(input: {
  page: number;
  pageSize: number;
  category?: MarketCategory;
  status?: (typeof logStatuses)[number];
}): Promise<{
  logs: AdminScraperLog[];
  page: number;
  pageSize: number;
  total: number;
  pages: number;
}> {
  const offset = (input.page - 1) * input.pageSize;
  const client = createSupabaseAdminClient();
  let query = client
    .from("scraper_logs")
    .select(logFields, { count: "exact" })
    .order("ran_at", { ascending: false })
    .order("id", { ascending: false });

  if (input.category) {
    query = query.or(
      `job_name.eq.market-data:${input.category},job_name.like.provider:${input.category}:%`,
    );
  }
  if (input.status) {
    query = query.eq("status", input.status);
  }
  const { data, error, count } = await query.range(
    offset,
    offset + input.pageSize - 1,
  );
  if (error) {
    throw new Error(`Administrator scraper-log query failed: ${error.message}`);
  }
  const total = count ?? 0;
  return {
    logs: parseLogRows(data),
    page: input.page,
    pageSize: input.pageSize,
    total,
    pages: Math.ceil(total / input.pageSize),
  };
}
