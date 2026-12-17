import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetTokenCacheForTests } from "../src/deezer/auth";
import type { Env } from "../src/env";
import { resetGwTokenCacheForTests } from "../src/gw/client";
import worker from "../src/index";

const pending: Promise<unknown>[] = [];

const executionContext = {
  waitUntil: (promise: Promise<unknown>) => {
    pending.push(promise);
  },
  passThroughOnException: () => {},
} as unknown as ExecutionContext;

const env: Env = { DEEZER_ARL: "test-arl" };

function base64url(value: string): string {
  return btoa(value).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function makeJwt(expiresInSeconds = 3600): string {
  const expiresAt = Math.floor(Date.now() / 1000) + expiresInSeconds;
  return `${base64url(JSON.stringify({ alg: "none" }))}.${base64url(
    JSON.stringify({ exp: expiresAt, userId: "1" }),
  )}.signature`;
}

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
    ...init,
  });
}

/** A minimal in-memory stand-in for the Workers Cache API. */
function stubCache(): { store: Map<string, Response> } {
  const store = new Map<string, Response>();
  vi.stubGlobal("caches", {
    default: {
      async match(request: Request | string): Promise<Response | undefined> {
        const url = typeof request === "string" ? request : request.url;
        const hit = store.get(url);
        return hit === undefined ? undefined : hit.clone();
      },
      async put(request: Request | string, response: Response): Promise<void> {
        const url = typeof request === "string" ? request : request.url;
        const body = await response.text();
        store.set(
          url,
          new Response(body, { status: response.status, headers: response.headers }),
        );
      },
    },
  });
  return { store };
}

function stubPipe(options: {
  auth?: () => Response;
  pipe?: (attempt: number) => Response;
}): ReturnType<typeof vi.fn> {
  const jwt = makeJwt();
  let pipeAttempts = 0;
  let authAttempts = 0;

  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith("https://auth.deezer.com/")) {
      authAttempts += 1;
      return options.auth?.() ?? new Response(JSON.stringify({ jwt }), { status: 200 });
    }
    if (url === "https://pipe.deezer.com/api") {
      pipeAttempts += 1;
      return (
        options.pipe?.(pipeAttempts) ??
        jsonResponse({
          data: {
            track: {
              id: "123",
              title: "Song",
              duration: 200,
              isExplicit: false,
              ISRC: null,
              bpm: 120,
              gain: -8,
              media: { token: { payload: "pipe-token-123" } },
              diskInfo: { diskNumber: 1, trackNumber: 1 },
              album: null,
              contributors: { edges: [] },
              releaseDate: null,
              popularity: null,
            },
          },
        })
      );
    }
    if (url.startsWith("https://www.deezer.com/")) {
      const gwUrl = new URL(url);
      const method = gwUrl.searchParams.get("method");
      if (method === "deezer.getUserData") {
        return jsonResponse({
          error: [],
          results: {
            checkForm: "csrf-token",
            USER: { USER_ID: 1, OPTIONS: { license_token: "license-token" } },
            OFFER_ID: 1,
            OFFER_NAME: "Deezer Premium",
            OFFER_ELIGIBILITIES: ["LYRICS"],
            COUNTRY: "US",
          },
        });
      }
      if (method === "song.getData") {
        return jsonResponse({
          error: [],
          results: { SNG_ID: "123", SNG_TITLE: "Song", DURATION: 200, TRACK_TOKEN: "gw-token-123" },
        });
      }
      return jsonResponse({ error: [], results: null });
    }
    if (url.startsWith("https://media.deezer.com/")) {
      return jsonResponse({
        data: [{ media: [{ sources: [{ url: "https://cdn.example.com/stream/123" }] }] }],
      });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

async function call(path: string): Promise<Response> {
  return worker.fetch(new Request(`https://proxy.test${path}`), env, executionContext);
}

beforeEach(() => {
  resetTokenCacheForTests();
  resetGwTokenCacheForTests();
  pending.length = 0;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("upstream throttling resilience", () => {
  it("retries a throttled Pipe request once and succeeds", async () => {
    const fetchMock = stubPipe({
      pipe: (attempt) =>
        attempt === 1
          ? new Response("rate limited", { status: 429 })
          : jsonResponse({
              data: {
                track: {
                  id: "123",
                  title: "Song",
                  duration: 200,
                  isExplicit: false,
                  ISRC: null,
                  bpm: 120,
                  gain: -8,
                  media: { token: { payload: "pipe-token-123" } },
                  diskInfo: { diskNumber: 1, trackNumber: 1 },
                  album: null,
                  contributors: { edges: [] },
                  releaseDate: null,
                  popularity: null,
                },
              },
            }),
    });

    const response = await call("/v2/tracks/123");
    expect(response.status).toBe(200);

    const pipeCalls = fetchMock.mock.calls.filter((call) =>
      String(call[0]).includes("pipe.deezer.com"),
    );
    expect(pipeCalls).toHaveLength(2);
  });

  it("keeps returning 429 with Retry-After when the retry is throttled too", async () => {
    stubPipe({
      pipe: () => new Response("rate limited", { status: 429, headers: { "Retry-After": "12" } }),
    });

    const response = await call("/v2/tracks/123");
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("12");

    const body = (await response.json()) as { code: string; detail: string };
    expect(body.code).toBe("upstream_rate_limited");
    expect(body.detail).toContain("Pipe API");
  });

  it("names the authentication endpoint when the JWT exchange is throttled", async () => {
    stubPipe({
      auth: () => new Response("rate limited", { status: 429 }),
    });

    const response = await call("/v2/tracks/123");
    expect(response.status).toBe(429);

    const body = (await response.json()) as { code: string; detail: string };
    expect(body.code).toBe("upstream_rate_limited");
    expect(body.detail).toContain("authentication endpoint");
  });

  it("retries the throttled JWT exchange once", async () => {
    let authCalls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith("https://auth.deezer.com/")) {
        authCalls += 1;
        return authCalls === 1
          ? new Response("rate limited", { status: 429 })
          : new Response(JSON.stringify({ jwt: makeJwt() }), { status: 200 });
      }
      if (url === "https://pipe.deezer.com/api") {
        return jsonResponse({
          data: {
            track: {
              id: "123",
              title: "Song",
              duration: 200,
              isExplicit: false,
              ISRC: null,
              bpm: 120,
              gain: -8,
              media: { token: { payload: "pipe-token-123" } },
              diskInfo: { diskNumber: 1, trackNumber: 1 },
              album: null,
              contributors: { edges: [] },
              releaseDate: null,
              popularity: null,
            },
          },
        });
      }
      if (url.startsWith("https://www.deezer.com/")) {
        const gwUrl = new URL(url);
        if (gwUrl.searchParams.get("method") === "deezer.getUserData") {
          return jsonResponse({
            error: [],
            results: {
              checkForm: "csrf-token",
              USER: { USER_ID: 1, OPTIONS: { license_token: "license-token" } },
            },
          });
        }
        return jsonResponse({ error: [], results: null });
      }
      if (url.startsWith("https://media.deezer.com/")) {
        return jsonResponse({
          data: [{ media: [{ sources: [{ url: "https://cdn.example.com/stream/123" }] }] }],
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await call("/v2/tracks/123");
    expect(response.status).toBe(200);
    expect(authCalls).toBe(2);
  });
});

describe("shared JWT cache", () => {
  it("reuses the cached JWT after the isolate cache was dropped", async () => {
    const { store } = stubCache();
    const fetchMock = stubPipe({});

    const first = await call("/v2/tracks/123");
    expect(first.status).toBe(200);

    // The JWT is now in the shared cache.
    expect([...store.keys()]).toContain("https://internal.deezer-proxy/pipe-jwt");

    // A cold isolate starts without the in-memory token.
    resetTokenCacheForTests();

    const second = await call("/v2/tracks/123");
    expect(second.status).toBe(200);

    const authCalls = fetchMock.mock.calls.filter((call) =>
      String(call[0]).includes("auth.deezer.com"),
    );
    expect(authCalls).toHaveLength(1);
  });
});

describe("/v2 edge cache", () => {
  it("serves a repeated request from the edge cache", async () => {
    stubCache();
    const fetchMock = stubPipe({});

    const first = await call("/v2/tracks/123");
    expect(first.status).toBe(200);
    await Promise.all(pending);
    const second = await call("/v2/tracks/123");
    expect(second.status).toBe(200);

    const pipeCalls = fetchMock.mock.calls.filter((call) =>
      String(call[0]).includes("pipe.deezer.com"),
    );
    expect(pipeCalls).toHaveLength(1);
  });

  it("can be disabled with V2_CACHE_TTL=0", async () => {
    stubCache();
    const fetchMock = stubPipe({});

    const noCacheEnv: Env = { ...env, V2_CACHE_TTL: "0" };
    await worker.fetch(new Request("https://proxy.test/v2/tracks/123"), noCacheEnv, executionContext);
    await worker.fetch(new Request("https://proxy.test/v2/tracks/123"), noCacheEnv, executionContext);

    const pipeCalls = fetchMock.mock.calls.filter((call) =>
      String(call[0]).includes("pipe.deezer.com"),
    );
    expect(pipeCalls).toHaveLength(2);
  });
});

describe("/v1 edge cache", () => {
  it("serves a repeated request from the edge cache", async () => {
    stubCache();
    const fetchMock = stubPipe({});

    const first = await call("/v1/tracks/123");
    expect(first.status).toBe(200);
    await Promise.all(pending);
    const second = await call("/v1/tracks/123");
    expect(second.status).toBe(200);

    const gwCalls = fetchMock.mock.calls.filter((call) =>
      String(call[0]).includes("www.deezer.com"),
    );
    // One session call plus one song.getData call, then nothing.
    expect(gwCalls).toHaveLength(2);
  });

  it("can be disabled with V1_CACHE_TTL=0", async () => {
    stubCache();
    const fetchMock = stubPipe({});

    const noCacheEnv: Env = { ...env, V1_CACHE_TTL: "0" };
    await worker.fetch(new Request("https://proxy.test/v1/tracks/123"), noCacheEnv, executionContext);
    await worker.fetch(new Request("https://proxy.test/v1/tracks/123"), noCacheEnv, executionContext);

    const gwCalls = fetchMock.mock.calls.filter((call) =>
      String(call[0]).includes("www.deezer.com"),
    );
    expect(gwCalls.length).toBeGreaterThan(2);
  });
});

describe("shared gw-light session", () => {
  it("reuses the cached session after the isolate cache was dropped", async () => {
    const { store } = stubCache();
    const fetchMock = stubPipe({});

    const first = await call("/v1/tracks/123");
    expect(first.status).toBe(200);
    await Promise.all(pending);

    expect([...store.keys()]).toContain("https://internal.deezer-proxy/gw-session");

    // A cold isolate starts without the in-memory session.
    resetGwTokenCacheForTests();

    const second = await call("/v1/tracks/123");
    expect(second.status).toBe(200);

    const sessionCalls = fetchMock.mock.calls.filter(
      (call) =>
        String(call[0]).includes("www.deezer.com") &&
        String(call[0]).includes("deezer.getUserData"),
    );
    expect(sessionCalls).toHaveLength(1);
  });
});

describe("auth endpoint backoff", () => {
  it("stops calling the throttled exchange and answers with 429 right away", async () => {
    let authCalls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith("https://auth.deezer.com/")) {
        authCalls += 1;
        return new Response("slow down", { status: 429, headers: { "Retry-After": "12" } });
      }
      if (url === "https://pipe.deezer.com/api") {
        return jsonResponse({ data: { track: null } });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const first = await call("/v2/tracks/123");
    expect(first.status).toBe(429);
    expect(first.headers.get("Retry-After")).toBe("12");
    // One call, one retry.
    expect(authCalls).toBe(2);

    // The next request is answered without calling the throttled endpoint.
    const started = Date.now();
    const second = await call("/v2/tracks/123");
    expect(second.status).toBe(429);
    expect(second.headers.get("Retry-After")).toBe("12");
    expect(Date.now() - started).toBeLessThan(200);
    expect(authCalls).toBe(2);
  });

  it("shares the cool-down with the other isolates of the colo", async () => {
    stubCache();
    let authCalls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith("https://auth.deezer.com/")) {
        authCalls += 1;
        return new Response("slow down", { status: 429, headers: { "Retry-After": "12" } });
      }
      if (url === "https://pipe.deezer.com/api") {
        return jsonResponse({ data: { track: null } });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const first = await call("/v2/tracks/123");
    expect(first.status).toBe(429);
    expect(authCalls).toBe(2);

    // A cold isolate starts without the in-memory cool-down, but the colo
    // wide one is shared through the Cache API.
    resetTokenCacheForTests();

    const second = await call("/v2/tracks/123");
    expect(second.status).toBe(429);
    expect(second.headers.get("Retry-After")).toBe("12");
    expect(authCalls).toBe(2);
  });
});

describe("cold path latency", () => {
  it("overlaps the gw-light session with the Pipe query", async () => {
    // Both upstream calls have to be in flight at the same time: each one
    // waits until the other has started, so a sequential implementation
    // deadlocks and the test times out.
    let started = 0;
    let release: () => void = () => {};
    const bothStarted = new Promise<void>((resolve) => {
      release = () => {
        started += 1;
        if (started >= 2) resolve();
      };
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith("https://auth.deezer.com/")) {
        return jsonResponse({ jwt: makeJwt() });
      }
      if (url === "https://pipe.deezer.com/api") {
        release();
        await bothStarted;
        return jsonResponse({
          data: {
            track: {
              id: "123",
              title: "Song",
              duration: 200,
              isExplicit: false,
              ISRC: null,
              media: { token: { payload: "pipe-token-123" } },
              diskInfo: { diskNumber: 1, trackNumber: 1 },
              album: null,
              contributors: { edges: [] },
              releaseDate: null,
              popularity: null,
            },
          },
        });
      }
      if (url.startsWith("https://www.deezer.com/")) {
        release();
        await bothStarted;
        return jsonResponse({
          error: [],
          results: {
            checkForm: "csrf-token",
            USER: { USER_ID: 1, OPTIONS: { license_token: "license-token" } },
            OFFER_ID: 1,
            OFFER_NAME: "Deezer Premium",
            OFFER_ELIGIBILITIES: ["LYRICS"],
            COUNTRY: "US",
          },
        });
      }
      if (url.startsWith("https://media.deezer.com/")) {
        return jsonResponse({
          data: [{ media: [{ sources: [{ url: "https://cdn.example.com/stream/123" }] }] }],
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await call("/v2/tracks/123");
    expect(response.status).toBe(200);
    const body = (await response.json()) as { data: { streamUrl: string | null } };
    expect(body.data.streamUrl).toBe("https://cdn.example.com/stream/123");
  });

  it("renews a JWT that is about to expire without blocking the request", async () => {
    stubCache();
    let authCalls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith("https://auth.deezer.com/")) {
        authCalls += 1;
        if (authCalls > 1) {
          // The renewal is slow: a request that waits for it would show up
          // in the response time.
          await new Promise((resolve) => setTimeout(resolve, 300));
        }
        // A JWT that is still valid for a minute: it must be used right away
        // and renewed in the background.
        return jsonResponse({ jwt: makeJwt(60) });
      }
      if (url === "https://pipe.deezer.com/api") {
        return jsonResponse({
          data: {
            track: {
              id: "123",
              title: "Song",
              duration: 200,
              isExplicit: false,
              ISRC: null,
              media: { token: { payload: "pipe-token-123" } },
              diskInfo: { diskNumber: 1, trackNumber: 1 },
              album: null,
              contributors: { edges: [] },
              releaseDate: null,
              popularity: null,
            },
          },
        });
      }
      if (url.startsWith("https://www.deezer.com/")) {
        return jsonResponse({
          error: [],
          results: {
            checkForm: "csrf-token",
            USER: { USER_ID: 1, OPTIONS: { license_token: "license-token" } },
            OFFER_ID: 1,
            OFFER_NAME: "Deezer Premium",
            OFFER_ELIGIBILITIES: ["LYRICS"],
            COUNTRY: "US",
          },
        });
      }
      if (url.startsWith("https://media.deezer.com/")) {
        return jsonResponse({
          data: [{ media: [{ sources: [{ url: "https://cdn.example.com/stream/123" }] }] }],
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const response = await call("/v2/tracks/123");
    expect(response.status).toBe(200);
    expect(authCalls).toBe(1);

    // The next request uses the token it has; the renewal happens in the
    // background instead of on the request path.
    const noCacheEnv: Env = { ...env, V2_CACHE_TTL: "0" };
    const started = Date.now();
    const second = await worker.fetch(
      new Request("https://proxy.test/v2/tracks/123"),
      noCacheEnv,
      executionContext,
    );
    const elapsed = Date.now() - started;
    expect(second.status).toBe(200);
    expect(elapsed).toBeLessThan(200);

    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(authCalls).toBe(2);
  });
});
