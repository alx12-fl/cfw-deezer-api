import type { RequestContext } from "../context";
import { pipeQuery } from "../deezer/client";
import { DeezerError } from "../deezer/errors";
import { mapConnection, mapTrack, mapTrackDetail, type Connection, type TrackNode } from "../deezer/mappers";
import { TRACK_QUERY, TRACK_RELATED_QUERY } from "../deezer/operations";
import { ApiError, json, notFound } from "../http";
import { parseAfter, parseLimit, pathId } from "../params";
import { resolveMediaUrl } from "../gw/client";

interface TrackData {
  track: TrackNode | null;
}

interface TrackRelatedData {
  track: { relatedTracks: Connection<TrackNode> } | null;
}

export async function trackHandler({ env, params }: RequestContext): Promise<Response> {
  const trackId = pathId(params, "trackId");
  const data = await pipeQuery<TrackData>(env, TRACK_QUERY, { id: trackId });

  if (data.track === null) {
    throw notFound("Track", trackId);
  }

  const detail = mapTrackDetail(data.track);
  const streamUrl = detail.mediaToken ? await resolveMediaUrl(env, detail.mediaToken) : null;

  return json({ data: { ...detail, streamUrl: streamUrl ?? null } });
}

const STREAM_URL_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHED_STREAM_URLS = 64;
const streamUrlCache = new Map<string, { url: string; expiresAt: number }>();

/** Clears the resolved-stream-URL cache. Exposed for tests. */
export function resetStreamUrlCacheForTests(): void {
  streamUrlCache.clear();
}

/**
 * Resolves the signed Deezer CDN URL for a track, or throws 404.
 * Cached per isolate (10 min; signed URLs outlive this by hours) because
 * /streamz/ span requests would otherwise re-run the Pipe query + media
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
    const data = await pipeQuery<TrackData>(env, TRACK_QUERY, { id: trackId });
    if (data.track === null) {
      throw notFound("Track", trackId);
    }
    const detail = mapTrackDetail(data.track);
    const streamUrl = detail.mediaToken ? await resolveMediaUrl(env, detail.mediaToken) : null;
    if (streamUrl === null) {
      throw notFound("Track stream", trackId);
    }

    streamUrlCache.set(trackId, { url: streamUrl, expiresAt: Date.now() + STREAM_URL_CACHE_TTL_MS });
    while (streamUrlCache.size > MAX_CACHED_STREAM_URLS) {
      streamUrlCache.delete(streamUrlCache.keys().next().value!);
    }
    return streamUrl;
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
