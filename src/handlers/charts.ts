import type { RequestContext } from "../context";
import { pipeQuery } from "../deezer/client";
import {
  mapAlbum,
  mapArtist,
  mapChartConnection,
  mapPlaylist,
  mapTrack,
  type AlbumNode,
  type ArtistNode,
  type ChartConnection,
  type PlaylistNode,
  type TrackNode,
} from "../deezer/mappers";
import { CHARTS_COUNTRY_QUERY, CHARTS_WORLDWIDE_QUERY } from "../deezer/operations";
import type { Charts } from "../deezer/types";
import { ApiError, badRequest, json } from "../http";
import { parseLimit } from "../params";

interface ChartsCountryData {
  charts: {
    country: {
      tracks?: ChartConnection<TrackNode> | null;
      albums?: ChartConnection<AlbumNode> | null;
      artists?: ChartConnection<ArtistNode> | null;
      playlists?: ChartConnection<PlaylistNode> | null;
    } | null;
  } | null;
}

interface ChartsWorldwideData {
  charts: {
    worldwide: {
      tracks?: ChartConnection<TrackNode> | null;
    } | null;
  } | null;
}

export async function chartsHandler({ env, url }: RequestContext): Promise<Response> {
  const limit = parseLimit(url);
  const country = url.searchParams.get("country");

  if (country === null) {
    const data = await pipeQuery<ChartsWorldwideData>(env, CHARTS_WORLDWIDE_QUERY, { limit });
    if (data.charts === null) {
      throw new ApiError(502, "upstream_error", {
        detail: "Charts are not available for this Deezer account.",
      });
    }
    const payload: Charts = {
      tracks: mapChartConnection(data.charts.worldwide?.tracks, mapTrack),
    };
    return json({ data: payload });
  }

  if (!/^[A-Za-z]{2}$/.test(country)) {
    throw badRequest("'country' must be a two-letter country code.");
  }

  const data = await pipeQuery<ChartsCountryData>(env, CHARTS_COUNTRY_QUERY, {
    country: country.toUpperCase(),
    limit,
  });
  if (data.charts === null) {
    throw new ApiError(502, "upstream_error", {
      detail: "Charts are not available for this Deezer account.",
    });
  }
  const result = data.charts.country;

  const payload: Charts = {
    tracks: mapChartConnection(result?.tracks, mapTrack),
    albums: mapChartConnection(result?.albums, mapAlbum),
    artists: mapChartConnection(result?.artists, mapArtist),
    playlists: mapChartConnection(result?.playlists, mapPlaylist),
  };

  return json({ data: payload });
}
