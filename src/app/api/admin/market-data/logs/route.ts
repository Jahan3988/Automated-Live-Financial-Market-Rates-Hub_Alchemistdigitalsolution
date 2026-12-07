import { z } from "zod";
import {
  adminApiError,
  adminApiSuccess,
  logAdminApiFailure,
  requireAdminSession,
} from "@/lib/admin/admin-api";
import { fetchAdminScraperLogs } from "@/lib/admin/admin-data";
import { marketCategories } from "@/lib/market-data/types";

const logStatuses = ["success", "fallback_used", "failed"] as const;
const pageSize = 25;

function parseLogQuery(request: Request):
  | {
      page: number;
      category?: (typeof marketCategories)[number];
      status?: (typeof logStatuses)[number];
    }
  | { error: Response } {
  const search = new URL(request.url).searchParams;
  if (
    [...search.keys()].some((key) => !["page", "category", "status"].includes(key)) ||
    ["page", "category", "status"].some((key) => search.getAll(key).length > 1)
  ) {
    return {
      error: adminApiError(
        400,
        "invalid_query",
        "Use only one page, category, and status parameter.",
      ),
    };
  }

  const pageText = search.get("page") ?? "1";
  const page = z.coerce.number().int().min(1).max(10_000).safeParse(pageText);
  if (!page.success) {
    return { error: adminApiError(400, "invalid_page", "Page must be between 1 and 10000.") };
  }

  const categoryText = search.get("category") ?? undefined;
  const statusText = search.get("status") ?? undefined;
  if (
    (search.has("category") &&
      (!categoryText ||
        !marketCategories.includes(categoryText as (typeof marketCategories)[number]))) ||
    (search.has("status") &&
      (!statusText || !logStatuses.includes(statusText as (typeof logStatuses)[number])))
  ) {
    return {
      error: adminApiError(400, "invalid_filter", "Unsupported log category or status."),
    };
  }
  return {
    page: page.data,
    ...(categoryText
      ? { category: categoryText as (typeof marketCategories)[number] }
      : {}),
    ...(statusText ? { status: statusText as (typeof logStatuses)[number] } : {}),
  };
}

export async function GET(request: Request): Promise<Response> {
  const unauthorized = requireAdminSession(request);
  if (unauthorized) {
    return unauthorized;
  }
  const query = parseLogQuery(request);
  if ("error" in query) {
    return query.error;
  }

  try {
    const data = await fetchAdminScraperLogs({
      ...query,
      pageSize,
    });
    return adminApiSuccess(data, {
      count: data.logs.length,
      total: data.total,
      page: data.page,
      pages: data.pages,
    });
  } catch (error) {
    logAdminApiFailure("scraper_logs", error);
    return adminApiError(
      503,
      "scraper_logs_unavailable",
      error instanceof Error && error.message === "Administrator database access is not configured."
        ? error.message
        : "Unable to load scraper logs.",
    );
  }
}
