import type { RequestContext } from "../context";
import { pipeQuery } from "../deezer/client";
import {
  mapConnection,
  mapPlaylist,
  mapTrack,
  type Connection,
  type PlaylistNode,
  type TrackNode,
} from "../deezer/mappers";
import { PLAYLIST_QUERY, PLAYLIST_TRACKS_QUERY } from "../deezer/operations";
import { json, notFound } from "../http";
import { parseAfter, parseLimit, pathId } from "../params";

interface PlaylistData {
  playlist: PlaylistNode | null;
}

interface PlaylistTracksData {
  playlist: { tracks: Connection<TrackNode> } | null;
}

export async function playlistHandler({ env, params }: RequestContext): Promise<Response> {
  const playlistId = pathId(params, "playlistId");
  const data = await pipeQuery<PlaylistData>(env, PLAYLIST_QUERY, { id: playlistId });

  if (data.playlist === null) {
    throw notFound("Playlist", playlistId);
  }

  return json({ data: mapPlaylist(data.playlist) });
}

export async function playlistTracksHandler({
  env,
  params,
  url,
}: RequestContext): Promise<Response> {
  const playlistId = pathId(params, "playlistId");
  const limit = parseLimit(url);
  const after = parseAfter(url);

  const data = await pipeQuery<PlaylistTracksData>(env, PLAYLIST_TRACKS_QUERY, {
    id: playlistId,
    limit,
    after: after ?? null,
  });

  if (data.playlist === null) {
    throw notFound("Playlist", playlistId);
  }

  return json(mapConnection(data.playlist.tracks, mapTrack));
}
