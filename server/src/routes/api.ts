import crypto from 'node:crypto';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import type { GameService } from '../services/gameService.js';
import type { LeaderboardScope } from '../services/leaderboardStore.js';
import { decryptRoundToken } from '../lib/roundToken.js';
import { getBlurredClueImage } from '../services/imageService.js';
import type { SupportedLang } from '../lib/reviewFilter.js';
import { InMemoryRateLimiter } from '../lib/rateLimit.js';

const SESSION_COOKIE_NAME = 'rg_sid';

function parseLang(raw: unknown): SupportedLang {
  return raw === 'tr' ? 'tr' : 'en';
}

function parseLeaderboardScope(raw: unknown): LeaderboardScope {
  if (raw === 'tr' || raw === 'en' || raw === 'all') return raw;
  return 'all';
}

function getOrCreateSessionId(req: FastifyRequest, reply: FastifyReply): string {
  // Prioritize X-Session-Id header over cookies (cross-origin cookies are blocked between github.io & onrender.com)
  const fromHeader =
    typeof req.headers['x-session-id'] === 'string' ? req.headers['x-session-id'].trim() : '';
  const fromCookie = req.cookies?.[SESSION_COOKIE_NAME];

  let sid = fromHeader || fromCookie || '';
  if (!sid || !/^[a-zA-Z0-9_-]{12,64}$/.test(sid)) {
    sid = crypto.randomUUID();
  }

  if (!fromHeader && fromCookie !== sid) {
    reply.setCookie(SESSION_COOKIE_NAME, sid, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 60 * 60 * 24 * 365,
    });
  }

  return sid;
}

export function registerApiRoutes(
  app: FastifyInstance,
  gameService: GameService,
  screenshotCacheDir?: string
): void {
  const guessLimiter = new InMemoryRateLimiter(45, 60_000);
  const nicknameLimiter = new InMemoryRateLimiter(10, 60_000);
  const deleteLimiter = new InMemoryRateLimiter(10, 60_000);

  const healthHandler = async () => {
    const stats = gameService.getHealthStats();
    return {
      status: 'ok',
      leaderboardBackend: gameService.leaderboardBackend,
      ...stats,
    };
  };

  app.get('/health', healthHandler);
  app.get('/api/health', healthHandler);

  app.get('/api/daily', async (req, reply) => {
    const query = req.query as { lang?: string };
    const lang = parseLang(query.lang);
    const sid = getOrCreateSessionId(req, reply);
    const daily = await gameService.getOrCreateDailyChallenge(lang);

    if (daily.rounds.length === 0) {
      return reply.status(503).send({
        error: 'Database is not seeded yet. Run `npm run seed` to fetch Steam reviews.',
      });
    }

    return { ...daily, sessionId: sid };
  });

  app.get('/api/endless', async (req, reply) => {
    const query = req.query as { lang?: string };
    const lang = parseLang(query.lang);
    const sid = getOrCreateSessionId(req, reply);
    const round = await gameService.getNextEndlessRound(lang, sid);

    if (!round) {
      return reply.status(503).send({
        error: 'No reviews available for this language yet. Run `npm run seed`.',
      });
    }

    return round;
  });

  app.post('/api/guess', async (req, reply) => {
    const sid = getOrCreateSessionId(req, reply);
    const limit = guessLimiter.check(`${req.ip}:${sid}`);
    if (!limit.allowed) {
      return reply
        .status(429)
        .header('Retry-After', String(limit.retryAfterSec))
        .send({ error: 'Too many guesses. Slow down and try again.' });
    }

    const body = (req.body ?? {}) as {
      roundToken?: string;
      guessedAppId?: number;
      skip?: boolean;
      attemptNumber?: number;
    };

    if (!body.roundToken || typeof body.roundToken !== 'string') {
      return reply.status(400).send({ error: 'roundToken is required' });
    }

    const result = await gameService.submitGuess({
      roundToken: body.roundToken,
      guessedAppId: body.guessedAppId,
      skip: body.skip,
      attemptNumber: Number(body.attemptNumber ?? 1),
      sessionId: sid,
    });

    if ('error' in result) {
      return reply.status(result.statusCode).send({ error: result.error });
    }

    return result;
  });

  app.post('/api/clues', async (req, reply) => {
    const body = (req.body ?? {}) as { roundToken?: string; upToClue?: number };
    if (!body.roundToken || typeof body.roundToken !== 'string') {
      return reply.status(400).send({ error: 'roundToken is required' });
    }
    const clues = await gameService.getCluesUpTo(body.roundToken, Number(body.upToClue ?? 0));
    if (!clues) {
      return reply.status(400).send({ error: 'Invalid roundToken' });
    }
    return { clues };
  });

  app.get('/api/clue-image/:roundToken', async (req, reply) => {
    const params = req.params as { roundToken: string };
    const payload = decryptRoundToken(params.roundToken);
    if (!payload) {
      return reply.status(400).send({ error: 'Invalid round token' });
    }

    if ((await gameService.unlockedClueCount(payload, params.roundToken)) < 3) {
      return reply.status(403).send({ error: 'This clue is not unlocked yet' });
    }

    const game = gameService.getGameByAppId(payload.appid);
    if (!game) {
      return reply.status(404).send({ error: 'Image not found' });
    }

    const imgBuf = await getBlurredClueImage(
      game.appid,
      game.screenshotUrl,
      game.headerImage,
      screenshotCacheDir
    );
    if (!imgBuf) {
      return reply.status(404).send({ error: 'Clue image unavailable' });
    }

    return reply
      .header('Content-Type', 'image/jpeg')
      .header('Cache-Control', 'private, max-age=3600')
      .send(imgBuf);
  });

  app.get('/api/games/search', async (req) => {
    const query = req.query as { q?: string; exclude?: string; limit?: string };
    const q = (query.q ?? '').trim();
    const exclude = (query.exclude ?? '')
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n > 0);
    const limit = Math.max(1, Math.min(15, Number(query.limit ?? 8) || 8));

    const results = gameService.searchCatalog(q, exclude, limit);
    return { results };
  });

  app.get('/api/leaderboard', async (req, reply) => {
    const sid = getOrCreateSessionId(req, reply);
    const query = req.query as { lang?: string; activeLang?: string };
    const scope = parseLeaderboardScope(query.lang);
    const activeLang: SupportedLang =
      query.activeLang === 'tr' || query.activeLang === 'en'
        ? query.activeLang
        : scope === 'tr'
          ? 'tr'
          : 'en';

    const snapshot = await gameService.getLeaderboard(scope, sid, activeLang);
    return { ...snapshot, sessionId: sid };
  });

  app.post('/api/leaderboard/nickname', async (req, reply) => {
    const sid = getOrCreateSessionId(req, reply);
    const limit = nicknameLimiter.check(`${req.ip}:${sid}`);
    if (!limit.allowed) {
      return reply
        .status(429)
        .header('Retry-After', String(limit.retryAfterSec))
        .send({ error: 'Too many nickname updates. Please wait a minute.' });
    }

    // Strictly extract ONLY nickname (never accept score/streak from client!)
    const body = (req.body ?? {}) as {
      nickname?: unknown;
      scope?: string;
      activeLang?: string;
    };

    const scope = parseLeaderboardScope(body.scope);
    const activeLang = parseLang(body.activeLang);

    const res = await gameService.setPlayerNickname(sid, body.nickname, scope, activeLang);
    if ('error' in res) {
      return reply.status(res.statusCode).send({ error: res.error });
    }

    return res;
  });

  app.post('/api/report', async (req, reply) => {
    const sid = getOrCreateSessionId(req, reply);
    const body = (req.body ?? {}) as {
      roundToken?: string;
      reason?: string;
    };

    const res = await gameService.reportBadReview({
      roundToken: typeof body.roundToken === 'string' ? body.roundToken : undefined,
      reason: typeof body.reason === 'string' ? body.reason : undefined,
      sessionId: sid,
    });

    if (!res.ok) {
      return reply.status(400).send({ error: 'Unable to report review' });
    }
    return {
      ok: true,
      alreadyReported: res.alreadyReported,
      uniqueReportCount: res.uniqueReportCount,
      disabled: res.disabled,
    };
  });

  app.post('/api/privacy/delete-my-data', async (req, reply) => {
    const sid = getOrCreateSessionId(req, reply);
    const limit = deleteLimiter.check(`${req.ip}:${sid}`);
    if (!limit.allowed) {
      return reply
        .status(429)
        .header('Retry-After', String(limit.retryAfterSec))
        .send({ error: 'Too many requests. Please wait a minute.' });
    }

    await gameService.deleteAllSessionData(sid);
    reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    return { ok: true };
  });
}
