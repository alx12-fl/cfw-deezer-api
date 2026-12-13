import { describe, expect, it } from "vitest";
import { ApiError } from "../src/http";
import {
  parseAfter,
  parseLimit,
  parseQuery,
  parseSearchType,
  pathId,
} from "../src/params";

const url = (path = "/v2/search", search = ""): URL =>
  new URL(`https://proxy.test${path}${search}`);

function expectApiError(run: () => unknown, status: number): void {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(status);
    return;
  }
  throw new Error("Expected the call to throw");
}

describe("pathId", () => {
  it("accepts Deezer-style ids", () => {
    expect(pathId({ trackId: "3135556" }, "trackId")).toBe("3135556");
  });

  it("rejects missing or malformed ids", () => {
    expectApiError(() => pathId({}, "trackId"), 400);
    expectApiError(() => pathId({ trackId: "a/b" }, "trackId"), 400);
    expectApiError(() => pathId({ trackId: "x".repeat(65) }, "trackId"), 400);
  });
});

describe("parseLimit", () => {
  it("uses the default", () => {
    expect(parseLimit(url())).toBe(25);
    expect(parseLimit(url("/v2/search", "?limit=10"), { defaultValue: 20 })).toBe(10);
  });

  it("rejects out-of-range values", () => {
    expectApiError(() => parseLimit(url("/v2/search", "?limit=0")), 400);
    expectApiError(() => parseLimit(url("/v2/search", "?limit=101")), 400);
    expectApiError(() => parseLimit(url("/v2/search", "?limit=abc")), 400);
    expectApiError(() => parseLimit(url("/v2/search", "?limit=1.5")), 400);
  });
});

describe("parseAfter", () => {
  it("returns undefined when absent", () => {
    expect(parseAfter(url())).toBeUndefined();
  });

  it("returns the cursor", () => {
    expect(parseAfter(url("/v2/albums/1/tracks", "?after=abc"))).toBe("abc");
  });

  it("rejects empty or oversized cursors", () => {
    expectApiError(() => parseAfter(url("/v2/albums/1/tracks", "?after=")), 400);
    expectApiError(() => parseAfter(url("/v2/albums/1/tracks", `?after=${"x".repeat(2049)}`)), 400);
  });
});

describe("parseQuery", () => {
  it("trims the query", () => {
    expect(parseQuery(url("/v2/search", "?q=%20daft%20punk%20"))).toBe("daft punk");
  });

  it("rejects empty and oversized queries", () => {
    expectApiError(() => parseQuery(url()), 400);
    expectApiError(() => parseQuery(url("/v2/search", "?q=%20%20")), 400);
    expectApiError(() => parseQuery(url("/v2/search", `?q=${"x".repeat(201)}`)), 400);
  });
});

describe("parseSearchType", () => {
  it("defaults to all", () => {
    expect(parseSearchType(url())).toBe("all");
  });

  it("accepts known types", () => {
    expect(parseSearchType(url("/v2/search", "?type=artist"))).toBe("artist");
  });

  it("rejects unknown types", () => {
    expectApiError(() => parseSearchType(url("/v2/search", "?type=song")), 400);
  });
});
