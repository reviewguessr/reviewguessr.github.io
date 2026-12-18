import { eq, and } from 'drizzle-orm';
import type { AppDb } from '../db/index.js';
import { games, reviews } from '../db/schema.js';
import { CURATED_GAMES, type CuratedGame } from '../data/curatedGames.js';
import { generateSmartAliases } from './discoveryService.js';
import { fetchSteamAppDetails, fetchSteamReviewsPage, type SteamReviewItem } from '../lib/steamClient.js';
import { evaluateReview, type SupportedLang } from '../lib/reviewFilter.js';
import { redactReviewText, getRedactionRatio } from '../lib/redactor.js';
import { normalizeForDedup, isNearDuplicate } from '../lib/deduplicator.js';

export interface SeedOptions {
  /** Number of games to seed reviews/details for (default: all) */
  limit?: number;
  /** Starting index into CURATED_GAMES */
  offset?: number;
  /** Languages to fetch (default: ['en', 'tr']) */
  languages?: SupportedLang[];
  /** Target vetted reviews per game per language (25-40) */
  targetPerLang?: number;
  /** Max pages for filter=all */
  maxPagesAll?: number;
  /** Max pages for day_range=30 */
  maxPagesRecent?: number;
  /** If true, only fetch day_range=30 fresh viral reviews + refresh prices */
  recentOnly?: boolean;
  /** Skip games already seeded in DB unless recentOnly */
  skipSeeded?: boolean;
  /** Progress callback */
  onLog?: (msg: string) => void;
}

/**
 * Ensures all 200+ curated games exist in SQLite so autocomplete search works immediately.
 */
export function syncCuratedGamesCatalog(db: AppDb): number {
  const now = new Date().toISOString();
  let insertedOrUpdated = 0;

  for (const g of CURATED_GAMES) {
    const existing = db.select().from(games).where(eq(games.appid, g.appid)).get();
    const defaultHeader = `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${g.appid}/header.jpg`;

    if (!existing) {
      db.insert(games)
        .values({
          appid: g.appid,
          name: g.name,
          aliasesJson: JSON.stringify(generateSmartAliases(g.name, g.aliases)),
          extraRedactTermsJson: JSON.stringify(g.extraRedactTerms),
          releaseYear: g.fallbackYear ?? null,
          genresJson: JSON.stringify(g.fallbackGenres ?? []),
          headerImage: defaultHeader,
          updatedAt: now,
        })
        .run();
      insertedOrUpdated++;
    } else {
      // Keep curated aliases and extraRedactTerms synced
      db.update(games)
        .set({
          aliasesJson: JSON.stringify(generateSmartAliases(g.name, g.aliases)),
          extraRedactTermsJson: JSON.stringify(g.extraRedactTerms),
        })
        .where(eq(games.appid, g.appid))
        .run();
    }
  }

  return insertedOrUpdated;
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
  sourceBucket: 'alltime' | 'recent30';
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

    let addedOnPage = 0;
    for (const item of res.reviews) {
      if (!seenIds.has(item.recommendationid)) {
        seenIds.add(item.recommendationid);
        collected.push(item);
        addedOnPage++;
      }
    }

    if (!res.cursor || res.cursor === cursor || addedOnPage === 0) break;
    cursor = res.cursor;
  }

  return collected;
}

/**
 * Seeds or refreshes real Steam appdetails and EN/TR reviews into SQLite.
 */
export async function runSteamSeeder(db: AppDb, opts: SeedOptions = {}): Promise<{
  gamesProcessed: number;
  reviewsInserted: number;
}> {
  const log = opts.onLog ?? ((msg: string) => console.log(msg));
  const languages: SupportedLang[] = opts.languages ?? ['en', 'tr'];
  const targetPerLang = opts.targetPerLang ?? 32;
  const maxPagesAll = opts.maxPagesAll ?? 3;
  const maxPagesRecent = opts.maxPagesRecent ?? 2;
  const recentOnly = opts.recentOnly ?? false;
  const skipSeeded = opts.skipSeeded ?? false;

  syncCuratedGamesCatalog(db);

  const offset = opts.offset ?? 0;
  const slice: CuratedGame[] =
    typeof opts.limit === 'number'
      ? CURATED_GAMES.slice(offset, offset + opts.limit)
      : CURATED_GAMES.slice(offset);

  // Preload short normalized reviews globally per language for cross-game meme-clone dedup
  const globalShortByLang: Record<SupportedLang, string[]> = { en: [], tr: [] };
  for (const lang of languages) {
    const rows = db
      .select({ normalizedText: reviews.normalizedText })
      .from(reviews)
      .where(eq(reviews.language, lang))
      .all();
    for (const r of rows) {
      if (r.normalizedText.length <= 120) {
        globalShortByLang[lang].push(r.normalizedText);
      }
    }
  }

  let gamesProcessed = 0;
  let totalInserted = 0;

  for (let i = 0; i < slice.length; i++) {
    const curated = slice[i];
    const existingGame = db.select().from(games).where(eq(games.appid, curated.appid)).get();

    if (skipSeeded && !recentOnly && existingGame?.seededAt) {
      log(`[${i + 1}/${slice.length}] Skipping already seeded ${curated.name} (${curated.appid})`);
      continue;
    }

    log(`[${i + 1}/${slice.length}] Fetching Steam data for ${curated.name} (${curated.appid})...`);

    // 1. Fetch official appdetails (metadata, screenshot, price/discount)
    const details = await fetchSteamAppDetails(curated.appid);
    const now = new Date().toISOString();

    if (details) {
      db.update(games)
        .set({
          releaseYear: details.releaseYear ?? curated.fallbackYear ?? null,
          genresJson: JSON.stringify(
            details.genres.length > 0 ? details.genres : (curated.fallbackGenres ?? [])
          ),
          headerImage:
            details.headerImage ??
            `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${curated.appid}/header.jpg`,
          screenshotUrl: details.screenshotUrl,
          priceFormatted: details.priceFormatted,
          discountPercent: details.discountPercent,
          isFree: details.isFree ? 1 : 0,
          updatedAt: now,
        })
        .where(eq(games.appid, curated.appid))
        .run();
    }

    // 2. Fetch reviews per language across filter=all + day_range=30
    let gameInserted = 0;
    for (const lang of languages) {
      const existingGameReviews = db
        .select({
          steamReviewId: reviews.steamReviewId,
          normalizedText: reviews.normalizedText,
        })
        .from(reviews)
        .where(and(eq(reviews.appid, curated.appid), eq(reviews.language, lang)))
        .all();

      const existingIds = new Set(existingGameReviews.map((r) => r.steamReviewId));
      const existingNorms = existingGameReviews.map((r) => r.normalizedText);

      const rawBuckets: Array<{ items: SteamReviewItem[]; bucket: 'alltime' | 'recent30' }> = [];

      if (!recentOnly) {
        const allTime = await fetchPaginatedReviews(curated.appid, lang, maxPagesAll);
        rawBuckets.push({ items: allTime, bucket: 'alltime' });
      }
      const recent = await fetchPaginatedReviews(curated.appid, lang, maxPagesRecent, 30);
      rawBuckets.push({ items: recent, bucket: 'recent30' });

      const candidates: CandidateReview[] = [];
      const seenBatchIds = new Set<string>();

      for (const { items, bucket } of rawBuckets) {
        for (const item of items) {
          if (existingIds.has(item.recommendationid) || seenBatchIds.has(item.recommendationid)) {
            continue;
          }
          seenBatchIds.add(item.recommendationid);

          const evalRes = evaluateReview({
            text: item.review,
            language: lang,
            votesUp: item.votes_up ?? 0,
            votesFunny: item.votes_funny ?? 0,
          });
          if (!evalRes.accepted) continue;

          const segments = redactReviewText(evalRes.cleanedText, {
            name: curated.name,
            aliases: curated.aliases,
            extraRedactTerms: curated.extraRedactTerms,
          });

          // Skip reviews that are mostly redacted (>55% blackout bars)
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

      // Sort by qualityScore descending so we keep the highest-craft unique reviews
      candidates.sort((a, b) => b.qualityScore - a.qualityScore);

      const maxToInsert = recentOnly
        ? 12
        : Math.max(0, targetPerLang - existingGameReviews.length);

      let insertedForLang = 0;
      for (const cand of candidates) {
        if (insertedForLang >= maxToInsert) break;

        // Near-duplicate check against existing reviews for the same game
        if (isNearDuplicate(cand.normalizedText, existingNorms)) {
          continue;
        }
        // Global near-duplicate check for short reviews (<= 120 normalized chars)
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
              appid: curated.appid,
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
              createdAt: now,
            })
            .run();

          existingNorms.push(cand.normalizedText);
          if (cand.normalizedText.length <= 120) {
            globalShortByLang[lang].push(cand.normalizedText);
          }
          insertedForLang++;
          gameInserted++;
          totalInserted++;
        } catch {
          // Ignore unique constraint race
        }
      }

      log(`   -> ${lang.toUpperCase()}: +${insertedForLang} vetted reviews (total: ${existingGameReviews.length + insertedForLang})`);
    }

    if (!recentOnly) {
      db.update(games)
        .set({ seededAt: now, updatedAt: now })
        .where(eq(games.appid, curated.appid))
        .run();
    }

    gamesProcessed++;
    if (gameInserted === 0) {
      log(`   (no new reviews inserted for ${curated.name})`);
    }
  }

  return { gamesProcessed, reviewsInserted: totalInserted };
}
