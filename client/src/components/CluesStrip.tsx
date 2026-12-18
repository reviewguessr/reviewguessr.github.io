import React, { useEffect, useState } from 'react';
import type { CluePayload, SupportedLang } from '../types';
import { apiUrl } from '../api';
import { formatGenre, formatNumber, formatReviewDate, getStrings } from '../i18n';
import {
  ImageIcon,
  LockIcon,
  PulseIcon,
  QuoteIcon,
  SteamThumbDownIcon,
  SteamThumbUpIcon,
  TagIcon,
} from './Icons';

interface CluesStripProps {
  clues: CluePayload[];
  lang: SupportedLang;
  disableCopy?: boolean;
}

export const CluesStrip: React.FC<CluesStripProps> = ({
  clues,
  lang,
  disableCopy = false,
}) => {
  const t = getStrings(lang);
  const [selectedClueIndex, setSelectedClueIndex] = useState<number | null>(null);

  // Auto-select the newest unlocked clue whenever a new clue arrives
  useEffect(() => {
    if (clues.length > 0) {
      setSelectedClueIndex(clues[clues.length - 1].index);
    } else {
      setSelectedClueIndex(null);
    }
  }, [clues.length]);

  const clueMap = new Map<number, CluePayload>();
  for (const c of clues) clueMap.set(c.index, c);

  const slots = [
    { index: 1, label: t.clueTags, shortLabel: t.clueTags.replace(/^\d+\.\s*/, ''), icon: TagIcon },
    { index: 2, label: t.clueLive, shortLabel: t.clueLive.replace(/^\d+\.\s*/, ''), icon: PulseIcon },
    { index: 3, label: t.clueImage, shortLabel: t.clueImage.replace(/^\d+\.\s*/, ''), icon: ImageIcon },
    { index: 4, label: t.clueQuote, shortLabel: t.clueQuote.replace(/^\d+\.\s*/, ''), icon: QuoteIcon },
  ];

  const activeClue = selectedClueIndex ? clueMap.get(selectedClueIndex) ?? null : null;

  return (
    <section aria-label="Progressive Clues" className="space-y-2">
      {/* Compact horizontal row of 4 clue slots */}
      <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
        {slots.map(({ index, label, shortLabel, icon: Icon }) => {
          const unlocked = clueMap.has(index);
          const isSelected = selectedClueIndex === index;

          return (
            <button
              key={index}
              type="button"
              disabled={!unlocked}
              onClick={() => unlocked && setSelectedClueIndex(isSelected ? null : index)}
              className={`h-9 px-1.5 sm:px-2 rounded-[2px] border text-[11px] sm:text-[12px] font-mono-meta flex items-center justify-center gap-1 sm:gap-1.5 transition-colors ${
                unlocked
                  ? isSelected
                    ? 'bg-[#213042] border-[#66c0f4] text-[#66c0f4]'
                    : 'bg-[#1b2838] border-[#2a475e] text-[#e6edf3] hover:border-[#66c0f4]'
                  : 'bg-[#171a21] border-[#2a475e] text-[#8f98a0] opacity-60'
              }`}
            >
              {unlocked ? (
                <Icon className="shrink-0" />
              ) : (
                <LockIcon className="shrink-0" />
              )}
              <span className="hidden min-[440px]:inline truncate">{label}</span>
              <span className="min-[440px]:hidden truncate">{shortLabel}</span>
            </button>
          );
        })}
      </div>

      {/* Active clue flat readout (no nested cardmania) */}
      {activeClue && (
        <div className="bg-[#1b2838] border border-[#2a475e] rounded-[4px] px-4 py-3.5">
          {activeClue.type === 'metadata' && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono-meta text-[12px] text-[#8f98a0] mr-1">
                {t.releaseYear}:{' '}
                <strong className="text-[#e6edf3] font-medium">
                  {activeClue.releaseYear ?? t.unavailable}
                </strong>
              </span>
              {activeClue.genres.map((genre) => (
                <span
                  key={genre}
                  className="px-2 py-0.5 text-[12px] font-mono-meta bg-[#213042] border border-[#2a475e] rounded-[2px] text-[#e6edf3]"
                >
                  {formatGenre(genre, lang)}
                </span>
              ))}
            </div>
          )}

          {activeClue.type === 'live_steam' && (
            <div className="flex flex-wrap items-center justify-between gap-3 font-mono-meta text-[13px]">
              <div className="flex items-center gap-2">
                <span className="text-[#8f98a0]">{t.inGameNow}:</span>
                <span className="text-[#66c0f4] font-medium">
                  {activeClue.livePlayerCount !== null
                    ? formatNumber(activeClue.livePlayerCount, lang)
                    : t.unavailable}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[#8f98a0]">{t.storePrice}:</span>
                <span className="text-[#e6edf3] font-medium">
                  {activeClue.isFree
                    ? t.freeToPlay
                    : activeClue.priceFormatted || t.unavailable}
                </span>
                {activeClue.discountPercent > 0 && (
                  <span className="px-1.5 py-0.5 text-[11px] bg-[#213042] border border-[#2a475e] rounded-[2px] text-[#a4d007]">
                    -{activeClue.discountPercent}%
                  </span>
                )}
              </div>
            </div>
          )}

          {activeClue.type === 'screenshot' && (
            <div className="flex justify-center">
              <img
                src={apiUrl(activeClue.imageUrl)}
                alt="Blurred gameplay frame"
                className="w-full max-h-[260px] object-cover rounded-[2px] border border-[#2a475e] bg-[#0d1117]"
              />
            </div>
          )}

          {activeClue.type === 'second_review' &&
            (activeClue.review ? (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 font-mono-meta text-[11px] text-[#8f98a0]">
                  {activeClue.review.votedUp ? (
                    <SteamThumbUpIcon size={18} />
                  ) : (
                    <SteamThumbDownIcon size={18} />
                  )}
                  <span
                    className={
                      activeClue.review.votedUp ? 'text-[#a4d007]' : 'text-[#c94a4a]'
                    }
                  >
                    {activeClue.review.votedUp ? t.recommended : t.notRecommended}
                  </span>
                  <span>·</span>
                  <span>
                    {t.hrsOnRecord(formatNumber(activeClue.review.playtimeHours, lang))}
                  </span>
                  <span>·</span>
                  <span>{formatReviewDate(activeClue.review.timestampCreated, lang)}</span>
                </div>
                <p
                  className={`m-0 font-serif-review text-[18px] leading-[1.5] text-[#e6edf3] whitespace-pre-line ${
                    disableCopy ? 'select-none' : ''
                  }`}
                >
                  {activeClue.review.segments.map((seg, idx) => {
                    if (seg.type === 'text') {
                      return <React.Fragment key={idx}>{seg.value}</React.Fragment>;
                    }
                    const widthEm = Math.max(2.0, Math.min(11, seg.length * 0.52));
                    return (
                      <span
                        key={idx}
                        className="redacted-bar"
                        style={{ width: `${widthEm}em` }}
                        aria-label="Redacted"
                      />
                    );
                  })}
                </p>
              </div>
            ) : (
              <p className="m-0 text-[13px] text-[#8f98a0]">{t.noSecondReview}</p>
            ))}
        </div>
      )}
    </section>
  );
};
