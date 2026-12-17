import type { Env } from "../env";
import { ApiError } from "../http";
import type { PublicError, PublicList } from "./types";

export const DEFAULT_PUBLIC_API_URL = "https://api.deezer.com/2.0";
const REQUEST_TIMEOUT_MS = 10_000;

export type PublicQueryValue = string | number | boolean | undefined;

/**
 * Deezer's public API needs no authentication and rate limits far more
 * generously than the authenticated upstreams, so it doubles as a fallback
 * source for fields the gw-light upstream does not expose (notably BPM).
 */
export async function publicGet<T>(
  env: Env,
  path: string,
  query: Record<string, PublicQueryValue> = {},
): Promise<T> {
  const base = (env.PUBLIC_API_URL ?? DEFAULT_PUBLIC_API_URL).replace(/\/+$/, "");
  const suffix = path.replace(/^\/+/, "");
  const url = new URL(`${base}/${suffix}`);
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }

  let response: Response;
  try {
    response = await fetch(url.toString(), {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new ApiError(502, "upstream_unreachable", {
      detail: "Could not reach Deezer's public API.",
    });
  }

  const retryAfter = response.headers.get("Retry-After");
  if (response.status === 429) {
    // The public API signals throttling with a plain 429, sometimes with an
    // error payload on top. The status wins so `Retry-After` survives.
    throw new ApiError(429, "upstream_rate_limited", {
      detail: "Deezer's public API rate-limited the request. Try again later.",
      headers: retryAfter === null ? {} : { "Retry-After": retryAfter },
    });
  }

  const text = await response.text();
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new ApiError(502, "upstream_error", {
      detail: "Deezer's public API returned invalid JSON.",
    });
  }

  const body = payload as { error?: PublicError | null };
  if (body.error !== undefined && body.error !== null) {
    throw publicApiError(body.error);
  }

  if (!response.ok) {
    throw new ApiError(502, "upstream_error", {
      detail: `Deezer's public API returned HTTP ${response.status}.`,
    });
  }

  return payload as T;
}

/** Normalized list payload from the public API (`{ data, total, next }`). */
export interface PublicListResult<T> {
  data: T[];
  total: number | null;
  next: string | null;
}

/** Convenience wrapper for the list endpoints (`{ data, total, next }`). */
export async function publicGetList<T>(
  env: Env,
  path: string,
  query: Record<string, PublicQueryValue> = {},
): Promise<PublicListResult<T>> {
  const list = await publicGet<PublicList<T> | T[]>(env, path, query);
  if (Array.isArray(list)) {
    // A few public endpoints answer with a bare array instead of the
    // `{ data, total, next }` envelope.
    return { data: list, total: null, next: null };
  }
  return {
    data: list.data ?? [],
    total: list.total ?? null,
    next: list.next ?? null,
  };
}

function publicApiError(error: PublicError): ApiError {
  const type = error.type ?? "";
  const message = error.message ?? "Deezer's public API rejected the request.";

  if (/DataException|not\s*found/i.test(`${type} ${message}`)) {
    return new ApiError(404, "not_found", { detail: message });
  }
  if (/InvalidQueryException|invalid/i.test(`${type} ${message}`)) {
    return new ApiError(400, "invalid_request", { detail: message });
  }
  if (/quota|rate/i.test(`${type} ${message}`)) {
    return new ApiError(429, "upstream_rate_limited", { detail: message });
  }
  return new ApiError(502, "upstream_error", { detail: message });
}
