import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';
import { v4 as uuidv4 } from 'uuid';
import type { DatabaseSync } from 'node:sqlite';
import { AppError, type ClientCapabilityProfile, type PlaybackMode, type PreferenceScope } from '../types.ts';
import type { ConfigManager } from '../config.ts';
import { logger } from '../logger.ts';
import type { DatabaseManager } from '../storage/db.ts';
import type { JobManager } from '../modules/jobs/jobManager.ts';
import type { FfmpegManager } from '../modules/transcoding/ffmpegManager.ts';
import {
  normalizeMetaLang,
  type SupportedMetaLang,
  type TmdbProvider,
} from '../modules/metadata/tmdbProvider.ts';
import {
  DEFAULT_ANDROID_TV_CAPABILITY,
  DEFAULT_BROWSER_CAPABILITY,
  decidePlaybackPlan,
  optimizationReasons,
} from '../modules/playback/playbackDecision.ts';
import { resolveTracksForMedia, type TrackPreferenceInput } from '../modules/tracks/trackMatcher.ts';
import { normalizePathForCompare } from '../modules/scanner/filenameParser.ts';
import { runFfprobe } from '../modules/media_analysis/ffprobe.ts';
import { createSampleLibraryAndScan } from '../modules/sample/sampleGenerator.ts';
import { ArtworkResizer, snapArtworkWidth } from '../modules/artwork/artworkResizer.ts';
import { LibraryEnricher, type MetadataRefreshMode } from '../modules/metadata/libraryEnricher.ts';
import type { ArtworkMaintenance } from '../modules/artwork/artworkMaintenance.ts';
import { MissingItemsCleanup } from '../modules/library/missingItemsCleanup.ts';

export interface ApiDependencies {
  configManager: ConfigManager;
  dbManager: DatabaseManager;
  jobManager: JobManager;
  ffmpegManager: FfmpegManager;
  tmdbProvider: TmdbProvider;
  /** Shared with background artwork maintenance; one is made here when not given (tests). */
  artworkResizer?: ArtworkResizer;
  /** Shared with the metadata refresh job; one is made here when not given (tests). */
  libraryEnricher?: LibraryEnricher;
  /** Removes artwork of catalog items cleaned up by the admin; without it that artwork waits for the daily cleanup. */
  artworkMaintenance?: ArtworkMaintenance;
}

const MIME_BY_EXT: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm',
  '.avi': 'video/x-msvideo',
  '.ts': 'video/mp2t',
  '.m3u8': 'application/vnd.apple.mpegurl',
};

function asyncHandler(fn: (req: Request, res: Response, next: NextFunction) => Promise<void> | void) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function paramStr(v: string | string[] | undefined): string {
  return Array.isArray(v) ? v[0] || '' : v || '';
}

function getAllTrackPreferences(db: DatabaseSync): TrackPreferenceInput[] {
  const rows = db.prepare('SELECT * FROM track_preferences').all() as any[];
  return rows.map((r) => ({
    scopeType: r.scope_type,
    scopeId: r.scope_id || '',
    streamType: r.stream_type,
    preferredLanguages: JSON.parse(r.preferred_languages_json || '[]'),
    preferSdh: r.prefer_sdh === 1,
    preferForced: r.prefer_forced === 1,
    preferredChannels: r.preferred_channels ?? null,
    preferredTitlePattern: r.preferred_title_pattern ?? null,
    preferredTrackOrdinal: r.preferred_track_ordinal ?? null,
  }));
}

export function createApiRouter(deps: ApiDependencies): express.Router {
  const router = express.Router();
  const { configManager, dbManager, jobManager, ffmpegManager, tmdbProvider } = deps;
  const db = dbManager.db;
  const artworkResizer =
    deps.artworkResizer ??
    new ArtworkResizer(
      () => configManager.getConfig().ffmpegPath,
      path.join(configManager.getPaths().cacheDir, 'artwork', 'resized'),
    );
  const libraryEnricher =
    deps.libraryEnricher ?? new LibraryEnricher(db, tmdbProvider, () => configManager.getConfig().uiLanguage);

  const missingItemsCleanup = new MissingItemsCleanup(
    db,
    configManager.getPaths().metadataCacheDir,
    deps.artworkMaintenance ?? null,
  );

  // Optional Admin PIN guard when configured
  const requireAdmin = (req: Request, _res: Response, next: NextFunction) => {
    const pin = configManager.getConfig().adminPin;
    if (pin && pin.trim().length > 0) {
      const provided = req.header('x-admin-pin') || '';
      if (provided !== pin) {
        throw new AppError('FORBIDDEN', 'Valid admin PIN required.', 403);
      }
    }
    next();
  };

  // ==================== Server & Discovery ====================
  router.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      ready: true,
      apiVersion: '1.0',
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/server/info', (_req, res) => {
    const cfg = configManager.getConfig();
    const counts = db
      .prepare(
        `SELECT
          (SELECT COUNT(*) FROM libraries) as libraries,
          (SELECT COUNT(*) FROM media_items WHERE type = 'MOVIE' AND is_animation = 0) as movies,
          (SELECT COUNT(*) FROM media_items WHERE type = 'SERIES' AND is_animation = 0) as series,
          (SELECT COUNT(*) FROM media_items WHERE is_animation = 1) as cartoons,
          (SELECT COUNT(*) FROM media_files) as files,
          (SELECT COUNT(*) FROM client_devices) as clients`,
      )
      .get() as Record<string, number>;

    res.json({
      serverName: cfg.serverName,
      version: '1.0.0',
      apiVersion: '1.0',
      host: cfg.host,
      port: cfg.port,
      activeTranscodes: ffmpegManager.getActiveTranscodeCount(),
      maxLiveTranscodes: cfg.maxLiveTranscodes,
      tmdbConfigured: tmdbProvider.isConfigured(),
      uiLanguage: cfg.uiLanguage || 'en',
      supportedLocales: ['en', 'ru', 'uk'],
      counts,
    });
  });

  // ==================== Client Registration ====================
  router.get('/clients', (_req, res) => {
    const clients = db.prepare('SELECT * FROM client_devices ORDER BY last_seen_at DESC').all() as any[];
    res.json({
      clients: clients.map((c) => ({
        ...c,
        capabilityProfile: JSON.parse(c.capability_profile_json || '{}'),
      })),
    });
  });

  router.post('/clients/register', (req, res) => {
    const { installationId, friendlyName, clientType, appVersion, capabilityProfile } = req.body || {};
    if (!installationId || typeof installationId !== 'string') {
      throw new AppError('VALIDATION_ERROR', 'installationId is required.');
    }

    const now = new Date().toISOString();
    const defaultCap =
      clientType === 'ANDROID_TV' ? DEFAULT_ANDROID_TV_CAPABILITY : DEFAULT_BROWSER_CAPABILITY;
    const capJson = JSON.stringify(capabilityProfile || defaultCap);

    const existing = db
      .prepare('SELECT * FROM client_devices WHERE installation_id = ?')
      .get(installationId) as any;

    if (existing) {
      db.prepare(
        `UPDATE client_devices
         SET friendly_name = COALESCE(?, friendly_name),
             client_type = COALESCE(?, client_type),
             app_version = COALESCE(?, app_version),
             capability_profile_json = COALESCE(?, capability_profile_json),
             last_seen_at = ?
         WHERE id = ?`,
      ).run(
        friendlyName || null,
        clientType || null,
        appVersion || null,
        capabilityProfile ? capJson : null,
        now,
        existing.id,
      );
      const updated = db.prepare('SELECT * FROM client_devices WHERE id = ?').get(existing.id) as any;
      res.json({
        client: {
          ...updated,
          capabilityProfile: JSON.parse(updated.capability_profile_json || '{}'),
        },
      });
      return;
    }

    const id = uuidv4();
    db.prepare(
      `INSERT INTO client_devices (id, installation_id, friendly_name, client_type, app_version, capability_profile_json, last_seen_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      installationId,
      friendlyName || 'TV Client',
      clientType || 'WEB_TV',
      appVersion || '1.0.0',
      capJson,
      now,
      now,
    );

    const created = db.prepare('SELECT * FROM client_devices WHERE id = ?').get(id) as any;
    res.status(201).json({
      client: {
        ...created,
        capabilityProfile: JSON.parse(created.capability_profile_json || '{}'),
      },
    });
  });

  router.patch('/clients/:clientId', (req, res) => {
    const clientId = paramStr(req.params.clientId);
    const existing = db.prepare('SELECT * FROM client_devices WHERE id = ?').get(clientId) as any;
    if (!existing) throw new AppError('NOT_FOUND', 'Client device not found.', 404);

    const { friendlyName, capabilityProfile } = req.body || {};
    db.prepare(
      `UPDATE client_devices
       SET friendly_name = COALESCE(?, friendly_name),
           capability_profile_json = COALESCE(?, capability_profile_json),
           last_seen_at = ?
       WHERE id = ?`,
    ).run(
      friendlyName || null,
      capabilityProfile ? JSON.stringify(capabilityProfile) : null,
      new Date().toISOString(),
      clientId,
    );

    const updated = db.prepare('SELECT * FROM client_devices WHERE id = ?').get(clientId) as any;
    res.json({
      client: {
        ...updated,
        capabilityProfile: JSON.parse(updated.capability_profile_json || '{}'),
      },
    });
  });

  // ==================== Libraries & Roots ====================
  router.get('/libraries', (_req, res) => {
    const libs = db.prepare('SELECT * FROM libraries ORDER BY created_at ASC').all() as any[];
    const roots = db.prepare('SELECT * FROM library_roots ORDER BY created_at ASC').all() as any[];

    res.json({
      libraries: libs.map((lib) => ({
        ...lib,
        is_enabled: lib.is_enabled === 1,
        roots: roots
          .filter((r) => r.library_id === lib.id)
          .map((r) => ({
            ...r,
            is_enabled: r.is_enabled === 1,
            excludePatterns: JSON.parse(r.exclude_patterns_json || '[]'),
            existsOnDisk: fs.existsSync(r.path),
          })),
      })),
    });
  });

  router.get('/libraries/:libraryId', (req, res) => {
    const lib = db.prepare('SELECT * FROM libraries WHERE id = ?').get(paramStr(req.params.libraryId)) as any;
    if (!lib) throw new AppError('NOT_FOUND', 'Library not found.', 404);
    const roots = db.prepare('SELECT * FROM library_roots WHERE library_id = ?').all(lib.id) as any[];
    res.json({
      library: {
        ...lib,
        is_enabled: lib.is_enabled === 1,
        roots: roots.map((r) => ({
          ...r,
          is_enabled: r.is_enabled === 1,
          excludePatterns: JSON.parse(r.exclude_patterns_json || '[]'),
          existsOnDisk: fs.existsSync(r.path),
        })),
      },
    });
  });

  router.post('/admin/libraries', requireAdmin, (req, res) => {
    const { name, description } = req.body || {};
    if (!name || typeof name !== 'string' || !name.trim()) {
      throw new AppError('VALIDATION_ERROR', 'Library name is required.');
    }
    const id = uuidv4();
    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO libraries (id, name, description, is_enabled, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)',
    ).run(id, name.trim(), String(description || ''), now, now);
    res.status(201).json({ library: db.prepare('SELECT * FROM libraries WHERE id = ?').get(id) });
  });

  router.patch('/admin/libraries/:libraryId', requireAdmin, (req, res) => {
    const libraryId = paramStr(req.params.libraryId);
    const lib = db.prepare('SELECT * FROM libraries WHERE id = ?').get(libraryId) as any;
    if (!lib) throw new AppError('NOT_FOUND', 'Library not found.', 404);
    const { name, description, isEnabled } = req.body || {};
    db.prepare(
      `UPDATE libraries SET name = COALESCE(?, name), description = COALESCE(?, description), is_enabled = COALESCE(?, is_enabled), updated_at = ? WHERE id = ?`,
    ).run(
      name ? String(name).trim() : null,
      description !== undefined ? String(description) : null,
      isEnabled !== undefined ? (isEnabled ? 1 : 0) : null,
      new Date().toISOString(),
      libraryId,
    );
    res.json({ library: db.prepare('SELECT * FROM libraries WHERE id = ?').get(libraryId) });
  });

  router.delete('/admin/libraries/:libraryId', requireAdmin, (req, res) => {
    const info = db.prepare('DELETE FROM libraries WHERE id = ?').run(paramStr(req.params.libraryId));
    if (info.changes === 0) throw new AppError('NOT_FOUND', 'Library not found.', 404);
    // Deleting library configuration never touches source media files
    res.json({ deleted: true, sourceFilesUntouched: true });
  });

  router.post('/admin/libraries/:libraryId/roots', requireAdmin, (req, res) => {
    const libraryId = paramStr(req.params.libraryId);
    const lib = db.prepare('SELECT * FROM libraries WHERE id = ?').get(libraryId) as any;
    if (!lib) throw new AppError('NOT_FOUND', 'Library not found.', 404);

    const { path: rootPath, contentHint = 'AUTO', maxDepth = 6, excludePatterns = [] } = req.body || {};
    if (!rootPath || typeof rootPath !== 'string' || !rootPath.trim()) {
      throw new AppError('VALIDATION_ERROR', 'Root folder path is required.');
    }

    const cleanPath = rootPath.trim();
    if (!fs.existsSync(cleanPath)) {
      throw new AppError('PATH_NOT_FOUND', `Folder path does not exist: ${cleanPath}`, 400);
    }
    const stat = fs.statSync(cleanPath);
    if (!stat.isDirectory()) {
      throw new AppError('VALIDATION_ERROR', 'Root path must be a directory.', 400);
    }

    const id = uuidv4();
    const now = new Date().toISOString();
    const norm = normalizePathForCompare(cleanPath);

    db.prepare(
      `INSERT INTO library_roots (id, library_id, path, normalized_path, content_hint, max_depth, exclude_patterns_json, is_enabled, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    ).run(
      id,
      libraryId,
      cleanPath,
      norm,
      contentHint,
      Math.max(1, Math.min(20, Number(maxDepth) || 6)),
      JSON.stringify(Array.isArray(excludePatterns) ? excludePatterns : []),
      now,
    );

    res.status(201).json({ root: db.prepare('SELECT * FROM library_roots WHERE id = ?').get(id) });
  });

  router.patch('/admin/roots/:rootId', requireAdmin, (req, res) => {
    const rootId = paramStr(req.params.rootId);
    const root = db.prepare('SELECT * FROM library_roots WHERE id = ?').get(rootId) as any;
    if (!root) throw new AppError('NOT_FOUND', 'Root not found.', 404);
    const { contentHint, maxDepth, excludePatterns, isEnabled } = req.body || {};
    db.prepare(
      `UPDATE library_roots
       SET content_hint = COALESCE(?, content_hint),
           max_depth = COALESCE(?, max_depth),
           exclude_patterns_json = COALESCE(?, exclude_patterns_json),
           is_enabled = COALESCE(?, is_enabled)
       WHERE id = ?`,
    ).run(
      contentHint || null,
      maxDepth !== undefined ? Number(maxDepth) : null,
      excludePatterns !== undefined ? JSON.stringify(excludePatterns) : null,
      isEnabled !== undefined ? (isEnabled ? 1 : 0) : null,
      rootId,
    );
    res.json({ root: db.prepare('SELECT * FROM library_roots WHERE id = ?').get(rootId) });
  });

  router.delete('/admin/roots/:rootId', requireAdmin, (req, res) => {
    const info = db.prepare('DELETE FROM library_roots WHERE id = ?').run(paramStr(req.params.rootId));
    if (info.changes === 0) throw new AppError('NOT_FOUND', 'Root not found.', 404);
    res.json({ deleted: true, sourceFilesUntouched: true });
  });

  // ==================== Scans & Background Jobs ====================
  router.post('/admin/scans', requireAdmin, (req, res) => {
    const { libraryId, rootId } = req.body || {};
    const jobId = jobManager.startLibraryScan(libraryId, rootId);
    res.status(202).json({ jobId, status: 'QUEUED' });
  });

  // Fill in (mode "missing") or refresh (mode "all") TMDB metadata and artwork for the whole library,
  // so clients find everything cached on first open
  router.post('/admin/metadata/refresh', requireAdmin, (req, res) => {
    if (!tmdbProvider.isConfigured()) {
      throw new AppError('METADATA_PROVIDER_ERROR', 'TMDB API key is not configured.', 400);
    }
    const body = req.body || {};
    const rawMode = String(body.mode || 'missing').toUpperCase();
    if (rawMode !== 'MISSING' && rawMode !== 'ALL') {
      throw new AppError('VALIDATION_ERROR', 'mode must be "missing" or "all".', 400);
    }
    const langs = Array.isArray(body.langs)
      ? [...new Set(body.langs.map((l: unknown) => normalizeMetaLang(String(l))))] as SupportedMetaLang[]
      : undefined;
    const jobId = jobManager.startMetadataRefresh(libraryEnricher, rawMode as MetadataRefreshMode, langs);
    res.status(202).json({ jobId, status: 'QUEUED' });
  });

  router.get('/admin/jobs', (req, res) => {
    const typeFilter = req.query.type ? String(req.query.type) : null;
    const jobs = typeFilter
      ? (db.prepare('SELECT * FROM background_jobs WHERE job_type = ? ORDER BY created_at DESC LIMIT 50').all(typeFilter) as any[])
      : (db.prepare('SELECT * FROM background_jobs ORDER BY created_at DESC LIMIT 50').all() as any[]);
    res.json({
      jobs: jobs.map((j) => ({
        ...j,
        parameters: JSON.parse(j.parameters_json || '{}'),
        result: JSON.parse(j.result_json || '{}'),
      })),
    });
  });

  router.get('/admin/jobs/:jobId', (req, res) => {
    const job = db.prepare('SELECT * FROM background_jobs WHERE id = ?').get(paramStr(req.params.jobId)) as any;
    if (!job) throw new AppError('NOT_FOUND', 'Job not found.', 404);
    res.json({
      job: {
        ...job,
        parameters: JSON.parse(job.parameters_json || '{}'),
        result: JSON.parse(job.result_json || '{}'),
      },
    });
  });

  router.post('/admin/jobs/:jobId/cancel', requireAdmin, (req, res) => {
    const ok = jobManager.cancelJob(paramStr(req.params.jobId));
    if (!ok) throw new AppError('JOB_CONFLICT', 'Job cannot be cancelled or was not found.', 400);
    res.json({ cancelled: true });
  });

  // ==================== Sample Media Generator ====================
  router.post(
    '/admin/sample-library',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const result = await createSampleLibraryAndScan(
        db,
        configManager.getConfig(),
        configManager.getPaths(),
        jobManager,
      );
      res.status(201).json(result);
    }),
  );

  const getRequestLang = (req: Request): SupportedMetaLang =>
    normalizeMetaLang(req.query.lang ? String(req.query.lang) : configManager.getConfig().uiLanguage);

  const mapCastForResponse = (castJson: string | null | undefined) => {
    try {
      const parsed = JSON.parse(castJson || '[]') as Array<{
        tmdbPersonId?: number;
        name: string;
        character?: string | null;
        profileAssetId?: string | null;
      }>;
      return parsed
        .filter((c) => c && c.name)
        .map((c, idx) => ({
          id: String(c.tmdbPersonId || idx),
          name: c.name,
          character: c.character || null,
          profileUrl: c.profileAssetId ? `/api/v1/artwork/${c.profileAssetId}` : null,
        }));
    } catch {
      return [];
    }
  };

  const ensureLocalizedItemAndCast = async (item: any, lang: SupportedMetaLang) => {
    const { item: workingItem, loc } = await libraryEnricher.ensureItem(item, lang);
    return {
      item: workingItem,
      loc,
      cast: mapCastForResponse(loc?.cast_json),
    };
  };

  /** Episode row as clients get it: name and description in [lang] when TMDB has them, and its still. */
  const localizeEpisode = <T extends { id: string; title: string; overview?: string; still_asset_id?: string | null }>(
    ep: T,
    lang: SupportedMetaLang,
  ) => {
    const loc = db
      .prepare('SELECT title, overview FROM episode_localizations WHERE episode_id = ? AND lang = ?')
      .get(ep.id, lang) as { title: string; overview: string } | undefined;
    return {
      ...ep,
      title: loc?.title?.trim() ? loc.title : ep.title,
      overview: loc?.overview?.trim() ? loc.overview : ep.overview || '',
      stillUrl: ep.still_asset_id ? `/api/v1/artwork/${ep.still_asset_id}` : null,
    };
  };

  // ==================== Catalog (Movies, Series, Cartoons, Search) ====================
  /** Optional ?clientId= so catalog responses can carry that client's watch progress. */
  const getRequestClientId = (req: Request): string | undefined => {
    const raw = req.query.clientId;
    return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
  };

  /**
   * Watch progress of one item for one client: resume position for movies,
   * watched/total episode counts for series. Null when no client is given.
   */
  const buildItemProgress = (item: any, clientId?: string) => {
    if (!clientId) return null;
    if (item.type === 'SERIES') {
      const totals = db
        .prepare(
          `SELECT COUNT(DISTINCT e.id) AS total
           FROM episodes e
           JOIN media_files mf ON mf.episode_id = e.id AND mf.availability = 'AVAILABLE'
           WHERE e.series_id = ?`,
        )
        .get(item.id) as { total: number } | undefined;
      const watched = db
        .prepare(
          `SELECT COUNT(*) AS watched FROM playback_progress
           WHERE client_device_id = ? AND media_item_id = ? AND episode_key != '' AND is_completed = 1`,
        )
        .get(clientId, item.id) as { watched: number } | undefined;
      return {
        positionMs: 0,
        durationMs: 0,
        isCompleted: false,
        watchedEpisodes: watched?.watched || 0,
        totalEpisodes: totals?.total || 0,
      };
    }
    const row = db
      .prepare(
        `SELECT position_ms, duration_ms, is_completed FROM playback_progress
         WHERE client_device_id = ? AND media_item_id = ? AND episode_key = ''`,
      )
      .get(clientId, item.id) as { position_ms: number; duration_ms: number; is_completed: number } | undefined;
    return {
      positionMs: row?.position_ms || 0,
      durationMs: row?.duration_ms || 0,
      isCompleted: row?.is_completed === 1,
      watchedEpisodes: 0,
      totalEpisodes: 0,
    };
  };

  const enrichItemRow = (
    item: any,
    lang?: SupportedMetaLang,
    preloadedLoc?: { title?: string; overview?: string } | null,
    clientId?: string,
  ) => {
    const fileStats = db
      .prepare(
        `SELECT COUNT(*) as file_count,
                SUM(CASE WHEN availability = 'AVAILABLE' THEN 1 ELSE 0 END) as available_count,
                SUM(CASE WHEN file_kind = 'OPTIMIZED' THEN 1 ELSE 0 END) as optimized_count
         FROM media_files WHERE media_item_id = ?`,
      )
      .get(item.id) as { file_count: number; available_count: number; optimized_count: number };

    const loc =
      preloadedLoc !== undefined
        ? preloadedLoc
        : lang
          ? (db
              .prepare('SELECT title, overview FROM media_item_localizations WHERE media_item_id = ? AND lang = ?')
              .get(item.id, lang) as { title?: string; overview?: string } | undefined)
          : null;

    return {
      ...item,
      title: loc?.title?.trim() ? loc.title : item.title,
      overview: loc?.overview?.trim() ? loc.overview : item.overview,
      is_animation: item.is_animation === 1,
      manual_lock: item.manual_lock === 1,
      genres: JSON.parse(item.genres_json || '[]'),
      posterUrl: item.poster_asset_id ? `/api/v1/artwork/${item.poster_asset_id}` : null,
      backdropUrl: item.backdrop_asset_id ? `/api/v1/artwork/${item.backdrop_asset_id}` : null,
      fileCount: fileStats?.file_count || 0,
      availableFileCount: fileStats?.available_count || 0,
      optimizedFileCount: fileStats?.optimized_count || 0,
      progress: buildItemProgress(item, clientId),
    };
  };

  /**
   * SQL condition (on media_items aliased `mi`) that keeps only items with at least one file still on disk.
   * Items whose files were all deleted stay in the database with their metadata and watch history, and come
   * back as soon as a scan finds the files again. A temporarily unreachable library root (UNAVAILABLE) does
   * not hide anything. `?includeMissing=1` (admin) lists everything.
   */
  const presentItemsFilter = (req: Request): string =>
    req.query.includeMissing === '1' || req.query.includeMissing === 'true'
      ? '1 = 1'
      : `EXISTS (SELECT 1 FROM media_files pf WHERE pf.media_item_id = mi.id AND pf.availability <> 'MISSING')`;

  /** Same rule for episodes (aliased `e`): an episode whose files were all deleted is not listed. */
  const PRESENT_EPISODE_SQL = `EXISTS (SELECT 1 FROM media_files pf WHERE pf.episode_id = e.id AND pf.availability <> 'MISSING')`;
  /** Seasons (aliased `s`) with at least one listed episode. */
  const PRESENT_SEASON_SQL = `EXISTS (SELECT 1 FROM episodes e WHERE e.season_id = s.id AND ${PRESENT_EPISODE_SQL})`;
  const listPresentSeasons = (seriesId: string): any[] =>
    db
      .prepare(`SELECT s.* FROM seasons s WHERE s.series_id = ? AND ${PRESENT_SEASON_SQL} ORDER BY s.season_number ASC`)
      .all(seriesId) as any[];

  // Cartoons have their own section: Movies and Series leave out animated films and series.
  router.get('/catalog/movies', (req, res) => {
    const lang = getRequestLang(req);
    const limit = Math.min(100, Number(req.query.limit) || 50);
    const offset = Math.max(0, Number(req.query.offset) || 0);
    const rows = db
      .prepare(
        `SELECT mi.* FROM media_items mi WHERE mi.type = 'MOVIE' AND mi.is_animation = 0 AND ${presentItemsFilter(req)}
         ORDER BY mi.title ASC, mi.id ASC LIMIT ? OFFSET ?`,
      )
      .all(limit, offset) as any[];
    res.json({ items: rows.map((r) => enrichItemRow(r, lang, undefined, getRequestClientId(req))) });
  });

  router.get('/catalog/series', (req, res) => {
    const lang = getRequestLang(req);
    const limit = Math.min(100, Number(req.query.limit) || 50);
    const offset = Math.max(0, Number(req.query.offset) || 0);
    const rows = db
      .prepare(
        `SELECT mi.* FROM media_items mi WHERE mi.type = 'SERIES' AND mi.is_animation = 0 AND ${presentItemsFilter(req)}
         ORDER BY mi.title ASC, mi.id ASC LIMIT ? OFFSET ?`,
      )
      .all(limit, offset) as any[];
    res.json({ items: rows.map((r) => enrichItemRow(r, lang, undefined, getRequestClientId(req))) });
  });

  // Recently added items (newest first) for the TV home screen
  router.get('/catalog/recent', (req, res) => {
    const lang = getRequestLang(req);
    const limit = Math.min(100, Number(req.query.limit) || 30);
    const rows = db
      .prepare(`SELECT mi.* FROM media_items mi WHERE ${presentItemsFilter(req)} ORDER BY mi.created_at DESC LIMIT ?`)
      .all(limit) as any[];
    res.json({ items: rows.map((r) => enrichItemRow(r, lang, undefined, getRequestClientId(req))) });
  });

  router.get('/catalog/cartoons', (req, res) => {
    const lang = getRequestLang(req);
    const limit = Math.min(100, Number(req.query.limit) || 50);
    const offset = Math.max(0, Number(req.query.offset) || 0);
    // APP-003: Cartoons aggregates animation content across libraries
    const rows = db
      .prepare(
        `SELECT mi.* FROM media_items mi WHERE mi.is_animation = 1 AND ${presentItemsFilter(req)}
         ORDER BY mi.title ASC, mi.id ASC LIMIT ? OFFSET ?`,
      )
      .all(limit, offset) as any[];
    res.json({ items: rows.map((r) => enrichItemRow(r, lang, undefined, getRequestClientId(req))) });
  });

  router.get('/search', (req, res) => {
    const lang = getRequestLang(req);
    const q = String(req.query.q || '').trim();
    if (!q) {
      res.json({ items: [] });
      return;
    }
    const pattern = `%${q}%`;
    const rows = db
      .prepare(
        `SELECT DISTINCT mi.*
         FROM media_items mi
         LEFT JOIN media_item_localizations mil ON mil.media_item_id = mi.id
         WHERE (mi.title LIKE ? OR mi.original_title LIKE ? OR mi.overview LIKE ?
            OR mil.title LIKE ? OR mil.overview LIKE ?)
           AND ${presentItemsFilter(req)}
         ORDER BY mi.title ASC LIMIT 50`,
      )
      .all(pattern, pattern, pattern, pattern, pattern) as any[];
    res.json({ items: rows.map((r) => enrichItemRow(r, lang, undefined, getRequestClientId(req))) });
  });

  const attachFileDetails = (f: any) => {
    const streams = db
      .prepare('SELECT * FROM media_streams WHERE media_file_id = ? ORDER BY stream_index ASC')
      .all(f.id) as any[];
    const sidecars = db
      .prepare('SELECT * FROM subtitle_sidecars WHERE media_file_id = ? ORDER BY file_name ASC')
      .all(f.id) as any[];
    return {
      ...f,
      technicalInfo: JSON.parse(f.technical_info_json || '{}'),
      streams,
      sidecars,
    };
  };

  router.get(
    '/media-items/:mediaItemId',
    asyncHandler(async (req, res) => {
      const lang = getRequestLang(req);
      const rawItem = db.prepare('SELECT * FROM media_items WHERE id = ?').get(paramStr(req.params.mediaItemId)) as any;
      if (!rawItem) throw new AppError('NOT_FOUND', 'Media item not found.', 404);

      const { item, loc, cast } = await ensureLocalizedItemAndCast(rawItem, lang);

      const files = db
        .prepare('SELECT * FROM media_files WHERE media_item_id = ? ORDER BY file_kind ASC, created_at ASC')
        .all(item.id) as any[];
      const seasons = listPresentSeasons(item.id);

      res.json({
        item: enrichItemRow(item, lang, loc || null, getRequestClientId(req)),
        files: files.map(attachFileDetails),
        seasons,
        cast,
      });
    }),
  );

  router.get('/series/:seriesId/seasons', (req, res) => {
    res.json({ seasons: listPresentSeasons(paramStr(req.params.seriesId)) });
  });

  router.get('/seasons/:seasonId/episodes', (req, res) => {
    const clientId = req.query.clientId ? String(req.query.clientId) : null;
    const lang = getRequestLang(req);
    const episodes = db
      .prepare(`SELECT e.* FROM episodes e WHERE e.season_id = ? AND ${PRESENT_EPISODE_SQL} ORDER BY e.episode_number ASC`)
      .all(paramStr(req.params.seasonId)) as any[];

    const enriched = episodes.map((ep) => {
      const files = db
        .prepare('SELECT * FROM media_files WHERE episode_id = ? ORDER BY file_kind ASC, created_at ASC')
        .all(ep.id) as any[];
      const progress = clientId
        ? (db
            .prepare('SELECT * FROM playback_progress WHERE client_device_id = ? AND episode_id = ?')
            .get(clientId, ep.id) as any)
        : null;
      return {
        ...localizeEpisode(ep, lang),
        files: files.map(attachFileDetails),
        progress: progress || null,
      };
    });

    res.json({ episodes: enriched });
  });

  // ==================== Artwork ====================
  // ?w=<px> serves a cached downscaled copy (snapped to a fixed set of widths);
  // without it, or when resizing fails, the original file is sent.
  router.get('/artwork/:assetId', asyncHandler(async (req, res) => {
    const assetId = paramStr(req.params.assetId);
    const asset = db
      .prepare('SELECT local_path FROM artwork_assets WHERE id = ?')
      .get(assetId) as { local_path: string } | undefined;
    if (!asset || !fs.existsSync(asset.local_path)) {
      throw new AppError('NOT_FOUND', 'Artwork asset not found.', 404);
    }
    let filePath = path.resolve(asset.local_path);
    const width = req.query.w !== undefined ? snapArtworkWidth(Number(req.query.w)) : null;
    if (width !== null) {
      filePath = (await artworkResizer.getResized(assetId, filePath, width)) ?? filePath;
    }
    res.setHeader('Cache-Control', 'public, max-age=604800');
    res.sendFile(filePath);
  }));

  // ==================== Admin Media & Metadata Management ====================
  router.get('/admin/media-files', (req, res) => {
    const filter = req.query.q ? String(req.query.q).trim() : '';
    const rows = filter
      ? (db
          .prepare(
            `SELECT mf.*, mi.title as media_title, mi.type as media_type
             FROM media_files mf
             LEFT JOIN media_items mi ON mi.id = mf.media_item_id
             WHERE mf.file_name LIKE ? OR mf.file_path LIKE ? OR mi.title LIKE ?
             ORDER BY mf.updated_at DESC LIMIT 100`,
          )
          .all(`%${filter}%`, `%${filter}%`, `%${filter}%`) as any[])
      : (db
          .prepare(
            `SELECT mf.*, mi.title as media_title, mi.type as media_type
             FROM media_files mf
             LEFT JOIN media_items mi ON mi.id = mf.media_item_id
             ORDER BY mf.updated_at DESC LIMIT 100`,
          )
          .all() as any[]);
    res.json({ files: rows.map(attachFileDetails) });
  });

  router.get('/admin/media-files/:fileId', (req, res) => {
    const file = db.prepare('SELECT * FROM media_files WHERE id = ?').get(paramStr(req.params.fileId)) as any;
    if (!file) throw new AppError('NOT_FOUND', 'Media file not found.', 404);
    res.json({ file: attachFileDetails(file) });
  });

  router.post(
    '/admin/media-files/:fileId/reanalyze',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const file = db.prepare('SELECT * FROM media_files WHERE id = ?').get(paramStr(req.params.fileId)) as any;
      if (!file) throw new AppError('NOT_FOUND', 'Media file not found.', 404);
      if (!fs.existsSync(file.file_path)) {
        throw new AppError('PATH_NOT_FOUND', 'Source file not accessible on disk.', 404);
      }

      const probed = await runFfprobe(configManager.getConfig().ffprobePath, file.file_path);
      const stat = fs.statSync(file.file_path);
      const now = new Date().toISOString();

      db.prepare(
        `UPDATE media_files
         SET file_size = ?, modified_at = ?, duration_seconds = ?, container = ?,
             availability = 'AVAILABLE', analysis_version = analysis_version + 1,
             analysis_error = NULL, technical_info_json = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        stat.size,
        stat.mtime.toISOString(),
        probed.durationSeconds,
        probed.container,
        JSON.stringify(probed.rawFormat),
        now,
        file.id,
      );

      db.prepare('DELETE FROM media_streams WHERE media_file_id = ?').run(file.id);
      const stmt = db.prepare(`
        INSERT INTO media_streams (
          id, media_file_id, stream_index, stream_type, codec, profile, language, title,
          channels, sample_rate, bit_rate, width, height, frame_rate, pixel_format, bit_depth,
          color_transfer, is_hdr, disposition_json, is_text_subtitle, is_bitmap_subtitle,
          is_sdh, is_commentary, is_default, is_forced
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const s of probed.streams) {
        stmt.run(
          uuidv4(),
          file.id,
          s.streamIndex,
          s.streamType,
          s.codec,
          s.profile,
          s.language,
          s.title,
          s.channels,
          s.sampleRate,
          s.bitRate,
          s.width,
          s.height,
          s.frameRate,
          s.pixelFormat,
          s.bitDepth,
          s.colorTransfer,
          s.isHdr ? 1 : 0,
          JSON.stringify(s.disposition),
          s.isTextSubtitle ? 1 : 0,
          s.isBitmapSubtitle ? 1 : 0,
          s.isSdh ? 1 : 0,
          s.isCommentary ? 1 : 0,
          s.isDefault ? 1 : 0,
          s.isForced ? 1 : 0,
        );
      }

      const updated = db.prepare('SELECT * FROM media_files WHERE id = ?').get(file.id) as any;
      res.json({ file: attachFileDetails(updated) });
    }),
  );

  router.get(
    '/admin/metadata/search',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const q = String(req.query.q || '').trim();
      // Movies and series both, unless the caller asks for one: cartoons and mini-series are
      // often scanned as the other type.
      const type = req.query.type === 'SERIES' ? 'SERIES' : req.query.type === 'MOVIE' ? 'MOVIE' : 'ANY';
      const year = req.query.year ? Number(req.query.year) : null;
      const lang = getRequestLang(req);
      if (!q) throw new AppError('VALIDATION_ERROR', 'Query q is required.');
      const results = await tmdbProvider.search(q, type, year, lang);
      if (results.length === 0 && tmdbProvider.lastAuthError) {
        throw new AppError('METADATA_PROVIDER_ERROR', tmdbProvider.lastAuthError, 502);
      }
      res.json({ configured: tmdbProvider.isConfigured(), results });
    }),
  );

  router.post(
    '/admin/media-items/:mediaItemId/rematch',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const mediaItemId = paramStr(req.params.mediaItemId);
      const item = db.prepare('SELECT * FROM media_items WHERE id = ?').get(mediaItemId) as any;
      if (!item) throw new AppError('NOT_FOUND', 'Media item not found.', 404);
      const { tmdbId, type, lang: rawLang } = req.body || {};
      if (!tmdbId) throw new AppError('VALIDATION_ERROR', 'tmdbId is required.');

      const lang = normalizeMetaLang(rawLang || configManager.getConfig().uiLanguage);
      const targetType = type === 'SERIES' || type === 'MOVIE' ? type : item.type;
      const details = await tmdbProvider.getDetails(Number(tmdbId), targetType, lang);
      if (!details) {
        throw new AppError(
          'METADATA_PROVIDER_ERROR',
          tmdbProvider.lastAuthError || 'Could not retrieve TMDB metadata (check API key/network).',
          502,
        );
      }

      const posterId = await tmdbProvider.cacheArtwork(db, 'POSTER', details.posterPath);
      const backdropId = await tmdbProvider.cacheArtwork(db, 'BACKDROP', details.backdropPath);
      const now = new Date().toISOString();

      db.prepare(
        `UPDATE media_items
         SET type = ?, title = ?, original_title = ?, overview = ?, release_date = ?, year = ?,
             poster_asset_id = COALESCE(?, poster_asset_id),
             backdrop_asset_id = COALESCE(?, backdrop_asset_id),
             original_language = ?, is_animation = ?, genres_json = ?,
             tmdb_id = ?, match_status = 'MANUAL', manual_lock = 1, updated_at = ?
         WHERE id = ?`,
      ).run(
        targetType,
        details.title,
        details.originalTitle,
        details.overview,
        details.releaseDate,
        details.year,
        posterId,
        backdropId,
        details.originalLanguage,
        details.isAnimation ? 1 : 0,
        JSON.stringify(details.genres),
        details.tmdbId,
        now,
        mediaItemId,
      );

      db.prepare('DELETE FROM media_item_localizations WHERE media_item_id = ?').run(mediaItemId);
      const updatedRaw = db.prepare('SELECT * FROM media_items WHERE id = ?').get(mediaItemId) as any;
      const { loc } = await ensureLocalizedItemAndCast(updatedRaw, lang);

      res.json({ item: enrichItemRow(updatedRaw, lang, loc || null) });
    }),
  );

  router.patch('/admin/media-items/:mediaItemId', requireAdmin, (req, res) => {
    const mediaItemId = paramStr(req.params.mediaItemId);
    const item = db.prepare('SELECT * FROM media_items WHERE id = ?').get(mediaItemId) as any;
    if (!item) throw new AppError('NOT_FOUND', 'Media item not found.', 404);

    const { title, year, type, overview, isAnimation, manualLock = true } = req.body || {};
    db.prepare(
      `UPDATE media_items
       SET title = COALESCE(?, title),
           year = COALESCE(?, year),
           type = COALESCE(?, type),
           overview = COALESCE(?, overview),
           is_animation = COALESCE(?, is_animation),
           match_status = 'MANUAL',
           manual_lock = ?,
           updated_at = ?
       WHERE id = ?`,
    ).run(
      title || null,
      year !== undefined ? (year ? Number(year) : null) : null,
      type || null,
      overview !== undefined ? String(overview) : null,
      isAnimation !== undefined ? (isAnimation ? 1 : 0) : null,
      manualLock ? 1 : 0,
      new Date().toISOString(),
      mediaItemId,
    );
    if (title || overview !== undefined) {
      db.prepare(
        `UPDATE media_item_localizations
         SET title = COALESCE(?, title),
             overview = COALESCE(?, overview)
         WHERE media_item_id = ?`,
      ).run(title || null, overview !== undefined ? String(overview) : null, mediaItemId);
    }
    res.json({ item: enrichItemRow(db.prepare('SELECT * FROM media_items WHERE id = ?').get(mediaItemId)) });
  });

  router.post('/admin/media-items/merge', requireAdmin, (req, res) => {
    const { sourceItemId, targetItemId } = req.body || {};
    if (!sourceItemId || !targetItemId || sourceItemId === targetItemId) {
      throw new AppError('VALIDATION_ERROR', 'Distinct sourceItemId and targetItemId are required.');
    }
    const source = db.prepare('SELECT * FROM media_items WHERE id = ?').get(sourceItemId) as any;
    const target = db.prepare('SELECT * FROM media_items WHERE id = ?').get(targetItemId) as any;
    if (!source || !target) throw new AppError('NOT_FOUND', 'Media item not found.', 404);

    dbManager.transaction(() => {
      const now = new Date().toISOString();
      db.prepare('UPDATE media_files SET media_item_id = ?, updated_at = ? WHERE media_item_id = ?').run(
        targetItemId,
        now,
        sourceItemId,
      );
      db.prepare('UPDATE media_items SET manual_lock = 1, updated_at = ? WHERE id = ?').run(now, targetItemId);
      db.prepare('DELETE FROM media_items WHERE id = ?').run(sourceItemId);
    });

    res.json({ mergedInto: targetItemId });
  });

  router.post('/admin/media-items/:mediaItemId/split', requireAdmin, (req, res) => {
    const { mediaFileId, newTitle } = req.body || {};
    const mediaItemId = paramStr(req.params.mediaItemId);
    const file = db.prepare('SELECT * FROM media_files WHERE id = ? AND media_item_id = ?').get(mediaFileId, mediaItemId) as any;
    if (!file) throw new AppError('NOT_FOUND', 'Media file not found on this item.', 404);

    const newItemId = uuidv4();
    const now = new Date().toISOString();
    dbManager.transaction(() => {
      db.prepare(
        `INSERT INTO media_items (id, type, title, match_status, manual_lock, created_at, updated_at)
         VALUES (?, 'MOVIE', ?, 'MANUAL', 1, ?, ?)`,
      ).run(newItemId, newTitle || file.file_name, now, now);
      db.prepare('UPDATE media_files SET media_item_id = ?, episode_id = NULL, updated_at = ? WHERE id = ?').run(
        newItemId,
        now,
        mediaFileId,
      );
    });

    res.status(201).json({ newMediaItemId: newItemId });
  });

  router.post('/admin/media-files/:fileId/reassign', requireAdmin, (req, res) => {
    const fileId = paramStr(req.params.fileId);
    const { mediaItemId, seasonNumber, episodeNumber } = req.body || {};
    const file = db.prepare('SELECT * FROM media_files WHERE id = ?').get(fileId) as any;
    if (!file) throw new AppError('NOT_FOUND', 'Media file not found.', 404);
    const item = db.prepare('SELECT * FROM media_items WHERE id = ?').get(mediaItemId) as any;
    if (!item) throw new AppError('NOT_FOUND', 'Target media item not found.', 404);

    const now = new Date().toISOString();
    let episodeId: string | null = null;
    if (item.type === 'SERIES' && seasonNumber && episodeNumber) {
      let season = db
        .prepare('SELECT id FROM seasons WHERE series_id = ? AND season_number = ?')
        .get(item.id, Number(seasonNumber)) as { id: string } | undefined;
      if (!season) {
        const sId = uuidv4();
        db.prepare('INSERT INTO seasons (id, series_id, season_number, name, overview) VALUES (?, ?, ?, ?, ?)').run(
          sId,
          item.id,
          Number(seasonNumber),
          `Season ${seasonNumber}`,
          '',
        );
        season = { id: sId };
      }
      let ep = db
        .prepare('SELECT id FROM episodes WHERE series_id = ? AND season_id = ? AND episode_number = ?')
        .get(item.id, season.id, Number(episodeNumber)) as { id: string } | undefined;
      if (!ep) {
        const eId = uuidv4();
        db.prepare(
          'INSERT INTO episodes (id, series_id, season_id, episode_number, title, overview) VALUES (?, ?, ?, ?, ?, ?)',
        ).run(eId, item.id, season.id, Number(episodeNumber), `Episode ${episodeNumber}`, '');
        ep = { id: eId };
      }
      episodeId = ep.id;
    }

    db.prepare('UPDATE media_files SET media_item_id = ?, episode_id = ?, updated_at = ? WHERE id = ?').run(
      item.id,
      episodeId,
      now,
      fileId,
    );
    db.prepare('UPDATE media_items SET manual_lock = 1, updated_at = ? WHERE id = ?').run(now, item.id);
    res.json({ reassigned: true, mediaItemId: item.id, episodeId });
  });

  // ==================== Playback Sessions & Mode Switching ====================
  const buildSessionPayload = (session: any, tracksResult?: any) => {
    const isHls = session.playback_mode === 'TRANSCODE' || session.playback_mode === 'DIRECT_STREAM';
    return {
      sessionId: session.id,
      clientId: session.client_device_id,
      mediaFileId: session.media_file_id,
      selectedMode: session.playback_mode,
      state: session.state,
      positionMs: session.position_ms,
      playbackUrl: isHls
        ? `/api/v1/media/hls/${session.id}/index.m3u8`
        : `/api/v1/media/direct/${session.id}`,
      protocol: isHls ? 'HLS' : 'HTTP_DIRECT',
      mediaType: isHls ? 'application/vnd.apple.mpegurl' : 'video/mp4',
      selectedAudioStreamIndex: session.selected_audio_stream_index,
      selectedSubtitleRef: session.selected_subtitle_ref,
      fallbackReason: session.fallback_reason,
      errorCode: session.error_code,
      errorMessage: session.error_message,
      trackSelectionReason: tracksResult?.reason || null,
    };
  };

  router.get('/admin/playback/sessions', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT ps.*, cd.friendly_name as client_name, mf.file_name
         FROM playback_sessions ps
         LEFT JOIN client_devices cd ON cd.id = ps.client_device_id
         LEFT JOIN media_files mf ON mf.id = ps.media_file_id
         WHERE ps.ended_at IS NULL
         ORDER BY ps.last_activity_at DESC`,
      )
      .all();
    res.json({ sessions: rows });
  });

  // Starts extracting the session's selected embedded text subtitle right away, so it is cached by the time
  // the player asks for it instead of the player waiting on a full read of the source file.
  const warmEmbeddedSubtitle = (file: any, streams: any[], subRef: string | null | undefined) => {
    if (!subRef?.startsWith('stream:')) return;
    const idx = Number(subRef.slice('stream:'.length));
    const textIndexes = streams
      .filter((s) => s.stream_type === 'SUBTITLE' && !s.is_bitmap_subtitle)
      .map((s) => Number(s.stream_index));
    if (!textIndexes.includes(idx)) return;
    ffmpegManager.extractEmbeddedSubtitleAsVtt(file.file_path, idx, textIndexes).catch(() => {
      // logged by the manager; the subtitle request will retry
    });
  };

  router.post(
    '/playback/sessions',
    asyncHandler(async (req, res) => {
      const {
        clientId,
        mediaFileId,
        requestedMode = 'AUTO',
        startPositionMs = 0,
        selectedAudioStreamIndex,
        selectedSubtitleRef,
        capabilityProfile,
      } = req.body || {};

      if (!clientId || !mediaFileId) {
        throw new AppError('VALIDATION_ERROR', 'clientId and mediaFileId are required.');
      }

      const client = db.prepare('SELECT * FROM client_devices WHERE id = ?').get(clientId) as any;
      if (!client) throw new AppError('NOT_FOUND', 'Client device not found.', 404);

      const file = db.prepare('SELECT * FROM media_files WHERE id = ?').get(mediaFileId) as any;
      if (!file) throw new AppError('NOT_FOUND', 'Media file not found.', 404);
      if (!fs.existsSync(file.file_path)) {
        throw new AppError('PLAYBACK_NOT_AVAILABLE', 'Source media file is currently unavailable on disk.', 404);
      }

      const streams = db
        .prepare('SELECT * FROM media_streams WHERE media_file_id = ? ORDER BY stream_index ASC')
        .all(file.id) as any[];
      const sidecars = db
        .prepare('SELECT * FROM subtitle_sidecars WHERE media_file_id = ?')
        .all(file.id) as any[];

      const item = file.media_item_id
        ? (db.prepare('SELECT * FROM media_items WHERE id = ?').get(file.media_item_id) as any)
        : null;

      const prefs = getAllTrackPreferences(db);
      const trackResolution = resolveTracksForMedia(streams, sidecars, prefs, {
        episodeId: file.episode_id,
        seriesId: item?.type === 'SERIES' ? item.id : null,
        movieId: item?.type === 'MOVIE' ? item.id : null,
      });

      const resolvedAudioIdx =
        selectedAudioStreamIndex !== undefined && selectedAudioStreamIndex !== null
          ? Number(selectedAudioStreamIndex)
          : trackResolution.audioStream?.stream_index ?? null;

      let resolvedSubRef: string | null = null;
      if (selectedSubtitleRef !== undefined) {
        resolvedSubRef = selectedSubtitleRef === '' ? null : selectedSubtitleRef;
      } else if (trackResolution.subtitleSelection) {
        resolvedSubRef =
          trackResolution.subtitleSelection.kind === 'SIDECAR'
            ? `sidecar:${trackResolution.subtitleSelection.sidecar.id}`
            : `stream:${trackResolution.subtitleSelection.stream.stream_index}`;
      }

      const profile: ClientCapabilityProfile =
        capabilityProfile || JSON.parse(client.capability_profile_json || '{}') || DEFAULT_BROWSER_CAPABILITY;

      const plan = decidePlaybackPlan(
        requestedMode as PlaybackMode,
        file.container,
        streams,
        resolvedAudioIdx,
        profile,
      );

      let burnSubIdx: number | null = null;
      if (plan.selectedMode === 'TRANSCODE' && resolvedSubRef?.startsWith('stream:')) {
        const subStreamIdx = Number(resolvedSubRef.slice('stream:'.length));
        const subRow = streams.find((s) => s.stream_type === 'SUBTITLE' && s.stream_index === subStreamIdx);
        if (subRow?.is_bitmap_subtitle) {
          burnSubIdx = subStreamIdx;
        }
      }

      warmEmbeddedSubtitle(file, streams, resolvedSubRef);

      const sessionId = uuidv4();
      const now = new Date().toISOString();
      let hlsDir: string | null = null;

      if (plan.selectedMode === 'TRANSCODE' || plan.selectedMode === 'DIRECT_STREAM') {
        try {
          const started = await ffmpegManager.startHlsSession({
            sessionId,
            sourceFilePath: file.file_path,
            startPositionSeconds: Number(startPositionMs) / 1000,
            audioStreamIndex: resolvedAudioIdx,
            burnSubtitleStreamIndex: burnSubIdx,
            plan,
            onExit: (code, stderrTail) => {
              if (code !== 0 && code !== null) {
                db.prepare(
                  `UPDATE playback_sessions SET state = 'ERROR', error_code = 'FFMPEG_FAILED', error_message = ? WHERE id = ? AND ended_at IS NULL`,
                ).run(stderrTail.join('\n').slice(0, 500), sessionId);
              }
            },
          });
          hlsDir = started.hlsDir;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg === 'TRANSCODE_LIMIT_REACHED') {
            throw new AppError(
              'TRANSCODE_LIMIT_REACHED',
              'The server cannot start another live transcode right now.',
              429,
            );
          }
          throw new AppError('FFMPEG_FAILED', `Failed to start playback transcode: ${msg}`, 500);
        }
      }

      db.prepare(
        `INSERT INTO playback_sessions (
          id, client_device_id, media_file_id, playback_mode, state, position_ms,
          selected_audio_stream_index, selected_subtitle_ref, hls_dir, fallback_reason,
          created_at, last_activity_at
        ) VALUES (?, ?, ?, ?, 'READY', ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        sessionId,
        clientId,
        mediaFileId,
        plan.selectedMode,
        Math.max(0, Number(startPositionMs) || 0),
        resolvedAudioIdx,
        resolvedSubRef,
        hlsDir,
        plan.reason,
        now,
        now,
      );

      const session = db.prepare('SELECT * FROM playback_sessions WHERE id = ?').get(sessionId);
      res.status(201).json(buildSessionPayload(session, trackResolution));
    }),
  );

  router.post(
    '/playback/sessions/:sessionId/switch-mode',
    asyncHandler(async (req, res) => {
      const sessionId = paramStr(req.params.sessionId);
      const oldSession = db.prepare('SELECT * FROM playback_sessions WHERE id = ?').get(sessionId) as any;
      if (!oldSession) throw new AppError('NOT_FOUND', 'Playback session not found.', 404);

      const {
        requestedMode,
        currentPositionMs = 0,
        selectedAudioStreamIndex,
        selectedSubtitleRef,
        capabilityProfile,
      } = req.body || {};

      if (!requestedMode) throw new AppError('VALIDATION_ERROR', 'requestedMode is required.');

      const file = db.prepare('SELECT * FROM media_files WHERE id = ?').get(oldSession.media_file_id) as any;
      if (!file || !fs.existsSync(file.file_path)) {
        throw new AppError('PLAYBACK_NOT_AVAILABLE', 'Source file is unavailable.', 404);
      }

      const client = db.prepare('SELECT * FROM client_devices WHERE id = ?').get(oldSession.client_device_id) as any;
      const streams = db
        .prepare('SELECT * FROM media_streams WHERE media_file_id = ? ORDER BY stream_index ASC')
        .all(file.id) as any[];

      const audioIdx =
        selectedAudioStreamIndex !== undefined
          ? selectedAudioStreamIndex
          : oldSession.selected_audio_stream_index;
      const subRef =
        selectedSubtitleRef !== undefined
          ? selectedSubtitleRef === ''
            ? null
            : selectedSubtitleRef
          : oldSession.selected_subtitle_ref;

      const profile: ClientCapabilityProfile =
        capabilityProfile || JSON.parse(client?.capability_profile_json || '{}') || DEFAULT_BROWSER_CAPABILITY;

      const plan = decidePlaybackPlan(
        requestedMode as PlaybackMode,
        file.container,
        streams,
        audioIdx,
        profile,
      );

      // Idempotent guard: if same mode and same audio track are active in DIRECT_PLAY, update subtitle selection in-place
      if (
        oldSession.ended_at === null &&
        oldSession.playback_mode === plan.selectedMode &&
        oldSession.selected_audio_stream_index === audioIdx &&
        plan.selectedMode === 'DIRECT_PLAY'
      ) {
        if (oldSession.selected_subtitle_ref !== subRef) {
          db.prepare('UPDATE playback_sessions SET selected_subtitle_ref = ? WHERE id = ?').run(subRef, oldSession.id);
          oldSession.selected_subtitle_ref = subRef;
        }
        res.json(buildSessionPayload(oldSession));
        return;
      }

      let burnSubIdx: number | null = null;
      if (plan.selectedMode === 'TRANSCODE' && subRef?.startsWith('stream:')) {
        const subStreamIdx = Number(subRef.slice('stream:'.length));
        const subRow = streams.find((s) => s.stream_type === 'SUBTITLE' && s.stream_index === subStreamIdx);
        if (subRow?.is_bitmap_subtitle) {
          burnSubIdx = subStreamIdx;
        }
      }

      warmEmbeddedSubtitle(file, streams, subRef);

      const newSessionId = uuidv4();
      const now = new Date().toISOString();
      let hlsDir: string | null = null;

      if (plan.selectedMode === 'TRANSCODE' || plan.selectedMode === 'DIRECT_STREAM') {
        // Stop old transcode process first if switching from an active transcode so we don't hit concurrency limit needlessly
        if (oldSession.playback_mode === 'TRANSCODE' || oldSession.playback_mode === 'DIRECT_STREAM') {
          ffmpegManager.stopSession(oldSession.id, true);
        }
        try {
          const started = await ffmpegManager.startHlsSession({
            sessionId: newSessionId,
            sourceFilePath: file.file_path,
            startPositionSeconds: Math.max(0, Number(currentPositionMs) / 1000),
            audioStreamIndex: audioIdx,
            burnSubtitleStreamIndex: burnSubIdx,
            plan,
          });
          hlsDir = started.hlsDir;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg === 'TRANSCODE_LIMIT_REACHED') {
            throw new AppError(
              'TRANSCODE_LIMIT_REACHED',
              'The server cannot start another live transcode right now.',
              429,
            );
          }
          throw new AppError('FFMPEG_FAILED', `Failed to switch playback mode: ${msg}`, 500);
        }
      }

      db.prepare(
        `INSERT INTO playback_sessions (
          id, client_device_id, media_file_id, playback_mode, state, position_ms,
          selected_audio_stream_index, selected_subtitle_ref, hls_dir, fallback_reason,
          created_at, last_activity_at
        ) VALUES (?, ?, ?, ?, 'READY', ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        newSessionId,
        oldSession.client_device_id,
        oldSession.media_file_id,
        plan.selectedMode,
        Math.max(0, Number(currentPositionMs) || 0),
        audioIdx,
        subRef,
        hlsDir,
        plan.reason,
        now,
        now,
      );

      // Close old session after new session is ready
      ffmpegManager.stopSession(oldSession.id, true);
      db.prepare(`UPDATE playback_sessions SET state = 'ENDED', ended_at = ? WHERE id = ?`).run(now, oldSession.id);

      const newSession = db.prepare('SELECT * FROM playback_sessions WHERE id = ?').get(newSessionId);
      res.json(buildSessionPayload(newSession));
    }),
  );

  router.get('/playback/sessions/:sessionId', (req, res) => {
    const session = db.prepare('SELECT * FROM playback_sessions WHERE id = ?').get(paramStr(req.params.sessionId)) as any;
    if (!session) throw new AppError('NOT_FOUND', 'Playback session not found.', 404);
    res.json({
      ...buildSessionPayload(session),
      diagnostics: ffmpegManager.getSessionDiagnostics(session.id),
    });
  });

  router.post('/playback/sessions/:sessionId/heartbeat', (req, res) => {
    const sessionId = paramStr(req.params.sessionId);
    const { state } = req.body || {};
    const session = db.prepare('SELECT * FROM playback_sessions WHERE id = ?').get(sessionId) as any;
    if (!session) throw new AppError('NOT_FOUND', 'Playback session not found.', 404);

    ffmpegManager.touchSession(sessionId);
    // position_ms is the HLS start offset of the session: clients use it as their timeline base and the
    // subtitle endpoint uses it to shift WebVTT cues, so a heartbeat must not overwrite it.
    // The watch position itself is stored through PUT /progress.
    db.prepare(
      `UPDATE playback_sessions
       SET state = COALESCE(?, state),
           last_activity_at = ?
       WHERE id = ?`,
    ).run(state || null, new Date().toISOString(), sessionId);
    res.json({ ok: true });
  });

  router.delete('/playback/sessions/:sessionId', (req, res) => {
    const sessionId = paramStr(req.params.sessionId);
    ffmpegManager.stopSession(sessionId, true);
    db.prepare(`UPDATE playback_sessions SET state = 'ENDED', ended_at = ? WHERE id = ?`).run(
      new Date().toISOString(),
      sessionId,
    );
    res.json({ ended: true });
  });

  // ==================== Media Delivery (Direct Play Byte-Range, HLS, Subtitles) ====================
  const handleDirectPlay = (req: Request, res: Response) => {
    const session = db.prepare('SELECT * FROM playback_sessions WHERE id = ?').get(paramStr(req.params.sessionId)) as any;
    if (!session || session.ended_at) {
      throw new AppError('NOT_FOUND', 'Active playback session not found.', 404);
    }
    const file = db.prepare('SELECT * FROM media_files WHERE id = ?').get(session.media_file_id) as any;
    if (!file || !fs.existsSync(file.file_path)) {
      throw new AppError('PLAYBACK_NOT_AVAILABLE', 'Media file unavailable on disk.', 404);
    }

    const stat = fs.statSync(file.file_path);
    const totalSize = stat.size;
    const ext = path.extname(file.file_path).toLowerCase();
    const contentType = MIME_BY_EXT[ext] || 'application/octet-stream';

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', contentType);

    const rangeHeader = req.headers.range;
    if (!rangeHeader) {
      res.setHeader('Content-Length', String(totalSize));
      res.status(200);
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(file.file_path).pipe(res);
      return;
    }

    const match = rangeHeader.match(/^bytes=(\d*)-(\d*)$/);
    if (!match) {
      res.setHeader('Content-Range', `bytes */${totalSize}`);
      res.status(416).json({ error: { code: 'INVALID_RANGE', message: 'Malformed Range header.', details: {} } });
      return;
    }

    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Math.min(Number(match[2]), totalSize - 1) : totalSize - 1;

    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= totalSize) {
      res.setHeader('Content-Range', `bytes */${totalSize}`);
      res.status(416).json({ error: { code: 'INVALID_RANGE', message: 'Requested range not satisfiable.', details: {} } });
      return;
    }

    const chunkSize = end - start + 1;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
    res.setHeader('Content-Length', String(chunkSize));

    if (req.method === 'HEAD') {
      res.end();
      return;
    }

    const stream = fs.createReadStream(file.file_path, { start, end });
    stream.on('error', (err) => {
      logger.error('playback', 'DIRECT_STREAM_READ_ERROR', err.message, session.id);
      if (!res.headersSent) res.status(500).end();
    });
    stream.pipe(res);
  };

  router.head('/media/direct/:sessionId', handleDirectPlay);
  router.get('/media/direct/:sessionId', handleDirectPlay);

  router.get('/media/hls/:sessionId/:segmentName', (req, res) => {
    const sessionId = paramStr(req.params.sessionId);
    const segmentName = paramStr(req.params.segmentName);
    const session = db.prepare('SELECT * FROM playback_sessions WHERE id = ?').get(sessionId) as any;
    if (!session || !session.hls_dir || session.ended_at) {
      throw new AppError('NOT_FOUND', 'Active HLS session not found.', 404);
    }

    // Strict filename validation to prevent path traversal
    if (!/^[a-zA-Z0-9_.-]+$/.test(segmentName)) {
      throw new AppError('VALIDATION_ERROR', 'Invalid HLS segment name.', 400);
    }

    ffmpegManager.touchSession(sessionId);
    const targetPath = path.join(session.hls_dir, segmentName);
    if (!fs.existsSync(targetPath)) {
      throw new AppError('NOT_FOUND', 'HLS resource not ready yet.', 404);
    }

    const ext = path.extname(segmentName).toLowerCase();
    res.setHeader('Content-Type', MIME_BY_EXT[ext] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-cache');
    fs.createReadStream(targetPath).pipe(res);
  });

  router.get(
    '/media/subtitles/:sessionId/:subRef',
    asyncHandler(async (req, res) => {
      const sessionId = paramStr(req.params.sessionId);
      const subRef = paramStr(req.params.subRef);
      const session = db.prepare('SELECT * FROM playback_sessions WHERE id = ?').get(sessionId) as any;
      if (!session) throw new AppError('NOT_FOUND', 'Playback session not found.', 404);

      const file = db.prepare('SELECT * FROM media_files WHERE id = ?').get(session.media_file_id) as any;
      if (!file) throw new AppError('NOT_FOUND', 'Media file not found.', 404);

      const isHls = session.playback_mode === 'TRANSCODE' || session.playback_mode === 'DIRECT_STREAM';
      const offsetQuery = req.query.offsetMs !== undefined ? Number(req.query.offsetMs) : null;
      const offsetMs = offsetQuery !== null && Number.isFinite(offsetQuery)
        ? Math.max(0, offsetQuery)
        : isHls
          ? Math.max(0, Number(session.position_ms) || 0)
          : 0;

      res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');

      if (subRef.startsWith('sidecar:')) {
        const sidecarId = subRef.slice('sidecar:'.length);
        const sidecar = db
          .prepare('SELECT * FROM subtitle_sidecars WHERE id = ? AND media_file_id = ?')
          .get(sidecarId, file.id) as any;
        if (!sidecar || !fs.existsSync(sidecar.file_path)) {
          throw new AppError('NOT_FOUND', 'Subtitle sidecar not found.', 404);
        }
        const fmt = String(sidecar.format || '').toLowerCase();
        let vtt: string;
        if (fmt === 'vtt') {
          vtt = fs.readFileSync(sidecar.file_path, 'utf-8').replace(/^\uFEFF/, '');
        } else if (fmt === 'srt' || sidecar.file_path.toLowerCase().endsWith('.srt')) {
          const raw = fs.readFileSync(sidecar.file_path, 'utf-8');
          vtt = ffmpegManager.convertSrtToVtt(raw);
        } else {
          try {
            vtt = await ffmpegManager.extractSidecarSubtitleAsVtt(sidecar.file_path);
          } catch {
            const raw = fs.readFileSync(sidecar.file_path, 'utf-8');
            vtt = ffmpegManager.convertSrtToVtt(raw);
          }
        }
        res.send(offsetMs > 0 ? ffmpegManager.shiftWebVttTimestamps(vtt, offsetMs) : vtt);
        return;
      }

      if (subRef.startsWith('stream:')) {
        const streamIdx = Number(subRef.slice('stream:'.length));
        const streamRow = db
          .prepare('SELECT * FROM media_streams WHERE media_file_id = ? AND stream_index = ? AND stream_type = ?')
          .get(file.id, streamIdx, 'SUBTITLE') as any;
        if (!streamRow) throw new AppError('NOT_FOUND', 'Subtitle stream not found.', 404);
        if (streamRow.is_bitmap_subtitle) {
          throw new AppError('VALIDATION_ERROR', 'Bitmap subtitles cannot be delivered as WebVTT.', 400);
        }
        const textStreamIndexes = (
          db
            .prepare(
              'SELECT stream_index FROM media_streams WHERE media_file_id = ? AND stream_type = ? AND is_bitmap_subtitle = 0',
            )
            .all(file.id, 'SUBTITLE') as any[]
        ).map((r) => Number(r.stream_index));
        const vtt = await ffmpegManager.extractEmbeddedSubtitleAsVtt(file.file_path, streamIdx, textStreamIndexes);
        res.send(offsetMs > 0 ? ffmpegManager.shiftWebVttTimestamps(vtt, offsetMs) : vtt);
        return;
      }

      throw new AppError('VALIDATION_ERROR', 'Invalid subtitle reference.');
    }),
  );

  const pickBestAvailableFile = (files: any[]) => {
    const available = files.filter((f) => f.availability === 'AVAILABLE');
    const pool = available.length > 0 ? available : files;
    if (pool.length === 0) return null;
    const chosen = pool.find((f) => f.file_kind === 'ORIGINAL') || pool[0];
    return attachFileDetails(chosen);
  };

  const resolveSeriesResumeTarget = (seriesId: string, clientId: string | null) => {
    const allEpisodes = db
      .prepare(
        `SELECT e.*, s.season_number
         FROM episodes e
         JOIN seasons s ON s.id = e.season_id
         WHERE e.series_id = ? AND ${PRESENT_EPISODE_SQL}
         ORDER BY s.season_number ASC, e.episode_number ASC`,
      )
      .all(seriesId) as any[];

    if (allEpisodes.length === 0) return null;

    if (!clientId) {
      const files = db.prepare('SELECT * FROM media_files WHERE episode_id = ?').all(allEpisodes[0].id) as any[];
      return {
        episode: { ...allEpisodes[0], position_ms: 0, is_completed: 0, files: files.map(attachFileDetails) },
        isUpNext: true,
        lastWatchedAt: null as string | null,
      };
    }

    const progressRows = db
      .prepare('SELECT * FROM playback_progress WHERE client_device_id = ? AND media_item_id = ? ORDER BY last_watched_at DESC')
      .all(clientId, seriesId) as any[];

    if (progressRows.length === 0) {
      const files = db.prepare('SELECT * FROM media_files WHERE episode_id = ?').all(allEpisodes[0].id) as any[];
      return {
        episode: { ...allEpisodes[0], position_ms: 0, is_completed: 0, files: files.map(attachFileDetails) },
        isUpNext: true,
        lastWatchedAt: null as string | null,
      };
    }

    const progressByEpId = new Map<string, any>();
    for (const p of progressRows) {
      if (p.episode_id && !progressByEpId.has(p.episode_id)) {
        progressByEpId.set(p.episode_id, p);
      }
    }

    const latest = progressRows[0];
    const idx = allEpisodes.findIndex((e) => e.id === latest.episode_id);
    let targetEp: any = null;
    let isUpNext = false;

    if (idx >= 0 && latest.is_completed === 0 && latest.position_ms > 0) {
      targetEp = allEpisodes[idx];
      isUpNext = false;
    } else {
      const searchFrom = idx >= 0 ? idx + 1 : 0;
      targetEp =
        allEpisodes.slice(searchFrom).find((e) => progressByEpId.get(e.id)?.is_completed !== 1) ||
        null;
      isUpNext = true;
    }

    if (!targetEp) return null;

    const epProgress = progressByEpId.get(targetEp.id);
    const files = db.prepare('SELECT * FROM media_files WHERE episode_id = ?').all(targetEp.id) as any[];
    return {
      episode: {
        ...targetEp,
        position_ms: epProgress && epProgress.is_completed === 0 ? epProgress.position_ms : 0,
        duration_ms: epProgress?.duration_ms || 0,
        is_completed: epProgress?.is_completed || 0,
        progress: epProgress || null,
        files: files.map(attachFileDetails),
      },
      isUpNext,
      lastWatchedAt: latest.last_watched_at as string,
    };
  };

  // ==================== Progress, Continue Watching, Next Episode ====================
  router.put('/progress', (req, res) => {
    const { clientId, mediaItemId, episodeId = null, positionMs, durationMs } = req.body || {};
    if (!clientId || !mediaItemId || positionMs === undefined || durationMs === undefined) {
      throw new AppError('VALIDATION_ERROR', 'clientId, mediaItemId, positionMs, and durationMs are required.');
    }

    const threshold = configManager.getConfig().completionThreshold;
    const dur = Math.max(1, Number(durationMs));
    const pos = Math.max(0, Number(positionMs));
    const isCompleted = pos / dur >= threshold ? 1 : 0;
    const epKey = episodeId || '';
    const now = new Date().toISOString();

    const existing = db
      .prepare('SELECT id FROM playback_progress WHERE client_device_id = ? AND media_item_id = ? AND episode_key = ?')
      .get(clientId, mediaItemId, epKey) as { id: string } | undefined;

    if (existing) {
      db.prepare(
        `UPDATE playback_progress SET position_ms = ?, duration_ms = ?, is_completed = ?, last_watched_at = ? WHERE id = ?`,
      ).run(pos, dur, isCompleted, now, existing.id);
    } else {
      db.prepare(
        `INSERT INTO playback_progress (id, client_device_id, media_item_id, episode_id, episode_key, position_ms, duration_ms, is_completed, last_watched_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(uuidv4(), clientId, mediaItemId, episodeId, epKey, pos, dur, isCompleted, now);
    }

    res.json({ saved: true, isCompleted: isCompleted === 1 });
  });

  router.post('/progress/mark-watched', (req, res) => {
    const { clientId, mediaItemId, episodeId = null, watched = true } = req.body || {};
    if (!clientId || !mediaItemId) {
      throw new AppError('VALIDATION_ERROR', 'clientId and mediaItemId are required.');
    }

    const epKey = episodeId || '';
    if (!watched) {
      db.prepare('DELETE FROM playback_progress WHERE client_device_id = ? AND media_item_id = ? AND episode_key = ?').run(
        clientId,
        mediaItemId,
        epKey,
      );
      res.json({ saved: true, isCompleted: false });
      return;
    }

    const fileRow = episodeId
      ? (db.prepare('SELECT duration_seconds FROM media_files WHERE episode_id = ? LIMIT 1').get(episodeId) as any)
      : (db.prepare('SELECT duration_seconds FROM media_files WHERE media_item_id = ? LIMIT 1').get(mediaItemId) as any);
    const durMs = Math.max(1000, Math.round((Number(fileRow?.duration_seconds) || 60) * 1000));
    const now = new Date().toISOString();

    const existing = db
      .prepare('SELECT id FROM playback_progress WHERE client_device_id = ? AND media_item_id = ? AND episode_key = ?')
      .get(clientId, mediaItemId, epKey) as { id: string } | undefined;

    if (existing) {
      db.prepare(
        `UPDATE playback_progress SET position_ms = ?, duration_ms = ?, is_completed = 1, last_watched_at = ? WHERE id = ?`,
      ).run(durMs, durMs, now, existing.id);
    } else {
      db.prepare(
        `INSERT INTO playback_progress (id, client_device_id, media_item_id, episode_id, episode_key, position_ms, duration_ms, is_completed, last_watched_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      ).run(uuidv4(), clientId, mediaItemId, episodeId, epKey, durMs, durMs, now);
    }

    res.json({ saved: true, isCompleted: true });
  });

  router.get('/clients/:clientId/continue-watching', (req, res) => {
    const clientId = paramStr(req.params.clientId);
    const lang = getRequestLang(req);
    const recentProgress = db
      .prepare(
        `SELECT pp.*, mi.title, mi.type, mi.year, mi.poster_asset_id, mi.backdrop_asset_id
         FROM playback_progress pp
         JOIN media_items mi ON mi.id = pp.media_item_id
         WHERE pp.client_device_id = ?
         ORDER BY pp.last_watched_at DESC`,
      )
      .all(clientId) as any[];

    const seenMediaIds = new Set<string>();
    const items: any[] = [];

    for (const row of recentProgress) {
      if (seenMediaIds.has(row.media_item_id)) continue;
      seenMediaIds.add(row.media_item_id);

      const locRow = db
        .prepare('SELECT title FROM media_item_localizations WHERE media_item_id = ? AND lang = ?')
        .get(row.media_item_id, lang) as { title?: string } | undefined;
      const localizedTitle = locRow?.title?.trim() ? locRow.title : row.title;

      if (row.type === 'SERIES') {
        const resolved = resolveSeriesResumeTarget(row.media_item_id, clientId);
        if (!resolved) continue; // Series completely finished

        const ep = resolved.episode;
        const bestFile = pickBestAvailableFile(ep.files);
        if (!bestFile) continue;

        items.push({
          id: `${row.media_item_id}:${ep.id}`,
          media_item_id: row.media_item_id,
          episode_id: ep.id,
          title: localizedTitle,
          type: row.type,
          year: row.year,
          posterUrl: row.poster_asset_id ? `/api/v1/artwork/${row.poster_asset_id}` : null,
          backdropUrl: row.backdrop_asset_id ? `/api/v1/artwork/${row.backdrop_asset_id}` : null,
          position_ms: ep.position_ms || 0,
          duration_ms: ep.duration_ms || Math.round((bestFile.duration_seconds || 0) * 1000),
          season_number: ep.season_number,
          episode_number: ep.episode_number,
          episode_title: localizeEpisode(ep, lang).title,
          is_up_next: resolved.isUpNext,
          last_watched_at: row.last_watched_at,
          file: bestFile,
        });
      } else {
        if (row.is_completed === 1 || row.position_ms <= 0) continue;
        const movieFiles = db
          .prepare('SELECT * FROM media_files WHERE media_item_id = ? ORDER BY file_kind ASC, created_at ASC')
          .all(row.media_item_id) as any[];
        const bestFile = pickBestAvailableFile(movieFiles);
        if (!bestFile) continue;

        items.push({
          ...row,
          title: localizedTitle,
          posterUrl: row.poster_asset_id ? `/api/v1/artwork/${row.poster_asset_id}` : null,
          backdropUrl: row.backdrop_asset_id ? `/api/v1/artwork/${row.backdrop_asset_id}` : null,
          is_up_next: false,
          file: bestFile,
        });
      }

      if (items.length >= 20) break;
    }

    res.json({ items });
  });

  router.get('/series/:seriesId/next-episode', (req, res) => {
    const seriesId = paramStr(req.params.seriesId);
    const clientId = req.query.clientId ? String(req.query.clientId) : null;
    const resolved = resolveSeriesResumeTarget(seriesId, clientId);
    res.json({ nextEpisode: resolved ? localizeEpisode(resolved.episode, getRequestLang(req)) : null });
  });

  // ==================== Track Preferences ====================
  router.get('/track-preferences', (_req, res) => {
    res.json({ preferences: getAllTrackPreferences(db) });
  });

  router.put('/track-preferences', (req, res) => {
    const {
      scopeType = 'GLOBAL',
      scopeId = '',
      streamType,
      preferredLanguages = [],
      preferSdh = false,
      preferForced = false,
      preferredChannels = null,
      preferredTitlePattern = null,
      preferredTrackOrdinal = null,
    } = req.body || {};

    if (!streamType || !['AUDIO', 'SUBTITLE'].includes(streamType)) {
      throw new AppError('VALIDATION_ERROR', 'streamType must be AUDIO or SUBTITLE.');
    }
    const ordinalNum = Number(preferredTrackOrdinal);
    const cleanOrdinal =
      preferredTrackOrdinal !== null && Number.isInteger(ordinalNum) && ordinalNum >= 0 ? ordinalNum : null;

    const validScope: PreferenceScope = ['GLOBAL', 'SERIES', 'MOVIE', 'EPISODE'].includes(scopeType)
      ? scopeType
      : 'GLOBAL';
    const cleanScopeId = validScope === 'GLOBAL' ? '' : String(scopeId || '');
    const now = new Date().toISOString();

    const existing = db
      .prepare('SELECT id FROM track_preferences WHERE scope_type = ? AND scope_id = ? AND stream_type = ?')
      .get(validScope, cleanScopeId, streamType) as { id: string } | undefined;

    if (existing) {
      db.prepare(
        `UPDATE track_preferences
         SET preferred_languages_json = ?, prefer_sdh = ?, prefer_forced = ?,
             preferred_channels = ?, preferred_title_pattern = ?, preferred_track_ordinal = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        JSON.stringify(preferredLanguages),
        preferSdh ? 1 : 0,
        preferForced ? 1 : 0,
        preferredChannels,
        preferredTitlePattern,
        cleanOrdinal,
        now,
        existing.id,
      );
    } else {
      db.prepare(
        `INSERT INTO track_preferences (
          id, scope_type, scope_id, stream_type, preferred_languages_json,
          prefer_sdh, prefer_forced, preferred_channels, preferred_title_pattern, preferred_track_ordinal, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        uuidv4(),
        validScope,
        cleanScopeId,
        streamType,
        JSON.stringify(preferredLanguages),
        preferSdh ? 1 : 0,
        preferForced ? 1 : 0,
        preferredChannels,
        preferredTitlePattern,
        cleanOrdinal,
        now,
      );
    }

    res.json({ preferences: getAllTrackPreferences(db) });
  });

  // ==================== Optimization Management ====================
  /** Queues one file ({ mediaFileId }) or several ({ mediaFileIds: [...] }), one job per file. */
  router.post('/admin/optimize', requireAdmin, (req, res) => {
    const { mediaFileId, mediaFileIds } = req.body || {};
    if (Array.isArray(mediaFileIds)) {
      const ids = [...new Set(mediaFileIds.filter((id: unknown) => typeof id === 'string' && id))] as string[];
      if (ids.length === 0) throw new AppError('VALIDATION_ERROR', 'mediaFileIds must contain at least one id.');
      const queued: Array<{ mediaFileId: string; jobId: string }> = [];
      const failed: Array<{ mediaFileId: string; error: string }> = [];
      for (const id of ids) {
        try {
          queued.push({ mediaFileId: id, jobId: jobManager.startOptimizationJob(id) });
        } catch (err) {
          failed.push({ mediaFileId: id, error: err instanceof Error ? err.message : String(err) });
        }
      }
      res.status(202).json({ queued, failed });
      return;
    }
    if (!mediaFileId) throw new AppError('VALIDATION_ERROR', 'mediaFileId is required.');
    const jobId = jobManager.startOptimizationJob(mediaFileId);
    res.status(202).json({ jobId, status: 'QUEUED' });
  });

  // ==================== Missing items cleanup ====================
  /** Catalog items whose files were all deleted from disk, with the optimized copies a cleanup would remove. */
  router.get('/admin/cleanup/missing-items', requireAdmin, (_req, res) => {
    res.json({ items: missingItemsCleanup.listMissingItems() });
  });

  /** Removes those items and everything kept for them; { mediaItemIds } limits it to some of them. */
  router.post('/admin/cleanup/missing-items', requireAdmin, (req, res) => {
    const ids = req.body?.mediaItemIds;
    if (ids !== undefined && !(Array.isArray(ids) && ids.every((id: unknown) => typeof id === 'string'))) {
      throw new AppError('VALIDATION_ERROR', 'mediaItemIds must be an array of ids.');
    }
    res.json(missingItemsCleanup.purge(ids));
  });

  /**
   * All files of a catalog item for the admin, with the season and episode each belongs to (series) and
   * whether an optimized copy of it already exists. Deleted files are included: the admin sees everything.
   */
  router.get('/admin/media-items/:mediaItemId/files', requireAdmin, (req, res) => {
    const itemId = paramStr(req.params.mediaItemId);
    const item = db.prepare('SELECT id FROM media_items WHERE id = ?').get(itemId);
    if (!item) throw new AppError('NOT_FOUND', 'Media item not found.', 404);
    const rows = db
      .prepare(
        `SELECT mf.*, s.season_number, e.episode_number, e.title AS episode_title,
                EXISTS (SELECT 1 FROM media_files o
                        WHERE o.derived_from_media_file_id = mf.id AND o.file_kind = 'OPTIMIZED') AS has_optimized_copy
         FROM media_files mf
         LEFT JOIN episodes e ON e.id = mf.episode_id
         LEFT JOIN seasons s ON s.id = e.season_id
         WHERE mf.media_item_id = ?
         ORDER BY s.season_number IS NULL, s.season_number, e.episode_number, mf.file_kind, mf.file_name`,
      )
      .all(itemId) as any[];
    res.json({
      files: rows.map((r) => ({ ...attachFileDetails(r), has_optimized_copy: r.has_optimized_copy === 1 })),
    });
  });

  /**
   * For each catalog item with originals that will likely play poorly on the TV (see optimizationReason):
   * how many there are and how many of them already have an optimized copy. Items that play fine are left out.
   */
  router.get('/admin/media-items/playback-health', requireAdmin, (_req, res) => {
    const files = db
      .prepare(
        `SELECT mf.id, mf.media_item_id, mf.container, mf.file_size, mf.duration_seconds,
                EXISTS (SELECT 1 FROM media_files o
                        WHERE o.derived_from_media_file_id = mf.id AND o.file_kind = 'OPTIMIZED'
                          AND o.availability = 'AVAILABLE') AS has_optimized_copy
         FROM media_files mf
         WHERE mf.file_kind = 'ORIGINAL' AND mf.availability = 'AVAILABLE' AND mf.media_item_id IS NOT NULL`,
      )
      .all() as any[];
    const streamsByFile = new Map<string, any[]>();
    for (const s of db
      .prepare(
        `SELECT ms.* FROM media_streams ms JOIN media_files mf ON mf.id = ms.media_file_id
         WHERE mf.file_kind = 'ORIGINAL' AND mf.availability = 'AVAILABLE' ORDER BY ms.stream_index ASC`,
      )
      .all() as any[]) {
      const list = streamsByFile.get(s.media_file_id);
      if (list) list.push(s);
      else streamsByFile.set(s.media_file_id, [s]);
    }

    const items: Record<string, { problemFiles: number; optimizedProblemFiles: number; reasons: string[] }> = {};
    for (const f of files) {
      const streams = streamsByFile.get(f.id);
      // Not analyzed yet: nothing to judge by
      if (!streams || streams.length === 0) continue;
      const reasons = optimizationReasons(f.container, streams, Number(f.file_size) || 0, f.duration_seconds);
      if (reasons.length === 0) continue;
      const entry = (items[f.media_item_id] ??= { problemFiles: 0, optimizedProblemFiles: 0, reasons: [] });
      entry.problemFiles += 1;
      if (f.has_optimized_copy === 1) entry.optimizedProblemFiles += 1;
      for (const r of reasons) if (!entry.reasons.includes(r)) entry.reasons.push(r);
    }
    res.json({ items });
  });

  router.delete('/admin/optimized-files/:mediaFileId', requireAdmin, (req, res) => {
    const file = db.prepare('SELECT * FROM media_files WHERE id = ?').get(paramStr(req.params.mediaFileId)) as any;
    if (!file) throw new AppError('NOT_FOUND', 'File not found.', 404);
    // WEB-007 / OPT-001: Never delete ORIGINAL files
    if (file.file_kind !== 'OPTIMIZED') {
      throw new AppError('FORBIDDEN', 'Only generated OPTIMIZED files can be deleted; original media is never deleted.', 403);
    }

    try {
      if (fs.existsSync(file.file_path)) {
        fs.unlinkSync(file.file_path);
      }
    } catch (err) {
      throw new AppError(
        'INTERNAL_ERROR',
        `Failed to delete optimized file from disk: ${err instanceof Error ? err.message : String(err)}`,
        500,
      );
    }

    db.prepare('DELETE FROM media_files WHERE id = ?').run(file.id);
    res.json({ deleted: true, originalPreserved: true });
  });

  // ==================== Settings, Diagnostics, Backup ====================
  router.get('/admin/settings', requireAdmin, (_req, res) => {
    res.json({
      settings: configManager.getRedactedConfig(),
      paths: configManager.getPaths(),
    });
  });

  router.put('/admin/settings', requireAdmin, (req, res) => {
    const patch = req.body || {};
    // Copies written inside a library folder would be picked up by the next scan as new originals
    const requestedOptimizedDir = typeof patch.optimizedDir === 'string' ? patch.optimizedDir.trim() : '';
    if (requestedOptimizedDir) {
      const target = normalizePathForCompare(path.resolve(requestedOptimizedDir));
      const roots = db.prepare('SELECT path FROM library_roots').all() as Array<{ path: string }>;
      const clash = roots.find((r) => {
        const root = normalizePathForCompare(path.resolve(r.path));
        return target === root || target.startsWith(`${root}/`);
      });
      if (clash) {
        throw new AppError(
          'VALIDATION_ERROR',
          `The optimized copies folder cannot be inside the library folder ${clash.path}.`,
        );
      }
    }
    try {
      const updated = configManager.updateConfig(patch);
      logger.configure(configManager.getPaths().logsDir, updated.logLevel);
      res.json({
        settings: configManager.getRedactedConfig(),
        paths: configManager.getPaths(),
      });
    } catch (err) {
      throw new AppError('VALIDATION_ERROR', err instanceof Error ? err.message : 'Invalid settings.');
    }
  });

  router.get('/admin/diagnostics', requireAdmin, (_req, res) => {
    const logs = logger.getRecent(150);
    const jobs = db.prepare('SELECT * FROM background_jobs ORDER BY created_at DESC LIMIT 25').all();
    res.json({
      generatedAt: new Date().toISOString(),
      server: configManager.getRedactedConfig(),
      activeTranscodes: ffmpegManager.getActiveTranscodeCount(),
      recentJobs: jobs,
      recentLogs: logs,
    });
  });

  router.post('/admin/backup', requireAdmin, (_req, res) => {
    const backupFile = dbManager.createBackup('manual');
    res.json({ created: true, backupFileName: path.basename(backupFile) });
  });

  return router;
}
