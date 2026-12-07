export function readStrictQuery(
  request: Request,
  allowedKeys: readonly string[],
): { values: Record<string, string>; error: null } | { values: null; error: string } {
  const values: Record<string, string> = {};
  const allowed = new Set(allowedKeys);
  for (const [key, value] of new URL(request.url).searchParams) {
    if (!allowed.has(key) || Object.hasOwn(values, key)) {
      return { values: null, error: "Query parameters are invalid or duplicated" };
    }
    values[key] = value;
  }
  return { values, error: null };
}
