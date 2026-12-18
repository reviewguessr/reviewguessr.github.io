import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema.js';
import { config } from '../config.js';

export type AppDb = BetterSQLite3Database<typeof schema>;

export interface DbContext {
  sqlite: Database.Database;
  db: AppDb;
}

const INIT_SQL = `
CREATE TABLE IF NOT EXISTS games (
  appid INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  aliases_json TEXT NOT NULL DEFAULT '[]',
  extra_redact_terms_json TEXT NOT NULL DEFAULT '[]',
  release_year INTEGER,
  genres_json TEXT NOT NULL DEFAULT '[]',
  header_image TEXT,
  screenshot_url TEXT,
  price_formatted TEXT,
  discount_percent INTEGER NOT NULL DEFAULT 0,
  is_free INTEGER NOT NULL DEFAULT 0,
  popularity_rank INTEGER,
  reviews_total_en INTEGER,
  reviews_total_tr INTEGER,
  in_top_1000 INTEGER NOT NULL DEFAULT 0,
  last_seeded_at INTEGER,
  last_reviews_refreshed_at INTEGER,
  last_daily_at TEXT,
  last_daily_en_at TEXT,
  last_daily_tr_at TEXT,
  seeded_at TEXT,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS sync_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  steam_review_id TEXT NOT NULL,
  appid INTEGER NOT NULL REFERENCES games(appid) ON DELETE CASCADE,
  language TEXT NOT NULL,
  raw_text TEXT NOT NULL,
  redacted_segments_json TEXT NOT NULL,
  normalized_text TEXT NOT NULL,
  voted_up INTEGER NOT NULL,
  playtime_hours INTEGER NOT NULL DEFAULT 0,
  timestamp_created INTEGER NOT NULL,
  votes_up INTEGER NOT NULL DEFAULT 0,
  votes_funny INTEGER NOT NULL DEFAULT 0,
  quality_score REAL NOT NULL DEFAULT 0,
  source_bucket TEXT NOT NULL DEFAULT 'all',
  used_in_daily_at TEXT,
  reported_count INTEGER NOT NULL DEFAULT 0,
  is_disabled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS reviews_steam_review_id_idx ON reviews(steam_review_id);
CREATE INDEX IF NOT EXISTS reviews_appid_lang_idx ON reviews(appid, language);
CREATE INDEX IF NOT EXISTS reviews_lang_daily_idx ON reviews(language, used_in_daily_at, is_disabled);

CREATE TABLE IF NOT EXISTS daily_challenges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  challenge_date TEXT NOT NULL,
  challenge_number INTEGER NOT NULL,
  language TEXT NOT NULL,
  round_index INTEGER NOT NULL,
  appid INTEGER NOT NULL REFERENCES games(appid) ON DELETE CASCADE,
  review_id INTEGER NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  clue_review_id INTEGER REFERENCES reviews(id) ON DELETE SET NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS daily_challenges_date_lang_round_idx
  ON daily_challenges(challenge_date, language, round_index);

CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  review_id INTEGER NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  reason TEXT NOT NULL DEFAULT 'bad_review',
  session_id TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS reports_review_id_idx ON reports(review_id);

CREATE TABLE IF NOT EXISTS session_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  language TEXT NOT NULL,
  review_id INTEGER NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  appid INTEGER NOT NULL REFERENCES games(appid) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS session_history_session_lang_created_idx
  ON session_history(session_id, language, created_at);
CREATE INDEX IF NOT EXISTS session_history_session_review_idx
  ON session_history(session_id, review_id);

CREATE TABLE IF NOT EXISTS endless_sessions (
  session_id TEXT NOT NULL,
  language TEXT NOT NULL,
  active_round_json TEXT,
  current_streak INTEGER NOT NULL DEFAULT 0,
  best_streak INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS endless_sessions_sid_lang_idx
  ON endless_sessions(session_id, language);

CREATE TABLE IF NOT EXISTS leaderboard_entries (
  session_id TEXT PRIMARY KEY,
  nickname TEXT,
  best_en INTEGER NOT NULL DEFAULT 0,
  best_tr INTEGER NOT NULL DEFAULT 0,
  best_en_at INTEGER NOT NULL DEFAULT 0,
  best_tr_at INTEGER NOT NULL DEFAULT 0,
  best_all_lang TEXT NOT NULL DEFAULT 'en',
  updated_at INTEGER NOT NULL
);
`;

/**
 * Safe idempotent SQLite migrations for existing databases.
 */
function runIdempotentMigrations(sqlite: Database.Database): void {
  const cols = sqlite.prepare('PRAGMA table_info(games)').all() as Array<{ name: string }>;
  const existing = new Set(cols.map((c) => c.name));

  const additions: Array<{ col: string; ddl: string }> = [
    { col: 'popularity_rank', ddl: 'ALTER TABLE games ADD COLUMN popularity_rank INTEGER' },
    { col: 'reviews_total_en', ddl: 'ALTER TABLE games ADD COLUMN reviews_total_en INTEGER' },
    { col: 'reviews_total_tr', ddl: 'ALTER TABLE games ADD COLUMN reviews_total_tr INTEGER' },
    {
      col: 'in_top_1000',
      ddl: 'ALTER TABLE games ADD COLUMN in_top_1000 INTEGER NOT NULL DEFAULT 0',
    },
    { col: 'last_seeded_at', ddl: 'ALTER TABLE games ADD COLUMN last_seeded_at INTEGER' },
    {
      col: 'last_reviews_refreshed_at',
      ddl: 'ALTER TABLE games ADD COLUMN last_reviews_refreshed_at INTEGER',
    },
  ];

  for (const item of additions) {
    if (!existing.has(item.col)) {
      sqlite.exec(item.ddl);
    }
  }

  sqlite.exec(
    'CREATE INDEX IF NOT EXISTS games_top1000_rank_idx ON games(in_top_1000, popularity_rank);'
  );

  // Enforce one report per (review_id, session_id) in SQLite fallback
  sqlite.exec(`
    DELETE FROM reports
    WHERE session_id IS NOT NULL
      AND id NOT IN (
        SELECT MIN(id) FROM reports WHERE session_id IS NOT NULL GROUP BY review_id, session_id
      );
  `);
  sqlite.exec(
    'CREATE UNIQUE INDEX IF NOT EXISTS reports_review_session_uniq_idx ON reports(review_id, session_id) WHERE session_id IS NOT NULL;'
  );

  // Backfill last_seeded_at from legacy ISO seeded_at where missing
  sqlite
    .prepare(
      `UPDATE games
       SET last_seeded_at = CAST(strftime('%s', seeded_at) AS INTEGER) * 1000
       WHERE last_seeded_at IS NULL AND seeded_at IS NOT NULL`
    )
    .run();
}

export function createDatabase(dbPath: string = config.databasePath): DbContext {
  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    fs.mkdirSync(dir, { recursive: true });
  }
  const sqlite = new Database(dbPath);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');
  sqlite.exec(INIT_SQL);
  runIdempotentMigrations(sqlite);

  const db = drizzle(sqlite, { schema });
  return { sqlite, db };
}

let singleton: DbContext | null = null;

export function getDatabase(): DbContext {
  if (!singleton) {
    singleton = createDatabase();
  }
  return singleton;
}

export function closeDatabase(): void {
  if (singleton) {
    singleton.sqlite.close();
    singleton = null;
  }
}

/**
 * Flushes WAL into the main DB file and switches to DELETE journal mode
 * so the resulting .db file is completely self-contained and portable.
 */
export function checkpointDatabaseFile(dbPath: string = config.databasePath): void {
  if (dbPath === ':memory:') return;
  closeDatabase();
  const sqlite = new Database(dbPath);
  sqlite.pragma('busy_timeout = 5000');
  sqlite.pragma('wal_checkpoint(TRUNCATE)');
  sqlite.pragma('journal_mode = DELETE');
  sqlite.close();
}
