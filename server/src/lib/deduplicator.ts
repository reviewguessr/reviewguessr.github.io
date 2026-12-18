import { foldText } from './redactor.js';

/**
 * Normalize review text for near-duplicate deduplication:
 * Turkish-aware lowercase fold, strip punctuation and numbers, collapse whitespace.
 */
export function normalizeForDedup(text: string): string {
  return foldText(text)
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Build character trigram set from normalized text.
 */
export function buildTrigrams(normalized: string): Set<string> {
  const trigrams = new Set<string>();
  if (normalized.length < 3) {
    if (normalized.length > 0) trigrams.add(normalized);
    return trigrams;
  }
  for (let i = 0; i <= normalized.length - 3; i++) {
    trigrams.add(normalized.slice(i, i + 3));
  }
  return trigrams;
}

/**
 * Compute Jaccard similarity between two trigram sets (0.0 to 1.0).
 */
export function trigramJaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1;
  if (a.size === 0 || b.size === 0) return 0;

  let intersection = 0;
  const [smaller, larger] = a.size <= b.size ? [a, b] : [b, a];
  for (const gram of smaller) {
    if (larger.has(gram)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function computeReviewSimilarity(normA: string, normB: string): number {
  if (normA === normB) return 1;
  return trigramJaccard(buildTrigrams(normA), buildTrigrams(normB));
}

export const DUPLICATE_SIMILARITY_THRESHOLD = 0.7;

/**
 * Checks whether a candidate normalized review is a near-duplicate (>= 0.70 Jaccard)
 * of any existing normalized review in the comparison set.
 */
export function isNearDuplicate(
  candidateNormalized: string,
  existingNormalizedList: Iterable<string>,
  threshold: number = DUPLICATE_SIMILARITY_THRESHOLD
): boolean {
  const candidateTrigrams = buildTrigrams(candidateNormalized);
  for (const existing of existingNormalizedList) {
    if (existing === candidateNormalized) return true;
    // Fast length-ratio bound: if one string is drastically longer/shorter,
    // trigram Jaccard cannot reach 0.70, skip heavy set allocation.
    const maxLen = Math.max(existing.length, candidateNormalized.length);
    const minLen = Math.min(existing.length, candidateNormalized.length);
    if (maxLen > 0 && minLen / maxLen < threshold * 0.65) {
      continue;
    }
    const sim = trigramJaccard(candidateTrigrams, buildTrigrams(existing));
    if (sim >= threshold) {
      return true;
    }
  }
  return false;
}
