import crypto from 'node:crypto';
import { eq, and, isNull, desc, asc, inArray } from 'drizzle-orm';
import type { AppDb } from '../db/index.js';
import {
  REVIEW_ACTIVE,
  REVIEW_GENERIC,
  games,
  reviews,
  dailyChallenges,
  reports,
  sessionHistory,
  endlessSessions,
  leaderboardEntries,
  type GameRow,
  type ReviewRow,
} from '../db/schema.js';
import { config } from '../config.js';
import { encryptRoundToken, decryptRoundToken, type RoundTokenPayload } from '../lib/roundToken.js';
import { getLivePlayerCount } from '../lib/steamClient.js';
import { searchGames, type SearchableGame, type SearchResultItem } from '../lib/fuzzySearch.js';
import type { RedactedSegment } from '../lib/redactor.js';
import type { SupportedLang } from '../lib/reviewFilter.js';
import { topicTokens } from '../lib/reviewSignals.js';
import { validateNickname } from '../lib/nickname.js';
import {
  DAILY_EASY_MAX_RANK,
  DAILY_HARD_MAX_RANK,
  DAILY_MID_MAX_RANK,
  endlessMaxRank,
  getFamiliarityRanks,
} from './familiarity.js';
import {
  createLeaderboardStore,
  type ActiveEndlessRound,
  type LeaderboardScope,
  type LeaderboardSnapshot,
  type LeaderboardStore,
} from './leaderboardStore.js';

export const MAX_ATTEMPTS = 5;
export const DAILY_ROUNDS_COUNT = 5;
const DAILY_GAME_COOLDOWN_DAYS = 30;
const ENDLESS_GAME_COOLDOWN_ROUNDS = 30;

/** Rounds remembered in the player's session so that nothing repeats after a server restart */
const ENDLESS_REMEMBERED_ROUNDS = 120;
/** Never draw from fewer games than this; widen to the next band instead */
const ENDLESS_MIN_GAMES_IN_BAND = 15;

const EDITION_SUFFIX_RE =
  /\b(?:enhanced|remastered|redux|special edition|definitive edition|complete edition|the complete edition|game of the year|goty|anniversary edition|ultimate edition|deluxe edition|gold edition|director'?s cut|the final cut)\b.*$/;

/** Steam sells some games twice ("Skyrim" and "Skyrim Special Edition"); either one is a right answer. */
export function isSameGame(nameA: string, nameB: string): boolean {
  const base = (n: string) =>
    n
      .toLowerCase()
      .replace(/[™®©]/g, '')
      .replace(EDITION_SUFFIX_RE, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  const a = base(nameA);
  return a.length > 0 && a === base(nameB);
}

/** The better part of a game's reviews (sorted best first): top 60%, at least 3, at most `cap`. */
export function bestReviews<T>(sorted: T[], cap: number): T[] {
  return sorted.slice(0, Math.min(cap, Math.max(3, Math.ceil(sorted.length * 0.6))));
}

/**
 * Picks the clue 4 review: good on its own, short enough to read at a glance, and about
 * something else than the main review, so it is a new hint and not the same complaint again.
 */
export function pickClueReview(
  main: ReviewRow,
  candidates: ReviewRow[],
  lang: SupportedLang
): ReviewRow | null {
  const mainTopics = new Set(topicTokens(main.rawText, lang));
  const score = (r: ReviewRow) => {
    const topics = topicTokens(r.rawText, lang);
    const shared = topics.filter((t) => mainTopics.has(t)).length;
    const overlap = topics.length === 0 ? 1 : shared / topics.length;
    return r.qualityScore - overlap * 12 - (r.rawText.length > 220 ? 2 : 0);
  };
  return (
    candidates
      .filter((r) => r.id !== main.id)
      .map((r) => ({ r, s: score(r) }))
      .sort((a, b) => b.s - a.s || a.r.id - b.r.id)[0]?.r ?? null
  );
}

/** One round the player was already dealt, newest first in lists */
interface SeenRound {
  id?: number;
  reviewId: number;
  appid: number;
}

type ReviewPick = Pick<ReviewRow, 'id' | 'appid' | 'qualityScore'>;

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

interface SubmitGuessParams {
  roundToken: string;
  guessedAppId?: number;
  skip?: boolean;
  attemptNumber: number;
  sessionId?: string;
}

type SubmitGuessResult =
  | { error: string; statusCode: number }
  | {
      status: 'won' | 'lost' | 'continue';
      attemptNumber: number;
      guessedGame?: { appid: number; name: string };
      unlockedClue?: CluePayload | null;
      reveal?: RevealPayload;
      endlessStreak?: { current: number; best: number };
    };

interface EndlessRoundResult {
  mode: 'endless';
  lang: SupportedLang;
  sessionId: string;
  roundToken: string;
  review: ClientReviewSnippet;
  recycledHistory: boolean;
  restored: boolean;
  attempts: number;
  wrongGuesses: Array<{ appid: number | null; name: string }>;
  clues: CluePayload[];
  endlessStreak: { current: number; best: number };
}

export class GameService {
  private readonly db: AppDb;
  private readonly leaderboardStore: LeaderboardStore;
  private searchCache: SearchableGame[] | null = null;
  private searchCacheAt = 0;
  private disabledReviewsCache: Set<number> | null = null;
  private disabledReviewsCacheAt = 0;

  constructor(db: AppDb, leaderboardStore?: LeaderboardStore) {
    this.db = db;
    this.leaderboardStore = leaderboardStore ?? createLeaderboardStore(db);
  }

  get leaderboardBackend(): 'upstash' | 'sqlite' {
    return this.leaderboardStore.backend;
  }

  invalidateDisabledReviewsCache(): void {
    this.disabledReviewsCache = null;
    this.disabledReviewsCacheAt = 0;
  }

  async getDisabledReviewIds(): Promise<Set<number>> {
    const now = Date.now();
    if (this.disabledReviewsCache && now - this.disabledReviewsCacheAt < 30_000) {
      return this.disabledReviewsCache;
    }
    const set = await this.leaderboardStore.getDisabledReviewIds();
    this.disabledReviewsCache = set;
    this.disabledReviewsCacheAt = now;
    return set;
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
   * Never regenerates an existing date (preserves pre-generated snapshot rounds across restarts & syncs).
   * Enforces:
   * - Permanent exclusion of any review already used in Daily Mode (used_in_daily_at IS NOT NULL).
   * - 30-day cooldown on games used in Daily Mode (last_daily_at / per-lang daily date).
   * - Excludes reviews disabled via 5+ unique-session reports (surviving restarts & new snapshots).
   */
  async getOrCreateDailyChallenge(
    lang: SupportedLang,
    utcDateStr: string = getUtcDateString()
  ): Promise<{
    mode: 'daily';
    lang: SupportedLang;
    challengeDate: string;
    challengeNumber: number;
    totalRounds: number;
    rounds: ClientRound[];
  }> {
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
      const disabledIds = await this.getDisabledReviewIds();
      this.generateDailyChallengeRows(lang, utcDateStr, challengeNumber, disabledIds);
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
    challengeNumber: number,
    disabledIds: Set<number> = new Set()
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
      .all()
      .filter((r) => !disabledIds.has(r.id));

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
        .all()
        .filter((r) => !disabledIds.has(r.id));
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

    // Daily curve by how well players of this language know the games:
    // Rounds 1-2: games everybody knows
    // Round 3: mid-tier
    // Rounds 4-5: harder, but still known; the long tail is only a last resort
    const ranks = getFamiliarityRanks(this.db, lang);
    const knownBetween = (above: number, upTo: number) =>
      offCooldown.filter((g) => {
        const rank = ranks.get(g.appid) ?? Infinity;
        return rank > above && rank <= upTo;
      });
    const highPop = sortDeterministically(knownBetween(0, DAILY_EASY_MAX_RANK), 'high');
    const midPop = sortDeterministically(
      knownBetween(DAILY_EASY_MAX_RANK, DAILY_MID_MAX_RANK),
      'mid'
    );
    const deepCuts = sortDeterministically(
      knownBetween(DAILY_MID_MAX_RANK, DAILY_HARD_MAX_RANK),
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

      // Pick deterministically from the better reviews for variety + quality
      const topSlice = bestReviews(pool, 8);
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

      const clueReview = pickClueReview(
        mainReview,
        allGameReviews.filter((r) => !disabledIds.has(r.id)),
        lang
      );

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
   * Serves the server-authoritative Endless Mode round with anti-reroll lock & deck anti-repetition:
   * - If an unfinished Endless round already exists for (sessionId, lang), returns the EXACT same
   *   active round with its already-used guesses & clues (prevents F5 rerolling).
   * - Only deals a new round after the active round is won or lost.
   */
  async getNextEndlessRound(
    lang: SupportedLang,
    sessionId: string
  ): Promise<EndlessRoundResult | null> {
    return this.inSessionOrder(sessionId, () => this.dealEndlessRound(lang, sessionId));
  }

  private async dealEndlessRound(
    lang: SupportedLang,
    sessionId: string
  ): Promise<EndlessRoundResult | null> {
    const session = await this.leaderboardStore.getSession(sessionId, lang);

    // Anti-reroll lock: return the exact unfinished round if one exists
    if (session.activeRound && !session.activeRound.finished) {
      const existingRev = this.db
        .select()
        .from(reviews)
        .where(eq(reviews.id, session.activeRound.reviewId))
        .get();

      if (existingRev) {
        const payload = decryptRoundToken(session.activeRound.roundToken);
        const hydratedClues: CluePayload[] = [];
        if (payload) {
          const clueCount = Math.min(4, Math.max(0, session.activeRound.attempts));
          for (let i = 1; i <= clueCount; i++) {
            const c = await this.buildClue(payload, session.activeRound.roundToken, i);
            if (c) hydratedClues.push(c);
          }
        }
        return {
          mode: 'endless',
          lang,
          sessionId,
          roundToken: session.activeRound.roundToken,
          review: toClientReview(existingRev),
          recycledHistory: false,
          restored: true,
          attempts: session.activeRound.attempts,
          wrongGuesses: session.activeRound.wrongGuesses,
          clues: hydratedClues,
          endlessStreak: {
            current: session.currentStreak,
            best: session.bestStreak,
          },
        };
      }
    }

    const disabledIds = await this.getDisabledReviewIds();
    // Only what the choice needs: loading every review text on each round is slow and memory-hungry
    const allRawActiveReviews = this.db
      .select({ id: reviews.id, appid: reviews.appid, qualityScore: reviews.qualityScore })
      .from(reviews)
      .where(and(eq(reviews.language, lang), eq(reviews.isDisabled, 0)))
      .all()
      .filter((r) => !disabledIds.has(r.id));

    if (allRawActiveReviews.length === 0) return null;

    // Prefer games flagged in_top_1000 = 1 when seeded Top 1,000 reviews are present
    const rankById = getFamiliarityRanks(this.db, lang);
    const top1000Reviews = allRawActiveReviews.filter((r) => rankById.has(r.appid));
    const allActiveReviews = top1000Reviews.length > 0 ? top1000Reviews : allRawActiveReviews;

    const localHistory: SeenRound[] = this.db
      .select({
        id: sessionHistory.id,
        reviewId: sessionHistory.reviewId,
        appid: sessionHistory.appid,
      })
      .from(sessionHistory)
      .where(and(eq(sessionHistory.sessionId, sessionId), eq(sessionHistory.language, lang)))
      .orderBy(desc(sessionHistory.createdAt), desc(sessionHistory.id))
      .all();
    // That table sits on a disk that is wiped whenever the server restarts; the session is not
    const localIds = new Set(localHistory.map((h) => h.reviewId));
    let history: SeenRound[] = [
      ...localHistory,
      ...(session.recent ?? [])
        .filter(([reviewId]) => !localIds.has(reviewId))
        .map(([reviewId, appid]) => ({ reviewId, appid })),
    ];

    let recycledHistory = false;

    const pickCandidate = (histRows: typeof history): ReviewPick | null => {
      const seenReviewIds = new Set(histRows.map((h) => h.reviewId));
      const recentAppIds = new Set(
        histRows.slice(0, ENDLESS_GAME_COOLDOWN_ROUNDS).map((h) => h.appid)
      );

      let eligible = allActiveReviews.filter(
        (r) => !seenReviewIds.has(r.id) && !recentAppIds.has(r.appid)
      );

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

      const byGame = new Map<number, ReviewPick[]>();
      for (const r of eligible) {
        const list = byGame.get(r.appid) ?? [];
        list.push(r);
        byGame.set(r.appid, list);
      }

      const allAppIds = Array.from(byGame.keys());
      const bands = [endlessMaxRank(session.currentStreak), 300, 500, 750, Infinity];
      const appIds =
        bands
          .filter((maxRank, i) => i === 0 || maxRank > bands[0])
          .map((maxRank) => allAppIds.filter((id) => (rankById.get(id) ?? Infinity) <= maxRank))
          .find((ids) => ids.length >= ENDLESS_MIN_GAMES_IN_BAND) ?? allAppIds;
      const chosenAppId = appIds[crypto.randomInt(appIds.length)];
      const gamePool = (byGame.get(chosenAppId) ?? []).sort((a, b) => b.qualityScore - a.qualityScore);
      const topPool = bestReviews(gamePool, 15);
      return topPool[crypto.randomInt(topPool.length)];
    };

    let picked = pickCandidate(history);

    if (!picked && history.length > 0) {
      const recycleCount = Math.max(1, Math.ceil(history.length * 0.5));
      const oldestEntries = history.slice(history.length - recycleCount);
      const idsToDelete = oldestEntries.flatMap((h) => (h.id === undefined ? [] : [h.id]));
      if (idsToDelete.length > 0) {
        this.db.delete(sessionHistory).where(inArray(sessionHistory.id, idsToDelete)).run();
      }

      recycledHistory = true;
      history = history.slice(0, history.length - recycleCount);
      picked = pickCandidate(history);
    }

    if (!picked) {
      picked = allActiveReviews[crypto.randomInt(allActiveReviews.length)];
    }

    const gameReviews = this.db
      .select()
      .from(reviews)
      .where(
        and(eq(reviews.appid, picked.appid), eq(reviews.language, lang), eq(reviews.isDisabled, 0))
      )
      .all()
      .filter((r) => !disabledIds.has(r.id));
    const pickedId = picked.id;
    const selected = gameReviews.find((r) => r.id === pickedId);
    if (!selected) return null;

    const clueReview = pickClueReview(selected, gameReviews, lang);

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

    const nowMs = Date.now();
    const token = encryptRoundToken({
      mode: 'endless',
      lang,
      appid: selected.appid,
      reviewId: selected.id,
      clueReviewId: clueReview?.id ?? null,
      sessionId,
      iat: nowMs,
    });

    const activeRound: ActiveEndlessRound = {
      roundToken: token,
      reviewId: selected.id,
      appid: selected.appid,
      clueReviewId: clueReview?.id ?? null,
      attempts: 0,
      wrongGuesses: [],
      finished: false,
      status: 'playing',
      createdAt: nowMs,
    };

    await this.leaderboardStore.saveSession(sessionId, lang, {
      ...session,
      activeRound,
      recent: [{ reviewId: selected.id, appid: selected.appid }, ...history]
        .slice(0, ENDLESS_REMEMBERED_ROUNDS)
        .map((h) => [h.reviewId, h.appid]),
      updatedAt: session.updatedAt || nowMs,
    });

    return {
      mode: 'endless',
      lang,
      sessionId,
      roundToken: token,
      review: toClientReview(selected),
      recycledHistory,
      restored: false,
      attempts: 0,
      wrongGuesses: [],
      clues: [],
      endlessStreak: {
        current: session.currentStreak,
        best: session.bestStreak,
      },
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
              // A bland second opinion still beats an empty clue
              inArray(reviews.isDisabled, [REVIEW_ACTIVE, REVIEW_GENERIC])
            )
          )
          .orderBy(asc(reviews.isDisabled), desc(reviews.qualityScore))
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

  private readonly sessionQueues = new Map<string, Promise<unknown>>();

  /**
   * Runs the Endless calls of one session one after another. Each reads the session, decides and
   * writes it back, so parallel requests would all see the same attempt count and get free guesses.
   */
  private async inSessionOrder<T>(sessionId: string, task: () => Promise<T>): Promise<T> {
    const previous = this.sessionQueues.get(sessionId) ?? Promise.resolve();
    const run = previous.then(task, task);
    const settled = run.catch(() => undefined);
    this.sessionQueues.set(sessionId, settled);
    try {
      return await run;
    } finally {
      if (this.sessionQueues.get(sessionId) === settled) this.sessionQueues.delete(sessionId);
    }
  }

  private isCorrectGuess(guessedAppId: number | undefined, answerAppId: number): boolean {
    if (guessedAppId === undefined) return false;
    if (guessedAppId === answerAppId) return true;
    const guessed = this.getGameByAppId(guessedAppId);
    const answer = this.getGameByAppId(answerAppId);
    return Boolean(guessed && answer && isSameGame(guessed.name, answer.name));
  }

  async submitGuess(params: SubmitGuessParams): Promise<SubmitGuessResult> {
    const payload = decryptRoundToken(params.roundToken);
    const sid = payload?.mode === 'endless' ? payload.sessionId || params.sessionId : undefined;
    return sid
      ? this.inSessionOrder(sid, () => this.applyGuess(params))
      : this.applyGuess(params);
  }

  private async applyGuess(params: SubmitGuessParams): Promise<SubmitGuessResult> {
    const payload = decryptRoundToken(params.roundToken);
    if (!payload) {
      return { error: 'Invalid or expired round token', statusCode: 400 };
    }

    const isSkip = Boolean(params.skip);
    if (!isSkip && (typeof params.guessedAppId !== 'number' || !Number.isInteger(params.guessedAppId))) {
      return { error: 'guessedAppId is required when not skipping', statusCode: 400 };
    }

    // Server-authoritative Endless Mode validation (anti-reroll, anti-replay, server streak)
    if (payload.mode === 'endless') {
      const sid = payload.sessionId || params.sessionId;
      if (!sid) {
        return { error: 'Session required for Endless mode', statusCode: 400 };
      }
      if (params.sessionId && payload.sessionId && params.sessionId !== payload.sessionId) {
        return { error: 'Round token does not belong to this session', statusCode: 403 };
      }

      const session = await this.leaderboardStore.getSession(sid, payload.lang);
      const active = session.activeRound;

      if (!active || active.roundToken !== params.roundToken) {
        return { error: 'Round is no longer active', statusCode: 409 };
      }
      if (active.finished) {
        return { error: 'Round already finished', statusCode: 409 };
      }

      let guessedGame: { appid: number; name: string } | undefined;
      if (!isSkip && typeof params.guessedAppId === 'number') {
        const found = this.getGameByAppId(params.guessedAppId);
        if (found) {
          guessedGame = { appid: found.appid, name: found.name };
        }
      }

      const attemptNumber = active.attempts + 1;
      const nowMs = Date.now();

      // WIN
      if (!isSkip && this.isCorrectGuess(params.guessedAppId, payload.appid)) {
        const reveal = await this.buildReveal(payload);
        if (!reveal) return { error: 'Round data unavailable', statusCode: 404 };

        const nextCurrent = session.currentStreak + 1;
        const nextBest = Math.max(session.bestStreak, nextCurrent);
        const updatedActive: ActiveEndlessRound = {
          ...active,
          attempts: attemptNumber,
          finished: true,
          status: 'won',
        };

        await this.leaderboardStore.saveSession(sid, payload.lang, {
          ...session,
          activeRound: updatedActive,
          currentStreak: nextCurrent,
          bestStreak: nextBest,
          updatedAt: nowMs,
        });

        if (nextBest > session.bestStreak) {
          await this.leaderboardStore.recordVerifiedBestStreak(sid, payload.lang, nextBest, nowMs);
        }

        return {
          status: 'won',
          attemptNumber,
          guessedGame,
          reveal,
          endlessStreak: { current: nextCurrent, best: nextBest },
        };
      }

      const wrongEntry = guessedGame
        ? { appid: guessedGame.appid, name: guessedGame.name }
        : { appid: null, name: payload.lang === 'tr' ? 'Pas' : 'Skipped' };

      // LOSS (5th attempt failed)
      if (attemptNumber >= MAX_ATTEMPTS) {
        const reveal = await this.buildReveal(payload);
        if (!reveal) return { error: 'Round data unavailable', statusCode: 404 };

        const updatedActive: ActiveEndlessRound = {
          ...active,
          attempts: attemptNumber,
          wrongGuesses: [...active.wrongGuesses, wrongEntry],
          finished: true,
          status: 'lost',
        };

        await this.leaderboardStore.saveSession(sid, payload.lang, {
          ...session,
          activeRound: updatedActive,
          currentStreak: 0,
          updatedAt: nowMs,
        });

        return {
          status: 'lost',
          attemptNumber,
          guessedGame,
          reveal,
          endlessStreak: { current: 0, best: session.bestStreak },
        };
      }

      // CONTINUE
      const unlockedClue = await this.buildClue(payload, params.roundToken, attemptNumber);
      const updatedActive: ActiveEndlessRound = {
        ...active,
        attempts: attemptNumber,
        wrongGuesses: [...active.wrongGuesses, wrongEntry],
      };

      await this.leaderboardStore.saveSession(sid, payload.lang, {
        ...session,
        activeRound: updatedActive,
        updatedAt: session.updatedAt || nowMs,
      });

      return {
        status: 'continue',
        attemptNumber,
        guessedGame,
        unlockedClue,
        endlessStreak: { current: session.currentStreak, best: session.bestStreak },
      };
    }

    // Daily Mode flow
    const attemptNumber = Math.max(1, Math.min(MAX_ATTEMPTS, Math.floor(params.attemptNumber || 1)));
    let guessedGame: { appid: number; name: string } | undefined;

    if (!isSkip && typeof params.guessedAppId === 'number') {
      const found = this.getGameByAppId(params.guessedAppId);
      if (found) {
        guessedGame = { appid: found.appid, name: found.name };
      }

      if (this.isCorrectGuess(params.guessedAppId, payload.appid)) {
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

  async setPlayerNickname(
    sessionId: string,
    rawNickname: unknown,
    scope: LeaderboardScope = 'all',
    activeLang: SupportedLang = 'en'
  ): Promise<
    | { error: string; statusCode: number }
    | { nickname: string; leaderboard: LeaderboardSnapshot }
  > {
    const check = validateNickname(rawNickname);
    if (!check.valid || !check.nickname) {
      return { error: check.error || 'Invalid nickname', statusCode: 400 };
    }

    // In order with the player's guesses: both rewrite the same profile record
    const nickname = check.nickname;
    await this.inSessionOrder(sessionId, () => this.leaderboardStore.setNickname(sessionId, nickname));
    const leaderboard = await this.leaderboardStore.getLeaderboard(scope, sessionId, activeLang, 10);
    return { nickname: check.nickname, leaderboard };
  }

  async getLeaderboard(
    scope: LeaderboardScope,
    sessionId: string,
    activeLang: SupportedLang
  ): Promise<LeaderboardSnapshot> {
    return this.leaderboardStore.getLeaderboard(scope, sessionId, activeLang, 10);
  }

  /**
   * How many clues this round has earned. Endless feeds the leaderboard, so there the server's own
   * attempt count decides; Daily progress lives in the browser and is not ranked.
   */
  async unlockedClueCount(payload: RoundTokenPayload, roundToken: string): Promise<number> {
    if (payload.mode === 'daily') return 4;
    if (!payload.sessionId) return 0;
    const { activeRound } = await this.leaderboardStore.getSession(payload.sessionId, payload.lang);
    if (!activeRound || activeRound.roundToken !== roundToken) return 0;
    return activeRound.finished ? 4 : Math.min(4, activeRound.attempts);
  }

  async getCluesUpTo(roundToken: string, upToClue: number): Promise<CluePayload[] | null> {
    const payload = decryptRoundToken(roundToken);
    if (!payload) return null;
    const unlocked = await this.unlockedClueCount(payload, roundToken);
    const count = Math.max(0, Math.min(unlocked, Math.floor(upToClue) || 0));
    const list: CluePayload[] = [];
    for (let i = 1; i <= count; i++) {
      const c = await this.buildClue(payload, roundToken, i);
      if (c) list.push(c);
    }
    return list;
  }

  /**
   * Counts a player's report. Only the token of a round the player was really dealt is accepted:
   * with plain review ids, five made-up sessions could hide any review of the game.
   */
  async reportBadReview(params: {
    roundToken?: string;
    reason?: string;
    sessionId: string;
  }): Promise<{
    ok: boolean;
    reviewId?: number;
    alreadyReported?: boolean;
    uniqueReportCount?: number;
    disabled?: boolean;
  }> {
    const payload = params.roundToken ? decryptRoundToken(params.roundToken) : null;
    if (!payload || !params.sessionId) {
      return { ok: false };
    }
    if (payload.mode === 'endless' && payload.sessionId !== params.sessionId) {
      return { ok: false };
    }
    const reviewId = payload.reviewId;

    const rev = this.db.select().from(reviews).where(eq(reviews.id, reviewId)).get();
    if (!rev) return { ok: false };

    const res = await this.leaderboardStore.reportReview(
      reviewId,
      params.sessionId,
      (params.reason || 'bad_review').slice(0, 120)
    );

    // Keep local SQLite flags in sync as well when using Upstash
    if (this.leaderboardStore.backend === 'upstash') {
      this.db
        .update(reviews)
        .set({
          reportedCount: res.uniqueReportCount,
          isDisabled: res.disabled ? 1 : rev.isDisabled,
        })
        .where(eq(reviews.id, reviewId))
        .run();
    }

    this.invalidateDisabledReviewsCache();

    return {
      ok: true,
      reviewId,
      alreadyReported: res.alreadyReported,
      uniqueReportCount: res.uniqueReportCount,
      disabled: res.disabled,
    };
  }

  /**
   * Permanently deletes all data associated with a session across Upstash Redis (session, player,
   * leaderboard, reports) AND SQLite (session_history, reports, endless_sessions, leaderboard_entries).
   */
  async deleteAllSessionData(sessionId: string): Promise<void> {
    await this.leaderboardStore.deleteSessionData(sessionId);

    // Also clear any ephemeral SQLite records for this session (e.g. Render's session_history)
    this.db.delete(sessionHistory).where(eq(sessionHistory.sessionId, sessionId)).run();
    this.db.delete(reports).where(eq(reports.sessionId, sessionId)).run();
    this.db.delete(endlessSessions).where(eq(endlessSessions.sessionId, sessionId)).run();
    this.db.delete(leaderboardEntries).where(eq(leaderboardEntries.sessionId, sessionId)).run();

    this.invalidateDisabledReviewsCache();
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
