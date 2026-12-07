import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getSupabaseProjectUrl,
  getSupabasePublicEnvironment,
} from "./env";
import { getSupabaseServiceRoleKey } from "./server-env";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Supabase environment validation", () => {
  it("returns the configured public environment", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", " https://project.supabase.co ");
    vi.stubEnv(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      " unit-test-publishable-key ",
    );

    expect(getSupabasePublicEnvironment()).toEqual({
      url: "https://project.supabase.co",
      publishableKey: "unit-test-publishable-key",
    });
  });

  it("reports missing and invalid public configuration explicitly", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    expect(() => getSupabaseProjectUrl()).toThrow(
      "NEXT_PUBLIC_SUPABASE_URL is required",
    );

    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "not-a-url");
    expect(() => getSupabaseProjectUrl()).toThrow(
      "NEXT_PUBLIC_SUPABASE_URL must be a valid absolute URL",
    );

    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
    expect(() => getSupabasePublicEnvironment()).toThrow(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is required",
    );
  });

  it("requires the service-role key only through the server environment helper", () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    expect(() => getSupabaseServiceRoleKey()).toThrow(
      "SUPABASE_SERVICE_ROLE_KEY is required",
    );

    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "unit-test-service-role");
    expect(getSupabaseServiceRoleKey()).toBe("unit-test-service-role");
  });
});
