import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

export const adminSessionCookieName = "meridian_admin_session";
export const adminSessionMaxAgeSeconds = 8 * 60 * 60;

function sessionSecret(): string | null {
  return process.env.MARKET_DATA_ADMIN_SECRET || null;
}

export function matchesAdminCredential(value: string): boolean {
  const expected = sessionSecret();
  if (!expected) {
    return false;
  }
  const supplied = Buffer.from(value);
  const configured = Buffer.from(expected);
  return (
    supplied.length === configured.length &&
    timingSafeEqual(supplied, configured)
  );
}

export function createAdminSessionToken(
  secret: string,
  now = Date.now(),
): string {
  const expiresAt = Math.floor(now / 1000) + adminSessionMaxAgeSeconds;
  const nonce = randomBytes(32).toString("base64url");
  const payload = `${expiresAt}.${nonce}`;
  const signature = createHmac("sha256", secret)
    .update(payload)
    .digest("base64url");
  return `${payload}.${signature}`;
}

export function verifyAdminSessionToken(
  token: string | null | undefined,
  secret = sessionSecret(),
  now = Date.now(),
): boolean {
  if (!token || !secret || token.length > 256) {
    return false;
  }
  const [expiresText, nonce, signature, ...rest] = token.split(".");
  if (
    rest.length > 0 ||
    !/^\d{10}$/.test(expiresText ?? "") ||
    !/^[A-Za-z0-9_-]{43}$/.test(nonce ?? "") ||
    !/^[A-Za-z0-9_-]{43}$/.test(signature ?? "")
  ) {
    return false;
  }

  const expiresAt = Number(expiresText);
  const currentTime = Math.floor(now / 1000);
  if (
    !Number.isSafeInteger(expiresAt) ||
    expiresAt <= currentTime ||
    expiresAt > currentTime + adminSessionMaxAgeSeconds
  ) {
    return false;
  }

  const payload = `${expiresText}.${nonce}`;
  const expected = Buffer.from(
    createHmac("sha256", secret).update(payload).digest("base64url"),
  );
  const supplied = Buffer.from(signature);
  return (
    supplied.length === expected.length &&
    timingSafeEqual(supplied, expected)
  );
}

export function sessionCookieHeader(
  token: string,
  secure: boolean,
): string {
  return [
    `${adminSessionCookieName}=${token}`,
    "Path=/",
    `Max-Age=${adminSessionMaxAgeSeconds}`,
    "HttpOnly",
    "SameSite=Strict",
    ...(secure ? ["Secure"] : []),
  ].join("; ");
}

export function clearSessionCookieHeader(secure: boolean): string {
  return [
    `${adminSessionCookieName}=`,
    "Path=/",
    "Max-Age=0",
    "HttpOnly",
    "SameSite=Strict",
    ...(secure ? ["Secure"] : []),
  ].join("; ");
}

function cookieValue(cookieHeader: string | null): string | null {
  if (!cookieHeader) {
    return null;
  }
  for (const item of cookieHeader.split(";")) {
    const [name, ...valueParts] = item.trim().split("=");
    if (name === adminSessionCookieName) {
      return valueParts.join("=") || null;
    }
  }
  return null;
}

export function isAdminSessionRequest(request: Request): boolean {
  return verifyAdminSessionToken(
    cookieValue(request.headers.get("cookie")),
  );
}

export async function hasAdminSession(): Promise<boolean> {
  const cookieStore = await cookies();
  const secret = sessionSecret();
  if (!secret) {
    return false;
  }
  return verifyAdminSessionToken(
    cookieStore.get(adminSessionCookieName)?.value,
    secret,
  );
}

export function isSameOriginRequest(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) {
    return false;
  }
  try {
    const requestUrl = new URL(request.url);
    const forwardedHost = request.headers
      .get("x-forwarded-host")
      ?.split(",")[0]
      ?.trim();
    const requestHost = forwardedHost || request.headers.get("host") || requestUrl.host;
    const forwardedProtocol = request.headers
      .get("x-forwarded-proto")
      ?.split(",")[0]
      ?.trim();
    const requestProtocol = forwardedProtocol
      ? `${forwardedProtocol.replace(/:$/, "").toLowerCase()}:`
      : requestUrl.protocol;
    const originUrl = new URL(origin);
    return (
      originUrl.host.toLowerCase() === requestHost.toLowerCase() &&
      originUrl.protocol === requestProtocol
    );
  } catch {
    return false;
  }
}
