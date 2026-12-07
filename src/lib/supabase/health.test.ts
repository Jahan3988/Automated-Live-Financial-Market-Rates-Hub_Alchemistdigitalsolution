import { afterEach, describe, expect, it, vi } from "vitest";
import { checkSupabaseRestApi } from "./health";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function configureEnvironment() {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
  vi.stubEnv(
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    "sb_publishable_unit_test_key",
  );
}

describe("Supabase REST health check", () => {
  it("uses only the apikey header and verifies table access without fetching rows", async () => {
    configureEnvironment();
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(checkSupabaseRestApi()).resolves.toEqual({
      connected: true,
      checks: { restApi: "reachable", databaseQuery: "succeeded" },
      httpStatus: 200,
    });

    const [requestUrl, requestInit] = fetchMock.mock.calls[0];
    expect(new URL(requestUrl).pathname).toBe("/rest/v1/latest_rates");
    expect(new URL(requestUrl).searchParams.toString()).toBe("select=id&limit=0");
    const headers = new Headers(requestInit.headers);
    expect(headers.get("apikey")).toBe("sb_publishable_unit_test_key");
    expect(headers.has("authorization")).toBe(false);
  });

  it("reports authenticated REST connectivity separately when the table is missing", async () => {
    configureEnvironment();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json(
          { code: "PGRST205", message: "table missing" },
          { status: 404 },
        ),
      ),
    );

    await expect(checkSupabaseRestApi()).resolves.toEqual({
      connected: true,
      checks: { restApi: "reachable", databaseQuery: "failed" },
      httpStatus: 404,
      message:
        "Supabase accepted the publishable key, but public.latest_rates is missing from the database schema cache.",
    });
  });

  it("reports authentication rejection without exposing credentials", async () => {
    configureEnvironment();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({ message: "unauthorized" }, { status: 401 }),
      ),
    );

    const result = await checkSupabaseRestApi();
    expect(result).toMatchObject({
      connected: false,
      checks: { restApi: "reachable", databaseQuery: "failed" },
      httpStatus: 401,
    });
    expect(JSON.stringify(result)).not.toContain("sb_publishable_unit_test_key");
  });
});
