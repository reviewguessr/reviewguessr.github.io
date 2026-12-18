import crypto from 'node:crypto';
import { eq, and, isNull, desc, asc, inArray } from 'drizzle-orm';
import type { AppDb } from '../db/index.js';
import {
  games,
  reviews,
  dailyChallenges,
  reports,
  sessionHistory,
  type GameRow,
  type ReviewRow,
} from '../db/schema.js';
import { config } from '../config.js';
import { encryptRoundToken, decryptRoundToken, type RoundTokenPayload } from '../lib/roundToken.js';
import { getLivePlayerCount } from '../lib/steamClient.js';
import { searchGames, type SearchableGame, type SearchResultItem } from '../lib/fuzzySearch.js';
import type { RedactedSegment } from '../lib/redactor.js';
import type { SupportedLang } from '../lib/reviewFilter.js';

export const MAX_ATTEMPTS = 5;
export const DAILY_ROUNDS_COUNT = 5;
const DAILY_GAME_COOLDOWN_DAYS = 30;
const ENDLESS_GAME_COOLDOWN_ROUNDS = 30;

export interface ClientReviewSnippet {
  segments: RedactedSegment[];
  votedUp: boolean;
  playtimeHours: number;
  timestampCreated: number;
}

export interface ClientRound {
  roundIndex?: number;
  roundToken: string;
  review: ClientReviewSnippet;
}

export type CluePayload =
  | { index: 1; type: 'metadata'; releaseYear: number | null; genres: string[] }
  | {
      index: 2;
      type: 'live_steam';
      livePlayerCount: number | null;
      priceFormatted: string | null;
      discountPercent: number;
      isFree: boolean;
    }
  | { index: 3; type: 'screenshot'; imageUrl: string }
  | { index: 4; type: 'second_review'; review: ClientReviewSnippet | null };

export interface RevealPayload {
  appid: number;
  name: string;
  releaseYear: number | null;
  genres: string[];
  headerImage: string;
  steamUrl: string;
  rawText: string;
  votedUp: boolean;
  playtimeHours: number;
  timestampCreated: number;
  livePlayerCount: number | null;
  priceFormatted: string | null;
  discountPercent: number;
  isFree: boolean;
  reviewId: number;
}

export function getUtcDateString(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function getChallengeNumber(utcDateStr: string): number {
  const epochMs = Date.parse(`${config.dailyEpochUtc}T00:00:00Z`);
  const targetMs = Date.parse(`${utcDateStr}T00:00:00Z`);
  const diffDays = Math.floor((targetMs - epochMs) / (24 * 60 * 60 * 1000));
  return Math.max(1, diffDays + 1);
}

function daysBetweenIsoDates(olderIso: string, newerIso: string): number {
  const a = Date.parse(`${olderIso}T00:00:00Z`);
  const b = Date.parse(`${newerIso}T00:00:00Z`);
  return Math.floor((b - a) / (24 * 60 * 60 * 1000));
}

function deterministicScore(seed: string): number {
  const hash = crypto.createHash('sha256').update(seed).digest();
  return hash.readUInt32BE(0) / 0xffffffff;
}

function parseJsonArray(json: string | null | undefined): string[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function parseSegments(json: string): RedactedSegment[] {
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function toClientReview(row: ReviewRow): ClientReviewSnippet {
  return {
    segments: parseSegments(row.redactedSegmentsJson),
    votedUp: row.votedUp === 1,
    playtimeHours: row.playtimeHours,
    timestampCreated: row.timestampCreated,
  };
}

export class GameService {
  private readonly db: AppDb;
  private searchCache: SearchableGame[] | null = null;
  private searchCacheAt = 0;

  constructor(db: AppDb) {
    this.db = db;
  }

  invalidateSearchCache(): void {
    this.searchCache = null;
  }

  private getSearchableGames(): SearchableGame[] {
    const now = Date.now();
    if (this.searchCache && now - this.searchCacheAt < 60_000) {
      return this.searchCache;
    }
    const rows = this.db.select().from(games).all();
    this.searchCache = rows.map((r) => ({
      appid: r.appid,
      name: r.name,
      aliases: parseJsonArray(r.aliasesJson),
      releaseYear: r.releaseYear,
    }));
    this.searchCacheAt = now;
    return this.searchCache;
  }

  searchCatalog(query: string, excludeAppIds: number[] = [], limit = 10): SearchResultItem[] {
    return searchGames(this.getSearchableGames(), query, new Set(excludeAppIds), limit);
  }

  getGameByAppId(appid: number): GameRow | undefined {
    return this.db.select().from(games).where(eq(games.appid, appid)).get();
  }

  /**
   * Returns (or deterministically generates) today's 5 Daily Challenge rounds for a UTC date + language.
   * Enforces:
   * - Permanent exclusion of any review already used in Daily Mode (used_in_daily_at IS NOT NULL).
   * - 30-day cooldown on games used in Daily Mode (last_daily_at / per-lang daily date).
   */
  getOrCreateDailyChallenge(lang: SupportedLang, utcDateStr: string = getUtcDateString()): {
    mode: 'daily';
    lang: SupportedLang;
    challengeDate: string;
    challengeNumber: number;
    totalRounds: number;
    rounds: ClientRound[];
  } {
    const challengeNumber = getChallengeNumber(utcDateStr);

    let existing = this.db
      .select()
      .from(dailyChallenges)
      .where(
        and(
          eq(dailyChallenges.challengeDate, utcDateStr),
          eq(dailyChallenges.language, lang)
        )
      )
      .orderBy(asc(dailyChallenges.roundIndex))
      .all();

    if (existing.length < DAILY_ROUNDS_COUNT) {
      this.generateDailyChallengeRows(lang, utcDateStr, challengeNumber);
      existing = this.db
        .select()
        .from(dailyChallenges)
        .where(
          and(
            eq(dailyChallenges.challengeDate, utcDateStr),
            eq(dailyChallenges.language, lang)
          )
        )
        .orderBy(asc(dailyChallenges.roundIndex))
        .all();
    }

    const rounds: ClientRound[] = [];
    for (const entry of existing) {
      const rev = this.db.select().from(reviews).where(eq(reviews.id, entry.reviewId)).get();
      if (!rev) continue;

      const token = encryptRoundToken({
        mode: 'daily',
        lang,
        appid: entry.appid,
        reviewId: entry.reviewId,
        clueReviewId: entry.clueReviewId ?? null,
        challengeDate: utcDateStr,
        challengeNumber,
        roundIndex: entry.roundIndex,
        iat: Date.now(),
      });

      rounds.push({
        roundIndex: entry.roundIndex,
        roundToken: token,
        review: toClientReview(rev),
      });
    }

    return {
      mode: 'daily',
      lang,
      challengeDate: utcDateStr,
      challengeNumber,
      totalRounds: rounds.length,
      rounds,
    };
  }

  private generateDailyChallengeRows(
    lang: SupportedLang,
    utcDateStr: string,
    challengeNumber: number
  ): void {
    // Load all eligible (unused in daily, non-disabled) reviews for this language
    const unusedReviews = this.db
      .select()
      .from(reviews)
      .where(
        and(
          eq(reviews.language, lang),
          isNull(reviews.usedInDailyAt),
          eq(reviews.isDisabled, 0)
        )
      )
      .all();

    // Group eligible reviews by appid
    const byGame = new Map<number, ReviewRow[]>();
    for (const r of unusedReviews) {
      const list = byGame.get(r.appid) ?? [];
      list.push(r);
      byGame.set(r.appid, list);
    }

    // Fallback: if the DB ran completely out of unused reviews (rare in long-term testing), allow non-disabled reviews
    if (byGame.size < DAILY_ROUNDS_COUNT) {
      const allActive = this.db
        .select()
        .from(reviews)
        .where(and(eq(reviews.language, lang), eq(reviews.isDisabled, 0)))
        .all();
      for (const r of allActive) {
        const list = byGame.get(r.appid) ?? [];
        if (!list.some((x) => x.id === r.id)) {
          list.push(r);
          byGame.set(r.appid, list);
        }
      }
    }

    const candidateAppIds = Array.from(byGame.keys());
    if (candidateAppIds.length === 0) return;

    const allGames = this.db
      .select()
      .from(games)
      .where(inArray(games.appid, candidateAppIds))
      .all();

    // Prefer Top 1,000 games when enough seeded Top 1,000 games exist
    const top1000Games = allGames.filter((g) => g.inTop1000 === 1);
    const eligibleGames = top1000Games.length >= DAILY_ROUNDS_COUNT ? top1000Games : allGames;

    // Partition games by 30-day cooldown eligibility
    const offCooldown: GameRow[] = [];
    const onCooldown: GameRow[] = [];

    for (const g of eligibleGames) {
      const lastDate = lang === 'tr' ? g.lastDailyTrAt : g.lastDailyEnAt;
      if (!lastDate || daysBetweenIsoDates(lastDate, utcDateStr) >= DAILY_GAME_COOLDOWN_DAYS) {
        offCooldown.push(g);
      } else {
        onCooldown.push(g);
      }
    }

    // Deterministically shuffle off-cooldown games using UTC date + lang
    const sortDeterministically = (list: GameRow[], salt = '') =>
      [...list].sort((a, b) => {
        const sa = deterministicScore(`${utcDateStr}:${lang}:${salt}:${a.appid}`);
        const sb = deterministicScore(`${utcDateStr}:${lang}:${salt}:${b.appid}`);
        return sa - sb;
      });

    // If we ever need fallback from onCooldown (small DB), pick oldest-used first
    onCooldown.sort((a, b) => {
      const da = (lang === 'tr' ? a.lastDailyTrAt : a.lastDailyEnAt) ?? '';
      const dbStr = (lang === 'tr' ? b.lastDailyTrAt : b.lastDailyEnAt) ?? '';
      return da.localeCompare(dbStr);
    });

    // Popularity-weighted Daily curve:
    // Rounds 1-2: higher popularity (rank <= 150)
    // Round 3: mid-tier (rank 151..450)
    // Rounds 4-5: deeper cuts (rank > 450, or remaining eligible pool)
    const highPop = sortDeterministically(
      offCooldown.filter((g) => g.popularityRank !== null && g.popularityRank <= 150),
      'high'
    );
    const midPop = sortDeterministically(
      offCooldown.filter(
        (g) => g.popularityRank !== null && g.popularityRank > 150 && g.popularityRank <= 450
      ),
      'mid'
    );
    const deepCuts = sortDeterministically(
      offCooldown.filter((g) => g.popularityRank === null || g.popularityRank > 450),
      'deep'
    );
    const fallbackPool = [...sortDeterministically(offCooldown, 'any'), ...onCooldown];

    const selectedGames: GameRow[] = [];
    const pickedIds = new Set<number>();

    const pickFrom = (buckets: GameRow[][]) => {
      for (const bucket of buckets) {
        for (const g of bucket) {
          if (!pickedIds.has(g.appid)) {
            selectedGames.push(g);
            pickedIds.add(g.appid);
            return;
          }
        }
      }
    };

    // Round 1 & 2: iconic / high popularity
    pickFrom([highPop, midPop, fallbackPool]);
    pickFrom([highPop, midPop, fallbackPool]);
    // Round 3: mid tier
    pickFrom([midPop, highPop, deepCuts, fallbackPool]);
    // Round 4 & 5: deeper cuts
    pickFrom([deepCuts, midPop, fallbackPool]);
    pickFrom([deepCuts, midPop, fallbackPool]);

    for (let idx = 0; idx < selectedGames.length; idx++) {
      const g = selectedGames[idx];
      const pool = (byGame.get(g.appid) ?? []).sort((a, b) => b.qualityScore - a.qualityScore);
      if (pool.length === 0) continue;

      // Pick deterministically from the top tier (top 8 reviews by qualityScore) for variety + quality
      const topSlice = pool.slice(0, Math.min(8, pool.length));
      const pickIdx = Math.floor(
        deterministicScore(`${utcDateStr}:${lang}:rev:${g.appid}`) * topSlice.length
      );
      const mainReview = topSlice[Math.min(pickIdx, topSlice.length - 1)];

      // Pick a distinct second review for Clue 4 (preferring shorter vetted review)
      const allGameReviews = this.db
        .select()
        .from(reviews)
        .where(
          and(
            eq(reviews.appid, g.appid),
            eq(reviews.language, lang),
            eq(reviews.isDisabled, 0)
          )
        )
        .orderBy(desc(reviews.qualityScore))
        .all();

      const clueReview =
        allGameReviews.find((r) => r.id !== mainReview.id && r.rawText.length <= 220) ??
        allGameReviews.find((r) => r.id !== mainReview.id) ??
        null;

      try {
        this.db
          .insert(dailyChallenges)
          .values({
            challengeDate: utcDateStr,
            challengeNumber,
            language: lang,
            roundIndex: idx,
            appid: g.appid,
            reviewId: mainReview.id,
            clueReviewId: clueReview?.id ?? null,
          })
          .run();

        // Mark main review permanently used in Daily Mode
        this.db
          .update(reviews)
          .set({ usedInDailyAt: utcDateStr })
          .where(eq(reviews.id, mainReview.id))
          .run();

        // Update 30-day game cooldown timestamps
        this.db
          .update(games)
          .set({
            lastDailyAt: utcDateStr,
            ...(lang === 'tr' ? { lastDailyTrAt: utcDateStr } : { lastDailyEnAt: utcDateStr }),
          })
          .where(eq(games.appid, g.appid))
          .run();
      } catch {
        // Ignore race condition on unique index
      }
    }
  }

  /**
   * Serves next Endless Mode round using per-session deck anti-repetition:
   * 1. Exclude all review_ids already in session_history for that session + language.
   * 2. Exclude appids seen in the user's last 30 rounds.
   * 3. If exhausted, automatically recycle the oldest 50% of session_history for that language.
   */
  getNextEndlessRound(lang: SupportedLang, sessionId: string): {
    mode: 'endless';
    lang: SupportedLang;
    sessionId: string;
    roundToken: string;
    review: ClientReviewSnippet;
    recycledHistory: boolean;
  } | null {
    const allRawActiveReviews = this.db
      .select()
      .from(reviews)
      .where(and(eq(reviews.language, lang), eq(reviews.isDisabled, 0)))
      .all();

    if (allRawActiveReviews.length === 0) return null;

    // Prefer games flagged in_top_1000 = 1 when seeded Top 1,000 reviews are present
    const top1000Ids = new Set(
      this.db
        .select({ appid: games.appid })
        .from(games)
        .where(eq(games.inTop1000, 1))
        .all()
        .map((g) => g.appid)
    );
    const top1000Reviews = allRawActiveReviews.filter((r) => top1000Ids.has(r.appid));
    const allActiveReviews = top1000Reviews.length > 0 ? top1000Reviews : allRawActiveReviews;

    let history = this.db
      .select()
      .from(sessionHistory)
      .where(and(eq(sessionHistory.sessionId, sessionId), eq(sessionHistory.language, lang)))
      .orderBy(desc(sessionHistory.createdAt))
      .all();

    let recycledHistory = false;

    const pickCandidate = (histRows: typeof history): ReviewRow | null => {
      const seenReviewIds = new Set(histRows.map((h) => h.reviewId));
      const recentAppIds = new Set(
        histRows.slice(0, ENDLESS_GAME_COOLDOWN_ROUNDS).map((h) => h.appid)
      );

      // Step 1 & 2: unseen reviews from games not in last 30 rounds
      let eligible = allActiveReviews.filter(
        (r) => !seenReviewIds.has(r.id) && !recentAppIds.has(r.appid)
      );

      // Relax 30-game window ONLY if total unique games in DB <= 30 and we still have unseen reviews
      if (eligible.length === 0) {
        const distinctGames = new Set(allActiveReviews.map((r) => r.appid)).size;
        const adaptiveWindow = Math.max(0, Math.min(ENDLESS_GAME_COOLDOWN_ROUNDS, distinctGames - 1));
        const adaptiveRecent = new Set(histRows.slice(0, adaptiveWindow).map((h) => h.appid));
        eligible = allActiveReviews.filter(
          (r) => !seenReviewIds.has(r.id) && !adaptiveRecent.has(r.appid)
        );
      }

      if (eligible.length === 0) {
        return null;
      }

      // Group eligible reviews by appid so every game has equal probability (not skewed by review count)
      const byGame = new Map<number, ReviewRow[]>();
      for (const r of eligible) {
        const list = byGame.get(r.appid) ?? [];
        list.push(r);
        byGame.set(r.appid, list);
      }

      const appIds = Array.from(byGame.keys());
      const chosenAppId = appIds[crypto.randomInt(appIds.length)];
      const gamePool = (byGame.get(chosenAppId) ?? []).sort((a, b) => b.qualityScore - a.qualityScore);
      const topPool = gamePool.slice(0, Math.min(10, gamePool.length));
      return topPool[crypto.randomInt(topPool.length)];
    };

    let selected = pickCandidate(history);

    // Step 3: Exhausted all unseen reviews -> automatically recycle oldest 50% of session history
    if (!selected && history.length > 0) {
      const recycleCount = Math.max(1, Math.ceil(history.length * 0.5));
      // history is sorted desc(createdAt), so oldest entries are at the tail
      const oldestEntries = history.slice(history.length - recycleCount);
      const idsToDelete = oldestEntries.map((h) => h.id);
      this.db.delete(sessionHistory).where(inArray(sessionHistory.id, idsToDelete)).run();

      recycledHistory = true;
      history = history.slice(0, history.length - recycleCount);
      selected = pickCandidate(history);
    }

    // Ultimate fallback if DB only has 1 review total
    if (!selected) {
      selected = allActiveReviews[crypto.randomInt(allActiveReviews.length)];
    }

    // Find a distinct Clue 4 review for the same game
    const clueReview =
      allActiveReviews
        .filter((r) => r.appid === selected.appid && r.id !== selected.id)
        .sort((a, b) => b.qualityScore - a.qualityScore)
        .find((r) => r.rawText.length <= 220) ??
      allActiveReviews.find((r) => r.appid === selected.appid && r.id !== selected.id) ??
      null;

    // Record in session_history
    this.db
      .insert(sessionHistory)
      .values({
        sessionId,
        language: lang,
        reviewId: selected.id,
        appid: selected.appid,
        createdAt: Date.now(),
      })
      .run();

    const token = encryptRoundToken({
      mode: 'endless',
      lang,
      appid: selected.appid,
      reviewId: selected.id,
      clueReviewId: clueReview?.id ?? null,
      sessionId,
      iat: Date.now(),
    });

    return {
      mode: 'endless',
      lang,
      sessionId,
      roundToken: token,
      review: toClientReview(selected),
      recycledHistory,
    };
  }

  /**
   * Builds a specific clue payload (1..4) without leaking appid or game title.
   */
  async buildClue(payload: RoundTokenPayload, roundToken: string, clueIndex: number): Promise<CluePayload | null> {
    const game = this.getGameByAppId(payload.appid);
    if (!game) return null;

    if (clueIndex === 1) {
      return {
        index: 1,
        type: 'metadata',
        releaseYear: game.releaseYear,
        genres: parseJsonArray(game.genresJson).slice(0, 3),
      };
    }

    if (clueIndex === 2) {
      const livePlayerCount = await getLivePlayerCount(game.appid);
      return {
        index: 2,
        type: 'live_steam',
        livePlayerCount,
        priceFormatted: game.priceFormatted,
        discountPercent: game.discountPercent,
        isFree: game.isFree === 1,
      };
    }

    if (clueIndex === 3) {
      return {
        index: 3,
        type: 'screenshot',
        imageUrl: `/api/clue-image/${encodeURIComponent(roundToken)}`,
      };
    }

    if (clueIndex === 4) {
      let clueRev: ReviewRow | undefined;
      if (payload.clueReviewId) {
        clueRev = this.db.select().from(reviews).where(eq(reviews.id, payload.clueReviewId)).get();
      }
      if (!clueRev) {
        clueRev = this.db
          .select()
          .from(reviews)
          .where(
            and(
              eq(reviews.appid, payload.appid),
              eq(reviews.language, payload.lang),
              eq(reviews.isDisabled, 0)
            )
          )
          .orderBy(desc(reviews.qualityScore))
          .all()
          .find((r) => r.id !== payload.reviewId);
      }

      return {
        index: 4,
        type: 'second_review',
        review: clueRev ? toClientReview(clueRev) : null,
      };
    }

    return null;
  }

  async buildReveal(payload: RoundTokenPayload): Promise<RevealPayload | null> {
    const game = this.getGameByAppId(payload.appid);
    const rev = this.db.select().from(reviews).where(eq(reviews.id, payload.reviewId)).get();
    if (!game || !rev) return null;

    const livePlayerCount = await getLivePlayerCount(game.appid);
    const headerImage =
      game.headerImage ||
      `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${game.appid}/header.jpg`;

    return {
      appid: game.appid,
      name: game.name,
      releaseYear: game.releaseYear,
      genres: parseJsonArray(game.genresJson).slice(0, 3),
      headerImage,
      steamUrl: `https://store.steampowered.com/app/${game.appid}/`,
      rawText: rev.rawText,
      votedUp: rev.votedUp === 1,
      playtimeHours: rev.playtimeHours,
      timestampCreated: rev.timestampCreated,
      livePlayerCount,
      priceFormatted: game.priceFormatted,
      discountPercent: game.discountPercent,
      isFree: game.isFree === 1,
      reviewId: rev.id,
    };
  }

  async submitGuess(params: {
    roundToken: string;
    guessedAppId?: number;
    skip?: boolean;
    attemptNumber: number;
  }): Promise<
    | { error: string; statusCode: number }
    | {
        status: 'won' | 'lost' | 'continue';
        attemptNumber: number;
        guessedGame?: { appid: number; name: string };
        unlockedClue?: CluePayload | null;
        reveal?: RevealPayload;
      }
  > {
    const payload = decryptRoundToken(params.roundToken);
    if (!payload) {
      return { error: 'Invalid or expired round token', statusCode: 400 };
    }

    const attemptNumber = Math.max(1, Math.min(MAX_ATTEMPTS, Math.floor(params.attemptNumber || 1)));
    const isSkip = Boolean(params.skip);

    let guessedGame: { appid: number; name: string } | undefined;

    if (!isSkip) {
      if (typeof params.guessedAppId !== 'number' || !Number.isInteger(params.guessedAppId)) {
        return { error: 'guessedAppId is required when not skipping', statusCode: 400 };
      }

      const found = this.getGameByAppId(params.guessedAppId);
      if (found) {
        guessedGame = { appid: found.appid, name: found.name };
      }

      if (params.guessedAppId === payload.appid) {
        const reveal = await this.buildReveal(payload);
        if (!reveal) return { error: 'Round data unavailable', statusCode: 404 };
        return {
          status: 'won',
          attemptNumber,
          guessedGame,
          reveal,
        };
      }
    }

    // Wrong guess or skip
    if (attemptNumber >= MAX_ATTEMPTS) {
      const reveal = await this.buildReveal(payload);
      if (!reveal) return { error: 'Round data unavailable', statusCode: 404 };
      return {
        status: 'lost',
        attemptNumber,
        guessedGame,
        reveal,
      };
    }

    const unlockedClue = await this.buildClue(payload, params.roundToken, attemptNumber);
    return {
      status: 'continue',
      attemptNumber,
      guessedGame,
      unlockedClue,
    };
  }

  async getCluesUpTo(roundToken: string, upToClue: number): Promise<CluePayload[] | null> {
    const payload = decryptRoundToken(roundToken);
    if (!payload) return null;
    const count = Math.max(0, Math.min(4, Math.floor(upToClue)));
    const list: CluePayload[] = [];
    for (let i = 1; i <= count; i++) {
      const c = await this.buildClue(payload, roundToken, i);
      if (c) list.push(c);
    }
    return list;
  }

  reportBadReview(params: {
    roundToken?: string;
    reviewId?: number;
    reason?: string;
    sessionId?: string;
  }): { ok: boolean; reviewId?: number } {
    let reviewId = params.reviewId;
    if (!reviewId && params.roundToken) {
      const payload = decryptRoundToken(params.roundToken);
      if (payload) reviewId = payload.reviewId;
    }
    if (!reviewId || !Number.isInteger(reviewId)) {
      return { ok: false };
    }

    const rev = this.db.select().from(reviews).where(eq(reviews.id, reviewId)).get();
    if (!rev) return { ok: false };

    const now = new Date().toISOString();
    this.db
      .insert(reports)
      .values({
        reviewId,
        reason: (params.reason || 'bad_review').slice(0, 120),
        sessionId: params.sessionId ?? null,
        createdAt: now,
      })
      .run();

    const nextCount = rev.reportedCount + 1;
    this.db
      .update(reviews)
      .set({
        reportedCount: nextCount,
        isDisabled: nextCount >= 5 ? 1 : rev.isDisabled,
      })
      .where(eq(reviews.id, reviewId))
      .run();

    return { ok: true, reviewId };
  }

  getHealthStats(): {
    gamesCount: number;
    top1000Count: number;
    reviewsCount: number;
    reviewsEn: number;
    reviewsTr: number;
  } {
    const allGames = this.db.select({ inTop1000: games.inTop1000 }).from(games).all();
    const gamesCount = allGames.length;
    const top1000Count = allGames.filter((g) => g.inTop1000 === 1).length;
    const reviewsEn = this.db
      .select({ id: reviews.id })
      .from(reviews)
      .where(and(eq(reviews.language, 'en'), eq(reviews.isDisabled, 0)))
      .all().length;
    const reviewsTr = this.db
      .select({ id: reviews.id })
      .from(reviews)
      .where(and(eq(reviews.language, 'tr'), eq(reviews.isDisabled, 0)))
      .all().length;
    return {
      gamesCount,
      top1000Count,
      reviewsCount: reviewsEn + reviewsTr,
      reviewsEn,
      reviewsTr,
    };
  }
}
