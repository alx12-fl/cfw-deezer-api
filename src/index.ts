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

      return finalize(await match.route.handler(context), env, requestId);
    } catch (error) {
      const apiError = mapError(error);
      if (apiError.status >= 500) {
        console.error(`[${requestId}] ${request.method} ${url.pathname}`, error);
      }
      return finalize(problemResponse(apiError, request, requestId), env, requestId);
    }
  },
} satisfies ExportedHandler<Env>;
