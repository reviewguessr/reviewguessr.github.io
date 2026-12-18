import React, { useCallback, useEffect, useState } from 'react';
import type {
  DailyResponse,
  EndlessResponse,
  GameMode,
  RoundPlayState,
  SearchGameItem,
  SupportedLang,
} from './types';
import { apiUrl, fetchCluesUpTo, fetchDaily, fetchEndless, reportReview, submitGuess } from './api';
import { getStrings } from './i18n';
import {
  getInitialLang,
  loadDailyProgress,
  loadStats,
  recordDailyCompletion,
  recordEndlessResult,
  saveDailyProgress,
  saveLang,
  type PlayerStats,
} from './storage';
import { TopBar } from './components/TopBar';
import { ReviewEvidence } from './components/ReviewEvidence';
import { CluesStrip } from './components/CluesStrip';
import { GuessInput } from './components/GuessInput';
import { RoundReveal } from './components/RoundReveal';
import { DailySummary } from './components/DailySummary';
import { StatsModal } from './components/StatsModal';

const MAX_ATTEMPTS = 5;

function createEmptyRoundState(): RoundPlayState {
  return {
    status: 'playing',
    attempts: 0,
    wrongGuesses: [],
    clues: [],
    reveal: null,
    reported: false,
  };
}

export const App: React.FC = () => {
  const [mode, setMode] = useState<GameMode>('daily');
  const [lang, setLang] = useState<SupportedLang>(() => getInitialLang());

  const [dailyData, setDailyData] = useState<DailyResponse | null>(null);
  const [dailyRoundIndex, setDailyRoundIndex] = useState(0);
  const [dailyRounds, setDailyRounds] = useState<Record<number, RoundPlayState>>({});
  const [showDailySummary, setShowDailySummary] = useState(false);

  const [endlessData, setEndlessData] = useState<EndlessResponse | null>(null);
  const [endlessRoundState, setEndlessRoundState] = useState<RoundPlayState>(createEmptyRoundState);

  const [loading, setLoading] = useState(true);
  const [slowLoading, setSlowLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statsOpen, setStatsOpen] = useState(false);
  const [stats, setStats] = useState<PlayerStats>(() => loadStats());

  const t = getStrings(lang);

  // Show Render Free cold-start message if initial load exceeds 3 seconds
  useEffect(() => {
    if (!loading) {
      setSlowLoading(false);
      return;
    }
    const timer = setTimeout(() => setSlowLoading(true), 3000);
    return () => clearTimeout(timer);
  }, [loading]);

  // Load Daily Challenge whenever lang changes or returning to daily
  const loadDailyMode = useCallback(async (targetLang: SupportedLang) => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchDaily(targetLang);
      setDailyData(data);

      const saved = loadDailyProgress(data.challengeDate, targetLang);
      if (saved) {
        // Hydrate any unlocked clues for in-progress rounds so Clue 3 imageUrl uses fresh token
        const hydratedRounds: Record<number, RoundPlayState> = { ...saved.rounds };
        for (let i = 0; i < data.rounds.length; i++) {
          const st = hydratedRounds[i];
          if (st && st.status === 'playing' && st.attempts > 0 && st.clues.length < st.attempts) {
            const freshClues = await fetchCluesUpTo(data.rounds[i].roundToken, st.attempts);
            hydratedRounds[i] = { ...st, clues: freshClues };
          } else if (st && st.clues.length > 0) {
            // Ensure clue 3 URL points to current session's valid token with API_BASE
            hydratedRounds[i] = {
              ...st,
              clues: st.clues.map((c) =>
                c.type === 'screenshot'
                  ? {
                      ...c,
                      imageUrl: apiUrl(
                        `/api/clue-image/${encodeURIComponent(data.rounds[i].roundToken)}`
                      ),
                    }
                  : c
              ),
            };
          }
        }
        setDailyRounds(hydratedRounds);
        setDailyRoundIndex(Math.min(saved.currentRoundIndex, Math.max(0, data.rounds.length - 1)));
        setShowDailySummary(saved.showSummary);
      } else {
        setDailyRounds({});
        setDailyRoundIndex(0);
        setShowDailySummary(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Daily Challenge');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadNextEndlessRound = useCallback(async (targetLang: SupportedLang) => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchEndless(targetLang);
      setEndlessData(data);
      setEndlessRoundState(createEmptyRoundState());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Endless round');
    } finally {
      setLoading(false);
    }
  }, []);

  // Initial load & mode/lang transitions
  useEffect(() => {
    if (mode === 'daily') {
      void loadDailyMode(lang);
    } else {
      void loadNextEndlessRound(lang);
    }
  }, [mode, lang, loadDailyMode, loadNextEndlessRound]);

  // Persist Daily progress to localStorage
  useEffect(() => {
    if (!dailyData) return;
    saveDailyProgress({
      challengeDate: dailyData.challengeDate,
      lang: dailyData.lang,
      currentRoundIndex: dailyRoundIndex,
      showSummary: showDailySummary,
      rounds: dailyRounds,
    });
  }, [dailyData, dailyRoundIndex, showDailySummary, dailyRounds]);

  const handleLangChange = (nextLang: SupportedLang) => {
    if (nextLang === lang) return;
    saveLang(nextLang);
    setLang(nextLang);
  };

  const handleModeChange = (nextMode: GameMode) => {
    if (nextMode === mode) return;
    setMode(nextMode);
  };

  const activeRound =
    mode === 'daily' ? dailyData?.rounds[dailyRoundIndex] ?? null : endlessData;

  const activeState: RoundPlayState =
    mode === 'daily'
      ? dailyRounds[dailyRoundIndex] ?? createEmptyRoundState()
      : endlessRoundState;

  const updateActiveRoundState = (updater: (prev: RoundPlayState) => RoundPlayState) => {
    if (mode === 'daily') {
      setDailyRounds((prev) => {
        const curr = prev[dailyRoundIndex] ?? createEmptyRoundState();
        const next = updater(curr);
        const updatedAll = { ...prev, [dailyRoundIndex]: next };

        // Check if all 5 daily rounds are now finished -> record completion stats
        if (dailyData && next.status !== 'playing') {
          const total = dailyData.rounds.length;
          const allDone = Array.from({ length: total }, (_, idx) => updatedAll[idx]).every(
            (r) => r && r.status !== 'playing'
          );
          if (allDone) {
            const wonCount = Array.from({ length: total }, (_, idx) => updatedAll[idx]).filter(
              (r) => r?.status === 'won'
            ).length;
            setStats(recordDailyCompletion(dailyData.challengeDate, wonCount, total));
          }
        }
        return updatedAll;
      });
    } else {
      setEndlessRoundState((prev) => {
        const next = updater(prev);
        if (prev.status === 'playing' && next.status !== 'playing') {
          setStats(recordEndlessResult(next.status === 'won'));
        }
        return next;
      });
    }
  };

  const handleGuessOrSkip = async (game?: SearchGameItem) => {
    if (!activeRound || activeState.status !== 'playing' || submitting) return;
    const nextAttempt = activeState.attempts + 1;
    setSubmitting(true);
    setError(null);

    try {
      const res = await submitGuess({
        roundToken: activeRound.roundToken,
        guessedAppId: game?.appid,
        skip: !game,
        attemptNumber: nextAttempt,
      });

      updateActiveRoundState((prev) => {
        if (res.status === 'won') {
          return {
            ...prev,
            status: 'won',
            attempts: nextAttempt,
            reveal: res.reveal ?? null,
          };
        }

        const wrongEntry = game
          ? { appid: game.appid, name: game.name }
          : { appid: null, name: t.skippedLabel };

        if (res.status === 'lost') {
          return {
            ...prev,
            status: 'lost',
            attempts: nextAttempt,
            wrongGuesses: [...prev.wrongGuesses, wrongEntry],
            reveal: res.reveal ?? null,
          };
        }

        const nextClues =
          res.unlockedClue && !prev.clues.some((c) => c.index === res.unlockedClue!.index)
            ? [...prev.clues, res.unlockedClue]
            : prev.clues;

        return {
          ...prev,
          attempts: nextAttempt,
          wrongGuesses: [...prev.wrongGuesses, wrongEntry],
          clues: nextClues,
        };
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit guess');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReport = async () => {
    if (!activeRound || activeState.reported) return;
    const ok = await reportReview({
      roundToken: activeRound.roundToken,
      reviewId: activeState.reveal?.reviewId,
      reason: 'bad_review',
    });
    if (ok) {
      updateActiveRoundState((prev) => ({ ...prev, reported: true }));
    }
  };

  const handleNext = useCallback(() => {
    if (mode === 'daily') {
      const total = dailyData?.rounds.length ?? 5;
      if (dailyRoundIndex + 1 < total) {
        setDailyRoundIndex(dailyRoundIndex + 1);
      } else {
        setShowDailySummary(true);
      }
    } else {
      void loadNextEndlessRound(lang);
    }
  }, [mode, dailyData, dailyRoundIndex, lang, loadNextEndlessRound]);

  const handleSelectDailyRound = (idx: number) => {
    if (mode !== 'daily') setMode('daily');
    setShowDailySummary(false);
    setDailyRoundIndex(idx);
  };

  const isLastDailyRound =
    mode === 'daily' && dailyData !== null && dailyRoundIndex === dailyData.rounds.length - 1;

  return (
    <div className="min-h-dvh flex flex-col bg-[#171a21] text-[#e6edf3]">
      <TopBar
        mode={mode}
        lang={lang}
        challengeNumber={dailyData?.challengeNumber ?? null}
        currentRoundIndex={dailyRoundIndex}
        dailyRoundStates={dailyRounds}
        endlessStreak={stats.endlessCurrentStreak}
        onModeChange={handleModeChange}
        onLangChange={handleLangChange}
        onSelectDailyRound={handleSelectDailyRound}
        onOpenStats={() => setStatsOpen(true)}
      />

      <main className="flex-1 w-full max-w-[680px] mx-auto px-3 sm:px-4 py-5 sm:py-7 flex flex-col gap-4">
        {/* Mobile-only compact round pips or endless streak row */}
        <div className="flex sm:hidden items-center justify-between">
          {mode === 'daily' ? (
            <div className="flex items-center gap-1.5">
              {[0, 1, 2, 3, 4].map((idx) => {
                const st = dailyRounds[idx]?.status ?? 'playing';
                const isActive = idx === dailyRoundIndex && !showDailySummary;
                let cls = 'bg-[#1b2838] text-[#8f98a0] border-[#2a475e]';
                if (st === 'won') cls = 'bg-[#a4d007] text-[#171a21] border-[#a4d007] font-semibold';
                else if (st === 'lost') cls = 'bg-[#c94a4a] text-[#e6edf3] border-[#c94a4a] font-semibold';
                else if (isActive) cls = 'bg-[#213042] text-[#66c0f4] border-[#66c0f4] font-semibold';

                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSelectDailyRound(idx)}
                    className={`w-[24px] h-[24px] rounded-[2px] border font-mono-meta text-[11px] flex items-center justify-center ${cls}`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          ) : (
            <span className="font-mono-meta text-[12px] text-[#8f98a0]">
              {t.streakShort(stats.endlessCurrentStreak)}
            </span>
          )}

          {mode === 'daily' && dailyData && (
            <span className="font-mono-meta text-[11px] text-[#8f98a0]">
              #{dailyData.challengeNumber} · {dailyData.challengeDate}
            </span>
          )}
        </div>

        {loading ? (
          <div className="bg-[#1b2838] border border-[#2a475e] rounded-[4px] px-5 py-12 text-center font-mono-meta text-[13px] text-[#8f98a0]">
            {slowLoading ? t.wakingServer : t.loading}
          </div>
        ) : error && !activeRound ? (
          <div className="bg-[#1b2838] border border-[#2a475e] rounded-[4px] px-5 py-8 text-center space-y-3">
            <p className="m-0 text-[14px] text-[#c94a4a] font-mono-meta">{error}</p>
            <button
              type="button"
              onClick={() =>
                mode === 'daily' ? void loadDailyMode(lang) : void loadNextEndlessRound(lang)
              }
              className="h-9 px-4 rounded-[2px] bg-[#213042] border border-[#2a475e] text-[13px] text-[#e6edf3] hover:border-[#66c0f4]"
            >
              {t.retry}
            </button>
          </div>
        ) : mode === 'daily' && showDailySummary && dailyData ? (
          <DailySummary
            challengeNumber={dailyData.challengeNumber}
            lang={lang}
            rounds={dailyRounds}
            stats={stats}
            onReviewRound={(idx) => {
              setShowDailySummary(false);
              setDailyRoundIndex(idx);
            }}
            onPlayEndless={() => setMode('endless')}
          />
        ) : activeRound ? (
          <>
            {activeState.status === 'playing' ? (
              <>
                <ReviewEvidence
                  review={activeRound.review}
                  lang={lang}
                  attemptLabel={t.attemptCounter(activeState.attempts + 1, MAX_ATTEMPTS)}
                />

                <CluesStrip clues={activeState.clues} lang={lang} />

                <GuessInput
                  lang={lang}
                  attemptsUsed={activeState.attempts}
                  maxAttempts={MAX_ATTEMPTS}
                  wrongGuesses={activeState.wrongGuesses}
                  submitting={submitting}
                  onGuess={(g) => void handleGuessOrSkip(g)}
                  onSkip={() => void handleGuessOrSkip(undefined)}
                />

                {error && (
                  <p className="m-0 text-[12px] font-mono-meta text-[#c94a4a]">{error}</p>
                )}
              </>
            ) : activeState.reveal ? (
              <RoundReveal
                mode={mode}
                lang={lang}
                won={activeState.status === 'won'}
                attemptsUsed={activeState.attempts}
                maxAttempts={MAX_ATTEMPTS}
                reveal={activeState.reveal}
                isLastDailyRound={isLastDailyRound}
                reported={activeState.reported}
                onReport={() => void handleReport()}
                onNext={handleNext}
              />
            ) : null}
          </>
        ) : null}
      </main>

      <footer className="w-full py-4 px-4 text-center">
        <p className="m-0 text-[12px] text-[#8f98a0]">{t.footer}</p>
      </footer>

      <StatsModal
        open={statsOpen}
        lang={lang}
        stats={stats}
        onClose={() => setStatsOpen(false)}
      />
    </div>
  );
};

export default App;
