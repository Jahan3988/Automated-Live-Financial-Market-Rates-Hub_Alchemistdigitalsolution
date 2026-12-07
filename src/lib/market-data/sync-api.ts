import { randomUUID, timingSafeEqual } from "node:crypto";
import { providersFor } from "./registry";
import {
  acquireMarketDataSyncLock,
  releaseMarketDataSyncLock,
  SupabaseMarketDataRepository,
} from "./supabase-repository";
import { marketCategories, type MarketCategory } from "./types";
import { runCategoryEtl, runMarketDataEtl } from "./etl";

type SecretEnvironmentVariable =
  | "CRON_SECRET"
  | "MARKET_DATA_ADMIN_SECRET"
  | "MARKET_DATA_CRON_SECRET";

interface SyncDependencies {
  acquireLock(category: MarketCategory, ownerToken: string): Promise<boolean>;
  releaseLock(category: MarketCategory, ownerToken: string): Promise<void>;
  runAll(): ReturnType<typeof runMarketDataEtl>;
  runCategory(category: MarketCategory): ReturnType<typeof runCategoryEtl>;
}

const defaultDependencies: SyncDependencies = {
  acquireLock: acquireMarketDataSyncLock,
  releaseLock: releaseMarketDataSyncLock,
  runAll: () => runMarketDataEtl(new SupabaseMarketDataRepository()),
  runCategory: (category) =>
    runCategoryEtl(
      category,
      providersFor(category),
      new SupabaseMarketDataRepository(),
    ),
};

function syncErrorResponse(
    status: number,
    code: string,
    message: string,
    data: unknown = null,
    count = 0,
): Response {
    return Response.json(
      {
        success: false,
        data,
        error: { code, message },
        meta: { lastUpdated: null, count },
      },
      { status, headers: { "cache-control": "no-store" } },
    );
}

function syncResultResponse(
    result: Awaited<ReturnType<SyncDependencies["runAll"]>> |
      Awaited<ReturnType<SyncDependencies["runCategory"]>>,
): Response {
    const recordsUpdated = "jobs" in result
      ? result.jobs.reduce((total, job) => total + job.records_updated, 0)
      : result.records_updated;
    const failed =
      result.status === "failed" || result.status === "partial_failure";
    return Response.json(
      {
        success: !failed,
        data: result,
        ...(failed
          ? {
              error: {
                code: "sync_failed",
                message: "Synchronization completed with one or more failed jobs",
              },
            }
          : {}),
        meta: { lastUpdated: new Date().toISOString(), count: recordsUpdated },
      },
      {
        status: failed ? 500 : 200,
        headers: { "cache-control": "no-store" },
      },
    );
}

function logSyncError(event: string, error: unknown): void {
  console.error(
    JSON.stringify({
      timestamp: new Date().toISOString(),
      level: "error",
      event,
      reason: error instanceof Error ? error.message : "Unexpected synchronization error",
    }),
  );
}

function isAuthorized(request: Request, secret: string): boolean {
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return false;
  }

  const supplied = Buffer.from(authorization.slice(7));
  const expected = Buffer.from(secret);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function parseCategory(value: unknown): MarketCategory | "all" | null {
  if (value === "all" || value === "full") {
    return "all";
  }
  return typeof value === "string" &&
    marketCategories.includes(value as MarketCategory)
    ? value as MarketCategory
    : null;
}

async function requestedCategory(
  request: Request,
): Promise<{ category: MarketCategory | null } | { response: Response }> {
  const url = new URL(request.url);
  const queryCategories = url.searchParams.getAll("category");
  if (
    queryCategories.length > 1 ||
    [...url.searchParams.keys()].some((key) => key !== "category")
  ) {
    return {
      response: Response.json(
        {
          success: false,
          data: null,
          error: {
            code: "invalid_query",
            message: "Only one category query parameter is supported",
          },
          meta: { lastUpdated: null, count: 0 },
        },
        { status: 400, headers: { "cache-control": "no-store" } },
      ),
    };
  }

  let bodyCategory: unknown;
  let hasBodyCategory = false;
  if (request.method === "POST" && request.body) {
    const contentLength = Number(request.headers.get("content-length") ?? 0);
    if (contentLength > 1024) {
      return {
        response: Response.json(
          {
            success: false,
            data: null,
            error: {
              code: "request_too_large",
              message: "Synchronization request body is too large",
            },
            meta: { lastUpdated: null, count: 0 },
          },
          { status: 413, headers: { "cache-control": "no-store" } },
        ),
      };
    }

    const bodyText = await request.text();
    if (bodyText.length > 1024) {
      return {
        response: Response.json(
          {
            success: false,
            data: null,
            error: {
              code: "request_too_large",
              message: "Synchronization request body is too large",
            },
            meta: { lastUpdated: null, count: 0 },
          },
          { status: 413, headers: { "cache-control": "no-store" } },
        ),
      };
    }
    if (bodyText.trim()) {
      let body: unknown;
      try {
        body = JSON.parse(bodyText);
      } catch {
        return {
          response: Response.json(
            {
              success: false,
              data: null,
              error: { code: "invalid_json", message: "Request body must be valid JSON" },
              meta: { lastUpdated: null, count: 0 },
            },
            { status: 400, headers: { "cache-control": "no-store" } },
          ),
        };
      }

      if (
        typeof body !== "object" ||
        body === null ||
        Array.isArray(body) ||
        Object.keys(body).some((key) => key !== "category")
      ) {
        return {
          response: Response.json(
            {
              success: false,
              data: null,
              error: {
                code: "invalid_body",
                message: "Request body may only contain a category",
              },
              meta: { lastUpdated: null, count: 0 },
            },
            { status: 400, headers: { "cache-control": "no-store" } },
          ),
        };
      }
      hasBodyCategory = Object.hasOwn(body, "category");
      bodyCategory = (body as { category?: unknown }).category;
    }
  }

  const queryCategory = queryCategories[0];
  if (queryCategory !== undefined && hasBodyCategory) {
    const parsedQuery = parseCategory(queryCategory);
    const parsedBody = parseCategory(bodyCategory);
    if (!parsedQuery || parsedQuery !== parsedBody) {
      return {
        response: Response.json(
          {
            success: false,
            data: null,
            error: {
              code: "invalid_query",
              message: "Query and body categories must match",
            },
            meta: { lastUpdated: null, count: 0 },
          },
          { status: 400, headers: { "cache-control": "no-store" } },
        ),
      };
    }
  }

  const requested = hasBodyCategory ? bodyCategory : queryCategory;
  if (requested === undefined) {
    return { category: null };
  }
  const parsed = parseCategory(requested);
  if (!parsed) {
    return {
      response: Response.json(
        {
          success: false,
          data: null,
          error: {
            code: "invalid_category",
            message: "Unsupported category; use a supported category or 'all'",
          },
          meta: { lastUpdated: null, count: 0 },
        },
        { status: 400, headers: { "cache-control": "no-store" } },
      ),
    };
  }
  return { category: parsed === "all" ? null : parsed };
}

async function releaseLocks(
  categories: MarketCategory[],
  ownerToken: string,
  dependencies: SyncDependencies,
): Promise<void> {
  const failures: unknown[] = [];
  for (const category of [...categories].reverse()) {
    try {
      await dependencies.releaseLock(category, ownerToken);
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length > 0) {
    throw new AggregateError(failures, "One or more market-sync locks could not be released");
  }
}

export async function handleSyncRequest(
  request: Request,
  secretVariables: SecretEnvironmentVariable[],
  dependencies: SyncDependencies = defaultDependencies,
): Promise<Response> {
  const secrets = secretVariables
    .map((key) => process.env[key])
    .filter((value): value is string => Boolean(value));
  if (secrets.length === 0) {
    return syncErrorResponse(
      503,
      "service_unavailable",
      "Synchronization endpoint is not configured",
    );
  }
  if (!secrets.some((secret) => isAuthorized(request, secret))) {
    return syncErrorResponse(401, "unauthorized", "Unauthorized");
  }

  const selection = await requestedCategory(request);
  if ("response" in selection) {
    return selection.response;
  }

  const categoriesToLock = selection.category
    ? [selection.category]
    : [...marketCategories];
  const ownerToken = randomUUID();
  const acquired: MarketCategory[] = [];
  try {
    for (const category of categoriesToLock) {
      if (!(await dependencies.acquireLock(category, ownerToken))) {
        await releaseLocks(acquired, ownerToken, dependencies);
        return new Response(
          JSON.stringify({
            success: false,
            data: null,
            error: {
              code: "sync_already_running",
              message: "A synchronization job for this category is already running",
            },
            meta: { lastUpdated: null, count: 0 },
          }),
          {
            status: 409,
            headers: {
              "cache-control": "no-store",
              "content-type": "application/json",
              "retry-after": "30",
            },
          },
        );
      }
      acquired.push(category);
    }
  } catch (error) {
    try {
      await releaseLocks(acquired, ownerToken, dependencies);
    } catch (releaseError) {
      logSyncError("market_sync_lock_release_failed", releaseError);
    }
    logSyncError("market_sync_lock_acquisition_failed", error);
    return syncErrorResponse(
      503,
      "lock_unavailable",
      "Unable to acquire synchronization lock",
    );
  }

  let response: Response;
  try {
    const result = selection.category
      ? await dependencies.runCategory(selection.category)
      : await dependencies.runAll();
    response = syncResultResponse(result);
  } catch (error) {
    logSyncError("market_sync_request_failed", error);
    response = syncErrorResponse(
      500,
      "sync_failed",
      "Market-data synchronization failed",
    );
  }

  try {
    await releaseLocks(acquired, ownerToken, dependencies);
  } catch (error) {
    logSyncError("market_sync_lock_release_failed", error);
    return syncErrorResponse(
      500,
      "lock_release_failed",
      "Synchronization finished but its lock could not be released",
    );
  }
  return response;
}
