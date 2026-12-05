import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { describe, expect, it } from 'vitest';
import { ConfigManager } from '../server/config.ts';
import { DatabaseManager } from '../server/storage/db.ts';
import { FfmpegManager } from '../server/modules/transcoding/ffmpegManager.ts';
import { JobManager } from '../server/modules/jobs/jobManager.ts';
import { TmdbProvider } from '../server/modules/metadata/tmdbProvider.ts';
import { createApiRouter } from '../server/routes/api.ts';

describe('Catalog sections', () => {
  it('lists cartoons only under Cartoons, not under Movies or Series', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lms-sections-'));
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

    const items: Array<[string, 'MOVIE' | 'SERIES', number]> = [
      ['movie', 'MOVIE', 0],
      ['cartoon-movie', 'MOVIE', 1],
      ['series', 'SERIES', 0],
      ['cartoon-series', 'SERIES', 1],
    ];
    for (const [id, type, anim] of items) {
      db.prepare(
        `INSERT INTO media_items (id, type, title, original_title, overview, is_animation, genres_json, match_status, manual_lock, created_at, updated_at)
         VALUES (?, ?, ?, ?, '', ?, '[]', 'LOCAL', 0, ?, ?)`,
      ).run(id, type, id, id, anim, now, now);
      db.prepare(
        `INSERT INTO media_files (id, media_item_id, episode_id, file_path, normalized_path, file_name, file_size, modified_at, duration_seconds, container, file_kind, availability, last_seen_at, created_at, updated_at)
         VALUES (?, ?, NULL, ?, ?, ?, 1024, ?, 1000, 'mp4', 'ORIGINAL', 'AVAILABLE', ?, ?, ?)`,
      ).run(`f-${id}`, id, `/tmp/${id}.mp4`, `/tmp/${id}.mp4`, `${id}.mp4`, now, now, now, now);
    }

    const app = express();
    app.use(express.json());
    app.use('/api/v1', createApiRouter({ configManager, dbManager, jobManager, ffmpegManager, tmdbProvider }));
    const server = await new Promise<import('node:http').Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const { port } = server.address() as import('node:net').AddressInfo;
      const ids = async (section: string) =>
        ((await (await fetch(`http://127.0.0.1:${port}/api/v1/catalog/${section}`)).json()) as any).items
          .map((i: any) => i.id)
          .sort();

      expect(await ids('movies')).toEqual(['movie']);
      expect(await ids('series')).toEqual(['series']);
      expect(await ids('cartoons')).toEqual(['cartoon-movie', 'cartoon-series']);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      dbManager.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
