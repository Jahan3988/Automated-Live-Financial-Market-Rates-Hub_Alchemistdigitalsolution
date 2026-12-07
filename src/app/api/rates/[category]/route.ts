import { z } from "zod";
import { readStrictQuery } from "@/lib/market-data/api-query";
import {
  latestTimestamp,
  publicApiError,
  publicApiFailure,
  publicApiOptions,
  publicApiSuccess,
} from "@/lib/market-data/api-response";
import { mapRate } from "@/lib/market-data/public-api-mappers";
import { fetchLatestRateRows } from "@/lib/market-data/public-supabase";
import { marketCategories, marketScopes } from "@/lib/market-data/types";

const querySchema = z.object({
  market_scope: z.enum(marketScopes).optional(),
  include_stale: z.enum(["true", "false"]).optional(),
}).strict();

interface RouteContext {
  params: Promise<{ category: string }>;
}

export function OPTIONS(request: Request): Response {
  return publicApiOptions(request);
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  const { category: categoryValue } = await context.params;
  const category = z.enum(marketCategories).safeParse(categoryValue);
  if (!category.success) {
    return publicApiError(request, 404, "category_not_found", "Unsupported market category");
  }

  const query = readStrictQuery(request, ["market_scope", "include_stale"]);
  if (query.error) {
    return publicApiError(request, 400, "invalid_query", query.error);
  }
  const parsed = querySchema.safeParse(query.values);
  if (!parsed.success) {
    return publicApiError(
      request,
      400,
      "invalid_query",
      "Use a supported market_scope and boolean include_stale value",
    );
  }

  try {
    const rows = await fetchLatestRateRows({
      category: category.data,
      marketScope: parsed.data.market_scope,
      includeStale: parsed.data.include_stale !== "false",
    });
    const mappedRates = rows.map(mapRate);
    const data = parsed.data.include_stale === "false"
      ? mappedRates.filter((rate) => !rate.status.isStale)
      : mappedRates;
    return publicApiSuccess(
      request,
      data,
      {
        lastUpdated: latestTimestamp(data.map((rate) => rate.fetchedAt)),
        count: data.length,
      },
      "public, s-maxage=15, stale-while-revalidate=30",
    );
  } catch (error) {
    return publicApiFailure(request, `rates_category:${category.data}`, error);
  }
}
