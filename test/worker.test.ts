import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetTokenCacheForTests } from "../src/deezer/auth";
import type { Env } from "../src/env";
import { resetGwTokenCacheForTests } from "../src/gw/client";
import { resetStreamUrlCacheForTests, resolveTrackStreamUrl } from "../src/handlers/tracks";
import worker from "../src/index";

const executionContext = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as ExecutionContext;

const env: Env = { DEEZER_ARL: "test-arl" };

function base64url(value: string): string {
  return btoa(value).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function makeJwt(): string {
  const expiresAt = Math.floor(Date.now() / 1000) + 3600;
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

function stubUpstream(pipeResponse: () => Response): ReturnType<typeof vi.fn> {
  const jwt = makeJwt();
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith("https://auth.deezer.com/")) {
      return new Response(JSON.stringify({ jwt }), {
        status: 200,
        headers: { "Content-Type": "text/plain" },
      });
    }
    if (url === "https://pipe.deezer.com/api") {
      return pipeResponse();
    }
    if (url.startsWith("https://media.deezer.com/")) {
      return jsonResponse({
        data: [{ media: [{ sources: [{ url: "https://cdn.example.com/stream/123" }] }] }],
      });
    }
    if (url.startsWith("https://www.deezer.com/")) {
      const gwUrl = new URL(url);
      if (gwUrl.searchParams.get("method") === "deezer.getUserData") {
        return new Response(
          JSON.stringify({
            error: [],
            results: { checkForm: "csrf-token", USER: { USER_ID: 1, OPTIONS: { license_token: "license-token" } } },
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        );
      }
      return jsonResponse({ error: [], results: null });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function stubGw(result: unknown): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url,
    );
    if (url.hostname === "www.deezer.com") {
      if (url.searchParams.get("method") === "deezer.getUserData") {
        return new Response(
          JSON.stringify({
            error: [],
            results: { checkForm: "csrf-token", USER: { USER_ID: 1, OPTIONS: { license_token: "license-token" } } },
          }),
          {
            status: 200,
            headers: {
              "Content-Type": "application/json",
              "Set-Cookie": "sid=test-sid; Path=/; Domain=.deezer.com; HttpOnly",
            },
          },
        );
      }
      return jsonResponse({ error: [], results: result });
    }
    if (url.hostname === "media.deezer.com") {
      return jsonResponse({
        data: [{ media: [{ sources: [{ url: "https://cdn.example.com/stream/123" }] }] }],
      });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

async function call(
  path: string,
  init: RequestInit = {},
  requestEnv: Env = env,
): Promise<Response> {
  return worker.fetch(new Request(`https://proxy.test${path}`, init), requestEnv, executionContext);
}

beforeEach(() => {
  resetTokenCacheForTests();
  resetGwTokenCacheForTests();
  resetStreamUrlCacheForTests();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("GET /v2/tracks/{trackId}", () => {
  it("proxies a track and authenticates upstream", async () => {
    const fetchMock = stubUpstream(() =>
      jsonResponse({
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
      }),
    );

    const response = await call("/v2/tracks/123");
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      data: { id: string; streamUrl: string | null; mediaToken: string | null; artists: unknown[] };
    };
    expect(body.data.id).toBe("123");
    expect(body.data.streamUrl).toBe("https://cdn.example.com/stream/123");
    expect(body.data.mediaToken).toBe("pipe-token-123");
    expect(body.data.artists).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(4);

    // The gw-light session (license token) and the Pipe query run in
    // parallel, so the calls are located by URL rather than by position.
    const pipeCall = fetchMock.mock.calls.find((call) =>
      String(call[0]).includes("pipe.deezer.com"),
    );
    const pipeInit = pipeCall?.[1] as RequestInit | undefined;
    expect(new Headers(pipeInit?.headers).get("Authorization")).toMatch(/^Bearer /);
  });

  it("maps an upstream not-found to a 404 problem", async () => {
    stubUpstream(() =>
      jsonResponse({
        data: { track: null },
        errors: [
          { message: "Track not found", extensions: { code: "ERR_TRACK_NOT_FOUND" } },
        ],
      }),
    );

    const response = await call("/v2/tracks/999");
    expect(response.status).toBe(404);
    expect(response.headers.get("Content-Type")).toContain("application/problem+json");

    const body = (await response.json()) as { code: string; status: number; requestId: string };
    expect(body).toMatchObject({ code: "not_found", status: 404 });
    expect(body.requestId).toBeTruthy();
    expect(response.headers.get("X-Request-Id")).toBe(body.requestId);
  });
});

describe("GET /v2/audiobooks/{audiobookId}", () => {
  it("proxies an audiobook with split contributors", async () => {
    stubUpstream(() =>
      jsonResponse({
        data: {
          audiobook: {
            id: "77",
            displayTitle: "A Book",
            duration: 3600,
            fansCount: 2,
            isExplicit: false,
            chaptersCount: 3,
            discsCount: 1,
            contributors: {
              edges: [
                { roles: ["AUTHOR"], node: { id: "1", name: "Author" } },
                { roles: ["NARRATOR"], node: { id: "2", name: "Narrator" } },
              ],
            },
          },
        },
      }),
    );

    const response = await call("/v2/audiobooks/77");
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      data: { title: string; authors: unknown[]; narrators: unknown[] };
    };
    expect(body.data.title).toBe("A Book");
    expect(body.data.authors).toEqual([{ id: "1", name: "Author" }]);
    expect(body.data.narrators).toEqual([{ id: "2", name: "Narrator" }]);
  });
});

describe("validation and routing", () => {
  it("rejects an invalid limit before calling upstream", async () => {
    const response = await call("/v2/search?q=daft&limit=0");
    expect(response.status).toBe(400);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("invalid_request");
  });

  it("returns 405 with an Allow header for the wrong method", async () => {
    const response = await call("/v2/search", { method: "POST" });
    expect(response.status).toBe(405);
    expect(response.headers.get("Allow")).toBe("GET, OPTIONS");
  });

  it("answers CORS preflight", async () => {
    const response = await call("/v2/search", {
      method: "OPTIONS",
      headers: { Origin: "https://example.com" },
    });
    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(response.headers.get("Access-Control-Allow-Methods")).toContain("GET");
  });
});

describe("GET /streamz/ upstream failure mapping", () => {
  const trackPipe = () =>
    jsonResponse({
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

  it("maps a CDN network failure on a closed-range probe to 502, not 500", async () => {
    // stubUpstream throws for any cdn.example.com fetch, simulating a CDN
    // network failure (DNS/TLS/reset) on Deezer's side.
    stubUpstream(trackPipe);

    const response = await call("/streamz/1812166782", {
      headers: { Range: "bytes=0-1" },
    });
    expect(response.status).toBe(502);
    expect(response.headers.get("Content-Type")).toContain("application/problem+json");
    const body = (await response.json()) as { code: string; status: number };
    expect(body).toMatchObject({ code: "upstream_error", status: 502 });
  });

  it("maps a CDN network failure on HEAD to 502, not 500", async () => {
    stubUpstream(trackPipe);

    const response = await call("/streamz/1812166782", { method: "HEAD" });
    expect(response.status).toBe(502);
    expect(response.headers.get("Content-Type")).toContain("application/problem+json");
  });
});

describe("/streamz/ media-token fallback (v2 -> v1)", () => {
  function stubStreamzUpstream(options: {
    pipe: () => Response;
    songGetData?: () => Response;
  }): ReturnType<typeof vi.fn> {
    const jwt = makeJwt();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith("https://auth.deezer.com/")) {
        return new Response(JSON.stringify({ jwt }), {
          status: 200,
          headers: { "Content-Type": "text/plain" },
        });
      }
      if (url === "https://pipe.deezer.com/api") {
        return options.pipe();
      }
      if (url.startsWith("https://media.deezer.com/")) {
        return jsonResponse({
          data: [{ media: [{ sources: [{ url: "https://cdn.example.com/stream/123" }] }] }],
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
        if (gwUrl.searchParams.get("method") === "song.getData") {
          return (
            options.songGetData?.() ??
            jsonResponse({
              error: [],
              results: { SNG_ID: "123", SNG_TITLE: "Song", TRACK_TOKEN: "gw-token-123" },
            })
          );
        }
        return jsonResponse({ error: [], results: null });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  const pipeTrack = () =>
    jsonResponse({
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

  function calledUrls(mock: ReturnType<typeof vi.fn>): string[] {
    return mock.mock.calls.map((call) =>
      typeof call[0] === "string"
        ? call[0]
        : call[0] instanceof URL
          ? call[0].toString()
          : call[0].url,
    );
  }

  it("uses the v2 (Pipe) source when it is healthy", async () => {
    const fetchMock = stubStreamzUpstream({ pipe: pipeTrack });

    const url = await resolveTrackStreamUrl(env, "123");
    expect(url).toBe("https://cdn.example.com/stream/123");

    const urls = calledUrls(fetchMock);
    expect(urls.some((entry) => entry.includes("method=song.getData"))).toBe(false);
  });

  it("falls back to the v1 (gw-light) source when v2 is rate limited", async () => {
    const fetchMock = stubStreamzUpstream({
      pipe: () => new Response("rate limited", { status: 429 }),
    });

    const url = await resolveTrackStreamUrl(env, "123");
    expect(url).toBe("https://cdn.example.com/stream/123");

    const urls = calledUrls(fetchMock);
    expect(urls.some((entry) => entry.includes("method=song.getData"))).toBe(true);
  });

  it("skips v2 entirely while it is rate limited (circuit breaker)", async () => {
    const fetchMock = stubStreamzUpstream({
      pipe: () => new Response("rate limited", { status: 429 }),
    });

    await resolveTrackStreamUrl(env, "123");
    const pipeCallsAfterFirst = calledUrls(fetchMock).filter((entry) =>
      entry.includes("pipe.deezer.com"),
    ).length;
    // The client retries a throttled request once before giving up.
    expect(pipeCallsAfterFirst).toBe(2);

    // Second track: v2 is in backoff, so Pipe is not called again.
    await resolveTrackStreamUrl(env, "456");
    const pipeCallsAfterSecond = calledUrls(fetchMock).filter((entry) =>
      entry.includes("pipe.deezer.com"),
    ).length;
    expect(pipeCallsAfterSecond).toBe(2);
  });

  it("surfaces the v2 rate limit when the v1 fallback also fails", async () => {
    stubStreamzUpstream({
      pipe: () => new Response("rate limited", { status: 429 }),
      songGetData: () => jsonResponse({ error: { DATA_ERROR: "No song data" }, results: null }),
    });

    const response = await call("/streamz/123");
    expect(response.status).toBe(429);
    expect(response.headers.get("Content-Type")).toContain("application/problem+json");
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("upstream_rate_limited");
  });

  it("returns 404 when neither source knows the track", async () => {
    stubStreamzUpstream({
      pipe: () => jsonResponse({ data: { track: null } }),
      songGetData: () => jsonResponse({ error: { DATA_ERROR: "No song data" }, results: null }),
    });

    const response = await call("/streamz/999");
    expect(response.status).toBe(404);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("not_found");
  });
});

describe("proxy API key", () => {
  const protectedEnv: Env = { ...env, PROXY_API_KEY: "secret" };

  it("rejects missing keys", async () => {
    const response = await call("/v2/search?q=daft", {}, protectedEnv);
    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toContain("Bearer");
  });

  it("gates /streamz/ too when a key is configured", async () => {
    // Stub the upstream so the authorised request fails fast (no 401) instead
    // of reaching the real Deezer endpoints.
    stubUpstream(() => jsonResponse({ data: { track: null } }));
    const missing = await call("/streamz/3135556", {}, protectedEnv);
    expect(missing.status).toBe(401);
    const wrongQuery = await call("/streamz/3135556?apiKey=nope", {}, protectedEnv);
    expect(wrongQuery.status).toBe(401);
    // Correct key via query passes the gate (fails later at upstream stub, not 401)
    const okQuery = await call("/streamz/3135556?apiKey=secret", {}, protectedEnv);
    expect(okQuery.status).not.toBe(401);
  });

  it("accepts a bearer key", async () => {
    stubUpstream(() =>
      jsonResponse({ data: { search: { results: { tracks: { edges: [] } } } } }),
    );

    const response = await call(
      "/v2/search?q=daft&type=track",
      { headers: { Authorization: "Bearer secret" } },
      protectedEnv,
    );
    expect(response.status).toBe(200);
  });

  it("accepts an X-Api-Key header", async () => {
    stubUpstream(() =>
      jsonResponse({ data: { search: { results: { artists: { edges: [] } } } } }),
    );

    const response = await call(
      "/v2/search?q=daft&type=artist",
      { headers: { "X-Api-Key": "secret" } },
      protectedEnv,
    );
    expect(response.status).toBe(200);
  });
});

describe("upstream failures", () => {
  it("maps a rejected ARL to 503", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("rejected", { status: 401 })),
    );

    const response = await call("/v2/tracks/1");
    expect(response.status).toBe(503);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("upstream_auth_failed");
  });

  it("maps upstream rate limiting to 429 and forwards Retry-After", async () => {
    stubUpstream(
      () => new Response("slow down", { status: 429, headers: { "Retry-After": "12" } }),
    );

    const response = await call("/v2/tracks/1");
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("12");
  });

  it("maps a GraphQL-level rate limit to 429", async () => {
    stubUpstream(() =>
      jsonResponse({
        data: null,
        errors: [
          {
            message: "Rate limit exceeded",
            type: "RateLimitExceeded",
            extensions: { type: "RateLimitExceeded" },
          },
        ],
      }),
    );

    const response = await call("/v2/tracks/1");
    expect(response.status).toBe(429);
    expect(response.headers.get("Content-Type")).toContain("application/problem+json");
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("upstream_rate_limited");
  });
});

describe("BPM exposure", () => {
  it("reports the BPM and gain of a v2 track detail", async () => {
    stubUpstream(() =>
      jsonResponse({
        data: {
          track: {
            id: "123",
            title: "Song",
            duration: 200,
            isExplicit: false,
            ISRC: null,
            bpm: 186.23,
            gain: -8.2,
            media: { token: { payload: "pipe-token-123" } },
            diskInfo: { diskNumber: 1, trackNumber: 1 },
            album: null,
            contributors: { edges: [] },
            releaseDate: null,
            popularity: null,
          },
        },
      }),
    );

    const response = await call("/v2/tracks/123");
    expect(response.status).toBe(200);

    const body = (await response.json()) as { data: { bpm: number | null; gain: number | null } };
    expect(body.data.bpm).toBe(186.23);
    expect(body.data.gain).toBe(-8.2);
  });

  it("reports the BPM of a v2 search result", async () => {
    const fetchMock = stubUpstream(() =>
      jsonResponse({
        data: {
          search: {
            results: {
              tracks: {
                edges: [
                  {
                    node: {
                      id: "123",
                      title: "Song",
                      duration: 200,
                      isExplicit: false,
                      ISRC: null,
                      bpm: 170.8,
                      gain: -7.1,
                      diskInfo: { diskNumber: 1, trackNumber: 1 },
                      album: null,
                      contributors: { edges: [] },
                    },
                  },
                ],
              },
            },
          },
        },
      }),
    );

    const response = await call("/v2/search?q=song&type=track");
    expect(response.status).toBe(200);

    const body = (await response.json()) as { data: { tracks: { bpm: number | null }[] } };
    expect(body.data.tracks[0]?.bpm).toBe(170.8);

    // The search fragment has to ask for the BPM, otherwise it never arrives.
    const pipeBody = JSON.parse(
      String((fetchMock.mock.calls[1]?.[1] as RequestInit).body),
    ) as { query: string };
    expect(pipeBody.query).toMatch(/\n\s*bpm\n/);
  });
});

describe("meta endpoints", () => {
  it("reports health", async () => {
    const response = await call("/healthz");
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      status: string;
      credentialsConfigured: boolean;
    };
    expect(body).toEqual(
      expect.objectContaining({ status: "ok", credentialsConfigured: true }),
    );
  });

  it("serves the OpenAPI document", async () => {
    const response = await call("/openapi.yaml");
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("application/yaml");
    expect(await response.text()).toContain("openapi: 3.1.0");
  });
});

describe("GET /v1 (gw-light)", () => {
  it("proxies a track with a gw-light session token", async () => {
    const fetchMock = stubGw({
      SNG_ID: "123",
      SNG_TITLE: "Song",
      DURATION: 200,
      TRACK_TOKEN: "gw-token-123",
      PREVIEW_URL: "https://example.invalid/stream/123",
      ARTISTS: [{ ART_ID: "7", ART_NAME: "Artist" }],
    });

    const response = await call("/v1/tracks/123");
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      data: { id: string; streamUrl: string | null; mediaToken: string | null; artists: unknown[] };
    };
    expect(body.data.id).toBe("123");
    expect(body.data.streamUrl).toBe("https://cdn.example.com/stream/123");
    expect(body.data.mediaToken).toBe("gw-token-123");
    expect(body.data.artists).toEqual([{ id: "7", name: "Artist" }]);

    const gwUrl = new URL(String(fetchMock.mock.calls[1]?.[0]));
    expect(gwUrl.searchParams.get("method")).toBe("song.getData");
    expect(gwUrl.searchParams.get("api_token")).toBe("csrf-token");

    const gwHeaders = new Headers(
      fetchMock.mock.calls[1]?.[1]?.headers as HeadersInit | undefined,
    );
    expect(gwHeaders.get("Cookie")).toContain("sid=test-sid");
  });

  it("maps a playlist detail from deezer.pagePlaylist", async () => {
    stubGw({
      DATA: {
        PLAYLIST_ID: "5",
        TITLE: "Mix",
        DESCRIPTION: null,
        PLAYLIST_PICTURE: null,
        NB_SONG: 2,
        DURATION: 100,
        PARENT_USER_ID: 11,
        PARENT_USERNAME: "Alex",
      },
      SONGS: { data: [], total: 0 },
    });

    const response = await call("/v1/playlists/5");
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      data: { id: string; title: string; owner: { id: string; name: string } };
    };
    expect(body.data).toMatchObject({
      id: "5",
      title: "Mix",
      owner: { id: "11", name: "Alex" },
    });
  });

  it("searches through deezer.pageSearch", async () => {
    stubGw({
      TRACK: {
        data: [
          {
            SNG_ID: "1",
            SNG_TITLE: "Song",
            DURATION: 100,
            ARTISTS: [{ ART_ID: "7", ART_NAME: "Artist" }],
          },
        ],
      },
      ARTIST: { data: [{ ART_ID: "7", ART_NAME: "Artist", NB_FAN: 5 }] },
      ALBUM: {
        data: [
          {
            ALB_ID: "9",
            ALB_TITLE: "Album",
            ARTISTS: [{ ART_ID: "7", ART_NAME: "Artist" }],
            NUMBER_TRACK: 1,
          },
        ],
      },
      PLAYLIST: { data: [{ PLAYLIST_ID: "5", TITLE: "Mix", NB_SONG: 3 }] },
      SHOW: { data: [{ SHOW_ID: "10", SHOW_NAME: "Show" }] },
      EPISODE: {
        data: [{ EPISODE_ID: "20", EPISODE_TITLE: "Ep", SHOW_ID: "10", SHOW_NAME: "Show" }],
      },
      LIVESTREAM: { data: [{ LIVESTREAM_ID: "30", LIVESTREAM_TITLE: "Live" }] },
    });

    const response = await call("/v1/search?q=daft&limit=10");
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      data: {
        tracks: unknown[];
        albums: unknown[];
        artists: unknown[];
        playlists: unknown[];
        podcasts: unknown[];
        episodes: unknown[];
        livestreams: unknown[];
      };
    };
    expect(body.data.tracks).toHaveLength(1);
    expect(body.data.albums).toHaveLength(1);
    expect(body.data.artists).toHaveLength(1);
    expect(body.data.playlists).toHaveLength(1);
    expect(body.data.podcasts).toHaveLength(1);
    expect(body.data.episodes).toHaveLength(1);
    expect(body.data.livestreams).toHaveLength(1);
  });

  it("maps a gw-light not-found error to 404", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url,
        );
        if (url.searchParams.get("method") === "deezer.getUserData") {
          return jsonResponse({
            error: [],
            results: { checkForm: "csrf-token", USER: { USER_ID: 1, OPTIONS: { license_token: "license-token" } } },
          });
        }
        return jsonResponse({ error: { DATA_ERROR: "No song data" }, results: null });
      }),
    );

    const response = await call("/v1/tracks/999");
    expect(response.status).toBe(404);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("not_found");
  });

  it("rejects a non-numeric gw-light cursor", async () => {
    stubGw({ PLAYLIST_ID: "5", SONGS: [] });

    const response = await call("/v1/playlists/5/tracks?after=abc");
    expect(response.status).toBe(400);
  });
});

describe("GET /v1 artist views", () => {
  /**
   * The artist endpoints ask gw-light for the small views of the artist
   * page instead of the ~1 MB page itself: the artist fields, the
   * biography, the albums, the top tracks and the related artists.
   */
  function stubArtistUpstream(
    results: Record<string, unknown>,
    errors: Record<string, unknown> = {},
  ): ReturnType<typeof vi.fn> {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url,
      );
      if (url.hostname === "www.deezer.com") {
        const method = url.searchParams.get("method") ?? "";
        if (method === "deezer.getUserData") {
          return jsonResponse({
            error: [],
            results: {
              checkForm: "csrf-token",
              USER: { USER_ID: 1, OPTIONS: { license_token: "license-token" } },
            },
          });
        }
        if (errors[method] !== undefined) {
          return jsonResponse({ error: errors[method], results: null });
        }
        return jsonResponse({ error: [], results: results[method] ?? null });
      }
      if (url.hostname === "media.deezer.com") {
        return jsonResponse({
          data: [{ media: [{ sources: [{ url: "https://cdn.example.com/stream/123" }] }] }],
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  function gwCalls(
    fetchMock: ReturnType<typeof vi.fn>,
    method: string,
  ): Array<{ url: URL; body: Record<string, unknown> }> {
    return fetchMock.mock.calls
      .map((call) => {
        const url = new URL(
          typeof call[0] === "string"
            ? call[0]
            : call[0] instanceof URL
              ? call[0].toString()
              : (call[0] as Request).url,
        );
        const init = call[1] as RequestInit | undefined;
        return {
          url,
          body: typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {},
        };
      })
      .filter((call) => call.url.searchParams.get("method") === method);
  }

  it("serves an artist from the field and biography views", async () => {
    const fetchMock = stubArtistUpstream({
      "artist.getData": {
        ART_ID: "27",
        ART_NAME: "Daft Punk",
        ART_PICTURE: "picture-hash",
        NB_FAN: 5259719,
      },
      "deezer.pageArtist": { BIO: { BIO: "<p>Schoolmates Thomas and Guy-Manuel...</p>" } },
    });

    const response = await call("/v1/artists/27");
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      data: { id: string; name: string; fansCount: number; bio: string | null };
    };
    expect(body.data).toMatchObject({
      id: "27",
      name: "Daft Punk",
      fansCount: 5259719,
      bio: "<p>Schoolmates Thomas and Guy-Manuel...</p>",
    });

    // The biography is a tab of the artist page without its header: the
    // megabyte-sized sections (top tracks, albums) are not fetched at all.
    const pageCalls = gwCalls(fetchMock, "deezer.pageArtist");
    expect(pageCalls).toHaveLength(1);
    expect(pageCalls[0]?.body).toMatchObject({ art_id: "27", tab: 7, header: false });
    expect(gwCalls(fetchMock, "artist.getData")).toHaveLength(1);
  });

  it("keeps serving the artist when the biography view fails", async () => {
    stubArtistUpstream(
      {
        "artist.getData": { ART_ID: "27", ART_NAME: "Daft Punk", ART_PICTURE: "hash" },
      },
      { "deezer.pageArtist": { DATA_ERROR: "artist::getBiography" } },
    );

    const response = await call("/v1/artists/27");
    expect(response.status).toBe(200);
    const body = (await response.json()) as { data: { id: string; bio: string | null } };
    expect(body.data.id).toBe("27");
    expect(body.data.bio).toBeNull();
  });

  it("pages the top tracks through artist.getTopTrack", async () => {
    const fetchMock = stubArtistUpstream({
      "artist.getData": { ART_ID: "27", ART_NAME: "Daft Punk", ART_PICTURE: "hash" },
      "artist.getTopTrack": {
        data: [
          { SNG_ID: "1", SNG_TITLE: "One", DURATION: 100 },
          { SNG_ID: "2", SNG_TITLE: "Two", DURATION: 120 },
        ],
        total: 100,
      },
    });

    const response = await call("/v1/artists/27/top-tracks?limit=2");
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      data: Array<{ id: string }>;
      page: { hasNextPage: boolean; nextCursor: string | null };
    };
    expect(body.data.map((track) => track.id)).toEqual(["1", "2"]);
    expect(body.page).toEqual({ hasNextPage: true, nextCursor: "2" });

    const topTrackCalls = gwCalls(fetchMock, "artist.getTopTrack");
    expect(topTrackCalls).toHaveLength(1);
    expect(topTrackCalls[0]?.body).toMatchObject({ art_id: "27", start: 0, nb: 2 });
  });

  it("serves the artist albums from the header-less artist page", async () => {
    const fetchMock = stubArtistUpstream({
      "artist.getData": { ART_ID: "27", ART_NAME: "Daft Punk", ART_PICTURE: "hash" },
      "deezer.pageArtist": {
        ALBUMS: {
          data: [
            {
              ALB_ID: "302127",
              ALB_TITLE: "Discovery",
              ALB_PICTURE: "album-hash",
              ARTISTS: [{ ART_ID: "27", ART_NAME: "Daft Punk" }],
              DIGITAL_RELEASE_DATE: "2001-03-07",
            },
          ],
        },
      },
    });

    const response = await call("/v1/artists/27/albums");
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      data: Array<{ id: string; title: string; releaseDate: string | null }>;
    };
    expect(body.data[0]).toMatchObject({ id: "302127", title: "Discovery", releaseDate: "2001-03-07" });

    const pageCalls = gwCalls(fetchMock, "deezer.pageArtist");
    expect(pageCalls).toHaveLength(1);
    expect(pageCalls[0]?.body).toMatchObject({ art_id: "27", tab: 0, header: false });
  });

  it("pages the related artists through artist.getRelated", async () => {
    const fetchMock = stubArtistUpstream({
      "artist.getData": { ART_ID: "27", ART_NAME: "Daft Punk", ART_PICTURE: "hash" },
      "artist.getRelated": {
        data: [{ ART_ID: "6404", ART_NAME: "Justice", ART_PICTURE: "hash" }],
        total: 20,
      },
    });

    const response = await call("/v1/artists/27/related?limit=1");
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      data: Array<{ id: string; name: string }>;
      page: { hasNextPage: boolean; nextCursor: string | null };
    };
    expect(body.data).toEqual([
      { id: "6404", name: "Justice", picture: expect.any(String), pictureLarge: expect.any(String), fansCount: 0 },
    ]);
    expect(body.page).toEqual({ hasNextPage: true, nextCursor: "1" });

    const relatedCalls = gwCalls(fetchMock, "artist.getRelated");
    expect(relatedCalls).toHaveLength(1);
    expect(relatedCalls[0]?.body).toMatchObject({ id: "27", start: 0, nb: 1 });
  });

  it("maps a missing artist to 404", async () => {
    stubArtistUpstream({}, { "artist.getData": { DATA_ERROR: "No artist data" } });

    const response = await call("/v1/artists/999999999");
    expect(response.status).toBe(404);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("not_found");
  });
});
