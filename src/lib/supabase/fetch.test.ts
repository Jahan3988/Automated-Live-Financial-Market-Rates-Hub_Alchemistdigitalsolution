import { afterEach, describe, expect, it, vi } from "vitest";
import { createSupabaseKeyAwareFetch } from "./fetch";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Supabase API-key request headers", () => {
  it("does not use new-format keys as bearer tokens", async () => {
    const request = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", request);
    const key = "sb_secret_test";

    await createSupabaseKeyAwareFetch(key)("https://project.supabase.co/rest/v1/", {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
      },
    });

    const headers = new Headers(request.mock.calls[0][1].headers);
    expect(headers.get("apikey")).toBe(key);
    expect(headers.has("Authorization")).toBe(false);
  });

  it("keeps the bearer header for legacy JWT API keys", async () => {
    const request = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", request);
    const key = "legacy-service-role-jwt";

    await createSupabaseKeyAwareFetch(key)("https://project.supabase.co/rest/v1/", {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
      },
    });

    const headers = new Headers(request.mock.calls[0][1].headers);
    expect(headers.get("apikey")).toBe(key);
    expect(headers.get("Authorization")).toBe(`Bearer ${key}`);
  });
});
