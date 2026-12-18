import { describe, it, expect } from 'vitest';
import {
  normalizeForDedup,
  computeReviewSimilarity,
  isNearDuplicate,
} from '../lib/deduplicator.js';

describe('Near-Duplicate Deduplicator', () => {
  it('detects near-identical copy-paste meme clones (>= 0.70 Jaccard)', () => {
    const a = normalizeForDedup(
      'I bought this game for my son and now I have 800 hours and he still has not played it once.'
    );
    const b = normalizeForDedup(
      'I bought this game for my son, and now I have 1200 hours and he still has not played it!'
    );

    const sim = computeReviewSimilarity(a, b);
    expect(sim).toBeGreaterThanOrEqual(0.7);
    expect(isNearDuplicate(b, [a])).toBe(true);
  });

  it('handles Turkish punctuation/case normalization cleanly', () => {
    const a = normalizeForDedup('İndirimde aldım 100 saat oynadım, hayatımı elimden aldı resmen!');
    const b = normalizeForDedup('indirimde aldim 250 saat oynadim hayatimi elimden aldi resmen');
    expect(isNearDuplicate(b, [a])).toBe(true);
  });

  it('keeps distinct reviews for the same game', () => {
    const a = normalizeForDedup(
      'The soundtrack alone justifies the price, especially during the final boss encounter.'
    );
    const b = normalizeForDedup(
      'Co-op lobby disconnects occasionally, yet the puzzle design with a friend is unforgettable.'
    );
    expect(computeReviewSimilarity(a, b)).toBeLessThan(0.35);
    expect(isNearDuplicate(b, [a])).toBe(false);
  });
});
