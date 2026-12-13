import type { RequestContext } from "../context";
import { pipeQuery } from "../deezer/client";
import {
  mapAudiobook,
  mapAudiobookChapter,
  mapAudiobookChapterDetail,
  mapConnection,
  type AudiobookChapterNode,
  type AudiobookNode,
  type Connection,
} from "../deezer/mappers";
import {
  AUDIOBOOK_CHAPTERS_QUERY,
  AUDIOBOOK_CHAPTER_QUERY,
  AUDIOBOOK_QUERY,
} from "../deezer/operations";
import { json, notFound } from "../http";
import { parseAfter, parseLimit, pathId } from "../params";

interface AudiobookData {
  audiobook: AudiobookNode | null;
}

interface AudiobookChaptersData {
  audiobook: { chapters: Connection<AudiobookChapterNode> } | null;
}

interface AudiobookChapterData {
  audiobookChapter: AudiobookChapterNode | null;
}

export async function audiobookHandler({ env, params }: RequestContext): Promise<Response> {
  const audiobookId = pathId(params, "audiobookId");
  const data = await pipeQuery<AudiobookData>(env, AUDIOBOOK_QUERY, { id: audiobookId });

  if (data.audiobook === null) {
    throw notFound("Audiobook", audiobookId);
  }

  return json({ data: mapAudiobook(data.audiobook) });
}

export async function audiobookChaptersHandler({
  env,
  params,
  url,
}: RequestContext): Promise<Response> {
  const audiobookId = pathId(params, "audiobookId");
  const limit = parseLimit(url);
  const after = parseAfter(url);

  const data = await pipeQuery<AudiobookChaptersData>(env, AUDIOBOOK_CHAPTERS_QUERY, {
    id: audiobookId,
    limit,
    after: after ?? null,
  });

  if (data.audiobook === null) {
    throw notFound("Audiobook", audiobookId);
  }

  return json(mapConnection(data.audiobook.chapters, mapAudiobookChapter));
}

export async function audiobookChapterHandler({
  env,
  params,
}: RequestContext): Promise<Response> {
  const chapterId = pathId(params, "chapterId");
  const data = await pipeQuery<AudiobookChapterData>(env, AUDIOBOOK_CHAPTER_QUERY, {
    id: chapterId,
  });

  if (data.audiobookChapter === null) {
    throw notFound("Audiobook chapter", chapterId);
  }

  return json({ data: mapAudiobookChapterDetail(data.audiobookChapter) });
}
