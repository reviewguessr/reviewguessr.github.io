import {
  sqliteTable,
  integer,
  text,
  real,
  uniqueIndex,
  index,
} from 'drizzle-orm/sqlite-core';

/** Values of `reviews.is_disabled`. Only REVIEW_ACTIVE reviews are ever dealt as a round. */
export const REVIEW_ACTIVE = 0;
/** Hidden after enough player reports */
export const REVIEW_REPORTED = 1;
/** Hidden by the curator: readable, but says nothing about the game (may still back up clue 4) */
export const REVIEW_GENERIC = 2;
/** Hidden by the curator: wrong language, spoiler or broken format */
export const REVIEW_UNFIT = 3;

export const games = sqliteTable(
  'games',
  {
    appid: integer('appid').primaryKey(),
    name: text('name').notNull(),
    aliasesJson: text('aliases_json').notNull().default('[]'),
    extraRedactTermsJson: text('extra_redact_terms_json').notNull().default('[]'),
    releaseYear: integer('release_year'),
    genresJson: text('genres_json').notNull().default('[]'),
    headerImage: text('header_image'),
    screenshotUrl: text('screenshot_url'),
    priceFormatted: text('price_formatted'),
    discountPercent: integer('discount_percent').notNull().default(0),
    isFree: integer('is_free').notNull().default(0),
    popularityRank: integer('popularity_rank'),
    // Steam reviews written in each language: how well known the game is among those players
    reviewsTotalEn: integer('reviews_total_en'),
    reviewsTotalTr: integer('reviews_total_tr'),
    inTop1000: integer('in_top_1000').notNull().default(0),
    lastSeededAt: integer('last_seeded_at'),
    lastReviewsRefreshedAt: integer('last_reviews_refreshed_at'),
    lastDailyAt: text('last_daily_at'),
    lastDailyEnAt: text('last_daily_en_at'),
    lastDailyTrAt: text('last_daily_tr_at'),
    seededAt: text('seeded_at'),
    updatedAt: text('updated_at'),
  },
  (table) => [index('games_top1000_rank_idx').on(table.inTop1000, table.popularityRank)]
);

export const syncMeta = sqliteTable('sync_meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const reviews = sqliteTable(
  'reviews',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    steamReviewId: text('steam_review_id').notNull(),
    appid: integer('appid')
      .notNull()
      .references(() => games.appid, { onDelete: 'cascade' }),
    language: text('language').notNull(), // 'en' | 'tr'
    rawText: text('raw_text').notNull(),
    redactedSegmentsJson: text('redacted_segments_json').notNull(),
    normalizedText: text('normalized_text').notNull(),
    votedUp: integer('voted_up').notNull(), // 1 or 0
    playtimeHours: integer('playtime_hours').notNull().default(0),
    timestampCreated: integer('timestamp_created').notNull(),
    votesUp: integer('votes_up').notNull().default(0),
    votesFunny: integer('votes_funny').notNull().default(0),
    qualityScore: real('quality_score').notNull().default(0),
    sourceBucket: text('source_bucket').notNull().default('all'), // 'alltime' | 'all' (pre-fix, really last 30 days) | 'recent30' | 'recent14'
    usedInDailyAt: text('used_in_daily_at'),
    reportedCount: integer('reported_count').notNull().default(0),
    isDisabled: integer('is_disabled').notNull().default(0),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('reviews_steam_review_id_idx').on(table.steamReviewId),
    index('reviews_appid_lang_idx').on(table.appid, table.language),
    index('reviews_lang_daily_idx').on(table.language, table.usedInDailyAt, table.isDisabled),
  ]
);

export const dailyChallenges = sqliteTable(
  'daily_challenges',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    challengeDate: text('challenge_date').notNull(), // UTC YYYY-MM-DD
    challengeNumber: integer('challenge_number').notNull(),
    language: text('language').notNull(), // 'en' | 'tr'
    roundIndex: integer('round_index').notNull(), // 0..4
    appid: integer('appid')
      .notNull()
      .references(() => games.appid, { onDelete: 'cascade' }),
    reviewId: integer('review_id')
      .notNull()
      .references(() => reviews.id, { onDelete: 'cascade' }),
    clueReviewId: integer('clue_review_id').references(() => reviews.id, {
      onDelete: 'set null',
    }),
  },
  (table) => [
    uniqueIndex('daily_challenges_date_lang_round_idx').on(
      table.challengeDate,
      table.language,
      table.roundIndex
    ),
  ]
);

export const reports = sqliteTable(
  'reports',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    reviewId: integer('review_id')
      .notNull()
      .references(() => reviews.id, { onDelete: 'cascade' }),
    reason: text('reason').notNull().default('bad_review'),
    sessionId: text('session_id'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('reports_review_id_idx').on(table.reviewId)]
);

export const sessionHistory = sqliteTable(
  'session_history',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    sessionId: text('session_id').notNull(),
    language: text('language').notNull(), // 'en' | 'tr'
    reviewId: integer('review_id')
      .notNull()
      .references(() => reviews.id, { onDelete: 'cascade' }),
    appid: integer('appid')
      .notNull()
      .references(() => games.appid, { onDelete: 'cascade' }),
    createdAt: integer('created_at').notNull(), // Unix ms
  },
  (table) => [
    index('session_history_session_lang_created_idx').on(
      table.sessionId,
      table.language,
      table.createdAt
    ),
    index('session_history_session_review_idx').on(table.sessionId, table.reviewId),
  ]
);

export const endlessSessions = sqliteTable(
  'endless_sessions',
  {
    sessionId: text('session_id').notNull(),
    language: text('language').notNull(), // 'en' | 'tr'
    activeRoundJson: text('active_round_json'),
    currentStreak: integer('current_streak').notNull().default(0),
    bestStreak: integer('best_streak').notNull().default(0),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('endless_sessions_sid_lang_idx').on(table.sessionId, table.language),
  ]
);

export const leaderboardEntries = sqliteTable('leaderboard_entries', {
  sessionId: text('session_id').primaryKey(),
  nickname: text('nickname'),
  bestEn: integer('best_en').notNull().default(0),
  bestTr: integer('best_tr').notNull().default(0),
  bestEnAt: integer('best_en_at').notNull().default(0),
  bestTrAt: integer('best_tr_at').notNull().default(0),
  bestAllLang: text('best_all_lang').notNull().default('en'),
  updatedAt: integer('updated_at').notNull(),
});

export type GameRow = typeof games.$inferSelect;
export type ReviewRow = typeof reviews.$inferSelect;
export type DailyChallengeRow = typeof dailyChallenges.$inferSelect;
