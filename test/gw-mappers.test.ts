import { describe, expect, it } from "vitest";
import {
  mapGwAlbumDetail,
  mapGwArtistDetail,
  mapGwGenre,
  mapGwPlaylist,
  mapGwTrack,
  mapGwTrackDetail,
  mapGwTracks,
  type GwAlbumNode,
  type GwTrackNode,
} from "../src/gw/mappers";

const trackNode: GwTrackNode = {
  SNG_ID: 3135556,
  SNG_TITLE: "Harder, Better, Faster, Stronger",
  DURATION: 224,
  EXPLICIT_LYRICS: "0",
  ISRC: "USABC0100012",
  TRACK_NUMBER: 2,
  DISK_NUMBER: 1,
  ALB_ID: "302127",
  ALB_TITLE: "Discovery",
  ALB_PICTURE: "cover-md5",
  ARTISTS: [
    { ART_ID: 27, ART_NAME: "Daft Punk" },
    { ART_ID: 27, ART_NAME: "Daft Punk" },
  ],
  TRACK_TOKEN: "gw-token-1",
  PREVIEW_URL: "https://example.invalid/stream/3135556",
  DIGITAL_RELEASE_DATE: "2001-03-12",
  RANK: 123456,
};

describe("mapGwTrack", () => {
  it("maps ids, artists and cover art", () => {
    expect(mapGwTrack(trackNode)).toEqual({
      id: "3135556",
      title: "Harder, Better, Faster, Stronger",
      duration: 224,
      explicit: false,
      isrc: "USABC0100012",
      trackNumber: 2,
      diskNumber: 1,
      bpm: null,
      gain: null,
      artists: [{ id: "27", name: "Daft Punk" }],
      album: {
        id: "302127",
        title: "Discovery",
        cover: "https://e-cdns-images.dzcdn.net/images/cover/cover-md5/500x500-000000-80-0-0.jpg",
        coverLarge: "https://e-cdns-images.dzcdn.net/images/cover/cover-md5/1200x1200-000000-80-0-0.jpg",
      },
    });
  });

  it("never forwards media or lyrics payloads", () => {
    const payload = {
      ...trackNode,
      MEDIA: [{ HREF: "https://example.invalid/media" }],
      LYRICS: { TEXT: "placeholder" },
    } as GwTrackNode;

    const serialized = JSON.stringify(mapGwTrack(payload));
    expect(serialized).not.toContain("MEDIA");
    expect(serialized).not.toContain("LYRICS");
    expect(serialized).not.toContain("example.invalid");
  });

  it("adds detail fields", () => {
    expect(mapGwTrackDetail(trackNode)).toMatchObject({
      releaseDate: "2001-03-12",
      popularity: 123456,
      streamUrl: null,
      mediaToken: "gw-token-1",
    });
  });

  it("drops nodes without an id", () => {
    expect(mapGwTracks([trackNode, { SNG_TITLE: "no id" }])).toHaveLength(1);
  });
});

describe("mapGwAlbumDetail", () => {
  const albumNode: GwAlbumNode = {
    ALB_ID: "302127",
    ALB_TITLE: "Discovery",
    ALB_PICTURE: "cover-md5",
    ARTISTS: [{ ART_ID: 27, ART_NAME: "Daft Punk" }],
    DIGITAL_RELEASE_DATE: "2001-03-12",
    NUMBER_TRACK: 14,
    NUMBER_DISC: 1,
    DURATION: 3600,
    NB_FAN: 100,
    LABEL_NAME: "Virgin",
    COPYRIGHT: "(c) 2001",
    SUBTYPES: { isLive: false, isCompilation: false },
    EXPLICIT_ALBUM_CONTENT: { EXPLICIT_LYRICS_STATUS: 0 },
    SONGS: [trackNode],
  };

  it("maps summary and detail fields", () => {
    expect(mapGwAlbumDetail(albumNode)).toMatchObject({
      id: "302127",
      title: "Discovery",
      cover: "https://e-cdns-images.dzcdn.net/images/cover/cover-md5/500x500-000000-80-0-0.jpg",
      artists: [{ id: "27", name: "Daft Punk" }],
      releaseDate: "2001-03-12",
      explicit: false,
      duration: 3600,
      tracksCount: 14,
      discsCount: 1,
      fansCount: 100,
      label: "Virgin",
      copyright: "(c) 2001",
    });
  });
});

describe("mapGwArtistDetail", () => {
  it("maps the profile and bio", () => {
    expect(mapGwArtistDetail({
        ART_ID: 27,
        ART_NAME: "Daft Punk",
        ART_PICTURE: "artist-md5",
        NB_FAN: 42,
        BIO: { BIO: "French duo." },
      }),
    ).toEqual({
      id: "27",
      name: "Daft Punk",
      picture:
        "https://e-cdns-images.dzcdn.net/images/artist/artist-md5/500x500-000000-80-0-0.jpg",
      pictureLarge:
        "https://e-cdns-images.dzcdn.net/images/artist/artist-md5/1200x1200-000000-80-0-0.jpg",
      fansCount: 42,
      bio: "French duo.",
    });
  });
});

describe("mapGwGenre", () => {
  it("maps genre metadata", () => {
    expect(mapGwGenre({ GENRE_ID: 132, GENRE_NAME: "Pop", GENRE_PICTURE: "genre-md5" })).toEqual({
      id: "132",
      name: "Pop",
      picture:
        "https://e-cdns-images.dzcdn.net/images/editorial/genre-md5/500x500-000000-80-0-0.jpg",
      pictureLarge:
        "https://e-cdns-images.dzcdn.net/images/editorial/genre-md5/1200x1200-000000-80-0-0.jpg",
    });
  });
});

describe("mapGwPlaylist", () => {
  it("maps the fields gw-light actually provides", () => {
    expect(
      mapGwPlaylist({
        PLAYLIST_ID: 5,
        TITLE: "Mix",
        DESCRIPTION: null,
        PLAYLIST_PICTURE: "playlist-md5",
        NB_SONG: 20,
        DURATION: 3600,
        PARENT_USER_ID: 11,
        PARENT_USERNAME: "Alex",
      }),
    ).toEqual({
      id: "5",
      title: "Mix",
      description: null,
      picture:
        "https://e-cdns-images.dzcdn.net/images/playlist/playlist-md5/500x500-000000-80-0-0.jpg",
      pictureLarge:
        "https://e-cdns-images.dzcdn.net/images/playlist/playlist-md5/1200x1200-000000-80-0-0.jpg",
      trackCount: 20,
      duration: 3600,
      owner: { id: "11", name: "Alex" },
    });
  });
});
