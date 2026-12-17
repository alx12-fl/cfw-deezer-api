import openapiSpec from "../openapi.yaml";
import { requireProxyKey } from "./auth";
import type { RequestContext } from "./context";
import { docsHtml } from "./docs";
import type { Env } from "./env";
import { mapError } from "./error-mapping";
import { healthHandler } from "./handlers/health";
import {
  ApiError,
  applyCommonHeaders,
  methodNotAllowed,
  preflightResponse,
  problemResponse,
} from "./http";
import { matchRoute } from "./routes";
import { streamzHandler } from "./handlers/streamz";

const META_PATHS = new Set(["/", "/docs", "/openapi.yaml", "/healthz"]);

/**
 * Deezer's edge rate-limits Cloudflare's shared egress IPs, so a fraction of
 * the `/v2` requests is rejected before it reaches Pipe, and the gw-light
 * upstream behind `/v1` is slow per call. Caching the responses at the edge
 * keeps repeated lookups off the upstream entirely.
 * `V1_CACHE_TTL` / `V2_CACHE_TTL` (seconds, default 300, `0` disables)
 * control the lifetime per namespace.
 */
const DEFAULT_CACHE_TTL_SECONDS = 300;

function cacheTtl(env: Env, namespace: "v1" | "v2"): number {
  const raw = namespace === "v1" ? env.V1_CACHE_TTL : env.V2_CACHE_TTL;
  if (raw === undefined || raw.trim() === "") {
    return DEFAULT_CACHE_TTL_SECONDS;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return DEFAULT_CACHE_TTL_SECONDS;
  }
  return Math.floor(parsed);
}

function finalize(response: Response, env: Env, requestId: string): Response {
  const headers = new Headers(response.headers);
  headers.set("X-Request-Id", requestId);

  const identified = new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });

  return applyCommonHeaders(identified, env);
}

const STREAMZ_PATTERN = /^\/streamz\/([A-Za-z0-9_-]{1,64})$/;

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const requestId = crypto.randomUUID();
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return finalize(preflightResponse(env), env, requestId);
    }

    try {
      if (META_PATHS.has(url.pathname) && request.method !== "GET") {
        throw methodNotAllowed(["GET", "OPTIONS"]);
      }

      if (url.pathname === "/") {
        return finalize(Response.redirect(new URL("/docs", url).toString(), 302), env, requestId);
      }

      if (url.pathname === "/docs") {
        return finalize(
          new Response(docsHtml, {
            headers: {
              "Content-Type": "text/html; charset=utf-8",
              "Cache-Control": "public, max-age=300",
            },
          }),
          env,
          requestId,
        );
      }

      if (url.pathname === "/openapi.yaml") {
        return finalize(
          new Response(openapiSpec, {
            headers: {
              "Content-Type": "application/yaml; charset=utf-8",
              "Cache-Control": "public, max-age=300",
            },
          }),
          env,
          requestId,
        );
      }

      if (url.pathname === "/healthz") {
        return finalize(healthHandler({ request, env, url, params: {} }), env, requestId);
      }

      // /streamz/:trackId — decrypting audio proxy. Handled outside the
      // versioned route table. When PROXY_API_KEY is configured it is
      // required here too (Bearer / X-Api-Key / ?apiKey= for header-less
      // native players); when unset, the route stays open as before. The
      // check runs before the handler so edge-cache hits cannot bypass it.
      const streamzMatch = STREAMZ_PATTERN.exec(url.pathname);
      if (streamzMatch !== null) {
        if (request.method !== "GET" && request.method !== "HEAD") {
          throw methodNotAllowed(["GET", "HEAD", "OPTIONS"]);
        }
        requireProxyKey(request, env, url);
        return finalize(
          await streamzHandler({ request, env, url, params: { trackId: streamzMatch[1]! }, ctx }),
          env,
          requestId,
        );
      }

      const match = matchRoute(request.method, url.pathname);
      if (!match.matched) {
        if (match.allowed.length > 0) {
          throw methodNotAllowed([...match.allowed, "OPTIONS"]);
        }
        throw new ApiError(404, "not_found", {
          detail: `No route matches ${request.method} ${url.pathname}.`,
        });
      }

      requireProxyKey(request, env);

      const context: RequestContext = {
        request,
        env,
        url,
        params: match.params,
      };

      // Edge cache for the throttled namespaces. Only successful GETs are
      // stored, and the API key gate above always runs first.
      const namespace = url.pathname.startsWith("/v1/")
        ? "v1"
        : url.pathname.startsWith("/v2/")
          ? "v2"
          : undefined;
      const ttl = namespace === undefined ? 0 : cacheTtl(env, namespace);
      const cacheable =
        request.method === "GET" && ttl > 0 && namespace !== undefined;
      const cache = cacheable && typeof caches !== "undefined" ? caches.default : undefined;

      if (cache !== undefined) {
        try {
          const hit = await cache.match(request);
          if (hit !== undefined) {
            const cached = new Response(hit.body, hit);
            cached.headers.set("X-Cache", "HIT");
            return finalize(cached, env, requestId);
          }
        } catch {
          // A Cache API failure is a miss, not a request failure.
        }
      }

      const response = await match.route.handler(context);

      if (cache !== undefined && response.status === 200) {
        try {
          const forCache = response.clone();
          // A keyed deployment must not let a shared cache keep the body.
          const scope = env.PROXY_API_KEY === undefined ? "public" : "private";
          forCache.headers.set("Cache-Control", `${scope}, max-age=${ttl}`);
          ctx.waitUntil(cache.put(request, forCache).catch(() => {}));
        } catch {
          // A cache failure must never fail the request.
        }
      }

      response.headers.set("X-Cache", cache === undefined ? "BYPASS" : "MISS");

      return finalize(response, env, requestId);
    } catch (error) {
      const apiError = mapError(error);
      if (apiError.status >= 500) {
        console.error(`[${requestId}] ${request.method} ${url.pathname}`, error);
      }
      return finalize(problemResponse(apiError, request, requestId), env, requestId);
    }
  },
} satisfies ExportedHandler<Env>;
