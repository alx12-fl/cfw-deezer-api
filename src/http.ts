export const PROBLEM_CONTENT_TYPE = "application/problem+json";

export interface ProblemBody {
  type: string;
  title: string;
  status: number;
  code: string;
  detail?: string;
  instance?: string;
  requestId?: string;
}

export interface ApiErrorOptions {
  title?: string;
  detail?: string;
  headers?: HeadersInit;
}

const STATUS_TITLES: Record<number, string> = {
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
  429: "Too Many Requests",
  500: "Internal Server Error",
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Timeout",
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly title: string;
  readonly detail: string | undefined;
  readonly headers: Headers;

  constructor(status: number, code: string, options: ApiErrorOptions = {}) {
    const title = options.title ?? STATUS_TITLES[status] ?? "Error";
    super(options.detail ?? title);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.title = title;
    this.detail = options.detail;
    this.headers = new Headers(options.headers);
  }
}

export function badRequest(detail: string): ApiError {
  return new ApiError(400, "invalid_request", { detail });
}

export function unauthorized(detail: string): ApiError {
  return new ApiError(401, "unauthorized", {
    detail,
    headers: { "WWW-Authenticate": 'Bearer realm="deezer-pipe-proxy"' },
  });
}

export function notFound(resource: string, id?: string): ApiError {
  return new ApiError(404, "not_found", {
    detail: id === undefined ? `${resource} was not found.` : `${resource} '${id}' was not found.`,
  });
}

export function methodNotAllowed(allow: readonly string[]): ApiError {
  return new ApiError(405, "method_not_allowed", {
    detail: "This method is not supported for the requested resource.",
    headers: { Allow: allow.join(", ") },
  });
}

export function json(data: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json; charset=utf-8");
  }
  return new Response(JSON.stringify(data), { ...init, headers });
}

export function problemResponse(error: ApiError, request: Request, requestId: string): Response {
  const body: ProblemBody = {
    type: `urn:deezer-pipe-proxy:error:${error.code}`,
    title: error.title,
    status: error.status,
    code: error.code,
    instance: new URL(request.url).pathname,
    requestId,
    ...(error.detail === undefined ? {} : { detail: error.detail }),
  };

  const headers = new Headers(error.headers);
  headers.set("Content-Type", `${PROBLEM_CONTENT_TYPE}; charset=utf-8`);
  headers.set("Cache-Control", "no-store");

  return new Response(JSON.stringify(body), { status: error.status, headers });
}

function appendVary(headers: Headers, value: string): void {
  const values = (headers.get("Vary") ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  if (!values.some((entry) => entry.toLowerCase() === value.toLowerCase())) {
    values.push(value);
  }
  headers.set("Vary", values.join(", "));
}

export function applyCommonHeaders(
  response: Response,
  env: { CORS_ORIGIN?: string; PROXY_API_KEY?: string },
): Response {
  const headers = new Headers(response.headers);
  const origin = env.CORS_ORIGIN ?? "*";

  headers.set("Access-Control-Allow-Origin", origin);
  if (origin !== "*") {
    appendVary(headers, "Origin");
  }
  headers.set("Access-Control-Expose-Headers", "X-Request-Id, X-Cache, Retry-After");

  if (!headers.has("Cache-Control")) {
    headers.set(
      "Cache-Control",
      env.PROXY_API_KEY === undefined ? "public, max-age=60" : "private, max-age=60",
    );
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function preflightResponse(env: { CORS_ORIGIN?: string }): Response {
  const origin = env.CORS_ORIGIN ?? "*";
  const headers = new Headers({
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Api-Key",
    "Access-Control-Max-Age": "86400",
  });
  if (origin !== "*") {
    headers.set("Vary", "Origin");
  }
  return new Response(null, { status: 204, headers });
}
