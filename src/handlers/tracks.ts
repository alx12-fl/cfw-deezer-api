import type { RequestContext } from "../context";
import { pipeQuery } from "../deezer/client";
import { mapConnection, mapTrack, mapTrackDetail, type Connection, type TrackNode } from "../deezer/mappers";
import { TRACK_QUERY, TRACK_RELATED_QUERY } from "../deezer/operations";
import { json, notFound } from "../http";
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

/** Resolves the signed Deezer CDN URL for a track, or throws 404. */
export async function resolveTrackStreamUrl(
  env: RequestContext["env"],
  trackId: string,
): Promise<string> {
  const data = await pipeQuery<TrackData>(env, TRACK_QUERY, { id: trackId });
  if (data.track === null) {
    throw notFound("Track", trackId);
  }
  const detail = mapTrackDetail(data.track);
  const streamUrl = detail.mediaToken ? await resolveMediaUrl(env, detail.mediaToken) : null;
  if (streamUrl === null) {
    throw notFound("Track stream", trackId);
  }
  return streamUrl;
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
