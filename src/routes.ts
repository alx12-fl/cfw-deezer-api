import type { Handler } from "./context";
import { albumHandler, albumTracksHandler } from "./handlers/albums";
import {
  artistAlbumsHandler,
  artistHandler,
  artistMixHandler,
  artistRelatedHandler,
  artistTopTracksHandler,
} from "./handlers/artists";
import {
  audiobookChapterHandler,
  audiobookChaptersHandler,
  audiobookHandler,
} from "./handlers/audiobooks";
import { chartsHandler } from "./handlers/charts";
import { gwLyricsHandler, lyricsHandler } from "./handlers/lyrics";
import { livestreamHandler } from "./handlers/livestreams";
import {
  podcastEpisodeHandler,
  podcastEpisodesHandler,
  podcastHandler,
} from "./handlers/podcasts";
import {
  gwAlbumHandler,
  gwAlbumTracksHandler,
  gwArtistAlbumsHandler,
  gwArtistHandler,
  gwArtistTopTracksHandler,
  gwGenreHandler,
  gwPlaylistHandler,
  gwPlaylistTracksHandler,
  gwRelatedArtistsHandler,
  gwSearchHandler,
  gwTrackHandler,
} from "./handlers/gw";
import { playlistHandler, playlistTracksHandler } from "./handlers/playlists";
import {
  publicAlbumHandler,
  publicAlbumTracksHandler,
  publicArtistAlbumsHandler,
  publicArtistHandler,
  publicArtistRadioHandler,
  publicArtistRelatedHandler,
  publicArtistTopTracksHandler,
  publicChartPlaylistsHandler,
  publicChartTracksHandler,
  publicEditorialHandler,
  publicGenreHandler,
  publicPlaylistHandler,
  publicPlaylistTracksHandler,
  publicPodcastEpisodesHandler,
  publicPodcastHandler,
  publicSearchHandler,
  publicTrackHandler,
} from "./handlers/public";
import { searchHandler } from "./handlers/search";
import { trackHandler, trackRelatedHandler } from "./handlers/tracks";
import { badRequest } from "./http";

export interface Route {
  method: "GET";
  pattern: string;
  operationId: string;
  handler: Handler;
}

export const routes: readonly Route[] = [
  {
    method: "GET",
    pattern: "/v1/search",
    operationId: "gwSearch",
    handler: gwSearchHandler,
  },
  {
    method: "GET",
    pattern: "/v1/tracks/:trackId",
    operationId: "gwGetTrack",
    handler: gwTrackHandler,
  },
  {
    method: "GET",
    pattern: "/v1/albums/:albumId",
    operationId: "gwGetAlbum",
    handler: gwAlbumHandler,
  },
  {
    method: "GET",
    pattern: "/v1/albums/:albumId/tracks",
    operationId: "gwListAlbumTracks",
    handler: gwAlbumTracksHandler,
  },
  {
    method: "GET",
    pattern: "/v1/artists/:artistId",
    operationId: "gwGetArtist",
    handler: gwArtistHandler,
  },
  {
    method: "GET",
    pattern: "/v1/artists/:artistId/top-tracks",
    operationId: "gwListArtistTopTracks",
    handler: gwArtistTopTracksHandler,
  },
  {
    method: "GET",
    pattern: "/v1/artists/:artistId/albums",
    operationId: "gwListArtistAlbums",
    handler: gwArtistAlbumsHandler,
  },
  {
    method: "GET",
    pattern: "/v1/artists/:artistId/related",
    operationId: "gwListArtistRelated",
    handler: gwRelatedArtistsHandler,
  },
  {
    method: "GET",
    pattern: "/v1/genres/:genreId",
    operationId: "gwGetGenre",
    handler: gwGenreHandler,
  },
  {
    method: "GET",
    pattern: "/v1/playlists/:playlistId",
    operationId: "gwGetPlaylist",
    handler: gwPlaylistHandler,
  },
  {
    method: "GET",
    pattern: "/v1/playlists/:playlistId/tracks",
    operationId: "gwListPlaylistTracks",
    handler: gwPlaylistTracksHandler,
  },
  {
    method: "GET",
    pattern: "/v1/lyrics/:trackId",
    operationId: "gwGetLyrics",
    handler: gwLyricsHandler,
  },
  {
    method: "GET",
    pattern: "/v2/lyrics/:trackId",
    operationId: "getLyrics",
    handler: lyricsHandler,
  },
  {
    method: "GET",
    pattern: "/v2/search",
    operationId: "search",
    handler: searchHandler,
  },
  {
    method: "GET",
    pattern: "/v2/charts",
    operationId: "getCharts",
    handler: chartsHandler,
  },
  {
    method: "GET",
    pattern: "/v2/tracks/:trackId",
    operationId: "getTrack",
    handler: trackHandler,
  },
  {
    method: "GET",
    pattern: "/v2/tracks/:trackId/related",
    operationId: "listTrackRelated",
    handler: trackRelatedHandler,
  },
  {
    method: "GET",
    pattern: "/v2/albums/:albumId",
    operationId: "getAlbum",
    handler: albumHandler,
  },
  {
    method: "GET",
    pattern: "/v2/albums/:albumId/tracks",
    operationId: "listAlbumTracks",
    handler: albumTracksHandler,
  },
  {
    method: "GET",
    pattern: "/v2/artists/:artistId",
    operationId: "getArtist",
    handler: artistHandler,
  },
  {
    method: "GET",
    pattern: "/v2/artists/:artistId/top-tracks",
    operationId: "listArtistTopTracks",
    handler: artistTopTracksHandler,
  },
  {
    method: "GET",
    pattern: "/v2/artists/:artistId/albums",
    operationId: "listArtistAlbums",
    handler: artistAlbumsHandler,
  },
  {
    method: "GET",
    pattern: "/v2/artists/:artistId/related",
    operationId: "listArtistRelated",
    handler: artistRelatedHandler,
  },
  {
    method: "GET",
    pattern: "/v2/artists/:artistId/mix",
    operationId: "getArtistMix",
    handler: artistMixHandler,
  },
  {
    method: "GET",
    pattern: "/v2/playlists/:playlistId",
    operationId: "getPlaylist",
    handler: playlistHandler,
  },
  {
    method: "GET",
    pattern: "/v2/playlists/:playlistId/tracks",
    operationId: "listPlaylistTracks",
    handler: playlistTracksHandler,
  },
  {
    method: "GET",
    pattern: "/v2/podcasts/:podcastId",
    operationId: "getPodcast",
    handler: podcastHandler,
  },
  {
    method: "GET",
    pattern: "/v2/podcasts/:podcastId/episodes",
    operationId: "listPodcastEpisodes",
    handler: podcastEpisodesHandler,
  },
  {
    method: "GET",
    pattern: "/v2/podcast-episodes/:episodeId",
    operationId: "getPodcastEpisode",
    handler: podcastEpisodeHandler,
  },
  {
    method: "GET",
    pattern: "/v2/livestreams/:livestreamId",
    operationId: "getLivestream",
    handler: livestreamHandler,
  },
  {
    method: "GET",
    pattern: "/v2/audiobooks/:audiobookId",
    operationId: "getAudiobook",
    handler: audiobookHandler,
  },
  {
    method: "GET",
    pattern: "/v2/audiobooks/:audiobookId/chapters",
    operationId: "listAudiobookChapters",
    handler: audiobookChaptersHandler,
  },
  {
    method: "GET",
    pattern: "/v2/audiobook-chapters/:chapterId",
    operationId: "getAudiobookChapter",
    handler: audiobookChapterHandler,
  },
  {
    method: "GET",
    pattern: "/public/search",
    operationId: "publicSearch",
    handler: publicSearchHandler,
  },
  {
    method: "GET",
    pattern: "/public/tracks/:trackId",
    operationId: "publicGetTrack",
    handler: publicTrackHandler,
  },
  {
    method: "GET",
    pattern: "/public/albums/:albumId",
    operationId: "publicGetAlbum",
    handler: publicAlbumHandler,
  },
  {
    method: "GET",
    pattern: "/public/albums/:albumId/tracks",
    operationId: "publicListAlbumTracks",
    handler: publicAlbumTracksHandler,
  },
  {
    method: "GET",
    pattern: "/public/artists/:artistId",
    operationId: "publicGetArtist",
    handler: publicArtistHandler,
  },
  {
    method: "GET",
    pattern: "/public/artists/:artistId/albums",
    operationId: "publicListArtistAlbums",
    handler: publicArtistAlbumsHandler,
  },
  {
    method: "GET",
    pattern: "/public/artists/:artistId/top-tracks",
    operationId: "publicListArtistTopTracks",
    handler: publicArtistTopTracksHandler,
  },
  {
    method: "GET",
    pattern: "/public/artists/:artistId/related",
    operationId: "publicListArtistRelated",
    handler: publicArtistRelatedHandler,
  },
  {
    method: "GET",
    pattern: "/public/artists/:artistId/radio",
    operationId: "publicListArtistRadio",
    handler: publicArtistRadioHandler,
  },
  {
    method: "GET",
    pattern: "/public/playlists/:playlistId",
    operationId: "publicGetPlaylist",
    handler: publicPlaylistHandler,
  },
  {
    method: "GET",
    pattern: "/public/playlists/:playlistId/tracks",
    operationId: "publicListPlaylistTracks",
    handler: publicPlaylistTracksHandler,
  },
  {
    method: "GET",
    pattern: "/public/genres/:genreId",
    operationId: "publicGetGenre",
    handler: publicGenreHandler,
  },
  {
    method: "GET",
    pattern: "/public/charts/tracks",
    operationId: "publicListChartTracks",
    handler: publicChartTracksHandler,
  },
  {
    method: "GET",
    pattern: "/public/charts/playlists",
    operationId: "publicListChartPlaylists",
    handler: publicChartPlaylistsHandler,
  },
  {
    method: "GET",
    pattern: "/public/podcasts/:podcastId",
    operationId: "publicGetPodcast",
    handler: publicPodcastHandler,
  },
  {
    method: "GET",
    pattern: "/public/podcasts/:podcastId/episodes",
    operationId: "publicListPodcastEpisodes",
    handler: publicPodcastEpisodesHandler,
  },
  {
    method: "GET",
    pattern: "/public/editorial/:editorialId",
    operationId: "publicGetEditorial",
    handler: publicEditorialHandler,
  },
];

export type RouteResult =
  | { matched: true; route: Route; params: Record<string, string> }
  | { matched: false; allowed: string[] };

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    throw badRequest("The path contains invalid percent-encoding.");
  }
}

function matchPattern(pattern: string, pathname: string): Record<string, string> | null {
  const patternSegments = pattern.split("/").filter(Boolean);
  const pathSegments = pathname.split("/").filter(Boolean);

  if (patternSegments.length !== pathSegments.length) {
    return null;
  }

  const params: Record<string, string> = {};
  for (let index = 0; index < patternSegments.length; index += 1) {
    const patternSegment = patternSegments[index];
    const pathSegment = pathSegments[index];
    if (patternSegment === undefined || pathSegment === undefined || pathSegment === "") {
      return null;
    }

    if (patternSegment.startsWith(":")) {
      params[patternSegment.slice(1)] = decodeSegment(pathSegment);
    } else if (patternSegment !== pathSegment) {
      return null;
    }
  }

  return params;
}

export function matchRoute(method: string, pathname: string): RouteResult {
  const matches: Array<{ route: Route; params: Record<string, string> }> = [];

  for (const route of routes) {
    const params = matchPattern(route.pattern, pathname);
    if (params !== null) {
      matches.push({ route, params });
    }
  }

  if (matches.length === 0) {
    return { matched: false, allowed: [] };
  }

  const normalizedMethod = method.toUpperCase();
  const byMethod = matches.find((match) => match.route.method === normalizedMethod);
  if (byMethod !== undefined) {
    return { matched: true, ...byMethod };
  }

  return {
    matched: false,
    allowed: [...new Set(matches.map((match) => match.route.method))],
  };
}
