import type { RequestContext } from "../context";
import { pipeQuery } from "../deezer/client";
import {
  mapConnection,
  mapPodcast,
  mapPodcastEpisode,
  mapPodcastEpisodeDetail,
  type Connection,
  type PodcastEpisodeNode,
  type PodcastNode,
} from "../deezer/mappers";
import {
  PODCAST_EPISODES_QUERY,
  PODCAST_EPISODE_QUERY,
  PODCAST_QUERY,
} from "../deezer/operations";
import { json, notFound } from "../http";
import { parseAfter, parseLimit, pathId } from "../params";

interface PodcastData {
  podcast: PodcastNode | null;
}

interface PodcastEpisodesData {
  podcast: { episodes: Connection<PodcastEpisodeNode> } | null;
}

interface PodcastEpisodeData {
  podcastEpisode: PodcastEpisodeNode | null;
}

export async function podcastHandler({ env, params }: RequestContext): Promise<Response> {
  const podcastId = pathId(params, "podcastId");
  const data = await pipeQuery<PodcastData>(env, PODCAST_QUERY, { id: podcastId });

  if (data.podcast === null) {
    throw notFound("Podcast", podcastId);
  }

  return json({ data: mapPodcast(data.podcast) });
}

export async function podcastEpisodesHandler({
  env,
  params,
  url,
}: RequestContext): Promise<Response> {
  const podcastId = pathId(params, "podcastId");
  const limit = parseLimit(url);
  const after = parseAfter(url);

  const data = await pipeQuery<PodcastEpisodesData>(env, PODCAST_EPISODES_QUERY, {
    id: podcastId,
    limit,
    after: after ?? null,
  });

  if (data.podcast === null) {
    throw notFound("Podcast", podcastId);
  }

  return json(mapConnection(data.podcast.episodes, mapPodcastEpisode));
}

export async function podcastEpisodeHandler({
  env,
  params,
}: RequestContext): Promise<Response> {
  const episodeId = pathId(params, "episodeId");
  const data = await pipeQuery<PodcastEpisodeData>(env, PODCAST_EPISODE_QUERY, {
    id: episodeId,
  });

  if (data.podcastEpisode === null) {
    throw notFound("Podcast episode", episodeId);
  }

  return json({ data: mapPodcastEpisodeDetail(data.podcastEpisode) });
}
