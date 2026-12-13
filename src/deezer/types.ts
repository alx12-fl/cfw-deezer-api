export interface NamedRef {
  id: string;
  name: string;
}

export interface AlbumRef {
  id: string;
  title: string;
  cover: string | null;
}

export interface Track {
  id: string;
  title: string;
  /** Duration in seconds. */
  duration: number;
  explicit: boolean;
  isrc: string | null;
  trackNumber: number | null;
  diskNumber: number | null;
  artists: NamedRef[];
  album: AlbumRef | null;
}

export interface Credit extends NamedRef {
  roles: string[];
}

export interface ChartEntry<T> {
  position: number;
  variation: number;
  item: T;
}

export interface Charts {
  tracks?: ChartEntry<Track>[];
  albums?: ChartEntry<Album>[];
  artists?: ChartEntry<Artist>[];
  playlists?: ChartEntry<Playlist>[];
}

export interface TrackDetail extends Track {
  releaseDate: string | null;
  popularity: number | null;
  bpm?: number | null;
  gain?: number | null;
  streamUrl: string | null;
  mediaToken: string | null;
  contributors?: Credit[];
}

export interface Album {
  id: string;
  title: string;
  type: string;
  cover: string | null;
  artists: NamedRef[];
  releaseDate: string | null;
  explicit: boolean;
  isLive: boolean;
  isCompilation: boolean;
}

export interface AlbumDetail extends Album {
  /** Duration in seconds. */
  duration: number;
  tracksCount: number;
  discsCount: number;
  fansCount: number;
  label: string | null;
  copyright: string | null;
  contributors?: Credit[];
}

export interface Artist {
  id: string;
  name: string;
  picture: string | null;
  fansCount: number;
}

export interface ArtistDetail extends Artist {
  bio: string | null;
}

export interface Playlist {
  id: string;
  title: string;
  description: string | null;
  picture: string | null;
  trackCount: number;
  /** Estimated duration in seconds. */
  duration: number;
  fansCount: number;
  owner: NamedRef | null;
  lastModifiedAt: string;
  isPrivate: boolean;
  isCollaborative: boolean;
}

export interface EntityRef {
  id: string;
  title: string;
}

export interface Podcast {
  id: string;
  title: string;
  cover: string | null;
  description: string | null;
  explicit: boolean;
  type: string;
}

export interface PodcastEpisode {
  id: string;
  title: string;
  description: string | null;
  duration: number;
  cover: string | null;
  releaseDate: string;
  publicationDate: string | null;
}

export interface PodcastEpisodeDetail extends PodcastEpisode {
  podcast: EntityRef | null;
}

export interface Livestream {
  id: string;
  name: string;
  language: string | null;
  description: string | null;
  onStream: boolean;
  country: string | null;
  cover: string | null;
}

export interface Audiobook {
  id: string;
  title: string;
  upc: string | null;
  cover: string | null;
  description: string | null;
  duration: number;
  releaseDate: string | null;
  explicit: boolean;
  fansCount: number;
  chaptersCount: number;
  discsCount: number;
  producerLine: string | null;
  publisher: string | null;
  authors: NamedRef[];
  narrators: NamedRef[];
}

export interface AudiobookChapter {
  id: string;
  title: string;
  isrc: string;
  duration: number;
  explicit: boolean;
  diskNumber: number | null;
  chapterPosition: number | null;
}

export interface AudiobookChapterDetail extends AudiobookChapter {
  audiobook: EntityRef | null;
}

export interface Page {
  hasNextPage: boolean;
  nextCursor: string | null;
}

export interface ListResponse<T> {
  data: T[];
  page: Page;
}

export interface SearchResult {
  tracks?: Track[];
  albums?: Album[];
  artists?: Artist[];
  playlists?: Playlist[];
  podcasts?: Podcast[];
  episodes?: PodcastEpisode[];
  livestreams?: Livestream[];
}
