import type { Env } from "../env";
import { getPipeToken } from "./auth";
import {
  DeezerGraphQLError,
  DeezerHttpError,
  DeezerTimeoutError,
  DeezerTransportError,
  type GraphQLFailure,
} from "./errors";

export const DEFAULT_PIPE_URL = "https://pipe.deezer.com/api";
const REQUEST_TIMEOUT_MS = 15_000;

interface GraphQLPayload<T> {
  data?: T | null;
  errors?: Array<{
    message?: unknown;
    path?: unknown;
    extensions?: { code?: unknown } | null;
    code?: unknown;
  }> | null;
}

interface RawFailure {
  message: string;
  code?: string;
  path?: Array<string | number>;
}

function normalizeFailure(error: NonNullable<GraphQLPayload<unknown>["errors"]>[number]): GraphQLFailure {
  const message = typeof error.message === "string" ? error.message : "Unknown GraphQL error";
  const codeCandidate = error.extensions?.code ?? error.code;
  const code = typeof codeCandidate === "string" ? codeCandidate : undefined;
  const path = Array.isArray(error.path)
    ? error.path.filter(
        (entry): entry is string | number =>
          typeof entry === "string" || typeof entry === "number",
      )
    : undefined;

  const failure: RawFailure = { message };
  if (code !== undefined) failure.code = code;
  if (path !== undefined) failure.path = path;
  return failure;
}

function hasUsefulData(data: unknown): boolean {
  if (data === null || typeof data !== "object") {
    return false;
  }
  return Object.values(data).some((value) => value !== null && value !== undefined);
}

async function send(
  env: Env,
  query: string,
  variables: Record<string, unknown>,
  forceRefresh: boolean,
): Promise<Response> {
  const jwt = await getPipeToken(env, forceRefresh ? { forceRefresh: true } : {});

  try {
    return await fetch(env.PIPE_URL ?? DEFAULT_PIPE_URL, {
      method: "POST",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${jwt}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (cause) {
    if (
      cause instanceof DOMException &&
      (cause.name === "TimeoutError" || cause.name === "AbortError")
    ) {
      throw new DeezerTimeoutError("Deezer Pipe API did not respond in time.");
    }
    throw new DeezerTransportError("Could not reach the Deezer Pipe API.", { cause });
  }
}

/**
 * Executes one GraphQL operation against Deezer's Pipe endpoint and returns
 * its `data`. A single retry with a fresh JWT handles a token that was
 * invalidated before its advertised expiry.
 */
export async function pipeQuery<T>(
  env: Env,
  query: string,
  variables: Record<string, unknown>,
): Promise<T> {
  let response = await send(env, query, variables, false);
  if (response.status === 401 || response.status === 403) {
    await response.body?.cancel();
    response = await send(env, query, variables, true);
  }

  if (!response.ok) {
    throw new DeezerHttpError(response.status, `Deezer Pipe API returned HTTP ${response.status}.`, {
      retryAfter: response.headers.get("Retry-After"),
    });
  }

  const text = await response.text();

  let payload: GraphQLPayload<T>;
  try {
    payload = JSON.parse(text) as GraphQLPayload<T>;
  } catch (cause) {
    throw new DeezerGraphQLError([{ message: "Deezer Pipe API returned invalid JSON." }]);
  }

  const failures = (payload.errors ?? []).map(normalizeFailure);

  if (failures.length > 0) {
    if (!hasUsefulData(payload.data)) {
      throw new DeezerGraphQLError(failures);
    }
    console.warn(
      "Deezer Pipe API returned partial errors",
      failures.map((failure) => failure.message),
    );
  }

  if (payload.data === null || payload.data === undefined) {
    throw new DeezerGraphQLError([{ message: "Deezer Pipe API returned no data." }]);
  }

  return payload.data;
}
