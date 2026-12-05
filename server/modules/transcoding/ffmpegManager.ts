import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFile, type ChildProcess } from 'node:child_process';
import { promisify } from 'node:util';
import type { DatabaseSync } from 'node:sqlite';
import { logger } from '../../logger.ts';
import type { PlaybackPlan } from '../playback/playbackDecision.ts';
import type { ServerConfig } from '../../types.ts';

const execFileAsync = promisify(execFile);

export interface ActiveTranscodeProcess {
  sessionId: string;
  process: ChildProcess;
  hlsDir: string;
  stderrLines: string[];
  startedAt: number;
  lastActivityAt: number;
  exited: boolean;
  exitCode: number | null;
  cancelled: boolean;
}

export class FfmpegManager {
  private readonly activeProcesses = new Map<string, ActiveTranscodeProcess>();
  private cleanupInterval: ReturnType<typeof setInterval> | null = null;
  // One running extraction per source file: every subtitle request for that file waits on it
  private readonly subtitleExtractions = new Map<string, Promise<string>>();
  private readonly subtitleCacheDir: string;

  constructor(
    private readonly getConfig: () => ServerConfig,
    private readonly transcodeSessionsDir: string,
    subtitleCacheDir?: string,
  ) {
    fs.mkdirSync(this.transcodeSessionsDir, { recursive: true });
    this.subtitleCacheDir = subtitleCacheDir ?? path.join(path.dirname(this.transcodeSessionsDir), 'subtitle-cache');
  }

  public startReaper(db: DatabaseSync): void {
    // Reconcile any stale sessions from a prior crash
    try {
      const now = new Date().toISOString();
      db.prepare(
        `UPDATE playback_sessions
         SET state = 'ENDED', ended_at = ?
         WHERE state IN ('PREPARING', 'READY', 'PLAYING', 'PAUSED') AND ended_at IS NULL`,
      ).run(now);
    } catch {
      // ignore if table not ready
    }

    // Clean orphaned session temp directories on startup
    this.cleanupOrphanedDirectories();

    this.cleanupInterval = setInterval(() => {
      this.reapIdleSessions(db);
    }, 30_000);
  }

  public stopAll(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
    for (const sessionId of [...this.activeProcesses.keys()]) {
      this.stopSession(sessionId, true);
    }
  }

  public getActiveTranscodeCount(): number {
    let count = 0;
    for (const proc of this.activeProcesses.values()) {
      if (!proc.exited && !proc.cancelled) count++;
    }
    return count;
  }

  public getSessionDiagnostics(sessionId: string): { running: boolean; stderrTail: string[] } | null {
    const proc = this.activeProcesses.get(sessionId);
    if (!proc) return null;
    return {
      running: !proc.exited,
      stderrTail: proc.stderrLines.slice(-20),
    };
  }

  public touchSession(sessionId: string): void {
    const proc = this.activeProcesses.get(sessionId);
    if (proc) {
      proc.lastActivityAt = Date.now();
    }
  }

  public async startHlsSession(opts: {
    sessionId: string;
    sourceFilePath: string;
    startPositionSeconds: number;
    audioStreamIndex: number | null;
    burnSubtitleStreamIndex?: number | null;
    plan: PlaybackPlan;
    onExit?: (code: number | null, stderrTail: string[]) => void;
  }): Promise<{ hlsDir: string; playlistPath: string }> {
    const cfg = this.getConfig();
    if (this.getActiveTranscodeCount() >= cfg.maxLiveTranscodes) {
      throw new Error('TRANSCODE_LIMIT_REACHED');
    }

    const hlsDir = path.join(this.transcodeSessionsDir, opts.sessionId);
    fs.mkdirSync(hlsDir, { recursive: true });
    const playlistPath = path.join(hlsDir, 'index.m3u8');
    const segmentPattern = path.join(hlsDir, 'seg_%05d.ts');

    const args: string[] = ['-hide_banner', '-loglevel', 'warning', '-y'];

    if (opts.startPositionSeconds > 0.5) {
      args.push('-ss', opts.startPositionSeconds.toFixed(2));
    }

    args.push('-i', opts.sourceFilePath);

    const maxW = cfg.optimizationProfile.maxWidth || 1920;
    const shouldBurnBitmapSub =
      opts.plan.transcodeVideo &&
      opts.burnSubtitleStreamIndex !== undefined &&
      opts.burnSubtitleStreamIndex !== null;

    if (shouldBurnBitmapSub) {
      args.push(
        '-filter_complex',
        `[0:v:0]scale='min(${maxW},iw)':-2[vscaled];[vscaled][0:${opts.burnSubtitleStreamIndex}]overlay=eof_action=pass[vout]`,
        '-map',
        '[vout]',
      );
    } else {
      args.push('-map', '0:v:0');
    }

    if (opts.audioStreamIndex !== null) {
      args.push('-map', `0:${opts.audioStreamIndex}?`);
    } else {
      args.push('-map', '0:a:0?');
    }

    if (opts.plan.transcodeVideo) {
      args.push(
        '-c:v',
        'libx264',
        '-preset',
        cfg.optimizationProfile.preset || 'veryfast',
        '-crf',
        String(cfg.optimizationProfile.crf || 22),
        '-pix_fmt',
        'yuv420p',
        '-profile:v',
        'main',
        '-level',
        '4.1',
        '-g',
        '48',
        '-keyint_min',
        '48',
        '-sc_threshold',
        '0',
      );
      if (!shouldBurnBitmapSub) {
        // Only cap width if source exceeds maxWidth; never blindly downscale 1080p to 720p
        args.push('-vf', `scale='min(${maxW},iw)':-2`);
      }
    } else {
      args.push('-c:v', 'copy');
    }

    if (opts.plan.transcodeAudio) {
      args.push(
        '-c:a',
        'aac',
        '-ac',
        '2',
        '-ar',
        '48000',
        '-b:a',
        `${cfg.optimizationProfile.audioBitrateKbps || 160}k`,
      );
    } else {
      args.push('-c:a', 'copy');
    }

    args.push(
      '-f',
      'hls',
      '-hls_time',
      '4',
      '-hls_list_size',
      '0',
      '-hls_playlist_type',
      'event',
      '-hls_flags',
      'independent_segments',
      '-hls_segment_filename',
      segmentPattern,
      playlistPath,
    );

    logger.info('transcoding', 'FFMPEG_START', `Starting HLS session ${opts.sessionId}`, opts.sessionId, {
      mode: opts.plan.selectedMode,
      transcodeVideo: opts.plan.transcodeVideo,
      transcodeAudio: opts.plan.transcodeAudio,
      startPositionSeconds: opts.startPositionSeconds,
    });

    const child = spawn(cfg.ffmpegPath, args, {
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
    });

    const record: ActiveTranscodeProcess = {
      sessionId: opts.sessionId,
      process: child,
      hlsDir,
      stderrLines: [],
      startedAt: Date.now(),
      lastActivityAt: Date.now(),
      exited: false,
      exitCode: null,
      cancelled: false,
    };
    this.activeProcesses.set(opts.sessionId, record);

    child.stderr?.on('data', (chunk: Buffer) => {
      const lines = chunk
        .toString('utf-8')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      for (const line of lines) {
        record.stderrLines.push(line);
        if (record.stderrLines.length > 80) {
          record.stderrLines.shift();
        }
      }
    });

    child.on('exit', (code) => {
      record.exited = true;
      record.exitCode = code;
      logger.info('transcoding', 'FFMPEG_EXIT', `FFmpeg exited with code ${code}`, opts.sessionId, {
        exitCode: code,
        cancelled: record.cancelled,
      });
      if (opts.onExit) {
        opts.onExit(code, record.stderrLines.slice(-15));
      }
    });

    child.on('error', (err) => {
      record.exited = true;
      record.exitCode = -1;
      record.stderrLines.push(err.message);
      logger.error('transcoding', 'FFMPEG_SPAWN_ERROR', err.message, opts.sessionId);
    });

    // Wait for initial playlist + first segment (up to 12 seconds)
    const ready = await this.waitForInitialSegment(record, playlistPath, hlsDir, 12_000);
    if (!ready) {
      const tail = record.stderrLines.slice(-10).join(' | ');
      this.stopSession(opts.sessionId, true);
      throw new Error(`FFMPEG_STARTUP_FAILED: ${tail || 'Timed out waiting for HLS segments'}`);
    }

    return { hlsDir, playlistPath };
  }

  private async waitForInitialSegment(
    record: ActiveTranscodeProcess,
    playlistPath: string,
    hlsDir: string,
    timeoutMs: number,
  ): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (record.cancelled) return false;
      if (fs.existsSync(playlistPath)) {
        const files = fs.readdirSync(hlsDir);
        const hasSeg = files.some((f) => f.endsWith('.ts') && fs.statSync(path.join(hlsDir, f)).size > 0);
        if (hasSeg) {
          return true;
        }
      }
      if (record.exited && record.exitCode !== 0) {
        return false;
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    return fs.existsSync(playlistPath);
  }

  public stopSession(sessionId: string, cleanupFiles = true): void {
    const record = this.activeProcesses.get(sessionId);
    if (record) {
      record.cancelled = true;
      if (!record.exited) {
        try {
          record.process.kill('SIGTERM');
        } catch {
          // ignore
        }
        setTimeout(() => {
          if (!record.exited) {
            try {
              record.process.kill('SIGKILL');
            } catch {
              // ignore
            }
          }
        }, 2000);
      }
      this.activeProcesses.delete(sessionId);
    }

    if (cleanupFiles) {
      const dir = path.join(this.transcodeSessionsDir, sessionId);
      setTimeout(() => {
        try {
          if (fs.existsSync(dir)) {
            fs.rmSync(dir, { recursive: true, force: true });
          }
        } catch {
          // ignore locked cleanup failure
        }
      }, 400);
    }
  }

  private reapIdleSessions(db: DatabaseSync): void {
    const cfg = this.getConfig();
    const ttlMs = Math.max(5, cfg.transcodeTempTtlMinutes) * 60_000;
    const now = Date.now();

    for (const [sessionId, record] of this.activeProcesses.entries()) {
      if (now - record.lastActivityAt > ttlMs) {
        logger.info('transcoding', 'SESSION_IDLE_TIMEOUT', 'Stopping idle transcode session', sessionId);
        this.stopSession(sessionId, true);
        try {
          db.prepare(`UPDATE playback_sessions SET state = 'ENDED', ended_at = ? WHERE id = ?`).run(
            new Date().toISOString(),
            sessionId,
          );
        } catch {
          // ignore
        }
      }
    }
  }

  private cleanupOrphanedDirectories(): void {
    if (!fs.existsSync(this.transcodeSessionsDir)) return;
    for (const entry of fs.readdirSync(this.transcodeSessionsDir)) {
      if (!this.activeProcesses.has(entry)) {
        try {
          fs.rmSync(path.join(this.transcodeSessionsDir, entry), { recursive: true, force: true });
        } catch {
          // ignore
        }
      }
    }
  }

  /**
   * Returns an embedded text subtitle stream as WebVTT.
   *
   * Pulling a subtitle stream out of a container means reading the whole file, and players request every
   * text track at once, so all text streams of the file are extracted in a single FFmpeg pass and kept in a
   * disk cache keyed by the file's path, size and modification time. Running one FFmpeg per track made a
   * dozen processes read the same multi-GB file in parallel; next to a live transcode they hit the timeout
   * and every subtitle request failed.
   */
  public async extractEmbeddedSubtitleAsVtt(
    mediaFilePath: string,
    streamIndex: number,
    allTextStreamIndexes: number[] = [streamIndex],
  ): Promise<string> {
    const stat = fs.statSync(mediaFilePath);
    const key = crypto
      .createHash('sha1')
      .update(`${path.resolve(mediaFilePath)}|${stat.size}|${Math.floor(stat.mtimeMs)}`)
      .digest('hex');
    const dir = path.join(this.subtitleCacheDir, key);
    const cached = path.join(dir, `${streamIndex}.vtt`);
    if (fs.existsSync(cached)) {
      return fs.readFileSync(cached, 'utf-8');
    }

    let pending = this.subtitleExtractions.get(key);
    if (!pending) {
      const indexes = [...new Set([...allTextStreamIndexes, streamIndex])].sort((a, b) => a - b);
      pending = this.extractSubtitleStreamsToDir(mediaFilePath, indexes, dir).finally(() => {
        this.subtitleExtractions.delete(key);
      });
      this.subtitleExtractions.set(key, pending);
    }
    await pending;

    if (fs.existsSync(cached)) {
      return fs.readFileSync(cached, 'utf-8');
    }
    // The stream was not part of the batch that was already running: extract it on its own
    await this.extractSubtitleStreamsToDir(mediaFilePath, [streamIndex], dir);
    return fs.readFileSync(cached, 'utf-8');
  }

  private async extractSubtitleStreamsToDir(
    mediaFilePath: string,
    streamIndexes: number[],
    dir: string,
  ): Promise<string> {
    const cfg = this.getConfig();
    const tmpDir = `${dir}.tmp-${process.pid}-${Date.now()}`;
    fs.mkdirSync(tmpDir, { recursive: true });
    const args = ['-hide_banner', '-loglevel', 'error', '-y', '-i', mediaFilePath];
    for (const idx of streamIndexes) {
      args.push('-map', `0:${idx}`, '-f', 'webvtt', path.join(tmpDir, `${idx}.vtt`));
    }
    const startedAt = Date.now();
    try {
      await execFileAsync(cfg.ffmpegPath, args, {
        timeout: 300_000,
        maxBuffer: 8 * 1024 * 1024,
        windowsHide: true,
      });
      fs.mkdirSync(dir, { recursive: true });
      for (const file of fs.readdirSync(tmpDir)) {
        fs.renameSync(path.join(tmpDir, file), path.join(dir, file));
      }
      logger.info('transcoding', 'SUBTITLES_EXTRACTED', 'Extracted embedded subtitle streams', null, {
        file: mediaFilePath,
        streams: streamIndexes,
        durationMs: Date.now() - startedAt,
      });
      return dir;
    } catch (err: any) {
      logger.error('transcoding', 'SUBTITLE_EXTRACT_FAILED', 'Failed to extract embedded subtitle streams', null, {
        file: mediaFilePath,
        streams: streamIndexes,
        killed: Boolean(err?.killed),
        signal: err?.signal ?? null,
        stderr: String(err?.stderr || '').slice(-2000),
      });
      throw err;
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  public async extractSidecarSubtitleAsVtt(subtitleFilePath: string): Promise<string> {
    const cfg = this.getConfig();
    const args = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      subtitleFilePath,
      '-f',
      'webvtt',
      'pipe:1',
    ];
    const { stdout } = await execFileAsync(cfg.ffmpegPath, args, {
      timeout: 15_000,
      maxBuffer: 8 * 1024 * 1024,
    });
    return stdout;
  }

  public convertSrtToVtt(srtContent: string): string {
    const normalized = srtContent
      .replace(/^\uFEFF/, '')
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .trimStart();

    if (normalized.startsWith('WEBVTT')) {
      return normalized;
    }

    const converted = normalized.replace(
      /(\d{1,2}:)?(\d{2}):(\d{2}),(\d{3})\s*-->\s*(\d{1,2}:)?(\d{2}):(\d{2}),(\d{3})/g,
      (_m, h1, m1, s1, ms1, h2, m2, s2, ms2) =>
        `${h1 || '00:'}${m1}:${s1}.${ms1} --> ${h2 || '00:'}${m2}:${s2}.${ms2}`,
    );
    return `WEBVTT\n\n${converted}`;
  }

  public shiftWebVttTimestamps(vttContent: string, offsetMs: number): string {
    if (!Number.isFinite(offsetMs) || offsetMs <= 0) {
      return vttContent;
    }

    const parseVttMs = (ts: string): number => {
      const parts = ts.trim().split(':');
      if (parts.length === 3) {
        const h = Number(parts[0]);
        const m = Number(parts[1]);
        const [s, ms = '0'] = parts[2].split('.');
        return ((h * 3600 + m * 60 + Number(s)) * 1000) + Number(ms.padEnd(3, '0').slice(0, 3));
      }
      const m = Number(parts[0]);
      const [s, ms = '0'] = parts[1].split('.');
      return ((m * 60 + Number(s)) * 1000) + Number(ms.padEnd(3, '0').slice(0, 3));
    };

    const formatVttMs = (msVal: number): string => {
      const clamped = Math.max(0, Math.round(msVal));
      const h = Math.floor(clamped / 3_600_000);
      const m = Math.floor((clamped % 3_600_000) / 60_000);
      const s = Math.floor((clamped % 60_000) / 1000);
      const ms = clamped % 1000;
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
    };

    const normalized = vttContent.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const blocks = normalized.split(/\n{2,}/);
    const out: string[] = [];

    for (const block of blocks) {
      const lines = block.split('\n');
      const timingIdx = lines.findIndex((l) => l.includes('-->'));
      if (timingIdx === -1) {
        if (block.trim().startsWith('WEBVTT') || out.length === 0) {
          out.push(block);
        }
        continue;
      }

      const timingLine = lines[timingIdx];
      const match = timingLine.match(
        /((?:\d{1,2}:)?\d{2}:\d{2}\.\d{3})\s*-->\s*((?:\d{1,2}:)?\d{2}:\d{2}\.\d{3})(.*)/,
      );
      if (!match) continue;

      const startShifted = parseVttMs(match[1]) - offsetMs;
      const endShifted = parseVttMs(match[2]) - offsetMs;
      if (endShifted <= 0) continue;

      const newTiming = `${formatVttMs(Math.max(0, startShifted))} --> ${formatVttMs(endShifted)}${match[3] || ''}`;
      const rebuilt = [...lines.slice(0, timingIdx), newTiming, ...lines.slice(timingIdx + 1)].join('\n');
      out.push(rebuilt);
    }

    return out.length > 0 ? out.join('\n\n') : 'WEBVTT\n\n';
  }
}
