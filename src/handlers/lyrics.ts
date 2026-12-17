import type { RequestContext } from "../context";
import { pipeQueryWithErrors } from "../deezer/client";
import { mapLyrics, type LyricsNode } from "../deezer/mappers";
import { LYRICS_QUERY, LYRICS_SYNCED_QUERY } from "../deezer/operations";
import type { TrackLyrics, LyricsSynchronizedLine } from "../deezer/types";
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
 * gw-light returns the plain lyrics text (and, when the track has them, the
 * synchronized timeline as a JSON blob). It answers with a DATA_ERROR when
 * the track has no lyrics in the session's country; whether that means "this
 * track has no lyrics" or "this account cannot read lyrics at all" depends
 * on the account's offer, which the client resolves.
 */
export async function gwLyricsHandler({ env, params }: RequestContext): Promise<Response> {
  const trackId = pathId(params, "trackId");
  const result = await getGwLyrics(env, trackId);

  const text = result.text;
  const synchronizedLines = parseSynchronizedLines(result.syncJson);

  if ((text === null || text.trim() === "") && synchronizedLines.length === 0) {
    throw new ApiError(404, "lyrics_not_found", {
      detail: "No lyrics are available for this track.",
    });
  }

  const payload: TrackLyrics = {
    trackId,
    title: null,
    hasSynchronizedLyrics: synchronizedLines.length > 0,
    lyrics: {
      id: result.lyricsId ?? trackId,
      text,
      copyright: result.copyrights,
      writers: result.writers,
      licence: null,
      synchronizedLines,
      synchronizedWordByWordLines: [],
    },
  };

  return json({ data: payload });
}

/**
 * Reads gw-light's `LYRICS_SYNC_JSON` blob. The upstream sends it either as
 * a JSON string or as an array of timeline entries; anything unexpected is
 * ignored so a malformed blob cannot break the lyrics response.
 */
function parseSynchronizedLines(raw: string | readonly unknown[] | null): LyricsSynchronizedLine[] {
  if (raw === null || raw === undefined) {
    return [];
  }

  let entries: unknown = raw;
  if (typeof raw === "string") {
    if (raw.trim() === "") {
      return [];
    }
    try {
      entries = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(entries)) {
    return [];
  }

  const lines: LyricsSynchronizedLine[] = [];
  for (const entry of entries) {
    if (entry === null || typeof entry !== "object") {
      continue;
    }
    const item = entry as Record<string, unknown>;
    const milliseconds = Number(item["milliseconds"] ?? item["start"] ?? NaN);
    const duration = Number(item["duration"] ?? NaN);
    lines.push({
      lrcTimestamp: typeof item["lrcTimestamp"] === "string" ? item["lrcTimestamp"] : null,
      line: String(item["line"] ?? item["text"] ?? ""),
      lineTranslated:
        typeof item["lineTranslated"] === "string" ? item["lineTranslated"] : null,
      milliseconds: Number.isFinite(milliseconds) ? milliseconds : null,
      duration: Number.isFinite(duration) ? duration : null,
    });
  }

  return lines;
}
