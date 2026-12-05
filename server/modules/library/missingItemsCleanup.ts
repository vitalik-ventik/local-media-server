import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { logger } from '../../logger.ts';
import type { ArtworkMaintenance } from '../artwork/artworkMaintenance.ts';

/** A catalog item none of whose original files is left on disk. */
export interface MissingItemSummary {
  id: string;
  type: 'MOVIE' | 'SERIES';
  title: string;
  year: number | null;
  missingFileCount: number;
  optimizedCopyCount: number;
  optimizedCopyBytes: number;
}

export interface MissingItemsCleanupResult {
  removedItems: number;
  removedOptimizedCopies: number;
  freedOptimizedBytes: number;
  removedArtwork: number;
  removedMetadataCacheFiles: number;
  errors: string[];
}

/**
 * An item counts as missing when it has no original file that a scan still finds: every original is
 * MISSING (deleted from disk). Files of a library folder that is only unreachable right now are
 * UNAVAILABLE and keep their item.
 */
const MISSING_ITEM_SQL = `NOT EXISTS (
  SELECT 1 FROM media_files o
  WHERE o.media_item_id = mi.id AND o.file_kind = 'ORIGINAL' AND o.availability <> 'MISSING'
)`;

/**
 * Removes catalog items whose files were deleted from disk, together with everything kept for them:
 * optimized copies (records and files), seasons, episodes, localized metadata and cast, watch progress,
 * remembered track choices, artwork nothing else uses and cached TMDB responses.
 */
export class MissingItemsCleanup {
  constructor(
    private readonly db: DatabaseSync,
    private readonly metadataCacheDir: string,
    private readonly artworkMaintenance: Pick<ArtworkMaintenance, 'cleanup'> | null,
  ) {}

  listMissingItems(): MissingItemSummary[] {
    const rows = this.db
      .prepare(
        `SELECT mi.id, mi.type, mi.title, mi.year,
                (SELECT COUNT(*) FROM media_files f WHERE f.media_item_id = mi.id AND f.file_kind = 'ORIGINAL') AS missing_file_count
         FROM media_items mi
         WHERE ${MISSING_ITEM_SQL}
         ORDER BY mi.title ASC`,
      )
      .all() as Array<{ id: string; type: 'MOVIE' | 'SERIES'; title: string; year: number | null; missing_file_count: number }>;
    return rows.map((r) => {
      const copies = this.optimizedCopiesOf(r.id);
      return {
        id: r.id,
        type: r.type,
        title: r.title,
        year: r.year,
        missingFileCount: r.missing_file_count,
        optimizedCopyCount: copies.length,
        optimizedCopyBytes: copies.reduce((sum, c) => sum + (Number(c.file_size) || 0), 0),
      };
    });
  }

  /** Removes the given items (all missing items when no ids are given). Items that are not missing are skipped. */
  purge(itemIds?: string[]): MissingItemsCleanupResult {
    const result: MissingItemsCleanupResult = {
      removedItems: 0,
      removedOptimizedCopies: 0,
      freedOptimizedBytes: 0,
      removedArtwork: 0,
      removedMetadataCacheFiles: 0,
      errors: [],
    };
    const missing = this.listMissingItems();
    const wanted = itemIds ? new Set(itemIds) : null;
    const targets = missing.filter((m) => !wanted || wanted.has(m.id));
    const releasedArtwork = new Set<string>();

    for (const target of targets) {
      const item = this.db.prepare('SELECT * FROM media_items WHERE id = ?').get(target.id) as any;
      if (!item) continue;

      // Artwork that may become unused once the item is gone
      for (const id of [item.poster_asset_id, item.backdrop_asset_id]) if (id) releasedArtwork.add(id);
      for (const r of this.db.prepare('SELECT poster_asset_id FROM seasons WHERE series_id = ?').all(item.id) as any[]) {
        if (r.poster_asset_id) releasedArtwork.add(r.poster_asset_id);
      }
      for (const r of this.db.prepare('SELECT still_asset_id FROM episodes WHERE series_id = ?').all(item.id) as any[]) {
        if (r.still_asset_id) releasedArtwork.add(r.still_asset_id);
      }
      for (const r of this.db
        .prepare('SELECT cast_json FROM media_item_localizations WHERE media_item_id = ?')
        .all(item.id) as any[]) {
        try {
          for (const c of JSON.parse(r.cast_json || '[]') as Array<{ profileAssetId?: string | null }>) {
            if (c?.profileAssetId) releasedArtwork.add(c.profileAssetId);
          }
        } catch {
          // a broken cast entry refers to nothing
        }
      }

      // Optimized copies: files first, so a copy that cannot be deleted keeps its record and the item
      const copies = this.optimizedCopiesOf(item.id);
      let copiesFailed = false;
      for (const copy of copies) {
        try {
          fs.rmSync(copy.file_path, { force: true });
          result.removedOptimizedCopies++;
          result.freedOptimizedBytes += Number(copy.file_size) || 0;
        } catch (err) {
          copiesFailed = true;
          result.errors.push(`${copy.file_path}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      if (copiesFailed) continue;

      this.db.exec('BEGIN');
      try {
        const copyIds = copies.map((c) => c.id);
        const delFile = this.db.prepare('DELETE FROM media_files WHERE id = ?');
        for (const id of copyIds) delFile.run(id);
        // Streams, sidecars and playback sessions of the files go with them (ON DELETE CASCADE)
        this.db.prepare('DELETE FROM media_files WHERE media_item_id = ?').run(item.id);
        this.db
          .prepare(`DELETE FROM track_preferences WHERE scope_type IN ('MOVIE', 'SERIES') AND scope_id = ?`)
          .run(item.id);
        // Seasons, episodes, localizations and watch progress go with the item (ON DELETE CASCADE)
        this.db.prepare('DELETE FROM media_items WHERE id = ?').run(item.id);
        this.db.exec('COMMIT');
      } catch (err) {
        this.db.exec('ROLLBACK');
        result.errors.push(`${item.title}: ${err instanceof Error ? err.message : String(err)}`);
        continue;
      }
      result.removedItems++;
      result.removedMetadataCacheFiles += this.removeMetadataCache(item);
      logger.info('library', 'MISSING_ITEM_REMOVED', `Removed missing catalog item ${item.title}`, item.id, {
        type: item.type,
        optimizedCopies: copies.length,
      });
    }

    if (this.artworkMaintenance && releasedArtwork.size > 0) {
      try {
        result.removedArtwork = this.artworkMaintenance.cleanup(Date.now(), releasedArtwork).removedAssets;
      } catch (err) {
        result.errors.push(`artwork: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return result;
  }

  /** Optimized copies made from the item's files, or recorded for the item itself. */
  private optimizedCopiesOf(itemId: string): Array<{ id: string; file_path: string; file_size: number }> {
    return this.db
      .prepare(
        `SELECT DISTINCT c.id, c.file_path, c.file_size
         FROM media_files c
         LEFT JOIN media_files src ON src.id = c.derived_from_media_file_id
         WHERE c.file_kind = 'OPTIMIZED' AND (c.media_item_id = ? OR src.media_item_id = ?)`,
      )
      .all(itemId, itemId) as Array<{ id: string; file_path: string; file_size: number }>;
  }

  /** Cached TMDB responses of the item, unless another item still uses the same TMDB entry. */
  private removeMetadataCache(item: { type: string; tmdb_id: number | null }): number {
    const tmdbId = Number(item.tmdb_id);
    if (!Number.isInteger(tmdbId) || tmdbId <= 0) return 0;
    const stillUsed = this.db
      .prepare('SELECT 1 FROM media_items WHERE type = ? AND tmdb_id = ? LIMIT 1')
      .get(item.type, tmdbId);
    if (stillUsed) return 0;
    const patterns =
      item.type === 'SERIES'
        ? [new RegExp(`^tmdb-series-${tmdbId}(-[a-z]{2})?\\.json$`), new RegExp(`^tmdb-season-${tmdbId}-\\d+(-[a-z]{2})?\\.json$`)]
        : [new RegExp(`^tmdb-movie-${tmdbId}(-[a-z]{2})?\\.json$`)];
    let removed = 0;
    let names: string[] = [];
    try {
      names = fs.readdirSync(this.metadataCacheDir);
    } catch {
      return 0;
    }
    for (const name of names) {
      if (!patterns.some((p) => p.test(name))) continue;
      try {
        fs.rmSync(path.join(this.metadataCacheDir, name), { force: true });
        removed++;
      } catch {
        // a cache file that cannot be removed now is harmless
      }
    }
    return removed;
  }
}
