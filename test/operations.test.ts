import { describe, expect, it } from "vitest";
import {
  ALL_OPERATION_DOCUMENTS,
  LYRICS_QUERY,
  LYRICS_SYNCED_QUERY,
  SEARCH_SECTIONS,
  searchQuery,
  TRACK_QUERY,
} from "../src/deezer/operations";

describe("GraphQL operations", () => {
  it("never requests media tokens or lyrics outside track detail", () => {
    for (const document of ALL_OPERATION_DOCUMENTS) {
      if (document === TRACK_QUERY) {
        continue;
      }
      expect(document).not.toMatch(/\bmedia\b/);
      expect(document).not.toMatch(/\btoken\b/);
      // Lyrics live on their own endpoints, never inside another query.
      if (document === LYRICS_QUERY || document === LYRICS_SYNCED_QUERY) {
        continue;
      }
      expect(document).not.toMatch(/\blyrics\b/);
    }
  });

  it("requests media token for track detail only", () => {
    expect(TRACK_QUERY).toContain("media {");
    expect(TRACK_QUERY).toContain("token");
  });

  it("keeps the lyrics queries free of media tokens", () => {
    for (const document of [LYRICS_QUERY, LYRICS_SYNCED_QUERY]) {
      expect(document).not.toMatch(/\bmedia\b/);
      expect(document).not.toMatch(/\btoken\b/);
      expect(document).toContain("lyrics {");
    }
    expect(LYRICS_QUERY).toContain("synchronizedWordByWordLines");
    expect(LYRICS_QUERY).toContain("words {");
  });

  it("selects only the requested search sections", () => {
    const tracksOnly = searchQuery(["track"]);
    expect(tracksOnly).toContain("tracks(first: $limit)");
    expect(tracksOnly).not.toContain("albums(first:");
    expect(tracksOnly).not.toContain("artists(first:");
    expect(tracksOnly).not.toContain("playlists(first:");
  });

  it("includes every section for a combined search", () => {
    const combined = searchQuery(SEARCH_SECTIONS);
    for (const field of ["tracks", "albums", "artists", "playlists"]) {
      expect(combined).toContain(`${field}(first: $limit)`);
    }
  });

  it("deduplicates repeated sections and their fragments", () => {
    const query = searchQuery(["artist", "artist"]);
    expect(query.match(/fragment ArtistCard/g)).toHaveLength(1);
    expect(query.match(/artists\(first: \$limit\)/g)).toHaveLength(1);
  });
});
