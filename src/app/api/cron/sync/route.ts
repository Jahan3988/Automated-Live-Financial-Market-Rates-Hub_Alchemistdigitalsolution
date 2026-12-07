import { handleSyncRequest } from "@/lib/market-data/sync-api";

export const maxDuration = 300;

export function GET(request: Request): Promise<Response> {
  return handleSyncRequest(request, ["CRON_SECRET"]);
}

export function POST(request: Request): Promise<Response> {
  return handleSyncRequest(request, ["CRON_SECRET"]);
}
