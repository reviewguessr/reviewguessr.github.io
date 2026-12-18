import React, { useEffect } from 'react';
import type { SupportedLang } from '../types';
import type { PlayerStats } from '../storage';
import { getStrings } from '../i18n';
import { CloseIcon } from './Icons';

interface StatsModalProps {
  open: boolean;
  lang: SupportedLang;
  stats: PlayerStats;
  onClose: () => void;
}

export const StatsModal: React.FC<StatsModalProps> = ({ open, lang, stats, onClose }) => {
  const t = getStrings(lang);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const dailyAccuracy =
    stats.dailyRoundsTotal > 0
      ? Math.round((stats.dailyRoundsWon / stats.dailyRoundsTotal) * 100)
      : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.statsTitle}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-[#0d1117]/80 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-[420px] bg-[#1b2838] border border-[#2a475e] rounded-[4px] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#2a475e] flex items-center justify-between">
          <h2 className="m-0 text-[15px] font-semibold text-[#e6edf3]">{t.statsTitle}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="w-7 h-7 flex items-center justify-center rounded-[2px] border border-[#2a475e] bg-[#213042] text-[#8f98a0] hover:text-[#e6edf3]"
          >
            <CloseIcon />
          </button>
        </div>

        <div className="p-4 space-y-5">
          <div>
            <div className="font-mono-meta text-[11px] text-[#8f98a0] uppercase tracking-wide mb-2">
              {t.dailyStats}
            </div>
            <div className="grid grid-cols-4 border border-[#2a475e] rounded-[2px] divide-x divide-[#2a475e] bg-[#171a21]">
              <div className="py-2.5 text-center">
                <div className="font-mono-meta text-[17px] font-semibold text-[#e6edf3]">
                  {stats.dailyPlayed}
                </div>
                <div className="text-[11px] text-[#8f98a0]">{t.played}</div>
              </div>
              <div className="py-2.5 text-center">
                <div className="font-mono-meta text-[17px] font-semibold text-[#e6edf3]">
                  {dailyAccuracy}%
                </div>
                <div className="text-[11px] text-[#8f98a0]">{t.winRate}</div>
              </div>
              <div className="py-2.5 text-center">
                <div className="font-mono-meta text-[17px] font-semibold text-[#66c0f4]">
                  {stats.currentStreak}
                </div>
                <div className="text-[11px] text-[#8f98a0]">{t.currentStreak}</div>
              </div>
              <div className="py-2.5 text-center">
                <div className="font-mono-meta text-[17px] font-semibold text-[#e6edf3]">
                  {stats.maxStreak}
                </div>
                <div className="text-[11px] text-[#8f98a0]">{t.maxStreak}</div>
              </div>
            </div>
          </div>

          <div>
            <div className="font-mono-meta text-[11px] text-[#8f98a0] uppercase tracking-wide mb-2">
              {t.endlessStats}
            </div>
            <div className="grid grid-cols-2 border border-[#2a475e] rounded-[2px] divide-x divide-[#2a475e] bg-[#171a21]">
              <div className="py-2.5 text-center">
                <div className="font-mono-meta text-[17px] font-semibold text-[#e6edf3]">
                  {stats.endlessSolved}
                </div>
                <div className="text-[11px] text-[#8f98a0]">{t.endlessSolved}</div>
              </div>
              <div className="py-2.5 text-center">
                <div className="font-mono-meta text-[17px] font-semibold text-[#a4d007]">
                  {stats.endlessBestStreak}
                </div>
                <div className="text-[11px] text-[#8f98a0]">{t.endlessBestStreak}</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
