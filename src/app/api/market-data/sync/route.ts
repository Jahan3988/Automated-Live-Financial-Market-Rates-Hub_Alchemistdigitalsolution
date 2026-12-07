import { handleSyncRequest } from "@/lib/market-data/sync-api";

export const maxDuration = 300;

export async function POST(request: Request): Promise<Response> {
  return handleSyncRequest(request, [
    "MARKET_DATA_ADMIN_SECRET",
    "MARKET_DATA_CRON_SECRET",
  ]);
}
