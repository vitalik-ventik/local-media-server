import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import { ConfigManager } from './server/config.ts';
import { logger } from './server/logger.ts';
import { DatabaseManager } from './server/storage/db.ts';
import { TmdbProvider } from './server/modules/metadata/tmdbProvider.ts';
import { FfmpegManager } from './server/modules/transcoding/ffmpegManager.ts';
import { JobManager } from './server/modules/jobs/jobManager.ts';
import { createApiRouter } from './server/routes/api.ts';
import { ArtworkResizer } from './server/modules/artwork/artworkResizer.ts';
import { ArtworkMaintenance } from './server/modules/artwork/artworkMaintenance.ts';
import { LibraryEnricher } from './server/modules/metadata/libraryEnricher.ts';
import { AppError } from './server/types.ts';

async function bootstrap() {
  const configManager = new ConfigManager();
  const cfg = configManager.getConfig();
  const paths = configManager.getPaths();

  logger.configure(paths.logsDir, cfg.logLevel);
  logger.info('server', 'SERVER_STARTING', 'Initializing Local Media Server', null, {
    port: cfg.port,
    host: cfg.host,
  });

  const dbManager = new DatabaseManager(paths.databaseFile, paths.backupsDir);
  const tmdbProvider = new TmdbProvider(
    () => configManager.getConfig().tmdbApiKey,
    paths.metadataCacheDir,
    paths.postersDir,
    paths.backdropsDir,
  );
  const ffmpegManager = new FfmpegManager(
    () => configManager.getConfig(),
    paths.transcodeSessionsDir,
    path.join(paths.cacheDir, 'subtitles'),
  );
  ffmpegManager.startReaper(dbManager.db);

  const jobManager = new JobManager(
    dbManager.db,
    () => configManager.getConfig(),
    () => configManager.getPaths(),
    tmdbProvider,
  );

  const resizedArtworkDir = path.join(paths.cacheDir, 'artwork', 'resized');
  const artworkResizer = new ArtworkResizer(() => configManager.getConfig().ffmpegPath, resizedArtworkDir);
  const artworkMaintenance = new ArtworkMaintenance(
    dbManager.db,
    artworkResizer,
    [
      paths.postersDir,
      paths.backdropsDir,
      path.join(path.dirname(paths.postersDir), 'profiles'),
      tmdbProvider.getStillsDir(),
    ],
    resizedArtworkDir,
  );
  artworkMaintenance.start();
  // New artwork arrives with scans and metadata refreshes: make its TV-sized copies then
  const libraryEnricher = new LibraryEnricher(dbManager.db, tmdbProvider, () => configManager.getConfig().uiLanguage);
  jobManager.onJobFinished((jobType) => {
    if (jobType === 'SCAN' || jobType === 'METADATA') artworkMaintenance.schedulePrewarm();
    // After a scan, fetch what TMDB knows about new items and episodes in the background,
    // so a TV opening them for the first time finds everything cached
    if (jobType === 'SCAN' && tmdbProvider.isConfigured()) {
      jobManager.startMetadataRefresh(libraryEnricher, 'MISSING');
    }
  });

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '2mb' }));

  app.use(
    '/api/v1',
    createApiRouter({
      configManager,
      dbManager,
      jobManager,
      ffmpegManager,
      tmdbProvider,
      artworkResizer,
      libraryEnricher,
      artworkMaintenance,
    }),
  );

  // Structured error handler (NFR-005: stable machine-readable error codes, no stack traces leaked)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.statusCode).json({
        error: {
          code: err.code,
          message: err.message,
          details: err.details,
        },
      });
      return;
    }

    const msg = err instanceof Error ? err.message : 'Unexpected server error';
    logger.error('api', 'UNHANDLED_ERROR', msg);
    res.status(500).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An internal server error occurred.',
        details: {},
      },
    });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (isProd) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = app.listen(cfg.port, cfg.host, () => {
    logger.info('server', 'SERVER_LISTENING', `Local Media Server listening on http://${cfg.host}:${cfg.port}`);
    console.log(`Local Media Server running on http://${cfg.host}:${cfg.port}`);
  });

  const shutdown = (signal: string) => {
    logger.info('server', 'SERVER_SHUTDOWN', `Received ${signal}, cleaning up FFmpeg and jobs`);
    artworkMaintenance.stop();
    jobManager.stopAll();
    ffmpegManager.stopAll();
    server.close(() => {
      dbManager.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 3000);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  console.error('Failed to start Local Media Server:', err);
  process.exit(1);
});
