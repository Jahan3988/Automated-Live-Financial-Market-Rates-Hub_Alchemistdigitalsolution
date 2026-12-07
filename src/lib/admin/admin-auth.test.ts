import { afterEach, describe, expect, it, vi } from "vitest";
import {
  adminSessionMaxAgeSeconds,
  createAdminSessionToken,
  isSameOriginRequest,
  matchesAdminCredential,
  sessionCookieHeader,
  verifyAdminSessionToken,
} from "./admin-auth";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("admin session authentication", () => {
  it("creates an expiring signed session that rejects tampering and expired tokens", () => {
    const now = Date.UTC(2026, 11, 4);
    const token = createAdminSessionToken("a sufficiently long admin secret", now);

    expect(
      verifyAdminSessionToken(
        token,
        "a sufficiently long admin secret",
        now + adminSessionMaxAgeSeconds * 500,
      ),
    ).toBe(true);
    expect(
      verifyAdminSessionToken(
        `${token}x`,
        "a sufficiently long admin secret",
        now,
      ),
    ).toBe(false);
    expect(
      verifyAdminSessionToken(
        token,
        "a different admin secret",
        now,
      ),
    ).toBe(false);
    expect(
      verifyAdminSessionToken(
        token,
        "a sufficiently long admin secret",
        now + adminSessionMaxAgeSeconds * 1000,
      ),
    ).toBe(false);
  });

  it("compares login credentials without accepting an unconfigured secret", () => {
    expect(matchesAdminCredential("secret")).toBe(false);
    vi.stubEnv("MARKET_DATA_ADMIN_SECRET", "long-random-admin-secret");
    expect(matchesAdminCredential("long-random-admin-secret")).toBe(true);
    expect(matchesAdminCredential("long-random-admin-secret ")).toBe(false);
  });

  it("sets an HTTP-only strict cookie and requires an exact request origin", () => {
    expect(sessionCookieHeader("signed-token", true)).toContain("HttpOnly");
    expect(sessionCookieHeader("signed-token", true)).toContain("SameSite=Strict");
    expect(sessionCookieHeader("signed-token", true)).toContain("Secure");
    expect(
      isSameOriginRequest(
        new Request("https://admin.example.test/api/admin/session", {
          method: "POST",
          headers: { origin: "https://admin.example.test" },
        }),
      ),
    ).toBe(true);
    expect(
      isSameOriginRequest(
        new Request("https://admin.example.test/api/admin/session", {
          method: "POST",
          headers: { origin: "https://attacker.example.test" },
        }),
      ),
    ).toBe(false);
    expect(
      isSameOriginRequest(
        new Request("http://internal-app:3000/api/admin/session", {
          method: "POST",
          headers: {
            host: "admin.example.test",
            origin: "https://admin.example.test",
            "x-forwarded-proto": "https",
          },
        }),
      ),
    ).toBe(true);
    expect(
      isSameOriginRequest(
        new Request("http://internal-app:3000/api/admin/session", {
          method: "POST",
          headers: {
            host: "internal-app:3000",
            origin: "https://admin.example.test",
            "x-forwarded-proto": "https",
          },
        }),
      ),
    ).toBe(false);
  });
});
