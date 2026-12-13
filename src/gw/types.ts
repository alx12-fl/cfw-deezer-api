import type { Album, Artist, NamedRef, Track } from "../deezer/types";

export interface GwPlaylist {
  id: string;
  title: string;
  description: string | null;
  picture: string | null;
  trackCount: number;
  duration: number;
  owner: NamedRef | null;
}

export interface GwPodcast {
  id: string;
  title: string;
  description: string | null;
  picture: string | null;
  explicit: boolean;
}

export interface GwEpisode {
  id: string;
  title: string;
  description: string | null;
  duration: number;
  picture: string | null;
  publishedAt: string | null;
  podcast: NamedRef | null;
}

export interface GwLivestream {
  id: string;
  title: string;
  description: string | null;
  picture: string | null;
}

export interface GwGenre {
  id: string;
  name: string;
  picture: string | null;
}

export interface GwSearchResult {
  tracks?: Track[];
  albums?: Album[];
  artists?: Artist[];
  playlists?: GwPlaylist[];
  podcasts?: GwPodcast[];
  episodes?: GwEpisode[];
  livestreams?: GwLivestream[];
}
