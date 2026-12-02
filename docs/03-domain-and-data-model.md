# 03 — Domain and Data Model

## 1. Domain separation

The model must distinguish:
1. A logical work shown to the user.
2. A physical file stored on disk.
3. A particular episode of a series.
4. A playback session on a specific client.

A filesystem path is an attribute of a file, not the identity of a movie or series.

## 2. Core entities

### Library
- `id`
- `name`
- `description`
- `created_at`
- `updated_at`
- `is_enabled`

### LibraryRoot
- `id`
- `library_id`
- `path`
- `content_hint` (`AUTO`, `MOVIES`, `SERIES`, `ANIMATION`)
- `max_depth`
- `is_enabled`
- `exclude_patterns`
- `last_scan_at`
- `created_at`

Normalize root paths for comparison, but preserve the user-visible path. Handle Windows case-insensitivity carefully.

### MediaItem
Logical movie or series:
- `id`
- `type` (`MOVIE`, `SERIES`)
- `title`
- `original_title`
- `overview`
- `release_date`
- `year`
- `runtime_seconds`
- `poster_asset_id`
- `backdrop_asset_id`
- `original_language`
- `is_animation`
- `genres` and tags through normalized relations or JSON where appropriate
- external provider identifiers
- `created_at`
- `updated_at`

### MediaFile
Physical source or generated file:
- `id`
- `media_item_id` (nullable until matched)
- `episode_id` (nullable)
- `file_path`
- `file_name`
- `file_size`
- `modified_at`
- `duration_seconds`
- `container`
- `file_kind` (`ORIGINAL`, `OPTIMIZED`)
- `availability` (`AVAILABLE`, `MISSING`, `UNAVAILABLE`, `ANALYSIS_FAILED`)
- `derived_from_media_file_id` (nullable)
- `technical_info_json` or normalized stream tables
- `analysis_version`
- `last_seen_at`
- `created_at`
- `updated_at`

Enforce that a generated optimized file links to its source file. Do not assume source and optimized files share a root.

### Season
- `id`
- `series_id`
- `season_number`
- `name`
- `overview`
- `poster_asset_id`

### Episode
- `id`
- `series_id`
- `season_id`
- `episode_number`
- `title`
- `overview`
- `air_date`
- `runtime_seconds`

A separate association between Episode and MediaFile is preferable if the design may support multiple episode versions/files. If one file per episode is initially enforced, document that constraint and keep migration possible.

### MediaStream
Represents an analysed stream:
- `id`
- `media_file_id`
- `stream_index` (current FFprobe index; not a durable preference key)
- `stream_type` (`VIDEO`, `AUDIO`, `SUBTITLE`, `DATA`, `UNKNOWN`)
- `codec`
- `profile`
- `language`
- `title`
- `channels`
- `sample_rate`
- `bit_rate`
- `width`
- `height`
- `frame_rate`
- `pixel_format`
- `bit_depth`
- `disposition_json`
- `is_text_subtitle`
- `is_bitmap_subtitle`
- `is_default`
- `is_forced`

### ClientDevice
- `id`
- `installation_id`
- `friendly_name`
- `client_type`
- `app_version`
- `capability_profile_json`
- `last_seen_at`

### PlaybackSession
- `id`
- `client_device_id`
- `media_file_id`
- `playback_mode`
- `state`
- `position_ms`
- `selected_audio_preference_id`
- `selected_subtitle_preference_id`
- `transcode_job_id`
- `created_at`
- `last_activity_at`
- `ended_at`

### PlaybackProgress
- `id`
- `client_device_id`
- `media_item_id`
- `episode_id` (nullable)
- `position_ms`
- `duration_ms`
- `is_completed`
- `last_watched_at`

### TrackPreference
- `id`
- `scope_type` (`GLOBAL`, `SERIES`, `MOVIE`, optionally `EPISODE`)
- `scope_id` (nullable for global)
- `stream_type` (`AUDIO`, `SUBTITLE`)
- `preferred_languages` (ordered)
- `prefer_sdh`
- `prefer_forced`
- `preferred_channels` (optional)
- `preferred_title_pattern` (optional)
- `updated_at`

Track matching must use semantic attributes, not only `stream_index`.

### BackgroundJob
- `id`
- `job_type`
- `status`
- `progress`
- `message`
- `parameters_json`
- `error_code`
- `error_details`
- `created_at`
- `started_at`
- `finished_at`
- `cancel_requested_at`

### ArtworkAsset
- `id`
- `asset_type`
- `local_path`
- `provider`
- `provider_asset_path`
- `width`
- `height`
- `created_at`

## 3. Relationships and integrity

- One Library has many LibraryRoots.
- A MediaItem may be associated with one or more library contexts if needed; avoid duplicate logical items when the same work appears under multiple roots.
- A Movie MediaItem may have multiple MediaFiles (e.g. different qualities).
- A Series MediaItem has Seasons and Episodes.
- An Episode may have one or more MediaFiles/versions.
- An optimized MediaFile points to its original MediaFile.
- A PlaybackSession belongs to one ClientDevice and one MediaFile.
- PlaybackProgress is per client and logical work/episode.
- TrackPreference has explicit scope and precedence.

Use foreign keys and indexes. Use transactions for operations that update linked records. Define uniqueness constraints for provider IDs and normalized episode identity where appropriate, but do not create constraints that prevent legitimate alternate versions.

## 4. SQLite considerations

- Enable foreign key enforcement.
- Use WAL mode if appropriate for concurrent reads and writes.
- Keep transactions short.
- Use migrations from the first version.
- Do not store large artwork blobs in SQLite; store files and metadata in the database.
- Store timestamps in UTC using a consistent format.
- Use parameterized queries.
- Back up the database before migrations and provide a documented backup/restore procedure.

## 5. File identity and rescan behavior

A path plus file size and modification timestamp can be used as a practical change-detection key, but not as the permanent identity of the logical work. Consider a content fingerprint only when useful; hashing every large media file during every scan is too expensive.

If a file disappears:
- mark its MediaFile as `MISSING`;
- retain the MediaItem, Episode, metadata, and progress;
- do not delete generated derivatives automatically.

If a file reappears at the same path and is plausibly the same file, restore availability. If a different file occupies that path, reanalyse and ask for rematching if identity is uncertain.
