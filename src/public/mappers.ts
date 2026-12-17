import type {
  Album,
  AlbumDetail,
  Artist,
  ArtistDetail,
  Credit,
  NamedRef,
  Playlist,
  Podcast,
  PodcastEpisode,
  Track,
  TrackDetail,
} from "../deezer/types";
import type {
  PublicAlbum,
  PublicAlbumRef,
  PublicArtistRef,
  PublicContributor,
  PublicGenre,
  PublicPlaylist,
  PublicPodcast,
  PublicPodcastEpisode,
  PublicTrack,
} from "./types";

const IMAGE_BASE = "https://e-cdns-images.dzcdn.net/images";

export interface PublicGenreDetail {
  id: string;
  name: string;
  picture: string | null;
}

function asId(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value);
  return text === "" ? null : text;
}

function asNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function asExplicit(value: number | boolean | null | undefined): boolean {
  if (typeof value === "boolean") return value;
  return Number(value ?? 0) > 0;
}

/** Builds a cover URL from an md5 image hash (track payloads only carry md5). */
function coverFromMd5(md5: string | null | undefined): string | null {
  if (md5 === null || md5 === undefined || md5 === "") return null;
  return `${IMAGE_BASE}/cover/${md5}/500x500-000000-80-0-0.jpg`;
}

function firstUrl(...candidates: (string | null | undefined)[]): string | null {
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate !== "") return candidate;
  }
  return null;
}

function artistRef(artist: PublicArtistRef | null | undefined): NamedRef | null {
  const id = asId(artist?.id);
  if (id === null) return null;
  return { id, name: artist?.name ?? "Unknown artist" };
}

function contributorRefs(contributors: PublicContributor[] | null | undefined): NamedRef[] {
  const result: NamedRef[] = [];
  const seen = new Set<string>();
  for (const contributor of contributors ?? []) {
    const id = asId(contributor.id);
    if (id === null || seen.has(id)) continue;
    seen.add(id);
    result.push({ id, name: contributor.name ?? "Unknown artist" });
  }
  return result;
}

function contributorCredits(
  contributors: PublicContributor[] | null | undefined,
): Credit[] {
  const result: Credit[] = [];
  const seen = new Set<string>();
  for (const contributor of contributors ?? []) {
    const id = asId(contributor.id);
    if (id === null || seen.has(id)) continue;
    seen.add(id);
    result.push({
      id,
      name: contributor.name ?? "Unknown artist",
      roles: contributor.role === null || contributor.role === undefined ? [] : [contributor.role],
    });
  }
  return result;
}

function albumRef(album: PublicAlbumRef | null | undefined): {
  id: string;
  title: string;
  cover: string | null;
} | null {
  const id = asId(album?.id);
  if (id === null) return null;
  return {
    id,
    title: album?.title ?? "",
    cover: firstUrl(album?.cover_xl, album?.cover_big, album?.cover_medium, album?.cover) ??
      coverFromMd5(album?.md5_image),
  };
}

export function mapPublicTrack(track: PublicTrack): Track | null {
  const id = asId(track.id);
  if (id === null) return null;

  const artists: NamedRef[] = [];
  const primary = artistRef(track.artist);
  if (primary !== null) artists.push(primary);
  for (const contributor of contributorRefs(track.contributors)) {
    if (!artists.some((artist) => artist.id === contributor.id)) artists.push(contributor);
  }

  return {
    id,
    title: track.title ?? "",
    duration: track.duration ?? 0,
    explicit: asExplicit(track.explicit_lyrics ?? track.explicit_content_lyrics),
    isrc: track.isrc ?? null,
    trackNumber: asNumber(track.track_position),
    diskNumber: asNumber(track.disk_number),
    artists,
    album: albumRef(track.album),
    bpm: asNumber(track.bpm),
    gain: asNumber(track.gain),
  };
}

export function mapPublicTrackDetail(track: PublicTrack): TrackDetail | null {
  const mapped = mapPublicTrack(track);
  if (mapped === null) return null;
  return {
    ...mapped,
    releaseDate: track.release_date ?? null,
    popularity: asNumber(track.rank),
    streamUrl: null,
    mediaToken: track.track_token ?? null,
    contributors: contributorCredits(track.contributors),
  };
}

export function mapPublicAlbum(album: PublicAlbum): Album | null {
  const id = asId(album.id);
  if (id === null) return null;

  const artists: NamedRef[] = [];
  const primary = artistRef(album.artist);
  if (primary !== null) artists.push(primary);
  for (const contributor of contributorRefs(album.contributors)) {
    if (!artists.some((artist) => artist.id === contributor.id)) artists.push(contributor);
  }

  const recordType = album.record_type ?? "album";
  return {
    id,
    title: album.title ?? "",
    type: album.type ?? "album",
    cover: firstUrl(album.cover_xl, album.cover_big, album.cover_medium, album.cover) ??
      coverFromMd5(album.md5_image),
    artists,
    releaseDate: album.release_date ?? null,
    explicit: asExplicit(album.explicit_lyrics ?? album.explicit_content_lyrics),
    isLive: false,
    isCompilation: recordType === "compilation",
  };
}

export function mapPublicAlbumDetail(album: PublicAlbum): AlbumDetail | null {
  const mapped = mapPublicAlbum(album);
  if (mapped === null) return null;
  return {
    ...mapped,
    duration: album.duration ?? 0,
    tracksCount: album.nb_tracks ?? album.tracks?.length ?? 0,
    discsCount: 1,
    fansCount: album.fans ?? 0,
    label: album.label ?? null,
    copyright: null,
    contributors: contributorCredits(album.contributors),
  };
}

export function mapPublicArtist(artist: PublicArtistRef): Artist | null {
  const id = asId(artist.id);
  if (id === null) return null;
  return {
    id,
    name: artist.name ?? "",
    picture: firstUrl(artist.picture_xl, artist.picture_big, artist.picture_medium, artist.picture),
    fansCount: artist.nb_fan ?? 0,
  };
}

export function mapPublicArtistDetail(artist: PublicArtistRef): ArtistDetail | null {
  const mapped = mapPublicArtist(artist);
  if (mapped === null) return null;
  return { ...mapped, bio: null };
}

export function mapPublicPlaylist(playlist: PublicPlaylist): Playlist | null {
  const id = asId(playlist.id);
  if (id === null) return null;

  const creatorId = asId(playlist.creator?.id);
  const modified = asNumber(playlist.mod_date);

  return {
    id,
    title: playlist.title ?? "",
    description: playlist.description ?? null,
    picture: firstUrl(
      playlist.picture_xl,
      playlist.picture_big,
      playlist.picture_medium,
      playlist.picture,
    ) ?? coverFromMd5(playlist.md5_image),
    trackCount: playlist.nb_tracks ?? playlist.tracks?.length ?? 0,
    duration: playlist.duration ?? 0,
    fansCount: playlist.fans ?? 0,
    owner:
      creatorId === null
        ? null
        : { id: creatorId, name: playlist.creator?.name ?? "Unknown user" },
    lastModifiedAt: modified === null ? "" : new Date(modified * 1000).toISOString(),
    isPrivate: playlist.public === false,
    isCollaborative: playlist.collaborative === true,
  };
}

export function mapPublicGenre(genre: PublicGenre): PublicGenreDetail | null {
  const id = asId(genre.id);
  if (id === null) return null;
  return {
    id,
    name: genre.name ?? "",
    picture: firstUrl(genre.picture_xl, genre.picture_big, genre.picture_medium, genre.picture),
  };
}

export function mapPublicPodcast(podcast: PublicPodcast): Podcast | null {
  const id = asId(podcast.id);
  if (id === null) return null;
  return {
    id,
    title: podcast.title ?? "",
    cover: firstUrl(
      podcast.picture_xl,
      podcast.picture_big,
      podcast.picture_medium,
      podcast.picture,
    ),
    description: podcast.description ?? null,
    explicit: false,
    type: podcast.type ?? "podcast",
  };
}

export function mapPublicPodcastEpisode(episode: PublicPodcastEpisode): PodcastEpisode | null {
  const id = asId(episode.id);
  if (id === null) return null;
  return {
    id,
    title: episode.title ?? "",
    description: episode.description ?? null,
    duration: episode.duration ?? 0,
    cover: episode.picture ?? null,
    releaseDate: episode.release_date ?? "",
    publicationDate: episode.release_date ?? null,
  };
}
