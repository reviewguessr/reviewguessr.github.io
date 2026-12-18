export type SupportedLang = 'en' | 'tr';
export type GameMode = 'daily' | 'endless';

export type RedactedSegment =
  | { type: 'text'; value: string }
  | { type: 'redacted'; length: number };

export interface ClientReviewSnippet {
  segments: RedactedSegment[];
  votedUp: boolean;
  playtimeHours: number;
  timestampCreated: number;
}

export interface ClientRound {
  roundIndex?: number;
  roundToken: string;
  review: ClientReviewSnippet;
}

export interface DailyResponse {
  mode: 'daily';
  lang: SupportedLang;
  challengeDate: string;
  challengeNumber: number;
  totalRounds: number;
  rounds: ClientRound[];
  sessionId: string;
}

export interface EndlessStreakInfo {
  current: number;
  best: number;
}

export interface EndlessResponse {
  mode: 'endless';
  lang: SupportedLang;
  sessionId: string;
  roundToken: string;
  review: ClientReviewSnippet;
  recycledHistory: boolean;
  restored: boolean;
  attempts: number;
  wrongGuesses: WrongGuessEntry[];
  clues: CluePayload[];
  endlessStreak: EndlessStreakInfo;
}

export type LeaderboardScope = 'all' | 'tr' | 'en';

export interface LeaderboardEntry {
  rank: number;
  nickname: string;
  streak: number;
  lang: SupportedLang;
  updatedAt: number;
  isMe: boolean;
}

export interface LeaderboardMe {
  nickname: string | null;
  currentStreak: number;
  bestStreak: number;
  rank: number | null;
}

export interface LeaderboardResponse {
  scope: LeaderboardScope;
  entries: LeaderboardEntry[];
  me: LeaderboardMe;
  sessionId?: string;
}

export type CluePayload =
  | { index: 1; type: 'metadata'; releaseYear: number | null; genres: string[] }
  | {
      index: 2;
      type: 'live_steam';
      livePlayerCount: number | null;
      priceFormatted: string | null;
      discountPercent: number;
      isFree: boolean;
    }
  | { index: 3; type: 'screenshot'; imageUrl: string }
  | { index: 4; type: 'second_review'; review: ClientReviewSnippet | null };

export interface RevealPayload {
  appid: number;
  name: string;
  releaseYear: number | null;
  genres: string[];
  headerImage: string;
  steamUrl: string;
  rawText: string;
  votedUp: boolean;
  playtimeHours: number;
  timestampCreated: number;
  livePlayerCount: number | null;
  priceFormatted: string | null;
  discountPercent: number;
  isFree: boolean;
  reviewId: number;
}

export interface GuessResponse {
  status: 'won' | 'lost' | 'continue';
  attemptNumber: number;
  guessedGame?: { appid: number; name: string };
  unlockedClue?: CluePayload | null;
  reveal?: RevealPayload;
  endlessStreak?: EndlessStreakInfo;
}

export interface SearchGameItem {
  appid: number;
  name: string;
  releaseYear: number | null;
}

export interface WrongGuessEntry {
  appid: number | null; // null for Skip
  name: string;
}

export interface RoundPlayState {
  status: 'playing' | 'won' | 'lost';
  attempts: number;
  wrongGuesses: WrongGuessEntry[];
  clues: CluePayload[];
  reveal: RevealPayload | null;
  reported: boolean;
}
