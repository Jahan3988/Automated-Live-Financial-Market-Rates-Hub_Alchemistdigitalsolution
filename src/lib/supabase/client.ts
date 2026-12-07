"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getSupabasePublicEnvironment } from "./env";
import { createSupabaseKeyAwareFetch } from "./fetch";

let browserClient: SupabaseClient | null = null;

export function createSupabaseBrowserClient(): SupabaseClient {
  if (!browserClient) {
    const { url, publishableKey } = getSupabasePublicEnvironment();
    browserClient = createClient(url, publishableKey, {
      global: { fetch: createSupabaseKeyAwareFetch(publishableKey) },
    });
  }
  return browserClient;
}
