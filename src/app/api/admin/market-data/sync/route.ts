import {
  adminApiError,
} from "@/lib/admin/admin-api";
import {
  isAdminSessionRequest,
  isSameOriginRequest,
} from "@/lib/admin/admin-auth";
import { handleSyncRequest } from "@/lib/market-data/sync-api";

export const maxDuration = 300;

export async function POST(request: Request): Promise<Response> {
  if (!isAdminSessionRequest(request)) {
    return handleSyncRequest(request, ["MARKET_DATA_ADMIN_SECRET"]);
  }
  if (!isSameOriginRequest(request)) {
    return adminApiError(
      403,
      "invalid_origin",
      "Synchronization requests must be same-origin.",
    );
  }

  const secret = process.env.MARKET_DATA_ADMIN_SECRET;
  if (!secret) {
    return adminApiError(
      503,
      "admin_auth_unconfigured",
      "Administrator access is not configured.",
    );
  }
  if (Number(request.headers.get("content-length") ?? 0) > 1024) {
    return adminApiError(
      413,
      "request_too_large",
      "Synchronization request body is too large.",
    );
  }
  const body = await request.text();
  if (new TextEncoder().encode(body).byteLength > 1024) {
    return adminApiError(
      413,
      "request_too_large",
      "Synchronization request body is too large.",
    );
  }

  const headers = new Headers(request.headers);
  headers.delete("cookie");
  headers.delete("content-length");
  headers.set("authorization", `Bearer ${secret}`);
  return handleSyncRequest(
    new Request(request.url, {
      method: "POST",
      headers,
      ...(body ? { body } : {}),
    }),
    ["MARKET_DATA_ADMIN_SECRET"],
  );
}
