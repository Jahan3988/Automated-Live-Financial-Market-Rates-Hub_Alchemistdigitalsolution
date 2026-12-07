import { checkSupabaseRestApi } from "@/lib/supabase/health";
import { connection } from "next/server";

export async function GET(): Promise<Response> {
  await connection();
  try {
    const result = await checkSupabaseRestApi();
    if (!result.connected) {
      console.error(
        JSON.stringify({
          timestamp: new Date().toISOString(),
          level: "error",
          event: "supabase_rest_api_check_failed",
          restApi: result.checks.restApi,
          httpStatus: result.httpStatus ?? null,
        }),
      );
    }
    return Response.json(
      { status: result.connected ? "connected" : "error", ...result },
      {
        status: result.connected
          ? 200
          : result.checks.restApi === "reachable"
            ? 503
            : 502,
        headers: { "cache-control": "no-store" },
      },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected error";
    console.error(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        level: "error",
        event: "supabase_connection_verification_failed",
        reason: message,
      }),
    );
    return Response.json(
      {
        status: "error",
        connected: false,
        checks: { restApi: "not_tested", databaseQuery: "not_tested" },
        message,
      },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
}
