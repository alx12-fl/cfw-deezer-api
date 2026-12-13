import type { RequestContext } from "../context";
import { pipeQuery } from "../deezer/client";
import { mapLivestream, type LivestreamNode } from "../deezer/mappers";
import { LIVESTREAM_QUERY } from "../deezer/operations";
import { json, notFound } from "../http";
import { pathId } from "../params";

interface LivestreamData {
  livestream: LivestreamNode | null;
}

export async function livestreamHandler({ env, params }: RequestContext): Promise<Response> {
  const livestreamId = pathId(params, "livestreamId");
  const data = await pipeQuery<LivestreamData>(env, LIVESTREAM_QUERY, { id: livestreamId });

  if (data.livestream === null) {
    throw notFound("Livestream", livestreamId);
  }

  return json({ data: mapLivestream(data.livestream) });
}
