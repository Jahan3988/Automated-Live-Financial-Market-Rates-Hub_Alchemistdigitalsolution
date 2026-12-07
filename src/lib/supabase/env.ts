import { z } from "zod";

const supabaseUrlSchema = z.string().url();

export interface SupabasePublicEnvironment {
  url: string;
  publishableKey: string;
}

export function getSupabaseProjectUrl(): string {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url?.trim()) {
    throw new Error(
      "Supabase configuration error: NEXT_PUBLIC_SUPABASE_URL is required.",
    );
  }
  const normalizedUrl = url.trim();
  if (!supabaseUrlSchema.safeParse(normalizedUrl).success) {
    throw new Error(
      "Supabase configuration error: NEXT_PUBLIC_SUPABASE_URL must be a valid absolute URL.",
    );
  }

  return normalizedUrl;
}

export function getSupabasePublicEnvironment(): SupabasePublicEnvironment {
  const url = getSupabaseProjectUrl();
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!publishableKey?.trim()) {
    throw new Error(
      "Supabase configuration error: NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is required.",
    );
  }

  return { url, publishableKey: publishableKey.trim() };
}
