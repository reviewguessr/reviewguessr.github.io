import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { AppDb } from '../db/index.js';
import { dailyChallenges, games, reviews, syncMeta, type GameRow } from '../db/schema.js';
import { curateReviews } from './curatorService.js';
import { GameService, DAILY_ROUNDS_COUNT, getUtcDateString } from './gameService.js';
import {
  fetchSteamAppDetails,
  fetchSteamReviewsPage,
  type SteamReviewItem,
} from '../lib/steamClient.js';
import { evaluateReview, type SupportedLang } from '../lib/reviewFilter.js';
import { redactReviewText, getRedactionRatio } from '../lib/redactor.js';
import { normalizeForDedup, isNearDuplicate } from '../lib/deduplicator.js';
import {
  generateAutoRedactTerms,
  generateSmartAliases,
  runTop1000Discovery,
} from './discoveryService.js';

/**
 * Raise this when a fix makes it worth fetching every game's all-time reviews again. The next syncs
 * then work through all games, most popular first, `maxNewGames` per run.
 * 2: all-time fetch used to return only the last 30 days, and nothing at all for free games.
 */
const SEED_VERSION = '2';

/** Queues every game for a fresh all-time fetch, once per SEED_VERSION. Stored reviews stay. */
export function queueReseedIfOutdated(db: AppDb): number {
  const done = db.select().from(syncMeta).where(eq(syncMeta.key, 'seed_version')).get();
  if (done?.value === SEED_VERSION) return 0;
  const queued = db
    .update(games)
    .set({ lastSeededAt: null })
    .where(sql`${games.lastSeededAt} IS NOT NULL`)
    .run().changes;
  const updatedAt = Date.now();
  db.insert(syncMeta)
    .values({ key: 'seed_version', value: SEED_VERSION, updatedAt })
    .onConflictDoUpdate({ target: syncMeta.key, set: { value: SEED_VERSION, updatedAt } })
    .run();
  return queued;
}

function parseJsonArray(json: string | null | undefined): string[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

async function fetchPaginatedReviews(
  appid: number,
  lang: SupportedLang,
  maxPages: number,
  dayRange?: number
): Promise<SteamReviewItem[]> {
  const steamLang = lang === 'tr' ? 'turkish' : 'english';
  const collected: SteamReviewItem[] = [];
  const seenIds = new Set<string>();
  let cursor: string | undefined = '*';

  for (let page = 0; page < maxPages; page++) {
    const res = await fetchSteamReviewsPage({
      appid,
      language: steamLang,
      cursor,
      dayRange,
      numPerPage: 100,
    });
    if (!res || res.reviews.length === 0) break;

    let added = 0;
    for (const item of res.reviews) {
      if (!seenIds.has(item.recommendationid)) {
        seenIds.add(item.recommendationid);
        collected.push(item);
        added++;
      }
    }
    if (!res.cursor || res.cursor === cursor || added === 0) break;
    cursor = res.cursor;
  }

  return collected;
}

interface CandidateReview {
  steamReviewId: string;
  cleanedText: string;
  normalizedText: string;
  redactedSegmentsJson: string;
  votedUp: number;
  playtimeHours: number;
  timestampCreated: number;
  votesUp: number;
  votesFunny: number;
  qualityScore: number;
  sourceBucket: 'alltime' | 'recent30' | 'recent14';
}

export interface SeedGameResult {
  appid: number;
  name: string;
  insertedEn: number;
  insertedTr: number;
  skippedNonGame: boolean;
}

/**
 * Fetches appdetails + EN & TR reviews for a single game, enriches developer redact terms,
 * filters/redacts/deduplicates, and persists to SQLite.
 */
export async function seedSingleGame(
  db: AppDb,
  game: GameRow,
  globalShortByLang: Record<SupportedLang, string[]>,
  opts: {
    targetPerLang?: number;
    maxPagesAll?: number;
    maxPagesRecent?: number;
    recentOnlyDayRange?: number;
  } = {}
): Promise<SeedGameResult> {
  const targetPerLang = opts.targetPerLang ?? 28;
  const maxPagesAll = opts.maxPagesAll ?? 2;
  const maxPagesRecent = opts.maxPagesRecent ?? 1;
  const recentOnlyDayRange = opts.recentOnlyDayRange;

  const nowIso = new Date().toISOString();
  const nowMs = Date.now();

  let aliases = parseJsonArray(game.aliasesJson);
  let extraRedact = parseJsonArray(game.extraRedactTermsJson);

  // Fetch appdetails (1 req/sec rate limited) + EN/TR reviews concurrently!
  const fetchLangReviews = async (lang: SupportedLang) => {
    const buckets: Array<{ items: SteamReviewItem[]; bucket: 'alltime' | 'recent30' | 'recent14' }> =
      [];
    if (recentOnlyDayRange) {
      const recent = await fetchPaginatedReviews(
        game.appid,
        lang,
        maxPagesRecent,
        recentOnlyDayRange
      );
      buckets.push({ items: recent, bucket: 'recent14' });
    } else {
      const [allTime, recent] = await Promise.all([
        fetchPaginatedReviews(game.appid, lang, maxPagesAll),
        fetchPaginatedReviews(game.appid, lang, maxPagesRecent, 30),
      ]);
      buckets.push({ items: allTime, bucket: 'alltime' });
      buckets.push({ items: recent, bucket: 'recent30' });
    }
    return buckets;
  };

  const [details, enBuckets, trBuckets] = await Promise.all([
    fetchSteamAppDetails(game.appid),
    fetchLangReviews('en'),
    fetchLangReviews('tr'),
  ]);

  // Steam did not answer at all (throttled or down): leave the game queued instead of marking it done
  const fetchedAny = [...enBuckets, ...trBuckets].some((b) => b.items.length > 0);
  if (!details && !fetchedAny) {
    return {
      appid: game.appid,
      name: game.name,
      insertedEn: 0,
      insertedTr: 0,
      skippedNonGame: false,
    };
  }

  // Exclude DLCs, soundtracks, demos, tools, servers, adult-only games if detected by Steam appdetails
  if (details && (details.type !== 'game' || details.isAdultOnly)) {
    db.update(games)
      .set({
        inTop1000: 0,
        popularityRank: null,
        lastSeededAt: nowMs,
        updatedAt: nowIso,
      })
      .where(eq(games.appid, game.appid))
      .run();
    return {
      appid: game.appid,
      name: game.name,
      insertedEn: 0,
      insertedTr: 0,
      skippedNonGame: true,
    };
  }

  // Enrich aliases + developer-aware extraRedactTerms from live appdetails
  if (details) {
    aliases = generateSmartAliases(game.name, aliases);
    extraRedact = generateAutoRedactTerms(game.name, details.developers, extraRedact);

    db.update(games)
      .set({
        aliasesJson: JSON.stringify(aliases),
        extraRedactTermsJson: JSON.stringify(extraRedact),
        releaseYear: details.releaseYear ?? game.releaseYear,
        genresJson:
          details.genres.length > 0 ? JSON.stringify(details.genres) : game.genresJson,
        headerImage:
          details.headerImage ??
          game.headerImage ??
          `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${game.appid}/header.jpg`,
        screenshotUrl: details.screenshotUrl ?? game.screenshotUrl,
        priceFormatted: details.priceFormatted ?? game.priceFormatted,
        discountPercent: details.discountPercent,
        isFree: details.isFree ? 1 : 0,
        updatedAt: nowIso,
      })
      .where(eq(games.appid, game.appid))
      .run();
  }

  const processLang = (
    lang: SupportedLang,
    buckets: Array<{ items: SteamReviewItem[]; bucket: 'alltime' | 'recent30' | 'recent14' }>
  ): number => {
    const existingRows = db
      .select({
        steamReviewId: reviews.steamReviewId,
        normalizedText: reviews.normalizedText,
        sourceBucket: reviews.sourceBucket,
      })
      .from(reviews)
      .where(and(eq(reviews.appid, game.appid), eq(reviews.language, lang)))
      .all();

    const existingIds = new Set(existingRows.map((r) => r.steamReviewId));
    const existingNorms = existingRows.map((r) => r.normalizedText);
    const seenBatch = new Set<string>();
    const candidates: CandidateReview[] = [];

    for (const { items, bucket } of buckets) {
      for (const item of items) {
        if (existingIds.has(item.recommendationid) || seenBatch.has(item.recommendationid)) {
          continue;
        }
        seenBatch.add(item.recommendationid);

        const evalRes = evaluateReview({
          text: item.review,
          language: lang,
          votesUp: item.votes_up ?? 0,
          votesFunny: item.votes_funny ?? 0,
        });
        if (!evalRes.accepted) continue;

        const segments = redactReviewText(evalRes.cleanedText, {
          name: game.name,
          aliases,
          extraRedactTerms: extraRedact,
        });
        if (getRedactionRatio(segments) > 0.55) continue;

        const normalizedText = normalizeForDedup(evalRes.cleanedText);
        if (normalizedText.length < 30) continue;

        const playtimeMins =
          item.author?.playtime_at_review ?? item.author?.playtime_forever ?? 0;

        candidates.push({
          steamReviewId: item.recommendationid,
          cleanedText: evalRes.cleanedText,
          normalizedText,
          redactedSegmentsJson: JSON.stringify(segments),
          votedUp: item.voted_up ? 1 : 0,
          playtimeHours: Math.max(0, Math.round(playtimeMins / 60)),
          timestampCreated: item.timestamp_created ?? Math.floor(Date.now() / 1000),
          votesUp: item.votes_up ?? 0,
          votesFunny: item.votes_funny ?? 0,
          qualityScore: evalRes.qualityScore,
          sourceBucket: bucket,
        });
      }
    }

    candidates.sort((a, b) => b.qualityScore - a.qualityScore);
    const maxToInsert = recentOnlyDayRange
      ? 10
      : Math.max(0, targetPerLang - existingRows.filter((r) => r.sourceBucket === 'alltime').length);

    let inserted = 0;
    for (const cand of candidates) {
      if (inserted >= maxToInsert) break;

      if (isNearDuplicate(cand.normalizedText, existingNorms)) continue;
      if (
        cand.normalizedText.length <= 120 &&
        isNearDuplicate(cand.normalizedText, globalShortByLang[lang])
      ) {
        continue;
      }

      try {
        db.insert(reviews)
          .values({
            steamReviewId: cand.steamReviewId,
            appid: game.appid,
            language: lang,
            rawText: cand.cleanedText,
            redactedSegmentsJson: cand.redactedSegmentsJson,
            normalizedText: cand.normalizedText,
            votedUp: cand.votedUp,
            playtimeHours: cand.playtimeHours,
            timestampCreated: cand.timestampCreated,
            votesUp: cand.votesUp,
            votesFunny: cand.votesFunny,
            qualityScore: cand.qualityScore,
            sourceBucket: cand.sourceBucket,
            createdAt: nowIso,
          })
          .run();

        existingNorms.push(cand.normalizedText);
        if (cand.normalizedText.length <= 120) {
          globalShortByLang[lang].push(cand.normalizedText);
        }
        inserted++;
      } catch {
        // Ignore unique race
      }
    }

    return inserted;
  };

  const insertedEn = processLang('en', enBuckets);
  const insertedTr = processLang('tr', trBuckets);

  if (recentOnlyDayRange) {
    db.update(games)
      .set({ lastReviewsRefreshedAt: nowMs, updatedAt: nowIso })
      .where(eq(games.appid, game.appid))
      .run();
  } else {
    db.update(games)
      .set({
        lastSeededAt: nowMs,
        lastReviewsRefreshedAt: nowMs,
        seededAt: nowIso,
        updatedAt: nowIso,
      })
      .where(eq(games.appid, game.appid))
      .run();
  }

  return {
    appid: game.appid,
    name: game.name,
    insertedEn,
    insertedTr,
    skippedNonGame: false,
  };
}

function loadGlobalShortReviews(db: AppDb): Record<SupportedLang, string[]> {
  const out: Record<SupportedLang, string[]> = { en: [], tr: [] };
  for (const lang of ['en', 'tr'] as const) {
    const rows = db
      .select({ normalizedText: reviews.normalizedText })
      .from(reviews)
      .where(eq(reviews.language, lang))
      .all();
    for (const r of rows) {
      if (r.normalizedText.length <= 120) out[lang].push(r.normalizedText);
    }
  }
  return out;
}

/**
 * Resumable Top 1,000 EN + TR review backfill for all unseeded games (`last_seeded_at IS NULL`).
 */
export async function runResumableBackfill(
  db: AppDb,
  opts: {
    limit?: number;
    targetPerLang?: number;
    maxPagesAll?: number;
    maxPagesRecent?: number;
    onLog?: (msg: string) => void;
  } = {}
): Promise<{ processed: number; insertedEn: number; insertedTr: number; skippedNonGames: number }> {
  const log = opts.onLog ?? ((m: string) => console.log(m));

  const unseeded = db
    .select()
    .from(games)
    .where(and(eq(games.inTop1000, 1), isNull(games.lastSeededAt)))
    .orderBy(asc(games.popularityRank), asc(games.appid))
    .all();

  const totalTop1000 = db
    .select({ appid: games.appid })
    .from(games)
    .where(eq(games.inTop1000, 1))
    .all().length;

  const alreadySeededCount = Math.max(0, totalTop1000 - unseeded.length);
  const batch = typeof opts.limit === 'number' ? unseeded.slice(0, opts.limit) : unseeded;

  if (batch.length === 0) {
    log(`[Backfill] All ${totalTop1000} Top 1,000 games are already seeded.`);
    return { processed: 0, insertedEn: 0, insertedTr: 0, skippedNonGames: 0 };
  }

  log(
    `[Backfill] Seeding ${batch.length} unseeded games (${alreadySeededCount}/${totalTop1000} already done)...`
  );
  const globalShort = loadGlobalShortReviews(db);

  let processed = 0;
  let totalEn = 0;
  let totalTr = 0;
  let skippedNonGames = 0;

  for (let i = 0; i < batch.length; i++) {
    const g = batch[i];
    const res = await seedSingleGame(db, g, globalShort, {
      targetPerLang: opts.targetPerLang ?? 28,
      maxPagesAll: opts.maxPagesAll ?? 2,
      maxPagesRecent: opts.maxPagesRecent ?? 1,
    });

    processed++;
    totalEn += res.insertedEn;
    totalTr += res.insertedTr;
    if (res.skippedNonGame) skippedNonGames++;

    const overallIdx = alreadySeededCount + i + 1;
    if (res.skippedNonGame) {
      log(`[${overallIdx}/${totalTop1000}] ${g.name} — excluded (non-game/adult)`);
    } else {
      log(
        `[${overallIdx}/${totalTop1000}] ${g.name} — +${res.insertedEn} EN, +${res.insertedTr} TR`
      );
    }
  }

  return { processed, insertedEn: totalEn, insertedTr: totalTr, skippedNonGames };
}

/**
 * Full daily self-updating sync cycle:
 * 1. Re-runs Top 1,000 discovery & updates popularity_rank / in_top_1000.
 * 2. Seeds all newly added / unseeded games (up to maxNewPerRun if specified).
 * 3. Refreshes recent trending reviews (day_range=14) + latest prices/discounts for a rotating batch of 60 existing games.
 * 4. Curates all stored reviews (language, spoilers, generic texts, redaction).
 * 5. Saves last_daily_sync_at in sync_meta.
 */
export async function runDailySync(
  db: AppDb,
  opts: {
    fastDiscovery?: boolean;
    maxNewGames?: number;
    rotatingBatchSize?: number;
    onLog?: (msg: string) => void;
  } = {}
): Promise<{
  discovery: Awaited<ReturnType<typeof runTop1000Discovery>>;
  backfill: { processed: number; insertedEn: number; insertedTr: number; skippedNonGames: number };
  refreshedCount: number;
  refreshedEn: number;
  refreshedTr: number;
}> {
  const log = opts.onLog ?? ((m: string) => console.log(m));
  const rotatingBatchSize = opts.rotatingBatchSize ?? 60;

  // 1. Discover Top 1,000
  const discovery = await runTop1000Discovery(db, {
    fastMode: opts.fastDiscovery,
    onLog: log,
  });

  const requeued = queueReseedIfOutdated(db);
  if (requeued > 0) log(`[Daily Sync] Re-fetching all-time reviews for ${requeued} games.`);

  // 2. Seed all newly added / unseeded games in Top 1,000
  const backfill = await runResumableBackfill(db, {
    limit: opts.maxNewGames,
    targetPerLang: 28,
    maxPagesAll: 3,
    maxPagesRecent: 1,
    onLog: log,
  });

  // 3. Rotating daily refresh of 60 existing seeded games (day_range=14 + prices)
  const existingToRefresh = db
    .select()
    .from(games)
    .where(and(eq(games.inTop1000, 1), sql`${games.lastSeededAt} IS NOT NULL`))
    .orderBy(sql`COALESCE(${games.lastReviewsRefreshedAt}, 0) ASC`, asc(games.popularityRank))
    .limit(rotatingBatchSize)
    .all();

  log(`[Daily Sync] Refreshing rotating batch of ${existingToRefresh.length} existing games (14-day trending + prices)...`);
  const globalShort = loadGlobalShortReviews(db);

  let refreshedCount = 0;
  let refreshedEn = 0;
  let refreshedTr = 0;

  for (let i = 0; i < existingToRefresh.length; i++) {
    const g = existingToRefresh[i];
    const res = await seedSingleGame(db, g, globalShort, {
      recentOnlyDayRange: 14,
      maxPagesRecent: 1,
    });
    refreshedCount++;
    refreshedEn += res.insertedEn;
    refreshedTr += res.insertedTr;
    log(
      `[Refresh ${i + 1}/${existingToRefresh.length}] ${g.name} — +${res.insertedEn} EN, +${res.insertedTr} TR`
    );
  }

  // 4. Re-filter, re-redact and re-rank every stored review with the current rules
  curateReviews(db, { onLog: log });

  // 5. Persist sync_meta timestamp
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  db.insert(syncMeta)
    .values({
      key: 'last_daily_sync_at',
      value: nowIso,
      updatedAt: nowMs,
    })
    .onConflictDoUpdate({
      target: syncMeta.key,
      set: { value: nowIso, updatedAt: nowMs },
    })
    .run();

  log(
    `[Daily Sync] Done. Top 1000: ${discovery.top1000Count}, newly seeded: ${backfill.processed}, refreshed: ${refreshedCount}.`
  );

  return {
    discovery,
    backfill,
    refreshedCount,
    refreshedEn,
    refreshedTr,
  };
}

/**
 * Adds `days` UTC calendar days to an ISO date string `YYYY-MM-DD`.
 */
export function addUtcDays(utcDateStr: string, days: number): string {
  const ms = Date.parse(`${utcDateStr}T00:00:00Z`) + days * 24 * 60 * 60 * 1000;
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Pre-generates any missing Daily Challenges for today and the next `daysAhead` UTC days (default 3)
 * in both `en` and `tr`, so `daily_challenges`, `used_in_daily_at`, and 30-day game cooldowns
 * ship baked inside the `latest-db` snapshot.
 * NEVER regenerates an existing date.
 */
export async function pregenerateUpcomingDailies(
  db: AppDb,
  opts: {
    baseUtcDate?: string;
    daysAhead?: number;
    gameService?: GameService;
    onLog?: (msg: string) => void;
  } = {}
): Promise<{ generated: Array<{ date: string; lang: SupportedLang }>; skipped: Array<{ date: string; lang: SupportedLang }> }> {
  const log = opts.onLog ?? ((m: string) => console.log(m));
  const baseDate = opts.baseUtcDate ?? getUtcDateString();
  const daysAhead = opts.daysAhead ?? 3;
  const gameService = opts.gameService ?? new GameService(db);

  const generated: Array<{ date: string; lang: SupportedLang }> = [];
  const skipped: Array<{ date: string; lang: SupportedLang }> = [];

  for (let offset = 0; offset <= daysAhead; offset++) {
    const dateStr = addUtcDays(baseDate, offset);
    for (const lang of ['en', 'tr'] as const) {
      const existing = db
        .select({ id: dailyChallenges.id })
        .from(dailyChallenges)
        .where(
          and(
            eq(dailyChallenges.challengeDate, dateStr),
            eq(dailyChallenges.language, lang)
          )
        )
        .all();

      if (existing.length >= DAILY_ROUNDS_COUNT) {
        skipped.push({ date: dateStr, lang });
        log(`[Pregen Daily] ${dateStr} (${lang.toUpperCase()}): already exists, preserved.`);
        continue;
      }

      const res = await gameService.getOrCreateDailyChallenge(lang, dateStr);
      if (res.rounds.length > 0) {
        generated.push({ date: dateStr, lang });
        log(
          `[Pregen Daily] ${dateStr} (${lang.toUpperCase()}) #${res.challengeNumber}: generated ${res.rounds.length} rounds.`
        );
      }
    }
  }

  return { generated, skipped };
}
