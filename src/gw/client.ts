import type { Env } from "../env";
import {
  DeezerAuthError,
  DeezerHttpError,
  DeezerTimeoutError,
  DeezerTransportError,
} from "../deezer/errors";
import { ApiError } from "../http";
import { GwApiError } from "./errors";

export const DEFAULT_GW_URL = "https://www.deezer.com/ajax/gw-light.php";
export const DEFAULT_MEDIA_URL = "https://media.deezer.com/v1/get_url";
const REQUEST_TIMEOUT_MS = 15_000;
const TOKEN_TTL_MS = 10 * 60 * 1000;

interface GwEnvelope<T> {
  error?: unknown;
  results?: T;
}

/** The account's Deezer offer, as reported by `deezer.getUserData`. */
export interface GwOffer {
  id: number;
  name: string;
  eligibilities: readonly string[];
  country: string | null;
}

interface GwSession {
  value: string;
  licenseToken?: string | null;
  offer: GwOffer;
  expiresAt: number;
}

/**
 * The gw-light session (CSRF token + the session cookies it is bound to) is
 * account-scoped, so it is shared through the Cache API like the Pipe JWT:
 * a cold isolate reuses its neighbours' session instead of paying another
 * `deezer.getUserData` round trip (~200 ms) against a rate-limited edge.
 */
const SHARED_SESSION_KEY = "https://internal.deezer-proxy/gw-session";
const SHARED_SESSION_TTL_SECONDS = 600;

/**
 * A session this close to its expiry is refreshed in the background, so a
 * request never has to wait for the `deezer.getUserData` round trip.
 */
const SESSION_REFRESH_MARGIN_MS = 60_000;

interface SharedGwSession {
  value: string;
  licenseToken: string | null;
  offer: GwOffer;
  cookies: Record<string, string>;
  expiresAt: number;
}

let cachedCheckForm: GwSession | undefined;
let pendingCheckForm: Promise<GwSession> | undefined;
let pendingRefresh: Promise<void> | undefined;
const sessionCookies = new Map<string, string>();

/** Clears the per-isolate gw-light session cache. Exposed for tests. */
export function resetGwTokenCacheForTests(): void {
  cachedCheckForm = undefined;
  pendingCheckForm = undefined;
  pendingRefresh = undefined;
  sessionCookies.clear();
}

function hasErrors(error: unknown): boolean {
  if (error === null || error === undefined) {
    return false;
  }
  if (Array.isArray(error)) {
    return error.length > 0;
  }
  if (typeof error === "string") {
    return error.trim() !== "";
  }
  if (typeof error === "object") {
    return Object.keys(error).length > 0;
  }
  return Boolean(error);
}

function errorSummary(error: unknown): string {
  if (Array.isArray(error)) {
    return error.map(String).join("; ");
  }
  if (typeof error === "string") {
    return error;
  }
  if (error !== null && typeof error === "object") {
    return Object.entries(error as Record<string, unknown>)
      .map(([key, value]) => `${key}: ${String(value)}`)
      .join("; ");
  }
  return String(error);
}

function isTokenError(error: unknown): boolean {
  const summary = errorSummary(error).toLowerCase();
  return summary.includes("token") || summary.includes("csrf") || summary.includes("session");
}

function cookieHeader(arl: string): string {
  const parts = [`arl=${arl}`];
  for (const [name, value] of sessionCookies) {
    parts.push(`${name}=${value}`);
  }
  return parts.join("; ");
}

/**
 * gw-light ties the CSRF token to a `sid` cookie returned by getUserData,
 * so the session cookie has to be replayed on every follow-up call.
 */
function storeResponseCookies(response: Response): void {
  const setCookie = response.headers.get("set-cookie");
  if (setCookie === null) {
    return;
  }

  for (const entry of setCookie.split(/,(?=\s*[A-Za-z0-9!#$%&'*+\-.^_`|~]+=)/)) {
    const pair = entry.split(";")[0];
    if (pair === undefined) {
      continue;
    }
    const separator = pair.indexOf("=");
    if (separator <= 0) {
      continue;
    }
    const name = pair.slice(0, separator).trim();
    const value = pair.slice(separator + 1).trim();
    if (name !== "") {
      sessionCookies.set(name, value);
    }
  }
}

async function gwFetch(env: Env, url: URL, body: unknown): Promise<Response> {
  const arl = env.DEEZER_ARL?.trim();
  if (arl === undefined || arl === "") {
    throw new DeezerAuthError("DEEZER_ARL is not configured on this Worker.");
  }

  const headers = new Headers({
    Accept: "application/json, text/plain, */*",
    Cookie: cookieHeader(arl),
  });
  const init: RequestInit = {
    method: body === undefined ? "GET" : "POST",
    headers,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  };

  if (body !== undefined) {
    headers.set("Content-Type", "application/json");
    init.body = JSON.stringify(body);
  }

  try {
    const response = await fetch(url, init);
    storeResponseCookies(response);
    return response;
  } catch (cause) {
    if (
      cause instanceof DOMException &&
      (cause.name === "TimeoutError" || cause.name === "AbortError")
    ) {
      throw new DeezerTimeoutError("gw-light did not respond in time.");
    }
    throw new DeezerTransportError("Could not reach gw-light.php.", { cause });
  }
}

async function readEnvelope<T>(response: Response): Promise<GwEnvelope<T>> {
  if (!response.ok) {
    throw new DeezerHttpError(response.status, `gw-light returned HTTP ${response.status}.`, {
      retryAfter: response.headers.get("Retry-After"),
    });
  }

  const text = await response.text();
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("gw-light response is not a JSON object");
    }
    return parsed as GwEnvelope<T>;
  } catch (cause) {
    throw new GwApiError("gw-light returned an invalid JSON response.", { cause });
  }
}

async function fetchCheckForm(env: Env): Promise<GwSession> {
  const url = new URL(env.GW_URL ?? DEFAULT_GW_URL);
  url.searchParams.set("method", "deezer.getUserData");
  url.searchParams.set("input", "3");
  url.searchParams.set("api_version", "1.0");
  url.searchParams.set("api_token", "null");

  const envelope = await readEnvelope<{
    checkForm?: unknown;
    USER?: {
      USER_ID?: unknown;
      OPTIONS?: { license_token?: unknown } | null;
    } | null;
    OFFER_ID?: unknown;
    OFFER_NAME?: unknown;
    OFFER_ELIGIBILITIES?: unknown;
    COUNTRY?: unknown;
  }>(await gwFetch(env, url, undefined));

  const checkForm = envelope.results?.checkForm;
  const userId = Number(envelope.results?.USER?.USER_ID ?? 0);
  const licenseToken =
    (envelope.results?.USER?.OPTIONS?.license_token as string | undefined) ?? null;

  if (
    typeof checkForm !== "string" ||
    checkForm === "" ||
    !Number.isFinite(userId) ||
    userId <= 0
  ) {
    throw new DeezerAuthError("gw-light did not accept the ARL. Check the DEEZER_ARL secret.");
  }

  const session: GwSession = {
    value: checkForm,
    licenseToken,
    offer: readOffer(envelope.results ?? {}),
    expiresAt: Date.now() + TOKEN_TTL_MS,
  };
  cachedCheckForm = session;
  return session;
}

/** Reads the account's offer out of the `deezer.getUserData` payload. */
function readOffer(results: {
  OFFER_ID?: unknown;
  OFFER_NAME?: unknown;
  OFFER_ELIGIBILITIES?: unknown;
  COUNTRY?: unknown;
}): GwOffer {
  const offerId = Number(results.OFFER_ID);
  const eligibilities = Array.isArray(results.OFFER_ELIGIBILITIES)
    ? results.OFFER_ELIGIBILITIES.filter(
        (entry): entry is string => typeof entry === "string",
      )
    : [];
  const country = typeof results.COUNTRY === "string" ? results.COUNTRY : null;

  return {
    id: Number.isFinite(offerId) ? offerId : 0,
    name: typeof results.OFFER_NAME === "string" ? results.OFFER_NAME : "unknown",
    eligibilities,
    country,
  };
}

/**
 * True when the account's offer includes the lyrics feature. Deezer Free
 * accounts have no lyrics at all: gw-light then answers every lyrics lookup
 * with "No lyrics id for <track> and country <cc>", which says nothing about
 * the track itself.
 */
export function offerGrantsLyrics(offer: GwOffer): boolean {
  if (offer.eligibilities.some((entry) => /lyric/i.test(entry))) {
    return true;
  }
  if (offer.id === 0) {
    return false;
  }
  return !/free/i.test(offer.name);
}

/**
 * Returns the gw-light session, fetching it when it is missing.
 *
 * The session is kept warm on purpose: `deezer.getUserData` costs a full
 * upstream round trip (~200-600 ms from the edge), and every other gw-light
 * call needs its CSRF token. A session that is about to expire is therefore
 * refreshed in the background instead of on the request path, so an uncached
 * request never pays for the session round trip.
 */
async function getSession(env: Env, forceRefresh: boolean): Promise<GwSession> {
  if (forceRefresh) {
    cachedCheckForm = undefined;
    sessionCookies.clear();
  }
  if (cachedCheckForm !== undefined && cachedCheckForm.expiresAt > Date.now()) {
    if (cachedCheckForm.expiresAt - Date.now() < SESSION_REFRESH_MARGIN_MS) {
      void refreshSessionAhead(env);
    }
    return cachedCheckForm;
  }

  if (!forceRefresh) {
    const shared = await readSharedSession();
    if (shared !== undefined) {
      cachedCheckForm = shared;
      return shared;
    }
  }

  pendingCheckForm ??= fetchCheckForm(env).finally(() => {
    pendingCheckForm = undefined;
  });

  const session = await pendingCheckForm;
  void writeSharedSession(session);
  return session;
}

/**
 * Refreshes the session in the background so the next request finds a fresh
 * one. Failures are ignored: the current session stays usable until it
 * really expires.
 */
async function refreshSessionAhead(env: Env): Promise<void> {
  if (pendingRefresh !== undefined) {
    return;
  }
  pendingRefresh = (async () => {
    try {
      const session = await fetchCheckForm(env);
      await writeSharedSession(session);
    } catch {
      // Keep the current session; the next request retries.
    }
  })().finally(() => {
    pendingRefresh = undefined;
  });
  void pendingRefresh;
}

function sharedCache(): Cache | undefined {
  return typeof caches !== "undefined" ? caches.default : undefined;
}

async function readSharedSession(): Promise<GwSession | undefined> {
  const cache = sharedCache();
  if (cache === undefined) {
    return undefined;
  }
  try {
    const hit = await cache.match(new Request(SHARED_SESSION_KEY));
    if (hit === undefined) {
      return undefined;
    }
    const payload = (await hit.json()) as SharedGwSession;
    if (typeof payload?.value !== "string" || payload.value === "") {
      return undefined;
    }
    if (typeof payload.expiresAt !== "number" || payload.expiresAt <= Date.now()) {
      return undefined;
    }

    sessionCookies.clear();
    for (const [name, value] of Object.entries(payload.cookies ?? {})) {
      sessionCookies.set(name, value);
    }

    return {
      value: payload.value,
      licenseToken: payload.licenseToken ?? null,
      offer: payload.offer,
      expiresAt: payload.expiresAt,
    };
  } catch {
    return undefined;
  }
}

async function writeSharedSession(session: GwSession): Promise<void> {
  const cache = sharedCache();
  if (cache === undefined) {
    return;
  }
  const payload: SharedGwSession = {
    value: session.value,
    licenseToken: session.licenseToken ?? null,
    offer: session.offer,
    cookies: Object.fromEntries(sessionCookies),
    expiresAt: session.expiresAt,
  };
  try {
    await cache.put(
      new Request(SHARED_SESSION_KEY),
      new Response(JSON.stringify(payload), {
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": `public, max-age=${SHARED_SESSION_TTL_SECONDS}`,
        },
      }),
    );
  } catch {
    // A cache failure must never fail the request.
  }
}

async function getCheckForm(env: Env, forceRefresh: boolean): Promise<string> {
  return (await getSession(env, forceRefresh)).value;
}

/**
 * The license token that `media.deezer.com/v1/get_url` needs to hand out a
 * playable stream URL. It comes from the gw-light session, so it is fetched
 * (and kept warm) together with it.
 */
export async function getLicenseToken(env: Env): Promise<string | null> {
  const session = await getSession(env, false);
  return session.licenseToken ?? null;
}

/**
 * Resolves a Deezer media token into a playable CDN stream URL via
 * media.deezer.com/v1/get_url. Returns null when the token has no license
 * context, the media endpoint rejects it, or the response carries no URL —
 * callers treat the result as a nullable streamUrl.
 *
 * `licenseTokenPromise` lets a caller start the session round trip in
 * parallel with its own upstream call and pass the result in here, so the
 * two do not add up.
 */
export async function resolveMediaUrl(
  env: Env,
  trackToken: string,
  licenseTokenPromise?: Promise<string | null>,
): Promise<string | null> {
  const licenseToken = await (licenseTokenPromise ?? getLicenseToken(env));
  if (!licenseToken) {
    return null;
  }

  const url = new URL(env.MEDIA_URL ?? DEFAULT_MEDIA_URL);

  const body = {
    license_token: licenseToken,
    media: [{ type: "FULL", formats: [{ cipher: "BF_CBC_STRIPE", format: "MP3_128" }] }],
    track_tokens: [trackToken],
  };

  try {
    const response = await fetch(url.toString(), {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!response.ok) {
      return null;
    }

    const parsed = await response.json() as { data?: Array<{ media?: Array<{ sources?: Array<{ url?: unknown }> }> }> } | null;
    const streamUrl = parsed?.data?.[0]?.media?.[0]?.sources?.[0]?.url;
    return typeof streamUrl === "string" ? streamUrl : null;
  } catch {
    return null;
  }
}

/** gw-light's `song.getLyrics` payload. */
export interface GwLyricsPayload {
  /** Plain lyrics text, newline separated. */
  LYRICS_TEXT?: string | null;
  LYRICS_COPYRIGHTS?: string | null;
  LYRICS_WRITERS?: string | null;
  /** Synchronized lyrics, either as a JSON string or as an array. */
  LYRICS_SYNC_JSON?: string | readonly unknown[] | null;
  LYRICS_ID?: string | number | null;
  /** Some payloads nest the lyrics body under `lyrics`. */
  lyrics?: {
    LYRICS_TEXT?: string | null;
    LYRICS_COPYRIGHTS?: string | null;
    LYRICS_WRITERS?: string | null;
    LYRICS_SYNC_JSON?: string | readonly unknown[] | null;
  } | null;
}

/** The lyrics of one track, normalized for the proxy's contract. */
export interface GwLyricsResult {
  text: string | null;
  copyrights: string | null;
  writers: string | null;
  syncJson: string | readonly unknown[] | null;
  lyricsId: string | null;
}

/**
 * Fetches the lyrics of a track from the legacy gw-light upstream.
 *
 * gw-light answers a lyrics lookup for a track it has no lyrics id for with
 * `DATA_ERROR: "No lyrics id for <track> and country <cc>"`. That message is
 * ambiguous: an account without the lyrics offer gets it for *every* track,
 * while an entitled account gets it for tracks that really have no lyrics.
 * The account's offer (from `deezer.getUserData`) tells the two apart, so
 * the refusal is reported as `403 lyrics_not_available` or
 * `404 lyrics_not_found` accordingly.
 */
export async function getGwLyrics(env: Env, trackId: string): Promise<GwLyricsResult> {
  const session = await getSession(env, false);
  let payload: GwLyricsPayload;

  try {
    payload = await gwCall<GwLyricsPayload>(env, "song.getLyrics", { SNG_ID: trackId });
  } catch (error) {
    if (error instanceof GwApiError && /no lyrics id/i.test(error.message)) {
      if (!offerGrantsLyrics(session.offer)) {
        throw new ApiError(403, "lyrics_not_available", {
          detail: `Lyrics content is not available with your offer (${session.offer.name}).`,
        });
      }
      throw new ApiError(404, "lyrics_not_found", {
        detail: "No lyrics are available for this track.",
      });
    }
    throw error;
  }

  const nested = payload.lyrics ?? undefined;
  const text =
    typeof payload.LYRICS_TEXT === "string"
      ? payload.LYRICS_TEXT
      : typeof nested?.LYRICS_TEXT === "string"
        ? nested.LYRICS_TEXT
        : null;

  return {
    text,
    copyrights: payload.LYRICS_COPYRIGHTS ?? nested?.LYRICS_COPYRIGHTS ?? null,
    writers: payload.LYRICS_WRITERS ?? nested?.LYRICS_WRITERS ?? null,
    syncJson: payload.LYRICS_SYNC_JSON ?? nested?.LYRICS_SYNC_JSON ?? null,
    lyricsId:
      payload.LYRICS_ID === undefined || payload.LYRICS_ID === null
        ? null
        : String(payload.LYRICS_ID),
  };
}

/**
 * Calls a gw-light.php method and returns its `results` payload.
 * A token-related error retries once with a fresh session token.
 */
export async function gwCall<T>(
  env: Env,
  method: string,
  params: Record<string, unknown> = {},
): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const token = await getCheckForm(env, attempt > 0);

    const url = new URL(env.GW_URL ?? DEFAULT_GW_URL);
    url.searchParams.set("method", method);
    url.searchParams.set("input", "3");
    url.searchParams.set("api_version", "1.0");
    url.searchParams.set("api_token", token);

    const envelope = await readEnvelope<T>(await gwFetch(env, url, params));

    if (hasErrors(envelope.error)) {
      if (attempt === 0 && isTokenError(envelope.error)) {
        continue;
      }
      throw new GwApiError(`gw-light ${method} failed: ${errorSummary(envelope.error)}`);
    }

    if (envelope.results === undefined) {
      throw new GwApiError(`gw-light ${method} returned no results.`);
    }

    return envelope.results;
  }

  throw new GwApiError("gw-light rejected the session token.");
}
