import { logEvent } from "./logger";

const requestTimeoutMs = 10_000;
const maximumResponseBytes = 2 * 1024 * 1024;
const maximumAttempts = 3;
const maximumRetryDelayMs = 30_000;
const minimumIntervalMs = 250;

const hostQueues = new Map<string, Promise<void>>();
const lastRequestAt = new Map<string, number>();

export class MarketDataHttpError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = "MarketDataHttpError";
  }
}

export function assertAllowedSourceUrl(
  value: string,
  allowedHosts: readonly string[],
): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Market-data source URL is invalid");
  }

  const hostname = url.hostname.toLowerCase();
  if (
    url.protocol !== "https:" ||
    url.username !== "" ||
    url.password !== "" ||
    !allowedHosts.some((host) => host.toLowerCase() === hostname)
  ) {
    throw new Error("Market-data source URL must use HTTPS and an explicitly allowed host");
  }
  return url;
}

function retryAfterMilliseconds(value: string | null): number | undefined {
  if (!value) {
    return undefined;
  }
  const seconds = Number(value);
  const delay =
    Number.isFinite(seconds) && seconds >= 0
      ? seconds * 1000
      : Date.parse(value) - Date.now();
  return Number.isFinite(delay) && delay >= 0
    ? Math.min(delay, maximumRetryDelayMs)
    : undefined;
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function acquireHostSlot(hostname: string): Promise<() => void> {
  const previous = hostQueues.get(hostname) ?? Promise.resolve();
  let release = (): void => {};
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const queued = previous.then(() => current);
  hostQueues.set(hostname, queued);
  await previous;

  const elapsed = Date.now() - (lastRequestAt.get(hostname) ?? 0);
  if (elapsed < minimumIntervalMs) {
    await wait(minimumIntervalMs - elapsed);
  }

  return () => {
    lastRequestAt.set(hostname, Date.now());
    release();
    if (hostQueues.get(hostname) === queued) {
      hostQueues.delete(hostname);
    }
  };
}

function isRetryable(error: unknown): boolean {
  if (!(error instanceof MarketDataHttpError)) {
    return true;
  }
  return (
    error.status === 408 ||
    error.status === 425 ||
    error.status === 429 ||
    (error.status !== undefined && error.status >= 500)
  );
}

export async function fetchSourceText(
  url: URL,
  headers: HeadersInit = {},
): Promise<string> {
  const bytes = await fetchSourceBytes(url, headers);
  return new TextDecoder().decode(bytes);
}

export async function fetchSourceBytes(
  url: URL,
  headers: HeadersInit = {},
): Promise<Uint8Array> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= maximumAttempts; attempt += 1) {
    const release = await acquireHostSlot(url.hostname);
    let retryDelay: number | undefined;

    try {
      const requestHeaders = new Headers(headers);
      if (!requestHeaders.has("accept")) {
        requestHeaders.set("accept", "application/json, text/html;q=0.9");
      }
      if (!requestHeaders.has("user-agent")) {
        requestHeaders.set(
          "user-agent",
          "FinancialMarketRatesHub/1.0 (+market-data aggregation)",
        );
      }
      const response = await fetch(url, {
        method: "GET",
        headers: requestHeaders,
        signal: AbortSignal.timeout(requestTimeoutMs),
        redirect: "error",
        cache: "no-store",
      });

      if (!response.ok) {
        retryDelay = retryAfterMilliseconds(response.headers.get("retry-after"));
        throw new MarketDataHttpError(
          `Market source returned HTTP ${response.status}`,
          response.status,
          retryDelay,
        );
      }

      const contentLength = Number(response.headers.get("content-length"));
      if (Number.isFinite(contentLength) && contentLength > maximumResponseBytes) {
        throw new MarketDataHttpError("Market source response exceeded the size limit");
      }

      const reader = response.body?.getReader();
      if (!reader) {
        return new Uint8Array();
      }

      const chunks: Uint8Array[] = [];
      let byteLength = 0;
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) {
          break;
        }
        byteLength += chunk.value.byteLength;
        if (byteLength > maximumResponseBytes) {
          await reader.cancel().catch(() => undefined);
          throw new MarketDataHttpError("Market source response exceeded the size limit");
        }
        chunks.push(chunk.value);
      }
      const body = new Uint8Array(byteLength);
      let offset = 0;
      for (const chunk of chunks) {
        body.set(chunk, offset);
        offset += chunk.byteLength;
      }
      return body;
    } catch (error) {
      lastError = error;
      if (attempt === maximumAttempts || !isRetryable(error)) {
        logEvent("error", "market_source_request_failed", {
          host: url.hostname,
          attempts: attempt,
          status:
            error instanceof MarketDataHttpError ? error.status ?? null : null,
          reason:
            error instanceof MarketDataHttpError
              ? error.message
              : "network or timeout error",
        });
        break;
      }

      const delay =
        retryDelay ??
        (error instanceof MarketDataHttpError ? error.retryAfterMs : undefined) ??
        Math.min(500 * 2 ** (attempt - 1), maximumRetryDelayMs);
      logEvent("warn", "market_source_retry", {
        host: url.hostname,
        attempt,
        delay_ms: delay,
        reason: error instanceof MarketDataHttpError ? error.message : "network or timeout error",
      });
      await wait(delay);
    } finally {
      release();
    }
  }

  if (lastError instanceof Error) {
    throw lastError;
  }
  throw new MarketDataHttpError("Market source request failed");
}

export async function fetchSourceJson(url: URL, headers: HeadersInit = {}): Promise<unknown> {
  const body = await fetchSourceText(url, headers);
  try {
    return JSON.parse(body) as unknown;
  } catch {
    throw new MarketDataHttpError("Market source returned invalid JSON");
  }
}
