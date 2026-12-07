import { isAdminSessionRequest } from "./admin-auth";

const noStoreHeaders = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};

export function adminApiError(
  status: number,
  code: string,
  message: string,
): Response {
  return Response.json(
    {
      success: false,
      data: null,
      error: { code, message },
      meta: { lastUpdated: null },
    },
    { status, headers: noStoreHeaders },
  );
}

export function requireAdminSession(request: Request): Response | null {
  if (!process.env.MARKET_DATA_ADMIN_SECRET) {
    return adminApiError(
      503,
      "admin_auth_unconfigured",
      "Administrator access is not configured.",
    );
  }
  if (!isAdminSessionRequest(request)) {
    return adminApiError(401, "unauthorized", "Administrator sign-in is required.");
  }
  return null;
}

export function adminApiSuccess(data: unknown, meta: Record<string, unknown> = {}) {
  return Response.json(
    { success: true, data, meta: { lastUpdated: null, ...meta } },
    { headers: noStoreHeaders },
  );
}

export function logAdminApiFailure(operation: string, error: unknown): void {
  console.error(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: "error",
      event: "admin_market_data_api_failed",
      operation,
      reason: error instanceof Error ? error.message : "Unexpected error",
    }),
  );
}
