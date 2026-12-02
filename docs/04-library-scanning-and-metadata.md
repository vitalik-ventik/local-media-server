# 04 — Library Scanning and Metadata

## 1. Library configuration

A library is a user-defined collection and may contain multiple roots. The library name is for display and does not impose a directory layout.

Each root supports:
- filesystem path;
- content hint (`AUTO`, `MOVIES`, `SERIES`, `ANIMATION`);
- maximum recursion depth;
- excluded directories/patterns;
- enabled/disabled flag.

Validate paths and show clear errors when a path does not exist or is inaccessible. A removable drive being disconnected must not be treated as an instruction to mark every file permanently deleted.

## 2. Scan pipeline

Recommended pipeline:

1. Validate root availability and permissions.
2. Traverse directories using bounded, cancellable traversal.
3. Filter supported media extensions.
4. Detect external subtitle sidecars and associate likely matches.
5. Compare file size and modification time with prior scan state.
6. Queue new or changed video files for FFprobe.
7. Parse technical streams and persist analysis.
8. Parse filename/folder patterns for movie/series/season/episode candidates.
9. Match candidates to existing logical items.
10. Query metadata provider when online and configured.
11. Save uncertain matches for user review.
12. Mark previously known files not encountered during a completed scan as Missing only if the root was fully accessible and the scan completed successfully.

**Important:** Never mark an entire root's files Missing when the drive was unavailable, access was denied, or the scan was cancelled.

## 3. Supported filename patterns

Recognize, at minimum:
- `Show.S01E01.mkv`
- `Show - S01E01 - Episode Name.mkv`
- `Show.1x01.mkv`
- `Show.S01.E01.mkv`
- `Season 01/Episode 01.mkv`
- `S01/E01.mkv`
- `S01/Show.S01E01.mkv`

Also handle common movie names containing title, year, resolution, source, codec, and release-group tokens.

Filename parsing is heuristic. Always provide manual correction rather than pretending every match can be certain.

## 4. Duplicate and multi-version handling

- One movie can have multiple file versions.
- One series can have episodes in multiple directories and drives.
- A repeated scan must not create duplicate logical items.
- Users must be able to merge duplicate logical items and split incorrectly merged ones.
- Matching must use external provider IDs where available, plus normalized title/year and user corrections.

## 5. FFprobe analysis

Invoke FFprobe only for media files that are new, changed, or explicitly reanalysed.

Capture:
- container and duration;
- all video streams;
- all audio streams;
- all subtitle streams;
- codec/profile/level;
- dimensions, frame rate, bitrate;
- pixel format and bit depth;
- colour primaries, transfer, matrix, HDR side data;
- language/title/disposition metadata;
- channel layout and sample rate.

Run FFprobe with argument arrays, not shell-concatenated command strings. Apply timeouts and capture stderr. A failed probe should produce a retryable analysis error and must not terminate the scan.

## 6. External subtitle sidecars

Recognize common sidecar naming conventions, for example:
- `Movie.en.srt`
- `Movie.eng.srt`
- `Show.S01E01.en.srt`
- `Movie.srt`

Associate sidecars carefully and allow manual reassignment. Do not assume every similarly named subtitle belongs to the same file.

Preserve all supported languages. Do not delete or rewrite sidecars.

## 7. Metadata provider

Create a provider abstraction. TMDB is the initial provider.

The provider layer should support:
- search movie;
- search TV series;
- retrieve details;
- retrieve seasons and episodes;
- retrieve artwork references;
- rate limits and retry/backoff;
- API key configuration;
- provider errors and offline state.

Do not make library scanning depend on a successful provider request. Save the local media record first; metadata enrichment can happen asynchronously.

## 8. Artwork cache

Store downloaded posters and backdrops in a local cache. Database records reference local assets.

The UI must use cached artwork when offline. If artwork is unavailable, display a stable placeholder.

Avoid repeatedly downloading the same image. Cache keys should include provider and asset identity.

## 9. Manual correction workflow

The web UI must let users:
- search for a title;
- choose a result;
- correct title/year/type;
- assign a file to an existing movie;
- assign an episode to a series, season, and episode number;
- move a file association between logical items;
- merge or split duplicates;
- choose a poster/backdrop when alternatives exist.

User corrections take precedence over future automatic matching. A rescan must not silently undo manual corrections.
