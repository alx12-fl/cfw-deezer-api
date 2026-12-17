import { describe, expect, it } from "vitest";
import {
  mapAlbumDetail,
  mapArtistDetail,
  mapAudiobook,
  mapAudiobookChapterDetail,
  mapChartConnection,
  mapConnection,
  mapLivestream,
  mapPage,
  mapPlaylist,
  mapPodcast,
  mapPodcastEpisodeDetail,
  mapTrack,
  mapTrackDetail,
  type AlbumNode,
  type ArtistNode,
  type AudiobookChapterNode,
  type AudiobookNode,
  type LivestreamNode,
  type PlaylistNode,
  type PodcastEpisodeNode,
  type PodcastNode,
  type TrackNode,
} from "../src/deezer/mappers";

const trackNode: TrackNode = {
  id: "1",
  title: "One More Time",
  duration: 320,
  isExplicit: false,
  ISRC: "FR123",
  media: { token: { payload: "track-token-1" } },
  releaseDate: "2001-03-12",
  popularity: 0.9,
  diskInfo: { diskNumber: 1, trackNumber: 4 },
  album: {
    id: "9",
    displayTitle: "Discovery",
    cover: { urls: ["https://images.example/cover.jpg"], large: { urls: ["https://images.example/cover-large.jpg"] } },
  },
  contributors: {
    edges: [
      { roles: ["MAIN"], node: { id: "7", name: "Daft Punk" } },
      { roles: ["FEATURED"], node: { id: "7", name: "Daft Punk" } },
      { roles: ["FEATURED"], node: { id: "8", name: "Guest" } },
    ],
  },
};

describe("mapTrack", () => {
  it("flattens the GraphQL edges and deduplicates artists", () => {
    expect(mapTrack(trackNode)).toEqual({
      id: "1",
      title: "One More Time",
      duration: 320,
      explicit: false,
      isrc: "FR123",
      trackNumber: 4,
      diskNumber: 1,
      bpm: null,
      gain: null,
      artists: [
        { id: "7", name: "Daft Punk" },
        { id: "8", name: "Guest" },
      ],
      album: {
        id: "9",
        title: "Discovery",
        cover: "https://images.example/cover.jpg",
      coverLarge: "https://images.example/cover-large.jpg",
      },
    });
  });

  it("handles missing optional relations", () => {
    const minimal: TrackNode = {
      id: "2",
      title: "Untitled",
      duration: 10,
      album: null,
      contributors: null,
    };
    expect(mapTrack(minimal)).toMatchObject({
      explicit: false,
      isrc: null,
      trackNumber: null,
      diskNumber: null,
      bpm: null,
      gain: null,
      artists: [],
      album: null,
    });
  });

  it("adds detail fields", () => {
    expect(mapTrackDetail({ ...trackNode, bpm: 123.4, gain: -7.2 })).toMatchObject({
      releaseDate: "2001-03-12",
      popularity: 0.9,
      bpm: 123.4,
      gain: -7.2,
      streamUrl: null,
      mediaToken: "track-token-1",
      contributors: [
        { id: "7", name: "Daft Punk", roles: ["MAIN", "FEATURED"] },
        { id: "8", name: "Guest", roles: ["FEATURED"] },
      ],
    });
  });
});

describe("mapAlbumDetail", () => {
  const albumNode: AlbumNode = {
    id: "9",
    displayTitle: "Discovery",
    type: "ALBUM",
    cover: { urls: ["https://images.example/cover.jpg"], large: { urls: ["https://images.example/cover-large.jpg"] } },
    releaseDate: "2001-03-12",
    isExplicit: false,
    duration: 3600,
    tracksCount: 14,
    discsCount: 1,
    fansCount: 100,
    label: "Virgin",
    copyright: "(c) 2001",
    subtypes: { isLive: false, isCompilation: false },
    contributors: { edges: [{ roles: ["MAIN"], node: { id: "7", name: "Daft Punk" } }] },
  };

  it("maps summary and detail fields", () => {
    expect(mapAlbumDetail(albumNode)).toEqual({
      id: "9",
      title: "Discovery",
      type: "ALBUM",
      cover: "https://images.example/cover.jpg",
      coverLarge: "https://images.example/cover-large.jpg",
      artists: [{ id: "7", name: "Daft Punk" }],
      releaseDate: "2001-03-12",
      explicit: false,
      isLive: false,
      isCompilation: false,
      duration: 3600,
      tracksCount: 14,
      discsCount: 1,
      fansCount: 100,
      label: "Virgin",
      copyright: "(c) 2001",
      contributors: [{ id: "7", name: "Daft Punk", roles: ["MAIN"] }],
    });
  });
});

describe("mapArtistDetail", () => {
  const artistNode: ArtistNode = {
    id: "7",
    name: "Daft Punk",
    fansCount: 42,
    picture: { urls: [], large: { urls: [] } },
    bio: { full: "French duo." },
  };

  it("maps the profile and bio", () => {
    expect(mapArtistDetail(artistNode)).toEqual({
      id: "7",
      name: "Daft Punk",
      picture: null,
      pictureLarge: null,
      fansCount: 42,
      bio: "French duo.",
    });
  });
});

describe("mapPlaylist", () => {
  const playlistNode: PlaylistNode = {
    id: "5",
    title: "Mix",
    description: null,
    picture: { urls: ["https://images.example/playlist.jpg"], large: { urls: ["https://images.example/playlist-large.jpg"] } },
    estimatedTracksCount: 20,
    estimatedDuration: 3600,
    fansCount: 12,
    lastModificationDate: "2026-01-02",
    isPrivate: false,
    isCollaborative: true,
    owner: { id: "11", name: "Alex" },
  };

  it("maps nullable fields and the owner", () => {
    expect(mapPlaylist(playlistNode)).toEqual({
      id: "5",
      title: "Mix",
      description: null,
      picture: "https://images.example/playlist.jpg",
      pictureLarge: "https://images.example/playlist-large.jpg",
      trackCount: 20,
      duration: 3600,
      fansCount: 12,
      owner: { id: "11", name: "Alex" },
      lastModifiedAt: "2026-01-02",
      isPrivate: false,
      isCollaborative: true,
    });
  });
});

describe("pagination", () => {
  it("only exposes a cursor when there is a next page", () => {
    expect(mapPage({ hasNextPage: true, endCursor: "abc" })).toEqual({
      hasNextPage: true,
      nextCursor: "abc",
    });
    expect(mapPage({ hasNextPage: false, endCursor: "abc" })).toEqual({
      hasNextPage: false,
      nextCursor: null,
    });
    expect(mapPage(null)).toEqual({ hasNextPage: false, nextCursor: null });
  });

  it("skips null edges", () => {
    const result = mapConnection(
      {
        edges: [{ node: trackNode }, null, { node: null }],
        pageInfo: { hasNextPage: true, endCursor: "next" },
      },
      mapTrack,
    );
    expect(result.data).toHaveLength(1);
    expect(result.page).toEqual({ hasNextPage: true, nextCursor: "next" });
  });
});

describe("chart mapping", () => {
  it("keeps position and variation, skipping missing nodes", () => {
    const entries = mapChartConnection(
      {
        edges: [
          { position: 1, variation: 2, node: trackNode },
          null,
          { position: 2, variation: 0, node: null },
        ],
      },
      mapTrack,
    );

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ position: 1, variation: 2, item: { id: "1" } });
  });
});

describe("podcast mapping", () => {
  const podcastNode: PodcastNode = {
    id: "10",
    displayTitle: "Show",
    cover: { urls: ["https://images.example/show.jpg"], large: { urls: ["https://images.example/show-large.jpg"] } },
    description: "A show",
    isExplicit: false,
    type: "PODCAST",
  };

  const episodeNode: PodcastEpisodeNode = {
    id: "20",
    title: "Episode",
    description: null,
    duration: 1800,
    cover: { urls: [], large: { urls: [] } },
    releaseDate: "2026-01-01",
    publicationDate: null,
    podcast: { id: "10", displayTitle: "Show" },
  };

  it("maps a podcast", () => {
    expect(mapPodcast(podcastNode)).toEqual({
      id: "10",
      title: "Show",
      cover: "https://images.example/show.jpg",
      coverLarge: "https://images.example/show-large.jpg",
      description: "A show",
      explicit: false,
      type: "PODCAST",
    });
  });

  it("maps an episode with its podcast reference", () => {
    expect(mapPodcastEpisodeDetail(episodeNode)).toEqual({
      id: "20",
      title: "Episode",
      description: null,
      duration: 1800,
      cover: null,
      coverLarge: null,
      releaseDate: "2026-01-01",
      publicationDate: null,
      podcast: { id: "10", title: "Show" },
    });
  });

  it("maps a livestream", () => {
    const livestreamNode: LivestreamNode = {
      id: "30",
      name: "Live",
      language: "en",
      isOnStream: true,
      description: null,
      country: "US",
      cover: { urls: ["https://images.example/live.jpg"], large: { urls: ["https://images.example/live-large.jpg"] } },
    };
    expect(mapLivestream(livestreamNode)).toEqual({
      id: "30",
      name: "Live",
      language: "en",
      description: null,
      onStream: true,
      country: "US",
      cover: "https://images.example/live.jpg",
      coverLarge: "https://images.example/live-large.jpg",
    });
  });
});

describe("audiobook mapping", () => {
  const audiobookNode: AudiobookNode = {
    id: "40",
    displayTitle: "Book",
    cover: { urls: ["https://images.example/book.jpg"], large: { urls: ["https://images.example/book-large.jpg"] } },
    description: null,
    duration: 7200,
    releaseDate: "2020-01-01",
    fansCount: 5,
    isExplicit: true,
    chaptersCount: 12,
    discsCount: 2,
    producerLine: null,
    publisher: "Pub",
    contributors: {
      edges: [
        { roles: ["AUTHOR"], node: { id: "1", name: "Author" } },
        { roles: ["NARRATOR"], node: { id: "2", name: "Narrator" } },
        { roles: ["AUTHOR"], node: { id: "1", name: "Author" } },
      ],
    },
  };

  it("splits authors and narrators with deduplication", () => {
    expect(mapAudiobook(audiobookNode)).toMatchObject({
      id: "40",
      title: "Book",
      cover: "https://images.example/book.jpg",
      coverLarge: "https://images.example/book-large.jpg",
      duration: 7200,
      explicit: true,
      fansCount: 5,
      chaptersCount: 12,
      discsCount: 2,
      publisher: "Pub",
      authors: [{ id: "1", name: "Author" }],
      narrators: [{ id: "2", name: "Narrator" }],
    });
  });

  it("maps a chapter with its audiobook reference", () => {
    const chapterNode: AudiobookChapterNode = {
      id: "41",
      isrc: "ISRC",
      displayTitle: "Chapter 1",
      duration: 600,
      isExplicit: false,
      diskInfo: { diskNumber: 1, chapterPosition: 1 },
      audiobook: { id: "40", displayTitle: "Book" },
    };
    expect(mapAudiobookChapterDetail(chapterNode)).toEqual({
      id: "41",
      title: "Chapter 1",
      isrc: "ISRC",
      duration: 600,
      explicit: false,
      diskNumber: 1,
      chapterPosition: 1,
      audiobook: { id: "40", title: "Book" },
    });
  });
});
