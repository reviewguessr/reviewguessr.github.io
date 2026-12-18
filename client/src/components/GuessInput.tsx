import React, { useEffect, useRef, useState } from 'react';
import type { SearchGameItem, SupportedLang, WrongGuessEntry } from '../types';
import { searchSteamGames } from '../api';
import { getStrings } from '../i18n';
import { CloseIcon, SearchIcon } from './Icons';

interface GuessInputProps {
  lang: SupportedLang;
  attemptsUsed: number;
  maxAttempts: number;
  wrongGuesses: WrongGuessEntry[];
  submitting: boolean;
  onGuess: (game: SearchGameItem) => void;
  onSkip: () => void;
}

export const GuessInput: React.FC<GuessInputProps> = ({
  lang,
  attemptsUsed,
  maxAttempts,
  wrongGuesses,
  submitting,
  onGuess,
  onSkip,
}) => {
  const t = getStrings(lang);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchGameItem[]>([]);
  const [selectedGame, setSelectedGame] = useState<SearchGameItem | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [open, setOpen] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const excludedAppIds = wrongGuesses
    .map((w) => w.appid)
    .filter((id): id is number => id !== null);

  // Debounced server fuzzy search
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setOpen(false);
      setActiveIndex(-1);
      return;
    }

    // If user just picked a game from dropdown, don't immediately re-open
    if (selectedGame && selectedGame.name === query) {
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      const items = await searchSteamGames(trimmed, excludedAppIds);
      if (cancelled) return;
      setResults(items);
      setOpen(true);
      setActiveIndex(items.length > 0 ? 0 : -1);
    }, 90);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, wrongGuesses.length]);

  // Close dropdown on outside click
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const chooseItem = (item: SearchGameItem) => {
    setSelectedGame(item);
    setQuery(item.name);
    setOpen(false);
    setActiveIndex(-1);
    inputRef.current?.focus();
  };

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (submitting) return;

    const target = selectedGame ?? (open && activeIndex >= 0 ? results[activeIndex] : results[0]);
    if (!target) return;

    onGuess(target);
    setQuery('');
    setSelectedGame(null);
    setResults([]);
    setOpen(false);
    setActiveIndex(-1);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      if (results.length > 0) {
        e.preventDefault();
        setOpen(true);
        setActiveIndex((prev) => (prev + 1) % results.length);
      }
    } else if (e.key === 'ArrowUp') {
      if (results.length > 0) {
        e.preventDefault();
        setOpen(true);
        setActiveIndex((prev) => (prev <= 0 ? results.length - 1 : prev - 1));
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      setActiveIndex(-1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (open && activeIndex >= 0 && results[activeIndex]) {
        const picked = results[activeIndex];
        onGuess(picked);
        setQuery('');
        setSelectedGame(null);
        setResults([]);
        setOpen(false);
        setActiveIndex(-1);
      } else if (selectedGame) {
        handleSubmit();
      } else if (results.length > 0) {
        const picked = results[0];
        onGuess(picked);
        setQuery('');
        setSelectedGame(null);
        setResults([]);
        setOpen(false);
        setActiveIndex(-1);
      }
    }
  };

  const isFinalAttempt = attemptsUsed + 1 >= maxAttempts;

  return (
    <div ref={containerRef} className="space-y-3">
      <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1 min-w-0">
          <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8f98a0] pointer-events-none" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedGame(null);
            }}
            onFocus={() => {
              if (query.trim() && results.length > 0 && !selectedGame) {
                setOpen(true);
              }
            }}
            onKeyDown={handleKeyDown}
            disabled={submitting}
            autoComplete="off"
            spellCheck={false}
            placeholder={t.searchPlaceholder}
            aria-label={t.searchPlaceholder}
            aria-expanded={open}
            aria-autocomplete="list"
            className="w-full h-[42px] pl-9 pr-3 text-[16px] bg-[#213042] text-[#e6edf3] placeholder-[#8f98a0] border border-[#2a475e] rounded-[2px] focus:outline-none focus:border-[#66c0f4]"
          />

          {/* Autocomplete dropdown */}
          {open && (
            <ul
              role="listbox"
              className="absolute z-30 left-0 right-0 mt-1 max-h-[264px] overflow-y-auto bg-[#213042] border border-[#2a475e] rounded-[2px] m-0 p-0 list-none"
            >
              {results.length === 0 ? (
                <li className="px-3 py-2.5 text-[13px] text-[#8f98a0]">{t.noMatches}</li>
              ) : (
                results.map((item, idx) => {
                  const isHighlighted = idx === activeIndex;
                  return (
                    <li
                      key={item.appid}
                      role="option"
                      aria-selected={isHighlighted}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        chooseItem(item);
                      }}
                      className={`px-3 py-2 flex items-center justify-between gap-2 cursor-pointer text-[14px] border-b border-[#2a475e] last:border-b-0 ${
                        isHighlighted
                          ? 'bg-[#1b2838] text-[#66c0f4]'
                          : 'text-[#e6edf3] hover:bg-[#1b2838]'
                      }`}
                    >
                      <span className="truncate">{item.name}</span>
                      {item.releaseYear && (
                        <span className="font-mono-meta text-[12px] text-[#8f98a0] shrink-0">
                          {item.releaseYear}
                        </span>
                      )}
                    </li>
                  );
                })
              )}
            </ul>
          )}
        </div>

        <div className="flex gap-2 shrink-0">
          <button
            type="submit"
            disabled={submitting || (!selectedGame && results.length === 0)}
            className="flex-1 sm:flex-initial h-[42px] px-4 rounded-[2px] bg-[#66c0f4] text-[#171a21] font-semibold text-[14px] disabled:opacity-40 hover:bg-[#7ccbf7] transition-colors whitespace-nowrap"
          >
            {t.guessBtn}
          </button>

          <button
            type="button"
            disabled={submitting}
            onClick={onSkip}
            className="flex-1 sm:flex-initial h-[42px] px-3.5 rounded-[2px] bg-[#213042] text-[#e6edf3] border border-[#2a475e] font-medium text-[14px] hover:border-[#66c0f4] hover:text-[#66c0f4] disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            {isFinalAttempt ? t.giveUpBtn : t.skipClueBtn}
          </button>
        </div>
      </form>

      {/* Wrong guess strike-through pills */}
      {wrongGuesses.length > 0 && (
        <div className="flex flex-wrap gap-1.5" aria-label="Previous guesses">
          {wrongGuesses.map((entry, idx) => (
            <span
              key={`${entry.appid ?? 'skip'}-${idx}`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#1b2838] border border-[#2a475e] rounded-[2px] text-[12px] text-[#8f98a0]"
            >
              <CloseIcon className="text-[#c94a4a] shrink-0" />
              <span className="line-through">{entry.name}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
};
