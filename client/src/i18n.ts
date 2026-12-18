import { ApiError } from './api';
import type { SupportedLang } from './types';

export interface Strings {
  pageTitle: string;
  serverUnreachable: string;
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
  deleteMyDataBtn: string;
  deleteConfirmPrompt: string;
  deleteConfirmYes: string;
  deleteConfirmCancel: string;
  deleteSuccess: string;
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
  pageTitle: 'ReviewGuessr – Guess the Steam game from its review',
  serverUnreachable: 'Could not reach the server. Try again in a moment.',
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
  privacyDataHeading: 'Stored Data',
  privacyDataItems: [
    'On your device (localStorage): random session ID, nickname, language preference, Daily Challenge progress, and local statistics.',
    'On the game server (Render, Frankfurt): your session ID and rounds seen to prevent repeats. This is temporary and cleared when the server restarts. Your IP address is processed briefly in memory only for rate limiting.',
    'In the persistent database (Upstash, Frankfurt): session ID, active Endless round, your last 120 Endless rounds and streaks, problematic review reports, and your optional nickname. Your nickname and streak are publicly visible on the leaderboard. Session records expire after 12 months of inactivity. Nicknames, high scores, and reports remain until you delete them.',
    'Third parties: this site runs on GitHub Pages and Render, and game images are loaded from Steam servers. These services may see your IP address.',
    'There are no accounts, emails, analytics, or advertising trackers.',
  ],
  privacyLegalHeading: 'Disclaimer & Terms',
  privacyWarranty:
    'This site and all Steam data are provided "as is" and "as available" without warranties of any kind, express or implied, including warranties of merchantability, fitness for a particular purpose, non-infringement, accuracy, or uninterrupted availability.',
  privacyLiability:
    'To the maximum extent permitted by law, neither ReviewGuessr nor Valve Corporation shall be liable for any direct, indirect, incidental, consequential, special, or punitive damages, or any loss of data or profits, arising from your use of or inability to use this site or Steam data.',
  privacyTrademark: 'Steam is a trademark of Valve Corporation.',
  deleteMyDataBtn: 'Delete my data',
  deleteConfirmPrompt:
    'Delete your session, streaks, nickname, reports, and all local browser data?',
  deleteConfirmYes: 'Yes, delete',
  deleteConfirmCancel: 'Cancel',
  deleteSuccess: 'Your data has been deleted.',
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
  pageTitle: 'ReviewGuessr – Steam yorumundan oyunu bil',
  serverUnreachable: 'Sunucuya ulaşılamadı. Birazdan tekrar dene.',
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
  reportBadReview: 'Sorunlu yorum bildir',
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
  privacyDataHeading: 'Saklanan veriler',
  privacyDataItems: [
    'Cihazınızda (localStorage): rastgele oturum kimliği, takma ad, dil tercihi, günlük oyun ilerlemesi ve istatistikler.',
    'Oyun sunucusunda (Render, Frankfurt): tekrarları önlemek için oturum kimliğiniz ve gördüğünüz turlar. Geçicidir, sunucu yeniden başlayınca silinir. Hız sınırı için IP adresi yalnızca bellekte, kısa süreli işlenir.',
    'Kalıcı veritabanında (Upstash, Frankfurt): oturum kimliği, sonsuz mod turu, son 120 sonsuz mod turunuz ve serileriniz, sorunlu yorum bildirimleri ve seçerseniz takma adınız. Takma adınız ve seriniz tabloda herkese görünür. Oturum kayıtları 12 ay kullanılmazsa silinir. Takma ad, rekor ve bildirimler siz silene kadar kalır.',
    'Üçüncü taraflar: Site GitHub Pages ve Render üzerinde çalışır, oyun görselleri Steam sunucularından yüklenir. Bu hizmetler IP adresinizi görebilir.',
    'Hesap, e-posta, analitik veya reklam takibi yoktur.',
  ],
  privacyLegalHeading: 'Garanti Reddi ve Sorumluluk Sınırı',
  privacyWarranty:
    'Bu site ve tüm Steam verileri, satılabilirlik, belirli bir amaca uygunluk, hak ihlali olmaması, doğruluk veya kesintisiz erişim dahil açık ya da zımni hiçbir garanti verilmeksizin "olduğu gibi" ve "mevcut olduğu şekliyle" sunulur.',
  privacyLiability:
    'Yasaların izin verdiği azami ölçüde, ne ReviewGuessr ne de Valve Corporation, bu sitenin veya Steam verilerinin kullanımından ya da kullanılamamasından doğan doğrudan, dolaylı, arızi, sonuçsal, özel veya cezai zararlardan ya da veri/kar kayıplarından sorumlu tutulamaz.',
  privacyTrademark: "Steam, Valve Corporation'ın tescilli markasıdır.",
  deleteMyDataBtn: 'Verilerimi sil',
  deleteConfirmPrompt:
    'Oturumunuz, serileriniz, takma adınız, bildirimleriniz ve cihazdaki tüm verileriniz silinsin mi?',
  deleteConfirmYes: 'Evet, sil',
  deleteConfirmCancel: 'İptal',
  deleteSuccess: 'Verileriniz silindi.',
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

const GENRES_TR: Record<string, string> = {
  Action: 'Aksiyon',
  Adventure: 'Macera',
  'Animation & Modeling': 'Animasyon ve Modelleme',
  Casual: 'Basit Eğlence',
  Classic: 'Klasik',
  'Co-op': 'Eşli',
  Cozy: 'Rahatlatıcı',
  Cyberpunk: 'Siberpunk',
  Driving: 'Sürüş',
  'Early Access': 'Erken Erişim',
  Farming: 'Çiftçilik',
  'Design & Illustration': 'Tasarım ve Çizim',
  Education: 'Eğitim',
  'Free To Play': 'Oynaması Ücretsiz',
  Gore: 'Vahşet',
  Historical: 'Tarihî',
  Horror: 'Korku',
  Indie: 'Bağımsız Yapımcı',
  'Massively Multiplayer': 'Devasa Çok Oyunculu',
  'Multi-player': 'Çok Oyunculu',
  Multiplayer: 'Çok Oyunculu',
  Nudity: 'Çıplaklık',
  'Online Co-op': 'Çevrim İçi Eşli',
  'Open World': 'Açık Dünya',
  Parkour: 'Parkur',
  Pirates: 'Korsanlar',
  Platformer: 'Platform',
  'Point & Click': 'Tıkla ve İlerle',
  'Psychological Horror': 'Psikolojik Korku',
  Puzzle: 'Bulmaca',
  PvP: 'PvP',
  Racing: 'Yarış',
  RPG: 'RYO',
  RTS: 'Gerçek Zamanlı Strateji',
  'Sci-fi': 'Bilim Kurgu',
  'Sexual Content': 'Cinsel İçerik',
  Simulation: 'Simülasyon',
  'Single-player': 'Tek Oyunculu',
  Sports: 'Spor',
  'Story Rich': 'Zengin Hikâyeli',
  Strategy: 'Strateji',
  'Survival Horror': 'Hayatta Kalma Korku',
  'Tower Defense': 'Kule Savunma',
  'Turn-Based': 'Sıra Tabanlı',
  Utilities: 'Araçlar',
  'Video Production': 'Video Yapımı',
  Violent: 'Şiddet',
  'VR Supported': 'VR Destekli',
  'Walking Simulator': 'Yürüme Simülatörü',
  'World War II': 'II. Dünya Savaşı',
};

/** Steam sends genres in English; show Steam's own Turkish labels in the Turkish UI. */
export function formatGenre(genre: string, lang: SupportedLang): string {
  return lang === 'tr' ? GENRES_TR[genre] ?? genre : genre;
}

/** The server answers in English; these are the answers a player can actually run into. */
const SERVER_ERRORS_TR: Record<string, string> = {
  'Too many guesses. Slow down and try again.': 'Çok hızlı tahmin ediyorsun. Biraz bekleyip tekrar dene.',
  'Too many nickname updates. Please wait a minute.': 'İsmi çok sık değiştirdin. Bir dakika bekle.',
  'Too many requests. Please wait a minute.': 'Çok fazla istek gönderildi. Bir dakika bekle.',
  'Nickname is required': 'Bir isim yaz.',
  'Nickname must be 3-5 characters': 'İsim 3-5 karakter olmalı.',
  'Invalid characters in nickname': 'İsimde geçersiz karakter var.',
  'Only letters, numbers, _, -, and . are allowed': 'Sadece harf, rakam, _, - ve . kullanılabilir.',
  'Nickname is not allowed': 'Bu isim kullanılamaz.',
  'Invalid or expired round token': 'Bu turun süresi dolmuş. Sayfayı yenile.',
  'Round data unavailable': 'Bu tur yüklenemedi. Sayfayı yenile.',
};

export function formatError(err: unknown, lang: SupportedLang): string {
  if (!(err instanceof ApiError) || err.status >= 500) return getStrings(lang).serverUnreachable;
  return lang === 'tr' ? SERVER_ERRORS_TR[err.message] ?? err.message : err.message;
}
