import type { Env } from "./env";
import { unauthorized } from "./http";

/**
 * Compares two secrets without short-circuiting on the first differing byte.
 * Length is still observable, which is the usual trade-off for this check.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  const length = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let index = 0; index < length; index += 1) {
    diff |= (aBytes[index] ?? 0) ^ (bBytes[index] ?? 0);
  }
  return diff === 0;
}

export function requireProxyKey(request: Request, env: Env): void {
  const expected = env.PROXY_API_KEY;
  if (expected === undefined || expected === "") {
    return;
  }

  const authorization = request.headers.get("Authorization");
  const bearer = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  const provided = bearer ?? request.headers.get("X-Api-Key");

  if (provided === null || provided === undefined || !constantTimeEqual(provided, expected)) {
    throw unauthorized("A valid proxy API key is required.");
  }
}
