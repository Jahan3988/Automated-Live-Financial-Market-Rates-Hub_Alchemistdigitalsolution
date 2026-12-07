import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assertAllowedSourceUrl,
  fetchSourceBytes,
  fetchSourceJson,
} from "./http";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("market-data HTTP client", () => {
  it("retries rate-limited responses and honors Retry-After", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("", {
          status: 429,
          headers: { "retry-after": "0" },
        }),
      )
      .mockResolvedValueOnce(
        new Response('{"result":"ok"}', {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetch);
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const url = assertAllowedSourceUrl("https://rates.example.test/latest", [
      "rates.example.test",
    ]);
    const response = await fetchSourceJson(url);

    expect(response).toEqual({ result: "ok" });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("preserves binary source bytes", async () => {
    const sourceBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x00, 0xff]);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(sourceBytes, { status: 200 })),
    );
    const url = assertAllowedSourceUrl("https://rates.example.test/latest.pdf", [
      "rates.example.test",
    ]);

    const response = await fetchSourceBytes(url, { accept: "application/pdf" });

    expect(response).toEqual(sourceBytes);
  });

  it("rejects non-HTTPS and non-allowlisted endpoints", () => {
    expect(() =>
      assertAllowedSourceUrl("http://rates.example.test/latest", ["rates.example.test"]),
    ).toThrow(/HTTPS/);
    expect(() =>
      assertAllowedSourceUrl("https://other.example.test/latest", ["rates.example.test"]),
    ).toThrow(/allowed host/);
  });

  it("records terminal failed requests", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 400 })),
    );
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const url = assertAllowedSourceUrl("https://rates.example.test/latest", [
      "rates.example.test",
    ]);

    await expect(fetchSourceJson(url)).rejects.toThrow("HTTP 400");

    expect(errorLog).toHaveBeenCalledOnce();
    expect(JSON.parse(String(errorLog.mock.calls[0]?.[0]))).toMatchObject({
      event: "market_source_request_failed",
      host: "rates.example.test",
      attempts: 1,
      status: 400,
    });
  });
});
