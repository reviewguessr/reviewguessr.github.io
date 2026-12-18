import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { config } from './config.js';
import { bootstrapDatabase } from './db/bootstrapDb.js';
import { getDatabase, type DbContext } from './db/index.js';
import { GameService } from './services/gameService.js';
import type { LeaderboardStore } from './services/leaderboardStore.js';
import { syncCuratedGamesCatalog } from './services/seederService.js';
import { runDailySync } from './services/dailySyncService.js';
import { registerApiRoutes } from './routes/api.js';

export async function buildApp(options?: {
  dbContext?: DbContext;
  screenshotCacheDir?: string;
  serveStatic?: boolean;
  corsOrigins?: string[];
  leaderboardStore?: LeaderboardStore;
}): Promise<{ app: FastifyInstance; gameService: GameService }> {
  const dbCtx = options?.dbContext ?? getDatabase();
  syncCuratedGamesCatalog(dbCtx.db);

  const allowedOrigins = new Set(
    (options?.corsOrigins ?? config.corsOrigins).map((o) => o.replace(/\/+$/, ''))
  );

  const app = Fastify({ logger: false, routerOptions: { maxParamLength: 512 } });
  await app.register(cookie);
  await app.register(cors, {
    origin: (origin, cb) => {
      // Allow non-browser / same-origin requests without Origin header
      if (!origin) {
        cb(null, true);
        return;
      }
      const normalized = origin.replace(/\/+$/, '');
      if (allowedOrigins.has('*') || allowedOrigins.has(normalized)) {
        cb(null, true);
      } else {
        cb(null, false);
      }
    },
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-Session-Id'],
    credentials: true,
  });

  const gameService = new GameService(dbCtx.db, options?.leaderboardStore);
  registerApiRoutes(app, gameService, options?.screenshotCacheDir);

  const shouldServeStatic = options?.serveStatic ?? fs.existsSync(config.clientDistDir);
  if (shouldServeStatic && fs.existsSync(config.clientDistDir)) {
    await app.register(fastifyStatic, {
      root: config.clientDistDir,
      prefix: '/',
    });

    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/') || req.url === '/health') {
        return reply.status(404).send({ error: 'Not found' });
      }
      return reply.sendFile('index.html');
    });
  }

  return { app, gameService };
}

/**
 * In-process daily sync scheduler (enabled locally by default, disabled on Render where GitHub Actions handles it).
 */
function startDailySyncScheduler(dbCtx: DbContext, gameService: GameService): void {
  let lastRunIsoDate = '';
  const CHECK_INTERVAL_MS = 30 * 60 * 1000;

  const timer = setInterval(async () => {
    const now = new Date();
    const utcHour = now.getUTCHours();
    const todayIso = now.toISOString().slice(0, 10);

    if (utcHour === 3 && lastRunIsoDate !== todayIso) {
      lastRunIsoDate = todayIso;
      console.log(`[Daily Sync Scheduler] Starting daily Top 1,000 sync (${todayIso})...`);
      try {
        await runDailySync(dbCtx.db, {
          fastDiscovery: false,
          rotatingBatchSize: 60,
        });
        gameService.invalidateSearchCache();
      } catch (err) {
        console.error('[Daily Sync Scheduler] Failed:', err);
      }
    }
  }, CHECK_INTERVAL_MS);

  timer.unref();
}

const isDirectRun =
  process.argv[1] &&
  (path.resolve(process.argv[1]) ===
    path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')) ||
    process.argv[1].endsWith('index.ts') ||
    process.argv[1].endsWith('index.js'));

if (isDirectRun) {
  await bootstrapDatabase();
  const dbCtx = getDatabase();
  const { app, gameService } = await buildApp({ dbContext: dbCtx });

  if (config.enableDailySync) {
    startDailySyncScheduler(dbCtx, gameService);
  }

  await app.listen({ port: config.port, host: config.host });
  console.log(`ReviewGuessr server listening at http://${config.host}:${config.port}`);
}
