import type { RequestContext } from "../context";
import { DEEZER_CHUNK_SIZE, DeezerChunkDecryptor, getDeezerBlowfish } from "../crypto/deezer-decrypt";
import { ApiError } from "../http";
import { resolveTrackStreamUrl } from "./tracks";

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Chunked assembly: full-file (and large/open-range) requests are served by
 * pulling fixed-size spans through the SELF service binding. Each internal
 * span request is a separate invocation that decrypts at most CHUNK_SIZE
 * bytes (~170KB encrypted ≈ 1.5ms WASM CPU), so no single invocation pays to
 * decrypt a whole MP3/FLAC — this is what keeps /streamz/ safe on the
 * Workers Free 10ms CPU/request limit, for any file size or quality.
 * Spans at or below DIRECT_LIMIT are served directly in one invocation.
 */
export const STREAMZ_CHUNK_SIZE = 512 * 1024;
export const STREAMZ_DIRECT_LIMIT = 1024 * 1024;

export type ChunkFetcher = (start: number, end: number) => Promise<Uint8Array>;

/**
 * Pull-based stream assembling [start, end] from sequential span fetches,
 * with a one-span lookahead: while the current span is being consumed the
 * next span is already in flight, so span boundaries never wait on a fresh
 * upstream round-trip. First fetch still happens lazily on first pull, and
 * a cancelled downstream stops further span fetches (an already-prefetched
 * span may complete but is discarded).
 * Exported for tests; the handler wires it to the SELF binding.
 */
export function assembleChunkedBody(
  fetchChunk: ChunkFetcher,
  start: number,
  end: number,
  chunkSize: number = STREAMZ_CHUNK_SIZE,
): ReadableStream<Uint8Array> {
  let offset = start;
  let cancelled = false;
  let prefetched: Promise<Uint8Array> | null = null;
  const spanEnd = (spanStart: number): number => Math.min(spanStart + chunkSize - 1, end);
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (cancelled || offset > end) {
        controller.close();
        return;
      }
      const chunkEnd = spanEnd(offset);
      try {
        const pending = prefetched ?? fetchChunk(offset, chunkEnd);
        prefetched = null;
        // Prefetch the following span now; it resolves while downstream
        // consumes this one. The catch guard avoids an unhandled rejection
        // if the stream is cancelled before the lookahead is awaited.
        const nextStart = chunkEnd + 1;
        if (nextStart <= end) {
          prefetched = fetchChunk(nextStart, spanEnd(nextStart));
          prefetched.catch(() => {});
        }
        const data = await pending;
        if (cancelled) return;
        if (data.length !== chunkEnd - offset + 1) {
          controller.error(new Error(`Chunk ${offset}-${chunkEnd} returned ${data.length} bytes`));
          return;
        }
        offset = chunkEnd + 1;
        controller.enqueue(data);
        if (offset > end) controller.close();
      } catch (error) {
        if (!cancelled) controller.error(error);
      }
    },
    cancel() {
      cancelled = true;
    },
  });
}

function mediaContentType(url: string): string {
  let path: string;
  try {
    path = new URL(url).pathname.toLowerCase();
  } catch {
    return "audio/mpeg";
  }
  if (path.endsWith(".flac")) return "audio/flac";
  if (path.endsWith(".mp4") || path.endsWith(".m4a")) return "audio/mp4";
  if (path.endsWith(".ogg")) return "audio/ogg";
  return "audio/mpeg";
}

interface ByteRange {
  start: number;
  end: number | null; // null = open-ended
}

/** Parses a single-range `Range: bytes=...` header. Multi-range is rejected. */
export function parseRange(header: string | null): ByteRange | null {
  if (header === null) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (match === null) {
    throw new ApiError(416, "range_not_satisfiable", {
      detail: "Only a single byte range is supported.",
      headers: { "Content-Range": "bytes */*" },
    });
  }
  const [, rawStart, rawEnd] = match;
  if (rawStart === "" && rawEnd === "") {
    throw new ApiError(416, "range_not_satisfiable", { detail: "Empty range." });
  }
  if (rawStart === "") {
    // Suffix range: last N bytes. Treated as open-ended from an unknown
    // offset is unsafe for chunk alignment, so resolve via file size later
    // by signalling start = -1.
    return { start: -1, end: Number(rawEnd) };
  }
  const start = Number(rawStart);
  const end = rawEnd === "" ? null : Number(rawEnd);
  if (end !== null && end < start) {
    throw new ApiError(416, "range_not_satisfiable", { detail: "Range end precedes start." });
  }
  return { start, end };
}

function parseContentRange(header: string | null): { start: number; end: number; total: number | null } | null {
  if (header === null) return null;
  const match = /^bytes (\d+)-(\d+)\/(\d+|\*)$/.exec(header.trim());
  if (match === null) return null;
  return {
    start: Number(match[1]),
    end: Number(match[2]),
    total: match[3] === "*" ? null : Number(match[3]),
  };
}

async function fetchCdn(
  url: string,
  rangeHeader: string | null,
  timeoutMs?: number,
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (rangeHeader !== null) headers.Range = rangeHeader;
  try {
    return await fetch(url, {
      headers,
      ...(timeoutMs === undefined ? {} : { signal: AbortSignal.timeout(timeoutMs) }),
      cf: { cacheTtlByStatus: { "200-299": 300 } },
    });
  } catch (cause) {
    // A CDN network failure must surface as a structured 502, never a raw
    // TypeError that falls through to the 500 internal_error fallback.
    const error = new ApiError(502, "upstream_error", {
      detail: "Could not reach Deezer's CDN for the requested media.",
    });
    (error as { cause?: unknown }).cause = cause;
    throw error;
  }
}

const PROBE_TIMEOUT_MS = 10_000;

/**
 * Reads the total file size from a one-byte CDN probe. Returns null when the
 * CDN response carries no usable size. Network failures throw the 502 from
 * fetchCdn (the main fetch would fail the same way).
 */
async function probeTotalSize(streamUrl: string): Promise<number | null> {
  const probe = await fetchCdn(streamUrl, "bytes=0-0", PROBE_TIMEOUT_MS);
  await probe.body?.cancel().catch(() => {});
  if (probe.status !== 200 && probe.status !== 206) return null;
  const total =
    parseContentRange(probe.headers.get("Content-Range"))?.total ??
    Number(probe.headers.get("Content-Length") ?? NaN);
  return Number.isFinite(total) ? total : null;
}

/**
 * GET/HEAD /streamz/:trackId — decrypting stream proxy.
 *
 * Resolves the signed CDN URL server-side, then streams the file through,
 * Blowfish-decrypting every 3rd 2048-byte chunk on the fly. Plain chunks are
 * passed through untouched; the only CPU spent (besides the per-track cached
 * key schedule) is decrypting 1/3 of the bytes actually delivered.
 *
 * Range requests are aligned down to a 2048-byte boundary before fetching
 * from the CDN, so chunk indices (and thus which chunks are encrypted) stay
 * correct and only the requested span is fetched/decrypted.
 *
 * This route is intentionally outside /v1 and /v2 and is NOT gated by
 * PROXY_API_KEY: native players cannot attach headers to a streamUrl.
 */
export async function streamzHandler(context: RequestContext): Promise<Response> {
  const { request, env, params, ctx, url } = context;
  const trackId = params.trackId!;
  if (!ID_PATTERN.test(trackId)) {
    throw new ApiError(400, "invalid_request", { detail: "Invalid trackId." });
  }
  const isHead = request.method === "HEAD";
  const range = parseRange(request.headers.get("Range"));

  // Full-file GETs (no Range) are edge-cacheable: after the first decrypting
  // pass the decrypted bytes are served from cache with zero crypto CPU.
  const cache = typeof caches !== "undefined" ? caches.default : undefined;
  if (!isHead && range === null && cache !== undefined) {
    try {
      const hit = await cache.match(request);
      if (hit !== undefined) return hit;
    } catch {
      // A Cache API failure is a miss, not a request failure.
    }
  }

  const streamUrl = await resolveTrackStreamUrl(env, trackId);
  const contentType = mediaContentType(streamUrl);

  if (isHead) {
    const total = await probeTotalSize(streamUrl);
    const headers = new Headers({
      "Content-Type": contentType,
      "Accept-Ranges": "bytes",
      "Cache-Control": "public, max-age=3600",
    });
    if (total !== null) headers.set("Content-Length", String(total));
    return new Response(null, { headers });
  }

  // Suffix range ("bytes=-N"): needs the total size first.
  let effective = range;
  let totalSize: number | null = null;
  if (range !== null && range.start === -1) {
    totalSize = await probeTotalSize(streamUrl);
    if (totalSize === null) {
      throw new ApiError(416, "range_not_satisfiable", { detail: "Cannot resolve suffix range." });
    }
    effective = { start: Math.max(0, totalSize - (range.end ?? 0)), end: null };
  }

  // Chunked path: full-file and large/open-ended spans are assembled from
  // per-span self-requests (see STREAMZ_CHUNK_SIZE). Small spans and the
  // internal span requests themselves take the direct path below.
  const spanStart = effective?.start ?? 0;
  const spanLength = effective === null || effective.end === null
    ? Number.POSITIVE_INFINITY
    : effective.end - effective.start + 1;
  const wantsChunked = effective === null || effective.end === null || spanLength > STREAMZ_DIRECT_LIMIT;
  if (wantsChunked && env.SELF !== undefined) {
    if (totalSize === null) {
      totalSize = await probeTotalSize(streamUrl);
    }
    if (totalSize !== null) {
      if (spanStart > totalSize - 1) {
        throw new ApiError(416, "range_not_satisfiable", {
          detail: "The requested range is outside the media file.",
          headers: { "Content-Range": `bytes */${totalSize}` },
        });
      }
      const spanEnd = effective?.end !== null && effective !== null ? effective.end : totalSize - 1;
      const chunkedEnd = Math.min(spanEnd, totalSize - 1);
      const self = env.SELF;
      const fetchChunk: ChunkFetcher = async (chunkStart, chunkEnd) => {
        // Forward the caller's proxy credential (header and/or ?apiKey=) so
        // internal span requests pass the same gate as external ones.
        const chunkHeaders: Record<string, string> = { Range: `bytes=${chunkStart}-${chunkEnd}` };
        const authz = request.headers.get("Authorization");
        if (authz !== null) chunkHeaders.Authorization = authz;
        const apiKeyHeader = request.headers.get("X-Api-Key");
        if (apiKeyHeader !== null) chunkHeaders["X-Api-Key"] = apiKeyHeader;
        const apiKeyQuery = url.searchParams.get("apiKey");
        const chunkUrl = `https://self/streamz/${trackId}` +
          (apiKeyQuery !== null ? `?apiKey=${encodeURIComponent(apiKeyQuery)}` : "");
        let res: Response;
        try {
          res = await self.fetch(new Request(chunkUrl, { headers: chunkHeaders }));
        } catch (cause) {
          const error = new ApiError(502, "upstream_error", {
            detail: "Internal streamz chunk request could not be completed.",
          });
          (error as { cause?: unknown }).cause = cause;
          throw error;
        }
        if (res.status !== 206) {
          throw new ApiError(502, "upstream_error", {
            detail: `Internal streamz chunk request returned ${res.status}.`,
          });
        }
        return new Uint8Array(await res.arrayBuffer());
      };
      const headers = new Headers({
        "Content-Type": contentType,
        "Accept-Ranges": "bytes",
        "Content-Length": String(chunkedEnd - spanStart + 1),
      });
      if (effective !== null) {
        headers.set("Content-Range", `bytes ${spanStart}-${chunkedEnd}/${totalSize}`);
        headers.set("Cache-Control", "private, max-age=300");
        return new Response(assembleChunkedBody(fetchChunk, spanStart, chunkedEnd), { status: 206, headers });
      }
      headers.set("Cache-Control", "public, max-age=3600");
      const body = assembleChunkedBody(fetchChunk, spanStart, chunkedEnd);
      const response = new Response(body, { status: 200, headers });
      if (cache !== undefined && ctx !== undefined && response.body !== null) {
        const [forClient, forCache] = response.body.tee();
        ctx.waitUntil(
          cache.put(request, new Response(forCache, { headers })).catch(() => {}),
        );
        return new Response(forClient, { status: 200, headers });
      }
      return response;
    }
    // Total size unknown: fall through to the direct streaming path.
  }

  // No extra size probe here: the CDN's own 206 carries
  // `Content-Range: bytes start-end/total`, so the total is taken from the
  // upstream response below. Probing first would double the number of CDN
  // round-trips for every range request (and for every internal span).

  const alignedStart = effective === null ? 0 : Math.floor(effective.start / DEEZER_CHUNK_SIZE) * DEEZER_CHUNK_SIZE;
  const requestedEnd = effective?.end ?? null;
  const cdnRange = effective === null
    ? null
    : `bytes=${alignedStart}-${requestedEnd ?? ""}`;

  const upstream = await fetchCdn(streamUrl, cdnRange);
  if (upstream.status === 416 && effective !== null) {
    throw new ApiError(416, "range_not_satisfiable", {
      detail: "The requested range is outside the media file.",
      headers: { "Content-Range": "bytes */*" },
    });
  }
  if (upstream.status !== 200 && upstream.status !== 206) {
    throw new ApiError(502, "upstream_error", {
      detail: `Deezer CDN responded ${upstream.status}.`,
    });
  }

  // If the CDN ignored our Range (200 while we asked for a later span), the
  // stream really starts at chunk 0; handle by decrypting from 0 and
  // dropping the leading `alignedStart` bytes below.
  const cdnIgnoredRange = upstream.status === 200 && effective !== null && alignedStart > 0;
  const startChunk = cdnIgnoredRange ? 0 : Math.floor(alignedStart / DEEZER_CHUNK_SIZE);
  const dropLeading = cdnIgnoredRange
    ? alignedStart
    : effective === null
      ? 0
      : effective.start - alignedStart;

  const blowfish = await getDeezerBlowfish(trackId);
  const decryptor = new DeezerChunkDecryptor(blowfish, startChunk);

  let toDrop = dropLeading;
  const transform = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      for (const piece of decryptor.push(chunk)) {
        if (toDrop > 0) {
          if (piece.length <= toDrop) {
            toDrop -= piece.length;
            continue;
          }
          controller.enqueue(piece.subarray(toDrop));
          toDrop = 0;
        } else {
          controller.enqueue(piece);
        }
      }
    },
    flush(controller) {
      for (const piece of decryptor.flush()) {
        if (toDrop > 0) {
          if (piece.length <= toDrop) continue;
          controller.enqueue(piece.subarray(toDrop));
          toDrop = 0;
        } else {
          controller.enqueue(piece);
        }
      }
    },
  });

  const body = upstream.body === null ? null : upstream.body.pipeThrough(transform);

  const upstreamRange = parseContentRange(upstream.headers.get("Content-Range"));
  if (totalSize === null) totalSize = upstreamRange?.total ?? null;
  const headers = new Headers({
    "Content-Type": contentType,
    "Accept-Ranges": "bytes",
  });

  if (effective !== null) {
    const total = totalSize ?? upstreamRange?.total ?? null;
    const end = requestedEnd ?? (total !== null ? total - 1 : upstreamRange?.end ?? null);
    if (end !== null && total !== null) {
      headers.set("Content-Range", `bytes ${effective.start}-${end}/${total}`);
      headers.set("Content-Length", String(end - effective.start + 1));
    } else if (end !== null) {
      headers.set("Content-Range", `bytes ${effective.start}-${end}/*`);
    }
    headers.set("Cache-Control", "private, max-age=300");
    return new Response(body, { status: upstream.status === 206 || end !== null ? 206 : 200, headers });
  }

  const length = upstream.headers.get("Content-Length");
  if (length !== null) headers.set("Content-Length", length);
  headers.set("Cache-Control", "public, max-age=3600");

  const response = new Response(body, { status: 200, headers });
  if (cache !== undefined && body !== null && ctx !== undefined && response.body !== null) {
    const [forClient, forCache] = response.body.tee();
    ctx.waitUntil(
      cache.put(request, new Response(forCache, { headers })).catch(() => {}),
    );
    return new Response(forClient, { status: 200, headers });
  }
  return response;
}
