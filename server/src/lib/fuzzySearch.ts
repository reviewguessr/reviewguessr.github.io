import { foldText } from './redactor.js';

export interface SearchableGame {
  appid: number;
  name: string;
  aliases: string[];
  releaseYear: number | null;
}

export interface SearchResultItem {
  appid: number;
  name: string;
  releaseYear: number | null;
  score: number;
}

function normalizeQuery(s: string): string {
  return foldText(s)
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function compact(s: string): string {
  return normalizeQuery(s).replace(/\s+/g, '');
}

/**
 * Bounded Damerau-Levenshtein-like edit distance for short typos.
 */
function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 3) return 4;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

/**
 * Checks ordered subsequence match (e.g. "rdr2" -> "red dead redemption 2" initials/letters).
 */
function acronym(normName: string): string {
  return normName
    .split(' ')
    .filter(Boolean)
    .map((w) => (/^\d+$/.test(w) ? w : w[0]))
    .join('');
}

function scoreCandidate(queryNorm: string, queryCompact: string, candidateRaw: string, isAlias: boolean): number {
  const candNorm = normalizeQuery(candidateRaw);
  const candCompact = candNorm.replace(/\s+/g, '');
  if (!candNorm) return 0;

  // Exact match
  if (candNorm === queryNorm || candCompact === queryCompact) {
    return isAlias ? 105 : 110;
  }

  // Starts with query
  if (candNorm.startsWith(queryNorm) || candCompact.startsWith(queryCompact)) {
    return (isAlias ? 88 : 94) - Math.min(12, candNorm.length - queryNorm.length) * 0.2;
  }

  // Acronym match (e.g., "bg3", "gta5", "ets2")
  const acro = acronym(candNorm);
  if (acro === queryCompact) {
    return 92;
  }
  if (acro.startsWith(queryCompact) && queryCompact.length >= 2) {
    return 76;
  }

  // Word-boundary substring match
  const idx = candNorm.indexOf(queryNorm);
  if (idx !== -1) {
    const atWordStart = idx === 0 || candNorm[idx - 1] === ' ';
    return atWordStart ? 82 : 68;
  }

  // Compact substring match (e.g. "hollowknight" -> "hollow knight")
  if (queryCompact.length >= 3 && candCompact.includes(queryCompact)) {
    return 66;
  }

  // Multi-token match: all query words match prefix or substring of candidate words
  const qWords = queryNorm.split(' ').filter(Boolean);
  const cWords = candNorm.split(' ').filter(Boolean);
  if (qWords.length > 1) {
    let matched = 0;
    for (const qw of qWords) {
      if (cWords.some((cw) => cw.startsWith(qw) || (qw.length >= 3 && cw.includes(qw)))) {
        matched++;
      }
    }
    if (matched === qWords.length) {
      return 74;
    }
    if (matched > 0 && matched >= qWords.length - 1) {
      return 45;
    }
  }

  // Typo tolerance on individual words or compact string
  if (queryCompact.length >= 4) {
    for (const cw of cWords) {
      if (Math.abs(cw.length - queryCompact.length) <= 2) {
        const d = editDistance(queryCompact, cw);
        if (d === 1) return 58;
        if (d === 2 && queryCompact.length >= 6) return 44;
      }
    }
    if (Math.abs(candCompact.length - queryCompact.length) <= 2) {
      const d = editDistance(queryCompact, candCompact);
      if (d === 1) return 60;
      if (d === 2 && queryCompact.length >= 6) return 46;
    }
  }

  return 0;
}

export function searchGames(
  games: SearchableGame[],
  query: string,
  excludeAppIds: Set<number> = new Set(),
  limit: number = 10
): SearchResultItem[] {
  const queryNorm = normalizeQuery(query);
  const queryCompact = compact(query);
  if (!queryNorm) {
    return [];
  }

  const scored: SearchResultItem[] = [];

  for (const game of games) {
    if (excludeAppIds.has(game.appid)) continue;

    let best = scoreCandidate(queryNorm, queryCompact, game.name, false);
    for (const alias of game.aliases) {
      const s = scoreCandidate(queryNorm, queryCompact, alias, true);
      if (s > best) best = s;
    }

    if (best > 0) {
      scored.push({
        appid: game.appid,
        name: game.name,
        releaseYear: game.releaseYear,
        score: best,
      });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return scored.slice(0, limit);
}
