import fs from 'node:fs';
import path from 'node:path';
import type { ServerConfig } from './types.ts';

export interface ServerPaths {
  dataDir: string;
  configDir: string;
  configFile: string;
  databaseDir: string;
  databaseFile: string;
  cacheDir: string;
  postersDir: string;
  backdropsDir: string;
  metadataCacheDir: string;
  optimizedDir: string;
  optimizedMoviesDir: string;
  optimizedSeriesDir: string;
  optimizedOtherDir: string;
  transcodeSessionsDir: string;
  logsDir: string;
  backupsDir: string;
}

/** TMDB's v3 "API Key" (32 hex characters) or its v4 "API Read Access Token" (a JWT). */
export function isTmdbCredentialFormat(key: string): boolean {
  const k = key.trim();
  return /^[0-9a-f]{32}$/i.test(k) || /^eyJ[\w-]*\.[\w-]+\.[\w-]+$/.test(k);
}

export function resolveServerPaths(dataDir: string, customOptimizedDir?: string): ServerPaths {
  const abs = path.resolve(dataDir);
  const optimizedDir = customOptimizedDir?.trim() ? path.resolve(customOptimizedDir.trim()) : path.join(abs, 'optimized');
  return {
    dataDir: abs,
    configDir: path.join(abs, 'config'),
    configFile: path.join(abs, 'config', 'server.json'),
    databaseDir: path.join(abs, 'database'),
    databaseFile: path.join(abs, 'database', 'media-server.sqlite'),
    cacheDir: path.join(abs, 'cache'),
    postersDir: path.join(abs, 'cache', 'artwork', 'posters'),
    backdropsDir: path.join(abs, 'cache', 'artwork', 'backdrops'),
    metadataCacheDir: path.join(abs, 'cache', 'metadata'),
    optimizedDir,
    optimizedMoviesDir: path.join(optimizedDir, 'movies'),
    optimizedSeriesDir: path.join(optimizedDir, 'series'),
    optimizedOtherDir: path.join(optimizedDir, 'other'),
    transcodeSessionsDir: path.join(abs, 'transcode', 'sessions'),
    logsDir: path.join(abs, 'logs'),
    backupsDir: path.join(abs, 'backups'),
  };
}

export function ensureServerDirectories(paths: ServerPaths): void {
  const dirs = [
    paths.dataDir,
    paths.configDir,
    paths.databaseDir,
    paths.cacheDir,
    paths.postersDir,
    paths.backdropsDir,
    paths.metadataCacheDir,
    paths.transcodeSessionsDir,
    paths.logsDir,
    paths.backupsDir,
  ];
  for (const dir of dirs) {
    fs.mkdirSync(dir, { recursive: true });
  }
  // The optimized folder may be on another drive: if it is not reachable right now the server still starts,
  // and an optimization job reports the error when it tries to write there.
  for (const dir of [paths.optimizedMoviesDir, paths.optimizedSeriesDir, paths.optimizedOtherDir]) {
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch {
      // ignore
    }
  }
}

/** Throws a readable error unless `dir` exists (or can be created) and is writable. */
export function assertWritableDirectory(dir: string): void {
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (err) {
    throw new Error(`Cannot create folder ${dir}: ${err instanceof Error ? err.message : String(err)}`);
  }
  const probe = path.join(dir, `.lms-write-test-${process.pid}-${Date.now()}`);
  try {
    fs.writeFileSync(probe, '');
    fs.unlinkSync(probe);
  } catch (err) {
    throw new Error(`Folder ${dir} is not writable: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function defaultServerConfig(): ServerConfig {
  const dataDir = process.env.MEDIA_SERVER_DATA_DIR || path.resolve(process.cwd(), 'data');
  return {
    serverName: 'Home Media Server',
    host: process.env.HOST || '0.0.0.0',
    port: Number(process.env.PORT || 3000),
    dataDir,
    optimizedDir: '',
    ffmpegPath: process.env.FFMPEG_PATH || 'ffmpeg',
    ffprobePath: process.env.FFPROBE_PATH || 'ffprobe',
    tmdbApiKey: process.env.TMDB_API_KEY || '',
    maxScanWorkers: 2,
    maxFfprobeWorkers: 2,
    maxLiveTranscodes: 2,
    maxOptimizationJobs: 1,
    transcodeTempTtlMinutes: 60,
    completionThreshold: 0.9,
    optimizationMode: 'MANUAL',
    optimizationProfile: {
      videoCodec: 'h264',
      crf: 21,
      preset: 'veryfast',
      maxWidth: 1920,
      audioCodec: 'aac',
      audioBitrateKbps: 160,
    },
    logLevel: 'info',
    adminPin: process.env.ADMIN_PIN || '',
    bindWarningAcknowledged: false,
    uiLanguage: 'en',
  };
}

export class ConfigManager {
  private config: ServerConfig;
  private paths: ServerPaths;

  constructor(initialDataDir?: string) {
    const defaults = defaultServerConfig();
    if (initialDataDir) {
      defaults.dataDir = initialDataDir;
    }
    this.paths = resolveServerPaths(defaults.dataDir);
    ensureServerDirectories(this.paths);
    this.config = this.loadFromFile(defaults);
    if (this.config.optimizedDir?.trim()) {
      this.paths = resolveServerPaths(this.config.dataDir, this.config.optimizedDir);
      ensureServerDirectories(this.paths);
    }
  }

  private loadFromFile(defaults: ServerConfig): ServerConfig {
    if (fs.existsSync(this.paths.configFile)) {
      try {
        const raw = fs.readFileSync(this.paths.configFile, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<ServerConfig>;
        const merged: ServerConfig = {
          ...defaults,
          ...parsed,
          optimizationProfile: {
            ...defaults.optimizationProfile,
            ...(parsed.optimizationProfile || {}),
          },
        };
        // Environment variable overrides secrets if present
        if (process.env.TMDB_API_KEY) {
          merged.tmdbApiKey = process.env.TMDB_API_KEY;
        }
        return merged;
      } catch {
        return defaults;
      }
    }
    this.saveToFile(defaults);
    return defaults;
  }

  private saveToFile(cfg: ServerConfig): void {
    ensureServerDirectories(this.paths);
    fs.writeFileSync(this.paths.configFile, JSON.stringify(cfg, null, 2), 'utf-8');
  }

  public getConfig(): ServerConfig {
    return {
      ...this.config,
      optimizationProfile: { ...this.config.optimizationProfile },
    };
  }

  public getRedactedConfig(): Omit<ServerConfig, 'tmdbApiKey' | 'adminPin'> & {
    tmdbConfigured: boolean;
    tmdbKeyFormatValid: boolean;
    adminPinConfigured: boolean;
  } {
    const { tmdbApiKey, adminPin, ...rest } = this.config;
    return {
      ...rest,
      optimizationProfile: { ...this.config.optimizationProfile },
      tmdbConfigured: Boolean(tmdbApiKey && tmdbApiKey.trim().length > 0),
      tmdbKeyFormatValid: isTmdbCredentialFormat(tmdbApiKey || ''),
      adminPinConfigured: Boolean(adminPin && adminPin.trim().length > 0),
    };
  }

  public getPaths(): ServerPaths {
    return { ...this.paths };
  }

  public updateConfig(patch: Partial<ServerConfig>): ServerConfig {
    // A browser that takes the settings page for a login form autofills a saved password into
    // the key field; refuse anything that is not shaped like a TMDB credential.
    if (typeof patch.tmdbApiKey === 'string') {
      patch = { ...patch, tmdbApiKey: patch.tmdbApiKey.trim() };
      if (patch.tmdbApiKey && !isTmdbCredentialFormat(patch.tmdbApiKey)) {
        throw new Error(
          'This does not look like a TMDB key: expected the 32-character "API Key" or the long "API Read Access Token".',
        );
      }
    }
    const next: ServerConfig = {
      ...this.config,
      ...patch,
      optimizationProfile: {
        ...this.config.optimizationProfile,
        ...(patch.optimizationProfile || {}),
      },
    };

    if (next.port < 1 || next.port > 65535 || !Number.isInteger(next.port)) {
      throw new Error('Port must be an integer between 1 and 65535.');
    }
    if (next.maxLiveTranscodes < 1 || next.maxLiveTranscodes > 16) {
      throw new Error('maxLiveTranscodes must be between 1 and 16.');
    }
    if (next.maxOptimizationJobs < 1 || next.maxOptimizationJobs > 8) {
      throw new Error('maxOptimizationJobs must be between 1 and 8.');
    }
    if (next.maxScanWorkers < 1 || next.maxScanWorkers > 8) {
      throw new Error('maxScanWorkers must be between 1 and 8.');
    }
    if (next.maxFfprobeWorkers < 1 || next.maxFfprobeWorkers > 8) {
      throw new Error('maxFfprobeWorkers must be between 1 and 8.');
    }
    if (next.completionThreshold < 0.5 || next.completionThreshold > 0.99) {
      throw new Error('completionThreshold must be between 0.5 and 0.99.');
    }
    if (!['en', 'ru', 'uk'].includes(next.uiLanguage)) {
      next.uiLanguage = 'en';
    }

    next.optimizedDir = typeof next.optimizedDir === 'string' ? next.optimizedDir.trim() : '';
    if (next.optimizedDir) {
      if (!path.isAbsolute(next.optimizedDir)) {
        throw new Error('The optimized copies folder must be an absolute path.');
      }
      if (next.optimizedDir !== (this.config.optimizedDir || '').trim()) {
        assertWritableDirectory(next.optimizedDir);
      }
    }

    this.config = next;
    this.paths = resolveServerPaths(next.dataDir, next.optimizedDir);
    ensureServerDirectories(this.paths);
    this.saveToFile(next);
    return this.getConfig();
  }
}
