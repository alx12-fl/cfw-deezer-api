import { describe, expect, it } from "vitest";
import { matchRoute } from "../src/routes";

describe("matchRoute", () => {
  it("matches a static route", () => {
    const result = matchRoute("GET", "/v2/search");
    expect(result.matched).toBe(true);
    if (result.matched) {
      expect(result.route.operationId).toBe("search");
      expect(result.params).toEqual({});
    }
  });

  it("extracts path parameters", () => {
    const result = matchRoute("GET", "/v2/albums/123/tracks");
    expect(result.matched).toBe(true);
    if (result.matched) {
      expect(result.route.operationId).toBe("listAlbumTracks");
      expect(result.params).toEqual({ albumId: "123" });
    }
  });

  it("decodes percent-encoded parameters", () => {
    const result = matchRoute("GET", "/v2/tracks/a%2Db");
    expect(result.matched).toBe(true);
    if (result.matched) {
      expect(result.params["trackId"]).toBe("a-b");
    }
  });

  it("ignores trailing slashes", () => {
    const result = matchRoute("GET", "/v2/artists/42/");
    expect(result.matched).toBe(true);
  });

  it("reports allowed methods for a known path", () => {
    const result = matchRoute("POST", "/v2/tracks/123");
    expect(result).toEqual({ matched: false, allowed: ["GET"] });
  });

  it("returns no allowed methods for an unknown path", () => {
    const result = matchRoute("GET", "/v2/nope");
    expect(result).toEqual({ matched: false, allowed: [] });
  });
});
