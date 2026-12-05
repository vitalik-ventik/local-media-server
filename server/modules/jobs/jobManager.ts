import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { v4 as uuidv4 } from 'uuid';
import type { DatabaseSync } from 'node:sqlite';
import { logger } from '../../logger.ts';
import type { JobStatus, JobType, ServerConfig } from '../../types.ts';
import type { LibraryEnricher, MetadataRefreshMode } from '../metadata/libraryEnricher.ts';
import type { SupportedMetaLang } from '../metadata/tmdbProvider.ts';
import type { ServerPaths } from '../../config.ts';
import {
  isSubtitleFile,
  isVideoFile,
  normalizePathForCompare,
  normalizeTitleKey,
  parseMediaPath,
  parseSubtitleSidecarName,
} from '../scanner/filenameParser.ts';
import { runFfprobe, type ProbedMedia } from '../media_analysis/ffprobe.ts';
import type { TmdbProvider } from '../metadata/tmdbProvider.ts';

interface RunningJobHandle {
  jobId: string;
  jobType: JobType;
  abortController: AbortController;
}

export class JobManager {
  private readonly runningJobs = new Map<string, RunningJobHandle>();
  private readonly jobQueue: Array<{ jobId: string; jobType: JobType; run: (signal: AbortSignal) => Promise<void> }> = [];
  private readonly finishListeners: Array<(jobType: JobType) => void> = [];

  constructor(
    private readonly db: DatabaseSync,
    private readonly getConfig: () => ServerConfig,
    private readonly getPaths: () => ServerPaths,
    private readonly tmdb: TmdbProvider,
  ) {
    // Reconcile any interrupted jobs from a previous server crash
    try {
      const now = new Date().toISOString();
      this.db
        .prepare(
          `UPDATE background_jobs
           SET status = 'FAILED', error_code = 'SERVER_RESTARTED', message = 'Job interrupted by server restart', finished_at = ?
           WHERE status IN ('QUEUED', 'RUNNING', 'CANCELLING')`,
        )
        .run(now);
    } catch {
      // ignore
    }
  }

  /** Called after any job ends (completed, failed or cancelled), once it has left the running set. */
  public onJobFinished(listener: (jobType: JobType) => void): void {
    this.finishListeners.push(listener);
  }

  public stopAll(): void {
    for (const handle of this.runningJobs.values()) {
      handle.abortController.abort();
    }
    this.jobQueue.length = 0;
  }

  public cancelJob(jobId: string): boolean {
    const job = this.db.prepare('SELECT status FROM background_jobs WHERE id = ?').get(jobId) as
      | { status: JobStatus }
      | undefined;
    if (!job) return false;
    if (job.status === 'COMPLETED' || job.status === 'FAILED' || job.status === 'CANCELLED') {
      return false;
    }

    const now = new Date().toISOString();
    if (job.status === 'QUEUED') {
      const qIdx = this.jobQueue.findIndex((q) => q.jobId === jobId);
      if (qIdx >= 0) this.jobQueue.splice(qIdx, 1);
      this.db
        .prepare(
          `UPDATE background_jobs SET status = 'CANCELLED', cancel_requested_at = ?, finished_at = ?, message = 'Cancelled before start' WHERE id = ?`,
        )
        .run(now, now, jobId);
      return true;
    }

    this.db
      .prepare(`UPDATE background_jobs SET status = 'CANCELLING', cancel_requested_at = ?, message = 'Cancellation requested' WHERE id = ?`)
      .run(now, jobId);
    const handle = this.runningJobs.get(jobId);
    if (handle) {
      handle.abortController.abort();
    }
    return true;
  }

  private enqueue(jobType: JobType, parameters: Record<string, unknown>, runner: (jobId: string, signal: AbortSignal) => Promise<void>): string {
    const jobId = uuidv4();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO background_jobs (id, job_type, status, progress, message, parameters_json, result_json, created_at)
         VALUES (?, ?, 'QUEUED', 0, 'Queued', ?, '{}', ?)`,
      )
      .run(jobId, jobType, JSON.stringify(parameters), now);

    this.jobQueue.push({
      jobId,
      jobType,
      run: (signal) => runner(jobId, signal),
    });
    this.pumpQueue();
    return jobId;
  }

  private pumpQueue(): void {
    const cfg = this.getConfig();
    const runningByType = (type: JobType): number => {
      let count = 0;
      for (const h of this.runningJobs.values()) {
        if (h.jobType === type) count++;
      }
      return count;
    };

    for (let i = 0; i < this.jobQueue.length; ) {
      const item = this.jobQueue[i];
      const limit =
        item.jobType === 'SCAN'
          ? cfg.maxScanWorkers
          : item.jobType === 'OPTIMIZE'
            ? cfg.maxOptimizationJobs
            : item.jobType === 'METADATA'
              ? 1 // TMDB requests are throttled anyway; two refreshes would only race
              : cfg.maxFfprobeWorkers;

      if (runningByType(item.jobType) >= limit) {
        i++;
        continue;
      }

      this.jobQueue.splice(i, 1);
      const abortController = new AbortController();
      this.runningJobs.set(item.jobId, {
        jobId: item.jobId,
        jobType: item.jobType,
        abortController,
      });

      const startedAt = new Date().toISOString();
      this.db
        .prepare(`UPDATE background_jobs SET status = 'RUNNING', started_at = ?, message = 'Running' WHERE id = ?`)
        .run(startedAt, item.jobId);

      item
        .run(abortController.signal)
        .then(() => {
          const finishedAt = new Date().toISOString();
          const current = this.db
            .prepare('SELECT status FROM background_jobs WHERE id = ?')
            .get(item.jobId) as { status: JobStatus } | undefined;
          if (current && current.status !== 'CANCELLED' && current.status !== 'FAILED') {
            this.db
              .prepare(`UPDATE background_jobs SET status = 'COMPLETED', progress = 1, finished_at = ? WHERE id = ?`)
              .run(finishedAt, item.jobId);
          }
        })
        .catch((err) => {
          const finishedAt = new Date().toISOString();
          if (abortController.signal.aborted) {
            this.db
              .prepare(
                `UPDATE background_jobs SET status = 'CANCELLED', finished_at = ?, message = 'Cancelled by user' WHERE id = ?`,
              )
              .run(finishedAt, item.jobId);
          } else {
            const msg = err instanceof Error ? err.message : String(err);
            logger.error('jobs', 'JOB_FAILED', msg, item.jobId, { jobType: item.jobType });
            this.db
              .prepare(
                `UPDATE background_jobs SET status = 'FAILED', finished_at = ?, error_code = 'JOB_EXECUTION_ERROR', error_details = ?, message = ? WHERE id = ?`,
              )
              .run(finishedAt, msg, msg, item.jobId);
          }
        })
        .finally(() => {
          this.runningJobs.delete(item.jobId);
          this.pumpQueue();
          for (const listener of this.finishListeners) {
            try {
              listener(item.jobType);
            } catch {
              // a listener must never break the job queue
            }
          }
        });
    }
  }

  private updateProgress(jobId: string, progress: number, message: string, result?: Record<string, unknown>): void {
    if (result) {
      this.db
        .prepare(`UPDATE background_jobs SET progress = ?, message = ?, result_json = ? WHERE id = ?`)
        .run(Math.min(1, Math.max(0, progress)), message, JSON.stringify(result), jobId);
    } else {
      this.db
        .prepare(`UPDATE background_jobs SET progress = ?, message = ? WHERE id = ?`)
        .run(Math.min(1, Math.max(0, progress)), message, jobId);
    }
  }

  /**
   * Fills (MISSING) or refreshes (ALL) TMDB metadata and artwork for the whole library.
   * While a refresh is waiting to start, asking again returns that job instead of queueing another.
   */
  public startMetadataRefresh(enricher: LibraryEnricher, mode: MetadataRefreshMode, langs?: SupportedMetaLang[]): string {
    const queued = this.jobQueue.find((j) => j.jobType === 'METADATA');
    if (queued) {
      const row = this.db.prepare('SELECT parameters_json FROM background_jobs WHERE id = ?').get(queued.jobId) as
        | { parameters_json: string }
        | undefined;
      const queuedMode = row ? (JSON.parse(row.parameters_json || '{}') as { mode?: string }).mode : undefined;
      // A queued full refresh covers a request to fill gaps, not the other way round
      if (queuedMode === mode || queuedMode === 'ALL') return queued.jobId;
    }
    return this.enqueue('METADATA', { mode, langs: langs ?? null }, async (jobId, signal) => {
      const result = await enricher.refreshLibrary({
        mode,
        langs,
        signal,
        onProgress: (done, total, title) => {
          this.updateProgress(jobId, total > 0 ? done / total : 1, `${done}/${total} · ${title}`);
        },
      });
      this.updateProgress(
        jobId,
        1,
        `Done: ${result.items} items` + (result.failedItems ? `, ${result.failedItems} failed` : ''),
        { ...result },
      );
    });
  }

  public startLibraryScan(libraryId?: string, rootId?: string): string {
    return this.enqueue('SCAN', { libraryId: libraryId || null, rootId: rootId || null }, async (jobId, signal) => {
      await this.executeScanJob(jobId, signal, libraryId, rootId);
    });
  }

  private async executeScanJob(
    jobId: string,
    signal: AbortSignal,
    libraryId?: string,
    rootId?: string,
  ): Promise<void> {
    let query = `
      SELECT lr.*, l.name as library_name
      FROM library_roots lr
      JOIN libraries l ON l.id = lr.library_id
      WHERE lr.is_enabled = 1 AND l.is_enabled = 1
    `;
    const params: any[] = [];
    if (rootId) {
      query += ` AND lr.id = ?`;
      params.push(rootId);
    } else if (libraryId) {
      query += ` AND lr.library_id = ?`;
      params.push(libraryId);
    }

    const roots = this.db.prepare(query).all(...params) as Array<{
      id: string;
      library_id: string;
      path: string;
      normalized_path: string;
      content_hint: 'AUTO' | 'MOVIES' | 'SERIES' | 'ANIMATION';
      max_depth: number;
      exclude_patterns_json: string;
    }>;

    const summary = {
      rootsScanned: 0,
      rootsUnavailable: 0,
      filesDiscovered: 0,
      filesAnalyzed: 0,
      filesSkippedUnchanged: 0,
      filesMarkedMissing: 0,
      errors: [] as Array<{ path: string; error: string }>,
    };

    if (roots.length === 0) {
      this.updateProgress(jobId, 1, 'No enabled library roots to scan', summary);
      return;
    }

    for (let rIdx = 0; rIdx < roots.length; rIdx++) {
      if (signal.aborted) throw new Error('CANCELLED');
      const root = roots[rIdx];
      const baseProgress = rIdx / roots.length;

      // LIB-012: Check root availability before touching existing files
      let rootAccessible = false;
      try {
        const stat = fs.statSync(root.path);
        rootAccessible = stat.isDirectory();
      } catch {
        rootAccessible = false;
      }

      if (!rootAccessible) {
        summary.rootsUnavailable++;
        summary.errors.push({ path: root.path, error: 'Root path unavailable or drive disconnected' });
        logger.warn('scanner', 'ROOT_UNAVAILABLE', `Skipping unavailable root ${root.path}`, jobId);
        // Mark known files in this root UNAVAILABLE, NEVER MISSING
        this.db
          .prepare(`UPDATE media_files SET availability = 'UNAVAILABLE', updated_at = ? WHERE library_root_id = ? AND file_kind = 'ORIGINAL'`)
          .run(new Date().toISOString(), root.id);
        continue;
      }

      const excludePatterns: string[] = JSON.parse(root.exclude_patterns_json || '[]');
      const discoveredVideos: string[] = [];
      const discoveredSubtitles: string[] = [];
      let traversalHadErrors = false;

      const walk = (dir: string, depth: number) => {
        if (signal.aborted) return;
        if (depth > root.max_depth) return;

        let entries: fs.Dirent[];
        try {
          entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch (err) {
          traversalHadErrors = true;
          summary.errors.push({
            path: dir,
            error: err instanceof Error ? err.message : 'Directory read failed',
          });
          return;
        }

        for (const entry of entries) {
          if (signal.aborted) return;
          const fullPath = path.join(dir, entry.name);
          if (
            excludePatterns.some(
              (pat) => pat && (entry.name.toLowerCase().includes(pat.toLowerCase()) || fullPath.toLowerCase().includes(pat.toLowerCase())),
            )
          ) {
            continue;
          }

          if (entry.isDirectory()) {
            walk(fullPath, depth + 1);
          } else if (entry.isFile()) {
            if (isVideoFile(entry.name)) {
              discoveredVideos.push(fullPath);
            } else if (isSubtitleFile(entry.name)) {
              discoveredSubtitles.push(fullPath);
            }
          }
        }
      };

      this.updateProgress(jobId, baseProgress, `Traversing ${root.path}`, summary);
      walk(root.path, 0);

      if (signal.aborted) throw new Error('CANCELLED');

      const seenNormalizedPaths = new Set<string>();
      const cfg = this.getConfig();

      for (let fIdx = 0; fIdx < discoveredVideos.length; fIdx++) {
        if (signal.aborted) throw new Error('CANCELLED');
        const filePath = discoveredVideos[fIdx];
        const normPath = normalizePathForCompare(filePath);
        seenNormalizedPaths.add(normPath);
        summary.filesDiscovered++;

        const fileProgress = baseProgress + ((fIdx + 1) / Math.max(1, discoveredVideos.length)) * (1 / roots.length);
        this.updateProgress(jobId, fileProgress, `Scanning ${path.basename(filePath)}`, summary);

        let stat: fs.Stats;
        try {
          stat = fs.statSync(filePath);
        } catch (err) {
          summary.errors.push({
            path: filePath,
            error: err instanceof Error ? err.message : 'Stat failed',
          });
          continue;
        }

        const modIso = stat.mtime.toISOString();
        const now = new Date().toISOString();
        const existingFile = this.db
          .prepare('SELECT * FROM media_files WHERE normalized_path = ?')
          .get(normPath) as any;

        const unchanged =
          existingFile &&
          existingFile.file_size === stat.size &&
          existingFile.modified_at === modIso &&
          existingFile.analysis_version >= 1 &&
          existingFile.availability !== 'ANALYSIS_FAILED';

        let mediaFileId: string;
        if (unchanged) {
          mediaFileId = existingFile.id;
          summary.filesSkippedUnchanged++;
          this.db
            .prepare(`UPDATE media_files SET availability = 'AVAILABLE', last_seen_at = ?, updated_at = ? WHERE id = ?`)
            .run(now, now, mediaFileId);
        } else {
          // Run FFprobe
          let probed: ProbedMedia | null = null;
          let probeError: string | null = null;
          try {
            probed = await runFfprobe(cfg.ffprobePath, filePath);
            summary.filesAnalyzed++;
          } catch (err) {
            probeError = err instanceof Error ? err.message : String(err);
            summary.errors.push({ path: filePath, error: `FFprobe failed: ${probeError}` });
            logger.warn('media_analysis', 'FFPROBE_FAILED', probeError, jobId, { filePath });
          }

          if (existingFile) {
            mediaFileId = existingFile.id;
            this.db
              .prepare(
                `UPDATE media_files
                 SET file_path = ?, file_name = ?, file_size = ?, modified_at = ?,
                     duration_seconds = COALESCE(?, duration_seconds),
                     container = COALESCE(?, container),
                     availability = ?, analysis_version = ?, analysis_error = ?,
                     technical_info_json = ?, last_seen_at = ?, updated_at = ?
                 WHERE id = ?`,
              )
              .run(
                filePath,
                path.basename(filePath),
                stat.size,
                modIso,
                probed?.durationSeconds ?? null,
                probed?.container ?? null,
                probed ? 'AVAILABLE' : 'ANALYSIS_FAILED',
                probed ? 1 : 0,
                probeError,
                JSON.stringify(probed?.rawFormat || {}),
                now,
                now,
                mediaFileId,
              );
          } else {
            mediaFileId = uuidv4();
            this.db
              .prepare(
                `INSERT INTO media_files (
                  id, library_root_id, file_path, normalized_path, file_name,
                  file_size, modified_at, duration_seconds, container,
                  file_kind, availability, technical_info_json, analysis_version, analysis_error,
                  last_seen_at, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ORIGINAL', ?, ?, ?, ?, ?, ?, ?)`,
              )
              .run(
                mediaFileId,
                root.id,
                filePath,
                normPath,
                path.basename(filePath),
                stat.size,
                modIso,
                probed?.durationSeconds ?? null,
                probed?.container ?? null,
                probed ? 'AVAILABLE' : 'ANALYSIS_FAILED',
                JSON.stringify(probed?.rawFormat || {}),
                probed ? 1 : 0,
                probeError,
                now,
                now,
                now,
              );
          }

          if (probed) {
            this.saveStreams(mediaFileId, probed);
          }

          // Match to logical MediaItem/Episode unless manually locked
          const fileRow = this.db.prepare('SELECT media_item_id, episode_id FROM media_files WHERE id = ?').get(mediaFileId) as any;
          const lockedItem = fileRow?.media_item_id
            ? (this.db.prepare('SELECT manual_lock FROM media_items WHERE id = ?').get(fileRow.media_item_id) as { manual_lock: number } | undefined)
            : undefined;

          if (!lockedItem?.manual_lock) {
            await this.matchAndAttachFile(
              mediaFileId,
              filePath,
              root.path,
              root.library_id,
              root.content_hint,
              probed?.durationSeconds ?? null,
            );
          }
        }

        // Associate matching subtitle sidecars in the same directory
        this.associateSidecars(mediaFileId, filePath, discoveredSubtitles);
      }

      // Only mark missing if root was fully accessible and traversal succeeded without interruption
      if (!traversalHadErrors && !signal.aborted) {
        const knownOriginals = this.db
          .prepare(`SELECT id, normalized_path, availability FROM media_files WHERE library_root_id = ? AND file_kind = 'ORIGINAL'`)
          .all(root.id) as Array<{ id: string; normalized_path: string; availability: string }>;

        const now = new Date().toISOString();
        for (const row of knownOriginals) {
          if (!seenNormalizedPaths.has(row.normalized_path) && row.availability !== 'MISSING') {
            this.db
              .prepare(`UPDATE media_files SET availability = 'MISSING', updated_at = ? WHERE id = ?`)
              .run(now, row.id);
            summary.filesMarkedMissing++;
          }
        }
      }

      this.db
        .prepare(`UPDATE library_roots SET last_scan_at = ? WHERE id = ?`)
        .run(new Date().toISOString(), root.id);
      summary.rootsScanned++;
    }

    this.updateProgress(jobId, 1, 'Scan completed', summary);
    logger.info('scanner', 'SCAN_COMPLETED', 'Library scan finished', jobId, summary);
  }

  private saveStreams(mediaFileId: string, probed: ProbedMedia): void {
    this.db.prepare('DELETE FROM media_streams WHERE media_file_id = ?').run(mediaFileId);
    const stmt = this.db.prepare(`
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
        mediaFileId,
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
  }

  private associateSidecars(mediaFileId: string, videoPath: string, allSubs: string[]): void {
    const videoDir = path.dirname(videoPath);
    const videoExt = path.extname(videoPath);
    const videoStem = path.basename(videoPath, videoExt).toLowerCase();
    const now = new Date().toISOString();

    for (const subPath of allSubs) {
      if (path.dirname(subPath) !== videoDir) continue;
      const parsed = parseSubtitleSidecarName(path.basename(subPath));
      if (parsed.baseStem.toLowerCase() !== videoStem) continue;

      const normSub = normalizePathForCompare(subPath);
      const existing = this.db
        .prepare('SELECT id FROM subtitle_sidecars WHERE normalized_path = ?')
        .get(normSub) as { id: string } | undefined;

      if (existing) {
        this.db
          .prepare(
            `UPDATE subtitle_sidecars SET media_file_id = ?, language = ?, is_sdh = ?, is_forced = ?, availability = 'AVAILABLE' WHERE id = ?`,
          )
          .run(mediaFileId, parsed.language, parsed.isSdh ? 1 : 0, parsed.isForced ? 1 : 0, existing.id);
      } else {
        this.db
          .prepare(
            `INSERT INTO subtitle_sidecars (id, media_file_id, file_path, normalized_path, file_name, language, format, is_sdh, is_forced, availability, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'AVAILABLE', ?)`,
          )
          .run(
            uuidv4(),
            mediaFileId,
            subPath,
            normSub,
            path.basename(subPath),
            parsed.language,
            parsed.format,
            parsed.isSdh ? 1 : 0,
            parsed.isForced ? 1 : 0,
            now,
          );
      }
    }
  }

  private async matchAndAttachFile(
    mediaFileId: string,
    filePath: string,
    rootPath: string,
    libraryId: string,
    contentHint: 'AUTO' | 'MOVIES' | 'SERIES' | 'ANIMATION',
    durationSeconds: number | null,
  ): Promise<void> {
    const parsed = parseMediaPath(filePath, rootPath, contentHint);
    const now = new Date().toISOString();
    const isAnimation = contentHint === 'ANIMATION' ? 1 : 0;

    // Look for existing logical MediaItem by normalized title + type (and year for movies)
    const candidates = this.db
      .prepare('SELECT * FROM media_items WHERE type = ?')
      .all(parsed.mediaType) as any[];

    let matchedItem = candidates.find((item) => {
      const sameTitle = normalizeTitleKey(item.title) === parsed.normalizedTitle;
      if (!sameTitle) return false;
      if (parsed.mediaType === 'MOVIE' && parsed.year && item.year) {
        return Math.abs(item.year - parsed.year) <= 1;
      }
      return true;
    });

    if (!matchedItem) {
      // Optionally query TMDB if configured
      let tmdbData: any = null;
      if (this.tmdb.isConfigured()) {
        const hits = await this.tmdb.search(parsed.title, parsed.mediaType, parsed.year);
        if (hits.length > 0) {
          tmdbData = hits[0];
          // Check if another item already owns this tmdbId
          const byTmdb = this.db
            .prepare('SELECT * FROM media_items WHERE type = ? AND tmdb_id = ?')
            .get(parsed.mediaType, tmdbData.tmdbId) as any;
          if (byTmdb) matchedItem = byTmdb;
        }
      }

      if (!matchedItem) {
        const itemId = uuidv4();
        let posterAssetId: string | null = null;
        let backdropAssetId: string | null = null;
        if (tmdbData) {
          posterAssetId = await this.tmdb.cacheArtwork(this.db, 'POSTER', tmdbData.posterPath);
          backdropAssetId = await this.tmdb.cacheArtwork(this.db, 'BACKDROP', tmdbData.backdropPath);
        }

        const itemTitle = tmdbData?.title || parsed.title;
        const itemYear = tmdbData?.year || parsed.year;
        const itemIsAnim = tmdbData?.isAnimation ? 1 : isAnimation;
        const matchStatus = tmdbData ? 'MATCHED' : parsed.confidence === 'HIGH' ? 'MATCHED' : 'UNCERTAIN';

        this.db
          .prepare(
            `INSERT INTO media_items (
              id, library_id, type, title, original_title, overview, release_date, year,
              runtime_seconds, poster_asset_id, backdrop_asset_id, original_language,
              is_animation, genres_json, tmdb_id, match_status, manual_lock, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
          )
          .run(
            itemId,
            libraryId,
            parsed.mediaType,
            itemTitle,
            tmdbData?.originalTitle || itemTitle,
            tmdbData?.overview || '',
            tmdbData?.releaseDate || null,
            itemYear,
            durationSeconds ? Math.round(durationSeconds) : null,
            posterAssetId,
            backdropAssetId,
            tmdbData?.originalLanguage || null,
            itemIsAnim,
            JSON.stringify(tmdbData?.genres || (itemIsAnim ? ['Animation'] : [])),
            tmdbData?.tmdbId || null,
            matchStatus,
            now,
            now,
          );

        matchedItem = this.db.prepare('SELECT * FROM media_items WHERE id = ?').get(itemId);
      }
    } else if (isAnimation && !matchedItem.is_animation) {
      this.db.prepare('UPDATE media_items SET is_animation = 1, updated_at = ? WHERE id = ?').run(now, matchedItem.id);
    }

    let episodeId: string | null = null;
    if (parsed.mediaType === 'SERIES' && parsed.seasonNumber !== null && parsed.episodeNumber !== null) {
      let season = this.db
        .prepare('SELECT * FROM seasons WHERE series_id = ? AND season_number = ?')
        .get(matchedItem.id, parsed.seasonNumber) as any;

      if (!season) {
        const seasonId = uuidv4();
        this.db
          .prepare('INSERT INTO seasons (id, series_id, season_number, name, overview) VALUES (?, ?, ?, ?, ?)')
          .run(seasonId, matchedItem.id, parsed.seasonNumber, `Season ${parsed.seasonNumber}`, '');
        season = { id: seasonId };
      }

      let episode = this.db
        .prepare('SELECT * FROM episodes WHERE series_id = ? AND season_id = ? AND episode_number = ?')
        .get(matchedItem.id, season.id, parsed.episodeNumber) as any;

      if (!episode) {
        const epId = uuidv4();
        this.db
          .prepare(
            'INSERT INTO episodes (id, series_id, season_id, episode_number, title, overview, runtime_seconds) VALUES (?, ?, ?, ?, ?, ?, ?)',
          )
          .run(
            epId,
            matchedItem.id,
            season.id,
            parsed.episodeNumber,
            parsed.episodeTitle || `Episode ${parsed.episodeNumber}`,
            '',
            durationSeconds ? Math.round(durationSeconds) : null,
          );
        episode = { id: epId };
      }
      episodeId = episode.id;
    }

    this.db
      .prepare('UPDATE media_files SET media_item_id = ?, episode_id = ?, updated_at = ? WHERE id = ?')
      .run(matchedItem.id, episodeId, now, mediaFileId);
  }

  public startOptimizationJob(sourceMediaFileId: string): string {
    const source = this.db.prepare('SELECT * FROM media_files WHERE id = ?').get(sourceMediaFileId) as any;
    if (!source) {
      throw new Error('Source MediaFile not found');
    }

    return this.enqueue('OPTIMIZE', { sourceMediaFileId }, async (jobId, signal) => {
      const cfg = this.getConfig();
      const paths = this.getPaths();

      const item = source.media_item_id
        ? (this.db.prepare('SELECT * FROM media_items WHERE id = ?').get(source.media_item_id) as any)
        : null;

      const subDir =
        item?.type === 'SERIES'
          ? paths.optimizedSeriesDir
          : item?.type === 'MOVIE'
            ? paths.optimizedMoviesDir
            : paths.optimizedOtherDir;
      fs.mkdirSync(subDir, { recursive: true });

      const baseName = path.basename(source.file_name, path.extname(source.file_name));
      const outPath = path.join(subDir, `${baseName}.optimized.${source.id.slice(0, 8)}.mp4`);

      // Preserve text subtitles via mov_text (TRACK-008)
      const streams = this.db
        .prepare('SELECT * FROM media_streams WHERE media_file_id = ? ORDER BY stream_index ASC')
        .all(sourceMediaFileId) as any[];
      const textSubs = streams.filter((s) => s.stream_type === 'SUBTITLE' && s.is_text_subtitle === 1);

      const args: string[] = [
        '-hide_banner',
        '-loglevel',
        'warning',
        '-y',
        '-i',
        source.file_path,
        '-map',
        '0:v:0',
        '-map',
        '0:a',
      ];

      for (const sub of textSubs) {
        args.push('-map', `0:${sub.stream_index}`);
      }

      args.push(
        '-c:v',
        'libx264',
        '-preset',
        cfg.optimizationProfile.preset || 'veryfast',
        '-crf',
        String(cfg.optimizationProfile.crf || 21),
        '-pix_fmt',
        'yuv420p',
        '-vf',
        `scale='min(${cfg.optimizationProfile.maxWidth || 1920},iw)':-2`,
        '-c:a',
        'aac',
        '-ac',
        '2',
        '-b:a',
        `${cfg.optimizationProfile.audioBitrateKbps || 160}k`,
      );

      if (textSubs.length > 0) {
        args.push('-c:s', 'mov_text');
      }

      // Machine-readable progress on stdout (out_time_us=..., speed=...) instead of the human status line
      args.push('-movflags', '+faststart', '-progress', 'pipe:1', '-nostats', outPath);

      // FFmpeg's share of the job runs from 10% to 85%; probing and registering the copy take the rest
      const durationSec = Number(source.duration_seconds) || 0;
      let lastReportAt = 0;
      let lastReported = 0.1;
      let speed: string | null = null;
      const reportEncodeProgress = (outTimeSec: number) => {
        if (durationSec <= 0) return;
        const fraction = Math.min(1, Math.max(0, outTimeSec / durationSec));
        const progress = 0.1 + fraction * 0.75;
        const now = Date.now();
        if (now - lastReportAt < 2000 && progress - lastReported < 0.01) return;
        lastReportAt = now;
        lastReported = progress;
        const speedNum = speed ? Number.parseFloat(speed) : NaN;
        const hasSpeed = Number.isFinite(speedNum) && speedNum > 0;
        // Time left of the encode at the current speed; the admin counts it down from etaAt between updates
        const etaSeconds = hasSpeed ? Math.max(0, Math.round((durationSec - outTimeSec) / speedNum)) : null;
        const speedText = hasSpeed ? `, ${speedNum.toFixed(2)}x` : '';
        this.updateProgress(jobId, progress, `Optimizing ${source.file_name} (${Math.round(fraction * 100)}%${speedText})`, {
          sourceMediaFileId,
          targetPath: outPath,
          etaSeconds,
          etaAt: new Date(now).toISOString(),
        });
      };

      this.updateProgress(jobId, 0.1, `Optimizing ${source.file_name}`, {
        sourceMediaFileId,
        targetPath: outPath,
      });

      await new Promise<void>((resolve, reject) => {
        const proc = spawn(cfg.ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
        let progressBuf = '';
        proc.stdout?.on('data', (d: Buffer) => {
          progressBuf += d.toString('utf-8');
          const lines = progressBuf.split(/\r?\n/);
          progressBuf = lines.pop() ?? '';
          for (const line of lines) {
            const eq = line.indexOf('=');
            if (eq < 0) continue;
            const key = line.slice(0, eq).trim();
            const value = line.slice(eq + 1).trim();
            if (key === 'speed') {
              speed = value;
            } else if (key === 'out_time_us' || key === 'out_time_ms') {
              // Despite its name, out_time_ms is in microseconds as well
              const us = Number(value);
              if (Number.isFinite(us) && us > 0) reportEncodeProgress(us / 1_000_000);
            }
          }
        });
        let stderr = '';
        proc.stderr?.on('data', (d: Buffer) => {
          stderr = (stderr + d.toString('utf-8')).slice(-4000);
        });
        const onAbort = () => {
          try {
            proc.kill('SIGTERM');
          } catch {
            // ignore
          }
        };
        signal.addEventListener('abort', onAbort, { once: true });

        proc.on('exit', (code) => {
          signal.removeEventListener('abort', onAbort);
          if (signal.aborted) {
            try {
              if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
            } catch {
              // ignore
            }
            reject(new Error('CANCELLED'));
            return;
          }
          if (code === 0) {
            resolve();
          } else {
            reject(new Error(`Optimization FFmpeg exited ${code}: ${stderr.slice(-300)}`));
          }
        });
        proc.on('error', reject);
      });

      this.updateProgress(jobId, 0.85, 'Probing optimized copy');
      const probed = await runFfprobe(cfg.ffprobePath, outPath);
      const stat = fs.statSync(outPath);
      const now = new Date().toISOString();
      const optId = uuidv4();
      const normOut = normalizePathForCompare(outPath);

      this.db
        .prepare(
          `INSERT INTO media_files (
            id, library_root_id, media_item_id, episode_id, file_path, normalized_path, file_name,
            file_size, modified_at, duration_seconds, container, file_kind, availability,
            derived_from_media_file_id, technical_info_json, analysis_version, last_seen_at, created_at, updated_at
          ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPTIMIZED', 'AVAILABLE', ?, ?, 1, ?, ?, ?)`,
        )
        .run(
          optId,
          source.media_item_id,
          source.episode_id,
          outPath,
          normOut,
          path.basename(outPath),
          stat.size,
          stat.mtime.toISOString(),
          probed.durationSeconds,
          probed.container,
          source.id,
          JSON.stringify(probed.rawFormat),
          now,
          now,
          now,
        );

      this.saveStreams(optId, probed);
      this.updateProgress(jobId, 1, 'Optimization complete', {
        sourceMediaFileId,
        optimizedMediaFileId: optId,
        sourceSizeBytes: source.file_size,
        optimizedSizeBytes: stat.size,
        targetPath: outPath,
      });
    });
  }
}
