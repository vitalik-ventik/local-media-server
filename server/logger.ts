import fs from 'node:fs';
import path from 'node:path';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface StructuredLogEntry {
  timestamp: string;
  level: LogLevel;
  component: string;
  contextId: string | null;
  eventCode: string;
  message: string;
  meta?: Record<string, unknown>;
}

const SECRET_KEY_PATTERN = /(api_?key|token|secret|password|pin|authorization)/i;

function sanitizeMeta(obj: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!obj) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SECRET_KEY_PATTERN.test(k)) {
      out[k] = v ? '[REDACTED]' : '';
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = sanitizeMeta(v as Record<string, unknown>);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export class StructuredLogger {
  private readonly buffer: StructuredLogEntry[] = [];
  private readonly maxBuffer = 400;
  private logFilePath: string | null = null;
  private minLevel: LogLevel = 'info';

  private static levelWeight: Record<LogLevel, number> = {
    debug: 0,
    info: 1,
    warn: 2,
    error: 3,
  };

  public configure(logsDir: string, level: LogLevel): void {
    fs.mkdirSync(logsDir, { recursive: true });
    this.logFilePath = path.join(logsDir, 'server.log');
    this.minLevel = level;
  }

  public log(
    level: LogLevel,
    component: string,
    eventCode: string,
    message: string,
    contextId: string | null = null,
    meta?: Record<string, unknown>,
  ): void {
    if (StructuredLogger.levelWeight[level] < StructuredLogger.levelWeight[this.minLevel]) {
      return;
    }

    const entry: StructuredLogEntry = {
      timestamp: new Date().toISOString(),
      level,
      component,
      contextId,
      eventCode,
      message,
      meta: sanitizeMeta(meta),
    };

    this.buffer.push(entry);
    if (this.buffer.length > this.maxBuffer) {
      this.buffer.shift();
    }

    if (this.logFilePath) {
      try {
        fs.appendFileSync(this.logFilePath, JSON.stringify(entry) + '\n', 'utf-8');
      } catch {
        // Do not crash server on log write failure
      }
    }
  }

  public info(component: string, eventCode: string, message: string, contextId?: string | null, meta?: Record<string, unknown>): void {
    this.log('info', component, eventCode, message, contextId ?? null, meta);
  }

  public warn(component: string, eventCode: string, message: string, contextId?: string | null, meta?: Record<string, unknown>): void {
    this.log('warn', component, eventCode, message, contextId ?? null, meta);
  }

  public error(component: string, eventCode: string, message: string, contextId?: string | null, meta?: Record<string, unknown>): void {
    this.log('error', component, eventCode, message, contextId ?? null, meta);
  }

  public debug(component: string, eventCode: string, message: string, contextId?: string | null, meta?: Record<string, unknown>): void {
    this.log('debug', component, eventCode, message, contextId ?? null, meta);
  }

  public getRecent(limit = 100, levelFilter?: LogLevel): StructuredLogEntry[] {
    const items = levelFilter
      ? this.buffer.filter((e) => e.level === levelFilter)
      : this.buffer;
    return items.slice(-limit).reverse();
  }
}

export const logger = new StructuredLogger();
