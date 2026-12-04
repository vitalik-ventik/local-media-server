import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { logger } from '../../logger.ts';

const execFileAsync = promisify(execFile);

/**
 * Fixed widths keep the number of cached copies small: a request for any width
 * is served by the smallest bucket that is at least that wide.
 */
export const ARTWORK_WIDTH_BUCKETS = [160, 240, 320, 480, 780, 1280] as const;

const MAX_PARALLEL_RESIZES = 2;

export function snapArtworkWidth(requested: number): number | null {
  if (!Number.isFinite(requested) || requested <= 0) return null;
  const bucket = ARTWORK_WIDTH_BUCKETS.find((b) => b >= requested);
  return bucket ?? ARTWORK_WIDTH_BUCKETS[ARTWORK_WIDTH_BUCKETS.length - 1];
}

/**
 * Makes and caches downscaled JPEG copies of artwork with ffmpeg, which the server
 * already depends on. A TV box then downloads and decodes only the pixels it shows.
 */
export class ArtworkResizer {
  private readonly inFlight = new Map<string, Promise<string | null>>();
  private active = 0;
  private readonly waiters: Array<() => void> = [];

  constructor(
    private readonly getFfmpegPath: () => string,
    private readonly resizedDir: string,
  ) {}

  /** Returns the path of a copy at most `width` px wide, or null when one cannot be made. */
  async getResized(assetId: string, sourcePath: string, width: number): Promise<string | null> {
    if (!/^[A-Za-z0-9_-]+$/.test(assetId)) return null;
    const target = path.join(this.resizedDir, `${assetId}_w${width}.jpg`);

    const srcStat = fs.statSync(sourcePath, { throwIfNoEntry: false });
    if (!srcStat) return null;
    const outStat = fs.statSync(target, { throwIfNoEntry: false });
    if (outStat && outStat.size > 0 && outStat.mtimeMs >= srcStat.mtimeMs) return target;

    const pending = this.inFlight.get(target);
    if (pending) return pending;

    const job = this.withSlot(() => this.resize(sourcePath, target, width)).finally(() => {
      this.inFlight.delete(target);
    });
    this.inFlight.set(target, job);
    return job;
  }

  private async resize(sourcePath: string, target: string, width: number): Promise<string | null> {
    fs.mkdirSync(this.resizedDir, { recursive: true });
    const tmp = `${target}.${process.pid}.${Date.now()}.tmp.jpg`;
    try {
      await execFileAsync(
        this.getFfmpegPath(),
        [
          '-hide_banner', '-loglevel', 'error', '-y',
          '-i', sourcePath,
          // Never upscale; -2 keeps the aspect ratio with an even height
          '-vf', `scale='min(${width},iw)':-2:flags=lanczos`,
          '-frames:v', '1',
          '-q:v', '4',
          tmp,
        ],
        { timeout: 20000, windowsHide: true },
      );
      fs.renameSync(tmp, target);
      return target;
    } catch (err) {
      logger.warn('artwork', 'ARTWORK_RESIZE_FAILED', `Resize failed for ${path.basename(sourcePath)} at ${width}px`, null, {
        error: err instanceof Error ? err.message : String(err),
      });
      fs.rmSync(tmp, { force: true });
      return null;
    }
  }

  private async withSlot<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= MAX_PARALLEL_RESIZES) {
      // The finishing job hands its slot straight to us, so `active` stays unchanged
      await new Promise<void>((resolve) => this.waiters.push(resolve));
    } else {
      this.active++;
    }
    try {
      return await fn();
    } finally {
      const next = this.waiters.shift();
      if (next) next();
      else this.active--;
    }
  }
}
