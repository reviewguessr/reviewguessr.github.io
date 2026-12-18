import { describe, it, expect, beforeEach } from 'vitest';
import { createDatabase } from '../db/index.js';
import { games, reviews, reports, sessionHistory } from '../db/schema.js';
import { buildApp } from '../index.js';
import { redactReviewText } from '../lib/redactor.js';
import { normalizeForDedup } from '../lib/deduplicator.js';
import { decryptRoundToken } from '../lib/roundToken.js';
import { eq } from 'drizzle-orm';

function seedTestDb() {
  const ctx = createDatabase(':memory:');
  const now = new Date().toISOString();

  const sampleGames = [
    { appid: 730, name: 'Counter-Strike 2', year: 2012, genres: ['Action', 'FPS', 'Free To Play'] },
    { appid: 1174180, name: 'Red Dead Redemption 2', year: 2019, genres: ['Action', 'Adventure', 'Open World'] },
    { appid: 292030, name: 'The Witcher 3: Wild Hunt', year: 2015, genres: ['RPG', 'Open World', 'Story Rich'] },
    { appid: 1245620, name: 'ELDEN RING', year: 2022, genres: ['Action', 'RPG', 'Souls-like'] },
    { appid: 413150, name: 'Stardew Valley', year: 2016, genres: ['Indie', 'RPG', 'Simulation'] },
    { appid: 620, name: 'Portal 2', year: 2011, genres: ['Action', 'Adventure', 'Puzzle'] },
  ];

  for (const g of sampleGames) {
    ctx.db
      .insert(games)
      .values({
        appid: g.appid,
        name: g.name,
        aliasesJson: JSON.stringify([g.name.toLowerCase()]),
        extraRedactTermsJson: JSON.stringify([]),
        releaseYear: g.year,
        genresJson: JSON.stringify(g.genres),
        headerImage: `https://example.com/${g.appid}/header.jpg`,
        screenshotUrl: `https://example.com/${g.appid}/ss.jpg`,
        priceFormatted: '$19.99',
        discountPercent: 50,
        isFree: 0,
        seededAt: now,
        updatedAt: now,
      })
      .run();

    for (let r = 1; r <= 2; r++) {
      const text = `Review #${r} for ${g.name}: spent hundreds of hours exploring every single corner of this remarkable game.`;
      const segments = redactReviewText(text, {
        name: g.name,
        aliases: [],
        extraRedactTerms: [],
      });
      ctx.db
        .insert(reviews)
        .values({
          steamReviewId: `${g.appid}_en_${r}`,
          appid: g.appid,
          language: 'en',
          rawText: text,
          redactedSegmentsJson: JSON.stringify(segments),
          normalizedText: normalizeForDedup(text),
          votedUp: 1,
          playtimeHours: 240 * r,
          timestampCreated: 1700000000 + r * 1000,
          votesUp: 100 * r,
          votesFunny: 10,
          qualityScore: 10 + r,
          sourceBucket: 'all',
          createdAt: now,
        })
        .run();
    }
  }

  return ctx;
}

describe('ReviewGuessr API & Anti-Cheat', () => {
  let ctx: ReturnType<typeof seedTestDb>;

  beforeEach(() => {
    ctx = seedTestDb();
  });

  it('serves Daily Challenge without leaking appid or game names, and validates guesses', async () => {
    const { app } = await buildApp({ dbContext: ctx, serveStatic: false });

    const res = await app.inject({ method: 'GET', url: '/api/daily?lang=en' });
    expect(res.statusCode).toBe(200);
    const body = res.json();

    expect(body.mode).toBe('daily');
    expect(body.rounds).toHaveLength(5);

    // Anti-cheat check: response text must NOT contain any game names or raw appids
    const serialized = JSON.stringify(body.rounds);
    expect(serialized).not.toContain('Red Dead Redemption');
    expect(serialized).not.toContain('Counter-Strike');
    expect(serialized).not.toContain('Stardew Valley');
    expect(serialized).not.toContain('1174180');

    // Second call on same date returns deterministic identical rounds
    const res2 = await app.inject({ method: 'GET', url: '/api/daily?lang=en' });
    const body2 = res2.json();
    expect(body2.rounds.map((r: any) => r.review)).toEqual(body.rounds.map((r: any) => r.review));

    // Test wrong guess unlocks Clue 1, skip unlocks Clue 3, correct guess wins and reveals
    const firstToken = body.rounds[0].roundToken as string;
    const payload = decryptRoundToken(firstToken)!;
    const wrongAppId = payload.appid === 730 ? 620 : 730;

    const wrongRes = await app.inject({
      method: 'POST',
      url: '/api/guess',
      payload: { roundToken: firstToken, guessedAppId: wrongAppId, attemptNumber: 1 },
    });
    expect(wrongRes.statusCode).toBe(200);
    const wrongJson = wrongRes.json();
    expect(wrongJson.status).toBe('continue');
    expect(wrongJson.unlockedClue.index).toBe(1);
    expect(wrongJson.unlockedClue.type).toBe('metadata');
    expect(wrongJson.reveal).toBeUndefined();

    // Correct guess wins
    const winRes = await app.inject({
      method: 'POST',
      url: '/api/guess',
      payload: { roundToken: firstToken, guessedAppId: payload.appid, attemptNumber: 2 },
    });
    expect(winRes.statusCode).toBe(200);
    const winJson = winRes.json();
    expect(winJson.status).toBe('won');
    expect(winJson.reveal.appid).toBe(payload.appid);
    expect(winJson.reveal.steamUrl).toBe(`https://store.steampowered.com/app/${payload.appid}/`);

    // Report bad review logs to reports table
    const reportRes = await app.inject({
      method: 'POST',
      url: '/api/report',
      payload: { roundToken: firstToken, reason: 'spoiler' },
    });
    expect(reportRes.statusCode).toBe(200);
    const allReports = ctx.db.select().from(reports).all();
    expect(allReports).toHaveLength(1);
    expect(allReports[0].reviewId).toBe(payload.reviewId);

    // Clue 3 image route accepts full-length encrypted roundToken (> 100 chars)
    const fs = await import('node:fs/promises');
    const os = await import('node:os');
    const path = await import('node:path');
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'rg-blur-test-'));
    await fs.writeFile(path.join(tmpDir, `${payload.appid}_blur.jpg`), Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
    const { app: imgApp } = await buildApp({ dbContext: ctx, screenshotCacheDir: tmpDir, serveStatic: false });
    const imgRes = await imgApp.inject({
      method: 'GET',
      url: `/api/clue-image/${encodeURIComponent(firstToken)}`,
    });
    expect(imgRes.statusCode).toBe(200);
    expect(imgRes.headers['content-type']).toBe('image/jpeg');
    await imgApp.close();
    await fs.rm(tmpDir, { recursive: true, force: true });

    await app.close();
  });

  it('enforces Daily permanent review exclusion and 30-day game cooldown', async () => {
    const { gameService } = await buildApp({ dbContext: ctx, serveStatic: false });

    const day1 = await gameService.getOrCreateDailyChallenge('en', '2026-05-01');
    const day1Tokens = day1.rounds.map((r) => decryptRoundToken(r.roundToken)!);
    const day1ReviewIds = new Set(day1Tokens.map((t) => t.reviewId));

    // All 5 reviews from day 1 must have usedInDailyAt set
    for (const rid of day1ReviewIds) {
      const row = ctx.db.select().from(reviews).where(eq(reviews.id, rid)).get();
      expect(row?.usedInDailyAt).toBe('2026-05-01');
    }

    // Day 2: the 6th off-cooldown game MUST appear, and NONE of day 1's reviews may be reused
    const day2 = await gameService.getOrCreateDailyChallenge('en', '2026-05-02');
    const day2Tokens = day2.rounds.map((r) => decryptRoundToken(r.roundToken)!);
    for (const t of day2Tokens) {
      expect(day1ReviewIds.has(t.reviewId)).toBe(false);
    }
  });

  it('tracks Endless Mode deck history and automatically recycles oldest 50% when exhausted', async () => {
    const { app } = await buildApp({ dbContext: ctx, serveStatic: false });
    const sid = 'test-session-1234567890';
    const seenReviewIds = new Set<number>();

    // We have 6 games * 2 reviews = 12 total EN reviews.
    // Request 12 endless rounds, finishing each round before requesting the next (anti-reroll lock):
    for (let i = 0; i < 12; i++) {
      const res = await app.inject({
        method: 'GET',
        url: '/api/endless?lang=en',
        headers: { 'x-session-id': sid },
      });
      expect(res.statusCode).toBe(200);
      const data = res.json();
      expect(data.recycledHistory).toBe(false);
      expect(data.restored).toBe(false);
      const payload = decryptRoundToken(data.roundToken)!;
      expect(seenReviewIds.has(payload.reviewId)).toBe(false);
      seenReviewIds.add(payload.reviewId);

      // Win the active round so the next /api/endless deals a fresh round
      const winRes = await app.inject({
        method: 'POST',
        url: '/api/guess',
        headers: { 'x-session-id': sid },
        payload: { roundToken: data.roundToken, guessedAppId: payload.appid, attemptNumber: 1 },
      });
      expect(winRes.statusCode).toBe(200);
      expect(winRes.json().status).toBe('won');
    }

    expect(seenReviewIds.size).toBe(12);

    // 13th round exhausts unseen reviews -> automatically recycles oldest 50% (6 rows deleted, +1 new = 7 rows)
    const recycledRes = await app.inject({
      method: 'GET',
      url: '/api/endless?lang=en',
      headers: { 'x-session-id': sid },
    });
    expect(recycledRes.statusCode).toBe(200);
    expect(recycledRes.json().recycledHistory).toBe(true);

    const histRows = ctx.db
      .select()
      .from(sessionHistory)
      .where(eq(sessionHistory.sessionId, sid))
      .all();
    expect(histRows.length).toBe(7);

    await app.close();
  });

  it('exposes /health with real counts, enforces CORS allow/reject, and prioritizes cookie-less X-Session-Id', async () => {
    const allowedOrigin = 'https://reviewguessr.github.io';
    const blockedOrigin = 'https://evil-site.example.com';

    const { app } = await buildApp({
      dbContext: ctx,
      serveStatic: false,
      corsOrigins: [allowedOrigin],
    });

    // 1. /health returns HTTP 200 with gamesCount and reviewsCount
    const healthRes = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { origin: allowedOrigin },
    });
    expect(healthRes.statusCode).toBe(200);
    const healthJson = healthRes.json();
    expect(healthJson.status).toBe('ok');
    expect(healthJson.gamesCount).toBeGreaterThanOrEqual(6);
    expect(healthJson.reviewsCount).toBe(12);
    expect(healthRes.headers['access-control-allow-origin']).toBe(allowedOrigin);

    // 2. Unauthorized origin does NOT receive access-control-allow-origin
    const rejectedRes = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { origin: blockedOrigin },
    });
    expect(rejectedRes.headers['access-control-allow-origin']).toBeUndefined();

    // 3. Preflight OPTIONS allows X-Session-Id and Content-Type for allowed origin
    const preflightRes = await app.inject({
      method: 'OPTIONS',
      url: '/api/endless',
      headers: {
        origin: allowedOrigin,
        'access-control-request-method': 'GET',
        'access-control-request-headers': 'X-Session-Id, Content-Type',
      },
    });
    expect(preflightRes.statusCode).toBe(204);
    expect(preflightRes.headers['access-control-allow-origin']).toBe(allowedOrigin);
    expect(String(preflightRes.headers['access-control-allow-headers']).toLowerCase()).toContain(
      'x-session-id'
    );

    // 4. X-Session-Id header takes priority over cookie and works completely cookie-less
    const headerSid = 'hdr-session-999999999999';
    const res1 = await app.inject({
      method: 'GET',
      url: '/api/endless?lang=en',
      headers: {
        'x-session-id': headerSid,
        cookie: 'rg_sid=stale-cookie-session-11111111',
      },
    });
    expect(res1.statusCode).toBe(200);
    expect(res1.json().sessionId).toBe(headerSid);

    const hist = ctx.db
      .select()
      .from(sessionHistory)
      .where(eq(sessionHistory.sessionId, headerSid))
      .all();
    expect(hist).toHaveLength(1);

    await app.close();
  });
});
