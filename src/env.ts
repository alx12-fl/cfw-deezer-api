export interface Env {
  /** Deezer ARL cookie value. Store it as a secret, never in wrangler.jsonc. */
  DEEZER_ARL?: string;
  /** Optional key that callers must present to use this proxy. */
  PROXY_API_KEY?: string;
  /** Value for Access-Control-Allow-Origin. Defaults to "*". */
  CORS_ORIGIN?: string;
  /** Override for the Pipe GraphQL endpoint (useful in tests). */
  PIPE_URL?: string;
  /** Override for the ARL login endpoint (useful in tests). */
  AUTH_URL?: string;
  /** Override for the legacy gw-light endpoint (useful in tests). */
  GW_URL?: string;
  /** Override for the media URL resolution endpoint (useful in tests). */
  MEDIA_URL?: string;
  /** Override for Deezer's public REST API (api.deezer.com/2.0). */
  PUBLIC_API_URL?: string;
  /**
   * Lifetime in seconds of the edge cache for `/v2` responses. `0` disables
   * the cache. Defaults to 300 seconds.
   */
  V2_CACHE_TTL?: string;
  /**
   * Lifetime in seconds of the edge cache for `/v1` responses. `0` disables
   * the cache. Defaults to 300 seconds.
   */
  V1_CACHE_TTL?: string;
  /**
   * Self service binding (same worker) used by /streamz/ to pull fixed-size
   * decrypted spans in separate invocations. Optional: without it, large
   * requests fall back to single-invocation decrypt streaming.
   */
  SELF?: Fetcher;
}
