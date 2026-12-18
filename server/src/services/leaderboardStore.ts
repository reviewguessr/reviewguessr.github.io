import { and, eq, inArray, sql } from 'drizzle-orm';
import type { AppDb } from '../db/index.js';
import {
  REVIEW_ACTIVE,
  REVIEW_GENERIC,
  REVIEW_REPORTED,
  endlessSessions,
  leaderboardEntries,
  reports,
  reviews,
  sessionHistory,
} from '../db/schema.js';
import type { SupportedLang } from '../lib/reviewFilter.js';
import { config } from '../config.js';

export type LeaderboardScope = 'all' | 'en' | 'tr';

/** 12 months (365 days) inactivity TTL for Redis session keys */
export const SESSION_TTL_SECONDS = 365 * 24 * 60 * 60;
/** Number of unique reporting sessions required to auto-disable a review */
export const REPORT_DISABLE_THRESHOLD = 5;

// Reports only toggle between active and reported; a review the curator hid stays hidden
const keepCuratedFlag = sql<number>`CASE WHEN ${reviews.isDisabled} >= ${REVIEW_GENERIC} THEN ${reviews.isDisabled} ELSE ${REVIEW_ACTIVE} END`;

export interface ActiveEndlessRound {
  roundToken: string;
  reviewId: number;
  appid: number;
  clueReviewId: number | null;
  attempts: number;
  wrongGuesses: Array<{ appid: number | null; name: string }>;
  finished: boolean;
  status: 'playing' | 'won' | 'lost';
  createdAt: number;
}

export interface EndlessSessionRecord {
  activeRound: ActiveEndlessRound | null;
  /** Last dealt rounds as [reviewId, appid], newest first. The SQLite store keeps them in session_history. */
  recent?: Array<[number, number]>;
  currentStreak: number;
  bestStreak: number;
  updatedAt: number;
}

export interface PlayerProfileRecord {
  nickname: string | null;
  bestEn: number;
  bestTr: number;
  bestEnAt: number;
  bestTrAt: number;
  bestAllLang: SupportedLang;
}

export interface LeaderboardEntry {
  rank: number;
  nickname: string;
  streak: number;
  lang: SupportedLang;
  updatedAt: number;
  isMe: boolean;
}

export interface LeaderboardMe {
  nickname: string | null;
  currentStreak: number;
  bestStreak: number;
  rank: number | null;
}

export interface LeaderboardSnapshot {
  scope: LeaderboardScope;
  entries: LeaderboardEntry[];
  me: LeaderboardMe;
}

export interface ReportResult {
  alreadyReported: boolean;
  uniqueReportCount: number;
  disabled: boolean;
}

export interface LeaderboardStore {
  readonly backend: 'upstash' | 'sqlite';
  getSession(sessionId: string, lang: SupportedLang): Promise<EndlessSessionRecord>;
  saveSession(sessionId: string, lang: SupportedLang, data: EndlessSessionRecord): Promise<void>;
  getPlayerProfile(sessionId: string): Promise<PlayerProfileRecord>;
  setNickname(sessionId: string, nickname: string): Promise<PlayerProfileRecord>;
  recordVerifiedBestStreak(
    sessionId: string,
    lang: SupportedLang,
    bestStreak: number,
    updatedAt: number
  ): Promise<PlayerProfileRecord>;
  getLeaderboard(
    scope: LeaderboardScope,
    sessionId: string,
    activeLang: SupportedLang,
    limit?: number
  ): Promise<LeaderboardSnapshot>;
  reportReview(reviewId: number, sessionId: string, reason: string): Promise<ReportResult>;
  getDisabledReviewIds(): Promise<Set<number>>;
  deleteSessionData(sessionId: string): Promise<void>;
}

const MAX_TIE_TS_SEC = 9_999_999_999;

/**
 * Encodes (streak, updatedAtMs) into a float score for Redis Sorted Sets:
 * Higher streak always wins; for equal streaks, earlier timestamp produces a larger fraction -> higher rank.
 */
export function encodeLeaderboardScore(streak: number, updatedAtMs: number): number {
  const tsSec = Math.min(MAX_TIE_TS_SEC, Math.max(0, Math.floor(updatedAtMs / 1000)));
  const tieFraction = (MAX_TIE_TS_SEC - tsSec) / 1e10;
  return streak + tieFraction;
}

function emptySession(): EndlessSessionRecord {
  return { activeRound: null, currentStreak: 0, bestStreak: 0, updatedAt: 0 };
}

function emptyProfile(): PlayerProfileRecord {
  return {
    nickname: null,
    bestEn: 0,
    bestTr: 0,
    bestEnAt: 0,
    bestTrAt: 0,
    bestAllLang: 'en',
  };
}

function computeBestAll(profile: PlayerProfileRecord): {
  streak: number;
  lang: SupportedLang;
  updatedAt: number;
} {
  if (profile.bestEn > profile.bestTr) {
    return { streak: profile.bestEn, lang: 'en', updatedAt: profile.bestEnAt };
  }
  if (profile.bestTr > profile.bestEn) {
    return { streak: profile.bestTr, lang: 'tr', updatedAt: profile.bestTrAt };
  }
  if (profile.bestEn === 0) {
    return { streak: 0, lang: 'en', updatedAt: 0 };
  }
  if (profile.bestTrAt > 0 && (profile.bestEnAt === 0 || profile.bestTrAt < profile.bestEnAt)) {
    return { streak: profile.bestTr, lang: 'tr', updatedAt: profile.bestTrAt };
  }
  return { streak: profile.bestEn, lang: 'en', updatedAt: profile.bestEnAt };
}

/**
 * Production Upstash Redis REST implementation (zero native deps, survives Render Free restarts & DB sync).
 * - Session keys (`session:<sid>:<lang>`) expire after 12 months of inactivity (TTL refreshed on read/write).
 * - Player profiles, leaderboard scores, and review reports persist until deleted via "Delete my data".
 */
export class UpstashLeaderboardStore implements LeaderboardStore {
  readonly backend = 'upstash' as const;
  private readonly baseUrl: string;
  private readonly token: string;

  constructor(baseUrl: string, token: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.token = token;
  }

  private async cmd<T = unknown>(command: Array<string | number>): Promise<T> {
    const res = await fetch(this.baseUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(command),
    });
    if (!res.ok) {
      throw new Error(`Upstash Redis HTTP ${res.status}`);
    }
    const json = (await res.json()) as { result?: T; error?: string };
    if (json.error) {
      throw new Error(`Upstash Redis error: ${json.error}`);
    }
    return json.result as T;
  }

  private async pipeline(
    commands: Array<Array<string | number>>
  ): Promise<Array<{ result?: unknown; error?: string }>> {
    if (commands.length === 0) return [];
    const res = await fetch(`${this.baseUrl}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(commands),
    });
    if (!res.ok) {
      throw new Error(`Upstash Redis pipeline HTTP ${res.status}`);
    }
    return (await res.json()) as Array<{ result?: unknown; error?: string }>;
  }

  private sessionKey(sessionId: string, lang: SupportedLang): string {
    return `session:${sessionId}:${lang}`;
  }

  private playerKey(sessionId: string): string {
    return `player:${sessionId}`;
  }

  private lbKey(scope: LeaderboardScope): string {
    return `lb:endless:${scope}`;
  }

  private reportReviewKey(reviewId: number): string {
    return `report:review:${reviewId}`;
  }

  private reportSessionKey(sessionId: string): string {
    return `report:session:${sessionId}`;
  }

  private readonly disabledReviewsKey = 'disabled:reviews';

  async getSession(sessionId: string, lang: SupportedLang): Promise<EndlessSessionRecord> {
    const key = this.sessionKey(sessionId, lang);
    const res = await this.pipeline([
      ['GET', key],
      ['EXPIRE', key, SESSION_TTL_SECONDS],
    ]);
    const raw = (res[0]?.result as string | null) ?? null;
    if (!raw) return emptySession();
    try {
      const parsed = JSON.parse(raw) as Partial<EndlessSessionRecord>;
      return {
        activeRound: parsed.activeRound ?? null,
        recent: Array.isArray(parsed.recent) ? parsed.recent : [],
        currentStreak: Number(parsed.currentStreak ?? 0),
        bestStreak: Number(parsed.bestStreak ?? 0),
        updatedAt: Number(parsed.updatedAt ?? 0),
      };
    } catch {
      return emptySession();
    }
  }

  async saveSession(
    sessionId: string,
    lang: SupportedLang,
    data: EndlessSessionRecord
  ): Promise<void> {
    await this.cmd([
      'SET',
      this.sessionKey(sessionId, lang),
      JSON.stringify(data),
      'EX',
      SESSION_TTL_SECONDS,
    ]);
  }

  async getPlayerProfile(sessionId: string): Promise<PlayerProfileRecord> {
    const raw = await this.cmd<string | null>(['GET', this.playerKey(sessionId)]);
    if (!raw) return emptyProfile();
    try {
      const parsed = JSON.parse(raw) as Partial<PlayerProfileRecord>;
      return {
        nickname: typeof parsed.nickname === 'string' ? parsed.nickname : null,
        bestEn: Number(parsed.bestEn ?? 0),
        bestTr: Number(parsed.bestTr ?? 0),
        bestEnAt: Number(parsed.bestEnAt ?? 0),
        bestTrAt: Number(parsed.bestTrAt ?? 0),
        bestAllLang: parsed.bestAllLang === 'tr' ? 'tr' : 'en',
      };
    } catch {
      return emptyProfile();
    }
  }

  private async syncProfileToSortedSets(
    sessionId: string,
    profile: PlayerProfileRecord
  ): Promise<void> {
    const commands: Array<Array<string | number>> = [
      ['SET', this.playerKey(sessionId), JSON.stringify(profile)],
    ];

    if (profile.nickname) {
      if (profile.bestEn >= 1) {
        commands.push([
          'ZADD',
          this.lbKey('en'),
          encodeLeaderboardScore(profile.bestEn, profile.bestEnAt || Date.now()),
          sessionId,
        ]);
      }
      if (profile.bestTr >= 1) {
        commands.push([
          'ZADD',
          this.lbKey('tr'),
          encodeLeaderboardScore(profile.bestTr, profile.bestTrAt || Date.now()),
          sessionId,
        ]);
      }
      const bestAll = computeBestAll(profile);
      if (bestAll.streak >= 1) {
        commands.push([
          'ZADD',
          this.lbKey('all'),
          encodeLeaderboardScore(bestAll.streak, bestAll.updatedAt || Date.now()),
          sessionId,
        ]);
      }
    }

    await this.pipeline(commands);
  }

  async setNickname(sessionId: string, nickname: string): Promise<PlayerProfileRecord> {
    const [profile, enSess, trSess] = await Promise.all([
      this.getPlayerProfile(sessionId),
      this.getSession(sessionId, 'en'),
      this.getSession(sessionId, 'tr'),
    ]);

    const now = Date.now();
    if (enSess.bestStreak > profile.bestEn) {
      profile.bestEn = enSess.bestStreak;
      profile.bestEnAt = enSess.updatedAt || now;
    }
    if (trSess.bestStreak > profile.bestTr) {
      profile.bestTr = trSess.bestStreak;
      profile.bestTrAt = trSess.updatedAt || now;
    }
    profile.nickname = nickname;
    profile.bestAllLang = computeBestAll(profile).lang;

    await this.syncProfileToSortedSets(sessionId, profile);
    return profile;
  }

  async recordVerifiedBestStreak(
    sessionId: string,
    lang: SupportedLang,
    bestStreak: number,
    updatedAt: number
  ): Promise<PlayerProfileRecord> {
    const profile = await this.getPlayerProfile(sessionId);
    if (lang === 'en' && bestStreak > profile.bestEn) {
      profile.bestEn = bestStreak;
      profile.bestEnAt = updatedAt;
    } else if (lang === 'tr' && bestStreak > profile.bestTr) {
      profile.bestTr = bestStreak;
      profile.bestTrAt = updatedAt;
    }
    profile.bestAllLang = computeBestAll(profile).lang;
    await this.syncProfileToSortedSets(sessionId, profile);
    return profile;
  }

  async getLeaderboard(
    scope: LeaderboardScope,
    sessionId: string,
    activeLang: SupportedLang,
    limit = 10
  ): Promise<LeaderboardSnapshot> {
    const key = this.lbKey(scope);
    const sessKey = this.sessionKey(sessionId, activeLang);
    const results = await this.pipeline([
      ['ZREVRANGE', key, 0, Math.max(limit + 4, 14), 'WITHSCORES'],
      ['ZREVRANK', key, sessionId],
      ['GET', this.playerKey(sessionId)],
      ['GET', sessKey],
      ['EXPIRE', sessKey, SESSION_TTL_SECONDS],
    ]);

    const rawRange = (results[0]?.result as string[] | null) ?? [];
    const myRankZero = results[1]?.result as number | null;
    const rawMyProfile = results[2]?.result as string | null;
    const rawMySession = results[3]?.result as string | null;

    const myProfile: PlayerProfileRecord = rawMyProfile
      ? { ...emptyProfile(), ...(JSON.parse(rawMyProfile) as Partial<PlayerProfileRecord>) }
      : emptyProfile();
    const mySession: EndlessSessionRecord = rawMySession
      ? { ...emptySession(), ...(JSON.parse(rawMySession) as Partial<EndlessSessionRecord>) }
      : emptySession();

    const memberIds: string[] = [];
    const memberScores: number[] = [];
    for (let i = 0; i + 1 < rawRange.length; i += 2) {
      memberIds.push(rawRange[i]);
      memberScores.push(Number(rawRange[i + 1]));
    }

    const entries: LeaderboardEntry[] = [];
    if (memberIds.length > 0) {
      const profilePipe = await this.pipeline(memberIds.map((id) => ['GET', this.playerKey(id)]));
      let rankCounter = 0;
      for (let i = 0; i < memberIds.length && entries.length < limit; i++) {
        const rawP = profilePipe[i]?.result as string | null;
        if (!rawP) continue;
        let prof: PlayerProfileRecord;
        try {
          prof = { ...emptyProfile(), ...(JSON.parse(rawP) as Partial<PlayerProfileRecord>) };
        } catch {
          continue;
        }
        if (!prof.nickname) continue;
        const streak = Math.floor(memberScores[i]);
        if (streak < 1) continue;

        rankCounter++;
        const entryLang: SupportedLang = scope === 'all' ? computeBestAll(prof).lang : scope;
        const updatedAt =
          scope === 'en'
            ? prof.bestEnAt
            : scope === 'tr'
              ? prof.bestTrAt
              : computeBestAll(prof).updatedAt;

        entries.push({
          rank: rankCounter,
          nickname: prof.nickname,
          streak,
          lang: entryLang,
          updatedAt,
          isMe: memberIds[i] === sessionId,
        });
      }
    }

    const myBestForScope =
      scope === 'en'
        ? Math.max(myProfile.bestEn, activeLang === 'en' ? mySession.bestStreak : 0)
        : scope === 'tr'
          ? Math.max(myProfile.bestTr, activeLang === 'tr' ? mySession.bestStreak : 0)
          : Math.max(computeBestAll(myProfile).streak, mySession.bestStreak);

    return {
      scope,
      entries,
      me: {
        nickname: myProfile.nickname,
        currentStreak: mySession.currentStreak,
        bestStreak: myBestForScope,
        rank: typeof myRankZero === 'number' ? myRankZero + 1 : null,
      },
    };
  }

  async reportReview(reviewId: number, sessionId: string, _reason: string): Promise<ReportResult> {
    const revKey = this.reportReviewKey(reviewId);
    const sessKey = this.reportSessionKey(sessionId);

    const res = await this.pipeline([
      ['SADD', revKey, sessionId],
      ['SADD', sessKey, String(reviewId)],
      ['SCARD', revKey],
    ]);

    const added = Number(res[0]?.result ?? 0);
    const uniqueReportCount = Number(res[2]?.result ?? 0);
    const disabled = uniqueReportCount >= REPORT_DISABLE_THRESHOLD;

    if (disabled) {
      await this.cmd(['SADD', this.disabledReviewsKey, String(reviewId)]);
    }

    return {
      alreadyReported: added === 0,
      uniqueReportCount,
      disabled,
    };
  }

  async getDisabledReviewIds(): Promise<Set<number>> {
    const members = await this.cmd<string[] | null>(['SMEMBERS', this.disabledReviewsKey]);
    const out = new Set<number>();
    if (Array.isArray(members)) {
      for (const m of members) {
        const n = Number(m);
        if (Number.isInteger(n) && n > 0) out.add(n);
      }
    }
    return out;
  }

  async deleteSessionData(sessionId: string): Promise<void> {
    const reportedIds =
      (await this.cmd<string[] | null>(['SMEMBERS', this.reportSessionKey(sessionId)])) ?? [];

    const commands: Array<Array<string | number>> = [
      ['DEL', this.sessionKey(sessionId, 'en')],
      ['DEL', this.sessionKey(sessionId, 'tr')],
      ['DEL', this.playerKey(sessionId)],
      ['DEL', this.reportSessionKey(sessionId)],
      ['ZREM', this.lbKey('all'), sessionId],
      ['ZREM', this.lbKey('en'), sessionId],
      ['ZREM', this.lbKey('tr'), sessionId],
    ];

    const numericReportedIds: number[] = [];
    for (const rawId of reportedIds) {
      const rid = Number(rawId);
      if (Number.isInteger(rid) && rid > 0) {
        numericReportedIds.push(rid);
        commands.push(['SREM', this.reportReviewKey(rid), sessionId]);
        commands.push(['SCARD', this.reportReviewKey(rid)]);
      }
    }

    const results = await this.pipeline(commands);

    // Re-enable any review that dropped below 5 unique reporting sessions
    const reenableCmds: Array<Array<string | number>> = [];
    const baseOffset = 7;
    for (let i = 0; i < numericReportedIds.length; i++) {
      const remaining = Number(results[baseOffset + i * 2 + 1]?.result ?? 0);
      if (remaining < REPORT_DISABLE_THRESHOLD) {
        reenableCmds.push(['SREM', this.disabledReviewsKey, String(numericReportedIds[i])]);
      }
    }
    if (reenableCmds.length > 0) {
      await this.pipeline(reenableCmds);
    }
  }
}

/**
 * Local SQLite fallback store for local development and automated unit/API tests.
 */
export class SqliteLeaderboardStore implements LeaderboardStore {
  readonly backend = 'sqlite' as const;
  private readonly db: AppDb;

  constructor(db: AppDb) {
    this.db = db;
  }

  async getSession(sessionId: string, lang: SupportedLang): Promise<EndlessSessionRecord> {
    const row = this.db
      .select()
      .from(endlessSessions)
      .where(and(eq(endlessSessions.sessionId, sessionId), eq(endlessSessions.language, lang)))
      .get();

    if (!row) return emptySession();

    // Respect 12-month inactivity TTL locally as well
    if (row.updatedAt > 0 && Date.now() - row.updatedAt > SESSION_TTL_SECONDS * 1000) {
      this.db
        .delete(endlessSessions)
        .where(and(eq(endlessSessions.sessionId, sessionId), eq(endlessSessions.language, lang)))
        .run();
      return emptySession();
    }

    let activeRound: ActiveEndlessRound | null = null;
    if (row.activeRoundJson) {
      try {
        activeRound = JSON.parse(row.activeRoundJson) as ActiveEndlessRound;
      } catch {
        activeRound = null;
      }
    }

    return {
      activeRound,
      currentStreak: row.currentStreak,
      bestStreak: row.bestStreak,
      updatedAt: row.updatedAt,
    };
  }

  async saveSession(
    sessionId: string,
    lang: SupportedLang,
    data: EndlessSessionRecord
  ): Promise<void> {
    const serialized = data.activeRound ? JSON.stringify(data.activeRound) : null;
    const existing = this.db
      .select({ sid: endlessSessions.sessionId })
      .from(endlessSessions)
      .where(and(eq(endlessSessions.sessionId, sessionId), eq(endlessSessions.language, lang)))
      .get();

    if (!existing) {
      this.db
        .insert(endlessSessions)
        .values({
          sessionId,
          language: lang,
          activeRoundJson: serialized,
          currentStreak: data.currentStreak,
          bestStreak: data.bestStreak,
          updatedAt: data.updatedAt,
        })
        .run();
    } else {
      this.db
        .update(endlessSessions)
        .set({
          activeRoundJson: serialized,
          currentStreak: data.currentStreak,
          bestStreak: data.bestStreak,
          updatedAt: data.updatedAt,
        })
        .where(and(eq(endlessSessions.sessionId, sessionId), eq(endlessSessions.language, lang)))
        .run();
    }
  }

  async getPlayerProfile(sessionId: string): Promise<PlayerProfileRecord> {
    const row = this.db
      .select()
      .from(leaderboardEntries)
      .where(eq(leaderboardEntries.sessionId, sessionId))
      .get();

    if (!row) return emptyProfile();
    return {
      nickname: row.nickname,
      bestEn: row.bestEn,
      bestTr: row.bestTr,
      bestEnAt: row.bestEnAt,
      bestTrAt: row.bestTrAt,
      bestAllLang: row.bestAllLang === 'tr' ? 'tr' : 'en',
    };
  }

  private persistProfile(sessionId: string, profile: PlayerProfileRecord): void {
    const now = Date.now();
    const existing = this.db
      .select({ sid: leaderboardEntries.sessionId })
      .from(leaderboardEntries)
      .where(eq(leaderboardEntries.sessionId, sessionId))
      .get();

    if (!existing) {
      this.db
        .insert(leaderboardEntries)
        .values({
          sessionId,
          nickname: profile.nickname,
          bestEn: profile.bestEn,
          bestTr: profile.bestTr,
          bestEnAt: profile.bestEnAt,
          bestTrAt: profile.bestTrAt,
          bestAllLang: profile.bestAllLang,
          updatedAt: now,
        })
        .run();
    } else {
      this.db
        .update(leaderboardEntries)
        .set({
          nickname: profile.nickname,
          bestEn: profile.bestEn,
          bestTr: profile.bestTr,
          bestEnAt: profile.bestEnAt,
          bestTrAt: profile.bestTrAt,
          bestAllLang: profile.bestAllLang,
          updatedAt: now,
        })
        .where(eq(leaderboardEntries.sessionId, sessionId))
        .run();
    }
  }

  async setNickname(sessionId: string, nickname: string): Promise<PlayerProfileRecord> {
    const profile = await this.getPlayerProfile(sessionId);
    const enSess = await this.getSession(sessionId, 'en');
    const trSess = await this.getSession(sessionId, 'tr');
    const now = Date.now();

    if (enSess.bestStreak > profile.bestEn) {
      profile.bestEn = enSess.bestStreak;
      profile.bestEnAt = enSess.updatedAt || now;
    }
    if (trSess.bestStreak > profile.bestTr) {
      profile.bestTr = trSess.bestStreak;
      profile.bestTrAt = trSess.updatedAt || now;
    }
    profile.nickname = nickname;
    profile.bestAllLang = computeBestAll(profile).lang;

    this.persistProfile(sessionId, profile);
    return profile;
  }

  async recordVerifiedBestStreak(
    sessionId: string,
    lang: SupportedLang,
    bestStreak: number,
    updatedAt: number
  ): Promise<PlayerProfileRecord> {
    const profile = await this.getPlayerProfile(sessionId);
    if (lang === 'en' && bestStreak > profile.bestEn) {
      profile.bestEn = bestStreak;
      profile.bestEnAt = updatedAt;
    } else if (lang === 'tr' && bestStreak > profile.bestTr) {
      profile.bestTr = bestStreak;
      profile.bestTrAt = updatedAt;
    }
    profile.bestAllLang = computeBestAll(profile).lang;
    this.persistProfile(sessionId, profile);
    return profile;
  }

  async getLeaderboard(
    scope: LeaderboardScope,
    sessionId: string,
    activeLang: SupportedLang,
    limit = 10
  ): Promise<LeaderboardSnapshot> {
    const allRows = this.db.select().from(leaderboardEntries).all();
    const mySession = await this.getSession(sessionId, activeLang);
    const myProfile = await this.getPlayerProfile(sessionId);

    const ranked: Array<{
      sessionId: string;
      nickname: string;
      streak: number;
      lang: SupportedLang;
      updatedAt: number;
    }> = [];

    for (const row of allRows) {
      if (!row.nickname) continue;
      const prof: PlayerProfileRecord = {
        nickname: row.nickname,
        bestEn: row.bestEn,
        bestTr: row.bestTr,
        bestEnAt: row.bestEnAt,
        bestTrAt: row.bestTrAt,
        bestAllLang: row.bestAllLang === 'tr' ? 'tr' : 'en',
      };

      let streak = 0;
      let lang: SupportedLang = 'en';
      let updatedAt = 0;

      if (scope === 'en') {
        streak = prof.bestEn;
        lang = 'en';
        updatedAt = prof.bestEnAt;
      } else if (scope === 'tr') {
        streak = prof.bestTr;
        lang = 'tr';
        updatedAt = prof.bestTrAt;
      } else {
        const bestAll = computeBestAll(prof);
        streak = bestAll.streak;
        lang = bestAll.lang;
        updatedAt = bestAll.updatedAt;
      }

      if (streak >= 1) {
        ranked.push({
          sessionId: row.sessionId,
          nickname: row.nickname,
          streak,
          lang,
          updatedAt,
        });
      }
    }

    ranked.sort((a, b) => b.streak - a.streak || a.updatedAt - b.updatedAt);

    let myRank: number | null = null;
    const entries: LeaderboardEntry[] = [];
    for (let i = 0; i < ranked.length; i++) {
      const r = ranked[i];
      if (r.sessionId === sessionId) {
        myRank = i + 1;
      }
      if (entries.length < limit) {
        entries.push({
          rank: i + 1,
          nickname: r.nickname,
          streak: r.streak,
          lang: r.lang,
          updatedAt: r.updatedAt,
          isMe: r.sessionId === sessionId,
        });
      }
    }

    const myBestForScope =
      scope === 'en'
        ? Math.max(myProfile.bestEn, activeLang === 'en' ? mySession.bestStreak : 0)
        : scope === 'tr'
          ? Math.max(myProfile.bestTr, activeLang === 'tr' ? mySession.bestStreak : 0)
          : Math.max(computeBestAll(myProfile).streak, mySession.bestStreak);

    return {
      scope,
      entries,
      me: {
        nickname: myProfile.nickname,
        currentStreak: mySession.currentStreak,
        bestStreak: myBestForScope,
        rank: myRank,
      },
    };
  }

  async reportReview(reviewId: number, sessionId: string, reason: string): Promise<ReportResult> {
    const existing = this.db
      .select({ id: reports.id })
      .from(reports)
      .where(and(eq(reports.reviewId, reviewId), eq(reports.sessionId, sessionId)))
      .get();

    const alreadyReported = Boolean(existing);
    if (!alreadyReported) {
      this.db
        .insert(reports)
        .values({
          reviewId,
          reason: (reason || 'bad_review').slice(0, 120),
          sessionId,
          createdAt: new Date().toISOString(),
        })
        .run();
    }

    const rowsForReview = this.db
      .select({ sessionId: reports.sessionId })
      .from(reports)
      .where(eq(reports.reviewId, reviewId))
      .all();

    const uniqueSessions = new Set(rowsForReview.map((r) => r.sessionId).filter(Boolean));
    const uniqueReportCount = uniqueSessions.size;
    const disabled = uniqueReportCount >= REPORT_DISABLE_THRESHOLD;

    this.db
      .update(reviews)
      .set({
        reportedCount: uniqueReportCount,
        isDisabled: disabled ? REVIEW_REPORTED : keepCuratedFlag,
      })
      .where(eq(reviews.id, reviewId))
      .run();

    return { alreadyReported, uniqueReportCount, disabled };
  }

  async getDisabledReviewIds(): Promise<Set<number>> {
    const disabledRows = this.db
      .select({ id: reviews.id })
      .from(reviews)
      .where(eq(reviews.isDisabled, 1))
      .all();

    const out = new Set<number>(disabledRows.map((r) => r.id));

    // Also compute from reports table directly so threshold logic is always consistent
    const allReports = this.db
      .select({ reviewId: reports.reviewId, sessionId: reports.sessionId })
      .from(reports)
      .all();
    const byRev = new Map<number, Set<string>>();
    for (const r of allReports) {
      if (!r.sessionId) continue;
      const set = byRev.get(r.reviewId) ?? new Set<string>();
      set.add(r.sessionId);
      byRev.set(r.reviewId, set);
    }
    for (const [revId, set] of byRev) {
      if (set.size >= REPORT_DISABLE_THRESHOLD) out.add(revId);
    }

    return out;
  }

  async deleteSessionData(sessionId: string): Promise<void> {
    const affectedReports = this.db
      .select({ reviewId: reports.reviewId })
      .from(reports)
      .where(eq(reports.sessionId, sessionId))
      .all();
    const affectedReviewIds = Array.from(new Set(affectedReports.map((r) => r.reviewId)));

    this.db.delete(endlessSessions).where(eq(endlessSessions.sessionId, sessionId)).run();
    this.db.delete(leaderboardEntries).where(eq(leaderboardEntries.sessionId, sessionId)).run();
    this.db.delete(reports).where(eq(reports.sessionId, sessionId)).run();
    this.db.delete(sessionHistory).where(eq(sessionHistory.sessionId, sessionId)).run();

    if (affectedReviewIds.length > 0) {
      const remaining = this.db
        .select({ reviewId: reports.reviewId, sessionId: reports.sessionId })
        .from(reports)
        .where(inArray(reports.reviewId, affectedReviewIds))
        .all();

      const counts = new Map<number, Set<string>>();
      for (const r of remaining) {
        if (!r.sessionId) continue;
        const set = counts.get(r.reviewId) ?? new Set<string>();
        set.add(r.sessionId);
        counts.set(r.reviewId, set);
      }

      for (const rid of affectedReviewIds) {
        const cnt = counts.get(rid)?.size ?? 0;
        this.db
          .update(reviews)
          .set({
            reportedCount: cnt,
            isDisabled: cnt >= REPORT_DISABLE_THRESHOLD ? REVIEW_REPORTED : keepCuratedFlag,
          })
          .where(eq(reviews.id, rid))
          .run();
      }
    }
  }
}

export function createLeaderboardStore(db: AppDb): LeaderboardStore {
  if (config.upstashRedisRestUrl && config.upstashRedisRestToken) {
    console.log('[LeaderboardStore] Using Upstash Redis REST backend.');
    return new UpstashLeaderboardStore(config.upstashRedisRestUrl, config.upstashRedisRestToken);
  }
  return new SqliteLeaderboardStore(db);
}
