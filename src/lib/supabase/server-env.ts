import "server-only";

export function getSupabaseServiceRoleKey(): string {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey?.trim()) {
    throw new Error(
      "Supabase configuration error: SUPABASE_SERVICE_ROLE_KEY is required for server-side administrative access.",
    );
  }
  return serviceRoleKey;
}
