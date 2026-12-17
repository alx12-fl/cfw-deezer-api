import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetTokenCacheForTests } from "../src/deezer/auth";
import type { Env } from "../src/env";
import { resetGwTokenCacheForTests } from "../src/gw/client";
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

/** Stubs the Pipe GraphQL upstream; `handler` receives the query body. */
function stubPipe(handler: (body: { query: string; variables: Record<string, unknown> }) => Response) {
  const jwt = makeJwt();
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith("https://auth.deezer.com/")) {
      return new Response(JSON.stringify({ jwt }), {
        status: 200,
        headers: { "Content-Type": "text/plain" },
      });
    }
    if (url === "https://pipe.deezer.com/api") {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        query: string;
        variables: Record<string, unknown>;
      };
      return handler(body);
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** Stubs the legacy gw-light upstream; `handler` receives the called method. */
function stubGw(
  handler: (method: string) => Response,
  userData: Record<string, unknown> = {},
) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url,
    );
    if (url.hostname === "www.deezer.com") {
      const method = url.searchParams.get("method") ?? "";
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
            ...userData,
          },
        });
      }
      return handler(method);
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
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("GET /v2/lyrics/{trackId}", () => {
  it("maps the lyrics payload, including the synchronized timelines", async () => {
    const fetchMock = stubPipe(() =>
      jsonResponse({
        data: {
          track: {
            id: "136889400",
            title: "Starboy",
            hasSynchronizedLyrics: true,
            lyrics: {
              id: "30682231",
              text: "Starboy, we gon' be alright",
              copyright: "(c) 2016 Daft Life",
              writers: "Daft Punk",
              licence: "All rights reserved",
              synchronizedLines: [
                {
                  lrcTimestamp: "[00:12.34]",
                  line: "Starboy",
                  lineTranslated: null,
                  milliseconds: 12340,
                  duration: 2000,
                },
              ],
              synchronizedWordByWordLines: [
                {
                  start: 12340,
                  end: 15340,
                  words: [{ start: 12340, end: 14340, word: "Starboy" }],
                },
              ],
            },
          },
        },
      }),
    );

    const response = await call("/v2/lyrics/136889400");
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      data: {
        trackId: string;
        title: string | null;
        hasSynchronizedLyrics: boolean;
        lyrics: {
          id: string;
          text: string | null;
          synchronizedLines: { lrcTimestamp: string | null; line: string }[];
          synchronizedWordByWordLines: { words: { text: string }[] }[];
        };
      };
    };

    expect(body.data.trackId).toBe("136889400");
    expect(body.data.title).toBe("Starboy");
    expect(body.data.hasSynchronizedLyrics).toBe(true);
    expect(body.data.lyrics.text).toBe("Starboy, we gon' be alright");
    expect(body.data.lyrics.synchronizedLines[0]?.line).toBe("Starboy");
    expect(body.data.lyrics.synchronizedWordByWordLines[0]?.words[0]?.text).toBe("Starboy");

    const pipeBody = JSON.parse(
      String((fetchMock.mock.calls[1]?.[1] as RequestInit).body),
    ) as { query: string };
    expect(pipeBody.query).toContain("lyrics {");
    expect(pipeBody.query).not.toContain("media {");
  });

  it("maps the offer refusal to a 403 problem", async () => {
    stubPipe(() =>
      jsonResponse({
        data: { track: { id: "136889400", title: "Starboy", hasSynchronizedLyrics: true, lyrics: null } },
        errors: [
          {
            message: "Lyrics content is not available with your offer",
            type: "LyricsContentNotAvailableError",
            path: ["track", "lyrics", "text"],
          },
        ],
      }),
    );

    const response = await call("/v2/lyrics/136889400");
    expect(response.status).toBe(403);
    expect(response.headers.get("Content-Type")).toContain("application/problem+json");
    const body = (await response.json()) as { code: string; status: number };
    expect(body).toMatchObject({ code: "lyrics_not_available", status: 403 });
  });

  it("still returns the synchronized timelines when only the text is refused", async () => {
    stubPipe((body) => {
      if (body.query.includes("LyricsFields")) {
        return jsonResponse({
          data: {
            track: { id: "136889400", title: "Starboy", hasSynchronizedLyrics: true, lyrics: null },
          },
          errors: [
            {
              message: "Lyrics content is not available with your offer",
              type: "LyricsContentNotAvailableError",
            },
          ],
        });
      }
      return jsonResponse({
        data: {
          track: {
            id: "136889400",
            title: "Starboy",
            hasSynchronizedLyrics: true,
            lyrics: {
              id: "30682231",
              synchronizedLines: [
                {
                  lrcTimestamp: "[00:12.34]",
                  line: "Starboy",
                  lineTranslated: null,
                  milliseconds: 12340,
                  duration: 2000,
                },
              ],
              synchronizedWordByWordLines: [],
            },
          },
        },
      });
    });

    const response = await call("/v2/lyrics/136889400");
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      data: { lyrics: { text: string | null; synchronizedLines: { line: string }[] } };
    };
    expect(body.data.lyrics.text).toBeNull();
    expect(body.data.lyrics.synchronizedLines[0]?.line).toBe("Starboy");
  });

  it("maps a track without lyrics to a 404 problem", async () => {
    stubPipe(() =>
      jsonResponse({
        data: { track: { id: "1", title: "Unknown", hasSynchronizedLyrics: false, lyrics: null } },
      }),
    );

    const response = await call("/v2/lyrics/1");
    expect(response.status).toBe(404);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("lyrics_not_found");
  });
});

describe("GET /v1/lyrics/{trackId}", () => {
  it("returns the plain lyrics text from gw-light", async () => {
    const fetchMock = stubGw((method) => {
      expect(method).toBe("song.getLyrics");
      return jsonResponse({
        error: [],
        results: { lyrics: { LYRICS_TEXT: "Starboy, we gon' be alright" }, LYRICS_ID: "30682231" },
      });
    });

    const response = await call("/v1/lyrics/136889400");
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      data: {
        trackId: string;
        hasSynchronizedLyrics: boolean;
        lyrics: { id: string; text: string; synchronizedLines: unknown[] };
      };
    };

    expect(body.data.trackId).toBe("136889400");
    expect(body.data.hasSynchronizedLyrics).toBe(false);
    expect(body.data.lyrics.text).toBe("Starboy, we gon' be alright");
    expect(body.data.lyrics.synchronizedLines).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("maps the gw-light data error to a 404 problem", async () => {
    stubGw(() =>
      jsonResponse({
        error: { DATA_ERROR: "No lyrics id for 136889400 and country US" },
      }),
    );

    const response = await call("/v1/lyrics/136889400");
    expect(response.status).toBe(404);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("lyrics_not_found");
  });

  it("maps an offer refusal from gw-light to a 403 problem", async () => {
    stubGw(() =>
      jsonResponse({
        error: { DATA_ERROR: "Lyrics content is not available with your offer" },
      }),
    );

    const response = await call("/v1/lyrics/136889400");
    expect(response.status).toBe(403);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("lyrics_not_available");
  });

  it("maps gw-light's 'no lyrics id' to 403 when the account has no lyrics offer", async () => {
    stubGw(
      () =>
        jsonResponse({
          error: { DATA_ERROR: "No lyrics id for 136889400 and country US" },
        }),
      { OFFER_ID: 0, OFFER_NAME: "Deezer Free", OFFER_ELIGIBILITIES: [] },
    );

    const response = await call("/v1/lyrics/136889400");
    expect(response.status).toBe(403);
    const body = (await response.json()) as { code: string; detail: string };
    expect(body.code).toBe("lyrics_not_available");
    expect(body.detail).toContain("Deezer Free");
  });

  it("maps gw-light's 'no lyrics id' to 404 when the account has a lyrics offer", async () => {
    stubGw(() =>
      jsonResponse({
        error: { DATA_ERROR: "No lyrics id for 136889400 and country US" },
      }),
    );

    const response = await call("/v1/lyrics/136889400");
    expect(response.status).toBe(404);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("lyrics_not_found");
  });

  it("returns gw-light lyrics text plus synchronized timeline and copyrights", async () => {
    const fetchMock = stubGw((method) => {
      expect(method).toBe("song.getLyrics");
      return jsonResponse({
        error: [],
        results: {
          lyrics: { LYRICS_TEXT: "Starboy, we gon' be alright\nWe gon' be alright" },
          LYRICS_SYNC_JSON: JSON.stringify([
            { lrcTimestamp: "[00:12.34]", line: "Starboy", milliseconds: 12340, duration: 2000 },
          ]),
          LYRICS_COPYRIGHTS: "(c) 2016 Daft Life",
          LYRICS_WRITERS: "Daft Punk",
          LYRICS_ID: "30682231",
        },
      });
    });

    const response = await call("/v1/lyrics/136889400");
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      data: {
        trackId: string;
        title: string | null;
        hasSynchronizedLyrics: boolean;
        lyrics: {
          id: string;
          text: string | null;
          copyright: string | null;
          writers: string | null;
          synchronizedLines: {
            lrcTimestamp: string | null;
            line: string;
            milliseconds: number | null;
          }[];
          synchronizedWordByWordLines: unknown[];
        };
      };
    };

    expect(body.data.trackId).toBe("136889400");
    expect(body.data.hasSynchronizedLyrics).toBe(true);
    expect(body.data.lyrics.text).toBe("Starboy, we gon' be alright\nWe gon' be alright");
    expect(body.data.lyrics.copyright).toBe("(c) 2016 Daft Life");
    expect(body.data.lyrics.writers).toBe("Daft Punk");
    expect(body.data.lyrics.synchronizedLines[0]?.line).toBe("Starboy");
    expect(body.data.lyrics.synchronizedLines[0]?.milliseconds).toBe(12340);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("returns 200 for gw-light text-only lyrics", async () => {
    stubGw(() =>
      jsonResponse({
        error: [],
        results: { lyrics: { LYRICS_TEXT: "just some words" }, LYRICS_ID: "123" },
      }),
    );

    const response = await call("/v1/lyrics/136889400");
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      data: { lyrics: { text: string | null; synchronizedLines: unknown[] } };
    };
    expect(body.data.lyrics.text).toBe("just some words");
    expect(body.data.lyrics.synchronizedLines).toEqual([]);
  });
});
