import type { RequestContext } from "../context";
import { pipeQuery } from "../deezer/client";
import {
  mapAlbum,
  mapArtist,
  mapConnection,
  mapLivestream,
  mapPlaylist,
  mapPodcast,
  mapPodcastEpisode,
  mapTrack,
  type AlbumNode,
  type ArtistNode,
  type Connection,
  type LivestreamNode,
  type PlaylistNode,
  type PodcastEpisodeNode,
  type PodcastNode,
  type TrackNode,
} from "../deezer/mappers";
import { searchQuery, type SearchSection } from "../deezer/operations";
import type { SearchResult } from "../deezer/types";
import { ApiError, json } from "../http";
import { parseLimit, parseSearchTerm, parseSearchType } from "../params";

interface SearchData {
  search: {
    results: {
      tracks?: Connection<TrackNode>;
      albums?: Connection<AlbumNode>;
      artists?: Connection<ArtistNode>;
      playlists?: Connection<PlaylistNode>;
      podcasts?: Connection<PodcastNode>;
      podcastEpisodes?: Connection<PodcastEpisodeNode>;
      livestreams?: Connection<LivestreamNode>;
    };
  } | null;
}

export async function searchHandler({ env, url }: RequestContext): Promise<Response> {
  const term = parseSearchTerm(url);
  const type = parseSearchType(url);
  const limit = parseLimit(url, { defaultValue: 20 });

  if (term.kind === "isrc") {
    // Pipe has no ISRC index: its search only matches titles, artists and
    // albums, so an ISRC lookup would silently come back empty.
    throw new ApiError(400, "isrc_search_unsupported", {
      detail:
        "The /v2 upstream has no ISRC index. Use /public/search?i= for ISRC lookups.",
    });
  }

  const sections: SearchSection[] =
    type === "all" ? ["track", "album", "artist", "playlist"] : [type];

  const data = await pipeQuery<SearchData>(env, searchQuery(sections), {
    query: term.value,
    limit,
  });
  const results = data.search?.results;

  const payload: SearchResult = {};
  if (results?.tracks !== undefined) {
    payload.tracks = mapConnection(results.tracks, mapTrack).data;
  }
  if (results?.albums !== undefined) {
    payload.albums = mapConnection(results.albums, mapAlbum).data;
  }
  if (results?.artists !== undefined) {
    payload.artists = mapConnection(results.artists, mapArtist).data;
  }
  if (results?.playlists !== undefined) {
    payload.playlists = mapConnection(results.playlists, mapPlaylist).data;
  }
  if (results?.podcasts !== undefined) {
    payload.podcasts = mapConnection(results.podcasts, mapPodcast).data;
  }
  if (results?.podcastEpisodes !== undefined) {
    payload.episodes = mapConnection(results.podcastEpisodes, mapPodcastEpisode).data;
  }
  if (results?.livestreams !== undefined) {
    payload.livestreams = mapConnection(results.livestreams, mapLivestream).data;
  }

  return json({ data: payload });
}
