import type { RequestContext } from "../context";
import type { SearchResult } from "../deezer/types";
import { badRequest, json, notFound } from "../http";
import { parseLimit, parseSearchTerm, pathId } from "../params";
import { publicGet, publicGetList } from "../public/client";
import {
  mapPublicAlbum,
  mapPublicAlbumDetail,
  mapPublicArtist,
  mapPublicArtistDetail,
  mapPublicGenre,
  mapPublicPlaylist,
  mapPublicPodcast,
  mapPublicPodcastEpisode,
  mapPublicTrack,
  mapPublicTrackDetail,
} from "../public/mappers";
import type {
  PublicAlbum,
  PublicArtistRef,
  PublicChartPlaylist,
  PublicChartTrack,
  PublicGenre,
  PublicPlaylist,
  PublicPodcast,
  PublicPodcastEpisode,
  PublicTrack,
} from "../public/types";

const DEFAULT_PUBLIC_LIMIT = 25;
const MAX_PUBLIC_LIMIT = 100;

/** The public API paginates by numeric index, unlike Pipe's opaque cursors. */
function parseIndex(url: URL): number {
  const raw = url.searchParams.get("index");
  if (raw === null) return 0;
  if (!/^\d+$/.test(raw)) {
    throw badRequest("'index' must be a non-negative integer.");
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 0) {
    throw badRequest("'index' must be a non-negative integer.");
  }
  return value;
}

interface PublicPageOptions {
  limit: number;
  index: number;
  /**
   * The chart endpoints report `total` as the size of the page they just
   * returned instead of the size of the whole chart, so they cannot be
   * paginated by total.
   */
  chart?: boolean;
}

/**
 * Builds the pagination block. The public API has no cursor: the next page
 * is addressed by its numeric offset, which is what `nextCursor` carries.
 */
function page(
  result: { data: readonly unknown[]; total: number | null; next: string | null },
  options: PublicPageOptions,
): { hasNextPage: boolean; nextCursor: string | null } {
  const { limit, index } = options;
  const hasNextFromUpstream = typeof result.next === "string" && result.next !== "";
  const hasNext =
    hasNextFromUpstream ||
    (options.chart === true
      ? result.data.length >= limit
      : result.total !== null && index + result.data.length < result.total);

  return {
    hasNextPage: hasNext,
    nextCursor: hasNext ? String(index + limit) : null,
  };
}

export async function publicSearchHandler({ env, url }: RequestContext): Promise<Response> {
  const term = parseSearchTerm(url);
  const limit = parseLimit(url, { defaultValue: DEFAULT_PUBLIC_LIMIT, max: MAX_PUBLIC_LIMIT });
  const index = parseIndex(url);

  const payload: SearchResult = {};

  if (term.kind === "isrc") {
    // The public API is the only upstream with an ISRC index: it resolves an
    // ISRC through `/track/isrc:<isrc>`.
    const track = await publicGet<PublicTrack>(env, `/track/isrc:${term.value}`);
    const mapped = mapPublicTrack(track);
    if (mapped !== null) {
      payload.tracks = [mapped];
    }
    return json({
      data: payload,
      page: { hasNextPage: false, nextCursor: null },
    });
  }

  const list = await publicGetList<PublicTrack>(env, "/search", {
    q: term.value,
    limit,
    index,
  });

  for (const item of list.data) {
    switch (item.type) {
      case "track": {
        const track = mapPublicTrack(item);
        if (track !== null) (payload.tracks ??= []).push(track);
        break;
      }
      case "album": {
        const album = mapPublicAlbum(item as unknown as PublicAlbum);
        if (album !== null) (payload.albums ??= []).push(album);
        break;
      }
      case "artist": {
        const artist = mapPublicArtist(item as unknown as PublicArtistRef);
        if (artist !== null) (payload.artists ??= []).push(artist);
        break;
      }
      case "playlist": {
        const playlist = mapPublicPlaylist(item as unknown as PublicPlaylist);
        if (playlist !== null) (payload.playlists ??= []).push(playlist);
        break;
      }
      case "podcast": {
        const podcast = mapPublicPodcast(item as unknown as PublicPodcast);
        if (podcast !== null) (payload.podcasts ??= []).push(podcast);
        break;
      }
      default:
        break;
    }
  }

  return json({ data: payload, page: page(list, { limit, index }) });
}

export async function publicTrackHandler({ env, params }: RequestContext): Promise<Response> {
  const trackId = pathId(params, "trackId");
  const track = await publicGet<PublicTrack>(env, `/track/${encodeURIComponent(trackId)}`);
  const detail = mapPublicTrackDetail(track);
  if (detail === null) {
    throw notFound("Track", trackId);
  }
  return json({ data: detail });
}

export async function publicAlbumHandler({ env, params }: RequestContext): Promise<Response> {
  const albumId = pathId(params, "albumId");
  const album = await publicGet<PublicAlbum>(env, `/album/${encodeURIComponent(albumId)}`);
  const detail = mapPublicAlbumDetail(album);
  if (detail === null) {
    throw notFound("Album", albumId);
  }
  return json({ data: detail });
}

export async function publicAlbumTracksHandler({
  env,
  params,
  url,
}: RequestContext): Promise<Response> {
  const albumId = pathId(params, "albumId");
  const limit = parseLimit(url, { defaultValue: DEFAULT_PUBLIC_LIMIT, max: MAX_PUBLIC_LIMIT });
  const index = parseIndex(url);

  const list = await publicGetList<PublicTrack>(
    env,
    `/album/${encodeURIComponent(albumId)}/tracks`,
    { limit, index },
  );

  const data = list.data
    .map((item) => mapPublicTrack(item))
    .filter((track): track is NonNullable<typeof track> => track !== null);

  return json({ data, page: page(list, { limit, index }) });
}

export async function publicArtistHandler({ env, params }: RequestContext): Promise<Response> {
  const artistId = pathId(params, "artistId");
  const artist = await publicGet<PublicArtistRef>(env, `/artist/${encodeURIComponent(artistId)}`);
  const detail = mapPublicArtistDetail(artist);
  if (detail === null) {
    throw notFound("Artist", artistId);
  }
  return json({ data: detail });
}

export async function publicArtistAlbumsHandler({
  env,
  params,
  url,
}: RequestContext): Promise<Response> {
  const artistId = pathId(params, "artistId");
  const limit = parseLimit(url, { defaultValue: DEFAULT_PUBLIC_LIMIT, max: MAX_PUBLIC_LIMIT });
  const index = parseIndex(url);

  const list = await publicGetList<PublicAlbum>(
    env,
    `/artist/${encodeURIComponent(artistId)}/albums`,
    { limit, index },
  );

  const data = list.data
    .map((item) => mapPublicAlbum(item))
    .filter((album): album is NonNullable<typeof album> => album !== null);

  return json({ data, page: page(list, { limit, index }) });
}

export async function publicArtistTopTracksHandler({
  env,
  params,
  url,
}: RequestContext): Promise<Response> {
  const artistId = pathId(params, "artistId");
  const limit = parseLimit(url, { defaultValue: DEFAULT_PUBLIC_LIMIT, max: MAX_PUBLIC_LIMIT });
  const index = parseIndex(url);

  const list = await publicGetList<PublicTrack>(
    env,
    `/artist/${encodeURIComponent(artistId)}/top`,
    { limit, index },
  );

  const data = list.data
    .map((item) => mapPublicTrack(item))
    .filter((track): track is NonNullable<typeof track> => track !== null);

  return json({ data, page: page(list, { limit, index }) });
}

export async function publicArtistRelatedHandler({
  env,
  params,
  url,
}: RequestContext): Promise<Response> {
  const artistId = pathId(params, "artistId");
  const limit = parseLimit(url, { defaultValue: DEFAULT_PUBLIC_LIMIT, max: MAX_PUBLIC_LIMIT });
  const index = parseIndex(url);

  const list = await publicGetList<PublicArtistRef>(
    env,
    `/artist/${encodeURIComponent(artistId)}/related`,
    { limit, index },
  );

  const data = list.data
    .map((item) => mapPublicArtist(item))
    .filter((artist): artist is NonNullable<typeof artist> => artist !== null);

  return json({ data, page: page(list, { limit, index }) });
}

export async function publicArtistRadioHandler({
  env,
  params,
  url,
}: RequestContext): Promise<Response> {
  const artistId = pathId(params, "artistId");
  const limit = parseLimit(url, { defaultValue: DEFAULT_PUBLIC_LIMIT, max: MAX_PUBLIC_LIMIT });

  const list = await publicGetList<PublicTrack>(
    env,
    `/artist/${encodeURIComponent(artistId)}/radio`,
    { limit },
  );

  const data = list.data
    .map((item) => mapPublicTrack(item))
    .filter((track): track is NonNullable<typeof track> => track !== null);

  // The radio selection is a single, unpaged list.
  return json({ data, page: { hasNextPage: false, nextCursor: null } });
}

export async function publicPlaylistHandler({ env, params }: RequestContext): Promise<Response> {
  const playlistId = pathId(params, "playlistId");
  const playlist = await publicGet<PublicPlaylist>(env, `/playlist/${encodeURIComponent(playlistId)}`);
  const detail = mapPublicPlaylist(playlist);
  if (detail === null) {
    throw notFound("Playlist", playlistId);
  }
  return json({ data: detail });
}

export async function publicPlaylistTracksHandler({
  env,
  params,
  url,
}: RequestContext): Promise<Response> {
  const playlistId = pathId(params, "playlistId");
  const limit = parseLimit(url, { defaultValue: DEFAULT_PUBLIC_LIMIT, max: MAX_PUBLIC_LIMIT });
  const index = parseIndex(url);

  const list = await publicGetList<PublicTrack>(
    env,
    `/playlist/${encodeURIComponent(playlistId)}/tracks`,
    { limit, index },
  );

  const data = list.data
    .map((item) => mapPublicTrack(item))
    .filter((track): track is NonNullable<typeof track> => track !== null);

  return json({ data, page: page(list, { limit, index }) });
}

export async function publicGenreHandler({ env, params }: RequestContext): Promise<Response> {
  const genreId = pathId(params, "genreId");
  const genre = await publicGet<PublicGenre>(env, `/genre/${encodeURIComponent(genreId)}`);
  const detail = mapPublicGenre(genre);
  if (detail === null) {
    throw notFound("Genre", genreId);
  }
  return json({ data: detail });
}

export async function publicChartTracksHandler({ env, url }: RequestContext): Promise<Response> {
  const limit = parseLimit(url, { defaultValue: DEFAULT_PUBLIC_LIMIT, max: MAX_PUBLIC_LIMIT });
  const index = parseIndex(url);

  const list = await publicGetList<PublicChartTrack>(env, "/chart/0/tracks", { limit, index });

  const data = list.data
    .map((item) => {
      const track = mapPublicTrack(item);
      return track === null ? null : { position: item.position ?? null, item: track };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  return json({ data, page: page(list, { limit, index, chart: true }) });
}

export async function publicChartPlaylistsHandler({ env, url }: RequestContext): Promise<Response> {
  const limit = parseLimit(url, { defaultValue: DEFAULT_PUBLIC_LIMIT, max: MAX_PUBLIC_LIMIT });
  const index = parseIndex(url);

  const list = await publicGetList<PublicChartPlaylist>(env, "/chart/0/playlists", { limit, index });

  const data = list.data
    .map((item) => mapPublicPlaylist(item))
    .filter((playlist): playlist is NonNullable<typeof playlist> => playlist !== null);

  return json({ data, page: page(list, { limit, index, chart: true }) });
}

export async function publicPodcastHandler({ env, params }: RequestContext): Promise<Response> {
  const podcastId = pathId(params, "podcastId");
  const podcast = await publicGet<PublicPodcast>(env, `/podcast/${encodeURIComponent(podcastId)}`);
  const detail = mapPublicPodcast(podcast);
  if (detail === null) {
    throw notFound("Podcast", podcastId);
  }
  return json({ data: detail });
}

export async function publicPodcastEpisodesHandler({
  env,
  params,
  url,
}: RequestContext): Promise<Response> {
  const podcastId = pathId(params, "podcastId");
  const limit = parseLimit(url, { defaultValue: DEFAULT_PUBLIC_LIMIT, max: MAX_PUBLIC_LIMIT });
  const index = parseIndex(url);

  const list = await publicGetList<PublicPodcastEpisode>(
    env,
    `/podcast/${encodeURIComponent(podcastId)}/episodes`,
    { limit, index },
  );

  const data = list.data
    .map((item) => mapPublicPodcastEpisode(item))
    .filter((episode): episode is NonNullable<typeof episode> => episode !== null);

  return json({ data, page: page(list, { limit, index }) });
}

export async function publicEditorialHandler({ env, params }: RequestContext): Promise<Response> {
  const editorialId = pathId(params, "editorialId");
  const editorial = await publicGet<PublicGenre>(env, `/editorial/${encodeURIComponent(editorialId)}`);
  const detail = mapPublicGenre(editorial);
  if (detail === null) {
    throw notFound("Editorial", editorialId);
  }
  return json({ data: detail });
}
