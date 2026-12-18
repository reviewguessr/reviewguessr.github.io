import { and, eq, gt, inArray } from 'drizzle-orm';
import type { AppDb } from '../db/index.js';
import {
  REVIEW_ACTIVE,
  REVIEW_GENERIC,
  REVIEW_REPORTED,
  REVIEW_UNFIT,
  dailyChallenges,
  games,
  reviews,
} from '../db/schema.js';
import { evaluateReview, type SupportedLang } from '../lib/reviewFilter.js';
import { redactReviewText, getRedactionRatio, type RedactedSegment } from '../lib/redactor.js';
import { scoreSpecificity } from '../lib/reviewSignals.js';
import { DAILY_HARD_MAX_RANK, getFamiliarityRanks } from './familiarity.js';

/** Below this a review fits any game ("great game, highly recommended") and cannot be guessed. */
const MIN_SPECIFICITY = 0.8;
/** Share of "funny" votes that marks a joke. Jokes stay in even when their words are common. */
const JOKE_RATIO = 0.25;
/** With fewer reviews than this, word statistics say nothing, so nothing is called generic. */
const MIN_CORPUS = 300;
const SPECIFICITY_WEIGHT = 1.2;

export interface CurationResult {
  checked: number;
  active: number;
  generic: number;
  unfit: number;
  redactionsFixed: number;
  dailiesReset: number;
}

function parseList(json: string | null): string[] {
  try {
    const v = JSON.parse(json ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

const visibleText = (segments: RedactedSegment[]) =>
  segments.map((s) => (s.type === 'text' ? s.value : ' ')).join(' ');

/**
 * Re-applies today's filter and redaction rules to every stored review, then ranks each one by how
 * much it says about its game. Nothing is deleted: rejected reviews only get an `is_disabled` code,
 * so loosening a rule brings them back on the next run. Safe to run repeatedly.
 */
export function curateReviews(
  db: AppDb,
  opts: { todayUtc?: string; onLog?: (msg: string) => void } = {}
): CurationResult {
  const log = opts.onLog ?? ((m: string) => console.log(m));
  const todayUtc = opts.todayUtc ?? new Date().toISOString().slice(0, 10);
  const result: CurationResult = {
    checked: 0,
    active: 0,
    generic: 0,
    unfit: 0,
    redactionsFixed: 0,
    dailiesReset: 0,
  };

  const gameById = new Map(
    db
      .select()
      .from(games)
      .all()
      .map((g) => [
        g.appid,
        {
          name: g.name,
          aliases: parseList(g.aliasesJson),
          extraRedactTerms: parseList(g.extraRedactTermsJson),
        },
      ])
  );

  db.transaction((tx) => {
    for (const lang of ['en', 'tr'] as SupportedLang[]) {
      const rows = tx
        .select()
        .from(reviews)
        .where(eq(reviews.language, lang))
        .all()
        .filter((r) => r.isDisabled !== REVIEW_REPORTED && gameById.has(r.appid));

      const checked = rows.map((row) => {
        const segments = redactReviewText(row.rawText, gameById.get(row.appid)!);
        const verdict = evaluateReview({
          text: row.rawText,
          language: lang,
          votesUp: row.votesUp,
          votesFunny: row.votesFunny,
        });
        return {
          row,
          segments,
          baseScore: verdict.qualityScore,
          fit: verdict.accepted && getRedactionRatio(segments) <= 0.55,
        };
      });

      const fit = checked.filter((c) => c.fit);
      const specificity = new Map<number, number>();
      scoreSpecificity(
        fit.map((c) => ({ appid: c.row.appid, visibleText: visibleText(c.segments) })),
        lang
      ).forEach((s, i) => specificity.set(fit[i].row.id, s));

      for (const { row, segments, baseScore, fit: isFit } of checked) {
        const score = specificity.get(row.id) ?? 0;
        const isGeneric =
          fit.length >= MIN_CORPUS &&
          score < MIN_SPECIFICITY &&
          !(row.votesFunny > 0 && row.votesFunny >= row.votesUp * JOKE_RATIO);
        const isDisabled = !isFit ? REVIEW_UNFIT : isGeneric ? REVIEW_GENERIC : REVIEW_ACTIVE;
        const redactedSegmentsJson = JSON.stringify(segments);
        const qualityScore = Number((baseScore + score * SPECIFICITY_WEIGHT).toFixed(4));

        result.checked++;
        if (isDisabled === REVIEW_ACTIVE) result.active++;
        else if (isDisabled === REVIEW_GENERIC) result.generic++;
        else result.unfit++;
        if (redactedSegmentsJson !== row.redactedSegmentsJson) result.redactionsFixed++;

        if (
          isDisabled !== row.isDisabled ||
          qualityScore !== row.qualityScore ||
          redactedSegmentsJson !== row.redactedSegmentsJson
        ) {
          tx.update(reviews)
            .set({ isDisabled, qualityScore, redactedSegmentsJson })
            .where(eq(reviews.id, row.id))
            .run();
        }
      }
    }

    // Dailies nobody has seen yet are rebuilt if they rely on a review that just got hidden or on a
    // game hardly anyone knows. Today's challenge is never touched.
    const upcoming = tx
      .select({
        date: dailyChallenges.challengeDate,
        lang: dailyChallenges.language,
        appid: dailyChallenges.appid,
        reviewId: dailyChallenges.reviewId,
        clueReviewId: dailyChallenges.clueReviewId,
      })
      .from(dailyChallenges)
      .where(gt(dailyChallenges.challengeDate, todayUtc))
      .all();
    const usedIds = upcoming.flatMap((d) => [d.reviewId, d.clueReviewId ?? d.reviewId]);
    const hiddenIds = new Set(
      usedIds.length === 0
        ? []
        : tx
            .select({ id: reviews.id, isDisabled: reviews.isDisabled })
            .from(reviews)
            .where(inArray(reviews.id, usedIds))
            .all()
            .filter((r) => r.isDisabled !== REVIEW_ACTIVE)
            .map((r) => r.id)
    );
    const ranks = { en: getFamiliarityRanks(tx, 'en'), tr: getFamiliarityRanks(tx, 'tr') };
    const isObscure = (d: { lang: string; appid: number }) =>
      (ranks[d.lang as SupportedLang].get(d.appid) ?? Infinity) > DAILY_HARD_MAX_RANK;
    const stale = new Set(
      upcoming
        .filter(
          (d) =>
            hiddenIds.has(d.reviewId) ||
            (d.clueReviewId !== null && hiddenIds.has(d.clueReviewId)) ||
            isObscure(d)
        )
        .map((d) => `${d.date}|${d.lang}`)
    );
    for (const key of stale) {
      const [date, lang] = key.split('|');
      const ids = upcoming.filter((d) => d.date === date && d.lang === lang).map((d) => d.reviewId);
      tx.update(reviews).set({ usedInDailyAt: null }).where(inArray(reviews.id, ids)).run();
      tx.delete(dailyChallenges)
        .where(and(eq(dailyChallenges.challengeDate, date), eq(dailyChallenges.language, lang)))
        .run();
      result.dailiesReset++;
    }
  });

  log(
    `[Curate] ${result.checked} reviews: ${result.active} active, ${result.generic} too generic, ` +
      `${result.unfit} unfit (language/spoiler/format); ${result.redactionsFixed} redactions updated, ` +
      `${result.dailiesReset} upcoming dailies reset.`
  );
  return result;
}
