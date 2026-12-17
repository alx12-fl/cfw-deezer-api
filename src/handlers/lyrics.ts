import type { RequestContext } from "../context";
import { pipeQueryWithErrors } from "../deezer/client";
import { mapLyrics, type LyricsNode } from "../deezer/mappers";
import { LYRICS_QUERY, LYRICS_SYNCED_QUERY } from "../deezer/operations";
import type { TrackLyrics } from "../deezer/types";
import { getGwLyrics } from "../gw/client";
import { ApiError, json, notFound } from "../http";
import { pathId } from "../params";

interface LyricsData {
  track: {
    id: string;
    title?: string | null;
    hasSynchronizedLyrics?: boolean | null;
    lyrics?: LyricsNode | null;
  } | null;
}

/**
 * GET /v2/lyrics/{trackId} — lyrics from the Pipe GraphQL upstream.
 *
 * Deezer gates the lyrics body behind the account's offer, so the upstream
 * answers with a partial error and a null `lyrics` object for accounts
 * without Premium. In that case the synchronized timelines are requested
 * separately: they sometimes resolve even when the plain text does not.
 */
export async function lyricsHandler({ env, params }: RequestContext): Promise<Response> {
  const trackId = pathId(params, "trackId");
  const { data, failures } = await pipeQueryWithErrors<LyricsData>(env, LYRICS_QUERY, {
    id: trackId,
  });

  const track = data?.track;
  if (track === null || track === undefined) {
    throw notFound("Track", trackId);
  }

  let lyrics = mapLyrics(track.lyrics);

  if (lyrics === null) {
    const offerRefused = failures.some(
      (failure) =>
        /LyricsContentNotAvailable/i.test(`${failure.type ?? ""} ${failure.code ?? ""}`) ||
        /lyrics content is not available/i.test(failure.message),
    );

    if (!offerRefused) {
      throw new ApiError(404, "lyrics_not_found", {
        detail: "No lyrics are available for this track.",
      });
    }

    // The account may not read the lyrics body — try the timelines on their own.
    const synced = await pipeQueryWithErrors<LyricsData>(env, LYRICS_SYNCED_QUERY, {
      id: trackId,
    });
    const syncedLyrics = mapLyrics(synced.data?.track?.lyrics);
    const hasTimelines =
      syncedLyrics !== null &&
      (syncedLyrics.synchronizedLines.length > 0 ||
        syncedLyrics.synchronizedWordByWordLines.length > 0);

    if (!hasTimelines) {
      throw new ApiError(403, "lyrics_not_available", {
        detail: "Lyrics content is not available with your offer.",
      });
    }

    lyrics = { ...syncedLyrics, text: null };
  }

  const payload: TrackLyrics = {
    trackId: track.id,
    title: track.title ?? null,
    hasSynchronizedLyrics: track.hasSynchronizedLyrics ?? false,
    lyrics,
  };

  return json({ data: payload });
}

/**
 * GET /v1/lyrics/{trackId} — lyrics from the legacy gw-light upstream.
 *
 * gw-light returns the plain lyrics text only (no synchronized timelines),
 * and answers with a DATA_ERROR when the track has no lyrics in the
 * session's country.
 */
export async function gwLyricsHandler({ env, params }: RequestContext): Promise<Response> {
  const trackId = pathId(params, "trackId");
  const result = await getGwLyrics(env, trackId);

  const text = result.lyrics ?? result.LYRICS ?? null;
  if (text === null || text.trim() === "") {
    throw new ApiError(404, "lyrics_not_found", {
      detail: "No lyrics are available for this track.",
    });
  }

  const payload: TrackLyrics = {
    trackId,
    title: null,
    hasSynchronizedLyrics: false,
    lyrics: {
      id: result.LYRICS_ID === undefined || result.LYRICS_ID === null
        ? trackId
        : String(result.LYRICS_ID),
      text,
      copyright: null,
      writers: null,
      licence: null,
      synchronizedLines: [],
      synchronizedWordByWordLines: [],
    },
  };

  return json({ data: payload });
}
