import React, { useState } from 'react';
import type { RoundPlayState, SupportedLang } from '../types';
import type { PlayerStats } from '../storage';
import { getStrings } from '../i18n';
import { CheckIcon, CloseIcon, CopyIcon } from './Icons';

interface DailySummaryProps {
  challengeNumber: number;
  lang: SupportedLang;
  rounds: Record<number, RoundPlayState>;
  stats: PlayerStats;
  onReviewRound: (index: number) => void;
  onPlayEndless: () => void;
}

export const DailySummary: React.FC<DailySummaryProps> = ({
  challengeNumber,
  lang,
  rounds,
  stats,
  onReviewRound,
  onPlayEndless,
}) => {
  const t = getStrings(lang);
  const [copied, setCopied] = useState(false);

  const indices = [0, 1, 2, 3, 4];
  const score = indices.filter((i) => rounds[i]?.status === 'won').length;
  const winRate =
    stats.dailyRoundsTotal > 0
      ? Math.round((stats.dailyRoundsWon / stats.dailyRoundsTotal) * 100)
      : 0;

  // Spoiler-free plain geometric grid (zero emojis)
  const buildShareText = (): string => {
    const lines = [`ReviewGuessr #${challengeNumber} (${lang.toUpperCase()}) · ${score}/5`];
    for (const i of indices) {
      const r = rounds[i];
      const cells: string[] = [];
      for (let step = 1; step <= 5; step++) {
        if (!r) {
          cells.push('·');
        } else if (r.status === 'won') {
          if (step < r.attempts) cells.push('×');
          else if (step === r.attempts) cells.push('■');
          else cells.push('·');
        } else {
          cells.push('×');
        }
      }
      lines.push(`${i + 1}  ${cells.join(' ')}`);
    }
    return lines.join('\n');
  };

  const handleCopy = async () => {
    const text = buildShareText();
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback copy
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <section
      aria-label="Daily Summary"
      className="bg-[#1b2838] border border-[#2a475e] rounded-[4px] overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 py-4 border-b border-[#2a475e] flex items-center justify-between">
        <h1 className="m-0 text-[18px] font-semibold text-[#e6edf3]">
          {t.dailyComplete(challengeNumber)}
        </h1>
        <span className="font-mono-meta text-[20px] font-semibold text-[#66c0f4]">
          {score}/5
        </span>
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-4 border-b border-[#2a475e] divide-x divide-[#2a475e]">
        <div className="py-3 px-2 text-center">
          <div className="font-mono-meta text-[18px] font-semibold text-[#e6edf3]">
            {stats.currentStreak}
          </div>
          <div className="text-[11px] text-[#8f98a0] mt-0.5">{t.currentStreak}</div>
        </div>
        <div className="py-3 px-2 text-center">
          <div className="font-mono-meta text-[18px] font-semibold text-[#e6edf3]">
            {stats.maxStreak}
          </div>
          <div className="text-[11px] text-[#8f98a0] mt-0.5">{t.maxStreak}</div>
        </div>
        <div className="py-3 px-2 text-center">
          <div className="font-mono-meta text-[18px] font-semibold text-[#e6edf3]">
            {stats.dailyPlayed}
          </div>
          <div className="text-[11px] text-[#8f98a0] mt-0.5">{t.played}</div>
        </div>
        <div className="py-3 px-2 text-center">
          <div className="font-mono-meta text-[18px] font-semibold text-[#e6edf3]">
            {winRate}%
          </div>
          <div className="text-[11px] text-[#8f98a0] mt-0.5">{t.winRate}</div>
        </div>
      </div>

      {/* Round-by-round archival ledger */}
      <div className="divide-y divide-[#2a475e] border-b border-[#2a475e]">
        {indices.map((i) => {
          const r = rounds[i];
          const won = r?.status === 'won';
          return (
            <button
              key={i}
              type="button"
              onClick={() => onReviewRound(i)}
              className="w-full px-5 py-3 bg-transparent hover:bg-[#213042] flex items-center justify-between gap-3 text-left transition-colors border-0"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="font-mono-meta text-[12px] text-[#8f98a0] w-4 shrink-0">
                  {i + 1}.
                </span>
                {won ? (
                  <CheckIcon className="text-[#a4d007] shrink-0" />
                ) : (
                  <CloseIcon className="text-[#c94a4a] shrink-0" />
                )}
                <span className="text-[14px] text-[#e6edf3] truncate">
                  {r?.reveal?.name ?? '-'}
                </span>
              </div>
              <span className="font-mono-meta text-[12px] text-[#8f98a0] shrink-0">
                {won ? `${r.attempts}/5` : 'X/5'}
              </span>
            </button>
          );
        })}
      </div>

      {/* Actions */}
      <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={handleCopy}
          className="h-[38px] px-4 rounded-[2px] bg-[#66c0f4] text-[#171a21] font-semibold text-[14px] hover:bg-[#7ccbf7] transition-colors inline-flex items-center gap-2"
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
          <span>{copied ? t.copied : t.copyResult}</span>
        </button>

        <button
          type="button"
          onClick={onPlayEndless}
          className="h-[38px] px-4 rounded-[2px] bg-[#213042] text-[#e6edf3] border border-[#2a475e] font-medium text-[14px] hover:border-[#66c0f4] hover:text-[#66c0f4] transition-colors"
        >
          {t.playEndless}
        </button>
      </div>
    </section>
  );
};
