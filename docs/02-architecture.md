# 02 — System Architecture

## 1. Recommended high-level architecture

Use a modular monolith for the server MVP rather than microservices. The deployment is a single Windows application, but internal modules must have clear boundaries.

Suggested server modules:

- `api`: REST endpoints, request validation, response serialization.
- `library`: libraries, roots, scanning orchestration.
- `scanner`: filesystem traversal, file identification, incremental detection.
- `media_analysis`: FFprobe invocation and stream parsing.
- `metadata`: provider abstraction and TMDB integration.
- `catalog`: logical media items, seasons, episodes, file associations.
- `playback`: playback sessions, mode selection, progress.
- `transcoding`: FFmpeg process lifecycle, HLS/remux jobs, profiles.
- `tracks`: audio/subtitle analysis and preference matching.
- `optimization`: persistent optimized copies and job queue.
- `discovery`: LAN server discovery.
- `storage`: SQLite repositories, migrations, artwork cache.
- `jobs`: background job scheduler and bounded worker pools.
- `web_admin`: browser UI.

Do not let Flask route handlers contain business logic. Route handlers validate input, call application services, and return results.

## 2. Technology choices

### Server

- Python 3.x (select and pin a supported version during implementation).
- Flask for HTTP API.
- SQLite for metadata and application state.
- SQLAlchemy or a similarly maintained data-access layer is recommended.
- A migration tool such as Alembic is recommended.
- FFmpeg and FFprobe as external processes.
- Background work: a bounded in-process job system is sufficient for MVP. Avoid introducing Redis/Celery unless actual requirements justify the operational complexity.
- Structured logging with rotation.

### Android

- Kotlin.
- AndroidX Media3 for playback.
- Android TV-compatible UI toolkit and focus navigation.
- Android DataStore or equivalent for local settings such as selected UI language and server selection.
- HTTP client with timeouts, cancellation, and retry policy.

### Web UI

The implementation framework is not fixed by the product requirements. Choose a maintainable framework and keep it separate from server domain logic. A lightweight frontend is preferred over a server-rendered UI that mixes business rules into templates.

## 3. Data and filesystem layout

Suggested application data directory (configurable):

```text
MediaServer/
  config/
    server.json
  database/
    media-server.sqlite
  cache/
    artwork/
      posters/
      backdrops/
    metadata/
  optimized/
    movies/
    series/
    other/
  transcode/
    sessions/
  logs/
  backups/
```

Source libraries remain wherever the user currently stores them. The server must never move them into this directory.

Do not assume the application data directory is on the same disk as media roots. All paths must be configurable.

## 4. Runtime processes and concurrency

The server has:
- HTTP server;
- background scan workers;
- metadata worker(s);
- FFprobe worker pool;
- optimization worker(s);
- active FFmpeg playback processes.

Use separate configurable concurrency limits. For example, scanning can continue at low priority while playback is active, but optimization should be throttled when the CPU is heavily loaded.

The exact worker counts must be configurable and benchmarked on the target laptop. Do not hard-code aggressive parallelism.

A playback session owns its FFmpeg process and temporary output directory. Session cleanup must be idempotent and safe after client disconnect, server shutdown, or process failure.

## 5. LAN connectivity and discovery

The app should discover the server automatically using mDNS/Bonjour where feasible, with UDP broadcast as a fallback. Discovery must be resilient to router/client isolation and multicast limitations.

Provide manual server address entry as a fallback:
- host/IP;
- port;
- optional friendly server name.

Discovery announcements should contain only information needed to locate the server, such as service name, address, port, and protocol version. Do not broadcast filesystem paths or media metadata.

Server address may change under DHCP. The app should rediscover and allow manual re-selection.

## 6. HTTP delivery

Use HTTP for the primary media path. DLNA is optional and must not be the foundation of the application.

Direct file delivery must implement byte-range semantics correctly. For transcoded content, use a segmented streaming protocol supported by Media3, with HLS as the initial candidate.

The API and media delivery endpoints must be versioned or otherwise compatibility-managed.

## 7. Failure isolation

- A metadata provider outage must not stop playback.
- A missing drive must not stop other libraries from scanning.
- A failed FFprobe process must mark the file analysis as failed/retryable, not crash the scan worker.
- A failed FFmpeg session must not affect other sessions.
- A malformed media filename must not terminate a scan.
- A database migration failure must prevent unsafe startup and produce a clear diagnostic.
- A client disconnect must trigger bounded cleanup of its owned temporary resources.

## 8. Architecture constraints for AI-generated implementation

Do not generate the entire product in one code-generation step. Implement and test modules incrementally. Before adding a dependency, explain why it is needed and whether a simpler existing dependency can satisfy the requirement.
