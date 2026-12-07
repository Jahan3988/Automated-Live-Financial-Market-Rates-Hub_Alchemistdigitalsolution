import { z } from "zod";
import { readStrictQuery } from "@/lib/market-data/api-query";
import {
  latestTimestamp,
  publicApiError,
  publicApiFailure,
  publicApiOptions,
  publicApiSuccess,
} from "@/lib/market-data/api-response";
import { fetchRecentScraperLogs } from "@/lib/market-data/public-supabase";
import { marketCategories } from "@/lib/market-data/types";

const scraperLogSchema = z.object({
  job_name: z.string(),
  status: z.enum(["success", "fallback_used", "failed"]),
  records_updated: z.number().int().nonnegative(),
  execution_ms: z.number().int().nonnegative().nullable(),
  ran_at: z.string().datetime({ offset: true }),
});

export function OPTIONS(request: Request): Response {
  return publicApiOptions(request);
}

export async function GET(request: Request): Promise<Response> {
  const query = readStrictQuery(request, []);
  if (query.error) {
    return publicApiError(request, 400, "invalid_query", query.error);
  }

  try {
    const rows = await fetchRecentScraperLogs();
    const latestByCategory = new Map<string, z.infer<typeof scraperLogSchema>>();
    for (const row of rows) {
      const parsed = scraperLogSchema.safeParse(row);
      if (!parsed.success || latestByCategory.has(parsed.data.job_name)) {
        if (!parsed.success) {
          throw new Error("Scraper-health query returned an invalid log row");
        }
        continue;
      }
      latestByCategory.set(parsed.data.job_name, parsed.data);
    }

    const categories = marketCategories.map((category) => {
      const latest = latestByCategory.get(`market-data:${category}`);
      return {
        category,
        status: latest?.status ?? "unknown",
        recordsUpdated: latest?.records_updated ?? null,
        executionMs: latest?.execution_ms ?? null,
        lastRunAt: latest?.ran_at ?? null,
      };
    });
    const knownCategories = categories.filter((item) => item.status !== "unknown");
    const status =
      knownCategories.length === 0
        ? "unknown"
        : categories.some((item) => item.status === "failed")
          ? "failed"
          : knownCategories.length < categories.length
            ? "degraded"
            : categories.some((item) => item.status === "fallback_used")
              ? "degraded"
              : "healthy";

    return publicApiSuccess(
      request,
      { status, categories },
      {
        lastUpdated: latestTimestamp(categories.map((item) => item.lastRunAt)),
        count: categories.length,
      },
      "public, s-maxage=10, stale-while-revalidate=30",
    );
  } catch (error) {
    return publicApiFailure(request, "scraper_health", error);
  }
}
