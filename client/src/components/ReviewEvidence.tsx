import React from 'react';
import type { ClientReviewSnippet, SupportedLang } from '../types';
import { formatNumber, formatReviewDate, getStrings } from '../i18n';
import { SteamThumbDownIcon, SteamThumbUpIcon } from './Icons';

interface ReviewEvidenceProps {
  review: ClientReviewSnippet;
  lang: SupportedLang;
  attemptLabel?: string;
  disableCopy?: boolean;
}

export const ReviewEvidence: React.FC<ReviewEvidenceProps> = ({
  review,
  lang,
  attemptLabel,
  disableCopy = false,
}) => {
  const t = getStrings(lang);
  const formattedHours = formatNumber(review.playtimeHours, lang);
  const formattedDate = formatReviewDate(review.timestampCreated, lang);

  return (
    <section
      aria-label="Steam Review Evidence"
      className="bg-[#1b2838] border border-[#2a475e] rounded-[4px]"
    >
      {/* Top metadata row (monospace, tabular-nums) */}
      <div className="px-4 py-3 border-b border-[#2a475e] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          {review.votedUp ? (
            <SteamThumbUpIcon size={24} className="shrink-0" />
          ) : (
            <SteamThumbDownIcon size={24} className="shrink-0" />
          )}
          <div className="font-mono-meta text-[12px] leading-snug flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span
              className={
                review.votedUp ? 'text-[#a4d007] font-medium' : 'text-[#c94a4a] font-medium'
              }
            >
              {review.votedUp ? t.recommended : t.notRecommended}
            </span>
            <span className="inline-flex items-center gap-2 text-[#e6edf3]">
              <span className="text-[#8f98a0]" aria-hidden="true">
                ·
              </span>
              <span>{t.hrsOnRecord(formattedHours)}</span>
            </span>
            <span className="inline-flex items-center gap-2 text-[#8f98a0]">
              <span aria-hidden="true">·</span>
              <span>{t.posted(formattedDate)}</span>
            </span>
          </div>
        </div>

        {attemptLabel && (
          <span className="font-mono-meta text-[11px] text-[#8f98a0] shrink-0">
            {attemptLabel}
          </span>
        )}
      </div>

      {/* Main body: Newsreader serif with solid blackout bars */}
      <div className="px-5 py-6 sm:px-6 sm:py-7">
        <blockquote
          className={`m-0 font-serif-review text-[20px] sm:text-[22px] leading-[1.55] text-[#e6edf3] whitespace-pre-line break-words ${
            disableCopy ? 'select-none' : ''
          }`}
        >
          {review.segments.map((seg, i) => {
            if (seg.type === 'text') {
              return <React.Fragment key={i}>{seg.value}</React.Fragment>;
            }
            const widthEm = Math.max(2.2, Math.min(12.5, seg.length * 0.54));
            return (
              <span
                key={i}
                className="redacted-bar"
                style={{ width: `${widthEm}em` }}
                aria-label="Redacted"
                title="Redacted"
              />
            );
          })}
        </blockquote>
      </div>
    </section>
  );
};
