import type { DatabaseSync } from 'node:sqlite';

export interface Migration {
  version: number;
  name: string;
  up: (db: DatabaseSync) => void;
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'initial_core_schema',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS libraries (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          is_enabled INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS library_roots (
          id TEXT PRIMARY KEY,
          library_id TEXT NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
          path TEXT NOT NULL,
          normalized_path TEXT NOT NULL,
          content_hint TEXT NOT NULL DEFAULT 'AUTO',
          max_depth INTEGER NOT NULL DEFAULT 6,
          exclude_patterns_json TEXT NOT NULL DEFAULT '[]',
          is_enabled INTEGER NOT NULL DEFAULT 1,
          last_scan_at TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_library_roots_library_id ON library_roots(library_id);

        CREATE TABLE IF NOT EXISTS artwork_assets (
          id TEXT PRIMARY KEY,
          asset_type TEXT NOT NULL,
          local_path TEXT NOT NULL,
          provider TEXT NOT NULL,
          provider_asset_path TEXT NOT NULL,
          width INTEGER,
          height INTEGER,
          created_at TEXT NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_artwork_provider_key ON artwork_assets(provider, asset_type, provider_asset_path);

        CREATE TABLE IF NOT EXISTS media_items (
          id TEXT PRIMARY KEY,
          library_id TEXT REFERENCES libraries(id) ON DELETE SET NULL,
          type TEXT NOT NULL,
          title TEXT NOT NULL,
          original_title TEXT,
          overview TEXT NOT NULL DEFAULT '',
          release_date TEXT,
          year INTEGER,
          runtime_seconds INTEGER,
          poster_asset_id TEXT REFERENCES artwork_assets(id) ON DELETE SET NULL,
          backdrop_asset_id TEXT REFERENCES artwork_assets(id) ON DELETE SET NULL,
          original_language TEXT,
          is_animation INTEGER NOT NULL DEFAULT 0,
          genres_json TEXT NOT NULL DEFAULT '[]',
          tmdb_id INTEGER,
          match_status TEXT NOT NULL DEFAULT 'UNMATCHED',
          manual_lock INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_media_items_type ON media_items(type);
        CREATE INDEX IF NOT EXISTS idx_media_items_tmdb ON media_items(type, tmdb_id);

        CREATE TABLE IF NOT EXISTS seasons (
          id TEXT PRIMARY KEY,
          series_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
          season_number INTEGER NOT NULL,
          name TEXT NOT NULL,
          overview TEXT NOT NULL DEFAULT '',
          poster_asset_id TEXT REFERENCES artwork_assets(id) ON DELETE SET NULL,
          UNIQUE(series_id, season_number)
        );

        CREATE TABLE IF NOT EXISTS episodes (
          id TEXT PRIMARY KEY,
          series_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
          season_id TEXT NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
          episode_number INTEGER NOT NULL,
          title TEXT NOT NULL,
          overview TEXT NOT NULL DEFAULT '',
          air_date TEXT,
          runtime_seconds INTEGER,
          UNIQUE(series_id, season_id, episode_number)
        );
        CREATE INDEX IF NOT EXISTS idx_episodes_season ON episodes(season_id, episode_number);

        CREATE TABLE IF NOT EXISTS media_files (
          id TEXT PRIMARY KEY,
          library_root_id TEXT REFERENCES library_roots(id) ON DELETE SET NULL,
          media_item_id TEXT REFERENCES media_items(id) ON DELETE SET NULL,
          episode_id TEXT REFERENCES episodes(id) ON DELETE SET NULL,
          file_path TEXT NOT NULL,
          normalized_path TEXT NOT NULL UNIQUE,
          file_name TEXT NOT NULL,
          file_size INTEGER NOT NULL DEFAULT 0,
          modified_at TEXT NOT NULL,
          duration_seconds REAL,
          container TEXT,
          file_kind TEXT NOT NULL DEFAULT 'ORIGINAL',
          availability TEXT NOT NULL DEFAULT 'AVAILABLE',
          derived_from_media_file_id TEXT REFERENCES media_files(id) ON DELETE SET NULL,
          technical_info_json TEXT NOT NULL DEFAULT '{}',
          analysis_version INTEGER NOT NULL DEFAULT 0,
          analysis_error TEXT,
          last_seen_at TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_media_files_item ON media_files(media_item_id);
        CREATE INDEX IF NOT EXISTS idx_media_files_episode ON media_files(episode_id);
        CREATE INDEX IF NOT EXISTS idx_media_files_root ON media_files(library_root_id);

        CREATE TABLE IF NOT EXISTS subtitle_sidecars (
          id TEXT PRIMARY KEY,
          media_file_id TEXT NOT NULL REFERENCES media_files(id) ON DELETE CASCADE,
          file_path TEXT NOT NULL,
          normalized_path TEXT NOT NULL UNIQUE,
          file_name TEXT NOT NULL,
          language TEXT,
          format TEXT NOT NULL DEFAULT 'srt',
          is_sdh INTEGER NOT NULL DEFAULT 0,
          is_forced INTEGER NOT NULL DEFAULT 0,
          availability TEXT NOT NULL DEFAULT 'AVAILABLE',
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS media_streams (
          id TEXT PRIMARY KEY,
          media_file_id TEXT NOT NULL REFERENCES media_files(id) ON DELETE CASCADE,
          stream_index INTEGER NOT NULL,
          stream_type TEXT NOT NULL,
          codec TEXT NOT NULL,
          profile TEXT,
          language TEXT,
          title TEXT,
          channels INTEGER,
          sample_rate INTEGER,
          bit_rate INTEGER,
          width INTEGER,
          height INTEGER,
          frame_rate TEXT,
          pixel_format TEXT,
          bit_depth INTEGER,
          color_transfer TEXT,
          is_hdr INTEGER NOT NULL DEFAULT 0,
          disposition_json TEXT NOT NULL DEFAULT '{}',
          is_text_subtitle INTEGER NOT NULL DEFAULT 0,
          is_bitmap_subtitle INTEGER NOT NULL DEFAULT 0,
          is_sdh INTEGER NOT NULL DEFAULT 0,
          is_commentary INTEGER NOT NULL DEFAULT 0,
          is_default INTEGER NOT NULL DEFAULT 0,
          is_forced INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_media_streams_file ON media_streams(media_file_id);

        CREATE TABLE IF NOT EXISTS client_devices (
          id TEXT PRIMARY KEY,
          installation_id TEXT NOT NULL UNIQUE,
          friendly_name TEXT NOT NULL,
          client_type TEXT NOT NULL,
          app_version TEXT NOT NULL,
          capability_profile_json TEXT NOT NULL DEFAULT '{}',
          last_seen_at TEXT NOT NULL,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS playback_sessions (
          id TEXT PRIMARY KEY,
          client_device_id TEXT NOT NULL REFERENCES client_devices(id) ON DELETE CASCADE,
          media_file_id TEXT NOT NULL REFERENCES media_files(id) ON DELETE CASCADE,
          playback_mode TEXT NOT NULL,
          state TEXT NOT NULL,
          position_ms INTEGER NOT NULL DEFAULT 0,
          selected_audio_stream_index INTEGER,
          selected_subtitle_ref TEXT,
          hls_dir TEXT,
          fallback_reason TEXT,
          error_code TEXT,
          error_message TEXT,
          created_at TEXT NOT NULL,
          last_activity_at TEXT NOT NULL,
          ended_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_playback_sessions_client ON playback_sessions(client_device_id);

        CREATE TABLE IF NOT EXISTS playback_progress (
          id TEXT PRIMARY KEY,
          client_device_id TEXT NOT NULL REFERENCES client_devices(id) ON DELETE CASCADE,
          media_item_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
          episode_id TEXT REFERENCES episodes(id) ON DELETE CASCADE,
          episode_key TEXT NOT NULL DEFAULT '',
          position_ms INTEGER NOT NULL DEFAULT 0,
          duration_ms INTEGER NOT NULL DEFAULT 0,
          is_completed INTEGER NOT NULL DEFAULT 0,
          last_watched_at TEXT NOT NULL,
          UNIQUE(client_device_id, media_item_id, episode_key)
        );
        CREATE INDEX IF NOT EXISTS idx_playback_progress_client ON playback_progress(client_device_id, last_watched_at DESC);

        CREATE TABLE IF NOT EXISTS track_preferences (
          id TEXT PRIMARY KEY,
          scope_type TEXT NOT NULL,
          scope_id TEXT NOT NULL DEFAULT '',
          stream_type TEXT NOT NULL,
          preferred_languages_json TEXT NOT NULL DEFAULT '[]',
          prefer_sdh INTEGER NOT NULL DEFAULT 0,
          prefer_forced INTEGER NOT NULL DEFAULT 0,
          preferred_channels INTEGER,
          preferred_title_pattern TEXT,
          updated_at TEXT NOT NULL,
          UNIQUE(scope_type, scope_id, stream_type)
        );

        CREATE TABLE IF NOT EXISTS background_jobs (
          id TEXT PRIMARY KEY,
          job_type TEXT NOT NULL,
          status TEXT NOT NULL,
          progress REAL NOT NULL DEFAULT 0,
          message TEXT NOT NULL DEFAULT '',
          parameters_json TEXT NOT NULL DEFAULT '{}',
          result_json TEXT NOT NULL DEFAULT '{}',
          error_code TEXT,
          error_details TEXT,
          created_at TEXT NOT NULL,
          started_at TEXT,
          finished_at TEXT,
          cancel_requested_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_background_jobs_created ON background_jobs(created_at DESC);
      `);
    },
  },
  {
    version: 2,
    name: 'localized_metadata_and_cast',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS media_item_localizations (
          media_item_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
          lang TEXT NOT NULL,
          title TEXT NOT NULL DEFAULT '',
          overview TEXT NOT NULL DEFAULT '',
          cast_json TEXT NOT NULL DEFAULT '[]',
          updated_at TEXT NOT NULL,
          PRIMARY KEY (media_item_id, lang)
        );
      `);
    },
  },
  {
    version: 3,
    name: 'track_preference_ordinal',
    up: (db) => {
      // Position of the chosen track among same-type streams; used when the track has no language tag
      db.exec(`ALTER TABLE track_preferences ADD COLUMN preferred_track_ordinal INTEGER;`);
    },
  },
  {
    version: 4,
    name: 'episode_stills_and_localizations',
    up: (db) => {
      // Episode stills and per-language episode names/descriptions from TMDB
      db.exec(`
        ALTER TABLE episodes ADD COLUMN still_asset_id TEXT REFERENCES artwork_assets(id) ON DELETE SET NULL;
        CREATE TABLE IF NOT EXISTS episode_localizations (
          episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE,
          lang TEXT NOT NULL,
          title TEXT NOT NULL DEFAULT '',
          overview TEXT NOT NULL DEFAULT '',
          updated_at TEXT NOT NULL,
          PRIMARY KEY (episode_id, lang)
        );
      `);
    },
  },
];
