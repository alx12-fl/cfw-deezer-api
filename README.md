# Deezer Pipe Proxy

> Source: [github.com/alx12-fl/cfw-deezer-api](https://github.com/alx12-fl/cfw-deezer-api)

A metadata-only REST API in front of three Deezer upstreams, running on
**Cloudflare Workers**: the **Pipe GraphQL** endpoint under `/v2`, the legacy
**gw-light.php** API under `/v1`, and Deezer's **public REST API** under
`/public`. The entire REST surface is described by an **OpenAPI 3.1** document,
served by the Worker itself.

The three namespaces are strictly separate: each one only ever talks to its own
upstream, and no field is borrowed across namespaces.

- `openapi.yaml` is the source of truth for the API contract.
- `GET /docs` serves interactive Swagger UI.
- `GET /openapi.yaml` serves the raw spec.
- Upstream Deezer credentials never leave the Worker.

## Endpoints

### `/v1` — legacy gw-light.php

| Method | Path                               | Operation              |
| ------ | ---------------------------------- | ---------------------- |
| GET    | `/v1/search`                       | `gwSearch`             |
| GET    | `/v1/tracks/{trackId}`             | `gwGetTrack`           |
| GET    | `/v1/lyrics/{trackId}`             | `gwGetLyrics`          |
| GET    | `/v1/albums/{albumId}`             | `gwGetAlbum`           |
| GET    | `/v1/albums/{albumId}/tracks`       | `gwListAlbumTracks`    |
| GET    | `/v1/artists/{artistId}`            | `gwGetArtist`          |
| GET    | `/v1/artists/{artistId}/top-tracks` | `gwListArtistTopTracks` |
| GET    | `/v1/artists/{artistId}/albums`     | `gwListArtistAlbums`   |
| GET    | `/v1/artists/{artistId}/related`    | `gwListArtistRelated`  |
| GET    | `/v1/genres/{genreId}`             | `gwGetGenre`           |
| GET    | `/v1/playlists/{playlistId}`        | `gwGetPlaylist`        |
| GET    | `/v1/playlists/{playlistId}/tracks` | `gwListPlaylistTracks` |

### `/v2` — Pipe GraphQL

| Method | Path                               | Operation             |
| ------ | ---------------------------------- | --------------------- |
| GET    | `/v2/search`                       | `search`              |
| GET    | `/v2/tracks/{trackId}`             | `getTrack`            |
| GET    | `/v2/lyrics/{trackId}`             | `getLyrics`           |
| GET    | `/v2/albums/{albumId}`             | `getAlbum`            |
| GET    | `/v2/albums/{albumId}/tracks`       | `listAlbumTracks`     |
| GET    | `/v2/artists/{artistId}`            | `getArtist`           |
| GET    | `/v2/artists/{artistId}/top-tracks` | `listArtistTopTracks` |
| GET    | `/v2/artists/{artistId}/albums`     | `listArtistAlbums`    |
| GET    | `/v2/artists/{artistId}/related`    | `listArtistRelated`   |
| GET    | `/v2/artists/{artistId}/mix`        | `getArtistMix`        |
| GET    | `/v2/tracks/{trackId}/related`      | `listTrackRelated`    |
| GET    | `/v2/charts`                       | `getCharts`           |
| GET    | `/v2/playlists/{playlistId}`        | `getPlaylist`         |
| GET    | `/v2/playlists/{playlistId}/tracks` | `listPlaylistTracks`  |
| GET    | `/v2/podcasts/{podcastId}`         | `getPodcast`          |
| GET    | `/v2/podcasts/{podcastId}/episodes` | `listPodcastEpisodes` |
| GET    | `/v2/podcast-episodes/{episodeId}`  | `getPodcastEpisode`   |
| GET    | `/v2/livestreams/{livestreamId}`     | `getLivestream`       |
| GET    | `/v2/audiobooks/{audiobookId}`      | `getAudiobook`        |
| GET    | `/v2/audiobooks/{audiobookId}/chapters` | `listAudiobookChapters` |
| GET    | `/v2/audiobook-chapters/{chapterId}` | `getAudiobookChapter` |

### `/public` — Deezer public REST API

No authentication, no ARL, no rate-limit drama: this is `api.deezer.com/2.0`
behind the same REST contract.

| Method | Path                                      | Operation                 |
| ------ | ----------------------------------------- | ------------------------- |
| GET    | `/public/search`                          | `publicSearch`            |
| GET    | `/public/tracks/{trackId}`                | `publicGetTrack`          |
| GET    | `/public/albums/{albumId}`                | `publicGetAlbum`          |
| GET    | `/public/albums/{albumId}/tracks`         | `publicListAlbumTracks`   |
| GET    | `/public/artists/{artistId}`              | `publicGetArtist`         |
| GET    | `/public/artists/{artistId}/albums`       | `publicListArtistAlbums`  |
| GET    | `/public/artists/{artistId}/top-tracks`   | `publicListArtistTopTracks` |
| GET    | `/public/artists/{artistId}/related`      | `publicListArtistRelated` |
| GET    | `/public/artists/{artistId}/radio`        | `publicListArtistRadio`   |
| GET    | `/public/playlists/{playlistId}`          | `publicGetPlaylist`       |
| GET    | `/public/playlists/{playlistId}/tracks`   | `publicListPlaylistTracks` |
| GET    | `/public/genres/{genreId}`                | `publicGetGenre`          |
| GET    | `/public/charts/tracks`                   | `publicListChartTracks`   |
| GET    | `/public/charts/playlists`                | `publicListChartPlaylists` |
| GET    | `/public/podcasts/{podcastId}`            | `publicGetPodcast`        |
| GET    | `/public/podcasts/{podcastId}/episodes`   | `publicListPodcastEpisodes` |
| GET    | `/public/editorial/{editorialId}`         | `publicGetEditorial`      |

The public API is the only namespace that exposes the catalog without the
account's permissions, so it is also the only one that reports BPM for list
endpoints (`bpm`, `gain`).

### Meta

| Method | Path        | Operation   |
| ------ | ----------- | ----------- |
| GET    | `/healthz`  | `getHealth` |

### `/streamz` — decrypted audio

| Method       | Path                  | Operation             |
| ------------ | --------------------- | --------------------- |
| GET, HEAD    | `/streamz/{trackId}`  | `streamTrack`         |

Streams the track audio with Deezer's chunk encryption removed. The media
token is looked up on the **v2 (Pipe)** upstream first and falls back to the
**v1 (gw-light `song.getData`)** upstream when v2 is unavailable or rate
limited — the two upstreams throttle independently, so audio keeps serving
during v2 throttling. After a v2 rate limit the v2 lookup is skipped for 60s
so requests go straight to v1.

List endpoints accept `limit` (1-100, default 25) and `after` (the
`page.nextCursor` from the previous response). For `/v1` list endpoints `after`
is a numeric offset; for `/v2` it is an opaque Pipe cursor. The `/public`
endpoints paginate by a numeric `index` instead (their `page.nextCursor` is the
next offset to pass to `index`).

The `/v1` adapter maps gw-light responses field by field. Track detail includes
`streamUrl` and `mediaToken` when gw-light provides them. gw-light exposes no BPM
field at all, so `/v1` always reports `bpm: null`; the BPM of a track is
available under `/v2/tracks/{trackId}` and `/public/tracks/{trackId}`. The
gw-light method/field mapping is best-effort against an undocumented internal
API.

The artist endpoints use gw-light's small views instead of its full artist
page (see [the uncached path](#the-uncached-path-no-edge-cache-involved)):
`artist.getData` for the artist fields, the artist page's biography and albums
tabs for the biography and the albums, `artist.getTopTrack` for the top tracks
and `artist.getRelated` for the related artists. The biography is the full text
the biography tab carries (the artist page header used to carry a truncated
copy), and `/v1/artists/{artistId}/related` now answers with the complete
related-artist list instead of the six entries the page header happened to
carry.

### Lyrics

Lyrics are an **offer-gated** Deezer feature: the account needs an offer that
includes them. They are exposed on their own endpoints so that a missing offer
never breaks track metadata:

| Endpoint              | Upstream   | Payload                                                        |
| --------------------- | ---------- | -------------------------------------------------------------- |
| `/v1/lyrics/{trackId}` | gw-light   | plain text, plus the synchronized timeline when gw-light carries one |
| `/v2/lyrics/{trackId}` | Pipe GraphQL | plain text + synchronized lines + word-by-word timelines      |

Failure modes are explicit:

- `403 lyrics_not_available` — the account's offer does not include lyrics.
  On `/v2` the synchronized timelines are requested separately and are still
  returned when the upstream resolves them on their own (the text stays `null`).
- `404 lyrics_not_found` — the track has no lyrics in the account's country.

gw-light answers a lyrics lookup for a track it has no lyrics id for with
`DATA_ERROR: "No lyrics id for <track> and country <cc>"`. That message means
different things depending on the account: an account **without** a lyrics
offer gets it for *every* track, an account **with** the offer gets it for
tracks that really have no lyrics. `/v1/lyrics` therefore reads the account's
offer from `deezer.getUserData` and reports `403 lyrics_not_available` for a
free account instead of a misleading `404 lyrics_not_found`.

### Rate limiting on the `/v2` (Pipe) upstream

Measured against the live Pipe endpoint, not guessed:

- **Pipe does not throttle on request count.** A burst of 150 consecutive
  track-only searches and 40 full-catalog searches completed without a single
  `429` — from a normal IP.
- **Pipe charges query cost.** Every response carries
  `extensions.queryCost`: a track-only search costs `180`, the full-catalog
  search costs `1352` — 7.5× more for the same request count. The shape of the
  query is what consumes the budget, which is why `/v2/search` selects only the
  sections the caller asked for.
- **The real limit is per IP, and Cloudflare Workers share egress IPs.**
  From a Worker, `pipe.deezer.com` and `auth.deezer.com` reject a fraction of
  the requests with a plain HTTP `429` (the edge's rate-limit page), while
  `www.deezer.com` (`/v1`) and `api.deezer.com` (`/public`) answer normally
  from the very same Worker. The same account, the same ARL and the same
  queries succeed from a residential IP, and the rejected requests are
  answered in ~300 ms instead of the usual ~500-1200 ms — the rejection
  happens at the edge, before the query runs.
- **How the proxy copes with it:**
  - the ARL → JWT exchange is the most throttled call (a cold isolate has to
    perform it), so the JWT is shared through the Cache API — one exchange per
    colo instead of one per isolate — and the exchange is retried once after
    600 ms;
  - when the exchange is refused twice, the isolate stops calling it for
    15 s and answers `429` right away instead of hammering the throttled
    endpoint; the cool-down is shared through the Cache API, so the other
    isolates of the colo stop calling it too;
  - a throttled Pipe request is retried once after 600 ms;
  - `/v2` responses are cached at the edge for 300 s (`V2_CACHE_TTL`), so
    repeated lookups never reach the upstream; every `/v2` response carries an
    `X-Cache` header (`HIT`, `MISS` or `BYPASS`) so the cache is visible from
    the outside;
  - `/v1` responses are cached at the edge for 300 s as well (`V1_CACHE_TTL`):
    the gw-light upstream is a slow per-call API (~220-320 ms per request,
    ~700-1000 ms for a `deezer.pageSearch`), so caching it is what makes the
    legacy namespace as fast as the cached `/v2` one;
  - if the retry is throttled as well, the client still gets the honest
    `429 upstream_rate_limited` with `Retry-After` — the proxy never rotates
    identities to evade the limit.

### The uncached path (no edge cache involved)

Caching only helps repeated lookups, so the cold path is optimized on its own:

- **The gw-light session is shared through the Cache API**, not just kept in
  the isolate. `deezer.getUserData` (the CSRF token every other gw-light call
  needs) costs a full upstream round trip; a cold isolate now reads the
  session from its neighbours' cache instead of paying for it again.
- **The session and the Pipe JWT are renewed in the background.** A token that
  is about to expire is refreshed ahead of time, so an uncached request never
  waits for the ARL → JWT exchange or for `deezer.getUserData`.
- **Independent upstream calls run in parallel.** `/v2/tracks/{id}` needs the
  Pipe query *and* the gw-light license token (for the stream URL); both round
  trips are started at once instead of one after the other.
- **The artist endpoints ask gw-light for the small views of the artist
  page.** `deezer.pageArtist` answers with ~1 MB of JSON (100 top tracks, 15
  albums with their full track lists, a highlight block); parsing that on a
  cold isolate is what pushed some requests over the Workers Free 10 ms CPU
  limit. The proxy now asks for the parts it needs — the artist fields
  (`artist.getData`, ~0.5 KB), the biography (the artist page's biography tab
  without its header, ~5 KB), the albums (its albums tab without the header,
  ~670 KB), the top tracks (`artist.getTopTrack`, ~75 KB for 25) and the
  related artists (`artist.getRelated`, ~3 KB) — and fetches them in parallel.
  The artist detail drops from ~1 MB of upstream JSON to ~5 KB, the top tracks
  to ~75 KB and the related artists to ~3 KB; only the album list keeps its
  nested track lists, which gw-light does not let a caller switch off.
- What remains is the upstream itself: one gw-light/Pipe call (~220-500 ms)
  plus the `media.deezer.com` call that turns the media token into a playable
  URL (~80-200 ms). Deezer's edge occasionally stalls for several seconds —
  that is upstream behaviour, not something the proxy adds.

- **Diagnostics.** Every failed Pipe/auth call logs the upstream status and a
  300-character body excerpt (`[pipe] upstream HTTP …`, `[auth] upstream HTTP
  …`), because a bot check, a throttle and a malformed query are otherwise
  indistinguishable from the outside. Partial GraphQL errors that are not
  throttles — e.g. `TrackMediaNotFoundException` for a single search hit, or
  `UserAccessNotAllowedException` for catalog sections the account may not read
  — are logged and ignored when usable data came back with them.
- The two upstreams throttle independently, so `/streamz/` looks the media token
  up on `/v2` first and falls back to `/v1`, skipping `/v2` for 60 seconds
  after a rate limit.

`/v1/search` uses `deezer.pageSearch` and covers tracks, albums, artists,
playlists, podcasts, episodes and livestreams. gw-light has no audiobook search
section (Deezer exposes audiobooks only as individual entities), and upstream
caps non-track sections at 20 results per call.

`/v2/search` additionally covers podcasts, episodes and livestreams, and Pipe
exposes audiobooks as first-class entities under `/v2/audiobooks`. Neither
upstream offers audiobook search.

`/public/search` returns the public API's mixed result list; every item is
mapped into the matching section (`tracks`, `albums`, `artists`, `playlists`,
`podcasts`).

### ISRC lookup (`?i=`)

All three search endpoints accept `?i=<ISRC>` next to `?q=<text>`; exactly one
of them is required.

Only Deezer's **public API** has an ISRC index — it resolves one through
`/2.0/track/isrc:<ISRC>`. The gw-light and Pipe search indexes contain no
ISRC entries at all (verified live: an ISRC query returns 0 hits there), so
`/v1/search?i=` and `/v2/search?i=` answer `400 isrc_search_unsupported`
instead of silently returning an empty list. `/public/search?i=USUG11600976`
returns the matching track.

### Artwork

`cover` / `picture` is the usual 500×500 rendering. `/v1` and `/v2` add
`coverLarge` / `pictureLarge`, the 1200×1200 rendering of the same artwork
(Pipe renders it on demand, gw-light's md5 hash is turned into the larger URL).
The `/public` namespace serves the public API's largest artwork (1000×1000)
through `cover` and has no separate large field.

### Verification status

- **gw-light methods** were checked against the live endpoint with an anonymous
  session: `deezer.pageSearch`, `deezer.pageAlbum`, `deezer.pageArtist`,
  `deezer.pagePlaylist`, `song.getData`, `song.getListByAlbum`,
  `song.getLyrics` and `genre.getData` all respond as mapped here.
- **Pipe operations** are checked against Pipe's introspected GraphQL schema and
  covered by document-policy tests. The lyrics fields (`lyrics`,
  `hasSynchronizedLyrics`, `synchronizedLines`, `synchronizedWordByWordLines`)
  were verified with a live introspection query.
- **The public API** surface was verified live: search, track, album (+tracks),
  artist (+albums/top/related/radio), playlist (+tracks), genre, chart
  tracks/playlists, podcast (+episodes) and editorial all answer as mapped.
  `/genre/{id}/albums` does not exist upstream and is not exposed.
- Charts are subject to Deezer's first-party access restrictions; the endpoint
  returns a clear upstream error if the account is not granted access.

## Requirements

- Node.js 20+ (for Wrangler)
- A Cloudflare account to deploy (not needed for local development)
- A Deezer ARL cookie value for upstream authentication

## Quick start

```bash
cd deezer-proxy
npm install
cp .dev.vars.example .dev.vars   # PowerShell: Copy-Item .dev.vars.example .dev.vars
# edit .dev.vars and set DEEZER_ARL
npm run dev
```

Then open `http://localhost:8787/docs`.

```bash
curl "http://localhost:8787/v2/search?q=daft%20punk&type=artist"
curl "http://localhost:8787/v2/tracks/3135556"
curl "http://localhost:8787/v2/albums/302127/tracks?limit=10"
curl "http://localhost:8787/v2/lyrics/3135556"
curl "http://localhost:8787/public/tracks/3135556"
```

## Configuration

| Name              | Kind      | Required | Purpose                                                        |
| ----------------- | --------- | -------- | -------------------------------------------------------------- |
| `DEEZER_ARL`      | secret    | yes      | ARL cookie used to obtain short-lived Pipe JWTs.                |
| `PROXY_API_KEY`   | secret    | no       | When set, callers must send it as a bearer token or `X-Api-Key`. |
| `CORS_ORIGIN`     | variable  | no       | `Access-Control-Allow-Origin` value. Defaults to `*`.           |
| `PIPE_URL`        | variable  | no       | Upstream override, mainly for tests.                           |
| `AUTH_URL`        | variable  | no       | ARL login override, mainly for tests.                          |
| `PUBLIC_API_URL`  | variable  | no       | Public API override (`https://api.deezer.com/2.0` by default). |
| `V2_CACHE_TTL`    | variable  | no       | Edge cache lifetime for `/v2` responses in seconds. `0` disables it. Defaults to `300`. |
| `V1_CACHE_TTL`    | variable  | no       | Edge cache lifetime for `/v1` responses in seconds. `0` disables it. Defaults to `300`. |

Local development reads secrets from `.dev.vars` (git-ignored).

Production:

```bash
npx wrangler login
npx wrangler secret put DEEZER_ARL
npx wrangler secret put PROXY_API_KEY   # optional, recommended for public deployments
npm run deploy
```

## How it works

1. A request hits the Worker and is matched against the route table.
2. Query/path parameters are validated; invalid input returns `400` before any
   upstream call.
3. The handler runs a fixed upstream call: a GraphQL operation for `/v2`, a named
   `gw-light.php` method for `/v1`, or a REST call to `api.deezer.com/2.0` for
   `/public`.
4. Deezer authentication happens server-side. Pipe uses an ARL → JWT exchange at
   `auth.deezer.com/login/arl`; gw-light uses the ARL cookie directly plus a
   `checkForm` session token from `deezer.getUserData`. Both tokens are cached
   per isolate with concurrent-refresh deduplication, and token-related failures
   retry once. The Pipe JWT is additionally shared through the Cache API, so a
   cold isolate reuses its neighbours' token instead of hitting the
   rate-limited auth endpoint again. The public API needs no authentication.
5. Upstream responses are flattened into small REST resources (no `edges`/
   `node` nesting leaks into the API).
6. Errors become RFC 9457 problem details.

There is **no arbitrary GraphQL passthrough**: only the operations in
`src/deezer/operations.ts` can be executed. Track detail endpoints expose
`streamUrl` and `mediaToken` when the upstream provides them. Lyrics are only
available on their own endpoints (`/v1/lyrics/{trackId}`, `/v2/lyrics/{trackId}`)
and never break a track request when the account has no lyrics offer.

### Response shapes

Single resource:

```json
{ "data": { "id": "3135556", "title": "Harder, Better, Faster, Stronger" } }
```

Paginated list:

```json
{
  "data": [{ "id": "3135556", "title": "..." }],
  "page": { "hasNextPage": true, "nextCursor": "opaque-cursor" }
}
```

Error:

```json
{
  "type": "urn:deezer-pipe-proxy:error:not_found",
  "title": "Not Found",
  "status": 404,
  "detail": "Track '999' was not found.",
  "instance": "/v2/tracks/999",
  "code": "not_found",
  "requestId": "8b0c3f9e-..."
}
```

Upstream failures are mapped as follows: not found → `404`, Deezer rate limit →
`429` (with `Retry-After` when provided), ARL/auth failure → `503`, other
upstream errors → `502`, timeouts → `504`.

## Project layout

```
deezer-proxy/
├── openapi.yaml              # API contract (served at /openapi.yaml)
├── wrangler.jsonc            # Worker config, text-module rule for YAML
├── src/
│   ├── index.ts              # Worker entry, meta endpoints, error handling
│   ├── routes.ts             # Route table + path matching
│   ├── params.ts             # Query/path validation
│   ├── http.ts               # Problem details, JSON, CORS helpers
│   ├── auth.ts               # Optional proxy API key
│   ├── error-mapping.ts      # Upstream errors -> HTTP problem details
│   ├── docs.ts               # Swagger UI page
│   ├── handlers/             # One module per resource (plus gw.ts for /v1)
│   ├── deezer/
│   │   ├── auth.ts           # ARL -> JWT with caching/dedupe
│   │   ├── client.ts         # Pipe GraphQL client + retry
│   │   ├── operations.ts     # Allowlisted GraphQL documents
│   │   ├── mappers.ts        # GraphQL nodes -> REST DTOs
│   │   ├── types.ts          # REST DTO types
│   │   └── errors.ts         # Upstream error classes
│   ├── public/               # api.deezer.com/2.0 client + mappers + types
│   └── gw/
│       ├── client.ts         # gw-light.php client + session token cache
│       ├── mappers.ts        # gw-light nodes -> REST DTOs
│       └── types.ts          # gw-light-specific DTOs
└── test/                     # Vitest unit + Worker integration tests
```

## Testing

```bash
npm test          # vitest
npm run typecheck # tsc --noEmit
```

Tests cover routing, validation, JWT decoding, secret comparison, mappers from
all three upstreams, GraphQL document policy (media token only on track detail,
lyrics only on the lyrics endpoints), OpenAPI ↔ route parity, the upstream
throttling behaviour (retry, shared JWT, edge cache), and end-to-end Worker
behavior with mocked upstreams.

## Extending the API

1. Add or adjust an upstream call in `src/deezer/operations.ts` (Pipe),
   `src/gw/client.ts` callers (gw-light) or `src/public/client.ts` (public API).
2. Add the mapper/DTO in the matching `mappers.ts` and `types.ts`.
3. Add a handler in `src/handlers/`.
4. Register the route in `src/routes.ts`.
5. Document the path in `openapi.yaml`.

`test/openapi.test.ts` fails if the route table and the OpenAPI document drift
apart, so steps 4 and 5 must stay in sync.

## Caveats

- This is not affiliated with Deezer. Pipe is an undocumented API used by the
  Deezer web app and may change or disappear without notice.
- An ARL is a full-account credential. Keep it in a Worker secret, never in
  client code or git, and be aware that automated access may be subject to
  Deezer's terms of service.
- The proxy exposes one server-side Deezer identity; it is not a multi-user
  OAuth gateway.
- Only catalog metadata is exposed. Respect Deezer's and rights holders'
  terms when using the data.
