import { readStrictQuery } from "@/lib/market-data/api-query";
import {
  latestTimestamp,
  publicApiError,
  publicApiFailure,
  publicApiOptions,
  publicApiSuccess,
} from "@/lib/market-data/api-response";
import { mapTicker } from "@/lib/market-data/public-api-mappers";
import { fetchLatestRateRows } from "@/lib/market-data/public-supabase";

export function OPTIONS(request: Request): Response {
  return publicApiOptions(request);
}

export async function GET(request: Request): Promise<Response> {
  const query = readStrictQuery(request, []);
  if (query.error) {
    return publicApiError(request, 400, "invalid_query", query.error);
  }

  try {
    const rows = await fetchLatestRateRows({
      includeStale: true,
      compact: true,
    });
    const data = rows.map(mapTicker);
    return publicApiSuccess(
      request,
      data,
      {
        lastUpdated: latestTimestamp(data.map((item) => item.updatedAt)),
        count: data.length,
      },
      "public, s-maxage=10, stale-while-revalidate=20",
    );
  } catch (error) {
    return publicApiFailure(request, "ticker", error);
  }
}
