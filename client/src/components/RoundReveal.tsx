import React, { useEffect } from 'react';
import type { GameMode, RevealPayload, SupportedLang } from '../types';
import { formatGenre, formatNumber, formatReviewDate, getStrings } from '../i18n';
import {
  CheckIcon,
  CloseIcon,
  ExternalLinkIcon,
  FlagIcon,
  SteamThumbDownIcon,
  SteamThumbUpIcon,
} from './Icons';

interface RoundRevealProps {
  mode: GameMode;
  lang: SupportedLang;
  won: boolean;
  attemptsUsed: number;
  maxAttempts: number;
  reveal: RevealPayload;
  isLastDailyRound: boolean;
  reported: boolean;
  onReport: () => void;
  onNext: () => void;
}

export const RoundReveal: React.FC<RoundRevealProps> = ({
  mode,
  lang,
  won,
  attemptsUsed,
  maxAttempts,
  reveal,
  isLastDailyRound,
  reported,
  onReport,
  onNext,
}) => {
  const t = getStrings(lang);

  // Enter shortcut to advance to Next Round
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Holding the Enter that sent the guess must not skip the answer
      if (e.key !== 'Enter' || e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'A') return;
      e.preventDefault();
      onNext();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onNext]);

  const nextLabel =
    mode === 'daily'
      ? isLastDailyRound
        ? t.viewSummary
        : t.nextRound
      : t.nextGame;

  return (
    <section
      aria-label="Round Result"
      className="bg-[#1b2838] border border-[#2a475e] rounded-[4px] overflow-hidden"
    >
      {/* Result status & game title strip */}
      <div className="px-4 py-3 border-b border-[#2a475e] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {won ? (
            <span className="inline-flex items-center gap-1.5 text-[#a4d007] font-mono-meta text-[12px] font-semibold uppercase tracking-wide">
              <CheckIcon />
              {t.correct}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[#c94a4a] font-mono-meta text-[12px] font-semibold uppercase tracking-wide">
              <CloseIcon />
              {t.missed}
            </span>
          )}
          <span className="text-[#8f98a0] font-mono-meta text-[12px]">·</span>
          <span className="font-mono-meta text-[12px] text-[#8f98a0]">
            {t.attemptsLabel(attemptsUsed, maxAttempts)}
          </span>
        </div>

        <a
          href={reveal.steamUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-[12px] font-mono-meta text-[#66c0f4] hover:underline"
        >
          <span>{t.steamStore}</span>
          <ExternalLinkIcon />
        </a>
      </div>

      {/* Steam header.jpg + Game Metadata */}
      <div className="p-4 sm:p-5 border-b border-[#2a475e] flex flex-col sm:flex-row gap-4">
        <img
          src={reveal.headerImage}
          alt={reveal.name}
          className="w-full sm:w-[230px] aspect-[460/215] object-cover rounded-[2px] border border-[#2a475e] bg-[#0d1117] shrink-0"
        />

        <div className="flex flex-col justify-between gap-3 min-w-0 flex-1">
          <div className="space-y-1.5">
            <h2 className="m-0 text-[20px] font-semibold text-[#e6edf3] leading-tight">
              {reveal.name}
            </h2>
            <div className="flex flex-wrap items-center gap-1.5">
              {reveal.releaseYear && (
                <span className="font-mono-meta text-[12px] text-[#8f98a0] mr-1">
                  {reveal.releaseYear}
                </span>
              )}
              {reveal.genres.map((g) => (
                <span
                  key={g}
                  className="px-2 py-0.5 text-[11px] font-mono-meta bg-[#213042] border border-[#2a475e] rounded-[2px] text-[#e6edf3]"
                >
                  {formatGenre(g, lang)}
                </span>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono-meta text-[12px]">
            <div>
              <span className="text-[#8f98a0]">{t.inGameNow}: </span>
              <span className="text-[#66c0f4]">
                {reveal.livePlayerCount !== null
                  ? formatNumber(reveal.livePlayerCount, lang)
                  : t.unavailable}
              </span>
            </div>
            <div>
              <span className="text-[#8f98a0]">{t.storePrice}: </span>
              <span className="text-[#e6edf3]">
                {reveal.isFree ? t.freeToPlay : reveal.priceFormatted || t.unavailable}
              </span>
              {reveal.discountPercent > 0 && (
                <span className="ml-1.5 text-[#a4d007]">-{reveal.discountPercent}%</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Unredacted original review */}
      <div className="px-4 py-4 sm:px-5 sm:py-5 border-b border-[#2a475e]">
        <div className="flex items-center gap-2 mb-2.5 font-mono-meta text-[11px] text-[#8f98a0]">
          {reveal.votedUp ? <SteamThumbUpIcon size={18} /> : <SteamThumbDownIcon size={18} />}
          <span className={reveal.votedUp ? 'text-[#a4d007]' : 'text-[#c94a4a]'}>
            {reveal.votedUp ? t.recommended : t.notRecommended}
          </span>
          <span>·</span>
          <span>{t.hrsOnRecord(formatNumber(reveal.playtimeHours, lang))}</span>
          <span>·</span>
          <span>{t.posted(formatReviewDate(reveal.timestampCreated, lang))}</span>
        </div>
        <p className="m-0 font-serif-review text-[19px] sm:text-[20px] leading-[1.55] text-[#e6edf3] whitespace-pre-line">
          {reveal.rawText}
        </p>
      </div>

      {/* Action footer */}
      <div className="px-4 py-3 flex items-center justify-between gap-3">
        <button
          type="button"
          disabled={reported}
          onClick={onReport}
          className="inline-flex items-center gap-1.5 text-[12px] text-[#8f98a0] hover:text-[#e6edf3] disabled:opacity-50 bg-transparent border-0 p-0 transition-colors"
        >
          <FlagIcon />
          <span>{reported ? t.reported : t.reportBadReview}</span>
        </button>

        <button
          type="button"
          onClick={onNext}
          className="h-[38px] px-4 rounded-[2px] bg-[#66c0f4] text-[#171a21] font-semibold text-[14px] hover:bg-[#7ccbf7] transition-colors inline-flex items-center gap-2"
        >
          <span>{nextLabel}</span>
          <span className="font-mono-meta text-[11px] opacity-75">Enter</span>
        </button>
      </div>
    </section>
  );
};
