import type { RequestContext } from "../context";
import { DEFAULT_PIPE_URL } from "../deezer/client";
import { json } from "../http";

export function healthHandler({ env }: RequestContext): Response {
  return json(
    {
      status: "ok",
      upstream: env.PIPE_URL ?? DEFAULT_PIPE_URL,
      credentialsConfigured:
        env.DEEZER_ARL !== undefined && env.DEEZER_ARL.trim() !== "",
      version: "2.2.1",
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
