import { afterEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./route";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Vercel cron synchronization route authorization", () => {
  it("rejects cron requests without a configured secret", async () => {
    vi.stubEnv("CRON_SECRET", "");
    const response = await GET(
      new Request("https://hub.example.test/api/cron/sync"),
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      error: { code: "service_unavailable" },
    });
  });

  it("rejects incorrect bearer credentials before ETL or Supabase access", async () => {
    vi.stubEnv("CRON_SECRET", "correct-cron-secret");
    const response = await POST(
      new Request("https://hub.example.test/api/cron/sync", {
        method: "POST",
        headers: { authorization: "Bearer incorrect-cron-secret" },
      }),
    );

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      error: { code: "unauthorized" },
    });
  });
});
