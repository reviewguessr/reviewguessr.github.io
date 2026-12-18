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
  footerPrivacyLink: string;
  privacyTitle: string;
  privacyDataHeading: string;
  privacyDataItems: string[];
  privacyLegalHeading: string;
  privacyWarranty: string;
  privacyLiability: string;
  privacyTrademark: string;
  noMatches: string;
  attemptCounter: (used: number, max: number) => string;
  leaderboardHeading: string;
  leaderboardAll: string;
  leaderboardCurrent: string;
  leaderboardBest: string;
  leaderboardSetName: string;
  leaderboardSave: string;
  leaderboardPlaceholder: string;
  leaderboardEmpty: string;
  leaderboardTitle: string;
  leaderboardYou: string;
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
  footer: 'Not affiliated with Valve. Data provided as is.',
  footerPrivacyLink: 'Privacy',
  privacyTitle: 'Privacy & Legal',
  privacyDataHeading: 'Stored Data & Locations',
  privacyDataItems: [
    'Browser localStorage (your device): anonymous session ID, language preference, Daily Challenge progress, and local game statistics.',
    'API server SQLite database (Render, Frankfurt, Germany): anonymous session ID with Endless rounds seen (anti-repetition) and submitted bad-review reports (review ID, reason, optional session ID, timestamp). Short-lived 60-second in-memory rate-limit counters (IP + session ID) are never saved to disk.',
    'Leaderboard database (Upstash Redis, Frankfurt, Germany): anonymous session ID, active Endless round state, verified Endless streaks, and optional 3-5 character leaderboard nickname.',
    'No user accounts, emails, analytics, or advertising trackers are collected.',
  ],
  privacyLegalHeading: 'Disclaimer & Terms',
  privacyWarranty:
    'This site and all Steam data are provided "as is" and "as available" without warranties of any kind, express or implied, including warranties of merchantability, fitness for a particular purpose, non-infringement, accuracy, or uninterrupted availability.',
  privacyLiability:
    'To the maximum extent permitted by law, neither ReviewGuessr nor Valve Corporation shall be liable for any direct, indirect, incidental, consequential, special, or punitive damages, or any loss of data or profits, arising from your use of or inability to use this site or Steam data.',
  privacyTrademark: 'Steam is a trademark of Valve Corporation.',
  noMatches: 'No matching games',
  attemptCounter: (used, max) => `Attempt ${used}/${max}`,
  leaderboardHeading: 'ENDLESS STREAKS',
  leaderboardAll: 'All',
  leaderboardCurrent: 'Current',
  leaderboardBest: 'Best',
  leaderboardSetName: 'Set name',
  leaderboardSave: 'Save',
  leaderboardPlaceholder: '3-5 chars',
  leaderboardEmpty: 'No verified streaks yet.',
  leaderboardTitle: 'Endless Streaks',
  leaderboardYou: 'You',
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
  footer: 'Valve ile bağlantılı değildir. Veriler olduğu gibi sunulur.',
  footerPrivacyLink: 'Gizlilik',
  privacyTitle: 'Gizlilik ve Yasal Uyarı',
  privacyDataHeading: 'Saklanan Veriler ve Konumları',
  privacyDataItems: [
    'Tarayıcı localStorage (cihazınız): anonim oturum kimliği (session ID), dil tercihi, Günlük Mod ilerlemesi ve yerel istatistikler.',
    'API sunucusu SQLite veritabanı (Render, Frankfurt, Almanya): Sonsuz Modda tekrar önlemek için anonim oturum kimliği ile görülen turlar ve gönderilen kötü inceleme bildirimleri (inceleme kimliği, neden, isteğe bağlı oturum kimliği, zaman damgası). 60 saniyelik geçici hız sınırı sayaçları (IP + oturum kimliği) yalnızca bellekte tutulur, diske yazılmaz.',
    'Liderlik tablosu veritabanı (Upstash Redis, Frankfurt, Almanya): anonim oturum kimliği, aktif Sonsuz Mod tur durumu, doğrulanmış Sonsuz Mod serileri ve isteğe bağlı 3-5 karakterlik liderlik tablosu takma adı.',
    'Kullanıcı hesabı, e-posta, analitik veya reklam izleyicisi toplanmaz.',
  ],
  privacyLegalHeading: 'Garanti Reddi ve Sorumluluk Sınırı',
  privacyWarranty:
    'Bu site ve tüm Steam verileri, satılabilirlik, belirli bir amaca uygunluk, hak ihlali olmaması, doğruluk veya kesintisiz erişim dahil açık ya da zımni hiçbir garanti verilmeksizin "olduğu gibi" ve "mevcut olduğu şekliyle" sunulur.',
  privacyLiability:
    'Yasaların izin verdiği azami ölçüde, ne ReviewGuessr ne de Valve Corporation, bu sitenin veya Steam verilerinin kullanımından ya da kullanılamamasından doğan doğrudan, dolaylı, arızi, sonuçsal, özel veya cezai zararlardan ya da veri/kar kayıplarından sorumlu tutulamaz.',
  privacyTrademark: 'Steam is a trademark of Valve Corporation.',
  noMatches: 'Eşleşen oyun yok',
  attemptCounter: (used, max) => `Deneme ${used}/${max}`,
  leaderboardHeading: 'SONSUZ SERİLER',
  leaderboardAll: 'Tümü',
  leaderboardCurrent: 'Anlık',
  leaderboardBest: 'En İyi',
  leaderboardSetName: 'İsim ekle',
  leaderboardSave: 'Kaydet',
  leaderboardPlaceholder: '3-5 harf',
  leaderboardEmpty: 'Henüz kayıtlı seri yok.',
  leaderboardTitle: 'Sonsuz Seriler',
  leaderboardYou: 'Sen',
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
