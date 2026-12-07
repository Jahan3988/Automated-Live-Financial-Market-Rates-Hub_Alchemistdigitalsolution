import { afterEach, describe, expect, it, vi } from "vitest";
import { marketCategories } from "./types";
import { handleSyncRequest } from "./sync-api";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function dependencies() {
  return {
    acquireLock: vi.fn(async () => true),
    releaseLock: vi.fn(async () => {}),
    runAll: vi.fn(async () => ({ status: "success" as const, jobs: [] })),
    runCategory: vi.fn(async (category: (typeof marketCategories)[number]) => ({
      category,
      job_name: `market-data:${category}`,
      status: "fallback_used" as const,
      records_updated: 1,
      error_message: null,
      execution_ms: 12,
    })),
  };
}

function authorizedRequest(
  path: string,
  options: RequestInit = {},
): Request {
  const headers = new Headers(options.headers);
  headers.set("authorization", "Bearer test-secret");
  return new Request(`https://hub.example.test${path}`, {
    ...options,
    headers,
  });
}

describe("protected market-data synchronization API", () => {
  it("rejects unauthorized requests before acquiring any locks", async () => {
    vi.stubEnv("CRON_SECRET", "test-secret");
    const deps = dependencies();
    const response = await handleSyncRequest(
      new Request("https://hub.example.test/api/cron/sync"),
      ["CRON_SECRET"],
      deps,
    );

    expect(response.status).toBe(401);
    expect(deps.acquireLock).not.toHaveBeenCalled();
  });

  it("runs a category-specific request with its own lock and reports fallback use", async () => {
    vi.stubEnv("CRON_SECRET", "test-secret");
    const deps = dependencies();
    const response = await handleSyncRequest(
      authorizedRequest("/api/cron/sync", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ category: "gold" }),
      }),
      ["CRON_SECRET"],
      deps,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      success: true,
      data: {
        category: "gold",
        status: "fallback_used",
        records_updated: 1,
      },
      meta: { count: 1 },
    });
    expect(deps.acquireLock).toHaveBeenCalledOnce();
    expect(deps.acquireLock).toHaveBeenCalledWith(
      "gold",
      expect.any(String),
    );
    expect(deps.runCategory).toHaveBeenCalledWith("gold");
    expect(deps.runAll).not.toHaveBeenCalled();
    expect(deps.releaseLock).toHaveBeenCalledWith(
      "gold",
      expect.any(String),
    );
  });

  it("supports Vercel Cron GET requests with a category query", async () => {
    vi.stubEnv("CRON_SECRET", "test-secret");
    const deps = dependencies();
    const response = await handleSyncRequest(
      authorizedRequest("/api/cron/sync?category=crypto"),
      ["CRON_SECRET"],
      deps,
    );

    expect(response.status).toBe(200);
    expect(deps.runCategory).toHaveBeenCalledWith("crypto");
    expect(deps.runAll).not.toHaveBeenCalled();
  });

  it("locks all categories before starting a full sync", async () => {
    vi.stubEnv("CRON_SECRET", "test-secret");
    const deps = dependencies();
    const response = await handleSyncRequest(
      authorizedRequest("/api/cron/sync"),
      ["CRON_SECRET"],
      deps,
    );

    expect(response.status).toBe(200);
    marketCategories.forEach((category, index) => {
      expect(deps.acquireLock).toHaveBeenNthCalledWith(
        index + 1,
        category,
        expect.any(String),
      );
    });
    expect(deps.runAll).toHaveBeenCalledOnce();
    expect(deps.runCategory).not.toHaveBeenCalled();
    expect(deps.releaseLock).toHaveBeenCalledTimes(marketCategories.length);
  });

  it("returns conflict and releases any partial locks when a job is already running", async () => {
    vi.stubEnv("CRON_SECRET", "test-secret");
    const deps = dependencies();
    deps.acquireLock
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);

    const response = await handleSyncRequest(
      authorizedRequest("/api/cron/sync"),
      ["CRON_SECRET"],
      deps,
    );

    expect(response.status).toBe(409);
    expect(deps.runAll).not.toHaveBeenCalled();
    expect(deps.releaseLock).toHaveBeenCalledOnce();
    expect(deps.releaseLock).toHaveBeenCalledWith(
      marketCategories[0],
      expect.any(String),
    );
  });

  it("rejects an unsupported category", async () => {
    vi.stubEnv("CRON_SECRET", "test-secret");
    const deps = dependencies();
    const response = await handleSyncRequest(
      authorizedRequest("/api/cron/sync?category=forex"),
      ["CRON_SECRET"],
      deps,
    );

    expect(response.status).toBe(400);
    expect(deps.acquireLock).not.toHaveBeenCalled();
  });

  it("does not interpret an explicit null category as a full sync", async () => {
    vi.stubEnv("CRON_SECRET", "test-secret");
    const deps = dependencies();
    const response = await handleSyncRequest(
      authorizedRequest("/api/cron/sync", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ category: null }),
      }),
      ["CRON_SECRET"],
      deps,
    );

    expect(response.status).toBe(400);
    expect(deps.runAll).not.toHaveBeenCalled();
    expect(deps.acquireLock).not.toHaveBeenCalled();
  });

  it("returns a service error when the endpoint secret is not configured", async () => {
    const deps = dependencies();
    const response = await handleSyncRequest(
      new Request("https://hub.example.test/api/cron/sync"),
      ["CRON_SECRET"],
      deps,
    );

    expect(response.status).toBe(503);
    expect(deps.acquireLock).not.toHaveBeenCalled();
  });
});
