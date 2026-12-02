import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
} from '../server/modules/playback/playbackDecision.ts';
import { DatabaseManager } from '../server/storage/db.ts';
import { FfmpegManager } from '../server/modules/transcoding/ffmpegManager.ts';
import { defaultServerConfig } from '../server/config.ts';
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

  it('selects DIRECT_PLAY for compatible Android TV profile and TRANSCODE for browser on HEVC 10-bit', () => {
    const tvPlan = decidePlaybackPlan('AUTO', 'matroska,webm', hevcStreams, 1, DEFAULT_ANDROID_TV_CAPABILITY);
    expect(tvPlan.selectedMode).toBe('DIRECT_PLAY');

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
