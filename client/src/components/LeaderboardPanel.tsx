import React, { useEffect, useState } from 'react';
import type { LeaderboardResponse, LeaderboardScope, SupportedLang } from '../types';
import { formatError, getStrings } from '../i18n';
import { CloseIcon } from './Icons';

interface LeaderboardContentProps {
  lang: SupportedLang;
  scope: LeaderboardScope;
  data: LeaderboardResponse | null;
  /** Known from this device even before the server has answered */
  nickname: string | null;
  loading: boolean;
  onScopeChange: (scope: LeaderboardScope) => void;
  onSaveNickname: (nickname: string) => Promise<void>;
}

export const LeaderboardContent: React.FC<LeaderboardContentProps> = ({
  lang,
  scope,
  data,
  nickname,
  loading,
  onScopeChange,
  onSaveNickname,
}) => {
  const t = getStrings(lang);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const me = {
    currentStreak: 0,
    bestStreak: 0,
    rank: null,
    ...data?.me,
    nickname,
  };
  const entries = data?.entries ?? [];

  const openEditor = () => {
    setDraft(me.nickname ?? '');
    setSaveError(null);
    setEditing(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await onSaveNickname(trimmed);
      setEditing(false);
    } catch (err) {
      setSaveError(formatError(err, lang));
    } finally {
      setSaving(false);
    }
  };

  const showOutsideTop10 = me.rank !== null && me.rank > 10 && me.nickname !== null;

  return (
    <div className="bg-[#1b2838] border border-[#2a475e] rounded-[4px] overflow-hidden">
      {/* Header + All / TR / EN filter */}
      <div className="px-3 py-2.5 border-b border-[#2a475e] flex items-center justify-between gap-2">
        <span className="font-mono-meta text-[11px] font-medium tracking-wider text-[#8f98a0] uppercase">
          {t.leaderboardHeading}
        </span>
        <div
          role="group"
          aria-label="Leaderboard Filter"
          className="inline-flex border border-[#2a475e] rounded-[2px] bg-[#171a21] p-[1px]"
        >
          {(['all', 'tr', 'en'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onScopeChange(s)}
              className={`px-1.5 py-0.5 text-[10px] font-mono-meta rounded-[2px] transition-colors ${
                scope === s
                  ? 'bg-[#213042] text-[#66c0f4]'
                  : 'text-[#8f98a0] hover:text-[#e6edf3]'
              }`}
            >
              {s === 'all' ? t.leaderboardAll : s.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      {/* User's live status strip + compact inline nickname editor */}
      <div className="px-3 py-2.5 border-b border-[#2a475e] bg-[#171a21] space-y-2">
        <div className="flex items-center justify-between gap-2 font-mono-meta text-[11px]">
          <span className="text-[#8f98a0]">
            {t.leaderboardCurrent}:{' '}
            <strong className="text-[#e6edf3] font-medium">{me.currentStreak}</strong>
            <span className="mx-1.5">·</span>
            {t.leaderboardBest}:{' '}
            <strong className="text-[#a4d007] font-medium">{me.bestStreak}</strong>
          </span>

          {!editing && (
            <button
              type="button"
              onClick={openEditor}
              className="text-[11px] font-mono-meta text-[#66c0f4] hover:underline bg-transparent border-0 p-0 shrink-0"
            >
              {me.nickname ?? t.leaderboardSetName}
            </button>
          )}
        </div>

        {editing && (
          <form onSubmit={handleSubmit} className="space-y-1.5">
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={5}
                placeholder={t.leaderboardPlaceholder}
                aria-label={t.leaderboardSetName}
                autoFocus
                disabled={saving}
                className="flex-1 min-w-0 h-8 px-2 text-[16px] min-[1150px]:text-[13px] font-mono-meta bg-[#213042] text-[#e6edf3] placeholder-[#8f98a0] border border-[#2a475e] rounded-[2px] focus:outline-none focus:border-[#66c0f4]"
              />
              <button
                type="submit"
                disabled={saving || draft.trim().length < 3}
                className="h-8 px-2.5 rounded-[2px] bg-[#66c0f4] text-[#171a21] font-semibold text-[11px] disabled:opacity-40 shrink-0"
              >
                {t.leaderboardSave}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  setSaveError(null);
                }}
                aria-label={t.close}
                className="w-8 h-8 flex items-center justify-center rounded-[2px] border border-[#2a475e] bg-[#213042] text-[#8f98a0] hover:text-[#e6edf3] shrink-0"
              >
                <CloseIcon />
              </button>
            </div>
            {saveError && (
              <p className="m-0 text-[11px] font-mono-meta text-[#c94a4a]">{saveError}</p>
            )}
          </form>
        )}
      </div>

      {/* Top 10 compact ledger */}
      <div className="divide-y divide-[#2a475e]">
        {loading && !data ? (
          <div className="px-3 py-5 text-center font-mono-meta text-[11px] text-[#8f98a0]">
            {t.loading}
          </div>
        ) : entries.length === 0 ? (
          <div className="px-3 py-5 text-center font-mono-meta text-[11px] text-[#8f98a0]">
            {t.leaderboardEmpty}
          </div>
        ) : (
          entries.map((entry) => (
            <div
              key={`${entry.rank}-${entry.nickname}`}
              className={`px-3 py-1.5 flex items-center justify-between gap-2 text-[12px] ${
                entry.isMe ? 'bg-[#213042]' : ''
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-mono-meta text-[11px] text-[#8f98a0] w-5 shrink-0">
                  #{entry.rank}
                </span>
                <span
                  className={`truncate font-mono-meta ${
                    entry.isMe ? 'text-[#e6edf3] font-semibold' : 'text-[#e6edf3]'
                  }`}
                >
                  {entry.nickname}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono-meta text-[10px] text-[#8f98a0] uppercase">
                  {entry.lang}
                </span>
                <span
                  className={`font-mono-meta text-[12px] font-semibold min-w-[20px] text-right ${
                    entry.rank === 1 || entry.isMe ? 'text-[#a4d007]' : 'text-[#66c0f4]'
                  }`}
                >
                  {entry.streak}
                </span>
              </div>
            </div>
          ))
        )}
      </div>

      {/* User's own rank row if ranked outside Top 10 */}
      {showOutsideTop10 && (
        <div className="px-3 py-2 border-t border-[#2a475e] bg-[#213042] flex items-center justify-between gap-2 text-[12px]">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-mono-meta text-[11px] text-[#8f98a0] shrink-0">
              #{me.rank}
            </span>
            <span className="truncate font-mono-meta text-[#e6edf3] font-semibold">
              {me.nickname}
            </span>
          </div>
          <span className="font-mono-meta text-[12px] font-semibold text-[#a4d007] shrink-0">
            {me.bestStreak}
          </span>
        </div>
      )}
    </div>
  );
};

interface LeaderboardModalProps extends LeaderboardContentProps {
  open: boolean;
  onClose: () => void;
}

export const LeaderboardModal: React.FC<LeaderboardModalProps> = ({
  open,
  onClose,
  ...contentProps
}) => {
  const t = getStrings(contentProps.lang);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.leaderboardTitle}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-[#0d1117]/80 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-[360px] space-y-2">
        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="w-7 h-7 flex items-center justify-center rounded-[2px] border border-[#2a475e] bg-[#213042] text-[#8f98a0] hover:text-[#e6edf3]"
          >
            <CloseIcon />
          </button>
        </div>
        <LeaderboardContent {...contentProps} />
      </div>
    </div>
  );
};
