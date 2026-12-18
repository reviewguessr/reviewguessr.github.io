import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { createDatabase, checkpointDatabaseFile, type DbContext } from '../db/index.js';
import {
  dailyChallenges,
  endlessSessions,
  games,
  leaderboardEntries,
  reports,
  reviews,
  sessionHistory,
} from '../db/schema.js';
import { buildApp } from '../index.js';
import { redactReviewText } from '../lib/redactor.js';
import { normalizeForDedup } from '../lib/deduplicator.js';
import { decryptRoundToken, encryptRoundToken } from '../lib/roundToken.js';
import { GameService } from '../services/gameService.js';
import { pregenerateUpcomingDailies } from '../services/dailySyncService.js';
import {
  SESSION_TTL_SECONDS,
  SqliteLeaderboardStore,
  UpstashLeaderboardStore,
} from '../services/leaderboardStore.js';

function populateSampleGames(ctx: DbContext, startAppId = 1000, count = 12) {
  const now = new Date().toISOString();
  for (let i = 0; i < count; i++) {
    const appid = startAppId + i;
    const name = `Sample Game ${appid}`;
    ctx.db
      .insert(games)
      .values({
        appid,
        name,
        aliasesJson: '[]',
        extraRedactTermsJson: '[]',
        releaseYear: 2020,
        genresJson: JSON.stringify(['Action', 'Indie']),
        headerImage: `https://example.com/${appid}/header.jpg`,
        inTop1000: 1,
        popularityRank: i + 1,
        seededAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .run();

    for (const lang of ['en', 'tr'] as const) {
      for (let r = 1; r <= 2; r++) {
        const text = `Detailed ${lang} review #${r} for ${name} covering gameplay mechanics and atmosphere thoroughly.`;
        const segs = redactReviewText(text, { name, aliases: [], extraRedactTerms: [] });
        ctx.db
          .insert(reviews)
          .values({
            steamReviewId: `${appid}_${lang}_${r}`,
            appid,
            language: lang,
            rawText: text,
            redactedSegmentsJson: JSON.stringify(segs),
            normalizedText: normalizeForDedup(text),
            votedUp: 1,
            playtimeHours: 100 + i,
            timestampCreated: 1700000000 + i * 100 + r,
            votesUp: 80 + r,
            votesFunny: 5,
            qualityScore: 10 + r,
            sourceBucket: 'all',
            createdAt: now,
          })
          .onConflictDoNothing()
          .run();
      }
    }
  }
}

describe('Daily Stability, Unique-Session Reports, 12-Month TTL & Delete My Data', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('pre-generates today + next 3 UTC days and keeps rounds identical after restart and new snapshot sync', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rg-daily-stability-'));
    const dbPath = path.join(tmpDir, 'reviewguessr.db');

    try {
      // 1. Initial sync + pre-generation for today + 3 UTC days
      const ctx1 = createDatabase(dbPath);
      populateSampleGames(ctx1, 1000, 22);

      const firstRun = await pregenerateUpcomingDailies(ctx1.db, {
        baseUtcDate: '2026-12-18',
        daysAhead: 3,
        onLog: () => {},
      });
      expect(firstRun.generated).toHaveLength(8); // 4 days * 2 languages
      expect(firstRun.skipped).toHaveLength(0);

      const snapshotBefore = ctx1.db
        .select({
          date: dailyChallenges.challengeDate,
          lang: dailyChallenges.language,
          roundIndex: dailyChallenges.roundIndex,
          appid: dailyChallenges.appid,
          reviewId: dailyChallenges.reviewId,
        })
        .from(dailyChallenges)
        .all();
      expect(snapshotBefore).toHaveLength(40); // 4 days * 2 langs * 5 rounds

      ctx1.sqlite.close();
      checkpointDatabaseFile(dbPath);

      // 2. Simulate Render restart: reopen checkpointed DB from disk
      const ctx2 = createDatabase(dbPath);
      const gs2 = new GameService(ctx2.db, new SqliteLeaderboardStore(ctx2.db));
      const todayEnAfterRestart = await gs2.getOrCreateDailyChallenge('en', '2026-12-18');
      const todayEnPairs = todayEnAfterRestart.rounds.map((r) => {
        const p = decryptRoundToken(r.roundToken)!;
        return { appid: p.appid, reviewId: p.reviewId };
      });
      const expectedTodayEn = snapshotBefore
        .filter((s) => s.date === '2026-12-18' && s.lang === 'en')
        .sort((a, b) => a.roundIndex - b.roundIndex)
        .map((s) => ({ appid: s.appid, reviewId: s.reviewId }));
      expect(todayEnPairs).toEqual(expectedTodayEn);

      // 3. Simulate next nightly snapshot adding new games & re-running pregenerateUpcomingDailies
      populateSampleGames(ctx2, 5000, 10);
      const secondRun = await pregenerateUpcomingDailies(ctx2.db, {
        baseUtcDate: '2026-12-18',
        daysAhead: 3,
        onLog: () => {},
      });
      expect(secondRun.generated).toHaveLength(0);
      expect(secondRun.skipped).toHaveLength(8);

      const snapshotAfter = ctx2.db
        .select({
          date: dailyChallenges.challengeDate,
          lang: dailyChallenges.language,
          roundIndex: dailyChallenges.roundIndex,
          appid: dailyChallenges.appid,
          reviewId: dailyChallenges.reviewId,
        })
        .from(dailyChallenges)
        .all();
      expect(snapshotAfter).toEqual(snapshotBefore);

      ctx2.sqlite.close();
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('counts each session only once per review, disables at 5 unique sessions, and persists across new DB snapshots', async () => {
    const ctx1 = createDatabase(':memory:');
    populateSampleGames(ctx1, 2000, 2);
    const sharedPersistentStore = new SqliteLeaderboardStore(ctx1.db);

    const { app } = await buildApp({
      dbContext: ctx1,
      serveStatic: false,
      leaderboardStore: sharedPersistentStore,
    });

    const targetReview = ctx1.db
      .select()
      .from(reviews)
      .where(eq(reviews.language, 'en'))
      .get()!;
    const targetToken = encryptRoundToken({
      mode: 'daily',
      lang: 'en',
      appid: targetReview.appid,
      reviewId: targetReview.id,
      clueReviewId: null,
      iat: Date.now(),
    });

    // Single session clicking Report 6 times MUST only count once
    for (let i = 0; i < 6; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/report',
        headers: { 'x-session-id': 'spam-session-000001' },
        payload: { roundToken: targetToken, reason: 'bad_review' },
      });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.uniqueReportCount).toBe(1);
      expect(body.disabled).toBe(false);
      expect(body.alreadyReported).toBe(i > 0);
    }

    // 4 more unique sessions bring total to 5 -> review disabled!
    for (let s = 2; s <= 5; s++) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/report',
        headers: { 'x-session-id': `unique-session-0000${s}` },
        payload: { roundToken: targetToken, reason: 'bad_review' },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().uniqueReportCount).toBe(s);
      expect(res.json().disabled).toBe(s === 5);
    }

    await app.close();

    // Simulate a brand-new DB snapshot where targetReview.isDisabled is still 0,
    // paired with the persistent store (just like Render + Upstash after nightly snapshot)
    const ctxFresh = createDatabase(':memory:');
    populateSampleGames(ctxFresh, 2000, 2);
    const freshReview = ctxFresh.db
      .select()
      .from(reviews)
      .where(eq(reviews.id, targetReview.id))
      .get()!;
    expect(freshReview.isDisabled).toBe(0);

    const freshGs = new GameService(ctxFresh.db, sharedPersistentStore);
    const disabledSet = await freshGs.getDisabledReviewIds();
    expect(disabledSet.has(targetReview.id)).toBe(true);

    // Draw several Endless rounds -> disabled review ID must NEVER be dealt!
    for (let attempt = 0; attempt < 4; attempt++) {
      const round = await freshGs.getNextEndlessRound('en', `fresh-player-00000${attempt}`);
      expect(round).not.toBeNull();
      const payload = decryptRoundToken(round!.roundToken)!;
      expect(payload.reviewId).not.toBe(targetReview.id);
    }
  });

  it('sets 12-month inactivity TTL (31536000s) on Upstash Redis session keys', async () => {
    const sentCommands: unknown[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '[]'));
      sentCommands.push(body);
      const isPipeline = Array.isArray(body) && Array.isArray(body[0]);
      const payload = isPipeline
        ? body.map(() => ({ result: null }))
        : { result: 'OK' };
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const store = new UpstashLeaderboardStore('https://example.upstash.io', 'test-token');
    await store.saveSession('sess-ttl-123456', 'en', {
      activeRound: null,
      currentStreak: 2,
      bestStreak: 2,
      updatedAt: Date.now(),
    });
    await store.getSession('sess-ttl-123456', 'en');

    expect(SESSION_TTL_SECONDS).toBe(31_536_000);
    // saveSession uses SET ... EX 31536000
    expect(sentCommands[0]).toEqual([
      'SET',
      'session:sess-ttl-123456:en',
      expect.any(String),
      'EX',
      31_536_000,
    ]);
    // getSession pipelines GET + EXPIRE 31536000
    expect(sentCommands[1]).toEqual([
      ['GET', 'session:sess-ttl-123456:en'],
      ['EXPIRE', 'session:sess-ttl-123456:en', 31_536_000],
    ]);
  });

  it('deletes all session, player, leaderboard, report, and history data via POST /api/privacy/delete-my-data', async () => {
    const ctx = createDatabase(':memory:');
    populateSampleGames(ctx, 3000, 6);
    const { app } = await buildApp({ dbContext: ctx, serveStatic: false });
    const sid = 'delete-me-session-0001';

    // 1. Play and win an Endless round
    const r = await app.inject({
      method: 'GET',
      url: '/api/endless?lang=en',
      headers: { 'x-session-id': sid },
    });
    const tok = r.json().roundToken as string;
    const payload = decryptRoundToken(tok)!;

    await app.inject({
      method: 'POST',
      url: '/api/guess',
      headers: { 'x-session-id': sid },
      payload: { roundToken: tok, guessedAppId: payload.appid, attemptNumber: 1 },
    });

    // 2. Set nickname & submit a report
    await app.inject({
      method: 'POST',
      url: '/api/leaderboard/nickname',
      headers: { 'x-session-id': sid },
      payload: { nickname: 'Silme', scope: 'all', activeLang: 'en' },
    });
    await app.inject({
      method: 'POST',
      url: '/api/report',
      headers: { 'x-session-id': sid },
      payload: { roundToken: tok, reason: 'bad_review' },
    });

    // Verify records exist before deletion
    const lbBefore = await app.inject({
      method: 'GET',
      url: '/api/leaderboard?lang=all&activeLang=en',
      headers: { 'x-session-id': sid },
    });
    expect(lbBefore.json().entries).toHaveLength(1);
    expect(ctx.db.select().from(sessionHistory).where(eq(sessionHistory.sessionId, sid)).all().length).toBeGreaterThan(0);
    expect(ctx.db.select().from(reports).where(eq(reports.sessionId, sid)).all()).toHaveLength(1);

    // 3. Delete all data
    const delRes = await app.inject({
      method: 'POST',
      url: '/api/privacy/delete-my-data',
      headers: { 'x-session-id': sid },
    });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json().ok).toBe(true);

    // 4. Verify everything is wiped cleanly
    const lbAfter = await app.inject({
      method: 'GET',
      url: '/api/leaderboard?lang=all&activeLang=en',
      headers: { 'x-session-id': sid },
    });
    expect(lbAfter.json().entries).toHaveLength(0);
    expect(lbAfter.json().me.nickname).toBeNull();
    expect(lbAfter.json().me.bestStreak).toBe(0);

    expect(ctx.db.select().from(sessionHistory).where(eq(sessionHistory.sessionId, sid)).all()).toHaveLength(0);
    expect(ctx.db.select().from(reports).where(eq(reports.sessionId, sid)).all()).toHaveLength(0);
    expect(ctx.db.select().from(endlessSessions).where(eq(endlessSessions.sessionId, sid)).all()).toHaveLength(0);
    expect(ctx.db.select().from(leaderboardEntries).where(eq(leaderboardEntries.sessionId, sid)).all()).toHaveLength(0);

    await app.close();
  });
});
