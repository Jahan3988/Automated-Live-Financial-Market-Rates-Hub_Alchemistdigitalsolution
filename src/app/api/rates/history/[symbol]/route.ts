import { z } from "zod";
import { readStrictQuery } from "@/lib/market-data/api-query";
import {
  latestTimestamp,
  publicApiError,
  publicApiFailure,
  publicApiOptions,
  publicApiSuccess,
} from "@/lib/market-data/api-response";
import {
  mapHistoryPoint,
  mapRateIdentity,
} from "@/lib/market-data/public-api-mappers";
import {
  fetchHistoryRows,
  fetchRateIdentities,
  HistoryResponseLimitError,
} from "@/lib/market-data/public-supabase";
import { marketCategories, marketScopes } from "@/lib/market-data/types";

const symbolSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[A-Z0-9][A-Z0-9._-]*(?:\/[A-Z0-9][A-Z0-9._-]*)*$/);

const querySchema = z.object({
  days: z.enum(["7", "30"]).optional(),
  category: z.enum(marketCategories).optional(),
  market_scope: z.enum(marketScopes).optional(),
}).strict();

interface RouteContext {
  params: Promise<{ symbol: string }>;
}

export function OPTIONS(request: Request): Response {
  return publicApiOptions(request);
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  let rawSymbol: string;
  try {
    rawSymbol = decodeURIComponent((await context.params).symbol).trim().toUpperCase();
  } catch {
    return publicApiError(request, 400, "invalid_symbol", "Symbol path is invalid");
  }
  const parsedSymbol = symbolSchema.safeParse(rawSymbol);
  if (!parsedSymbol.success) {
    return publicApiError(request, 400, "invalid_symbol", "Symbol path is invalid");
  }

  const query = readStrictQuery(request, ["days", "category", "market_scope"]);
  if (query.error) {
    return publicApiError(request, 400, "invalid_query", query.error);
  }
  const parsedQuery = querySchema.safeParse(query.values);
  if (!parsedQuery.success) {
    return publicApiError(
      request,
      400,
      "invalid_query",
      "days must be 7 or 30; category and market_scope must be supported values",
    );
  }

  try {
    const identities = (
      await fetchRateIdentities(
        parsedSymbol.data,
        parsedQuery.data.category,
        parsedQuery.data.market_scope,
      )
    ).map(mapRateIdentity);
    if (identities.length === 0) {
      return publicApiError(request, 404, "symbol_not_found", "No rate series exists for this symbol");
    }

    const days = Number(parsedQuery.data.days ?? "7");
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
    const historyRows = await fetchHistoryRows(
      identities.map((identity) => identity.id),
      since,
    );
    const seriesById = new Map(
      identities.map((identity) => [
        identity.id,
        { ...identity, points: [] as ReturnType<typeof mapHistoryPoint>[] },
      ]),
    );

    for (const row of historyRows) {
      if (typeof row.rate_id !== "string") {
        throw new Error("Rate-history query returned an invalid rate id");
      }
      const series = seriesById.get(row.rate_id);
      if (!series) {
        throw new Error("Rate-history query returned an unrequested rate series");
      }
      series.points.push(mapHistoryPoint(row));
    }

    const data = [...seriesById.values()];
    const points = data.flatMap((item) => item.points);
    return publicApiSuccess(
      request,
      { symbol: parsedSymbol.data, days, series: data },
      {
        lastUpdated: latestTimestamp(points.map((point) => point.recordedAt)),
        count: points.length,
      },
      "public, s-maxage=60, stale-while-revalidate=300",
    );
  } catch (error) {
    if (error instanceof HistoryResponseLimitError) {
      return publicApiError(
        request,
        413,
        "history_result_too_large",
        "Narrow the history query with category or market_scope",
      );
    }
    return publicApiFailure(request, "rate_history", error);
  }
}
