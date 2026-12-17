import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import worker from "../src/index";

const executionContext = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as ExecutionContext;

const env: Env = {
  DEEZER_ARL: "test-arl",
  PUBLIC_API_URL: "https://api.deezer.test/2.0",
};

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
    ...init,
  });
}

function stubPublic(handler: (url: URL) => Response): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url,
    );
    if (url.hostname === "api.deezer.test") {
      return handler(url);
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

async function call(path: string): Promise<Response> {
  return worker.fetch(new Request(`https://proxy.test${path}`), env, executionContext);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("GET /public/tracks/{trackId}", () => {
  it("maps the public API track, including BPM and gain", async () => {
    const fetchMock = stubPublic(
      () =>
        jsonResponse({
          id: 136889400,
          title: "Starboy",
          duration: 230,
          isrc: "USUG11600976",
          track_position: 1,
          disk_number: 1,
          rank: 975897,
          release_date: "2016-11-25",
          explicit_lyrics: true,
          bpm: 186.23,
          gain: -8.2,
          track_token: "public-token",
          artist: { id: 27, name: "Daft Punk" },
          album: { id: 302127, title: "Discovery", cover_xl: "https://cdn.example/cover.jpg" },
          contributors: [{ id: 27, name: "Daft Punk", role: "Main" }],
        }),
    );

    const response = await call("/public/tracks/136889400");
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      data: {
        id: string;
        bpm: number | null;
        gain: number | null;
        explicit: boolean;
        mediaToken: string | null;
        streamUrl: string | null;
        artists: { id: string; name: string }[];
      };
    };

    expect(body.data.id).toBe("136889400");
    expect(body.data.bpm).toBe(186.23);
    expect(body.data.gain).toBe(-8.2);
    expect(body.data.explicit).toBe(true);
    expect(body.data.mediaToken).toBe("public-token");
    expect(body.data.streamUrl).toBeNull();
    expect(body.data.artists).toEqual([{ id: "27", name: "Daft Punk" }]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("maps a missing public API error payload to a 404 problem", async () => {
    stubPublic(() =>
      jsonResponse({
        error: { type: "DataException", message: "no data" },
      }),
    );

    const response = await call("/public/tracks/1");
    expect(response.status).toBe(404);
    expect(response.headers.get("Content-Type")).toContain("application/problem+json");
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("not_found");
  });

  it("maps an invalid public API query to a 400 problem", async () => {
    stubPublic(() =>
      jsonResponse({
        error: { type: "InvalidQueryException", message: "invalid query" },
      }),
    );

    const response = await call("/public/genres/0");
    expect(response.status).toBe(400);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("invalid_request");
  });

  it("keeps a public API 429 as a 429 with Retry-After", async () => {
    stubPublic(
      () =>
        new Response(JSON.stringify({ error: { type: "quota", message: "too many" } }), {
          status: 429,
          headers: { "Content-Type": "application/json", "Retry-After": "42" },
        }),
    );

    const response = await call("/public/tracks/1");
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("42");
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe("upstream_rate_limited");
  });
});

describe("GET /public/search", () => {
  it("splits the mixed public API result list into sections", async () => {
    const fetchMock = stubPublic(
      () =>
        jsonResponse({
          data: [
            { id: 1, title: "Track", type: "track", artist: { id: 2, name: "Artist" } },
            { id: 3, title: "Album", type: "album", artist: { id: 2, name: "Artist" } },
            { id: 4, name: "Artist", type: "artist" },
            { id: 5, title: "Playlist", type: "playlist" },
          ],
          total: 4,
          next: "https://api.deezer.test/2.0/search?q=x&limit=25&index=25",
        }),
    );

    const response = await call("/public/search?q=daft");
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      data: {
        tracks?: { id: string }[];
        albums?: { id: string }[];
        artists?: { id: string }[];
        playlists?: { id: string }[];
      };
      page: { hasNextPage: boolean; nextCursor: string | null };
    };

    expect(body.data.tracks?.[0]?.id).toBe("1");
    expect(body.data.albums?.[0]?.id).toBe("3");
    expect(body.data.artists?.[0]?.id).toBe("4");
    expect(body.data.playlists?.[0]?.id).toBe("5");
    expect(body.page.hasNextPage).toBe(true);
    expect(body.page.nextCursor).toBe("25");

    const requested = new URL(fetchMock.mock.calls[0]?.[0] as string);
    expect(requested.searchParams.get("q")).toBe("daft");
    expect(requested.searchParams.get("limit")).toBe("25");
  });

  it("rejects a negative index before calling the upstream", async () => {
    const fetchMock = stubPublic(() => jsonResponse({ data: [] }));
    const response = await call("/public/search?q=daft&index=-1");
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("resolves an ISRC through /track/isrc:", async () => {
    const fetchMock = stubPublic(
      () =>
        jsonResponse({
          id: 136889400,
          title: "Starboy",
          type: "track",
          isrc: "USUG11600976",
          bpm: 186.23,
          gain: -8.2,
        }),
    );

    const response = await call("/public/search?i=usug-116-00976");
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      data: { tracks?: { id: string }[] };
      page: { hasNextPage: boolean; nextCursor: string | null };
    };
    expect(body.data.tracks?.[0]?.id).toBe("136889400");
    expect(body.page.hasNextPage).toBe(false);

    const requested = new URL(fetchMock.mock.calls[0]?.[0] as string);
    expect(requested.pathname).toBe("/2.0/track/isrc:USUG11600976");
    expect(requested.searchParams.has("q")).toBe(false);
  });

  it("rejects an invalid ISRC before calling the upstream", async () => {
    const fetchMock = stubPublic(() => jsonResponse({ data: [] }));
    const response = await call("/public/search?i=nope");
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects providing both q and i", async () => {
    const fetchMock = stubPublic(() => jsonResponse({ data: [] }));
    const response = await call("/public/search?q=x&i=y");
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("GET /public/albums/{albumId}/tracks", () => {
  it("paginates with the public API's numeric offset", async () => {
    const fetchMock = stubPublic(
      () =>
        jsonResponse({
          data: [{ id: 3135553, title: "One More Time", type: "track", bpm: 123.45 }],
          total: 14,
          next: "https://api.deezer.test/2.0/album/302127/tracks?limit=25&index=25",
        }),
    );

    const response = await call("/public/albums/302127/tracks?limit=25&index=0");
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      data: { id: string; bpm: number | null }[];
      page: { hasNextPage: boolean; nextCursor: string | null };
    };

    expect(body.data[0]?.bpm).toBe(123.45);
    expect(body.page.hasNextPage).toBe(true);
    expect(body.page.nextCursor).toBe("25");

    const requested = new URL(fetchMock.mock.calls[0]?.[0] as string);
    expect(requested.pathname).toBe("/2.0/album/302127/tracks");
    expect(requested.searchParams.get("index")).toBe("0");
  });
});

describe("GET /public/charts/tracks", () => {
  it("keeps the chart positions", async () => {
    stubPublic(
      () =>
        jsonResponse({
          data: [{ id: 104271104, title: "Christmas Time Is Here", type: "track", position: 1 }],
          total: 1,
        }),
    );

    const response = await call("/public/charts/tracks?limit=10");
    expect(response.status).toBe(200);

    const body = (await response.json()) as {
      data: { position: number | null; item: { id: string } }[];
    };

    expect(body.data[0]?.position).toBe(1);
    expect(body.data[0]?.item.id).toBe("104271104");
  });
});
