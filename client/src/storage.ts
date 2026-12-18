import type { RoundPlayState, SupportedLang } from './types';

export interface StoredDailyProgress {
  challengeDate: string;
  lang: SupportedLang;
  currentRoundIndex: number;
  showSummary: boolean;
  rounds: Record<number, RoundPlayState>;
}

export interface PlayerStats {
  dailyPlayed: number;
  dailyRoundsWon: number;
  dailyRoundsTotal: number;
  currentStreak: number;
  maxStreak: number;
  lastCompletedDailyDate: string | null;
  endlessSolved: number;
  endlessPlayed: number;
  endlessCurrentStreak: number;
  endlessBestStreak: number;
}

const STATS_KEY = 'rg_stats_v1';
const LANG_KEY = 'rg_lang_v1';
const NICKNAME_KEY = 'rg_nickname_v1';

export function getInitialLang(): SupportedLang {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === 'tr' || saved === 'en') return saved;
  } catch {
    // ignore
  }
  // First visit: follow the browser
  return navigator.language?.toLowerCase().startsWith('tr') ? 'tr' : 'en';
}

export function saveLang(lang: SupportedLang): void {
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch {
    // ignore
  }
}

/** The server has the nickname too, but may be asleep when the page opens. */
export function loadNickname(): string | null {
  try {
    return localStorage.getItem(NICKNAME_KEY);
  } catch {
    return null;
  }
}

export function saveNickname(nickname: string): void {
  try {
    localStorage.setItem(NICKNAME_KEY, nickname);
  } catch {
    // ignore
  }
}

export function loadDailyProgress(
  challengeDate: string,
  lang: SupportedLang
): StoredDailyProgress | null {
  try {
    const raw = localStorage.getItem(`rg_daily_${challengeDate}_${lang}`);
    if (!raw) return null;
    return JSON.parse(raw) as StoredDailyProgress;
  } catch {
    return null;
  }
}

export function saveDailyProgress(progress: StoredDailyProgress): void {
  try {
    localStorage.setItem(
      `rg_daily_${progress.challengeDate}_${progress.lang}`,
      JSON.stringify(progress)
    );
  } catch {
    // ignore
  }
}

export function loadStats(): PlayerStats {
  const fallback: PlayerStats = {
    dailyPlayed: 0,
    dailyRoundsWon: 0,
    dailyRoundsTotal: 0,
    currentStreak: 0,
    maxStreak: 0,
    lastCompletedDailyDate: null,
    endlessSolved: 0,
    endlessPlayed: 0,
    endlessCurrentStreak: 0,
    endlessBestStreak: 0,
  };
  try {
    const raw = localStorage.getItem(STATS_KEY);
    if (!raw) return fallback;
    return { ...fallback, ...(JSON.parse(raw) as Partial<PlayerStats>) };
  } catch {
    return fallback;
  }
}

function saveStats(stats: PlayerStats): void {
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(stats));
  } catch {
    // ignore
  }
}

function isNextUtcDay(prevDate: string, currDate: string): boolean {
  const a = Date.parse(`${prevDate}T00:00:00Z`);
  const b = Date.parse(`${currDate}T00:00:00Z`);
  return b - a === 24 * 60 * 60 * 1000;
}

export function recordDailyCompletion(
  challengeDate: string,
  wonCount: number,
  totalRounds: number
): PlayerStats {
  const stats = loadStats();
  // Avoid double-counting same date
  if (stats.lastCompletedDailyDate === challengeDate) {
    return stats;
  }

  stats.dailyPlayed += 1;
  stats.dailyRoundsWon += wonCount;
  stats.dailyRoundsTotal += totalRounds;

  if (wonCount > 0) {
    if (stats.lastCompletedDailyDate && isNextUtcDay(stats.lastCompletedDailyDate, challengeDate)) {
      stats.currentStreak += 1;
    } else {
      stats.currentStreak = 1;
    }
    if (stats.currentStreak > stats.maxStreak) {
      stats.maxStreak = stats.currentStreak;
    }
  } else {
    stats.currentStreak = 0;
  }

  stats.lastCompletedDailyDate = challengeDate;
  saveStats(stats);
  return stats;
}

export function recordEndlessResult(won: boolean): PlayerStats {
  const stats = loadStats();
  stats.endlessPlayed += 1;
  if (won) {
    stats.endlessSolved += 1;
    stats.endlessCurrentStreak += 1;
    if (stats.endlessCurrentStreak > stats.endlessBestStreak) {
      stats.endlessBestStreak = stats.endlessCurrentStreak;
    }
  } else {
    stats.endlessCurrentStreak = 0;
  }
  saveStats(stats);
  return stats;
}

/**
 * Deletes all ReviewGuessr keys from browser localStorage (session ID, language, daily progress, stats).
 */
export function clearAllLocalData(): void {
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('rg_')) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }
  } catch {
    // ignore storage errors
  }
}
