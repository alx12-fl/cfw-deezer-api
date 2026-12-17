import type {
  Album,
  AlbumDetail,
  Artist,
  ArtistDetail,
  Audiobook,
  AudiobookChapter,
  AudiobookChapterDetail,
  ChartEntry,
  Credit,
  EntityRef,
  ListResponse,
  Livestream,
  Lyrics,
  NamedRef,
  Page,
  Playlist,
  Podcast,
  PodcastEpisode,
  PodcastEpisodeDetail,
  Track,
  TrackDetail,
} from "./types";

export interface ImageNode {
  urls?: readonly string[] | null;
  /** The 1200x1200 rendering, requested alongside the default one. */
  large?: { urls?: readonly string[] | null } | null;
}

export interface NamedNode {
  id: string;
  name: string;
}

export interface ContributorEdge {
  roles?: readonly string[] | null;
  node?: NamedNode | null;
}

export interface ContributorsConnection {
  edges?: ReadonlyArray<ContributorEdge | null> | null;
}

export interface AlbumRefNode {
  id: string;
  displayTitle: string;
  cover?: ImageNode | null;
}

export interface DiskInfoNode {
  diskNumber?: number | null;
  trackNumber?: number | null;
}

export interface TrackNode {
  id: string;
  title: string;
  duration: number;
  isExplicit?: boolean | null;
  ISRC?: string | null;
  /** Pipe exposes stream access through `media { token { payload } }` (no direct URL on Track). */
  media?: { token?: { payload?: string | null } | null } | null;
  releaseDate?: string | null;
  popularity?: number | null;
  bpm?: number | null;
  gain?: number | null;
  diskInfo?: DiskInfoNode | null;
  album?: AlbumRefNode | null;
  contributors?: ContributorsConnection | null;
  credits?: ContributorsConnection | null;
}

export interface AlbumNode {
  id: string;
  displayTitle: string;
  type: string;
  cover?: ImageNode | null;
  releaseDate?: string | null;
  isExplicit?: boolean | null;
  duration: number;
  tracksCount: number;
  discsCount: number;
  fansCount: number;
  label?: string | null;
  copyright?: string | null;
  subtypes?: { isLive?: boolean | null; isCompilation?: boolean | null } | null;
  contributors?: ContributorsConnection | null;
  credits?: ContributorsConnection | null;
}

export interface ArtistNode {
  id: string;
  name: string;
  fansCount: number;
  picture?: ImageNode | null;
  bio?: { full: string } | null;
}

export interface PlaylistNode {
  id: string;
  title: string;
  description?: string | null;
  picture?: ImageNode | null;
  estimatedTracksCount: number;
  estimatedDuration: number;
  fansCount: number;
  lastModificationDate: string;
  isPrivate: boolean;
  isCollaborative: boolean;
  owner?: NamedNode | null;
}

export interface PageInfoNode {
  hasNextPage: boolean;
  endCursor?: string | null;
}

export interface Connection<T> {
  edges?: ReadonlyArray<{ node?: T | null } | null> | null;
  pageInfo?: PageInfoNode | null;
}

export function pickImage(image: ImageNode | null | undefined): string | null {
  return image?.urls?.[0] ?? null;
}

/** The high-resolution rendering of the same artwork (1200x1200). */
export function pickLargeImage(image: ImageNode | null | undefined): string | null {
  return image?.large?.urls?.[0] ?? null;
}

export function mapContributors(
  connection: ContributorsConnection | null | undefined,
): NamedRef[] {
  const seen = new Set<string>();
  const result: NamedRef[] = [];

  for (const edge of connection?.edges ?? []) {
    const node = edge?.node;
    if (node === null || node === undefined || seen.has(node.id)) {
      continue;
    }
    seen.add(node.id);
    result.push({ id: node.id, name: node.name });
  }

  return result;
}

export function mapPage(pageInfo: PageInfoNode | null | undefined): Page {
  const hasNextPage = pageInfo?.hasNextPage ?? false;
  return {
    hasNextPage,
    nextCursor: hasNextPage ? (pageInfo?.endCursor ?? null) : null,
  };
}

export function mapConnection<TNode, TOutput>(
  connection: Connection<TNode> | null | undefined,
  mapNode: (node: TNode) => TOutput,
): ListResponse<TOutput> {
  const data: TOutput[] = [];
  for (const edge of connection?.edges ?? []) {
    if (edge?.node !== null && edge?.node !== undefined) {
      data.push(mapNode(edge.node));
    }
  }
  return { data, page: mapPage(connection?.pageInfo) };
}

export function mapTrack(node: TrackNode): Track {
  const diskInfo = node.diskInfo;
  return {
    id: node.id,
    title: node.title,
    duration: node.duration,
    explicit: node.isExplicit ?? false,
    isrc: node.ISRC ?? null,
    trackNumber: diskInfo?.trackNumber ?? null,
    diskNumber: diskInfo?.diskNumber ?? null,
    bpm: node.bpm ?? null,
    gain: node.gain ?? null,
    artists: mapContributors(node.contributors),
    album:
      node.album === null || node.album === undefined
        ? null
        : {
            id: node.album.id,
            title: node.album.displayTitle,
            cover: pickImage(node.album.cover),
            coverLarge: pickLargeImage(node.album.cover),
          },
  };
}

export function mapCredits(connection: ContributorsConnection | null | undefined): Credit[] {
  const byId = new Map<string, Credit>();

  for (const edge of connection?.edges ?? []) {
    const node = edge?.node;
    if (node === null || node === undefined) {
      continue;
    }
    const roles = [...(edge?.roles ?? [])];
    const existing = byId.get(node.id);
    if (existing === undefined) {
      byId.set(node.id, { id: node.id, name: node.name, roles: [...new Set(roles)] });
    } else {
      existing.roles = [...new Set([...existing.roles, ...roles])];
    }
  }

  return [...byId.values()];
}

export function mapTrackDetail(node: TrackNode): TrackDetail {
  return {
    ...mapTrack(node),
    releaseDate: node.releaseDate ?? null,
    popularity: node.popularity ?? null,
    /** Pipe GraphQL Track does not expose a direct playable URL; resolving one
     * requires a separate media.get_url call outside this proxy's scope. */
    streamUrl: null,
    mediaToken: node.media?.token?.payload ?? null,
    contributors: mapCredits(node.credits ?? node.contributors),
  };
}

/** Pipe's `Lyrics` object (every field is optional on the wire). */
export interface LyricsNode {
  id?: string | null;
  text?: string | null;
  copyright?: string | null;
  writers?: string | null;
  licence?: string | null;
  synchronizedLines?: ReadonlyArray<{
    lrcTimestamp?: string | null;
    line?: string | null;
    lineTranslated?: string | null;
    milliseconds?: number | null;
    duration?: number | null;
  } | null> | null;
  synchronizedWordByWordLines?: ReadonlyArray<{
    start?: number | null;
    end?: number | null;
    words?: ReadonlyArray<{
      start?: number | null;
      end?: number | null;
      word?: string | null;
    } | null> | null;
  } | null> | null;
}

export function mapLyrics(node: LyricsNode | null | undefined): Lyrics | null {
  if (node === null || node === undefined || node.id === null || node.id === undefined) {
    return null;
  }

  return {
    id: String(node.id),
    text: node.text ?? null,
    copyright: node.copyright ?? null,
    writers: node.writers ?? null,
    licence: node.licence ?? null,
    synchronizedLines: (node.synchronizedLines ?? [])
      .filter((line): line is NonNullable<typeof line> => line !== null && line !== undefined)
      .map((line) => ({
        lrcTimestamp: line.lrcTimestamp ?? null,
        line: line.line ?? "",
        lineTranslated: line.lineTranslated ?? null,
        milliseconds: line.milliseconds ?? null,
        duration: line.duration ?? null,
      })),
    synchronizedWordByWordLines: (node.synchronizedWordByWordLines ?? [])
      .filter((line): line is NonNullable<typeof line> => line !== null && line !== undefined)
      .map((line) => ({
        start: line.start ?? null,
        end: line.end ?? null,
        words: (line.words ?? [])
          .filter((word): word is NonNullable<typeof word> => word !== null && word !== undefined)
          .map((word) => ({
            start: word.start ?? null,
            end: word.end ?? null,
            text: word.word ?? "",
          })),
      })),
  };
}

export function mapAlbum(node: AlbumNode): Album {
  return {
    id: node.id,
    title: node.displayTitle,
    type: node.type,
    cover: pickImage(node.cover),
    coverLarge: pickLargeImage(node.cover),
    artists: mapContributors(node.contributors),
    releaseDate: node.releaseDate ?? null,
    explicit: node.isExplicit ?? false,
    isLive: node.subtypes?.isLive ?? false,
    isCompilation: node.subtypes?.isCompilation ?? false,
  };
}

export function mapAlbumDetail(node: AlbumNode): AlbumDetail {
  return {
    ...mapAlbum(node),
    duration: node.duration,
    tracksCount: node.tracksCount,
    discsCount: node.discsCount,
    fansCount: node.fansCount,
    label: node.label ?? null,
    copyright: node.copyright ?? null,
    contributors: mapCredits(node.credits ?? node.contributors),
  };
}

export function mapArtist(node: ArtistNode): Artist {
  return {
    id: node.id,
    name: node.name,
    picture: pickImage(node.picture),
    pictureLarge: pickLargeImage(node.picture),
    fansCount: node.fansCount,
  };
}

export function mapArtistDetail(node: ArtistNode): ArtistDetail {
  return {
    ...mapArtist(node),
    bio: node.bio?.full ?? null,
  };
}

export function mapPlaylist(node: PlaylistNode): Playlist {
  return {
    id: node.id,
    title: node.title,
    description: node.description ?? null,
    picture: pickImage(node.picture),
    pictureLarge: pickLargeImage(node.picture),
    trackCount: node.estimatedTracksCount,
    duration: node.estimatedDuration,
    fansCount: node.fansCount,
    owner:
      node.owner === null || node.owner === undefined
        ? null
        : { id: node.owner.id, name: node.owner.name },
    lastModifiedAt: node.lastModificationDate,
    isPrivate: node.isPrivate,
    isCollaborative: node.isCollaborative,
  };
}

export interface PodcastNode {
  id: string;
  displayTitle: string;
  cover?: ImageNode | null;
  description?: string | null;
  isExplicit?: boolean | null;
  type?: string | null;
}

export interface PodcastEpisodeNode {
  id: string;
  title: string;
  description?: string | null;
  duration: number;
  cover?: ImageNode | null;
  releaseDate: string;
  publicationDate?: string | null;
  podcast?: { id: string; displayTitle?: string | null } | null;
}

export interface LivestreamNode {
  id: string;
  name: string;
  language?: string | null;
  isOnStream?: boolean | null;
  description?: string | null;
  country?: string | null;
  cover?: ImageNode | null;
}

export interface AudiobookContributorEdge {
  roles?: readonly string[] | null;
  node?: NamedNode | null;
}

export interface AudiobookNode {
  id: string;
  displayTitle?: string | null;
  upc?: string | null;
  cover?: ImageNode | null;
  description?: string | null;
  duration: number;
  releaseDate?: string | null;
  fansCount: number;
  isExplicit?: boolean | null;
  chaptersCount: number;
  discsCount: number;
  producerLine?: string | null;
  publisher?: string | null;
  contributors?: {
    edges?: ReadonlyArray<AudiobookContributorEdge | null> | null;
  } | null;
}

export interface AudiobookChapterNode {
  id: string;
  isrc: string;
  displayTitle: string;
  duration: number;
  isExplicit?: boolean | null;
  diskInfo?: { diskNumber?: number | null; chapterPosition?: number | null } | null;
  audiobook?: { id: string; displayTitle?: string | null } | null;
}

export function mapPodcast(node: PodcastNode): Podcast {
  return {
    id: node.id,
    title: node.displayTitle,
    cover: pickImage(node.cover),
    coverLarge: pickLargeImage(node.cover),
    description: node.description ?? null,
    explicit: node.isExplicit ?? false,
    type: node.type ?? "podcast",
  };
}

export function mapPodcastEpisode(node: PodcastEpisodeNode): PodcastEpisode {
  return {
    id: node.id,
    title: node.title,
    description: node.description ?? null,
    duration: node.duration,
    cover: pickImage(node.cover),
    coverLarge: pickLargeImage(node.cover),
    releaseDate: node.releaseDate,
    publicationDate: node.publicationDate ?? null,
  };
}

export function mapPodcastEpisodeDetail(node: PodcastEpisodeNode): PodcastEpisodeDetail {
  const podcast: EntityRef | null =
    node.podcast === null || node.podcast === undefined
      ? null
      : { id: node.podcast.id, title: node.podcast.displayTitle ?? "" };
  return { ...mapPodcastEpisode(node), podcast };
}

export function mapLivestream(node: LivestreamNode): Livestream {
  return {
    id: node.id,
    name: node.name,
    language: node.language ?? null,
    description: node.description ?? null,
    onStream: node.isOnStream ?? false,
    country: node.country ?? null,
    cover: pickImage(node.cover),
    coverLarge: pickLargeImage(node.cover),
  };
}

function splitAudiobookContributors(connection: AudiobookNode["contributors"]): {
  authors: NamedRef[];
  narrators: NamedRef[];
} {
  const authors = new Map<string, NamedRef>();
  const narrators = new Map<string, NamedRef>();

  for (const edge of connection?.edges ?? []) {
    const node = edge?.node;
    if (node === null || node === undefined) {
      continue;
    }
    for (const role of edge?.roles ?? []) {
      if (role === "AUTHOR") {
        authors.set(node.id, { id: node.id, name: node.name });
      } else if (role === "NARRATOR") {
        narrators.set(node.id, { id: node.id, name: node.name });
      }
    }
  }

  return { authors: [...authors.values()], narrators: [...narrators.values()] };
}

export function mapAudiobook(node: AudiobookNode): Audiobook {
  const { authors, narrators } = splitAudiobookContributors(node.contributors);
  return {
    id: node.id,
    title: node.displayTitle ?? "",
    upc: node.upc ?? null,
    cover: pickImage(node.cover),
    coverLarge: pickLargeImage(node.cover),
    description: node.description ?? null,
    duration: node.duration,
    releaseDate: node.releaseDate ?? null,
    explicit: node.isExplicit ?? false,
    fansCount: node.fansCount,
    chaptersCount: node.chaptersCount,
    discsCount: node.discsCount,
    producerLine: node.producerLine ?? null,
    publisher: node.publisher ?? null,
    authors,
    narrators,
  };
}

export function mapAudiobookChapter(node: AudiobookChapterNode): AudiobookChapter {
  return {
    id: node.id,
    title: node.displayTitle,
    isrc: node.isrc,
    duration: node.duration,
    explicit: node.isExplicit ?? false,
    diskNumber: node.diskInfo?.diskNumber ?? null,
    chapterPosition: node.diskInfo?.chapterPosition ?? null,
  };
}

export function mapAudiobookChapterDetail(
  node: AudiobookChapterNode,
): AudiobookChapterDetail {
  const audiobook: EntityRef | null =
    node.audiobook === null || node.audiobook === undefined
      ? null
      : { id: node.audiobook.id, title: node.audiobook.displayTitle ?? "" };
  return { ...mapAudiobookChapter(node), audiobook };
}

export interface ChartEdge<T> {
  position: number;
  variation: number;
  node?: T | null;
}

export interface ChartConnection<T> {
  edges?: ReadonlyArray<ChartEdge<T> | null> | null;
}

export function mapChartConnection<TNode, TOutput>(
  connection: ChartConnection<TNode> | null | undefined,
  mapNode: (node: TNode) => TOutput | null,
): ChartEntry<TOutput>[] {
  const entries: ChartEntry<TOutput>[] = [];

  for (const edge of connection?.edges ?? []) {
    if (edge?.node === null || edge?.node === undefined) {
      continue;
    }
    const item = mapNode(edge.node);
    if (item !== null) {
      entries.push({ position: edge.position, variation: edge.variation, item });
    }
  }

  return entries;
}
