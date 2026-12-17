import type { RequestContext } from "../context";
import type { ListResponse } from "../deezer/types";
import { gwCall } from "../gw/client";
import {
  mapGwAlbum,
  mapGwAlbumDetail,
  mapGwArtist,
  mapGwArtistDetail,
  mapGwEpisode,
  mapGwGenre,
  mapGwLivestream,
  mapGwPlaylist,
  mapGwPodcast,
  mapGwTrackDetail,
  mapGwTracks,
  type GwAlbumNode,
  type GwArtistNode,
  type GwEpisodeNode,
  type GwGenreNode,
  type GwLivestreamNode,
  type GwPlaylistNode,
  type GwShowNode,
  type GwTrackNode,
} from "../gw/mappers";
import type { GwSearchResult } from "../gw/types";
import { ApiError, badRequest, json, notFound } from "../http";
import { parseAfter, parseLimit, parseSearchTerm, parseSearchType, pathId } from "../params";
import { resolveMediaUrl } from "../gw/client";

interface GwSongList {
  data?: GwTrackNode[] | null;
  total?: number | null;
  count?: number | null;
}

interface GwPageSearch {
  ARTIST?: { data?: GwArtistNode[] | null } | null;
  ALBUM?: { data?: GwAlbumNode[] | null } | null;
  TRACK?: { data?: GwTrackNode[] | null } | null;
  PLAYLIST?: { data?: GwPlaylistNode[] | null } | null;
  SHOW?: { data?: GwShowNode[] | null } | null;
  EPISODE?: { data?: GwEpisodeNode[] | null } | null;
  LIVESTREAM?: { data?: GwLivestreamNode[] | null } | null;
}

interface GwPageAlbum {
  DATA?: GwAlbumNode | null;
}

interface GwPageArtist {
  DATA?: GwArtistNode | null;
  BIO?: { BIO?: string | null } | null;
  TOP?: { data?: GwTrackNode[] | null } | null;
  ALBUMS?: { data?: GwAlbumNode[] | null } | null;
  RELATED_ARTISTS?: { data?: GwArtistNode[] | null } | null;
}

interface GwPagePlaylist {
  DATA?: GwPlaylistNode | null;
  SONGS?: GwSongList | null;
}

function pageParams(url: URL): { limit: number; offset: number } {
  const limit = parseLimit(url);
  const after = parseAfter(url);

  let offset = 0;
  if (after !== undefined) {
    if (!/^\d+$/.test(after)) {
      throw badRequest("'after' must be a numeric offset for gw-light endpoints.");
    }
    offset = Number(after);
  }

  return { limit, offset };
}

function pageFromTotal<T>(data: T[], total: number, offset: number): ListResponse<T> {
  const nextOffset = offset + data.length;
  const hasNextPage = data.length > 0 && nextOffset < total;
  return {
    data,
    page: { hasNextPage, nextCursor: hasNextPage ? String(nextOffset) : null },
  };
}

function pageFromArray<T>(items: readonly T[], url: URL): ListResponse<T> {
  const { limit, offset } = pageParams(url);
  const data = items.slice(offset, offset + limit);
  const nextOffset = offset + data.length;
  const hasNextPage = nextOffset < items.length;
  return {
    data,
    page: { hasNextPage, nextCursor: hasNextPage ? String(nextOffset) : null },
  };
}

export async function gwSearchHandler({ env, url }: RequestContext): Promise<Response> {
  const term = parseSearchTerm(url);
  const type = parseSearchType(url);
  const limit = parseLimit(url, { defaultValue: 20 });

  if (term.kind === "isrc") {
    // gw-light's search index has no ISRC entries, so an ISRC lookup would
    // come back empty instead of the matching track.
    throw new ApiError(400, "isrc_search_unsupported", {
      detail:
        "The /v1 upstream has no ISRC index. Use /public/search?i= for ISRC lookups.",
    });
  }

  const page = await gwCall<GwPageSearch>(env, "deezer.pageSearch", {
    QUERY: term.value,
    LANG: "en",
    NB: limit,
    INDEX: 0,
  });

  const payload: GwSearchResult = {};

  if (type === "all" || type === "track") {
    payload.tracks = mapGwTracks(page.TRACK?.data).slice(0, limit);
  }
  if (type === "all" || type === "album") {
    payload.albums = (page.ALBUM?.data ?? [])
      .flatMap((node) => {
        const album = mapGwAlbum(node);
        return album === null ? [] : [album];
      })
      .slice(0, limit);
  }
  if (type === "all" || type === "artist") {
    payload.artists = (page.ARTIST?.data ?? [])
      .flatMap((node) => {
        const artist = mapGwArtist(node);
        return artist === null ? [] : [artist];
      })
      .slice(0, limit);
  }
  if (type === "all" || type === "playlist") {
    payload.playlists = (page.PLAYLIST?.data ?? [])
      .flatMap((node) => {
        const playlist = mapGwPlaylist(node);
        return playlist === null ? [] : [playlist];
      })
      .slice(0, limit);
  }
  if (type === "all" || type === "podcast") {
    payload.podcasts = (page.SHOW?.data ?? [])
      .flatMap((node) => {
        const podcast = mapGwPodcast(node);
        return podcast === null ? [] : [podcast];
      })
      .slice(0, limit);
  }
  if (type === "all" || type === "episode") {
    payload.episodes = (page.EPISODE?.data ?? [])
      .flatMap((node) => {
        const episode = mapGwEpisode(node);
        return episode === null ? [] : [episode];
      })
      .slice(0, limit);
  }
  if (type === "all" || type === "livestream") {
    payload.livestreams = (page.LIVESTREAM?.data ?? [])
      .flatMap((node) => {
        const livestream = mapGwLivestream(node);
        return livestream === null ? [] : [livestream];
      })
      .slice(0, limit);
  }

  return json({ data: payload });
}

export async function gwTrackHandler({ env, params }: RequestContext): Promise<Response> {
  const trackId = pathId(params, "trackId");
  const node = await gwCall<GwTrackNode>(env, "song.getData", { SNG_ID: trackId });
  const track = mapGwTrackDetail(node);

  if (track === null) {
    throw notFound("Track", trackId);
  }

  // gw-light has no BPM field, so /v1/ reports bpm: null rather than
  // borrowing it from another upstream: the namespaces stay separate.
  const streamUrl = track.mediaToken ? await resolveMediaUrl(env, track.mediaToken) : null;

  return json({ data: { ...track, streamUrl: streamUrl ?? null } });
}

export async function gwAlbumHandler({ env, params }: RequestContext): Promise<Response> {
  const albumId = pathId(params, "albumId");
  const page = await gwCall<GwPageAlbum>(env, "deezer.pageAlbum", {
    ALB_ID: albumId,
    NB: 1,
    INDEX: 0,
    LANG: "en",
  });
  const album = page.DATA === null || page.DATA === undefined ? null : mapGwAlbumDetail(page.DATA);

  if (album === null) {
    throw notFound("Album", albumId);
  }

  return json({ data: album });
}

export async function gwAlbumTracksHandler({
  env,
  params,
  url,
}: RequestContext): Promise<Response> {
  const albumId = pathId(params, "albumId");
  const { limit, offset } = pageParams(url);

  const list = await gwCall<GwSongList>(env, "song.getListByAlbum", {
    ALB_ID: albumId,
    NB: limit,
    INDEX: offset,
  });

  const total = list.total ?? list.count ?? 0;
  return json(pageFromTotal(mapGwTracks(list.data), total, offset));
}

export async function gwArtistHandler({ env, params }: RequestContext): Promise<Response> {
  const artistId = pathId(params, "artistId");
  const page = await gwCall<GwPageArtist>(env, "deezer.pageArtist", {
    ART_ID: artistId,
    NB: 1,
    INDEX: 0,
    LANG: "en",
  });
  const artist =
    page.DATA === null || page.DATA === undefined
      ? null
      : mapGwArtistDetail(page.DATA, page.BIO?.BIO);

  if (artist === null) {
    throw notFound("Artist", artistId);
  }

  return json({ data: artist });
}

export async function gwArtistTopTracksHandler({
  env,
  params,
  url,
}: RequestContext): Promise<Response> {
  const artistId = pathId(params, "artistId");
  const page = await gwCall<GwPageArtist>(env, "deezer.pageArtist", {
    ART_ID: artistId,
    NB: 25,
    INDEX: 0,
    LANG: "en",
  });

  if (page.DATA === null || page.DATA === undefined) {
    throw notFound("Artist", artistId);
  }

  return json(pageFromArray(mapGwTracks(page.TOP?.data), url));
}

export async function gwArtistAlbumsHandler({
  env,
  params,
  url,
}: RequestContext): Promise<Response> {
  const artistId = pathId(params, "artistId");
  const page = await gwCall<GwPageArtist>(env, "deezer.pageArtist", {
    ART_ID: artistId,
    NB: 25,
    INDEX: 0,
    LANG: "en",
  });

  if (page.DATA === null || page.DATA === undefined) {
    throw notFound("Artist", artistId);
  }

  const albums = (page.ALBUMS?.data ?? []).flatMap((node) => {
    const album = mapGwAlbum(node);
    return album === null ? [] : [album];
  });

  return json(pageFromArray(albums, url));
}

export async function gwRelatedArtistsHandler({
  env,
  params,
  url,
}: RequestContext): Promise<Response> {
  const artistId = pathId(params, "artistId");
  const page = await gwCall<GwPageArtist>(env, "deezer.pageArtist", {
    ART_ID: artistId,
    NB: 25,
    INDEX: 0,
    LANG: "en",
  });

  if (page.DATA === null || page.DATA === undefined) {
    throw notFound("Artist", artistId);
  }

  const artists = (page.RELATED_ARTISTS?.data ?? []).flatMap((node) => {
    const artist = mapGwArtist(node);
    return artist === null ? [] : [artist];
  });

  return json(pageFromArray(artists, url));
}

export async function gwGenreHandler({ env, params }: RequestContext): Promise<Response> {
  const genreId = pathId(params, "genreId");
  const node = await gwCall<GwGenreNode>(env, "genre.getData", { GENRE_ID: genreId });

  const genre = mapGwGenre(node);
  if (genre === null) {
    throw notFound("Genre", genreId);
  }

  return json({ data: genre });
}

export async function gwPlaylistHandler({ env, params }: RequestContext): Promise<Response> {
  const playlistId = pathId(params, "playlistId");
  const page = await gwCall<GwPagePlaylist>(env, "deezer.pagePlaylist", {
    PLAYLIST_ID: playlistId,
    NB: 1,
    INDEX: 0,
  });
  const playlist =
    page.DATA === null || page.DATA === undefined ? null : mapGwPlaylist(page.DATA);

  if (playlist === null) {
    throw notFound("Playlist", playlistId);
  }

  return json({ data: playlist });
}

export async function gwPlaylistTracksHandler({
  env,
  params,
  url,
}: RequestContext): Promise<Response> {
  const playlistId = pathId(params, "playlistId");
  const { limit, offset } = pageParams(url);

  const page = await gwCall<GwPagePlaylist>(env, "deezer.pagePlaylist", {
    PLAYLIST_ID: playlistId,
    NB: limit,
    INDEX: offset,
  });

  if (page.DATA === null || page.DATA === undefined) {
    throw notFound("Playlist", playlistId);
  }

  const total = page.SONGS?.total ?? page.SONGS?.count ?? 0;
  return json(pageFromTotal(mapGwTracks(page.SONGS?.data), total, offset));
}
