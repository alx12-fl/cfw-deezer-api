/**
 * Pipe renders artwork on demand: `urls` takes the requested size, so the
 * proxy asks for the usual 500x500 rendering and for the 1200x1200 one
 * alongside it.
 */
const COVER = `cover {
    urls(pictureRequest: { width: 500, height: 500 })
    large: urls(pictureRequest: { width: 1200, height: 1200 })
  }`;

const PICTURE = `picture {
    urls(pictureRequest: { width: 500, height: 500 })
    large: urls(pictureRequest: { width: 1200, height: 1200 })
  }`;

const TRACK_CARD = `fragment TrackCard on Track {
  id
  title
  duration
  isExplicit
  ISRC
  bpm
  gain
  diskInfo {
    diskNumber
    trackNumber
  }
  album {
    id
    displayTitle
    ${COVER}
  }
  contributors(first: 10, roles: [MAIN, FEATURED]) {
    edges {
      roles
      node {
        ... on Artist {
          id
          name
        }
      }
    }
  }
}`;

const ALBUM_CARD = `fragment AlbumCard on Album {
  id
  displayTitle
  type
  releaseDate
  isExplicit
  ${COVER}
  contributors(first: 10, roles: [MAIN]) {
    edges {
      node {
        ... on Artist {
          id
          name
        }
      }
    }
  }
}`;

const ARTIST_CARD = `fragment ArtistCard on Artist {
  id
  name
  fansCount
  ${PICTURE}
}`;

const PLAYLIST_CARD = `fragment PlaylistCard on Playlist {
  id
  title
  description
  ${PICTURE}
  estimatedTracksCount
  estimatedDuration
  fansCount
  lastModificationDate
  owner {
    id
    name
  }
}`;

const PODCAST_CARD = `fragment PodcastCard on Podcast {
  id
  displayTitle
  ${COVER}
  description
  isExplicit
  type
}`;

const PODCAST_EPISODE_CARD = `fragment PodcastEpisodeCard on PodcastEpisode {
  id
  title
  description
  duration
  ${COVER}
  releaseDate
  publicationDate
}`;

const LIVESTREAM_CARD = `fragment LivestreamCard on Livestream {
  id
  name
  language
  isOnStream
  description
  country
  ${COVER}
}`;

const AUDIOBOOK_CARD = `fragment AudiobookCard on Audiobook {
  id
  displayTitle
  upc
  ${COVER}
  description
  duration
  releaseDate
  fansCount
  isExplicit
  chaptersCount
  discsCount
  producerLine
  publisher
  contributors(first: 10, roles: [AUTHOR, NARRATOR]) {
    edges {
      roles
      node {
        ... on Artist {
          id
          name
        }
      }
    }
  }
}`;

const AUDIOBOOK_CHAPTER_CARD = `fragment AudiobookChapterCard on AudiobookChapter {
  id
  isrc
  displayTitle
  diskInfo {
    diskNumber
    chapterPosition
  }
  duration
  isExplicit
}`;

const PAGE_INFO = `fragment PageInfoFields on PageInfo {
  hasNextPage
  endCursor
}`;

export const TRACK_QUERY = `query Track($id: String!) {
  track(trackId: $id) {
    ...TrackCard
    media {
      token {
        payload
      }
    }
    releaseDate
    popularity
    bpm
    gain
    credits: contributors(first: 20, roles: [MAIN, SECONDARY, AUTHOR, FEATURED, COMPOSER, CONDUCTOR, ORCHESTRA]) {
      edges {
        roles
        node {
          ... on Artist {
            id
            name
          }
        }
      }
    }
  }
}
${TRACK_CARD}`;

const LYRICS_FIELDS = `fragment LyricsFields on Lyrics {
  id
  text
  copyright
  writers
  licence
  synchronizedLines {
    lrcTimestamp
    line
    lineTranslated
    milliseconds
    duration
  }
  synchronizedWordByWordLines {
    start
    end
    words {
      start
      end
      word
    }
  }
}`;

/**
 * Lyrics for one track. Deezer gates the lyrics body behind the account's
 * offer ("Lyrics content is not available with your offer"), so this query
 * can come back with partial errors and a null `lyrics` object.
 */
export const LYRICS_QUERY = `query Lyrics($id: String!) {
  track(trackId: $id) {
    id
    title
    hasSynchronizedLyrics
    lyrics {
      ...LyricsFields
    }
  }
}
${LYRICS_FIELDS}`;

/**
 * Fallback selection used when the full lyrics query is refused by the
 * offer check: the synchronized timelines can still resolve on their own.
 */
export const LYRICS_SYNCED_QUERY = `query LyricsSynced($id: String!) {
  track(trackId: $id) {
    id
    title
    hasSynchronizedLyrics
    lyrics {
      id
      synchronizedLines {
        lrcTimestamp
        line
        lineTranslated
        milliseconds
        duration
      }
      synchronizedWordByWordLines {
        start
        end
        words {
          start
          end
          word
        }
      }
    }
  }
}`;

export const ALBUM_QUERY = `query Album($id: String!) {
  album(albumId: $id) {
    ...AlbumCard
    duration
    tracksCount
    discsCount
    fansCount
    label
    copyright
    subtypes {
      isLive
      isCompilation
    }
    credits: contributors(first: 20, roles: [MAIN, FEATURED]) {
      edges {
        roles
        node {
          ... on Artist {
            id
            name
          }
        }
      }
    }
  }
}
${ALBUM_CARD}`;

export const ALBUM_TRACKS_QUERY = `query AlbumTracks($id: String!, $limit: Int!, $after: String) {
  album(albumId: $id) {
    tracks(first: $limit, after: $after) {
      edges {
        node {
          ...TrackCard
        }
      }
      pageInfo {
        ...PageInfoFields
      }
    }
  }
}
${TRACK_CARD}
${PAGE_INFO}`;

export const ARTIST_QUERY = `query Artist($id: String!) {
  artist(artistId: $id) {
    ...ArtistCard
    bio {
      full
    }
  }
}
${ARTIST_CARD}`;

export const ARTIST_TOP_TRACKS_QUERY = `query ArtistTopTracks($id: String!, $limit: Int!, $after: String) {
  artist(artistId: $id) {
    topTracks(first: $limit, after: $after) {
      edges {
        node {
          ...TrackCard
        }
      }
      pageInfo {
        ...PageInfoFields
      }
    }
  }
}
${TRACK_CARD}
${PAGE_INFO}`;

export const ARTIST_ALBUMS_QUERY = `query ArtistAlbums($id: String!, $limit: Int!, $after: String) {
  artist(artistId: $id) {
    albums(types: [ALBUM, SINGLES, EP], order: RELEASE_DATE, first: $limit, after: $after) {
      edges {
        node {
          ...AlbumCard
        }
      }
      pageInfo {
        ...PageInfoFields
      }
    }
  }
}
${ALBUM_CARD}
${PAGE_INFO}`;

export const ARTIST_RELATED_QUERY = `query ArtistRelated($id: String!, $limit: Int!, $after: String) {
  artist(artistId: $id) {
    relatedArtist(first: $limit, after: $after) {
      edges {
        node {
          ...ArtistCard
        }
      }
      pageInfo {
        ...PageInfoFields
      }
    }
  }
}
${ARTIST_CARD}
${PAGE_INFO}`;

export const ARTIST_MIX_QUERY = `query ArtistMix($id: String!, $limit: Int!) {
  artistMix(artistIds: [$id], limit: $limit) {
    tracks {
      track {
        ...TrackCard
      }
    }
  }
}
${TRACK_CARD}`;

export const TRACK_RELATED_QUERY = `query TrackRelated($id: String!, $limit: Int!, $after: String) {
  track(trackId: $id) {
    relatedTracks(first: $limit, after: $after) {
      edges {
        node {
          ...TrackCard
        }
      }
      pageInfo {
        ...PageInfoFields
      }
    }
  }
}
${TRACK_CARD}
${PAGE_INFO}`;

export const CHARTS_COUNTRY_QUERY = `query ChartsCountry($country: String!, $limit: Int!) {
  charts {
    country(countryCode: $country) {
      tracks(first: $limit) {
        edges {
          position
          variation
          node {
            ...TrackCard
          }
        }
      }
      albums(first: $limit) {
        edges {
          position
          variation
          node {
            ...AlbumCard
          }
        }
      }
      artists(first: $limit) {
        edges {
          position
          variation
          node {
            ...ArtistCard
          }
        }
      }
      playlists(first: $limit) {
        edges {
          position
          variation
          node {
            ...PlaylistCard
          }
        }
      }
    }
  }
}
${TRACK_CARD}
${ALBUM_CARD}
${ARTIST_CARD}
${PLAYLIST_CARD}`;

export const CHARTS_WORLDWIDE_QUERY = `query ChartsWorldwide($limit: Int!) {
  charts {
    worldwide {
      tracks(first: $limit) {
        edges {
          position
          variation
          node {
            ...TrackCard
          }
        }
      }
    }
  }
}
${TRACK_CARD}`;

export const PLAYLIST_QUERY = `query Playlist($id: String!) {
  playlist(playlistId: $id) {
    ...PlaylistCard
    isPrivate
    isCollaborative
  }
}
${PLAYLIST_CARD}`;

export const PLAYLIST_TRACKS_QUERY = `query PlaylistTracks($id: String!, $limit: Int!, $after: String) {
  playlist(playlistId: $id) {
    tracks(first: $limit, after: $after) {
      edges {
        node {
          ...TrackCard
        }
      }
      pageInfo {
        ...PageInfoFields
      }
    }
  }
}
${TRACK_CARD}
${PAGE_INFO}`;

export const PODCAST_QUERY = `query Podcast($id: String!) {
  podcast(podcastId: $id) {
    ...PodcastCard
  }
}
${PODCAST_CARD}`;

export const PODCAST_EPISODES_QUERY = `query PodcastEpisodes($id: String!, $limit: Int!, $after: String) {
  podcast(podcastId: $id) {
    episodes(first: $limit, after: $after) {
      edges {
        node {
          ...PodcastEpisodeCard
        }
      }
      pageInfo {
        ...PageInfoFields
      }
    }
  }
}
${PODCAST_EPISODE_CARD}
${PAGE_INFO}`;

export const PODCAST_EPISODE_QUERY = `query PodcastEpisode($id: String!) {
  podcastEpisode(podcastEpisodeId: $id) {
    ...PodcastEpisodeCard
    podcast {
      id
      displayTitle
    }
  }
}
${PODCAST_EPISODE_CARD}`;

export const LIVESTREAM_QUERY = `query Livestream($id: String!) {
  livestream(livestreamId: $id) {
    ...LivestreamCard
  }
}
${LIVESTREAM_CARD}`;

export const AUDIOBOOK_QUERY = `query Audiobook($id: String!) {
  audiobook(audiobookId: $id) {
    ...AudiobookCard
  }
}
${AUDIOBOOK_CARD}`;

export const AUDIOBOOK_CHAPTERS_QUERY = `query AudiobookChapters($id: String!, $limit: Int!, $after: String) {
  audiobook(audiobookId: $id) {
    chapters(first: $limit, after: $after) {
      edges {
        node {
          ...AudiobookChapterCard
        }
      }
      pageInfo {
        ...PageInfoFields
      }
    }
  }
}
${AUDIOBOOK_CHAPTER_CARD}
${PAGE_INFO}`;

export const AUDIOBOOK_CHAPTER_QUERY = `query AudiobookChapter($id: String!) {
  audiobookChapter(audiobookChapterId: $id) {
    ...AudiobookChapterCard
    audiobook {
      id
      displayTitle
    }
  }
}
${AUDIOBOOK_CHAPTER_CARD}`;

export const SEARCH_SECTIONS = [
  "track",
  "album",
  "artist",
  "playlist",
  "podcast",
  "episode",
  "livestream",
] as const;
export type SearchSection = (typeof SEARCH_SECTIONS)[number];

const SEARCH_FIELDS: Record<SearchSection, { field: string; fragment: string }> = {
  track: {
    field: `tracks(first: $limit) {
      edges {
        node {
          ...TrackCard
        }
      }
    }`,
    fragment: TRACK_CARD,
  },
  album: {
    field: `albums(first: $limit) {
      edges {
        node {
          ...AlbumCard
        }
      }
    }`,
    fragment: ALBUM_CARD,
  },
  artist: {
    field: `artists(first: $limit) {
      edges {
        node {
          ...ArtistCard
        }
      }
    }`,
    fragment: ARTIST_CARD,
  },
  playlist: {
    field: `playlists(first: $limit) {
      edges {
        node {
          ...PlaylistCard
        }
      }
    }`,
    fragment: PLAYLIST_CARD,
  },
  podcast: {
    field: `podcasts(first: $limit) {
      edges {
        node {
          ...PodcastCard
        }
      }
    }`,
    fragment: PODCAST_CARD,
  },
  episode: {
    field: `podcastEpisodes(first: $limit) {
      edges {
        node {
          ...PodcastEpisodeCard
        }
      }
    }`,
    fragment: PODCAST_EPISODE_CARD,
  },
  livestream: {
    field: `livestreams(first: $limit) {
      edges {
        node {
          ...LivestreamCard
        }
      }
    }`,
    fragment: LIVESTREAM_CARD,
  },
};

export function searchQuery(sections: readonly SearchSection[]): string {
  const uniqueSections = [...new Set(sections)];
  const fields = uniqueSections.map((section) => SEARCH_FIELDS[section].field).join("\n");
  const fragments = [...new Set(uniqueSections.map((section) => SEARCH_FIELDS[section].fragment))].join(
    "\n",
  );

  return `query Search($query: String!, $limit: Int!) {
  search(query: $query) {
    results {
${fields}
    }
  }
}
${fragments}`;
}

export const ALL_OPERATION_DOCUMENTS: readonly string[] = [
  TRACK_QUERY,
  LYRICS_QUERY,
  LYRICS_SYNCED_QUERY,
  ALBUM_QUERY,
  ALBUM_TRACKS_QUERY,
  ARTIST_QUERY,
  ARTIST_TOP_TRACKS_QUERY,
  ARTIST_ALBUMS_QUERY,
  ARTIST_RELATED_QUERY,
  ARTIST_MIX_QUERY,
  TRACK_RELATED_QUERY,
  CHARTS_COUNTRY_QUERY,
  CHARTS_WORLDWIDE_QUERY,
  PLAYLIST_QUERY,
  PLAYLIST_TRACKS_QUERY,
  PODCAST_QUERY,
  PODCAST_EPISODES_QUERY,
  PODCAST_EPISODE_QUERY,
  LIVESTREAM_QUERY,
  AUDIOBOOK_QUERY,
  AUDIOBOOK_CHAPTERS_QUERY,
  AUDIOBOOK_CHAPTER_QUERY,
  ...SEARCH_SECTIONS.map((section) => searchQuery([section])),
  searchQuery(SEARCH_SECTIONS),
];
