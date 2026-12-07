import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  getSupabaseProjectUrl,
  getSupabasePublicEnvironment,
} from "./env";
import { createSupabaseKeyAwareFetch } from "./fetch";
import { getSupabaseServiceRoleKey } from "./server-env";

const serverAuthOptions = {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
};

let serverClient: SupabaseClient | null = null;
let adminClient: SupabaseClient | null = null;

export function createSupabaseServerClient() {
  if (!serverClient) {
    const { url, publishableKey } = getSupabasePublicEnvironment();
    serverClient = createClient(url, publishableKey, {
      ...serverAuthOptions,
      global: { fetch: createSupabaseKeyAwareFetch(publishableKey) },
    });
  }
  return serverClient;
}

export function createSupabaseAdminClient() {
  if (!adminClient) {
    const apiKey = getSupabaseServiceRoleKey();
    adminClient = createClient(
      getSupabaseProjectUrl(),
      apiKey,
      {
        ...serverAuthOptions,
        global: { fetch: createSupabaseKeyAwareFetch(apiKey) },
      },
    );
  }
  return adminClient;
}
