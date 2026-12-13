import type { RequestContext } from "../context";
import { pipeQuery } from "../deezer/client";
import {
  mapAlbum,
  mapArtist,
  mapArtistDetail,
  mapConnection,
  mapTrack,
  type AlbumNode,
  type ArtistNode,
  type Connection,
  type TrackNode,
} from "../deezer/mappers";
import { ARTIST_ALBUMS_QUERY, ARTIST_MIX_QUERY, ARTIST_QUERY, ARTIST_RELATED_QUERY, ARTIST_TOP_TRACKS_QUERY } from "../deezer/operations";
import { json, notFound } from "../http";
import { parseAfter, parseLimit, pathId } from "../params";

interface ArtistData {
  artist: ArtistNode | null;
}

interface ArtistTopTracksData {
  artist: { topTracks: Connection<TrackNode> | null } | null;
}

interface ArtistAlbumsData {
  artist: { albums: Connection<AlbumNode> } | null;
}

interface ArtistRelatedData {
  artist: { relatedArtist: Connection<ArtistNode> | null } | null;
}

interface ArtistMixData {
  artistMix: {
    tracks: ReadonlyArray<{ track?: TrackNode | null } | null>;
  };
}

export async function artistHandler({ env, params }: RequestContext): Promise<Response> {
  const artistId = pathId(params, "artistId");
  const data = await pipeQuery<ArtistData>(env, ARTIST_QUERY, { id: artistId });

  if (data.artist === null) {
    throw notFound("Artist", artistId);
  }

  return json({ data: mapArtistDetail(data.artist) });
}

export async function artistTopTracksHandler({
  env,
  params,
  url,
}: RequestContext): Promise<Response> {
  const artistId = pathId(params, "artistId");
  const limit = parseLimit(url);
  const after = parseAfter(url);

  const data = await pipeQuery<ArtistTopTracksData>(env, ARTIST_TOP_TRACKS_QUERY, {
    id: artistId,
    limit,
    after: after ?? null,
  });

  if (data.artist === null) {
    throw notFound("Artist", artistId);
  }

  return json(mapConnection(data.artist.topTracks, mapTrack));
}

export async function artistAlbumsHandler({
  env,
  params,
  url,
}: RequestContext): Promise<Response> {
  const artistId = pathId(params, "artistId");
  const limit = parseLimit(url);
  const after = parseAfter(url);

  const data = await pipeQuery<ArtistAlbumsData>(env, ARTIST_ALBUMS_QUERY, {
    id: artistId,
    limit,
    after: after ?? null,
  });

  if (data.artist === null) {
    throw notFound("Artist", artistId);
  }

  return json(mapConnection(data.artist.albums, mapAlbum));
}

export async function artistRelatedHandler({
  env,
  params,
  url,
}: RequestContext): Promise<Response> {
  const artistId = pathId(params, "artistId");
  const limit = parseLimit(url);
  const after = parseAfter(url);

  const data = await pipeQuery<ArtistRelatedData>(env, ARTIST_RELATED_QUERY, {
    id: artistId,
    limit,
    after: after ?? null,
  });

  if (data.artist === null) {
    throw notFound("Artist", artistId);
  }

  return json(mapConnection(data.artist.relatedArtist, mapArtist));
}

export async function artistMixHandler({ env, params, url }: RequestContext): Promise<Response> {
  const artistId = pathId(params, "artistId");
  const limit = parseLimit(url);

  const data = await pipeQuery<ArtistMixData>(env, ARTIST_MIX_QUERY, {
    id: artistId,
    limit,
  });

  const tracks = data.artistMix.tracks.flatMap((entry) =>
    entry?.track === null || entry?.track === undefined ? [] : [mapTrack(entry.track)],
  );

  return json({ data: tracks });
}
