import "server-only";

import { getSupabasePublicEnvironment } from "./env";

export interface SupabaseRestApiCheck {
  connected: boolean;
  checks: {
    restApi: "reachable" | "unreachable";
    databaseQuery: "succeeded" | "failed" | "not_tested";
  };
  httpStatus?: number;
  message?: string;
}

export async function checkSupabaseRestApi(): Promise<SupabaseRestApiCheck> {
  const { url, publishableKey } = getSupabasePublicEnvironment();
  const rateTableQuery = new URL("/rest/v1/latest_rates", url);
  rateTableQuery.search = new URLSearchParams({
    select: "id",
    limit: "0",
  }).toString();

  let response: Response;
  try {
    response = await fetch(rateTableQuery, {
      method: "GET",
      headers: {
        apikey: publishableKey,
        accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return {
      connected: false,
      checks: { restApi: "unreachable", databaseQuery: "not_tested" },
      message: "Unable to reach the Supabase REST API. Check the project URL and network access.",
    };
  }

  if (response.ok) {
    return {
      connected: true,
      checks: { restApi: "reachable", databaseQuery: "succeeded" },
      httpStatus: response.status,
    };
  }

  let errorCode: string | null = null;
  try {
    const body: unknown = await response.json();
    if (
      typeof body === "object" &&
      body !== null &&
      "code" in body &&
      typeof body.code === "string"
    ) {
      errorCode = body.code;
    }
  } catch {
    errorCode = null;
  }

  if (errorCode === "PGRST205") {
    return {
      connected: true,
      checks: { restApi: "reachable", databaseQuery: "failed" },
      httpStatus: response.status,
      message:
        "Supabase accepted the publishable key, but public.latest_rates is missing from the database schema cache.",
    };
  }

  if (response.status === 401 || response.status === 403) {
    return {
      connected: false,
      checks: { restApi: "reachable", databaseQuery: "failed" },
      httpStatus: response.status,
      message:
        "Supabase rejected the publishable key for this request. Confirm the key is active and belongs to the configured project.",
    };
  }

  return {
    connected: false,
    checks: { restApi: "reachable", databaseQuery: "failed" },
    httpStatus: response.status,
    message: `Supabase REST API returned HTTP ${response.status} while querying public.latest_rates.`,
  };
}
