# 01 — Functional and Non-Functional Requirements

Requirement IDs are stable references for implementation tasks and tests.

## 1. Server and deployment

- `SRV-001` **MVP**: The server MUST run on Windows 11.
- `SRV-002` **MVP**: The server MUST expose a local HTTP API and a web administration UI.
- `SRV-003` **MVP**: The server MUST continue serving indexed content when internet access is unavailable.
- `SRV-004` **MVP**: Long-running work MUST run in background jobs, not inside blocking web requests.
- `SRV-005` **MVP**: The server MUST expose health, version, and readiness information.
- `SRV-006` **MVP**: The server SHOULD support Windows startup/auto-start and background operation.
- `SRV-007` **MVP**: Server shutdown MUST stop or safely terminate owned FFmpeg processes and background jobs.
- `SRV-008` **MVP**: The server MUST support at least two independent Android clients.

## 2. Library management

- `LIB-001` **MVP**: Users MUST be able to create multiple libraries with arbitrary names.
- `LIB-002` **MVP**: A library MUST support multiple root folders on different drives.
- `LIB-003` **MVP**: Each root MUST support a content hint: automatic, movies, series, or animation/cartoon.
- `LIB-004` **MVP**: The user MUST be able to configure scan depth and excluded folders.
- `LIB-005` **MVP**: The scanner MUST support arbitrary nested folder layouts.
- `LIB-006` **MVP**: The scanner MUST recognize common season/episode naming patterns, including `S01E01`, `1x01`, `Season 1`, `Season 01`, and `S01`.
- `LIB-007` **MVP**: The scanner MUST report progress, errors, and skipped items.
- `LIB-008` **MVP**: Scanning MUST be cancellable.
- `LIB-009` **MVP**: Incremental scans SHOULD avoid re-probing unchanged files.
- `LIB-010` **MVP**: A missing source file MUST be marked Missing without deleting its logical media item or watch history.
- `LIB-011` **MVP**: The application MUST NOT modify, move, rename, or delete source media files.
- `LIB-012` **MVP**: The scanner MUST handle unavailable drives and inaccessible folders without hanging the entire scan.
- `LIB-013` **MVP**: The system MUST support manual correction of media type, title match, series/season/episode association, and file-to-item association.
- `LIB-014` **MVP**: Multiple versions/files of one movie MUST be attachable to one logical media item.
- `LIB-015` **MVP**: One series MUST be represented once even if its episodes are stored across multiple roots.

## 3. Metadata

- `META-001` **MVP**: TMDB SHOULD be the initial external metadata provider.
- `META-002` **MVP**: Metadata and artwork retrieved successfully MUST be cached locally.
- `META-003` **MVP**: Library browsing MUST work offline using cached metadata.
- `META-004` **MVP**: Users MUST be able to search and manually select a metadata match.
- `META-005` **MVP**: Metadata records MUST not depend on a file path as their identity.
- `META-006` **MVP**: Metadata updates MUST NOT block active playback.
- `META-007` **MVP**: Provider credentials/API keys MUST be configurable and MUST NOT be hard-coded in source control.

## 4. Playback

- `PLAY-001` **MVP**: The Android app MUST support Direct Play over HTTP.
- `PLAY-002` **MVP**: Direct Play endpoints MUST support HTTP byte ranges and seeking.
- `PLAY-003` **MVP**: The server SHOULD support remux/direct stream when only container compatibility is an issue.
- `PLAY-004` **MVP**: The server MUST support on-demand FFmpeg transcoding.
- `PLAY-005` **MVP**: The Android app MUST let the user choose playback mode: Automatic, Original/Direct Play, Direct Stream/Remux, or Transcode.
- `PLAY-006` **MVP**: The user MUST be able to switch from Direct Play to Transcode during playback.
- `PLAY-007` **MVP**: Switching modes MUST attempt to resume close to the current playback position.
- `PLAY-008` **MVP**: Each client playback session MUST be isolated.
- `PLAY-009` **MVP**: Transcoding MUST be cancellable and temporary output MUST be cleaned up safely.
- `PLAY-010` **MVP**: The system MUST preserve compatible streams where possible; do not transcode video when only audio requires conversion.
- `PLAY-011` **MVP**: Playback MUST continue to use cached/local information when internet is unavailable.
- `PLAY-012` **MVP**: The app MUST provide a user-visible error if a requested mode cannot be started.
- `PLAY-013` **MVP**: The server MUST enforce configurable limits on concurrent transcodes.
- `PLAY-014` **Later**: The server MAY offer automatic suggestions based on repeated playback failures.

## 5. Audio and subtitles

- `TRACK-001` **MVP**: The server MUST analyse audio and subtitle streams with FFprobe.
- `TRACK-002` **MVP**: The app MUST allow manual audio and subtitle selection.
- `TRACK-003` **MVP**: Track preferences MUST be stored by language and semantic attributes, not only by stream index.
- `TRACK-004` **MVP**: Global preferences and per-series overrides MUST be supported.
- `TRACK-005` **MVP**: A normal English subtitle track SHOULD be preferred over English SDH when no explicit preference exists.
- `TRACK-006` **MVP**: If no suitable subtitle exists, subtitles MUST remain disabled.
- `TRACK-007` **MVP**: External SRT subtitle files SHOULD be supported.
- `TRACK-008` **MVP**: The system MUST NOT silently discard subtitle languages during optimization.
- `TRACK-009` **MVP**: Bitmap subtitles such as PGS/VobSub MUST be identified as bitmap; they MUST NOT be treated as ordinary text subtitles.
- `TRACK-010` **MVP**: A stream labelled `No subtitles` MUST be inspected/classified and MUST NOT automatically be treated as a real subtitle language track.

## 6. Android TV app and localization

- `APP-001` **MVP**: The app MUST be usable with a standard Android TV remote.
- `APP-002` **MVP**: The app MUST support Movies, Series, and Cartoons sections.
- `APP-003` **MVP**: Cartoons MUST aggregate animation content across libraries.
- `APP-004` **MVP**: The app MUST provide search, details, playback, continue watching, and next episode flows.
- `APP-005` **MVP**: The user MUST be able to select the app UI language: Russian, Ukrainian, or English.
- `APP-006` **MVP**: The language choice MUST persist across app restarts.
- `APP-007` **MVP**: All user-facing strings MUST be externalized; do not hard-code UI text in screens or business logic.
- `APP-008` **MVP**: Changing UI language MUST NOT change audio/subtitle preferences.
- `APP-009` **MVP**: The app SHOULD use the device language as the initial suggestion only when it is one of the supported languages; the user can override it.
- `APP-010` **MVP**: Focus state and navigation MUST remain visible and predictable on TV.

## 7. Playback history and multi-client behavior

- `HIST-001` **MVP**: Progress MUST be saved per client device.
- `HIST-002` **MVP**: Series progress MUST be tracked per episode.
- `HIST-003` **MVP**: The app MUST offer the next episode when appropriate.
- `HIST-004` **MVP**: Completion threshold MUST be configurable.
- `HIST-005` **MVP**: A client MUST NOT overwrite another client's active playback session.
- `HIST-006` **MVP**: The server SHOULD identify clients using a stable installation ID, with a user-editable friendly name.

## 8. Optimization

- `OPT-001` **MVP**: Original files MUST remain untouched.
- `OPT-002` **MVP**: Optimized copies MUST be stored separately from source folders.
- `OPT-003` **MVP**: Optimized copies MUST be linked to their source media file in the database.
- `OPT-004` **MVP**: The user MUST be able to choose optimization mode: Off, Manual, or Automatic when needed.
- `OPT-005` **MVP**: The system MUST NOT transcode every imported file by default.
- `OPT-006` **MVP**: The system SHOULD reuse the same profile for files with matching technical characteristics when the user requests batch optimization.
- `OPT-007` **Later**: The system MAY support per-client optimized profiles.

## 9. Web administration

- `WEB-001` **MVP**: The user MUST be able to manage libraries and roots.
- `WEB-002` **MVP**: The user MUST be able to start, stop, and inspect scans.
- `WEB-003` **MVP**: The user MUST be able to inspect and correct metadata matches.
- `WEB-004` **MVP**: The user MUST be able to inspect media technical information.
- `WEB-005` **MVP**: The user MUST be able to manage optimization jobs and view progress.
- `WEB-006` **MVP**: The user MUST be able to configure server paths, ports, metadata provider, and transcoding limits.
- `WEB-007` **MVP**: The UI MUST clearly distinguish source files from generated optimized files.

## 10. Quality attributes

- `NFR-001` **MVP**: The system MUST not require internet for local playback after installation and indexing.
- `NFR-002` **MVP**: Long-running tasks MUST be observable and cancellable.
- `NFR-003` **MVP**: File paths and process arguments MUST be handled safely, including spaces and non-ASCII characters.
- `NFR-004` **MVP**: Database writes MUST use transactions and migrations.
- `NFR-005` **MVP**: API errors MUST have stable machine-readable error codes.
- `NFR-006` **MVP**: Logs MUST be useful for diagnosing scan, metadata, and playback failures without logging secrets.
- `NFR-007` **MVP**: The server MUST enforce resource limits for concurrent FFmpeg jobs.
- `NFR-008` **MVP**: The app MUST tolerate temporary LAN disconnection and show a useful reconnect state.
- `NFR-009` **MVP**: The codebase MUST include automated tests for core domain logic and API behavior.
- `NFR-010` **MVP**: No feature may silently destroy source media or user metadata.
