export interface PublicApiMeta {
  lastUpdated: string | null;
  [key: string]: unknown;
}

function responseHeaders(request: Request, cacheControl: string): Headers {
  const headers = new Headers({
    "cache-control": cacheControl,
    "access-control-allow-methods": "GET, OPTIONS",
    "access-control-allow-headers": "Accept, Content-Type",
    "access-control-max-age": "86400",
    "x-content-type-options": "nosniff",
    vary: "Origin",
  });
  const origin = request.headers.get("origin");
  const configuredOrigins = (process.env.MARKET_DATA_CORS_ORIGINS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  if (
    configuredOrigins.length === 0 ||
    configuredOrigins.includes("*")
  ) {
    headers.set("access-control-allow-origin", "*");
  } else if (origin && configuredOrigins.includes(origin)) {
    headers.set("access-control-allow-origin", origin);
  }
  return headers;
}

export function publicApiSuccess(
  request: Request,
  data: unknown,
  meta: PublicApiMeta,
  cacheControl: string,
): Response {
  return Response.json(
    { success: true, data, meta },
    { headers: responseHeaders(request, cacheControl) },
  );
}

export function publicApiError(
  request: Request,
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
    {
      status,
      headers: responseHeaders(request, "no-store"),
    },
  );
}

export function publicApiOptions(request: Request): Response {
  return new Response(null, {
    status: 204,
    headers: responseHeaders(request, "no-store"),
  });
}

export function publicApiFailure(
  request: Request,
  operation: string,
  error: unknown,
): Response {
  const reason = error instanceof Error ? error.message : "Unexpected API error";
  console.error(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: "error",
      event: "public_market_api_failed",
      operation,
      reason,
    }),
  );
  const isConfigurationError =
    reason.startsWith("Supabase configuration error:");
  return publicApiError(
    request,
    isConfigurationError ? 503 : 500,
    isConfigurationError ? "service_unavailable" : "internal_error",
    isConfigurationError
      ? "The public market-data API is not configured"
      : "Unable to retrieve market data",
  );
}

export function latestTimestamp(values: Array<string | null | undefined>): string | null {
  let latestValue: string | null = null;
  let latestTime = Number.NEGATIVE_INFINITY;
  for (const value of values) {
    if (!value) {
      continue;
    }
    const time = Date.parse(value);
    if (Number.isFinite(time) && time > latestTime) {
      latestTime = time;
      latestValue = value;
    }
  }
  return latestValue;
}
