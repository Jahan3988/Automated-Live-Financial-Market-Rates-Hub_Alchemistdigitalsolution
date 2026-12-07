import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as getAdminLogs } from "@/app/api/admin/market-data/logs/route";
import { GET as getAdminOverview } from "@/app/api/admin/market-data/overview/route";
import { createAdminSessionToken } from "./admin-auth";

const adminSecret = "test-only-admin-secret";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("private administrator APIs", () => {
  it("rejects monitoring requests without a signed administrator session", async () => {
    vi.stubEnv("MARKET_DATA_ADMIN_SECRET", adminSecret);

    const response = await getAdminOverview(
      new Request("https://market.example.test/api/admin/market-data/overview"),
    );

    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      error: { code: "unauthorized" },
    });
  });

  it("validates log filters before querying the administrator database", async () => {
    vi.stubEnv("MARKET_DATA_ADMIN_SECRET", adminSecret);
    const token = createAdminSessionToken(adminSecret);
    for (const query of ["status=invalid", "status=", "category="]) {
      const response = await getAdminLogs(
        new Request(
          `https://market.example.test/api/admin/market-data/logs?${query}`,
          { headers: { cookie: `meridian_admin_session=${token}` } },
        ),
      );

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        success: false,
        error: { code: "invalid_filter" },
      });
    }
  });

  it("returns an explicit configuration error if admin authentication is absent", async () => {
    vi.stubEnv("MARKET_DATA_ADMIN_SECRET", "");
    const response = await getAdminOverview(
      new Request("https://market.example.test/api/admin/market-data/overview"),
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      error: { code: "admin_auth_unconfigured" },
    });
  });
});
