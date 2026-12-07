export function createSupabaseKeyAwareFetch(apiKey: string): typeof fetch {
  const isNewApiKey =
    apiKey.startsWith("sb_publishable_") || apiKey.startsWith("sb_secret_");

  return (input, init) => {
    if (!isNewApiKey) {
      return globalThis.fetch(input, init);
    }

    const headers = new Headers(init?.headers);
    if (headers.get("Authorization") === `Bearer ${apiKey}`) {
      headers.delete("Authorization");
    }
    return globalThis.fetch(input, { ...init, headers });
  };
}
