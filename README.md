# Deezer Pipe Proxy

> Source: [github.com/alx12-fl/cfw-deezer-api](https://github.com/alx12-fl/cfw-deezer-api)

A metadata-only REST API in front of two Deezer upstreams, running on
**Cloudflare Workers**: the **Pipe GraphQL** endpoint under `/v2` and the legacy
**gw-light.php** API under `/v1`. The entire REST surface is described by an
**OpenAPI 3.1** document, served by the Worker itself.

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
is a numeric offset; for `/v2` it is an opaque Pipe cursor.

The `/v1` adapter maps gw-light responses field by field. Track detail includes
`streamUrl` and `mediaToken` when gw-light provides them; lyrics are not exposed
by this proxy (use an external service such as LRCLIB). The gw-light method/field
mapping is best-effort against an
undocumented internal API.

`/v1/search` uses `deezer.pageSearch` and covers tracks, albums, artists,
playlists, podcasts, episodes and livestreams. gw-light has no audiobook search
section (Deezer exposes audiobooks only as individual entities), and upstream
caps non-track sections at 20 results per call.

`/v2/search` additionally covers podcasts, episodes and livestreams, and Pipe
exposes audiobooks as first-class entities under `/v2/audiobooks`. Neither
upstream offers audiobook search.

### Verification status

- **gw-light methods** were checked against the live endpoint with an anonymous
  session: `deezer.pageSearch`, `deezer.pageAlbum`, `deezer.pageArtist`,
  `deezer.pagePlaylist`, `song.getData`, `song.getListByAlbum` and
  `genre.getData` all respond as mapped here.
- **Pipe operations** are checked against Pipe's introspected GraphQL schema and
  covered by document-policy tests. They cannot be executed here without an
  authenticated ARL.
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
```

## Configuration

| Name              | Kind      | Required | Purpose                                                        |
| ----------------- | --------- | -------- | -------------------------------------------------------------- |
| `DEEZER_ARL`      | secret    | yes      | ARL cookie used to obtain short-lived Pipe JWTs.                |
| `PROXY_API_KEY`   | secret    | no       | When set, callers must send it as a bearer token or `X-Api-Key`. |
| `CORS_ORIGIN`     | variable  | no       | `Access-Control-Allow-Origin` value. Defaults to `*`.           |
| `PIPE_URL`        | variable  | no       | Upstream override, mainly for tests.                           |
| `AUTH_URL`        | variable  | no       | ARL login override, mainly for tests.                          |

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
3. The handler runs a fixed upstream call: a GraphQL operation for `/v2`, or a
   named `gw-light.php` method for `/v1`.
4. Deezer authentication happens server-side. Pipe uses an ARL → JWT exchange at
   `auth.deezer.com/login/arl`; gw-light uses the ARL cookie directly plus a
   `checkForm` session token from `deezer.getUserData`. Both tokens are cached
   per isolate with concurrent-refresh deduplication, and token-related failures
   retry once.
5. Upstream responses are flattened into small REST resources (no `edges`/
   `node` nesting leaks into the API).
6. Errors become RFC 9457 problem details.

There is **no arbitrary GraphQL passthrough**: only the operations in
`src/deezer/operations.ts` can be executed. Track detail endpoints expose
`streamUrl` and `mediaToken` when the upstream provides them. Lyrics are not
exposed (handled externally, e.g. via LRCLIB / lrc.red).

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
both upstreams, GraphQL document policy (media token only on track detail), OpenAPI ↔
route parity, and end-to-end Worker behavior with mocked upstreams.

## Extending the API

1. Add or adjust an upstream call in `src/deezer/operations.ts` (Pipe) or
   `src/gw/client.ts` callers (gw-light).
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
