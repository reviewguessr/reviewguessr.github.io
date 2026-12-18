import { describe, it, expect, beforeEach } from 'vitest';
import { createDatabase } from '../db/index.js';
import { games, reviews } from '../db/schema.js';
import { buildApp } from '../index.js';
import { redactReviewText } from '../lib/redactor.js';
import { normalizeForDedup } from '../lib/deduplicator.js';
import { decryptRoundToken } from '../lib/roundToken.js';
import { validateNickname } from '../lib/nickname.js';
import {
  encodeLeaderboardScore,
  SqliteLeaderboardStore,
} from '../services/leaderboardStore.js';

function seedDb() {
  const ctx = createDatabase(':memory:');
  const now = new Date().toISOString();

  const sampleGames = [
    { appid: 730, name: 'Counter-Strike 2', year: 2012 },
    { appid: 1174180, name: 'Red Dead Redemption 2', year: 2019 },
    { appid: 292030, name: 'The Witcher 3: Wild Hunt', year: 2015 },
    { appid: 1245620, name: 'ELDEN RING', year: 2022 },
  ];

  for (const g of sampleGames) {
    ctx.db
      .insert(games)
      .values({
        appid: g.appid,
        name: g.name,
        aliasesJson: '[]',
        extraRedactTermsJson: '[]',
        releaseYear: g.year,
        genresJson: JSON.stringify(['Action', 'RPG']),
        headerImage: `https://example.com/${g.appid}/header.jpg`,
        inTop1000: 1,
        popularityRank: 1,
        seededAt: now,
        updatedAt: now,
      })
      .run();

    for (const lang of ['en', 'tr'] as const) {
      for (let r = 1; r <= 2; r++) {
        const text = `Sample ${lang} review #${r} for ${g.name} with enough length to pass all display checks cleanly.`;
        const segs = redactReviewText(text, { name: g.name, aliases: [], extraRedactTerms: [] });
        ctx.db
          .insert(reviews)
          .values({
            steamReviewId: `${g.appid}_${lang}_${r}`,
            appid: g.appid,
            language: lang,
            rawText: text,
            redactedSegmentsJson: JSON.stringify(segs),
            normalizedText: normalizeForDedup(text),
            votedUp: 1,
            playtimeHours: 120,
            timestampCreated: 1700000000 + r * 100,
            votesUp: 50,
            votesFunny: 5,
            qualityScore: 10,
            sourceBucket: 'all',
            createdAt: now,
          })
          .run();
      }
    }
  }
  return ctx;
}

describe('Nickname Validation (3-5 chars max, XSS & Profanity filter)', () => {
  it('accepts valid 3-5 char nicknames including Turkish letters and allowed punctuation', () => {
    expect(validateNickname('Kral').valid).toBe(true);
    expect(validateNickname('Özgür').valid).toBe(true);
    expect(validateNickname('Ç.9_a').valid).toBe(true);
    expect(validateNickname('  Pro  ')).toEqual({ valid: true, nickname: 'Pro' });
  });

  it('rejects nicknames shorter than 3 chars, longer than 5 chars, HTML/XSS, spaces, or profanity', () => {
    expect(validateNickname('ab').valid).toBe(false);
    expect(validateNickname('abcdef').valid).toBe(false);
    expect(validateNickname('<b>a').valid).toBe(false);
    expect(validateNickname('a b c').valid).toBe(false);
    expect(validateNickname('fuck').valid).toBe(false);
    expect(validateNickname('AMK').valid).toBe(false);
    expect(validateNickname('siker').valid).toBe(false);
  });

  it('encodes Redis leaderboard score so higher streak wins and earlier timestamp breaks ties', () => {
    const a = encodeLeaderboardScore(5, 1_700_000_000_000);
    const b = encodeLeaderboardScore(5, 1_700_000_060_000);
    const c = encodeLeaderboardScore(6, 1_700_009_999_000);
    expect(a).toBeGreaterThan(b);
    expect(c).toBeGreaterThan(a);
    expect(Math.floor(a)).toBe(5);
    expect(Math.floor(c)).toBe(6);
  });
});

describe('Server-Authoritative Endless Anti-Cheat & Leaderboard API', () => {
  let ctx: ReturnType<typeof seedDb>;

  beforeEach(() => {
    ctx = seedDb();
  });

  it('gives no free clues and no free guesses to parallel requests in Endless', async () => {
    const { app } = await buildApp({ dbContext: ctx, serveStatic: false });
    const headers = { 'x-session-id': 'parallel_session_01' };
    const round = (await app.inject({ method: 'GET', url: '/api/endless?lang=en', headers })).json();
    const roundToken = round.roundToken as string;
    const clues = async () =>
      (
        await app.inject({ method: 'POST', url: '/api/clues', headers, payload: { roundToken, upToClue: 4 } })
      ).json().clues.length;

    expect(await clues()).toBe(0);
    const image = await app.inject({ method: 'GET', url: `/api/clue-image/${roundToken}` });
    expect(image.statusCode).toBe(403);

    const answers = await Promise.all(
      Array.from({ length: 8 }, () =>
        app.inject({ method: 'POST', url: '/api/guess', headers, payload: { roundToken, skip: true, attemptNumber: 1 } })
      )
    );
    const ok = answers.filter((a) => a.statusCode === 200).map((a) => a.json());
    expect(ok.map((a) => a.attemptNumber)).toEqual([1, 2, 3, 4, 5]);
    expect(ok.at(-1).status).toBe('lost');
    expect(answers.filter((a) => a.statusCode === 409)).toHaveLength(3);
  });

  it('locks active Endless round against F5 rerolling, tracks server streaks, and blocks replay', async () => {
    const { app } = await buildApp({ dbContext: ctx, serveStatic: false });
    const sid = 'session-anti-reroll-0001';

    // 1. Deal initial Endless round
    const r1 = await app.inject({
      method: 'GET',
      url: '/api/endless?lang=en',
      headers: { 'x-session-id': sid },
    });
    expect(r1.statusCode).toBe(200);
    const d1 = r1.json();
    expect(d1.restored).toBe(false);
    expect(d1.attempts).toBe(0);
    expect(d1.endlessStreak).toEqual({ current: 0, best: 0 });

    // 2. Make 1 wrong guess (skip) -> Clue 1 unlocked
    const skipRes = await app.inject({
      method: 'POST',
      url: '/api/guess',
      headers: { 'x-session-id': sid },
      payload: { roundToken: d1.roundToken, skip: true, attemptNumber: 1 },
    });
    expect(skipRes.statusCode).toBe(200);
    expect(skipRes.json().status).toBe('continue');

    // 3. Re-calling GET /api/endless (F5 refresh) MUST return the EXACT same unfinished round + 1 attempt + Clue 1
    const r1Again = await app.inject({
      method: 'GET',
      url: '/api/endless?lang=en',
      headers: { 'x-session-id': sid },
    });
    expect(r1Again.statusCode).toBe(200);
    const d1Again = r1Again.json();
    expect(d1Again.restored).toBe(true);
    expect(d1Again.roundToken).toBe(d1.roundToken);
    expect(d1Again.attempts).toBe(1);
    expect(d1Again.wrongGuesses).toHaveLength(1);
    expect(d1Again.clues).toHaveLength(1);

    // 4. Win the round -> currentStreak=1, bestStreak=1
    const payload1 = decryptRoundToken(d1.roundToken)!;
    const win1 = await app.inject({
      method: 'POST',
      url: '/api/guess',
      headers: { 'x-session-id': sid },
      payload: { roundToken: d1.roundToken, guessedAppId: payload1.appid, attemptNumber: 99 },
    });
    expect(win1.statusCode).toBe(200);
    expect(win1.json().status).toBe('won');
    expect(win1.json().attemptNumber).toBe(2); // server-authoritative attempt count
    expect(win1.json().endlessStreak).toEqual({ current: 1, best: 1 });

    // 5. Replaying same finished roundToken MUST be rejected (HTTP 409)
    const replay = await app.inject({
      method: 'POST',
      url: '/api/guess',
      headers: { 'x-session-id': sid },
      payload: { roundToken: d1.roundToken, guessedAppId: payload1.appid, attemptNumber: 1 },
    });
    expect(replay.statusCode).toBe(409);

    // 6. Deal round 2 -> lose all 5 attempts -> currentStreak resets to 0, bestStreak stays 1
    const r2 = await app.inject({
      method: 'GET',
      url: '/api/endless?lang=en',
      headers: { 'x-session-id': sid },
    });
    expect(r2.json().restored).toBe(false);
    const tok2 = r2.json().roundToken;

    let lastLoss: any;
    for (let step = 1; step <= 5; step++) {
      const g = await app.inject({
        method: 'POST',
        url: '/api/guess',
        headers: { 'x-session-id': sid },
        payload: { roundToken: tok2, skip: true, attemptNumber: step },
      });
      lastLoss = g.json();
    }
    expect(lastLoss.status).toBe('lost');
    expect(lastLoss.endlessStreak).toEqual({ current: 0, best: 1 });

    // 7. Setting nickname publishes verified bestStreak=1 (ignores any client-spoofed score)
    const nickRes = await app.inject({
      method: 'POST',
      url: '/api/leaderboard/nickname',
      headers: { 'x-session-id': sid },
      payload: { nickname: 'Özgür', bestStreak: 999, streak: 999, scope: 'all', activeLang: 'en' },
    });
    expect(nickRes.statusCode).toBe(200);
    const nickJson = nickRes.json();
    expect(nickJson.nickname).toBe('Özgür');
    expect(nickJson.leaderboard.entries).toHaveLength(1);
    expect(nickJson.leaderboard.entries[0].streak).toBe(1); // NEVER 999
    expect(nickJson.leaderboard.me.rank).toBe(1);

    await app.close();
  });

  it('sorts Top 10 leaderboard with tie-breaking and reports accurate me.rank outside Top 10', async () => {
    const store = new SqliteLeaderboardStore(ctx.db);

    // Seed 12 players with various streaks and timestamps
    for (let i = 1; i <= 12; i++) {
      const sid = `player-session-${String(i).padStart(4, '0')}`;
      await store.recordVerifiedBestStreak(sid, i % 2 === 0 ? 'tr' : 'en', i === 12 ? 1 : 13 - i, 1_700_000_000_000 + i * 1000);
      await store.setNickname(sid, `P${String(i).padStart(2, '0')}`);
    }

    const { app } = await buildApp({ dbContext: ctx, serveStatic: false, leaderboardStore: store });

    const res = await app.inject({
      method: 'GET',
      url: '/api/leaderboard?lang=all&activeLang=en',
      headers: { 'x-session-id': 'player-session-0012' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.entries).toHaveLength(10);
    expect(body.entries[0].nickname).toBe('P01');
    expect(body.entries[0].streak).toBe(12);
    expect(body.entries[9].rank).toBe(10);
    // Player 12 has streak 1 (same as P12/P11 -> ranked 12th, outside Top 10)
    expect(body.me.nickname).toBe('P12');
    expect(body.me.rank).toBe(12);

    await app.close();
  });
});
