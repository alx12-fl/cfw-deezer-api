import type { RequestContext } from "../context";
import { pipeQuery } from "../deezer/client";
import { DeezerError, DeezerHttpError } from "../deezer/errors";
import { mapConnection, mapTrack, mapTrackDetail, type Connection, type TrackNode } from "../deezer/mappers";
import { TRACK_QUERY, TRACK_RELATED_QUERY } from "../deezer/operations";
import type { Env } from "../env";
import { gwCall, getLicenseToken, resolveMediaUrl } from "../gw/client";
import { mapGwTrackDetail, type GwTrackNode } from "../gw/mappers";
import { ApiError, json, notFound } from "../http";
import { parseAfter, parseLimit, pathId } from "../params";

interface TrackData {
  track: TrackNode | null;
}

interface TrackRelatedData {
  track: { relatedTracks: Connection<TrackNode> } | null;
}

export async function trackHandler({ env, params }: RequestContext): Promise<Response> {
  const trackId = pathId(params, "trackId");
  // The stream URL needs the gw-light license token, the metadata needs the
  // Pipe JWT: both round trips are independent, so they run in parallel
  // instead of adding up.
  const licenseToken = getLicenseToken(env).catch(() => null);
  const data = await pipeQuery<TrackData>(env, TRACK_QUERY, { id: trackId });

  if (data.track === null) {
    throw notFound("Track", trackId);
  }

  const detail = mapTrackDetail(data.track);
  const streamUrl = detail.mediaToken
    ? await resolveMediaUrl(env, detail.mediaToken, licenseToken)
    : null;

  return json({ data: { ...detail, streamUrl: streamUrl ?? null } });
}

const STREAM_URL_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHED_STREAM_URLS = 64;
const streamUrlCache = new Map<string, { url: string; expiresAt: number }>();

/**
 * After the v2 (Pipe) source is rate limited, skip it for a short while so
 * subsequent /streamz/ requests go straight to the v1 (gw-light) source
 * instead of paying a failed upstream call first.
 */
const V2_BACKOFF_MS = 60_000;
let v2BackoffUntil = 0;

/** Clears the resolved-stream-URL cache and the v2 backoff. Exposed for tests. */
export function resetStreamUrlCacheForTests(): void {
  streamUrlCache.clear();
  v2BackoffUntil = 0;
}

/** v2 media-token source: Pipe GraphQL track query (pipe.deezer.com). */
async function pipeMediaToken(env: Env, trackId: string): Promise<string | null> {
  const data = await pipeQuery<TrackData>(env, TRACK_QUERY, { id: trackId });
  if (data.track === null) return null;
  return mapTrackDetail(data.track).mediaToken;
}

/** v1 media-token source: gw-light song.getData (www.deezer.com). */
async function gwMediaToken(env: Env, trackId: string): Promise<string | null> {
  const node = await gwCall<GwTrackNode>(env, "song.getData", { SNG_ID: trackId });
  if (node === null || node === undefined) return null;
  return mapGwTrackDetail(node)?.mediaToken ?? null;
}

function isRateLimited(error: unknown): boolean {
  if (error instanceof DeezerHttpError) return error.status === 429;
  if (error instanceof Error) return /rate.?limit|too many requests/i.test(error.message);
  return false;
}

/**
 * Resolves the signed Deezer CDN URL for a track, or throws 404.
 *
 * The media token is looked up on the v2 (Pipe GraphQL) upstream first and
 * falls back to the v1 (gw-light song.getData) upstream when v2 is
 * unavailable or rate limited — the two upstreams rate limit independently,
 * so the fallback keeps /streamz/ serving audio during v2 throttling.
 *
 * Cached per isolate (10 min; signed URLs outlive this by hours) because
 * /streamz/ span requests would otherwise re-run the token lookup + media
 * get_url round-trips for every 512KB span. Exposed for tests via
 * resetStreamUrlCacheForTests.
 */
export async function resolveTrackStreamUrl(
  env: RequestContext["env"],
  trackId: string,
): Promise<string> {
  const cached = streamUrlCache.get(trackId);
  if (cached !== undefined && cached.expiresAt > Date.now()) {
    streamUrlCache.delete(trackId);
    streamUrlCache.set(trackId, cached); // LRU refresh
    return cached.url;
  }

  try {
    const v2Available = Date.now() >= v2BackoffUntil;
    const sources: Array<{ resolve: (env: Env, id: string) => Promise<string | null>; isV2: boolean }> =
      v2Available
        ? [
            { resolve: pipeMediaToken, isV2: true },
            { resolve: gwMediaToken, isV2: false },
          ]
        : [{ resolve: gwMediaToken, isV2: false }];

    let firstError: unknown;
    let tokenFound = false;

    for (const source of sources) {
      let token: string | null;
      try {
        token = await source.resolve(env, trackId);
      } catch (error) {
        if (source.isV2 && isRateLimited(error)) {
          v2BackoffUntil = Date.now() + V2_BACKOFF_MS;
        }
        firstError ??= error;
        continue;
      }

      if (token === null) continue;
      tokenFound = true;

      let url: string | null;
      try {
        url = await resolveMediaUrl(env, token);
      } catch (error) {
        firstError ??= error;
        continue;
      }
      if (url === null) continue;

      streamUrlCache.set(trackId, { url, expiresAt: Date.now() + STREAM_URL_CACHE_TTL_MS });
      while (streamUrlCache.size > MAX_CACHED_STREAM_URLS) {
        streamUrlCache.delete(streamUrlCache.keys().next().value!);
      }
      return url;
    }

    // A token was found but no playable URL came back: the media endpoint
    // failed, which is an upstream problem rather than a missing track.
    if (tokenFound) {
      throw new ApiError(502, "upstream_error", {
        detail: "Deezer's media endpoint did not return a playable URL.",
      });
    }
    if (firstError !== undefined) {
      throw firstError;
    }
    throw notFound("Track", trackId);
  } catch (error) {
    // Typed upstream errors (incl. GwApiError via DeezerError) and ApiErrors
    // keep their mapped status; anything else is an unexpected upstream
    // payload shape and must not leak out as a raw 500 on /streamz/.
    if (error instanceof ApiError || error instanceof DeezerError) {
      throw error;
    }
    const wrapped = new ApiError(502, "upstream_error", {
      detail: "Deezer returned an unusable track stream response.",
    });
    (wrapped as { cause?: unknown }).cause = error;
    throw wrapped;
  }
}

export async function trackRelatedHandler({
  env,
  params,
  url,
}: RequestContext): Promise<Response> {
  const trackId = pathId(params, "trackId");
  const limit = parseLimit(url);
  const after = parseAfter(url);

  const data = await pipeQuery<TrackRelatedData>(env, TRACK_RELATED_QUERY, {
    id: trackId,
    limit,
    after: after ?? null,
  });

  if (data.track === null) {
    throw notFound("Track", trackId);
  }

  return json(mapConnection(data.track.relatedTracks, mapTrack));
}
