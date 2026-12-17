import type {
  Album,
  AlbumDetail,
  Artist,
  ArtistDetail,
  NamedRef,
  Track,
  TrackDetail,
} from "../deezer/types";
import type { GwEpisode, GwGenre, GwLivestream, GwPlaylist, GwPodcast } from "./types";

const IMAGE_BASE = "https://e-cdns-images.dzcdn.net/images";
const DEFAULT_SIZE = "500x500";
const LARGE_SIZE = "1200x1200";

type ImageKind = "cover" | "artist" | "playlist" | "radio" | "editorial";

export interface GwArtistRef {
  ART_ID?: string | number | null;
  ART_NAME?: string | null;
}

export interface GwTrackNode {
  SNG_ID?: string | number | null;
  SNG_TITLE?: string | null;
  DURATION?: number | null;
  EXPLICIT_LYRICS?: string | number | null;
  ISRC?: string | null;
  TRACK_NUMBER?: number | null;
  DISK_NUMBER?: number | null;
  ALB_ID?: string | number | null;
  ALB_TITLE?: string | null;
  ALB_PICTURE?: string | null;
  ARTISTS?: GwArtistRef[] | null;
  ART_ID?: string | number | null;
  ART_NAME?: string | null;
  RELEASE_DATE?: string | null;
  DIGITAL_RELEASE_DATE?: string | null;
  PHYSICAL_RELEASE_DATE?: string | null;
  POPULARITY?: number | null;
  RANK?: number | null;
  /** Replay gain in dB. gw-light exposes no BPM field at all. */
  GAIN?: string | number | null;
  TRACK_TOKEN?: string | null;
  /** gw-light exposes a preview stream URL directly at PREVIEW_URL. */
  PREVIEW_URL?: string | null;
}

export interface GwAlbumNode {
  ALB_ID?: string | number | null;
  ALB_TITLE?: string | null;
  ALB_PICTURE?: string | null;
  ARTISTS?: GwArtistRef[] | null;
  ART_ID?: string | number | null;
  ART_NAME?: string | null;
  RELEASE_DATE?: string | null;
  DIGITAL_RELEASE_DATE?: string | null;
  PHYSICAL_RELEASE_DATE?: string | null;
  ORIGINAL_RELEASE_DATE?: string | null;
  NUMBER_TRACK?: number | null;
  NUMBER_DISC?: number | null;
  DURATION?: number | null;
  NB_FAN?: number | null;
  LABEL_NAME?: string | null;
  COPYRIGHT?: string | null;
  RECORD_TYPE?: string | null;
  IS_LIVE?: boolean | null;
  IS_COMPILATION?: boolean | null;
  SUBTYPES?: { isLive?: boolean | null; isCompilation?: boolean | null } | null;
  EXPLICIT_ALBUM_CONTENT?: { EXPLICIT_LYRICS_STATUS?: number | null } | null;
  SONGS?: GwTrackNode[] | null;
}

export interface GwArtistNode {
  ART_ID?: string | number | null;
  ART_NAME?: string | null;
  ART_PICTURE?: string | null;
  NB_FAN?: number | null;
  BIOGRAPHY?: string | null;
  BIO?: { BIO?: string | null } | null;
}

export interface GwPlaylistNode {
  PLAYLIST_ID?: string | number | null;
  TITLE?: string | null;
  DESCRIPTION?: string | null;
  PLAYLIST_PICTURE?: string | null;
  PICTURE?: string | null;
  NB_SONG?: number | null;
  NB_FAN?: number | null;
  DURATION?: number | null;
  PARENT_USER_ID?: string | number | null;
  PARENT_USERNAME?: string | null;
  DATE_MOD?: string | null;
  USER?: { USER_ID?: string | number | null; NAME?: string | null } | null;
  SONGS?: GwTrackNode[] | null;
}

export interface GwSection<T> {
  data?: T[] | null;
}

export interface GwShowNode {
  SHOW_ID?: string | number | null;
  SHOW_NAME?: string | null;
  SHOW_DESCRIPTION?: string | null;
  SHOW_ART_MD5?: string | null;
  SHOW_IS_EXPLICIT?: boolean | string | number | null;
}

export interface GwEpisodeNode {
  EPISODE_ID?: string | number | null;
  EPISODE_TITLE?: string | null;
  EPISODE_DESCRIPTION?: string | null;
  DURATION?: number | null;
  EPISODE_IMAGE_MD5?: string | null;
  SHOW_ART_MD5?: string | null;
  EPISODE_PUBLISHED_TIMESTAMP?: string | number | null;
  SHOW_ID?: string | number | null;
  SHOW_NAME?: string | null;
}

export interface GwLivestreamNode {
  LIVESTREAM_ID?: string | number | null;
  LIVESTREAM_TITLE?: string | null;
  LIVESTREAM_DESCRIPTION?: string | null;
  LIVESTREAM_IMAGE_MD5?: string | null;
}

export interface GwSearchResults {
  SONGS?: GwSection<GwTrackNode> | null;
  ALBUMS?: GwSection<GwAlbumNode> | null;
  ARTISTS?: GwSection<GwArtistNode> | null;
  PLAYLISTS?: GwSection<GwPlaylistNode> | null;
  SHOW?: GwSection<GwShowNode> | null;
  EPISODE?: GwSection<GwEpisodeNode> | null;
  LIVESTREAM?: GwSection<GwLivestreamNode> | null;
}

interface GwArtistContainer {
  ARTISTS?: GwArtistRef[] | null;
  ART_ID?: string | number | null;
  ART_NAME?: string | null;
}

function asId(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  const text = String(value);
  return text === "" ? null : text;
}

/**
 * Builds a Deezer CDN image URL. gw-light only carries the md5 hash of the
 * artwork, so the size is part of the URL: `cover` is the usual 500x500
 * rendering, `coverLarge` the 1200x1200 one.
 */
function imageUrl(
  kind: ImageKind,
  value: string | null | undefined,
  size: string = DEFAULT_SIZE,
): string | null {
  if (value === null || value === undefined || value === "") {
    return null;
  }
  if (/^https?:\/\//i.test(value)) {
    return size === DEFAULT_SIZE ? value : value.replace(/\/\d+x\d+-/, `/${size}-`);
  }
  return `${IMAGE_BASE}/${kind}/${value}/${size}-000000-80-0-0.jpg`;
}

function largeImageUrl(
  kind: ImageKind,
  value: string | null | undefined,
): string | null {
  return imageUrl(kind, value, LARGE_SIZE);
}

function mapArtists(node: GwArtistContainer): NamedRef[] {
  const fallback: GwArtistRef = {};
  if (node.ART_ID !== undefined) {
    fallback.ART_ID = node.ART_ID;
  }
  if (node.ART_NAME !== undefined) {
    fallback.ART_NAME = node.ART_NAME;
  }

  const raw: GwArtistRef[] =
    node.ARTISTS !== null && node.ARTISTS !== undefined && node.ARTISTS.length > 0
      ? node.ARTISTS
      : [fallback];

  const seen = new Set<string>();
  const artists: NamedRef[] = [];

  for (const artist of raw) {
    const id = asId(artist.ART_ID);
    if (id === null || seen.has(id)) {
      continue;
    }
    seen.add(id);
    artists.push({ id, name: artist.ART_NAME ?? "Unknown artist" });
  }

  return artists;
}

export function mapGwTrack(node: GwTrackNode): Track | null {
  const id = asId(node.SNG_ID);
  if (id === null) {
    return null;
  }

  const albumId = asId(node.ALB_ID);
  const gain = Number(node.GAIN);
  const gainValue = Number.isFinite(gain) ? gain : null;

  return {
    id,
    title: node.SNG_TITLE ?? "",
    duration: node.DURATION ?? 0,
    explicit: String(node.EXPLICIT_LYRICS ?? "0") === "1",
    isrc: node.ISRC ?? null,
    trackNumber: node.TRACK_NUMBER ?? null,
    diskNumber: node.DISK_NUMBER ?? null,
    bpm: null,
    gain: gainValue,
    artists: mapArtists(node),
    album:
      albumId === null
        ? null
        : {
            id: albumId,
            title: node.ALB_TITLE ?? "",
            cover: imageUrl("cover", node.ALB_PICTURE),
            coverLarge: largeImageUrl("cover", node.ALB_PICTURE),
          },
  };
}

export function mapGwTrackDetail(node: GwTrackNode): TrackDetail | null {
  const track = mapGwTrack(node);
  if (track === null) {
    return null;
  }
  return {
    ...track,
    releaseDate:
      node.DIGITAL_RELEASE_DATE ?? node.PHYSICAL_RELEASE_DATE ?? node.RELEASE_DATE ?? null,
    popularity: node.RANK ?? node.POPULARITY ?? null,
    /** gw-light exposes a preview stream URL at PREVIEW_URL. */
    streamUrl: null,
    mediaToken: node.TRACK_TOKEN ?? null,
  };
}

export function mapGwTracks(nodes: readonly GwTrackNode[] | null | undefined): Track[] {
  const tracks: Track[] = [];
  for (const node of nodes ?? []) {
    const track = mapGwTrack(node);
    if (track !== null) {
      tracks.push(track);
    }
  }
  return tracks;
}

function mapAlbumBase(node: GwAlbumNode): Album | null {
  const id = asId(node.ALB_ID);
  if (id === null) {
    return null;
  }

  return {
    id,
    title: node.ALB_TITLE ?? "",
    type: node.RECORD_TYPE ?? "album",
    cover: imageUrl("cover", node.ALB_PICTURE),
    coverLarge: largeImageUrl("cover", node.ALB_PICTURE),
    artists: mapArtists(node),
    releaseDate:
      node.DIGITAL_RELEASE_DATE ??
      node.PHYSICAL_RELEASE_DATE ??
      node.ORIGINAL_RELEASE_DATE ??
      node.RELEASE_DATE ??
      null,
    explicit: (node.EXPLICIT_ALBUM_CONTENT?.EXPLICIT_LYRICS_STATUS ?? 0) === 1,
    isLive: node.SUBTYPES?.isLive ?? node.IS_LIVE ?? false,
    isCompilation: node.SUBTYPES?.isCompilation ?? node.IS_COMPILATION ?? false,
  };
}

export function mapGwAlbum(node: GwAlbumNode): Album | null {
  return mapAlbumBase(node);
}

export function mapGwAlbumDetail(node: GwAlbumNode): AlbumDetail | null {
  const album = mapAlbumBase(node);
  if (album === null) {
    return null;
  }

  return {
    ...album,
    duration: node.DURATION ?? 0,
    tracksCount: node.NUMBER_TRACK ?? node.SONGS?.length ?? 0,
    discsCount: node.NUMBER_DISC ?? 1,
    fansCount: node.NB_FAN ?? 0,
    label: node.LABEL_NAME ?? null,
    copyright: node.COPYRIGHT ?? null,
  };
}

export function mapGwArtist(node: GwArtistNode): Artist | null {
  const id = asId(node.ART_ID);
  if (id === null) {
    return null;
  }

  return {
    id,
    name: node.ART_NAME ?? "",
    picture: imageUrl("artist", node.ART_PICTURE),
    pictureLarge: largeImageUrl("artist", node.ART_PICTURE),
    fansCount: node.NB_FAN ?? 0,
  };
}

export function mapGwArtistDetail(
  node: GwArtistNode,
  bioOverride?: string | null,
): ArtistDetail | null {
  const artist = mapGwArtist(node);
  if (artist === null) {
    return null;
  }
  return { ...artist, bio: bioOverride ?? node.BIO?.BIO ?? node.BIOGRAPHY ?? null };
}

export function mapGwPlaylist(node: GwPlaylistNode): GwPlaylist | null {
  const id = asId(node.PLAYLIST_ID);
  if (id === null) {
    return null;
  }

  const ownerId = asId(node.PARENT_USER_ID ?? node.USER?.USER_ID);

  return {
    id,
    title: node.TITLE ?? "",
    description: node.DESCRIPTION ?? null,
    picture: imageUrl("playlist", node.PLAYLIST_PICTURE ?? node.PICTURE),
    pictureLarge: largeImageUrl("playlist", node.PLAYLIST_PICTURE ?? node.PICTURE),
    trackCount: node.NB_SONG ?? node.SONGS?.length ?? 0,
    duration: node.DURATION ?? 0,
    owner:
      ownerId === null
        ? null
        : { id: ownerId, name: node.PARENT_USERNAME ?? node.USER?.NAME ?? "" },
  };
}

function asBoolean(value: boolean | string | number | null | undefined): boolean {
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    return value !== 0;
  }
  if (typeof value === "string") {
    return value === "1" || value.toLowerCase() === "true";
  }
  return false;
}

function toIsoDate(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined || value === "") {
    return null;
  }
  const numeric = typeof value === "number" ? value : Number(value);
  if (Number.isFinite(numeric) && numeric > 0) {
    return new Date(numeric * 1000).toISOString();
  }
  return String(value);
}

export function mapGwPodcast(node: GwShowNode): GwPodcast | null {
  const id = asId(node.SHOW_ID);
  if (id === null) {
    return null;
  }
  return {
    id,
    title: node.SHOW_NAME ?? "",
    description: node.SHOW_DESCRIPTION ?? null,
    picture: imageUrl("cover", node.SHOW_ART_MD5),
    pictureLarge: largeImageUrl("cover", node.SHOW_ART_MD5),
    explicit: asBoolean(node.SHOW_IS_EXPLICIT),
  };
}

export function mapGwEpisode(node: GwEpisodeNode): GwEpisode | null {
  const id = asId(node.EPISODE_ID);
  if (id === null) {
    return null;
  }
  const podcastId = asId(node.SHOW_ID);
  return {
    id,
    title: node.EPISODE_TITLE ?? "",
    description: node.EPISODE_DESCRIPTION ?? null,
    duration: node.DURATION ?? 0,
    picture: imageUrl("cover", node.EPISODE_IMAGE_MD5 ?? node.SHOW_ART_MD5),
    pictureLarge: largeImageUrl("cover", node.EPISODE_IMAGE_MD5 ?? node.SHOW_ART_MD5),
    publishedAt: toIsoDate(node.EPISODE_PUBLISHED_TIMESTAMP),
    podcast: podcastId === null ? null : { id: podcastId, name: node.SHOW_NAME ?? "" },
  };
}

export function mapGwLivestream(node: GwLivestreamNode): GwLivestream | null {
  const id = asId(node.LIVESTREAM_ID);
  if (id === null) {
    return null;
  }
  return {
    id,
    title: node.LIVESTREAM_TITLE ?? "",
    description: node.LIVESTREAM_DESCRIPTION ?? null,
    picture: imageUrl("radio", node.LIVESTREAM_IMAGE_MD5),
    pictureLarge: largeImageUrl("radio", node.LIVESTREAM_IMAGE_MD5),
  };
}

export interface GwGenreNode {
  GENRE_ID?: string | number | null;
  GENRE_NAME?: string | null;
  GENRE_PICTURE?: string | null;
}

export function mapGwGenre(node: GwGenreNode): GwGenre | null {
  const id = asId(node.GENRE_ID);
  if (id === null) {
    return null;
  }
  return {
    id,
    name: node.GENRE_NAME ?? "",
    picture: imageUrl("editorial", node.GENRE_PICTURE),
    pictureLarge: largeImageUrl("editorial", node.GENRE_PICTURE),
  };
}
