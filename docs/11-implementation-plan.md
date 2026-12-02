# 11 — Recommended Implementation Plan

The project should be implemented as tested vertical slices. Do not generate all modules and UI at once.

## Phase 0 — Repository and engineering foundation

Deliver:
- repository structure;
- Python environment and dependency lock;
- Android project skeleton;
- web UI skeleton;
- configuration model;
- logging;
- SQLite migrations;
- automated test setup;
- CI or local validation scripts.

Exit criteria:
- server starts;
- health endpoint works;
- Android app launches on emulator/device;
- web UI can reach server;
- database migration and backup work.

## Phase 1 — Library and scanner

Deliver:
- library/root CRUD;
- bounded scanner;
- filename parser;
- FFprobe integration;
- scan jobs and progress;
- Missing/unavailable semantics;
- technical media details in admin UI.

Exit criteria:
- representative folder fixtures are scanned correctly;
- cancelled/inaccessible scans do not mark files Missing incorrectly;
- source files remain untouched.

## Phase 2 — Catalog and metadata

Deliver:
- MediaItem/MediaFile/Season/Episode model;
- TMDB provider abstraction;
- local metadata and artwork cache;
- manual matching/correction;
- multi-version movies and multi-root series.

Exit criteria:
- metadata survives offline restart;
- manual corrections survive rescans;
- duplicate logical items can be merged/split.

## Phase 3 — Android browsing and Direct Play

Deliver:
- client registration;
- server discovery and manual connection;
- localized navigation;
- Movies/Series/Cartoons;
- detail and episode screens;
- HTTP Range media endpoint;
- Media3 Direct Play;
- playback progress.

Exit criteria:
- actual TV remote navigation works;
- playback, seek, resume, and next episode work on target hardware.

## Phase 4 — Tracks and preferences

Deliver:
- track inventory;
- audio/subtitle selectors;
- external SRT support;
- global and series preferences;
- preference matching tests.

Exit criteria:
- normal English subtitle is preferred over SDH by default;
- manual preference is respected on later episodes;
- UI language does not affect track selection.

## Phase 5 — Live transcoding and mode switching

Deliver:
- FFmpeg process manager;
- Direct Stream/remux where useful;
- HLS transcoding;
- session isolation and cleanup;
- player mode menu;
- mid-playback switch with near-position resume;
- resource limits and error reporting.

Exit criteria:
- user can switch from a problematic original stream to transcoding;
- the session starts and sustains playback on target hardware;
- cancellation and failure do not affect other clients.

## Phase 6 — Optimization

Deliver:
- Off/Manual/Automatic-if-needed modes;
- persistent optimized copies;
- source/derivative relationship;
- optimization queue and progress;
- explicit deletion of generated copies.

Exit criteria:
- original remains unchanged;
- optimized file can be played;
- removing original does not silently remove optimized copy.

## Phase 7 — Hardening

Deliver:
- backup/restore;
- crash recovery;
- diagnostics;
- performance tests;
- concurrency tests;
- localization completeness audit;
- installation/startup documentation.

## Development discipline

For every phase:
1. Read the relevant requirements.
2. Propose a plan and identify ambiguities.
3. Implement a small coherent increment.
4. Add/update tests.
5. Run tests and report exact results.
6. Update docs if implementation reveals a justified design change.
7. Do not silently omit a requirement.
