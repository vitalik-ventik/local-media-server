import fs from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { logger } from '../../logger.ts';
import {
  normalizeMetaLang,
  type ArtworkAssetType,
  type SupportedMetaLang,
  type TmdbFetchOptions,
  type TmdbProvider,
} from './tmdbProvider.ts';

export type MetadataRefreshMode = 'MISSING' | 'ALL';

export interface LocalizationRow {
  title: string;
  overview: string;
  cast_json: string;
}

export interface LibraryRefreshResult {
  items: number;
  failedItems: number;
  languages: SupportedMetaLang[];
}

/** TMDB's placeholder names for untranslated episodes ("Episode 3", "Серия 3"): the file name is better. */
const GENERIC_EPISODE_NAME = /^(episode|серия|серія|епізод|эпизод)\s*\d+$/i;

/**
 * Fills the library with what TMDB knows, so clients never wait for it:
 * - per item and language: title, description and cast (with photos);
 * - per series: season posters, episode stills and episode names/descriptions;
 * - artwork files that went missing from disk are downloaded again.
 * TMDB answers are cached on disk by TmdbProvider, so a run that finds nothing
 * missing makes no network requests.
 */
export class LibraryEnricher {
  constructor(
    private readonly db: DatabaseSync,
    private readonly tmdb: TmdbProvider,
    private readonly getDefaultLang: () => string,
  ) {}

  /** The UI language plus every language a client has asked for so far. */
  languages(): SupportedMetaLang[] {
    const langs = new Set<SupportedMetaLang>([normalizeMetaLang(this.getDefaultLang())]);
    const rows = this.db.prepare('SELECT DISTINCT lang FROM media_item_localizations').all() as Array<{ lang: string }>;
    for (const r of rows) langs.add(normalizeMetaLang(r.lang));
    return [...langs];
  }

  /**
   * Title, description and cast of one item in [lang]; matches the item on TMDB first if a key
   * was added after it was scanned. With [options.refresh] TMDB is asked again (not for items
   * an admin locked).
   */
  async ensureItem(
    item: any,
    lang: SupportedMetaLang,
    options: TmdbFetchOptions = {},
  ): Promise<{ item: any; loc: LocalizationRow | undefined }> {
    let workingItem = item;
    const refresh = !!options.refresh && !workingItem.manual_lock;
    let loc = refresh
      ? undefined
      : (this.db
          .prepare('SELECT * FROM media_item_localizations WHERE media_item_id = ? AND lang = ?')
          .get(workingItem.id, lang) as LocalizationRow | undefined);

    // Best-effort match if TMDB key was added after initial library scan
    if (!workingItem.tmdb_id && !workingItem.manual_lock && this.tmdb.isConfigured()) {
      const hits = await this.tmdb.search(workingItem.title, workingItem.type, workingItem.year, lang);
      if (hits.length > 0 && hits[0].tmdbId) {
        const hit = hits[0];
        const newPosterId = workingItem.poster_asset_id
          ? null
          : await this.tmdb.cacheArtwork(this.db, 'POSTER', hit.posterPath);
        const newBackdropId = workingItem.backdrop_asset_id
          ? null
          : await this.tmdb.cacheArtwork(this.db, 'BACKDROP', hit.backdropPath);
        this.db
          .prepare(
            `UPDATE media_items
             SET tmdb_id = ?,
                 poster_asset_id = COALESCE(poster_asset_id, ?),
                 backdrop_asset_id = COALESCE(backdrop_asset_id, ?),
                 match_status = 'MATCHED',
                 updated_at = ?
             WHERE id = ?`,
          )
          .run(hit.tmdbId, newPosterId, newBackdropId, new Date().toISOString(), workingItem.id);
        workingItem = this.db.prepare('SELECT * FROM media_items WHERE id = ?').get(workingItem.id) as any;
      }
    }

    if (!loc && workingItem.tmdb_id && this.tmdb.isConfigured()) {
      const details = await this.tmdb.getDetails(Number(workingItem.tmdb_id), workingItem.type, lang, { refresh });
      if (details) {
        // TMDB says it is animation: file it under Cartoons (an admin's own choice is kept).
        if (details.isAnimation && !workingItem.is_animation && !workingItem.manual_lock) {
          this.db
            .prepare('UPDATE media_items SET is_animation = 1, updated_at = ? WHERE id = ?')
            .run(new Date().toISOString(), workingItem.id);
          workingItem = { ...workingItem, is_animation: 1 };
        }
        let resolvedOverview = details.overview?.trim() || '';
        if (!resolvedOverview && lang !== 'en') {
          const enDetails = await this.tmdb.getDetails(Number(workingItem.tmdb_id), workingItem.type, 'en', { refresh });
          resolvedOverview = enDetails?.overview?.trim() || workingItem.overview || '';
        }
        const resolvedTitle = details.title?.trim() || workingItem.title;

        const storedCast: Array<{
          tmdbPersonId: number;
          name: string;
          character: string | null;
          profileAssetId: string | null;
        }> = [];
        for (const member of (details.cast || []).slice(0, 12)) {
          const profileAssetId = member.profilePath
            ? await this.tmdb.cacheArtwork(this.db, 'PROFILE', member.profilePath)
            : null;
          storedCast.push({
            tmdbPersonId: member.tmdbPersonId,
            name: member.name,
            character: member.character,
            profileAssetId,
          });
        }

        const now = new Date().toISOString();
        this.db
          .prepare(
            `INSERT INTO media_item_localizations (media_item_id, lang, title, overview, cast_json, updated_at)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT(media_item_id, lang) DO UPDATE SET
               title = excluded.title,
               overview = excluded.overview,
               cast_json = excluded.cast_json,
               updated_at = excluded.updated_at`,
          )
          .run(workingItem.id, lang, resolvedTitle, resolvedOverview, JSON.stringify(storedCast), now);

        loc = { title: resolvedTitle, overview: resolvedOverview, cast_json: JSON.stringify(storedCast) };
      }
    }

    return { item: workingItem, loc };
  }

  /**
   * Poster and backdrop of one item: fills ones that are missing (or, with [refresh], takes
   * TMDB's current ones), then downloads again any of its artwork files that left the disk.
   */
  async ensureItemArtwork(item: any, lang: SupportedMetaLang, refresh = false): Promise<void> {
    const replace = refresh && !item.manual_lock;
    if (item.tmdb_id && this.tmdb.isConfigured() && (replace || !item.poster_asset_id || !item.backdrop_asset_id)) {
      const details = await this.tmdb.getDetails(Number(item.tmdb_id), item.type, lang, { refresh: replace });
      if (details) {
        const posterId =
          replace || !item.poster_asset_id ? await this.tmdb.cacheArtwork(this.db, 'POSTER', details.posterPath) : null;
        const backdropId =
          replace || !item.backdrop_asset_id
            ? await this.tmdb.cacheArtwork(this.db, 'BACKDROP', details.backdropPath)
            : null;
        if (posterId || backdropId) {
          this.db
            .prepare(
              `UPDATE media_items
               SET poster_asset_id = COALESCE(?, poster_asset_id),
                   backdrop_asset_id = COALESCE(?, backdrop_asset_id),
                   updated_at = ?
               WHERE id = ?`,
            )
            .run(posterId, backdropId, new Date().toISOString(), item.id);
        }
      }
    }

    const current = this.db
      .prepare('SELECT poster_asset_id, backdrop_asset_id FROM media_items WHERE id = ?')
      .get(item.id) as { poster_asset_id: string | null; backdrop_asset_id: string | null } | undefined;
    await this.restoreAssetFile(current?.poster_asset_id);
    await this.restoreAssetFile(current?.backdrop_asset_id);
    const locs = this.db
      .prepare('SELECT cast_json FROM media_item_localizations WHERE media_item_id = ?')
      .all(item.id) as Array<{ cast_json: string | null }>;
    for (const l of locs) {
      try {
        for (const c of JSON.parse(l.cast_json || '[]') as Array<{ profileAssetId?: string | null }>) {
          await this.restoreAssetFile(c?.profileAssetId);
        }
      } catch {
        // a broken cast entry refers to nothing
      }
    }
  }

  /**
   * Season posters, episode stills and episode names/descriptions in [lang] for one series.
   * Returns how many episodes TMDB knew.
   */
  async ensureSeasons(item: any, lang: SupportedMetaLang, options: TmdbFetchOptions = {}): Promise<number> {
    if (item.type !== 'SERIES' || !item.tmdb_id || !this.tmdb.isConfigured()) return 0;
    const refresh = !!options.refresh && !item.manual_lock;
    const seasons = this.db
      .prepare('SELECT id, season_number, poster_asset_id FROM seasons WHERE series_id = ?')
      .all(item.id) as Array<{ id: string; season_number: number; poster_asset_id: string | null }>;
    const setSeasonPoster = this.db.prepare('UPDATE seasons SET poster_asset_id = ? WHERE id = ?');
    const setStill = this.db.prepare('UPDATE episodes SET still_asset_id = ? WHERE id = ?');
    const setAirDate = this.db.prepare('UPDATE episodes SET air_date = ? WHERE id = ? AND air_date IS NULL');
    const upsertLoc = this.db.prepare(
      `INSERT INTO episode_localizations (episode_id, lang, title, overview, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(episode_id, lang) DO UPDATE SET
         title = excluded.title,
         overview = excluded.overview,
         updated_at = excluded.updated_at`,
    );
    const hasLoc = this.db.prepare('SELECT 1 AS ok FROM episode_localizations WHERE episode_id = ? AND lang = ?');

    let known = 0;
    for (const season of seasons) {
      const data = await this.tmdb.getSeason(Number(item.tmdb_id), season.season_number, lang, { refresh });
      if (!data) continue;

      if (refresh || !season.poster_asset_id) {
        const posterId = await this.tmdb.cacheArtwork(this.db, 'POSTER', data.posterPath);
        if (posterId) setSeasonPoster.run(posterId, season.id);
      } else {
        await this.restoreAssetFile(season.poster_asset_id);
      }

      const episodes = this.db
        .prepare('SELECT id, episode_number, still_asset_id FROM episodes WHERE season_id = ?')
        .all(season.id) as Array<{ id: string; episode_number: number; still_asset_id: string | null }>;
      const now = new Date().toISOString();
      for (const ep of episodes) {
        const match = data.episodes.find((e) => e.episodeNumber === ep.episode_number);
        if (!match) continue;
        known++;
        if (match.stillPath && (refresh || !ep.still_asset_id)) {
          const stillId = await this.tmdb.cacheArtwork(this.db, 'STILL', match.stillPath);
          if (stillId) setStill.run(stillId, ep.id);
        } else {
          await this.restoreAssetFile(ep.still_asset_id);
        }
        if (match.airDate) setAirDate.run(match.airDate, ep.id);
        if (refresh || !hasLoc.get(ep.id, lang)) {
          const title = GENERIC_EPISODE_NAME.test(match.name.trim()) ? '' : match.name.trim();
          upsertLoc.run(ep.id, lang, title, match.overview.trim(), now);
        }
      }
    }
    return known;
  }

  /**
   * Whole library: every item in every language in [langs]. MISSING fills gaps only;
   * ALL asks TMDB again for everything except items an admin locked.
   */
  async refreshLibrary(options: {
    mode: MetadataRefreshMode;
    langs?: SupportedMetaLang[];
    signal?: AbortSignal;
    onProgress?: (done: number, total: number, title: string) => void;
  }): Promise<LibraryRefreshResult> {
    const langs = options.langs && options.langs.length > 0 ? options.langs : this.languages();
    const refresh = options.mode === 'ALL';
    const items = this.db.prepare('SELECT * FROM media_items ORDER BY title ASC').all() as any[];
    let failedItems = 0;

    for (let i = 0; i < items.length; i++) {
      if (options.signal?.aborted) throw new Error('Metadata refresh cancelled');
      let item = items[i];
      try {
        for (const lang of langs) {
          item = (await this.ensureItem(item, lang, { refresh })).item;
          await this.ensureSeasons(item, lang, { refresh });
        }
        await this.ensureItemArtwork(item, langs[0], refresh);
      } catch (err) {
        failedItems++;
        logger.warn('metadata', 'METADATA_REFRESH_ITEM_FAILED', err instanceof Error ? err.message : String(err), null, {
          mediaItemId: item.id,
        });
      }
      options.onProgress?.(i + 1, items.length, item.title);
    }
    return { items: items.length, failedItems, languages: langs };
  }

  /** Downloads an artwork file again when its record exists but the file left the disk. */
  private async restoreAssetFile(assetId: string | null | undefined): Promise<void> {
    if (!assetId) return;
    const asset = this.db
      .prepare('SELECT asset_type, local_path, provider, provider_asset_path FROM artwork_assets WHERE id = ?')
      .get(assetId) as
      | { asset_type: ArtworkAssetType; local_path: string; provider: string; provider_asset_path: string | null }
      | undefined;
    if (!asset || fs.existsSync(asset.local_path)) return;
    if (asset.provider !== 'TMDB' || !asset.provider_asset_path || !this.tmdb.isConfigured()) return;
    await this.tmdb.cacheArtwork(this.db, asset.asset_type, asset.provider_asset_path);
  }
}
