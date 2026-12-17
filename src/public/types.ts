/**
 * Raw response shapes from Deezer's public REST API (api.deezer.com/2.0).
 * Field names are snake_case as Deezer returns them; mappers translate them
 * into the proxy's camelCase contract.
 */

export interface PublicError {
  type?: string;
  message?: string;
  code?: number;
}

export interface PublicList<T> {
  data?: T[] | null;
  total?: number | null;
  next?: string | null;
  error?: PublicError | null;
}

export interface PublicArtistRef {
  id?: string | number | null;
  name?: string | null;
  link?: string | null;
  picture?: string | null;
  picture_small?: string | null;
  picture_medium?: string | null;
  picture_big?: string | null;
  picture_xl?: string | null;
  nb_album?: number | null;
  nb_fan?: number | null;
  radio?: boolean | null;
  tracklist?: string | null;
  type?: string | null;
}

export interface PublicAlbumRef {
  id?: string | number | null;
  title?: string | null;
  link?: string | null;
  cover?: string | null;
  cover_small?: string | null;
  cover_medium?: string | null;
  cover_big?: string | null;
  cover_xl?: string | null;
  md5_image?: string | null;
  type?: string | null;
}

export interface PublicContributor {
  id?: string | number | null;
  name?: string | null;
  role?: string | null;
  type?: string | null;
}

export interface PublicTrack {
  id?: string | number | null;
  readable?: boolean | null;
  title?: string | null;
  title_short?: string | null;
  title_version?: string | null;
  isrc?: string | null;
  link?: string | null;
  share?: string | null;
  duration?: number | null;
  track_position?: number | null;
  disk_number?: number | null;
  rank?: number | null;
  release_date?: string | null;
  explicit_lyrics?: number | boolean | null;
  explicit_content_lyrics?: number | boolean | null;
  explicit_content_cover?: number | boolean | null;
  preview?: string | null;
  bpm?: number | null;
  gain?: number | null;
  available_countries?: string[] | null;
  contributors?: PublicContributor[] | null;
  md5_image?: string | null;
  track_token?: string | null;
  artist?: PublicArtistRef | null;
  album?: PublicAlbumRef | null;
  type?: string | null;
  time_add?: number | null;
}

export interface PublicAlbum {
  id?: string | number | null;
  title?: string | null;
  upc?: string | null;
  link?: string | null;
  share?: string | null;
  cover?: string | null;
  cover_small?: string | null;
  cover_medium?: string | null;
  cover_big?: string | null;
  cover_xl?: string | null;
  md5_image?: string | null;
  genre_id?: string | number | null;
  genres?: { id?: string | number | null; name?: string | null }[] | null;
  label?: string | null;
  nb_tracks?: number | null;
  duration?: number | null;
  fans?: number | null;
  release_date?: string | null;
  record_type?: string | null;
  available?: boolean | null;
  tracklist?: string | null;
  explicit_lyrics?: number | boolean | null;
  explicit_content_lyrics?: number | boolean | null;
  explicit_content_cover?: number | boolean | null;
  contributors?: PublicContributor[] | null;
  artist?: PublicArtistRef | null;
  type?: string | null;
  tracks?: PublicTrack[] | null;
}

export interface PublicPlaylist {
  id?: string | number | null;
  title?: string | null;
  description?: string | null;
  duration?: number | null;
  public?: boolean | null;
  is_loved_track?: number | boolean | null;
  collaborative?: boolean | null;
  nb_tracks?: number | null;
  fans?: number | null;
  link?: string | null;
  share?: string | null;
  picture?: string | null;
  picture_small?: string | null;
  picture_medium?: string | null;
  picture_big?: string | null;
  picture_xl?: string | null;
  checksum?: string | null;
  tracklist?: string | null;
  creation_date?: string | null;
  add_date?: string | null;
  mod_date?: string | null;
  md5_image?: string | null;
  picture_type?: string | null;
  creator?: { id?: string | number | null; name?: string | null } | null;
  type?: string | null;
  tracks?: PublicTrack[] | null;
}

export interface PublicGenre {
  id?: string | number | null;
  name?: string | null;
  picture?: string | null;
  picture_small?: string | null;
  picture_medium?: string | null;
  picture_big?: string | null;
  picture_xl?: string | null;
  type?: string | null;
}

export interface PublicPodcast {
  id?: string | number | null;
  title?: string | null;
  description?: string | null;
  available?: boolean | null;
  fans?: number | null;
  link?: string | null;
  share?: string | null;
  picture?: string | null;
  picture_small?: string | null;
  picture_medium?: string | null;
  picture_big?: string | null;
  picture_xl?: string | null;
  type?: string | null;
}

export interface PublicPodcastEpisode {
  id?: string | number | null;
  title?: string | null;
  description?: string | null;
  release_date?: string | null;
  duration?: number | null;
  picture?: string | null;
  type?: string | null;
}

export interface PublicChartTrack extends PublicTrack {
  position?: number | null;
}

export interface PublicChartPlaylist extends PublicPlaylist {
  user?: { id?: string | number | null; name?: string | null } | null;
}
