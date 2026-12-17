import type { Env } from "../env";
import { DeezerAuthError, DeezerHttpError, DeezerTransportError } from "./errors";

const DEFAULT_AUTH_URL = "https://auth.deezer.com/login/arl";
const REFRESH_MARGIN_SECONDS = 30;
/**
 * A JWT that is within this many seconds of its expiry is renewed in the
 * background, so the ARL -> JWT exchange never sits on the request path.
 */
const REFRESH_AHEAD_SECONDS = 90;
const AUTH_TIMEOUT_MS = 10_000;
/**
 * The ARL -> JWT exchange is the most rate-limited upstream call: a cold
 * isolate has to perform it, and Cloudflare's shared egress IPs are often
 * over Deezer's per-IP limit. The JWT itself is account-scoped, so it is
 * shared through the Cache API (one call per colo instead of one per
 * isolate) and the call is retried once before it is given up on.
 */
const SHARED_TOKEN_KEY = "https://internal.deezer-proxy/pipe-jwt";
/**
 * The cool-down after a refused ARL -> JWT exchange is shared through the
 * Cache API as well: the limit is per IP, and every isolate of the colo
 * shares that IP.
 */
const SHARED_AUTH_BLOCK_KEY = "https://internal.deezer-proxy/auth-block";
const AUTH_RETRY_DELAY_MS = 600;
/**
 * How long an isolate stops calling the ARL -> JWT exchange after it was
 * refused twice. It keeps the throttled endpoint from being hammered and
 * turns the repeated 429 into an immediate answer.
 */
const AUTH_BACKOFF_MS = 15_000;

interface CachedToken {
  jwt: string;
  expiresAt: number;
}

let cachedToken: CachedToken | undefined;
let pendingToken: Promise<CachedToken> | undefined;
let pendingRefresh: Promise<void> | undefined;
let authBlockedUntil = 0;
let authRetryAfter: string | null = null;

/** Clears the per-isolate token cache. Exposed for tests. */
export function resetTokenCacheForTests(): void {
  cachedToken = undefined;
  pendingToken = undefined;
  pendingRefresh = undefined;
  authBlockedUntil = 0;
  authRetryAfter = null;
}

function sharedCache(): Cache | undefined {
  return typeof caches !== "undefined" ? caches.default : undefined;
}

async function readSharedToken(): Promise<CachedToken | undefined> {
  const cache = sharedCache();
  if (cache === undefined) return undefined;
  try {
    const hit = await cache.match(new Request(SHARED_TOKEN_KEY));
    if (hit === undefined) return undefined;
    const jwt = await hit.text();
    if (jwt === "") return undefined;
    const payload = decodeJwtPayload(jwt);
    const expiresAt = payload["exp"];
    if (typeof expiresAt !== "number" || !Number.isFinite(expiresAt)) return undefined;
    return { jwt, expiresAt };
  } catch {
    return undefined;
  }
}

async function writeSharedToken(token: CachedToken): Promise<void> {
  const cache = sharedCache();
  if (cache === undefined) return;
  const maxAge = Math.max(1, Math.floor(token.expiresAt - Date.now() / 1000 - 60));
  try {
    await cache.put(
      new Request(SHARED_TOKEN_KEY),
      new Response(token.jwt, {
        headers: { "Cache-Control": `public, max-age=${maxAge}` },
      }),
    );
  } catch {
    // A cache failure must never fail the request.
  }
}

interface SharedAuthBlock {
  until: number;
  retryAfter: string | null;
}

/** Reads the colo-wide cool-down that follows a refused exchange. */
async function readSharedAuthBlock(): Promise<SharedAuthBlock | undefined> {
  const cache = sharedCache();
  if (cache === undefined) return undefined;
  try {
    const hit = await cache.match(new Request(SHARED_AUTH_BLOCK_KEY));
    if (hit === undefined) return undefined;
    const payload = (await hit.json()) as SharedAuthBlock;
    if (typeof payload?.until !== "number" || payload.until <= Date.now()) return undefined;
    return { until: payload.until, retryAfter: payload.retryAfter ?? null };
  } catch {
    return undefined;
  }
}

/** Shares the cool-down with the other isolates of the colo. */
async function writeSharedAuthBlock(until: number, retryAfter: string | null): Promise<void> {
  const cache = sharedCache();
  if (cache === undefined) return;
  const maxAge = Math.max(1, Math.ceil((until - Date.now()) / 1000));
  try {
    await cache.put(
      new Request(SHARED_AUTH_BLOCK_KEY),
      new Response(JSON.stringify({ until, retryAfter } satisfies SharedAuthBlock), {
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": `public, max-age=${maxAge}`,
        },
      }),
    );
  } catch {
    // A cache failure must never fail the request.
  }
}

export function decodeJwtPayload(jwt: string): Record<string, unknown> {
  const segment = jwt.split(".")[1];
  if (segment === undefined || segment === "") {
    throw new DeezerAuthError("Deezer returned a malformed JWT.");
  }

  const base64 = segment.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");

  let json: string;
  try {
    json = atob(padded);
  } catch (cause) {
    throw new DeezerAuthError("Deezer returned a JWT with an invalid payload.", { cause });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(json);
  } catch (cause) {
    throw new DeezerAuthError("Deezer returned a JWT with a non-JSON payload.", { cause });
  }

  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
    throw new DeezerAuthError("Deezer returned a JWT with an unexpected payload.");
  }
  return payload as Record<string, unknown>;
}

async function fetchToken(env: Env): Promise<CachedToken> {
  if (Date.now() < authBlockedUntil) {
    // The exchange was refused twice a moment ago: answering immediately
    // keeps the throttled endpoint from being hammered.
    throw new DeezerHttpError(429, "auth.deezer.com rate-limited the request.", {
      retryAfter: authRetryAfter,
    });
  }

  const sharedBlock = await readSharedAuthBlock();
  if (sharedBlock !== undefined) {
    authBlockedUntil = sharedBlock.until;
    authRetryAfter = sharedBlock.retryAfter;
    throw new DeezerHttpError(429, "auth.deezer.com rate-limited the request.", {
      retryAfter: authRetryAfter,
    });
  }

  const arl = env.DEEZER_ARL?.trim();
  if (arl === undefined || arl === "") {
    throw new DeezerAuthError("DEEZER_ARL is not configured on this Worker.");
  }

  const authUrl = new URL(env.AUTH_URL ?? DEFAULT_AUTH_URL);
  authUrl.searchParams.set("jo", "p");
  authUrl.searchParams.set("rto", "c");
  authUrl.searchParams.set("i", "c");

  let response: Response;
  try {
    response = await fetch(authUrl, {
      method: "POST",
      headers: {
        Accept: "application/json, text/plain, */*",
        Cookie: `arl=${arl}`,
      },
      signal: AbortSignal.timeout(AUTH_TIMEOUT_MS),
    });
  } catch (cause) {
    throw new DeezerTransportError("Could not reach auth.deezer.com.", { cause });
  }

  const text = await response.text();

  if (!response.ok) {
    if (response.status === 429) {
      // Log the upstream body: the rejection is usually a Cloudflare rate
      // limit page, which says nothing useful in the response alone.
      console.warn(
        `[auth] upstream HTTP 429 retry-after=${response.headers.get("Retry-After")} body=${text.slice(0, 300)}`,
      );
      throw new DeezerHttpError(429, "auth.deezer.com rate-limited the request.", {
        retryAfter: response.headers.get("Retry-After"),
      });
    }
    if (response.status >= 400 && response.status < 500) {
      throw new DeezerAuthError(`Deezer rejected the ARL (HTTP ${response.status}).`);
    }
    throw new DeezerHttpError(
      response.status,
      `auth.deezer.com returned HTTP ${response.status}.`,
    );
  }

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch (cause) {
    throw new DeezerAuthError("auth.deezer.com returned a non-JSON response.", { cause });
  }

  const jwt = (body as { jwt?: unknown } | null)?.jwt;
  if (typeof jwt !== "string" || jwt === "") {
    throw new DeezerAuthError("auth.deezer.com did not return a JWT.");
  }

  const payload = decodeJwtPayload(jwt);
  const expiresAt = payload["exp"];
  if (typeof expiresAt !== "number" || !Number.isFinite(expiresAt)) {
    throw new DeezerAuthError("Deezer's JWT is missing a valid expiry.");
  }

  const token: CachedToken = { jwt, expiresAt };
  cachedToken = token;
  void writeSharedToken(token);
  return token;
}

/**
 * Returns a valid Pipe JWT, refreshing from the ARL secret when needed.
 * Concurrent refreshes share one authentication request per isolate.
 *
 * A token that is still valid but close to its expiry is refreshed in the
 * background: the request uses the token it has, so an uncached request never
 * waits for the (rate-limited) ARL exchange.
 */
export async function getPipeToken(
  env: Env,
  options: { forceRefresh?: boolean } = {},
): Promise<string> {
  const now = Date.now() / 1000;
  if (
    options.forceRefresh !== true &&
    cachedToken !== undefined &&
    cachedToken.expiresAt - REFRESH_MARGIN_SECONDS > now
  ) {
    if (cachedToken.expiresAt - now < REFRESH_AHEAD_SECONDS) {
      void refreshTokenAhead(env);
    }
    return cachedToken.jwt;
  }

  if (options.forceRefresh === true) {
    cachedToken = undefined;
  }

  // A cold isolate reuses the JWT cached by its neighbours before it calls
  // the rate-limited auth endpoint again.
  if (options.forceRefresh !== true) {
    const shared = await readSharedToken();
    if (shared !== undefined && shared.expiresAt - REFRESH_MARGIN_SECONDS > now) {
      cachedToken = shared;
      return shared.jwt;
    }
  }

  pendingToken ??= fetchTokenWithRetry(env).finally(() => {
    pendingToken = undefined;
  });

  const token = await pendingToken;
  return token.jwt;
}

/**
 * Renews the JWT in the background. Failures are ignored: the current token
 * stays usable until it really expires.
 */
async function refreshTokenAhead(env: Env): Promise<void> {
  if (pendingRefresh !== undefined) {
    return;
  }
  pendingRefresh = (async () => {
    try {
      const token = await fetchTokenWithRetry(env);
      cachedToken = token;
      await writeSharedToken(token);
    } catch {
      // Keep the current token; the next request retries.
    }
  })().finally(() => {
    pendingRefresh = undefined;
  });
  void pendingRefresh;
}

/**
 * Fetches the JWT, retrying once after a short pause when Deezer's edge
 * rate-limits the exchange. The retry is bounded: a second rejection is
 * surfaced to the caller as a 429.
 *
 * When the exchange is refused twice, the isolate stops calling it for a
 * short while. auth.deezer.com limits per IP and Cloudflare's egress IPs
 * are shared, so hammering it after a rejection is what keeps it refusing.
 */
async function fetchTokenWithRetry(env: Env): Promise<CachedToken> {
  try {
    return await fetchToken(env);
  } catch (error) {
    if (!(error instanceof DeezerHttpError) || error.status !== 429) {
      throw error;
    }
    if (Date.now() < authBlockedUntil) {
      // The local cool-down is still running: the upstream was not called,
      // so there is nothing to retry.
      throw error;
    }
    console.warn("[auth] rate limited by the upstream, retrying once");
    await new Promise((resolve) => setTimeout(resolve, AUTH_RETRY_DELAY_MS));
    try {
      return await fetchToken(env);
    } catch (retryError) {
      if (retryError instanceof DeezerHttpError && retryError.status === 429) {
        authBlockedUntil = Date.now() + AUTH_BACKOFF_MS;
        authRetryAfter = retryError.retryAfter;
        await writeSharedAuthBlock(authBlockedUntil, authRetryAfter);
      }
      throw retryError;
    }
  }
}
