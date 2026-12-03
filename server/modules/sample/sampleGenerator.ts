import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { v4 as uuidv4 } from 'uuid';
import type { DatabaseSync } from 'node:sqlite';
import type { ServerConfig } from '../../types.ts';
import type { ServerPaths } from '../../config.ts';
import { normalizePathForCompare } from '../scanner/filenameParser.ts';
import type { JobManager } from '../jobs/jobManager.ts';

const execFileAsync = promisify(execFile);

async function generateTestClip(
  ffmpegPath: string,
  outPath: string,
  opts: {
    codec: 'libx264' | 'libx265';
    pixFmt: 'yuv420p' | 'yuv420p10le';
    width: number;
    height: number;
    durationSec: number;
    hueShift: number;
    audioChannels: number;
    includeSecondAudio?: boolean;
    includeSrtSub?: boolean;
    srtContent?: string;
    extraTextSub?: string;
  },
): Promise<void> {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const args: string[] = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    `testsrc2=size=${opts.width}x${opts.height}:rate=24:duration=${opts.durationSec}`,
    '-f',
    'lavfi',
    '-i',
    `sine=frequency=440:sample_rate=48000:duration=${opts.durationSec}`,
  ];

  if (opts.includeSecondAudio) {
    args.push('-f', 'lavfi', '-i', `sine=frequency=587:sample_rate=48000:duration=${opts.durationSec}`);
  }

  let subInputIdx = opts.includeSecondAudio ? 3 : 2;
  const tempSubFiles: string[] = [];

  if (opts.includeSrtSub && opts.srtContent) {
    const tmp = outPath + '.tmp1.srt';
    fs.writeFileSync(tmp, opts.srtContent, 'utf-8');
    tempSubFiles.push(tmp);
    args.push('-i', tmp);
  }
  if (opts.extraTextSub) {
    const tmp2 = outPath + '.tmp2.srt';
    fs.writeFileSync(tmp2, opts.extraTextSub, 'utf-8');
    tempSubFiles.push(tmp2);
    args.push('-i', tmp2);
  }

  args.push('-map', '0:v:0', '-map', '1:a:0');
  if (opts.includeSecondAudio) {
    args.push('-map', '2:a:0');
  }
  if (opts.includeSrtSub && opts.srtContent) {
    args.push('-map', `${subInputIdx}:s:0`);
    subInputIdx++;
  }
  if (opts.extraTextSub) {
    args.push('-map', `${subInputIdx}:s:0`);
  }

  args.push(
    '-c:v',
    opts.codec,
    '-pix_fmt',
    opts.pixFmt,
    '-vf',
    `hue=h=${opts.hueShift}`,
  );
  if (opts.codec === 'libx264') {
    args.push('-preset', 'ultrafast', '-crf', '26');
  } else {
    args.push('-preset', 'ultrafast', '-crf', '28');
  }

  args.push(
    '-c:a:0',
    'aac',
    '-ac:a:0',
    String(opts.audioChannels),
    '-metadata:s:a:0',
    'language=eng',
    '-metadata:s:a:0',
    'title=English Original',
    '-disposition:a:0',
    'default',
  );

  if (opts.includeSecondAudio) {
    args.push(
      '-c:a:1',
      'aac',
      '-ac:a:1',
      '2',
      '-metadata:s:a:1',
      'language=ukr',
      '-metadata:s:a:1',
      'title=Ukrainian Dub',
    );
  }

  const isMkv = outPath.endsWith('.mkv');
  if (tempSubFiles.length > 0) {
    args.push('-c:s', isMkv ? 'srt' : 'mov_text');
    args.push('-metadata:s:s:0', 'language=eng', '-metadata:s:s:0', 'title=English');
    if (tempSubFiles.length > 1) {
      args.push(
        '-metadata:s:s:1',
        'language=eng',
        '-metadata:s:s:1',
        'title=English SDH',
        '-disposition:s:1',
        'hearing_impaired',
      );
    }
  }

  args.push(outPath);

  try {
    await execFileAsync(ffmpegPath, args, { timeout: 30_000 });
  } finally {
    for (const f of tempSubFiles) {
      try {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      } catch {
        // ignore
      }
    }
  }
}

export async function createSampleLibraryAndScan(
  db: DatabaseSync,
  cfg: ServerConfig,
  paths: ServerPaths,
  jobs: JobManager,
): Promise<{ libraryIds: string[]; scanJobId: string }> {
  const sampleRoot = path.join(paths.dataDir, 'sample_media');
  const moviesDir = path.join(sampleRoot, 'Movies');
  const animationDir = path.join(sampleRoot, 'Cartoons');
  const seriesDir = path.join(sampleRoot, 'Series');

  const movieFile = path.join(moviesDir, 'Orbital.Horizon.2025.1080p.WEB-DL.x264.mp4');
  const cartoonFile = path.join(animationDir, 'The.Clockwork.Fox.2024.1080p.HEVC.10bit.mkv');
  const ep1File = path.join(seriesDir, 'Northern Station', 'Season 01', 'Northern.Station.S01E01.Arrival.mkv');
  const ep2File = path.join(seriesDir, 'Northern Station', 'Season 01', 'Northern.Station.1x02.Whiteout.mkv');

  const enSrt = `1\n00:00:00,500 --> 00:00:04,500\nWelcome to the private local media stream.\n\n2\n00:00:05,000 --> 00:00:09,500\nDirect Play and live HLS transcoding are active.\n`;
  const sdhSrt = `1\n00:00:00,500 --> 00:00:04,500\n[SYNTHETIC CHIME] Welcome to the private local media stream.\n\n2\n00:00:05,000 --> 00:00:09,500\n[HUMMING] Direct Play and live HLS transcoding are active.\n`;
  const ukSrt = `1\n00:00:00,500 --> 00:00:04,500\nЛаскаво просимо до домашнього медіасервера.\n\n2\n00:00:05,000 --> 00:00:09,500\nЛокальне відтворення та транскодування готові.\n`;
  const ruSrt = `1\n00:00:00,500 --> 00:00:04,500\nДобро пожаловать на домашний медиасервер.\n\n2\n00:00:05,000 --> 00:00:09,500\nЛокальное воспроизведение и транскодирование готовы.\n`;

  if (!fs.existsSync(movieFile)) {
    await generateTestClip(cfg.ffmpegPath, movieFile, {
      codec: 'libx264',
      pixFmt: 'yuv420p',
      width: 1280,
      height: 720,
      durationSec: 12,
      hueShift: 20,
      audioChannels: 2,
      includeSecondAudio: true,
      includeSrtSub: true,
      srtContent: enSrt,
      extraTextSub: sdhSrt,
    });
    fs.writeFileSync(path.join(moviesDir, 'Orbital.Horizon.2025.1080p.WEB-DL.x264.uk.srt'), ukSrt, 'utf-8');
    fs.writeFileSync(path.join(moviesDir, 'Orbital.Horizon.2025.1080p.WEB-DL.x264.ru.srt'), ruSrt, 'utf-8');
  }

  if (!fs.existsSync(cartoonFile)) {
    await generateTestClip(cfg.ffmpegPath, cartoonFile, {
      codec: 'libx265',
      pixFmt: 'yuv420p10le',
      width: 1280,
      height: 720,
      durationSec: 12,
      hueShift: 120,
      audioChannels: 2,
      includeSecondAudio: true,
      includeSrtSub: true,
      srtContent: enSrt,
      extraTextSub: sdhSrt,
    });
    fs.writeFileSync(path.join(animationDir, 'The.Clockwork.Fox.2024.1080p.HEVC.10bit.uk.srt'), ukSrt, 'utf-8');
  }

  if (!fs.existsSync(ep1File)) {
    await generateTestClip(cfg.ffmpegPath, ep1File, {
      codec: 'libx264',
      pixFmt: 'yuv420p',
      width: 1280,
      height: 720,
      durationSec: 10,
      hueShift: 210,
      audioChannels: 2,
      includeSecondAudio: true,
      includeSrtSub: true,
      srtContent: enSrt,
      extraTextSub: sdhSrt,
    });
  }

  if (!fs.existsSync(ep2File)) {
    await generateTestClip(cfg.ffmpegPath, ep2File, {
      codec: 'libx264',
      pixFmt: 'yuv420p',
      width: 1280,
      height: 720,
      durationSec: 10,
      hueShift: 260,
      audioChannels: 2,
      includeSecondAudio: false,
      includeSrtSub: true,
      srtContent: enSrt,
    });
    fs.writeFileSync(path.join(seriesDir, 'Northern Station', 'Season 01', 'Northern.Station.1x02.Whiteout.ru.srt'), ruSrt, 'utf-8');
  }

  // Register libraries & roots if not present
  const now = new Date().toISOString();
  const ensureLibrary = (name: string, desc: string, rootPath: string, hint: 'MOVIES' | 'ANIMATION' | 'SERIES'): string => {
    const existingLib = db.prepare('SELECT id FROM libraries WHERE name = ?').get(name) as { id: string } | undefined;
    const libId = existingLib?.id || uuidv4();
    if (!existingLib) {
      db.prepare('INSERT INTO libraries (id, name, description, is_enabled, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)').run(
        libId,
        name,
        desc,
        now,
        now,
      );
    }
    const normRoot = normalizePathForCompare(rootPath);
    const existingRoot = db.prepare('SELECT id FROM library_roots WHERE normalized_path = ?').get(normRoot) as { id: string } | undefined;
    if (!existingRoot) {
      db.prepare(
        `INSERT INTO library_roots (id, library_id, path, normalized_path, content_hint, max_depth, exclude_patterns_json, is_enabled, created_at)
         VALUES (?, ?, ?, ?, ?, 6, '[]', 1, ?)`,
      ).run(uuidv4(), libId, rootPath, normRoot, hint, now);
    }
    return libId;
  };

  const libMovies = ensureLibrary('Movies', 'Feature films and 4K/1080p releases', moviesDir, 'MOVIES');
  const libCartoons = ensureLibrary('Animation & Cartoons', 'Animated features and series', animationDir, 'ANIMATION');
  const libSeries = ensureLibrary('TV Series', 'Episodic television collections', seriesDir, 'SERIES');

  // Pre-seed cached local artwork assets for the sample titles so offline browsing looks great
  const attachLocalAsset = (assetType: 'POSTER' | 'BACKDROP', providerKey: string, relImagePath: string): string | null => {
    const absImg = path.resolve(process.cwd(), relImagePath.replace(/^\//, ''));
    if (!fs.existsSync(absImg)) return null;
    const existing = db
      .prepare(`SELECT id FROM artwork_assets WHERE provider = 'LOCAL_SAMPLE' AND asset_type = ? AND provider_asset_path = ?`)
      .get(assetType, providerKey) as { id: string } | undefined;
    if (existing) return existing.id;
    const id = uuidv4();
    db.prepare(
      `INSERT INTO artwork_assets (id, asset_type, local_path, provider, provider_asset_path, created_at)
       VALUES (?, ?, ?, 'LOCAL_SAMPLE', ?, ?)`,
    ).run(id, assetType, absImg, providerKey, now);
    return id;
  };

  const orbitalPoster = attachLocalAsset('POSTER', 'orbital-horizon', '/src/assets/images/poster_orbital_horizon_1796224963924.jpg');
  const orbitalBackdrop = attachLocalAsset('BACKDROP', 'orbital-horizon-bg', '/src/assets/images/backdrop_orbital_horizon_1796224968732.jpg');
  const foxPoster = attachLocalAsset('POSTER', 'clockwork-fox', '/src/assets/images/poster_clockwork_fox_1796224965808.jpg');
  const stationPoster = attachLocalAsset('POSTER', 'northern-station', '/src/assets/images/poster_northern_station_1796224966399.jpg');

  // Pre-create logical MediaItems so the scan attaches files cleanly with rich metadata & artwork
  const seedItem = (
    title: string,
    type: 'MOVIE' | 'SERIES',
    year: number,
    libId: string,
    isAnimation: number,
    overview: string,
    genres: string[],
    posterId: string | null,
    backdropId: string | null,
    translations?: Partial<Record<'ru' | 'uk', { title: string; overview: string }>>,
  ) => {
    let itemId: string;
    const existing = db.prepare('SELECT id FROM media_items WHERE title = ? AND type = ?').get(title, type) as { id: string } | undefined;
    if (existing) {
      itemId = existing.id;
    } else {
      itemId = uuidv4();
      db.prepare(
        `INSERT INTO media_items (
          id, library_id, type, title, original_title, overview, release_date, year,
          poster_asset_id, backdrop_asset_id, original_language, is_animation, genres_json,
          match_status, manual_lock, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'en', ?, ?, 'MATCHED', 0, ?, ?)`,
      ).run(
        itemId,
        libId,
        type,
        title,
        title,
        overview,
        `${year}-01-15`,
        year,
        posterId,
        backdropId,
        isAnimation,
        JSON.stringify(genres),
        now,
        now,
      );
    }

    const upsertLoc = db.prepare(
      `INSERT INTO media_item_localizations (media_item_id, lang, title, overview, cast_json, updated_at)
       VALUES (?, ?, ?, ?, '[]', ?)
       ON CONFLICT(media_item_id, lang) DO NOTHING`,
    );
    upsertLoc.run(itemId, 'en', title, overview, now);
    if (translations?.ru) {
      upsertLoc.run(itemId, 'ru', translations.ru.title, translations.ru.overview, now);
    }
    if (translations?.uk) {
      upsertLoc.run(itemId, 'uk', translations.uk.title, translations.uk.overview, now);
    }
  };

  seedItem(
    'Orbital Horizon',
    'MOVIE',
    2025,
    libMovies,
    0,
    'An orbital telemetry engineer aboard a deep-space relay around Saturn intercepts a repeating signal from an abandoned expedition.',
    ['Science Fiction', 'Drama'],
    orbitalPoster,
    orbitalBackdrop,
    {
      ru: {
        title: 'Орбитальный горизонт',
        overview:
          'Инженер орбитальной телеметрии на станции дальней связи у Сатурна перехватывает повторяющийся сигнал пропавшей экспедиции.',
      },
      uk: {
        title: 'Орбітальний горизонт',
        overview:
          'Інженер орбітальної телеметрії на ретрансляторі біля Сатурна перехоплює повторюваний сигнал зниклої експедиції.',
      },
    },
  );
  seedItem(
    'The Clockwork Fox',
    'MOVIE',
    2024,
    libCartoons,
    1,
    'A resourceful aviator fox sets out through lantern-lit northern pine forests to recover a missing observatory chronometer.',
    ['Animation', 'Adventure', 'Family'],
    foxPoster,
    orbitalBackdrop,
    {
      ru: {
        title: 'Заводной лис',
        overview:
          'Находчивый лис-авиатор отправляется через освещённые фонарями северные сосновые леса на поиски пропавшего хронометра обсерватории.',
      },
      uk: {
        title: 'Механічний лис',
        overview:
          'Винахідливий лис-авіатор вирушає крізь освітлені ліхтарями північні соснові ліси, щоб повернути зниклий хронометр обсерваторії.',
      },
    },
  );
  seedItem(
    'Northern Station',
    'SERIES',
    2025,
    libSeries,
    0,
    'Researchers at an isolated polar station uncover an atmospheric anomaly beneath the aurora that disrupts local radio and navigation.',
    ['Mystery', 'Drama', 'Sci-Fi'],
    stationPoster,
    orbitalBackdrop,
    {
      ru: {
        title: 'Северная станция',
        overview:
          'Исследователи на изолированной полярной станции обнаруживают под полярным сиянием атмосферную аномалию, нарушающую радиосвязь и навигацию.',
      },
      uk: {
        title: 'Північна станція',
        overview:
          'Дослідники на ізольованій полярній станції виявляють під полярним сяйвом атмосферну аномалію, яка порушує радіозвʼязок і навігацію.',
      },
    },
  );

  const scanJobId = jobs.startLibraryScan();
  return {
    libraryIds: [libMovies, libCartoons, libSeries],
    scanJobId,
  };
}
