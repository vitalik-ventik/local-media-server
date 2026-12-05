import fs from 'node:fs';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import type { DatabaseSync } from 'node:sqlite';
import { logger } from '../../logger.ts';
import type { MediaType } from '../../types.ts';

export type SupportedMetaLang = 'en' | 'ru' | 'uk';

export function normalizeMetaLang(lang?: string | null): SupportedMetaLang {
  const clean = String(lang || '').trim().toLowerCase().slice(0, 2);
  if (clean === 'ru' || clean === 'uk') return clean;
  return 'en';
}

export function toTmdbLanguage(lang: SupportedMetaLang): string {
  switch (lang) {
    case 'ru':
      return 'ru-RU';
    case 'uk':
      return 'uk-UA';
    default:
      return 'en-US';
  }
}

/** TMDB's v4 "API Read Access Token" is a JWT; the v3 "API key" is 32 hex characters. */
export function isReadAccessToken(key: string): boolean {
  return /^eyJ[\w-]*\.[\w-]+\.[\w-]+$/.test(key.trim());
}

export interface CastMemberResult {
  tmdbPersonId: number;
  name: string;
  character: string | null;
  profilePath: string | null;
}

export interface MetadataSearchResult {
  provider: 'TMDB';
  tmdbId: number;
  mediaType: MediaType;
  title: string;
  originalTitle: string;
  overview: string;
  releaseDate: string | null;
  year: number | null;
  originalLanguage: string | null;
  genres: string[];
  isAnimation: boolean;
  posterPath: string | null;
  backdropPath: string | null;
  /** TMDB popularity, only on search results: orders merged movie and series answers. */
  popularity?: number;
  cast?: CastMemberResult[];
}

export interface EpisodeDetailsResult {
  episodeNumber: number;
  name: string;
  overview: string;
  stillPath: string | null;
  airDate: string | null;
}

export interface SeasonDetailsResult {
  seasonNumber: number;
  name: string;
  overview: string;
  posterPath: string | null;
  episodes: EpisodeDetailsResult[];
}

export interface TmdbFetchOptions {
  /** Ask TMDB again instead of using the copy cached on disk. */
  refresh?: boolean;
}

export type ArtworkAssetType = 'POSTER' | 'BACKDROP' | 'PROFILE' | 'STILL';

export class TmdbProvider {
  private lastRequestAt = 0;
  private readonly minIntervalMs = 260;

  constructor(
    private readonly getApiKey: () => string,
    private readonly metadataCacheDir: string,
    private readonly postersDir: string,
    private readonly backdropsDir: string,
  ) {}

  private getProfilesDir(): string {
    return path.join(path.dirname(this.postersDir), 'profiles');
  }

  /** Episode stills live next to posters, backdrops and profiles. */
  public getStillsDir(): string {
    return path.join(path.dirname(this.postersDir), 'stills');
  }

  private async throttle(): Promise<void> {
    const now = Date.now();
    const wait = this.minIntervalMs - (now - this.lastRequestAt);
    if (wait > 0) {
      await new Promise((r) => setTimeout(r, wait));
    }
    this.lastRequestAt = Date.now();
  }

  public isConfigured(): boolean {
    return this.getApiKey().trim().length > 0;
  }

  /** Set when TMDB last rejected the key (HTTP 401), cleared by the next accepted request. */
  public lastAuthError: string | null = null;

  /**
   * GET a TMDB API path. Accepts both kinds of credential TMDB hands out: the short v3 "API key"
   * (sent as ?api_key=) and the long v4 "API Read Access Token" (a JWT, sent as a Bearer header).
   */
  private async apiGet(apiPath: string, params: Record<string, string>): Promise<Response> {
    const key = this.getApiKey().trim();
    const url = new URL(`https://api.themoviedb.org/3/${apiPath}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const headers: Record<string, string> = { accept: 'application/json' };
    if (isReadAccessToken(key)) {
      headers.authorization = `Bearer ${key}`;
    } else {
      url.searchParams.set('api_key', key);
    }
    await this.throttle();
    const res = await fetch(url.toString(), { headers, signal: AbortSignal.timeout(8000) });
    if (res.status === 401) {
      this.lastAuthError = 'TMDB rejected the API key (HTTP 401). Check the key in server settings.';
      logger.warn('metadata', 'TMDB_AUTH_ERROR', this.lastAuthError);
    } else if (res.ok) {
      this.lastAuthError = null;
    }
    return res;
  }

  /**
   * Search TMDB for [query]. [type] picks movies or series; 'ANY' asks both and merges the
   * answers by popularity, so an item filed under the wrong type (a cartoon film scanned as a
   * series, a mini-series scanned as a film) is still found.
   */
  public async search(
    query: string,
    type: MediaType | 'ANY',
    year?: number | null,
    lang: SupportedMetaLang = 'en',
  ): Promise<MetadataSearchResult[]> {
    if (type === 'ANY') {
      const [movies, series] = await Promise.all([
        this.search(query, 'MOVIE', year, lang),
        this.search(query, 'SERIES', year, lang),
      ]);
      return [...movies, ...series]
        .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0))
        .slice(0, 20);
    }

    if (!this.isConfigured()) {
      return [];
    }

    const params: Record<string, string> = { query, language: toTmdbLanguage(lang) };
    if (year) {
      params[type === 'SERIES' ? 'first_air_date_year' : 'year'] = String(year);
    }

    try {
      const res = await this.apiGet(type === 'SERIES' ? 'search/tv' : 'search/movie', params);
      if (!res.ok) {
        logger.warn('metadata', 'TMDB_HTTP_ERROR', `TMDB search failed with status ${res.status}`);
        return [];
      }
      const data = (await res.json()) as { results?: any[] };
      const results = Array.isArray(data.results) ? data.results : [];

      return results.slice(0, 10).map((item) => {
        const title = type === 'SERIES' ? String(item.name || '') : String(item.title || '');
        const originalTitle =
          type === 'SERIES'
            ? String(item.original_name || title)
            : String(item.original_title || title);
        const releaseDate =
          type === 'SERIES' ? item.first_air_date || null : item.release_date || null;
        const parsedYear = releaseDate ? Number(String(releaseDate).slice(0, 4)) || null : null;
        const genreIds: number[] = Array.isArray(item.genre_ids) ? item.genre_ids : [];
        const isAnimation = genreIds.includes(16);

        return {
          provider: 'TMDB' as const,
          tmdbId: Number(item.id),
          mediaType: type,
          title,
          originalTitle,
          overview: String(item.overview || ''),
          releaseDate,
          year: parsedYear,
          originalLanguage: item.original_language ? String(item.original_language) : null,
          genres: isAnimation ? ['Animation'] : [],
          isAnimation,
          posterPath: item.poster_path ? String(item.poster_path) : null,
          backdropPath: item.backdrop_path ? String(item.backdrop_path) : null,
          popularity: Number(item.popularity) || 0,
        };
      });
    } catch (err) {
      logger.warn('metadata', 'TMDB_OFFLINE_OR_ERROR', 'TMDB unreachable; continuing offline', null, {
        error: err instanceof Error ? err.message : String(err),
      });
      return [];
    }
  }

  public async getDetails(
    tmdbId: number,
    type: MediaType,
    lang: SupportedMetaLang = 'en',
    options: TmdbFetchOptions = {},
  ): Promise<MetadataSearchResult | null> {
    if (!Number.isInteger(tmdbId) || tmdbId <= 0) return null;

    const baseCacheDir = path.resolve(this.metadataCacheDir);
    const cacheFile = path.resolve(baseCacheDir, `tmdb-${type.toLowerCase()}-${tmdbId}-${lang}.json`);
    if (!cacheFile.startsWith(baseCacheDir + path.sep)) return null;

    if (!options.refresh && fs.existsSync(cacheFile)) {
      try {
        return JSON.parse(fs.readFileSync(cacheFile, 'utf-8')) as MetadataSearchResult;
      } catch {
        // ignore corrupt cache
      }
    }

    if (!this.isConfigured()) return null;

    try {
      const res = await this.apiGet(type === 'SERIES' ? `tv/${tmdbId}` : `movie/${tmdbId}`, {
        language: toTmdbLanguage(lang),
        append_to_response: type === 'SERIES' ? 'credits,aggregate_credits' : 'credits',
      });
      if (!res.ok) return null;
      const item = (await res.json()) as any;
      const genres: string[] = Array.isArray(item.genres)
        ? item.genres.map((g: any) => String(g.name))
        : [];
      const isAnimation =
        genres.some((g) => g.toLowerCase() === 'animation') ||
        (Array.isArray(item.genres) && item.genres.some((g: any) => Number(g.id) === 16));
      const releaseDate =
        type === 'SERIES' ? item.first_air_date || null : item.release_date || null;

      const rawCast: any[] =
        Array.isArray(item.credits?.cast) && item.credits.cast.length > 0
          ? item.credits.cast
          : Array.isArray(item.aggregate_credits?.cast)
            ? item.aggregate_credits.cast
            : [];

      const cast: CastMemberResult[] = rawCast
        .filter((c) => c && (c.name || c.original_name))
        .slice(0, 15)
        .map((c) => ({
          tmdbPersonId: Number(c.id),
          name: String(c.name || c.original_name || ''),
          character: c.character
            ? String(c.character)
            : Array.isArray(c.roles) && c.roles[0]?.character
              ? String(c.roles[0].character)
              : null,
          profilePath: c.profile_path ? String(c.profile_path) : null,
        }));

      const result: MetadataSearchResult = {
        provider: 'TMDB',
        tmdbId,
        mediaType: type,
        title: type === 'SERIES' ? String(item.name || '') : String(item.title || ''),
        originalTitle:
          type === 'SERIES' ? String(item.original_name || '') : String(item.original_title || ''),
        overview: String(item.overview || ''),
        releaseDate,
        year: releaseDate ? Number(String(releaseDate).slice(0, 4)) || null : null,
        originalLanguage: item.original_language ? String(item.original_language) : null,
        genres,
        isAnimation,
        posterPath: item.poster_path ? String(item.poster_path) : null,
        backdropPath: item.backdrop_path ? String(item.backdrop_path) : null,
        cast,
      };

      fs.mkdirSync(baseCacheDir, { recursive: true });
      fs.writeFileSync(cacheFile, JSON.stringify(result, null, 2), 'utf-8');
      return result;
    } catch {
      return null;
    }
  }

  /**
   * One season of a series: episode names, descriptions and stills in [lang].
   * Cached on disk like details; a season TMDB does not know is remembered too,
   * so later library refreshes do not ask again (unless [options.refresh]).
   */
  public async getSeason(
    tvId: number,
    seasonNumber: number,
    lang: SupportedMetaLang = 'en',
    options: TmdbFetchOptions = {},
  ): Promise<SeasonDetailsResult | null> {
    if (!Number.isInteger(tvId) || tvId <= 0 || !Number.isInteger(seasonNumber) || seasonNumber < 0) return null;

    const baseCacheDir = path.resolve(this.metadataCacheDir);
    const cacheFile = path.resolve(baseCacheDir, `tmdb-season-${tvId}-${seasonNumber}-${lang}.json`);
    if (!cacheFile.startsWith(baseCacheDir + path.sep)) return null;

    if (!options.refresh && fs.existsSync(cacheFile)) {
      try {
        const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf-8')) as SeasonDetailsResult | { notFound: true };
        return 'notFound' in cached ? null : cached;
      } catch {
        // ignore corrupt cache
      }
    }

    if (!this.isConfigured()) return null;

    try {
      const res = await this.apiGet(`tv/${tvId}/season/${seasonNumber}`, { language: toTmdbLanguage(lang) });
      if (res.status === 404) {
        fs.mkdirSync(baseCacheDir, { recursive: true });
        fs.writeFileSync(cacheFile, JSON.stringify({ notFound: true }), 'utf-8');
        return null;
      }
      if (!res.ok) return null;
      const data = (await res.json()) as any;
      const result: SeasonDetailsResult = {
        seasonNumber,
        name: String(data.name || ''),
        overview: String(data.overview || ''),
        posterPath: data.poster_path ? String(data.poster_path) : null,
        episodes: (Array.isArray(data.episodes) ? data.episodes : [])
          .filter((e: any) => Number.isInteger(Number(e?.episode_number)))
          .map((e: any) => ({
            episodeNumber: Number(e.episode_number),
            name: String(e.name || ''),
            overview: String(e.overview || ''),
            stillPath: e.still_path ? String(e.still_path) : null,
            airDate: e.air_date ? String(e.air_date) : null,
          })),
      };
      fs.mkdirSync(baseCacheDir, { recursive: true });
      fs.writeFileSync(cacheFile, JSON.stringify(result, null, 2), 'utf-8');
      return result;
    } catch {
      return null;
    }
  }

  public async cacheArtwork(
    db: DatabaseSync,
    assetType: ArtworkAssetType,
    providerPath: string | null,
  ): Promise<string | null> {
    if (!providerPath || !providerPath.startsWith('/') || providerPath.includes('..')) return null;

    const existing = db
      .prepare(
        `SELECT id, local_path FROM artwork_assets WHERE provider = 'TMDB' AND asset_type = ? AND provider_asset_path = ?`,
      )
      .get(assetType, providerPath) as { id: string; local_path: string } | undefined;

    if (existing && fs.existsSync(existing.local_path)) {
      return existing.id;
    }

    // Stills: w300 is the largest TMDB size short of the original and enough for a TV episode tile
    const size =
      assetType === 'POSTER' ? 'w500' : assetType === 'PROFILE' ? 'w185' : assetType === 'STILL' ? 'w300' : 'w1280';
    const imageUrl = `https://image.tmdb.org/t/p/${size}${providerPath}`;
    const targetDir = path.resolve(
      assetType === 'POSTER'
        ? this.postersDir
        : assetType === 'PROFILE'
          ? this.getProfilesDir()
          : assetType === 'STILL'
            ? this.getStillsDir()
            : this.backdropsDir,
    );
    fs.mkdirSync(targetDir, { recursive: true });
    const safeName = path.basename(providerPath).replace(/[^a-zA-Z0-9._-]/g, '_');
    if (!safeName) return null;
    const localPath = path.resolve(targetDir, safeName);
    if (!localPath.startsWith(targetDir + path.sep)) return null;

    try {
      await this.throttle();
      const res = await fetch(imageUrl, { signal: AbortSignal.timeout(10000) });
      if (!res.ok) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(localPath, buf);

      const id = existing?.id || uuidv4();
      if (!existing) {
        db.prepare(
          `INSERT INTO artwork_assets (id, asset_type, local_path, provider, provider_asset_path, created_at)
           VALUES (?, ?, ?, 'TMDB', ?, ?)`,
        ).run(id, assetType, localPath, providerPath, new Date().toISOString());
      }
      return id;
    } catch {
      return null;
    }
  }
}
