import type { SupportedLang } from './types';

export interface Strings {
  daily: string;
  endless: string;
  recommended: string;
  notRecommended: string;
  hrsOnRecord: (hrs: string) => string;
  posted: (date: string) => string;
  clueTags: string;
  clueLive: string;
  clueImage: string;
  clueQuote: string;
  releaseYear: string;
  inGameNow: string;
  unavailable: string;
  storePrice: string;
  freeToPlay: string;
  noSecondReview: string;
  searchPlaceholder: string;
  guessBtn: string;
  skipClueBtn: string;
  giveUpBtn: string;
  skippedLabel: string;
  correct: string;
  missed: string;
  attemptsLabel: (used: number, max: number) => string;
  steamStore: string;
  reportBadReview: string;
  reported: string;
  nextRound: string;
  viewSummary: string;
  nextGame: string;
  dailyComplete: (num: number) => string;
  score: string;
  currentStreak: string;
  maxStreak: string;
  played: string;
  winRate: string;
  copyResult: string;
  copied: string;
  playEndless: string;
  statsTitle: string;
  dailyStats: string;
  endlessStats: string;
  endlessSolved: string;
  endlessBestStreak: string;
  streakShort: (n: number) => string;
  close: string;
  loading: string;
  wakingServer: string;
  retry: string;
  footer: string;
  noMatches: string;
  attemptCounter: (used: number, max: number) => string;
}

const EN: Strings = {
  daily: 'Daily',
  endless: 'Endless',
  recommended: 'Recommended',
  notRecommended: 'Not Recommended',
  hrsOnRecord: (hrs) => `${hrs} hrs on record`,
  posted: (date) => `Posted ${date}`,
  clueTags: '1. Tags',
  clueLive: '2. Live',
  clueImage: '3. Image',
  clueQuote: '4. Quote',
  releaseYear: 'Released',
  inGameNow: 'In-Game Now',
  unavailable: 'Unavailable',
  storePrice: 'Steam Price',
  freeToPlay: 'Free to Play',
  noSecondReview: 'No additional review available for this title.',
  searchPlaceholder: 'Search Steam game title or alias...',
  guessBtn: 'Guess',
  skipClueBtn: 'Skip (+Clue)',
  giveUpBtn: 'Give Up',
  skippedLabel: 'Skipped',
  correct: 'Correct',
  missed: 'Missed',
  attemptsLabel: (used, max) => `${used}/${max} guesses`,
  steamStore: 'Steam Store',
  reportBadReview: 'Report bad review',
  reported: 'Reported',
  nextRound: 'Next Round',
  viewSummary: 'View Summary',
  nextGame: 'Next Game',
  dailyComplete: (num) => `Daily #${num} Complete`,
  score: 'Score',
  currentStreak: 'Streak',
  maxStreak: 'Best Streak',
  played: 'Dailies',
  winRate: 'Accuracy',
  copyResult: 'Copy Result',
  copied: 'Copied',
  playEndless: 'Play Endless',
  statsTitle: 'Statistics',
  dailyStats: 'Daily Challenge',
  endlessStats: 'Endless Mode',
  endlessSolved: 'Solved',
  endlessBestStreak: 'Best Streak',
  streakShort: (n) => `Streak ${n}`,
  close: 'Close',
  loading: 'Loading dossier...',
  wakingServer: 'Waking up server (~30s)...',
  retry: 'Retry',
  footer: 'Not affiliated with Valve Corp. Data powered by Steam.',
  noMatches: 'No matching games',
  attemptCounter: (used, max) => `Attempt ${used}/${max}`,
};

const TR: Strings = {
  daily: 'Günlük',
  endless: 'Sonsuz',
  recommended: 'Öneriliyor',
  notRecommended: 'Önerilmiyor',
  hrsOnRecord: (hrs) => `${hrs} saat kayıtlı`,
  posted: (date) => `Yayın: ${date}`,
  clueTags: '1. Etiket',
  clueLive: '2. Canlı',
  clueImage: '3. Görsel',
  clueQuote: '4. Alıntı',
  releaseYear: 'Çıkış',
  inGameNow: 'Anlık Oyuncu',
  unavailable: 'Bilinmiyor',
  storePrice: 'Steam Fiyatı',
  freeToPlay: 'Ücretsiz',
  noSecondReview: 'Bu oyun için ikinci bir inceleme bulunmuyor.',
  searchPlaceholder: 'Oyun adı veya kısaltma ara...',
  guessBtn: 'Tahmin Et',
  skipClueBtn: 'Pas (+İpucu)',
  giveUpBtn: 'Pes Et',
  skippedLabel: 'Pas',
  correct: 'Doğru',
  missed: 'Bilemedin',
  attemptsLabel: (used, max) => `${used}/${max} tahmin`,
  steamStore: 'Steam Mağazası',
  reportBadReview: 'Kötü inceleme bildir',
  reported: 'Bildirildi',
  nextRound: 'Sonraki Tur',
  viewSummary: 'Özeti Gör',
  nextGame: 'Sonraki Oyun',
  dailyComplete: (num) => `Günlük #${num} Tamamlandı`,
  score: 'Skor',
  currentStreak: 'Seri',
  maxStreak: 'En İyi Seri',
  played: 'Günlük',
  winRate: 'İsabet',
  copyResult: 'Sonucu Kopyala',
  copied: 'Kopyalandı',
  playEndless: 'Sonsuz Moda Geç',
  statsTitle: 'İstatistikler',
  dailyStats: 'Günlük Mod',
  endlessStats: 'Sonsuz Mod',
  endlessSolved: 'Bilinen',
  endlessBestStreak: 'En İyi Seri',
  streakShort: (n) => `Seri ${n}`,
  close: 'Kapat',
  loading: 'Dosya yükleniyor...',
  wakingServer: 'Sunucu uyku modundan uyanıyor (~30 sn)...',
  retry: 'Tekrar Dene',
  footer: 'Not affiliated with Valve Corp. Data powered by Steam.',
  noMatches: 'Eşleşen oyun yok',
  attemptCounter: (used, max) => `Deneme ${used}/${max}`,
};

export function getStrings(lang: SupportedLang): Strings {
  return lang === 'tr' ? TR : EN;
}

export function formatReviewDate(unixSeconds: number, lang: SupportedLang): string {
  const d = new Date(unixSeconds * 1000);
  const locale = lang === 'tr' ? 'tr-TR' : 'en-US';
  return d.toLocaleDateString(locale, { month: 'short', year: 'numeric' });
}

export function formatNumber(n: number, lang: SupportedLang): string {
  return n.toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-US');
}
