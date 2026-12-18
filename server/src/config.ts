import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '../..');

function resolvePath(envValue: string | undefined, fallbackRelative: string): string {
  if (!envValue) {
    return path.resolve(projectRoot, fallbackRelative);
  }
  if (envValue === ':memory:') return ':memory:';
  return path.isAbsolute(envValue) ? envValue : path.resolve(projectRoot, 'server', envValue);
}

export function parseCorsOrigins(raw: string | undefined): string[] {
  const defaults = [
    'http://127.0.0.1:5173',
    'http://localhost:5173',
    'http://127.0.0.1:3001',
    'http://localhost:3001',
  ];
  if (!raw || !raw.trim()) {
    return defaults;
  }
  const parsed = raw
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return parsed.length > 0 ? parsed : defaults;
}

const defaultSecret = crypto
  .createHash('sha256')
  .update(`reviewguessr-dev-secret:${projectRoot}`)
  .digest('hex');

const isRender = process.env.RENDER === 'true' || Boolean(process.env.RENDER_EXTERNAL_URL);
const enableDailySync =
  process.env.ENABLE_DAILY_SYNC !== undefined
    ? process.env.ENABLE_DAILY_SYNC !== 'false'
    : !isRender;

export const config = {
  port: Number(process.env.PORT) || 3001,
  host: process.env.HOST ?? '0.0.0.0',
  databasePath: resolvePath(process.env.DATABASE_PATH, 'data/reviewguessr.db'),
  legacyDatabasePath: path.resolve(projectRoot, 'data/reviewguessr.sqlite'),
  databaseDownloadUrl: (process.env.DATABASE_DOWNLOAD_URL ?? '').trim(),
  screenshotCacheDir: resolvePath(process.env.SCREENSHOT_CACHE_DIR, 'data/screenshots'),
  clientDistDir: path.resolve(projectRoot, 'client/dist'),
  tokenSecret: process.env.ROUND_TOKEN_SECRET || process.env.TOKEN_SECRET || defaultSecret,
  corsOrigins: parseCorsOrigins(process.env.CORS_ORIGINS),
  upstashRedisRestUrl: (process.env.UPSTASH_REDIS_REST_URL ?? '').trim().replace(/\/+$/, ''),
  upstashRedisRestToken: (process.env.UPSTASH_REDIS_REST_TOKEN ?? '').trim(),
  enableDailySync,
  isRender,
  dailyEpochUtc: '2026-12-18',
};
