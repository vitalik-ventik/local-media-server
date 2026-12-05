import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { logger } from '../../logger.ts';
import { ARTWORK_WIDTH_BUCKETS, type ArtworkResizer } from './artworkResizer.ts';

/**
 * Widths made ahead of time, per asset type. They are the buckets the TV app asks for
 * on a 1080p box at the default density (2 px per dp): poster cards 120 dp -> 240,
 * detail posters 112–170 dp -> 240/480, cast 92–114 dp -> 240, Continue Watching
 * stills 208 dp -> 480, the home backdrop 640 dp -> 1280, episode stills 196 dp -> 480.
 * Any other width is still made on the first request.
 */
export const PREWARM_WIDTHS: Record<string, readonly number[]> = {
  POSTER: [240, 480],
  BACKDROP: [480, 1280],
  STILL: [480],
  PROFILE: [240],
};

/** Artwork younger than this is never deleted: a scan may have cached it and not yet linked it. */
const UNUSED_GRACE_MS = 24 * 60 * 60 * 1000;
const STALE_TMP_MS = 60 * 60 * 1000;
const DAILY_MS = 24 * 60 * 60 * 1000;
const STARTUP_DELAY_MS = 30 * 1000;
const AFTER_JOB_DELAY_MS = 10 * 1000;

const RESIZED_NAME = /^([A-Za-z0-9_-]+)_w(\d+)\.jpg$/;

export interface ArtworkCleanupResult {
  removedAssets: number;
  removedOrphanFiles: number;
  removedResizedCopies: number;
}

interface AssetRow {
  id: string;
  asset_type: string;
  local_path: string;
  created_at: string;
}

/**
 * Keeps the artwork cache useful and bounded:
 * - prewarm(): makes the downscaled copies TV clients ask for, in the background;
 * - cleanup(): removes artwork nothing refers to any more, files no record points to,
 *   and downscaled copies of removed artwork.
 * Only files inside the server's own artwork cache folders are ever deleted.
 */
export class ArtworkMaintenance {
  private prewarmRunning = false;
  private prewarmAgain = false;
  private timers: NodeJS.Timeout[] = [];
  private afterJobTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: DatabaseSync,
    private readonly resizer: ArtworkResizer,
    /** Folders holding original artwork (posters, backdrops, profiles). */
    private readonly originalDirs: string[],
    private readonly resizedDir: string,
  ) {}

  /** Cleanup and prewarm shortly after start, then once a day. */
  start(): void {
    const runAll = () => {
      void this.runCleanup().then(() => this.prewarm());
    };
    const startup = setTimeout(runAll, STARTUP_DELAY_MS);
    const daily = setInterval(runAll, DAILY_MS);
    startup.unref();
    daily.unref();
    this.timers.push(startup, daily);
  }

  stop(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    if (this.afterJobTimer) clearTimeout(this.afterJobTimer);
    this.afterJobTimer = null;
  }

  /** After a scan or metadata job: prewarm new artwork once things settle (several jobs in a row run it once). */
  schedulePrewarm(): void {
    if (this.afterJobTimer) clearTimeout(this.afterJobTimer);
    this.afterJobTimer = setTimeout(() => {
      this.afterJobTimer = null;
      void this.prewarm();
    }, AFTER_JOB_DELAY_MS);
    this.afterJobTimer.unref();
  }

  /** Ids of every artwork asset some item, season, episode or cast entry still points to. */
  referencedAssetIds(): Set<string> {
    const ids = new Set<string>();
    const add = (v: unknown) => {
      if (typeof v === 'string' && v) ids.add(v);
    };
    const items = this.db
      .prepare('SELECT poster_asset_id, backdrop_asset_id FROM media_items')
      .all() as Array<{ poster_asset_id: string | null; backdrop_asset_id: string | null }>;
    for (const r of items) {
      add(r.poster_asset_id);
      add(r.backdrop_asset_id);
    }
    const seasons = this.db.prepare('SELECT poster_asset_id FROM seasons').all() as Array<{
      poster_asset_id: string | null;
    }>;
    for (const r of seasons) add(r.poster_asset_id);
    const episodes = this.db.prepare('SELECT still_asset_id FROM episodes').all() as Array<{
      still_asset_id: string | null;
    }>;
    for (const r of episodes) add(r.still_asset_id);
    const locs = this.db.prepare('SELECT cast_json FROM media_item_localizations').all() as Array<{
      cast_json: string | null;
    }>;
    for (const r of locs) {
      try {
        const cast = JSON.parse(r.cast_json || '[]') as Array<{ profileAssetId?: string | null }>;
        for (const c of cast) add(c?.profileAssetId);
      } catch {
        // a broken cast entry refers to nothing
      }
    }
    return ids;
  }

  /** Makes the copies in PREWARM_WIDTHS for all artwork in use. Returns how many it checked. */
  async prewarm(): Promise<number> {
    if (this.prewarmRunning) {
      this.prewarmAgain = true;
      return 0;
    }
    this.prewarmRunning = true;
    let checked = 0;
    try {
      do {
        this.prewarmAgain = false;
        const referenced = this.referencedAssetIds();
        const assets = this.db
          .prepare('SELECT id, asset_type, local_path, created_at FROM artwork_assets')
          .all() as unknown as AssetRow[];
        for (const asset of assets) {
          if (!referenced.has(asset.id)) continue;
          for (const width of PREWARM_WIDTHS[asset.asset_type] ?? []) {
            // One at a time, so a TV asking for artwork right now still gets a free slot
            await this.resizer.getResized(asset.id, path.resolve(asset.local_path), width);
            checked++;
          }
        }
      } while (this.prewarmAgain);
    } catch (err) {
      logger.warn('artwork', 'ARTWORK_PREWARM_FAILED', err instanceof Error ? err.message : String(err));
    } finally {
      this.prewarmRunning = false;
    }
    return checked;
  }

  private async runCleanup(): Promise<void> {
    try {
      const result = this.cleanup();
      if (result.removedAssets || result.removedOrphanFiles || result.removedResizedCopies) {
        logger.info('artwork', 'ARTWORK_CLEANUP', 'Removed unused artwork from the cache', null, { ...result });
      }
    } catch (err) {
      logger.warn('artwork', 'ARTWORK_CLEANUP_FAILED', err instanceof Error ? err.message : String(err));
    }
  }

  /**
   * @param releasedAssetIds artwork that just lost its owner (a removed catalog item): removed right away
   *   when nothing else refers to it, without the grace period that protects artwork of a running scan.
   */
  cleanup(now: number = Date.now(), releasedAssetIds: ReadonlySet<string> = new Set()): ArtworkCleanupResult {
    const result: ArtworkCleanupResult = { removedAssets: 0, removedOrphanFiles: 0, removedResizedCopies: 0 };
    const referenced = this.referencedAssetIds();

    // 1. Artwork records nothing points to any more (and old enough not to be mid-scan)
    const assets = this.db
      .prepare('SELECT id, asset_type, local_path, created_at FROM artwork_assets')
      .all() as unknown as AssetRow[];
    const deleteAsset = this.db.prepare('DELETE FROM artwork_assets WHERE id = ?');
    const keptPaths = new Set<string>();
    const keptIds = new Set<string>();
    for (const asset of assets) {
      const created = Date.parse(asset.created_at);
      const oldEnough = Number.isFinite(created) && now - created > UNUSED_GRACE_MS;
      if (!referenced.has(asset.id) && (oldEnough || releasedAssetIds.has(asset.id))) {
        deleteAsset.run(asset.id);
        if (this.isInside(asset.local_path, this.originalDirs)) fs.rmSync(asset.local_path, { force: true });
        result.removedAssets++;
      } else {
        keptIds.add(asset.id);
        keptPaths.add(this.pathKey(asset.local_path));
      }
    }

    // 2. Files in the artwork folders that no record points to
    for (const dir of this.originalDirs) {
      for (const name of this.listFiles(dir)) {
        const full = path.join(dir, name);
        if (keptPaths.has(this.pathKey(full))) continue;
        if (!this.olderThan(full, UNUSED_GRACE_MS, now)) continue;
        fs.rmSync(full, { force: true });
        result.removedOrphanFiles++;
      }
    }

    // 3. Downscaled copies of removed artwork, unknown widths and leftovers of interrupted resizes
    const buckets = new Set<number>(ARTWORK_WIDTH_BUCKETS);
    for (const name of this.listFiles(this.resizedDir)) {
      const full = path.join(this.resizedDir, name);
      if (name.endsWith('.tmp.jpg')) {
        if (this.olderThan(full, STALE_TMP_MS, now)) {
          fs.rmSync(full, { force: true });
          result.removedResizedCopies++;
        }
        continue;
      }
      const m = RESIZED_NAME.exec(name);
      if (m && keptIds.has(m[1]) && buckets.has(Number(m[2]))) continue;
      fs.rmSync(full, { force: true });
      result.removedResizedCopies++;
    }
    return result;
  }

  private listFiles(dir: string): string[] {
    try {
      return fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => e.name);
    } catch {
      return [];
    }
  }

  private olderThan(file: string, ageMs: number, now: number): boolean {
    const st = fs.statSync(file, { throwIfNoEntry: false });
    return !!st && now - st.mtimeMs > ageMs;
  }

  private pathKey(p: string): string {
    const resolved = path.resolve(p);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  }

  private isInside(file: string, dirs: string[]): boolean {
    const key = this.pathKey(file);
    return dirs.some((d) => key.startsWith(this.pathKey(d) + path.sep));
  }
}
