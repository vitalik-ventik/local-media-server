import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import {
  normalizePathForCompare,
  parseMediaPath,
  parseSubtitleSidecarName,
} from '../server/modules/scanner/filenameParser.ts';
import { parseFfprobeJson } from '../server/modules/media_analysis/ffprobe.ts';
import {
  resolveTracksForMedia,
  type TrackPreferenceInput,
} from '../server/modules/tracks/trackMatcher.ts';
import {
  DEFAULT_ANDROID_TV_CAPABILITY,
  DEFAULT_BROWSER_CAPABILITY,
  decidePlaybackPlan,
  optimizationReasons,
} from '../server/modules/playback/playbackDecision.ts';
import express from 'express';
import { DatabaseManager } from '../server/storage/db.ts';
import { FfmpegManager } from '../server/modules/transcoding/ffmpegManager.ts';
import { ConfigManager, defaultServerConfig } from '../server/config.ts';
import { JobManager } from '../server/modules/jobs/jobManager.ts';
import { TmdbProvider } from '../server/modules/metadata/tmdbProvider.ts';
import { ArtworkResizer, snapArtworkWidth } from '../server/modules/artwork/artworkResizer.ts';
import { ArtworkMaintenance, PREWARM_WIDTHS } from '../server/modules/artwork/artworkMaintenance.ts';
import { LibraryEnricher } from '../server/modules/metadata/libraryEnricher.ts';
import { createApiRouter } from '../server/routes/api.ts';
import { MissingItemsCleanup } from '../server/modules/library/missingItemsCleanup.ts';
import type { MediaStreamRecord, SubtitleSidecarRecord } from '../server/types.ts';

describe('Filename and path parsing (LIB-005, LIB-006, NFR-003)', () => {
  it('parses standard S01E01, 1x01, S01.E01, Season 01/Episode 01, and S01/E01 patterns', () => {
    const root = '/media/Series';

    const p1 = parseMediaPath('/media/Series/Severance/Severance.S01E01.Good.News.About.Hell.mkv', root);
    expect(p1.mediaType).toBe('SERIES');
    expect(p1.title).toBe('Severance');
    expect(p1.seasonNumber).toBe(1);
    expect(p1.episodeNumber).toBe(1);

    const p2 = parseMediaPath('/media/Series/Dark/Dark.1x03.Past.and.Present.mkv', root);
    expect(p2.mediaType).toBe('SERIES');
    expect(p2.title).toBe('Dark');
    expect(p2.seasonNumber).toBe(1);
    expect(p2.episodeNumber).toBe(3);

    const p3 = parseMediaPath('/media/Series/Andor/Andor.S02.E04.mkv', root);
    expect(p3.mediaType).toBe('SERIES');
    expect(p3.title).toBe('Andor');
    expect(p3.seasonNumber).toBe(2);
    expect(p3.episodeNumber).toBe(4);

    const p4 = parseMediaPath('/media/Series/Silo/Season 01/Episode 05.mkv', root);
    expect(p4.mediaType).toBe('SERIES');
    expect(p4.title).toBe('Silo');
    expect(p4.seasonNumber).toBe(1);
    expect(p4.episodeNumber).toBe(5);

    const p5 = parseMediaPath('/media/Series/Arcane/S02/E09.mkv', root);
    expect(p5.mediaType).toBe('SERIES');
    expect(p5.title).toBe('Arcane');
    expect(p5.seasonNumber).toBe(2);
    expect(p5.episodeNumber).toBe(9);
  });

  it('parses movie titles with year and release tokens and non-ASCII characters', () => {
    const p = parseMediaPath(
      'D:\\Фильмы\\Тіні забутих предків (1965) 1080p BluRay x264.mkv',
      'D:\\Фильмы',
      'MOVIES',
    );
    expect(p.mediaType).toBe('MOVIE');
    expect(p.title).toBe('Тіні забутих предків');
    expect(p.year).toBe(1965);
  });

  it('normalizes Windows paths case-insensitively', () => {
    expect(normalizePathForCompare('D:\\Media\\Movies\\')).toBe('d:/media/movies');
    expect(normalizePathForCompare('d:/media/Movies')).toBe('d:/media/movies');
  });

  it('parses external SRT sidecar languages and SDH/forced flags', () => {
    expect(parseSubtitleSidecarName('Movie.2024.eng.sdh.srt')).toEqual({
      baseStem: 'Movie.2024',
      language: 'en',
      format: 'srt',
      isSdh: true,
      isForced: false,
    });
    expect(parseSubtitleSidecarName('Show.S01E01.uk.srt')).toEqual({
      baseStem: 'Show.S01E01',
      language: 'uk',
      format: 'srt',
      isSdh: false,
      isForced: false,
    });
    expect(parseSubtitleSidecarName('Movie.srt')).toEqual({
      baseStem: 'Movie',
      language: null,
      format: 'srt',
      isSdh: false,
      isForced: false,
    });
  });
});

describe('FFprobe parsing & track classification (TRACK-001, TRACK-009, TRACK-010)', () => {
  it('detects HEVC 10-bit HDR, bitmap PGS vs text SRT, and strips pseudo No subtitles tracks', () => {
    const probed = parseFfprobeJson({
      format: { format_name: 'matroska,webm', duration: '3000.5', bit_rate: '8500000' },
      streams: [
        {
          index: 0,
          codec_type: 'video',
          codec_name: 'hevc',
          profile: 'Main 10',
          width: 1920,
          height: 960,
          pix_fmt: 'yuv420p10le',
          color_primaries: 'bt2020',
          color_transfer: 'smpte2084',
          avg_frame_rate: '24/1',
        },
        {
          index: 1,
          codec_type: 'audio',
          codec_name: 'eac3',
          channels: 6,
          sample_rate: '48000',
          tags: { language: 'eng', title: 'English 5.1' },
          disposition: { default: 1 },
        },
        {
          index: 2,
          codec_type: 'subtitle',
          codec_name: 'subrip',
          tags: { language: 'eng', title: 'No subtitles' },
        },
        {
          index: 3,
          codec_type: 'subtitle',
          codec_name: 'hdmv_pgs_subtitle',
          tags: { language: 'eng', title: 'English PGS' },
        },
        {
          index: 4,
          codec_type: 'subtitle',
          codec_name: 'subrip',
          tags: { language: 'eng', title: 'English SDH' },
          disposition: { hearing_impaired: 1 },
        },
        {
          index: 5,
          codec_type: 'subtitle',
          codec_name: 'subrip',
          tags: { language: 'eng', title: 'English' },
        },
      ],
    });

    const video = probed.streams[0];
    expect(video.codec).toBe('hevc');
    expect(video.bitDepth).toBe(10);
    expect(video.isHdr).toBe(true);

    const pseudoNoSub = probed.streams[2];
    expect(pseudoNoSub.isPseudoNoSubtitle).toBe(true);
    expect(pseudoNoSub.language).toBeNull();

    const pgs = probed.streams[3];
    expect(pgs.isBitmapSubtitle).toBe(true);
    expect(pgs.isTextSubtitle).toBe(false);

    const sdh = probed.streams[4];
    expect(sdh.isSdh).toBe(true);
    expect(sdh.isTextSubtitle).toBe(true);
  });
});

describe('Semantic track preference matching (TRACK-003..TRACK-006, TRACK-010)', () => {
  const streams: MediaStreamRecord[] = [
    {
      id: 'a1',
      media_file_id: 'f1',
      stream_index: 1,
      stream_type: 'AUDIO',
      codec: 'aac',
      profile: null,
      language: 'en',
      title: 'English Commentary',
      channels: 2,
      sample_rate: 48000,
      bit_rate: null,
      width: null,
      height: null,
      frame_rate: null,
      pixel_format: null,
      bit_depth: null,
      color_transfer: null,
      is_hdr: 0,
      disposition_json: '{}',
      is_text_subtitle: 0,
      is_bitmap_subtitle: 0,
      is_sdh: 0,
      is_commentary: 1,
      is_default: 0,
      is_forced: 0,
    },
    {
      id: 'a2',
      media_file_id: 'f1',
      stream_index: 2,
      stream_type: 'AUDIO',
      codec: 'eac3',
      profile: null,
      language: 'en',
      title: 'English Main',
      channels: 6,
      sample_rate: 48000,
      bit_rate: null,
      width: null,
      height: null,
      frame_rate: null,
      pixel_format: null,
      bit_depth: null,
      color_transfer: null,
      is_hdr: 0,
      disposition_json: '{}',
      is_text_subtitle: 0,
      is_bitmap_subtitle: 0,
      is_sdh: 0,
      is_commentary: 0,
      is_default: 1,
      is_forced: 0,
    },
    {
      id: 's0',
      media_file_id: 'f1',
      stream_index: 3,
      stream_type: 'SUBTITLE',
      codec: 'subrip',
      profile: null,
      language: 'en',
      title: 'No subtitles',
      channels: null,
      sample_rate: null,
      bit_rate: null,
      width: null,
      height: null,
      frame_rate: null,
      pixel_format: null,
      bit_depth: null,
      color_transfer: null,
      is_hdr: 0,
      disposition_json: '{}',
      is_text_subtitle: 1,
      is_bitmap_subtitle: 0,
      is_sdh: 0,
      is_commentary: 0,
      is_default: 1,
      is_forced: 0,
    },
    {
      id: 's1',
      media_file_id: 'f1',
      stream_index: 4,
      stream_type: 'SUBTITLE',
      codec: 'subrip',
      profile: null,
      language: 'en',
      title: 'English SDH',
      channels: null,
      sample_rate: null,
      bit_rate: null,
      width: null,
      height: null,
      frame_rate: null,
      pixel_format: null,
      bit_depth: null,
      color_transfer: null,
      is_hdr: 0,
      disposition_json: '{}',
      is_text_subtitle: 1,
      is_bitmap_subtitle: 0,
      is_sdh: 1,
      is_commentary: 0,
      is_default: 0,
      is_forced: 0,
    },
    {
      id: 's2',
      media_file_id: 'f1',
      stream_index: 5,
      stream_type: 'SUBTITLE',
      codec: 'subrip',
      profile: null,
      language: 'en',
      title: 'English',
      channels: null,
      sample_rate: null,
      bit_rate: null,
      width: null,
      height: null,
      frame_rate: null,
      pixel_format: null,
      bit_depth: null,
      color_transfer: null,
      is_hdr: 0,
      disposition_json: '{}',
      is_text_subtitle: 1,
      is_bitmap_subtitle: 0,
      is_sdh: 0,
      is_commentary: 0,
      is_default: 0,
      is_forced: 0,
    },
  ];

  const sidecars: SubtitleSidecarRecord[] = [];

  it('prefers normal English subtitle over English SDH and ignores No subtitles pseudo-track', () => {
    const prefs: TrackPreferenceInput[] = [
      {
        scopeType: 'GLOBAL',
        scopeId: '',
        streamType: 'AUDIO',
        preferredLanguages: ['en'],
        preferSdh: false,
        preferForced: false,
        preferredChannels: null,
        preferredTitlePattern: null,
      },
      {
        scopeType: 'GLOBAL',
        scopeId: '',
        streamType: 'SUBTITLE',
        preferredLanguages: ['en'],
        preferSdh: false,
        preferForced: false,
        preferredChannels: null,
        preferredTitlePattern: null,
      },
    ];

    const res = resolveTracksForMedia(streams, sidecars, prefs, {});
    expect(res.audioStream?.stream_index).toBe(2); // avoids commentary
    expect(res.subtitleSelection?.kind).toBe('EMBEDDED');
    if (res.subtitleSelection?.kind === 'EMBEDDED') {
      expect(res.subtitleSelection.stream.stream_index).toBe(5); // Normal English over SDH (4) and No subtitles (3)
    }
  });

  it('disables subtitles when preferred language is unavailable (TRACK-006)', () => {
    const prefs: TrackPreferenceInput[] = [
      {
        scopeType: 'SERIES',
        scopeId: 'series-1',
        streamType: 'SUBTITLE',
        preferredLanguages: ['ja'],
        preferSdh: false,
        preferForced: false,
        preferredChannels: null,
        preferredTitlePattern: null,
      },
    ];

    const res = resolveTracksForMedia(streams, sidecars, prefs, { seriesId: 'series-1' });
    expect(res.subtitleSelection).toBeNull();
  });

  describe('tracks without a language tag (remembered by title, then position)', () => {
    // Same layout as a typical series episode: untagged tracks, identical order in every file
    const untagged: MediaStreamRecord[] = [
      { ...streams[1], id: 'u-a1', stream_index: 1, language: null, title: 'Дубляж', is_default: 1 },
      { ...streams[1], id: 'u-a2', stream_index: 2, language: null, title: 'LostFilm [5.1]', is_default: 0 },
      { ...streams[1], id: 'u-a3', stream_index: 3, language: null, title: null, is_default: 0 },
      { ...streams[4], id: 'u-s1', stream_index: 4, language: null, title: 'Forced' },
      { ...streams[4], id: 'u-s2', stream_index: 5, language: null, title: null },
    ];
    const seriesPref = (
      streamType: 'AUDIO' | 'SUBTITLE',
      extra: Partial<TrackPreferenceInput>,
    ): TrackPreferenceInput => ({
      scopeType: 'SERIES',
      scopeId: 'series-1',
      streamType,
      preferredLanguages: [],
      preferSdh: false,
      preferForced: false,
      preferredChannels: null,
      preferredTitlePattern: null,
      ...extra,
    });
    const ids = { seriesId: 'series-1' };

    it('picks an untagged audio track by its exact title', () => {
      const prefs = [seriesPref('AUDIO', { preferredTitlePattern: '^\\s*LostFilm \\[5\\.1\\]\\s*$', preferredTrackOrdinal: 0 })];
      expect(resolveTracksForMedia(untagged, sidecars, prefs, ids).audioStream?.stream_index).toBe(2);
    });

    it('falls back to the track position when the title does not match', () => {
      const prefs = [seriesPref('AUDIO', { preferredTitlePattern: '^\\s*Other\\s*$', preferredTrackOrdinal: 2 })];
      expect(resolveTracksForMedia(untagged, sidecars, prefs, ids).audioStream?.stream_index).toBe(3);
    });

    it('uses the file default when the position is out of range', () => {
      const prefs = [seriesPref('AUDIO', { preferredTrackOrdinal: 7 })];
      expect(resolveTracksForMedia(untagged, sidecars, prefs, ids).audioStream?.stream_index).toBe(1);
    });

    it('selects an untagged embedded subtitle by position', () => {
      const prefs = [seriesPref('SUBTITLE', { preferredTrackOrdinal: 1 })];
      const sel = resolveTracksForMedia(untagged, sidecars, prefs, ids).subtitleSelection;
      expect(sel?.kind).toBe('EMBEDDED');
      if (sel?.kind === 'EMBEDDED') expect(sel.stream.stream_index).toBe(5);
    });

    it('keeps subtitles off when the preference has no language, title or position', () => {
      const prefs = [seriesPref('SUBTITLE', {})];
      expect(resolveTracksForMedia(untagged, sidecars, prefs, ids).subtitleSelection).toBeNull();
    });

    it('ignores an invalid stored title pattern instead of throwing', () => {
      const prefs = [
        seriesPref('AUDIO', { preferredTitlePattern: '(C++', preferredTrackOrdinal: 1 }),
        { ...seriesPref('SUBTITLE', { preferredTitlePattern: '[' }), preferredLanguages: ['en'] },
      ];
      const res = resolveTracksForMedia(untagged, sidecars, prefs, ids);
      expect(res.audioStream?.stream_index).toBe(2);
      expect(res.subtitleSelection).toBeNull(); // no English subtitles in this file
    });
  });
});

describe('Playback decision engine (PLAY-001..PLAY-010)', () => {
  const hevcStreams: MediaStreamRecord[] = [
    {
      id: 'v1',
      media_file_id: 'f1',
      stream_index: 0,
      stream_type: 'VIDEO',
      codec: 'hevc',
      profile: 'Main 10',
      language: null,
      title: null,
      channels: null,
      sample_rate: null,
      bit_rate: null,
      width: 1920,
      height: 960,
      frame_rate: '24/1',
      pixel_format: 'yuv420p10le',
      bit_depth: 10,
      color_transfer: null,
      is_hdr: 0,
      disposition_json: '{}',
      is_text_subtitle: 0,
      is_bitmap_subtitle: 0,
      is_sdh: 0,
      is_commentary: 0,
      is_default: 1,
      is_forced: 0,
    },
    {
      id: 'a1',
      media_file_id: 'f1',
      stream_index: 1,
      stream_type: 'AUDIO',
      codec: 'eac3',
      profile: null,
      language: 'en',
      title: null,
      channels: 6,
      sample_rate: 48000,
      bit_rate: null,
      width: null,
      height: null,
      frame_rate: null,
      pixel_format: null,
      bit_depth: null,
      color_transfer: null,
      is_hdr: 0,
      disposition_json: '{}',
      is_text_subtitle: 0,
      is_bitmap_subtitle: 0,
      is_sdh: 0,
      is_commentary: 0,
      is_default: 1,
      is_forced: 0,
    },
  ];

  it('keeps HEVC 10-bit video for the Android TV but converts its E-AC3, and transcodes both for the browser', () => {
    const tvPlan = decidePlaybackPlan('AUTO', 'matroska,webm', hevcStreams, 1, DEFAULT_ANDROID_TV_CAPABILITY);
    expect(tvPlan.selectedMode).toBe('TRANSCODE');
    expect(tvPlan.transcodeVideo).toBe(false);
    expect(tvPlan.transcodeAudio).toBe(true);
    // Same video with AAC plays directly on the TV
    const tvAac = decidePlaybackPlan(
      'AUTO',
      'matroska,webm',
      [hevcStreams[0], { ...hevcStreams[1], codec: 'aac' }],
      1,
      DEFAULT_ANDROID_TV_CAPABILITY,
    );
    expect(tvAac.selectedMode).toBe('DIRECT_PLAY');

    const browserPlan = decidePlaybackPlan('AUTO', 'matroska,webm', hevcStreams, 1, DEFAULT_BROWSER_CAPABILITY);
    expect(browserPlan.selectedMode).toBe('TRANSCODE');
    expect(browserPlan.transcodeVideo).toBe(true);
    expect(browserPlan.transcodeAudio).toBe(true);
  });

  it('preserves video stream when only audio requires transcoding (PLAY-010)', () => {
    const h264WithEac3: MediaStreamRecord[] = [
      { ...hevcStreams[0], codec: 'h264', bit_depth: 8, pixel_format: 'yuv420p' },
      hevcStreams[1],
    ];
    const plan = decidePlaybackPlan('AUTO', 'mp4', h264WithEac3, 1, DEFAULT_BROWSER_CAPABILITY);
    expect(plan.selectedMode).toBe('TRANSCODE');
    expect(plan.transcodeVideo).toBe(false);
    expect(plan.transcodeAudio).toBe(true);
  });

  it('flags originals the TV would transcode (any audio track counts), 10-bit or too heavy, and leaves the rest alone', () => {
    const hour = 3600;
    const h264Aac: MediaStreamRecord[] = [
      { ...hevcStreams[0], codec: 'h264', bit_depth: 8, pixel_format: 'yuv420p' },
      { ...hevcStreams[1], codec: 'aac', channels: 2 },
    ];
    expect(optimizationReasons('matroska,webm', h264Aac, 4e9, hour)).toEqual([]);
    // ~67 Mbit/s overall
    expect(optimizationReasons('matroska,webm', h264Aac, 30e9, hour)).toEqual(['HEAVY_BITRATE']);
    // The fixture is 10-bit HEVC with E-AC3
    expect(optimizationReasons('matroska,webm', hevcStreams, 4e9, hour)).toEqual(['VIDEO_10BIT', 'TRANSCODE_AUDIO']);
    expect(optimizationReasons('matroska,webm', [h264Aac[0], hevcStreams[1]], 4e9, hour)).toEqual(['TRANSCODE_AUDIO']);
    expect(optimizationReasons('matroska,webm', [h264Aac[0], h264Aac[1], hevcStreams[1]], 4e9, hour)).toEqual(['TRANSCODE_AUDIO']);
    const av1: MediaStreamRecord[] = [{ ...h264Aac[0], codec: 'av1' }, h264Aac[1]];
    expect(optimizationReasons('matroska,webm', av1, 4e9, hour)).toEqual(['TRANSCODE_VIDEO']);
    const dts: MediaStreamRecord[] = [h264Aac[0], { ...h264Aac[1], codec: 'dts' }];
    expect(optimizationReasons('matroska,webm', dts, 4e9, hour)).toEqual(['TRANSCODE_AUDIO']);
  });
});

describe('SQLite migrations and backup (NFR-004, 03 §4)', () => {
  it('initializes schema migrations cleanly and creates hot backup', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lms-test-'));
    const dbPath = path.join(tmpDir, 'test.sqlite');
    const backupsDir = path.join(tmpDir, 'backups');

    const dbManager = new DatabaseManager(dbPath, backupsDir);
    const tables = dbManager.db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`)
      .all() as Array<{ name: string }>;
    const tableNames = new Set(tables.map((t) => t.name));

    expect(tableNames.has('libraries')).toBe(true);
    expect(tableNames.has('media_items')).toBe(true);
    expect(tableNames.has('media_files')).toBe(true);
    expect(tableNames.has('playback_sessions')).toBe(true);
    expect(tableNames.has('track_preferences')).toBe(true);

    const prefColumns = dbManager.db.prepare(`PRAGMA table_info(track_preferences)`).all() as Array<{
      name: string;
    }>;
    expect(prefColumns.some((c) => c.name === 'preferred_track_ordinal')).toBe(true);

    const backupFile = dbManager.createBackup('unit');
    expect(fs.existsSync(backupFile)).toBe(true);

    dbManager.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});

describe('Subtitle WebVTT conversion and HLS timestamp shifting', () => {
  it('strips BOM from SRT and shifts WebVTT cue timestamps by HLS start offset', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lms-sub-test-'));
    const mgr = new FfmpegManager(() => defaultServerConfig(), tmpDir);

    const srt = '\uFEFF1\r\n00:01:00,000 --> 00:01:04,500\r\nEarlier line\r\n\r\n2\r\n00:10:02,250 --> 00:10:06,750\r\nSynchronized line\r\n';
    const vtt = mgr.convertSrtToVtt(srt);
    expect(vtt.startsWith('WEBVTT\n\n')).toBe(true);
    expect(vtt.includes('\uFEFF')).toBe(false);
    expect(vtt).toContain('00:10:02.250 --> 00:10:06.750');

    const shifted = mgr.shiftWebVttTimestamps(vtt, 600_000);
    expect(shifted).not.toContain('Earlier line');
    expect(shifted).toContain('00:00:02.250 --> 00:00:06.750');
    expect(shifted).toContain('Synchronized line');

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});

describe('Continue Watching & Mark Watched series progression', () => {
  it('advances finished episodes to the next unwatched episode and supports manual mark-watched', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lms-cw-test-'));
    const origCwd = process.cwd();
    const configDir = path.join(tmpDir, 'data');
    fs.mkdirSync(configDir, { recursive: true });

    const configManager = new ConfigManager(configDir);
    const paths = configManager.getPaths();
    const dbManager = new DatabaseManager(path.join(tmpDir, 'test.sqlite'), path.join(tmpDir, 'backups'));
    const tmdbProvider = new TmdbProvider(() => '', paths.metadataCacheDir, paths.postersDir, paths.backdropsDir);
    const ffmpegManager = new FfmpegManager(() => configManager.getConfig(), paths.transcodeSessionsDir);
    const jobManager = new JobManager(dbManager.db, () => configManager.getConfig(), () => paths, tmdbProvider);

    const db = dbManager.db;
    const now = new Date().toISOString();
    const clientId = 'client-tv-1';
    const seriesId = 'series-1';
    const seasonId = 'season-1';

    db.prepare(
      `INSERT INTO client_devices (id, installation_id, friendly_name, client_type, app_version, capability_profile_json, last_seen_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(clientId, 'inst-1', 'Living Room TV', 'ANDROID_TV', '1.0.0', '{}', now, now);

    db.prepare(
      `INSERT INTO media_items (id, type, title, original_title, overview, is_animation, genres_json, match_status, manual_lock, created_at, updated_at)
       VALUES (?, 'SERIES', 'Test Show', 'Test Show', 'Overview', 0, '[]', 'LOCAL', 0, ?, ?)`,
    ).run(seriesId, now, now);

    db.prepare(
      `INSERT INTO seasons (id, series_id, season_number, name) VALUES (?, ?, 1, 'Season 1')`,
    ).run(seasonId, seriesId);

    for (let n = 1; n <= 4; n++) {
      const epId = `ep-${n}`;
      const fileId = `file-${n}`;
      db.prepare(
        `INSERT INTO episodes (id, series_id, season_id, episode_number, title, overview)
         VALUES (?, ?, ?, ?, ?, '')`,
      ).run(epId, seriesId, seasonId, n, `Episode ${n}`);

      db.prepare(
        `INSERT INTO media_files (id, media_item_id, episode_id, file_path, normalized_path, file_name, file_size, modified_at, duration_seconds, container, file_kind, availability, last_seen_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1024, ?, 1000, 'mp4', 'ORIGINAL', 'AVAILABLE', ?, ?, ?)`,
      ).run(fileId, seriesId, epId, `/tmp/ep${n}.mp4`, `/tmp/ep${n}.mp4`, `ep${n}.mp4`, now, now, now, now);
    }

    const app = express();
    app.use(express.json());
    app.use(
      '/api/v1',
      createApiRouter({
        configManager,
        dbManager,
        jobManager,
        ffmpegManager,
        tmdbProvider,
      }),
    );

    const server = await new Promise<import('node:http').Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const addr = server.address() as import('node:net').AddressInfo;
      const base = `http://127.0.0.1:${addr.port}/api/v1`;

      // 1) Partial watch on Episode 3 -> Continue Watching returns Episode 3 with saved position
      await fetch(`${base}/progress`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId,
          mediaItemId: seriesId,
          episodeId: 'ep-3',
          positionMs: 120_000,
          durationMs: 1_000_000,
        }),
      });

      let cw = (await (await fetch(`${base}/clients/${clientId}/continue-watching`)).json()) as any;
      expect(cw.items).toHaveLength(1);
      expect(cw.items[0].episode_id).toBe('ep-3');
      expect(cw.items[0].episode_number).toBe(3);
      expect(cw.items[0].is_up_next).toBe(false);
      expect(cw.items[0].file?.id).toBe('file-3');

      // 2) User skips credits on Episode 3 and marks watched -> Continue Watching advances to Episode 4
      await fetch(`${base}/progress/mark-watched`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId,
          mediaItemId: seriesId,
          episodeId: 'ep-3',
          watched: true,
        }),
      });

      cw = (await (await fetch(`${base}/clients/${clientId}/continue-watching`)).json()) as any;
      expect(cw.items).toHaveLength(1);
      expect(cw.items[0].episode_id).toBe('ep-4');
      expect(cw.items[0].episode_number).toBe(4);
      expect(cw.items[0].is_up_next).toBe(true);
      expect(cw.items[0].position_ms).toBe(0);
      expect(cw.items[0].file?.id).toBe('file-4');

      // 3) Reaching >= 90% on Episode 4 completes the final episode and removes series from Continue Watching
      await fetch(`${base}/progress`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId,
          mediaItemId: seriesId,
          episodeId: 'ep-4',
          positionMs: 920_000,
          durationMs: 1_000_000,
        }),
      });

      cw = (await (await fetch(`${base}/clients/${clientId}/continue-watching`)).json()) as any;
      expect(cw.items).toHaveLength(0);

      // 4) Unmarking Episode 4 brings Episode 4 back as Up Next
      await fetch(`${base}/progress/mark-watched`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId,
          mediaItemId: seriesId,
          episodeId: 'ep-4',
          watched: false,
        }),
      });

      cw = (await (await fetch(`${base}/clients/${clientId}/continue-watching`)).json()) as any;
      expect(cw.items).toHaveLength(1);
      expect(cw.items[0].episode_id).toBe('ep-4');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      dbManager.close();
      delete process.env.LMS_DATA_DIR;
      if (process.cwd() === origCwd) {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    }
  });
});

describe('Localized metadata descriptions and actor cast caching', () => {
  it('fetches, caches, and serves localized titles, overviews with EN fallback, and actor photos per lang', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lms-loc-test-'));
    const configDir = path.join(tmpDir, 'data');
    fs.mkdirSync(configDir, { recursive: true });

    const configManager = new ConfigManager(configDir);
    configManager.updateConfig({ tmdbApiKey: '0123456789abcdef0123456789abcdef' });
    const paths = configManager.getPaths();
    const dbManager = new DatabaseManager(path.join(tmpDir, 'test.sqlite'), path.join(tmpDir, 'backups'));
    const tmdbProvider = new TmdbProvider(
      () => configManager.getConfig().tmdbApiKey,
      paths.metadataCacheDir,
      paths.postersDir,
      paths.backdropsDir,
    );
    const ffmpegManager = new FfmpegManager(() => configManager.getConfig(), paths.transcodeSessionsDir);
    const jobManager = new JobManager(dbManager.db, () => configManager.getConfig(), () => paths, tmdbProvider);

    const db = dbManager.db;
    const now = new Date().toISOString();
    const movieId = 'movie-loc-1';

    db.prepare(
      `INSERT INTO media_items (id, type, title, original_title, overview, year, is_animation, genres_json, tmdb_id, match_status, manual_lock, created_at, updated_at)
       VALUES (?, 'MOVIE', 'Dune', 'Dune', 'Base English overview', 2021, 0, '["Sci-Fi"]', 438631, 'MATCHED', 0, ?, ?)`,
    ).run(movieId, now, now);

    const originalFetch = globalThis.fetch;
    const mockedFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith('https://api.themoviedb.org/3/movie/438631')) {
        const parsed = new URL(url);
        const lang = parsed.searchParams.get('language');
        if (lang === 'ru-RU') {
          return new Response(
            JSON.stringify({
              id: 438631,
              title: 'Дюна',
              overview: 'Наследник знаменитого дома Атрейдесов отправляется на Арракис.',
              release_date: '2021-09-15',
              credits: {
                cast: [
                  { id: 1190668, name: 'Тимоти Шаламе', character: 'Пол Атрейдес', profile_path: '/timothee.jpg' },
                  { id: 505710, name: 'Зендея', character: 'Чани', profile_path: null },
                ],
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (lang === 'uk-UA') {
          return new Response(
            JSON.stringify({
              id: 438631,
              title: 'Дюна',
              overview: '', // empty overview triggers fallback to en-US
              release_date: '2021-09-15',
              credits: {
                cast: [
                  { id: 1190668, name: 'Тімоті Шаламе', character: 'Пол Атрід', profile_path: '/timothee.jpg' },
                ],
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(
          JSON.stringify({
            id: 438631,
            title: 'Dune',
            overview: 'English TMDB overview for Dune.',
            release_date: '2021-09-15',
            credits: {
              cast: [
                { id: 1190668, name: 'Timothee Chalamet', character: 'Paul Atreides', profile_path: '/timothee.jpg' },
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.startsWith('https://image.tmdb.org/t/p/')) {
        return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), {
          status: 200,
          headers: { 'Content-Type': 'image/jpeg' },
        });
      }
      return originalFetch(input, init);
    };

    globalThis.fetch = mockedFetch;

    const app = express();
    app.use(express.json());
    app.use(
      '/api/v1',
      createApiRouter({
        configManager,
        dbManager,
        jobManager,
        ffmpegManager,
        tmdbProvider,
      }),
    );

    const server = await new Promise<import('node:http').Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const addr = server.address() as import('node:net').AddressInfo;
      const base = `http://127.0.0.1:${addr.port}/api/v1`;

      const ruRes = (await (await originalFetch(`${base}/media-items/${movieId}?lang=ru`)).json()) as any;
      expect(ruRes.item.title).toBe('Дюна');
      expect(ruRes.item.overview).toContain('Арракис');
      expect(ruRes.cast).toHaveLength(2);
      expect(ruRes.cast[0].name).toBe('Тимоти Шаламе');
      expect(ruRes.cast[0].profileUrl).toMatch(/^\/api\/v1\/artwork\/.+$/);
      expect(ruRes.cast[1].profileUrl).toBeNull();

      // Verify cached actor photo is actually served by /api/v1/artwork/:assetId
      const artRes = await originalFetch(`http://127.0.0.1:${addr.port}${ruRes.cast[0].profileUrl}`);
      expect(artRes.status).toBe(200);

      // Ukrainian has empty overview on TMDB -> falls back to English TMDB overview while keeping UK actor name
      const ukRes = (await (await originalFetch(`${base}/media-items/${movieId}?lang=uk`)).json()) as any;
      expect(ukRes.item.title).toBe('Дюна');
      expect(ukRes.item.overview).toBe('English TMDB overview for Dune.');
      expect(ukRes.cast).toHaveLength(1);
      expect(ukRes.cast[0].name).toBe('Тімоті Шаламе');
    } finally {
      globalThis.fetch = originalFetch;
      await new Promise<void>((resolve) => server.close(() => resolve()));
      dbManager.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('artwork resizing', () => {
  it('snaps requested widths to the cached buckets', () => {
    expect(snapArtworkWidth(100)).toBe(160);
    expect(snapArtworkWidth(240)).toBe(240);
    expect(snapArtworkWidth(360)).toBe(480);
    expect(snapArtworkWidth(5000)).toBe(1280);
    expect(snapArtworkWidth(0)).toBeNull();
    expect(snapArtworkWidth(Number.NaN)).toBeNull();
  });

  const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { windowsHide: true }).status === 0;

  it.skipIf(!hasFfmpeg)('makes a smaller copy once and reuses it', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lms-artwork-'));
    try {
      const source = path.resolve('src/assets/images/poster_orbital_horizon_1796224963924.jpg');
      const resizer = new ArtworkResizer(() => 'ffmpeg', tmpDir);
      const [a, b] = await Promise.all([
        resizer.getResized('asset-1', source, 240),
        resizer.getResized('asset-1', source, 240),
      ]);
      expect(a).toBe(path.join(tmpDir, 'asset-1_w240.jpg'));
      expect(b).toBe(a);
      expect(fs.statSync(a!).size).toBeLessThan(fs.statSync(source).size / 5);
      const firstMtime = fs.statSync(a!).mtimeMs;
      expect(await resizer.getResized('asset-1', source, 240)).toBe(a);
      expect(fs.statSync(a!).mtimeMs).toBe(firstMtime);
      expect(await resizer.getResized('../evil', source, 240)).toBeNull();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('artwork maintenance', () => {
  it('removes only unused artwork, orphan files and stale copies', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lms-artmaint-'));
    const dbManager = new DatabaseManager(path.join(tmpDir, 'test.sqlite'), path.join(tmpDir, 'backups'));
    try {
      const db = dbManager.db;
      const postersDir = path.join(tmpDir, 'artwork', 'posters');
      const profilesDir = path.join(tmpDir, 'artwork', 'profiles');
      const resizedDir = path.join(tmpDir, 'artwork', 'resized');
      for (const d of [postersDir, profilesDir, resizedDir]) fs.mkdirSync(d, { recursive: true });

      const now = Date.now();
      const old = new Date(now - 3 * 24 * 3600 * 1000).toISOString();
      const fresh = new Date(now - 60 * 1000).toISOString();
      const addAsset = (id: string, type: string, dir: string, createdAt: string) => {
        const file = path.join(dir, `${id}.jpg`);
        fs.writeFileSync(file, 'x');
        db.prepare(
          `INSERT INTO artwork_assets (id, asset_type, local_path, provider, provider_asset_path, created_at)
           VALUES (?, ?, ?, 'TMDB', ?, ?)`,
        ).run(id, type, file, `/${id}.jpg`, createdAt);
        return file;
      };
      const usedPoster = addAsset('used-poster', 'POSTER', postersDir, old);
      const usedProfile = addAsset('used-profile', 'PROFILE', profilesDir, old);
      const unusedOld = addAsset('unused-old', 'POSTER', postersDir, old);
      const unusedFresh = addAsset('unused-fresh', 'POSTER', postersDir, fresh);

      db.prepare(
        `INSERT INTO media_items (id, type, title, original_title, overview, is_animation, genres_json, match_status, manual_lock, poster_asset_id, created_at, updated_at)
         VALUES ('m1', 'MOVIE', 'Film', 'Film', '', 0, '[]', 'MATCHED', 0, 'used-poster', ?, ?)`,
      ).run(old, old);
      db.prepare(
        `INSERT INTO media_item_localizations (media_item_id, lang, title, overview, cast_json, updated_at)
         VALUES ('m1', 'ru', 'Фильм', '', ?, ?)`,
      ).run(JSON.stringify([{ name: 'Actor', profileAssetId: 'used-profile' }]), old);

      const oldTime = new Date(now - 3 * 24 * 3600 * 1000);
      const orphan = path.join(postersDir, 'orphan.jpg');
      const orphanNew = path.join(postersDir, 'orphan-new.jpg');
      fs.writeFileSync(orphan, 'x');
      fs.utimesSync(orphan, oldTime, oldTime);
      fs.writeFileSync(orphanNew, 'x');
      const keepCopy = path.join(resizedDir, 'used-poster_w480.jpg');
      const goneCopy = path.join(resizedDir, 'unused-old_w480.jpg');
      const oddWidth = path.join(resizedDir, 'used-poster_w333.jpg');
      const staleTmp = path.join(resizedDir, 'used-poster_w240.jpg.1.2.tmp.jpg');
      for (const f of [keepCopy, goneCopy, oddWidth, staleTmp]) fs.writeFileSync(f, 'x');
      fs.utimesSync(staleTmp, oldTime, oldTime);

      const maintenance = new ArtworkMaintenance(
        db,
        new ArtworkResizer(() => 'ffmpeg', resizedDir),
        [postersDir, profilesDir],
        resizedDir,
      );
      expect([...maintenance.referencedAssetIds()].sort()).toEqual(['used-poster', 'used-profile']);

      const result = maintenance.cleanup(now);
      expect(result).toEqual({ removedAssets: 1, removedOrphanFiles: 1, removedResizedCopies: 3 });
      for (const f of [usedPoster, usedProfile, unusedFresh, orphanNew, keepCopy]) expect(fs.existsSync(f)).toBe(true);
      for (const f of [unusedOld, orphan, goneCopy, oddWidth, staleTmp]) expect(fs.existsSync(f)).toBe(false);
      const ids = (db.prepare('SELECT id FROM artwork_assets ORDER BY id').all() as Array<{ id: string }>).map((r) => r.id);
      expect(ids).toEqual(['unused-fresh', 'used-poster', 'used-profile']);

      // Nothing left to remove on a second pass
      expect(maintenance.cleanup(now)).toEqual({ removedAssets: 0, removedOrphanFiles: 0, removedResizedCopies: 0 });
    } finally {
      dbManager.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it.skipIf(spawnSync('ffmpeg', ['-version'], { windowsHide: true }).status !== 0)(
    'prewarms the TV sizes of artwork in use only',
    async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lms-prewarm-'));
      const dbManager = new DatabaseManager(path.join(tmpDir, 'test.sqlite'), path.join(tmpDir, 'backups'));
      try {
        const db = dbManager.db;
        const resizedDir = path.join(tmpDir, 'resized');
        const src = path.resolve('src/assets/images/poster_clockwork_fox_1796224965808.jpg');
        const ts = new Date().toISOString();
        for (const id of ['p-used', 'p-unused']) {
          db.prepare(
            `INSERT INTO artwork_assets (id, asset_type, local_path, provider, provider_asset_path, created_at)
             VALUES (?, 'POSTER', ?, 'LOCAL', ?, ?)`,
          ).run(id, src, `/${id}`, ts);
        }
        db.prepare(
          `INSERT INTO media_items (id, type, title, original_title, overview, is_animation, genres_json, match_status, manual_lock, poster_asset_id, created_at, updated_at)
           VALUES ('m1', 'MOVIE', 'Film', 'Film', '', 0, '[]', 'MATCHED', 0, 'p-used', ?, ?)`,
        ).run(ts, ts);
        const maintenance = new ArtworkMaintenance(db, new ArtworkResizer(() => 'ffmpeg', resizedDir), [], resizedDir);
        expect(await maintenance.prewarm()).toBe(PREWARM_WIDTHS.POSTER.length);
        expect(fs.readdirSync(resizedDir).sort()).toEqual(['p-used_w240.jpg', 'p-used_w480.jpg']);
      } finally {
        dbManager.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    },
  );
});

describe('library metadata refresh', () => {
  /** Stand-in for TmdbProvider: answers from memory and counts downloads. */
  const makeFakeTmdb = (stillsDir: string) => {
    const calls = { getSeason: 0, downloads: [] as string[] };
    const fake = {
      isConfigured: () => true,
      search: async () => [],
      getDetails: async () => ({
        title: 'Северная станция',
        overview: 'Описание',
        posterPath: '/poster.jpg',
        backdropPath: '/backdrop.jpg',
        cast: [],
      }),
      getSeason: async (_tv: number, season: number) => {
        calls.getSeason++;
        if (season !== 1) return null;
        return {
          seasonNumber: 1,
          name: 'Сезон 1',
          overview: '',
          posterPath: null,
          episodes: [
            { episodeNumber: 1, name: 'Прибытие', overview: 'Начало', stillPath: '/e1.jpg', airDate: '2022-01-01' },
            { episodeNumber: 2, name: 'Серия 2', overview: '', stillPath: null, airDate: null },
          ],
        };
      },
      cacheArtwork: async (db: any, type: string, providerPath: string | null) => {
        if (!providerPath) return null;
        const existing = db
          .prepare('SELECT id, local_path FROM artwork_assets WHERE provider_asset_path = ?')
          .get(providerPath) as { id: string; local_path: string } | undefined;
        if (existing && fs.existsSync(existing.local_path)) return existing.id;
        calls.downloads.push(providerPath);
        const localPath = path.join(stillsDir, providerPath.slice(1));
        fs.mkdirSync(stillsDir, { recursive: true });
        fs.writeFileSync(localPath, 'img');
        const id = existing?.id ?? `a${providerPath.replace(/\W/g, '')}`;
        if (!existing) {
          db.prepare(
            `INSERT INTO artwork_assets (id, asset_type, local_path, provider, provider_asset_path, created_at)
             VALUES (?, ?, ?, 'TMDB', ?, ?)`,
          ).run(id, type, localPath, providerPath, new Date().toISOString());
        }
        return id;
      },
    };
    return { fake: fake as unknown as TmdbProvider, calls };
  };

  it('fills episode stills and names, keeps file names over generic ones, and restores lost files', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lms-enrich-'));
    const dbManager = new DatabaseManager(path.join(tmpDir, 'test.sqlite'), path.join(tmpDir, 'backups'));
    try {
      const db = dbManager.db;
      const ts = new Date().toISOString();
      db.prepare(
        `INSERT INTO media_items (id, type, title, original_title, overview, is_animation, genres_json, match_status, manual_lock, tmdb_id, created_at, updated_at)
         VALUES ('s1', 'SERIES', 'North Station', 'North Station', '', 0, '[]', 'MATCHED', 0, 42, ?, ?)`,
      ).run(ts, ts);
      db.prepare(`INSERT INTO seasons (id, series_id, season_number, name, overview) VALUES ('se1', 's1', 1, 'Season 1', '')`).run();
      const addEp = db.prepare(
        `INSERT INTO episodes (id, series_id, season_id, episode_number, title, overview) VALUES (?, 's1', 'se1', ?, ?, '')`,
      );
      addEp.run('e1', 1, 'Episode 1');
      addEp.run('e2', 2, 'The Quiet');

      const { fake, calls } = makeFakeTmdb(path.join(tmpDir, 'stills'));
      const enricher = new LibraryEnricher(db, fake, () => 'ru');
      const result = await enricher.refreshLibrary({ mode: 'MISSING' });
      expect(result).toEqual({ items: 1, failedItems: 0, languages: ['ru'] });

      const e1 = db.prepare('SELECT still_asset_id, air_date FROM episodes WHERE id = ?').get('e1') as any;
      expect(e1.still_asset_id).toBe('ae1jpg');
      expect(e1.air_date).toBe('2022-01-01');
      const locs = db
        .prepare('SELECT episode_id, title, overview FROM episode_localizations ORDER BY episode_id')
        .all() as any[];
      // "Серия 2" is TMDB's placeholder: stored empty so the file's name is shown
      expect(locs.map((l) => ({ ...l }))).toEqual([
        { episode_id: 'e1', title: 'Прибытие', overview: 'Начало' },
        { episode_id: 'e2', title: '', overview: '' },
      ]);
      expect(calls.downloads.sort()).toEqual(['/backdrop.jpg', '/e1.jpg', '/poster.jpg']);

      // Nothing missing: a second pass downloads nothing
      calls.downloads = [];
      await enricher.refreshLibrary({ mode: 'MISSING' });
      expect(calls.downloads).toEqual([]);

      // A still deleted from disk comes back under the same record
      fs.rmSync(path.join(tmpDir, 'stills', 'e1.jpg'));
      await enricher.refreshLibrary({ mode: 'MISSING' });
      expect(calls.downloads).toEqual(['/e1.jpg']);
      expect(fs.existsSync(path.join(tmpDir, 'stills', 'e1.jpg'))).toBe(true);
    } finally {
      dbManager.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('cleanup of titles deleted from disk', () => {
  it('removes missing items with their copies, artwork and cache, and keeps everything else', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lms-missing-'));
    const dbManager = new DatabaseManager(path.join(tmpDir, 'test.sqlite'), path.join(tmpDir, 'backups'));
    try {
      const db = dbManager.db;
      const postersDir = path.join(tmpDir, 'artwork', 'posters');
      const resizedDir = path.join(tmpDir, 'artwork', 'resized');
      const metaDir = path.join(tmpDir, 'metadata');
      const optDir = path.join(tmpDir, 'optimized');
      for (const d of [postersDir, resizedDir, metaDir, optDir]) fs.mkdirSync(d, { recursive: true });
      const now = new Date().toISOString();

      // Fresh artwork: only the cleanup's own release may remove it before the grace period
      const addPoster = (id: string) => {
        const file = path.join(postersDir, `${id}.jpg`);
        fs.writeFileSync(file, 'x');
        db.prepare(
          `INSERT INTO artwork_assets (id, asset_type, local_path, provider, provider_asset_path, created_at)
           VALUES (?, 'POSTER', ?, 'TMDB', ?, ?)`,
        ).run(id, file, `/${id}.jpg`, now);
        return file;
      };
      const gonePoster = addPoster('gone-poster');
      const keptPoster = addPoster('kept-poster');
      const offlinePoster = addPoster('offline-poster');

      const addItem = (id: string, tmdbId: number, poster: string) =>
        db
          .prepare(
            `INSERT INTO media_items (id, type, title, original_title, overview, is_animation, genres_json, tmdb_id, match_status, manual_lock, poster_asset_id, created_at, updated_at)
             VALUES (?, 'MOVIE', ?, ?, '', 0, '[]', ?, 'MATCHED', 0, ?, ?, ?)`,
          )
          .run(id, id, id, tmdbId, poster, now, now);
      const addFile = (id: string, itemId: string, filePath: string, kind: string, availability: string, from: string | null = null) =>
        db
          .prepare(
            `INSERT INTO media_files (id, media_item_id, file_path, normalized_path, file_name, file_size, modified_at, container, file_kind, availability, derived_from_media_file_id, last_seen_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 100, ?, 'mp4', ?, ?, ?, ?, ?, ?)`,
          )
          .run(id, itemId, filePath, filePath.toLowerCase(), path.basename(filePath), now, kind, availability, from, now, now, now);

      addItem('gone', 501, 'gone-poster');
      addFile('gone-orig', 'gone', path.join(tmpDir, 'lib', 'gone.mkv'), 'ORIGINAL', 'MISSING');
      const copy = path.join(optDir, 'gone.optimized.mp4');
      fs.writeFileSync(copy, 'copy');
      addFile('gone-copy', 'gone', copy, 'OPTIMIZED', 'AVAILABLE', 'gone-orig');
      for (const lang of ['en', 'ru']) fs.writeFileSync(path.join(metaDir, `tmdb-movie-501-${lang}.json`), '{}');

      addItem('kept', 502, 'kept-poster');
      addFile('kept-orig', 'kept', path.join(tmpDir, 'lib', 'kept.mkv'), 'ORIGINAL', 'AVAILABLE');
      fs.writeFileSync(path.join(metaDir, 'tmdb-movie-502-en.json'), '{}');

      // A library folder that is offline right now is not a deletion
      addItem('offline', 503, 'offline-poster');
      addFile('offline-orig', 'offline', path.join(tmpDir, 'usb', 'offline.mkv'), 'ORIGINAL', 'UNAVAILABLE');

      const maintenance = new ArtworkMaintenance(db, new ArtworkResizer(() => 'ffmpeg', resizedDir), [postersDir], resizedDir);
      const cleanup = new MissingItemsCleanup(db, metaDir, maintenance);

      expect(cleanup.listMissingItems()).toEqual([
        {
          id: 'gone',
          type: 'MOVIE',
          title: 'gone',
          year: null,
          missingFileCount: 1,
          optimizedCopyCount: 1,
          optimizedCopyBytes: 100,
        },
      ]);

      const result = cleanup.purge();
      expect(result).toEqual({
        removedItems: 1,
        removedOptimizedCopies: 1,
        freedOptimizedBytes: 100,
        removedArtwork: 1,
        removedMetadataCacheFiles: 2,
        errors: [],
      });
      expect(fs.existsSync(copy)).toBe(false);
      expect(fs.existsSync(gonePoster)).toBe(false);
      expect(fs.existsSync(keptPoster)).toBe(true);
      expect(fs.existsSync(offlinePoster)).toBe(true);
      expect(fs.readdirSync(metaDir)).toEqual(['tmdb-movie-502-en.json']);
      const items = (db.prepare('SELECT id FROM media_items ORDER BY id').all() as Array<{ id: string }>).map((r) => r.id);
      expect(items).toEqual(['kept', 'offline']);
      const files = (db.prepare('SELECT id FROM media_files ORDER BY id').all() as Array<{ id: string }>).map((r) => r.id);
      expect(files).toEqual(['kept-orig', 'offline-orig']);

      expect(cleanup.listMissingItems()).toEqual([]);
    } finally {
      dbManager.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
