import { eq } from 'drizzle-orm';
import type { AppDb } from '../db/index.js';
import { games } from '../db/schema.js';
import type { SupportedLang } from '../lib/reviewFilter.js';

/** How well-known a Daily game has to be, as a rank among the Top 1,000 (1 = best known) */
export const DAILY_EASY_MAX_RANK = 120; // rounds 1-2
export const DAILY_MID_MAX_RANK = 300; // round 3
export const DAILY_HARD_MAX_RANK = 600; // rounds 4-5

/** Endless starts with games everybody knows and widens the pool as the streak grows */
const ENDLESS_RANK_BY_STREAK: ReadonlyArray<{ minStreak: number; maxRank: number }> = [
  { minStreak: 20, maxRank: Infinity },
  { minStreak: 12, maxRank: 750 },
  { minStreak: 7, maxRank: 500 },
  { minStreak: 3, maxRank: 300 },
  { minStreak: 0, maxRank: 150 },
];

export function endlessMaxRank(streak: number): number {
  return ENDLESS_RANK_BY_STREAK.find((b) => streak >= b.minStreak)?.maxRank ?? Infinity;
}

/**
 * Ranks the Top 1,000 by how well players of one language know them, measured by how many Steam
 * reviews were written in that language. One rank for everybody does not work: Battlefield 1 and Pro
 * Soccer Online are among the 50 best-known games in Turkish, Stellaris is not even in the top 400.
 */
export function getFamiliarityRanks(db: AppDb, lang: SupportedLang): Map<number, number> {
  const rows = db
    .select({
      appid: games.appid,
      popularity: games.popularityRank,
      total: lang === 'tr' ? games.reviewsTotalTr : games.reviewsTotalEn,
    })
    .from(games)
    .where(eq(games.inTop1000, 1))
    .all();

  // Database snapshots from before the counts existed
  if (rows.filter((r) => r.total !== null).length < rows.length / 2) {
    return new Map(rows.map((r) => [r.appid, r.popularity ?? Infinity]));
  }

  rows.sort(
    (a, b) =>
      (b.total ?? 0) - (a.total ?? 0) ||
      (a.popularity ?? Infinity) - (b.popularity ?? Infinity) ||
      a.appid - b.appid
  );
  return new Map(rows.map((r, i) => [r.appid, i + 1]));
}
