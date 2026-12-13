import type { RequestContext } from "../context";
import { pipeQuery } from "../deezer/client";
import {
  mapAlbumDetail,
  mapConnection,
  mapTrack,
  type AlbumNode,
  type Connection,
  type TrackNode,
} from "../deezer/mappers";
import { ALBUM_QUERY, ALBUM_TRACKS_QUERY } from "../deezer/operations";
import { json, notFound } from "../http";
import { parseAfter, parseLimit, pathId } from "../params";

interface AlbumData {
  album: AlbumNode | null;
}

interface AlbumTracksData {
  album: { tracks: Connection<TrackNode> } | null;
}

export async function albumHandler({ env, params }: RequestContext): Promise<Response> {
  const albumId = pathId(params, "albumId");
  const data = await pipeQuery<AlbumData>(env, ALBUM_QUERY, { id: albumId });

  if (data.album === null) {
    throw notFound("Album", albumId);
  }

  return json({ data: mapAlbumDetail(data.album) });
}

export async function albumTracksHandler({ env, params, url }: RequestContext): Promise<Response> {
  const albumId = pathId(params, "albumId");
  const limit = parseLimit(url);
  const after = parseAfter(url);

  const data = await pipeQuery<AlbumTracksData>(env, ALBUM_TRACKS_QUERY, {
    id: albumId,
    limit,
    after: after ?? null,
  });

  if (data.album === null) {
    throw notFound("Album", albumId);
  }

  return json(mapConnection(data.album.tracks, mapTrack));
}
