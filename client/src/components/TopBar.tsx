import React from 'react';
import type { GameMode, RoundPlayState, SupportedLang } from '../types';
import { getStrings } from '../i18n';
import { ListRanksIcon, StatsIcon } from './Icons';

interface TopBarProps {
  mode: GameMode;
  lang: SupportedLang;
  challengeNumber: number | null;
  currentRoundIndex: number;
  dailyRoundStates: Record<number, RoundPlayState>;
  endlessStreak: number;
  onModeChange: (mode: GameMode) => void;
  onLangChange: (lang: SupportedLang) => void;
  onSelectDailyRound: (index: number) => void;
  onOpenLeaderboard: () => void;
  onOpenStats: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  mode,
  lang,
  challengeNumber,
  currentRoundIndex,
  dailyRoundStates,
  endlessStreak,
  onModeChange,
  onLangChange,
  onSelectDailyRound,
  onOpenLeaderboard,
  onOpenStats,
}) => {
  const t = getStrings(lang);

  return (
    <header className="h-[52px] w-full bg-[#1b2838] border-b border-[#2a475e] shrink-0">
      <div className="h-full max-w-[960px] mx-auto px-2.5 sm:px-4 flex items-center justify-between gap-2">
        {/* Left: Crisp plain wordmark */}
        <button
          type="button"
          onClick={() => onModeChange('daily')}
          className="text-[#e6edf3] font-semibold text-[14px] sm:text-[16px] tracking-[-0.01em] whitespace-nowrap shrink-0 bg-transparent border-0 p-0"
        >
          ReviewGuessr
        </button>

        {/* Center: Mode toggle + Language toggle */}
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <div
            role="tablist"
            aria-label="Game Mode"
            className="inline-flex border border-[#2a475e] rounded-[2px] bg-[#171a21] p-[2px]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'daily'}
              onClick={() => onModeChange('daily')}
              className={`px-1.5 sm:px-2.5 py-1 text-[11px] sm:text-[12px] font-medium rounded-[2px] transition-colors whitespace-nowrap ${
                mode === 'daily'
                  ? 'bg-[#213042] text-[#66c0f4]'
                  : 'text-[#8f98a0] hover:text-[#e6edf3]'
              }`}
            >
              <span>{t.daily}</span>
              {challengeNumber !== null && (
                <span className="font-mono-meta ml-1 hidden min-[430px]:inline">
                  #{challengeNumber}
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'endless'}
              onClick={() => onModeChange('endless')}
              className={`px-1.5 sm:px-2.5 py-1 text-[11px] sm:text-[12px] font-medium rounded-[2px] transition-colors whitespace-nowrap ${
                mode === 'endless'
                  ? 'bg-[#213042] text-[#66c0f4]'
                  : 'text-[#8f98a0] hover:text-[#e6edf3]'
              }`}
            >
              {t.endless}
            </button>
          </div>

          <div
            role="group"
            aria-label="Language"
            className="inline-flex border border-[#2a475e] rounded-[2px] bg-[#171a21] p-[2px]"
          >
            <button
              type="button"
              onClick={() => onLangChange('tr')}
              className={`px-1.5 sm:px-2 py-1 text-[11px] font-mono-meta font-medium rounded-[2px] transition-colors ${
                lang === 'tr'
                  ? 'bg-[#213042] text-[#66c0f4]'
                  : 'text-[#8f98a0] hover:text-[#e6edf3]'
              }`}
            >
              TR
            </button>
            <button
              type="button"
              onClick={() => onLangChange('en')}
              className={`px-1.5 sm:px-2 py-1 text-[11px] font-mono-meta font-medium rounded-[2px] transition-colors ${
                lang === 'en'
                  ? 'bg-[#213042] text-[#66c0f4]'
                  : 'text-[#8f98a0] hover:text-[#e6edf3]'
              }`}
            >
              EN
            </button>
          </div>
        </div>

        {/* Right: Round progress pips + Stats modal trigger */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          {mode === 'daily' ? (
            <nav aria-label="Round Progress" className="hidden sm:flex items-center gap-1">
              {[0, 1, 2, 3, 4].map((idx) => {
                const st = dailyRoundStates[idx]?.status ?? 'playing';
                const isActive = idx === currentRoundIndex;
                let cls = 'bg-[#171a21] text-[#8f98a0] border-[#2a475e]';
                if (st === 'won') {
                  cls = 'bg-[#a4d007] text-[#171a21] border-[#a4d007] font-semibold';
                } else if (st === 'lost') {
                  cls = 'bg-[#c94a4a] text-[#e6edf3] border-[#c94a4a] font-semibold';
                } else if (isActive) {
                  cls = 'bg-[#213042] text-[#66c0f4] border-[#66c0f4] font-semibold';
                }

                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => onSelectDailyRound(idx)}
                    aria-label={`Round ${idx + 1}`}
                    className={`w-[22px] h-[22px] rounded-[2px] border font-mono-meta text-[11px] flex items-center justify-center transition-colors ${cls}`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </nav>
          ) : (
            <span className="hidden sm:inline-block font-mono-meta text-[12px] text-[#8f98a0] px-2 py-0.5 border border-[#2a475e] rounded-[2px] bg-[#171a21]">
              {t.streakShort(endlessStreak)}
            </span>
          )}

          <button
            type="button"
            onClick={onOpenLeaderboard}
            aria-label={t.leaderboardTitle}
            title={t.leaderboardTitle}
            className="min-[1150px]:hidden w-8 h-8 flex items-center justify-center rounded-[2px] border border-[#2a475e] bg-[#213042] text-[#8f98a0] hover:text-[#e6edf3] hover:border-[#66c0f4] transition-colors"
          >
            <ListRanksIcon />
          </button>

          <button
            type="button"
            onClick={onOpenStats}
            aria-label={t.statsTitle}
            title={t.statsTitle}
            className="w-8 h-8 flex items-center justify-center rounded-[2px] border border-[#2a475e] bg-[#213042] text-[#8f98a0] hover:text-[#e6edf3] hover:border-[#66c0f4] transition-colors"
          >
            <StatsIcon />
          </button>
        </div>
      </div>
    </header>
  );
};
