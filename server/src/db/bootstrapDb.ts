import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import Database from 'better-sqlite3';
import { config } from '../config.js';

/**
 * Ensures the SQLite database file exists before the server opens it:
 * 1. If DATABASE_DOWNLOAD_URL is configured and the local .db file is missing (e.g. Render ephemeral disk),
 *    downloads the latest snapshot atomically.
 * 2. Otherwise, if a legacy data/reviewguessr.sqlite exists locally and reviewguessr.db does not,
 *    checkpoints and copies it once to preserve previously seeded data.
 */
export async function bootstrapDatabase(
  dbPath: string = config.databasePath,
  downloadUrl: string = config.databaseDownloadUrl
): Promise<void> {
  if (dbPath === ':memory:') return;

  const exists = fs.existsSync(dbPath) && fs.statSync(dbPath).size > 0;
  if (exists) return;

  await fsp.mkdir(path.dirname(dbPath), { recursive: true });

  if (downloadUrl) {
    console.log(`[DB Bootstrap] Downloading SQLite snapshot from ${downloadUrl}...`);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 120_000);
    try {
      const res = await fetch(downloadUrl, {
        redirect: 'follow',
        headers: { 'User-Agent': 'ReviewGuessr/1.0' },
        signal: controller.signal,
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status} downloading DB snapshot`);
      }

      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 4096 || buf.subarray(0, 15).toString('ascii') !== 'SQLite format 3') {
        throw new Error(`Downloaded payload (${buf.length} bytes) is not a valid SQLite file`);
      }

      const tmpPath = `${dbPath}.download.tmp`;
      await fsp.writeFile(tmpPath, buf);
      await fsp.rename(tmpPath, dbPath);
      console.log(
        `[DB Bootstrap] Ready (${(buf.length / (1024 * 1024)).toFixed(2)} MB -> ${dbPath})`
      );
      return;
    } catch (err) {
      console.error('[DB Bootstrap] Download failed:', err);
      throw err;
    } finally {
      clearTimeout(timeout);
    }
  }

  // Local one-time migration from legacy reviewguessr.sqlite -> reviewguessr.db
  if (
    dbPath === config.databasePath &&
    config.legacyDatabasePath !== dbPath &&
    fs.existsSync(config.legacyDatabasePath)
  ) {
    console.log('[DB Bootstrap] Migrating legacy reviewguessr.sqlite -> reviewguessr.db...');
    const legacy = new Database(config.legacyDatabasePath);
    try {
      legacy.pragma('wal_checkpoint(TRUNCATE)');
      legacy.pragma('journal_mode = DELETE');
    } finally {
      legacy.close();
    }
    await fsp.copyFile(config.legacyDatabasePath, dbPath);
    console.log('[DB Bootstrap] Legacy DB migrated cleanly.');
  }
}
