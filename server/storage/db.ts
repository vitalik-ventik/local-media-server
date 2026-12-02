import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS } from './migrations.ts';
import { logger } from '../logger.ts';

export class DatabaseManager {
  public readonly db: DatabaseSync;
  public readonly dbPath: string;
  private readonly backupsDir: string;

  constructor(dbPath: string, backupsDir: string) {
    this.dbPath = dbPath;
    this.backupsDir = backupsDir;
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    fs.mkdirSync(backupsDir, { recursive: true });

    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA busy_timeout = 5000;');

    this.runMigrations();
  }

  private runMigrations(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );
    `);

    const appliedRows = this.db
      .prepare('SELECT version FROM schema_migrations')
      .all() as Array<{ version: number }>;
    const applied = new Set(appliedRows.map((r) => r.version));

    const pending = MIGRATIONS.filter((m) => !applied.has(m.version)).sort(
      (a, b) => a.version - b.version,
    );

    if (pending.length === 0) return;

    // Back up existing database before applying pending migrations
    if (fs.existsSync(this.dbPath) && fs.statSync(this.dbPath).size > 0 && applied.size > 0) {
      this.createBackup('pre-migration');
    }

    for (const migration of pending) {
      try {
        this.db.exec('BEGIN IMMEDIATE;');
        migration.up(this.db);
        this.db
          .prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
          .run(migration.version, migration.name, new Date().toISOString());
        this.db.exec('COMMIT;');
        logger.info('storage', 'MIGRATION_APPLIED', `Applied migration v${migration.version}: ${migration.name}`);
      } catch (err) {
        try {
          this.db.exec('ROLLBACK;');
        } catch {
          // ignore rollback errors
        }
        logger.error('storage', 'MIGRATION_FAILED', `Migration v${migration.version} failed`, null, {
          error: err instanceof Error ? err.message : String(err),
        });
        throw err;
      }
    }
  }

  public createBackup(prefix = 'manual'): string {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupFile = path.join(this.backupsDir, `media-server-${prefix}-${stamp}.sqlite`);
    // Use SQLite VACUUM INTO for consistent hot backup if supported, else file copy
    try {
      const escaped = backupFile.replace(/'/g, "''");
      this.db.exec(`VACUUM INTO '${escaped}';`);
    } catch {
      fs.copyFileSync(this.dbPath, backupFile);
    }
    logger.info('storage', 'BACKUP_CREATED', `Created database backup`, null, { backupFile });
    return backupFile;
  }

  public transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const result = fn();
      this.db.exec('COMMIT;');
      return result;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK;');
      } catch {
        // ignore
      }
      throw err;
    }
  }

  public close(): void {
    this.db.close();
  }
}
