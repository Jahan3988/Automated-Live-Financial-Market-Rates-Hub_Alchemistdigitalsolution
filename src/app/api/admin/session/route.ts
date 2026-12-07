import { z } from "zod";
import {
  clearSessionCookieHeader,
  createAdminSessionToken,
  isAdminSessionRequest,
  isSameOriginRequest,
  matchesAdminCredential,
  sessionCookieHeader,
} from "@/lib/admin/admin-auth";

const noStore = { "cache-control": "no-store", "x-content-type-options": "nosniff" };
const maxBodyBytes = 2048;
const loginBodySchema = z.object({ password: z.string().min(1).max(1024) }).strict();

function sessionError(status: number, code: string, message: string): Response {
  return Response.json(
    {
      success: false,
      data: null,
      error: { code, message },
      meta: { lastUpdated: null },
    },
    { status, headers: noStore },
  );
}

export async function GET(request: Request): Promise<Response> {
  if (!process.env.MARKET_DATA_ADMIN_SECRET) {
    return sessionError(
      503,
      "admin_auth_unconfigured",
      "Administrator access is not configured.",
    );
  }
  if (!isAdminSessionRequest(request)) {
    return sessionError(401, "unauthorized", "Administrator sign-in is required.");
  }
  return Response.json(
    { success: true, data: { authenticated: true }, meta: { lastUpdated: null } },
    { headers: noStore },
  );
}

export async function POST(request: Request): Promise<Response> {
  if (!isSameOriginRequest(request)) {
    return sessionError(403, "invalid_origin", "Sign-in requests must be same-origin.");
  }
  if (!process.env.MARKET_DATA_ADMIN_SECRET) {
    return sessionError(
      503,
      "admin_auth_unconfigured",
      "Administrator access is not configured.",
    );
  }
  if (
    Number(request.headers.get("content-length") ?? 0) > maxBodyBytes ||
    !request.headers.get("content-type")?.toLowerCase().includes("application/json")
  ) {
    return sessionError(400, "invalid_request", "Expected a small JSON sign-in request.");
  }

  const bodyText = await request.text();
  if (new TextEncoder().encode(bodyText).byteLength > maxBodyBytes) {
    return sessionError(413, "request_too_large", "Sign-in request is too large.");
  }

  let body: unknown;
  try {
    body = JSON.parse(bodyText);
  } catch {
    return sessionError(400, "invalid_json", "Sign-in request must be valid JSON.");
  }
  const parsed = loginBodySchema.safeParse(body);
  if (!parsed.success) {
    return sessionError(400, "invalid_request", "Provide a valid administrator credential.");
  }
  if (!matchesAdminCredential(parsed.data.password)) {
    return sessionError(401, "unauthorized", "Administrator credential was not accepted.");
  }

  const secret = process.env.MARKET_DATA_ADMIN_SECRET;
  const token = createAdminSessionToken(secret);
  const response = Response.json(
    { success: true, data: { authenticated: true }, meta: { lastUpdated: null } },
    { headers: noStore },
  );
  response.headers.set(
    "set-cookie",
    sessionCookieHeader(token, process.env.NODE_ENV === "production"),
  );
  return response;
}

export async function DELETE(request: Request): Promise<Response> {
  if (!isSameOriginRequest(request)) {
    return sessionError(403, "invalid_origin", "Sign-out requests must be same-origin.");
  }
  const response = Response.json(
    { success: true, data: { authenticated: false }, meta: { lastUpdated: null } },
    { headers: noStore },
  );
  response.headers.set(
    "set-cookie",
    clearSessionCookieHeader(process.env.NODE_ENV === "production"),
  );
  return response;
}
