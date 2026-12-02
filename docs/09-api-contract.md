# 09 — Initial API Contract

This document defines the API shape and semantics, not a final exhaustive OpenAPI schema. The implementation should generate and maintain an OpenAPI specification from the actual API.

## 1. Conventions

- Base path: `/api/v1`.
- JSON request/response bodies use UTF-8.
- IDs are opaque strings or UUIDs; clients must not infer database structure.
- Timestamps use ISO 8601 UTC.
- Errors use a stable structure:

```json
{
  "error": {
    "code": "TRANSCODE_LIMIT_REACHED",
    "message": "The server cannot start another transcode right now.",
    "details": {}
  }
}
```

Do not expose stack traces, absolute server paths, or secrets to Android clients.

## 2. Server and discovery

- `GET /api/v1/health` — health and readiness.
- `GET /api/v1/server/info` — server name, version, API version, capabilities.
- Discovery service announcement — mDNS/UDP implementation-specific; must expose only server identity and connection details.

## 3. Client registration

- `POST /api/v1/clients/register`
  - installation ID;
  - friendly name;
  - client type;
  - app version;
  - capability profile.

- `PATCH /api/v1/clients/{clientId}`
  - update friendly name and capability profile.

## 4. Libraries and catalog

- `GET /api/v1/libraries`
- `GET /api/v1/libraries/{libraryId}`
- `GET /api/v1/catalog/movies`
- `GET /api/v1/catalog/series`
- `GET /api/v1/catalog/cartoons`
- `GET /api/v1/media-items/{mediaItemId}`
- `GET /api/v1/series/{seriesId}/seasons`
- `GET /api/v1/seasons/{seasonId}/episodes`
- `GET /api/v1/search?q=...`

Support pagination, sorting, filtering, and stable response schemas.

## 5. Playback

- `POST /api/v1/playback/sessions`
  - client ID;
  - media file ID;
  - requested mode (`AUTO`, `DIRECT_PLAY`, `DIRECT_STREAM`, `TRANSCODE`);
  - start position;
  - selected audio preference/stream reference;
  - selected subtitle preference/stream reference;
  - client capability profile.

Response includes:
- playback session ID;
- selected mode;
- playback URL;
- protocol/media type;
- initial position;
- readiness state;
- any fallback explanation.

- `POST /api/v1/playback/sessions/{sessionId}/switch-mode`
  - requested mode;
  - current position;
  - audio/subtitle selection;
  - optional profile selection.

Response may initially indicate `PREPARING`, with a status URL or polling endpoint.

- `GET /api/v1/playback/sessions/{sessionId}`
- `POST /api/v1/playback/sessions/{sessionId}/heartbeat`
- `DELETE /api/v1/playback/sessions/{sessionId}`

The switch-mode operation must be idempotent for a repeated request with the same active target, or reject duplicates safely.

## 6. Media delivery

- Direct Play endpoint: session-authorized URL supporting byte ranges.
- HLS playlist and segment endpoints: scoped to an active session.
- Subtitle endpoint: scoped to an authorized media/session reference.

Never allow a client to pass an arbitrary filesystem path as a media URL.

## 7. Progress and preferences

- `PUT /api/v1/progress`
- `GET /api/v1/clients/{clientId}/continue-watching`
- `GET /api/v1/series/{seriesId}/next-episode`
- `GET /api/v1/track-preferences`
- `PUT /api/v1/track-preferences`

Progress updates should be throttled/batched rather than sent on every playback tick.

## 8. Admin endpoints

- CRUD libraries and roots.
- start/cancel scan jobs.
- query job status.
- manual metadata search and match.
- edit media associations.
- start/cancel optimization jobs.
- inspect server settings and diagnostics.

Admin endpoints should be separated from client playback endpoints. Even on a trusted LAN, validate inputs and avoid exposing arbitrary filesystem/process operations.

## 9. API compatibility

- Maintain API versioning.
- Include server and client version information.
- Return a clear unsupported-version error.
- Do not make breaking changes to API response fields without updating Android and web clients together.
