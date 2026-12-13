import type { Env } from "../env";
import { DeezerAuthError, DeezerHttpError, DeezerTransportError } from "./errors";

const DEFAULT_AUTH_URL = "https://auth.deezer.com/login/arl";
const REFRESH_MARGIN_SECONDS = 30;
const AUTH_TIMEOUT_MS = 10_000;

interface CachedToken {
  jwt: string;
  expiresAt: number;
}

let cachedToken: CachedToken | undefined;
let pendingToken: Promise<CachedToken> | undefined;

/** Clears the per-isolate token cache. Exposed for tests. */
export function resetTokenCacheForTests(): void {
  cachedToken = undefined;
  pendingToken = undefined;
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
  return token;
}

/**
 * Returns a valid Pipe JWT, refreshing from the ARL secret when needed.
 * Concurrent refreshes share one authentication request per isolate.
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
    return cachedToken.jwt;
  }

  if (options.forceRefresh === true) {
    cachedToken = undefined;
  }

  pendingToken ??= fetchToken(env).finally(() => {
    pendingToken = undefined;
  });

  const token = await pendingToken;
  return token.jwt;
}
