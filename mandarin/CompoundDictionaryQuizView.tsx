import React, { useState, useEffect, useMemo, useCallback } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  XCircle,
  HelpCircle,
  GraduationCap,
  Volume2,
  RotateCcw,
  SkipBack,
  SkipForward,
  Target,
  Sparkles,
  Trophy,
  AlertTriangle,
  Play,
  ArrowRight,
  X,
  Layers,
  RefreshCw,
} from "lucide-react";
import { CustomCompoundEntry, AudioSettings } from "../types";
import { ttsEngine } from "../utils/speechSynthesis";
import {
  CompoundQuizSessionSize,
  CompoundQuizCard,
  CompoundQuizTrackerStats,
  getCompoundQuizEligibilityBreakdown,
  getCompoundQuizTrackerStats,
  loadSavedQuizCardCountPref,
  saveQuizCardCountPref,
  buildCompoundQuizSession,
  recordCompoundQuizOutcome,
  resetCompoundQuizLedger,
} from "../utils/compoundDictQuiz";

interface CompoundDictionaryQuizViewProps {
  entries: CustomCompoundEntry[];
  onExitQuiz: () => void;
}

type QuizScreenStage = "setup" | "active" | "summary";
type CardStatus = "idle" | "correct" | "incorrect" | "revealed";

interface HistorySnapshot {
  cardIndex: number;
  selectedPillIds: string[];
  cardStatus: CardStatus;
}

function getStoredAudioSettings(): Partial<AudioSettings> & { mandarinAudioMuted?: boolean } {
  try {
    const raw = localStorage.getItem("mandarin_audio_settings");
    if (raw) {
      return JSON.parse(raw);
    }
  } catch {}
  return {};
}

export const CompoundDictionaryQuizView: React.FC<CompoundDictionaryQuizViewProps> = ({
  entries,
  onExitQuiz,
}) => {
  const breakdown = useMemo(() => getCompoundQuizEligibilityBreakdown(entries), [entries]);
  const eligibleEntries = breakdown.eligible;
  const allEligibleWords = useMemo(
    () => eligibleEntries.map((e) => e.hanzi),
    [eligibleEntries]
  );

  const [stage, setStage] = useState<QuizScreenStage>("setup");
  const [selectedSessionSize, setSelectedSessionSize] = useState<CompoundQuizSessionSize>(() =>
    loadSavedQuizCardCountPref()
  );
  const [trackerStats, setTrackerStats] = useState<CompoundQuizTrackerStats>(() =>
    getCompoundQuizTrackerStats(eligibleEntries)
  );
  const [showResetConfirm, setShowResetConfirm] = useState(false);

  // Active Quiz Session State
  const [cards, setCards] = useState<CompoundQuizCard[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedPillIds, setSelectedPillIds] = useState<string[]>([]);
  const [cardStatus, setCardStatus] = useState<CardStatus>("idle");
  const [historyStack, setHistoryStack] = useState<HistorySnapshot[]>([]);
  const [evaluatedSnapshots, setEvaluatedSnapshots] = useState<
    Record<string, { selectedPillIds: string[]; cardStatus: CardStatus }>
  >({});

  // Session Outcomes
  const [initialCardCount, setInitialCardCount] = useState(0);
  const [nailedCards, setNailedCards] = useState<CompoundQuizCard[]>([]);
  const [reviewCards, setReviewCards] = useState<CompoundQuizCard[]>([]);
  const [skippedCardIds, setSkippedCardIds] = useState<string[]>([]);
  const [sessionModeLabel, setSessionModeLabel] = useState<"standard" | "missed_only">("standard");
  const [sessionBannerInfo, setSessionBannerInfo] = useState<{
    reinforcementTargetsUsed: number;
    freshTargetsUsed: number;
    cycleRolledOver: boolean;
  } | null>(null);

  // Audio Feedback State
  const [playingHanzi, setPlayingHanzi] = useState<string | null>(null);

  // Track pushed history entry for system back navigation interception
  const suppressNextPopRef = React.useRef(false);
  const hasExitedRef = React.useRef(false);

  const handleExitToDictionary = useCallback(() => {
    if (hasExitedRef.current) return;
    hasExitedRef.current = true;
    ttsEngine.stop();
    setPlayingHanzi(null);
    try {
      if (typeof window !== "undefined" && window.history.state?.compoundDictQuiz) {
        suppressNextPopRef.current = true;
        window.history.back();
      }
    } catch {}
    onExitQuiz();
  }, [onExitQuiz]);

  // Intercept browser/system Back navigation (popstate) and Escape across all quiz stages
  useEffect(() => {
    try {
      if (typeof window !== "undefined" && !window.history.state?.compoundDictQuiz) {
        const baseState =
          window.history.state && typeof window.history.state === "object"
            ? window.history.state
            : {};
        window.history.pushState({ ...baseState, compoundDictQuiz: true }, "");
      }
    } catch {}

    const handlePopState = () => {
      if (suppressNextPopRef.current) {
        suppressNextPopRef.current = false;
        return;
      }
      if (!hasExitedRef.current) {
        hasExitedRef.current = true;
        ttsEngine.stop();
        setPlayingHanzi(null);
        onExitQuiz();
      }
    };

    window.addEventListener("popstate", handlePopState);
    return () => {
      window.removeEventListener("popstate", handlePopState);
    };
  }, [onExitQuiz]);

  // Sync tracker stats whenever eligible entries change while on setup/summary
  useEffect(() => {
    setTrackerStats(getCompoundQuizTrackerStats(eligibleEntries));
  }, [eligibleEntries]);

  // Stop speech synthesis cleanly on unmount
  useEffect(() => {
    return () => {
      ttsEngine.stop();
    };
  }, []);

  const speakMandarin = useCallback((text: string) => {
    const clean = (text || "").trim();
    if (!clean) return;

    const stored = getStoredAudioSettings();
    if (stored.mandarinAudioMuted) return;

    ttsEngine.stop();
    setPlayingHanzi(clean);

    ttsEngine.speak(clean, {
      voiceName: stored.voiceName,
      gender: stored.mandarinGender,
      rate: typeof stored.rate === "number" ? stored.rate : 0.85,
      pitch: typeof stored.pitch === "number" ? stored.pitch : 1.0,
      volume: typeof stored.volume === "number" ? stored.volume : 1.0,
      onStart: () => setPlayingHanzi(clean),
      onEnd: () => setPlayingHanzi((curr) => (curr === clean ? null : curr)),
      onError: () => setPlayingHanzi((curr) => (curr === clean ? null : curr)),
    });
  }, []);

  const handleSelectSessionSize = (size: CompoundQuizSessionSize) => {
    setSelectedSessionSize(size);
    saveQuizCardCountPref(size);
  };

  const maxUniqueCardsPossible = Math.floor(eligibleEntries.length / 3);
  const canStartQuiz = eligibleEntries.length >= 6 && maxUniqueCardsPossible >= 1;
  const effectivePlannedCards = canStartQuiz
    ? Math.min(selectedSessionSize, maxUniqueCardsPossible)
    : 0;

  const startSession = useCallback(
    (requestedCards: number, mode: "standard" | "missed_only" = "standard") => {
      if (eligibleEntries.length < 6) return;
      ttsEngine.stop();
      setPlayingHanzi(null);
      setShowResetConfirm(false);

      const plan = buildCompoundQuizSession(eligibleEntries, requestedCards, mode);
      if (plan.cards.length === 0) return;

      setCards(plan.cards);
      setInitialCardCount(plan.cards.length);
      setCurrentIndex(0);
      setSelectedPillIds([]);
      setCardStatus("idle");
      setHistoryStack([]);
      setEvaluatedSnapshots({});
      setNailedCards([]);
      setReviewCards([]);
      setSkippedCardIds([]);
      setSessionModeLabel(mode);
      setSessionBannerInfo({
        reinforcementTargetsUsed: plan.reinforcementTargetsUsed,
        freshTargetsUsed: plan.freshTargetsUsed,
        cycleRolledOver: plan.cycleRolledOver,
      });
      setTrackerStats(getCompoundQuizTrackerStats(eligibleEntries));
      setStage("active");
    },
    [eligibleEntries]
  );

  const currentCard = cards[currentIndex] || null;

  const handleTogglePill = useCallback(
    (pillId: string) => {
      if (!currentCard || cardStatus !== "idle") return;

      const isAlreadySelected = selectedPillIds.includes(pillId);
      let nextSelected: string[];

      if (isAlreadySelected) {
        nextSelected = selectedPillIds.filter((id) => id !== pillId);
        setSelectedPillIds(nextSelected);
        return;
      }

      if (selectedPillIds.length >= 3) return;
      nextSelected = [...selectedPillIds, pillId];
      setSelectedPillIds(nextSelected);

      if (nextSelected.length === 3) {
        const correctPills = currentCard.options.filter((o) => o.isCorrect);
        const correctIds = new Set(correctPills.map((o) => o.id));
        const allCorrect = nextSelected.every((id) => correctIds.has(id));
        const nextStatus: CardStatus = allCorrect ? "correct" : "incorrect";

        setCardStatus(nextStatus);
        setEvaluatedSnapshots((prev) => ({
          ...prev,
          [currentCard.id]: {
            selectedPillIds: nextSelected,
            cardStatus: nextStatus,
          },
        }));

        if (allCorrect) {
          setNailedCards((prev) =>
            prev.some((c) => c.id === currentCard.id) ? prev : [...prev, currentCard]
          );
        } else {
          setReviewCards((prev) =>
            prev.some((c) => c.id === currentCard.id) ? prev : [...prev, currentCard]
          );
        }

        const targetWords = currentCard.targets.map((t) => t.hanzi);
        const updatedStats = recordCompoundQuizOutcome(
          targetWords,
          allCorrect,
          allEligibleWords
        );
        setTrackerStats(updatedStats);

        const wordsToSpeak = correctPills.map((p) => p.hanzi).join("，");
        speakMandarin(wordsToSpeak);
      }
    },
    [currentCard, cardStatus, selectedPillIds, allEligibleWords, speakMandarin]
  );

  const handleRevealAnswer = useCallback(() => {
    if (!currentCard || cardStatus !== "idle") return;

    const correctPills = currentCard.options.filter((o) => o.isCorrect);
    const correctIds = correctPills.map((p) => p.id);

    setCardStatus("revealed");
    setSelectedPillIds(correctIds);
    setEvaluatedSnapshots((prev) => ({
      ...prev,
      [currentCard.id]: {
        selectedPillIds: correctIds,
        cardStatus: "revealed",
      },
    }));
    setReviewCards((prev) =>
      prev.some((c) => c.id === currentCard.id) ? prev : [...prev, currentCard]
    );

    const targetWords = currentCard.targets.map((t) => t.hanzi);
    const updatedStats = recordCompoundQuizOutcome(targetWords, false, allEligibleWords);
    setTrackerStats(updatedStats);

    const wordsToSpeak = correctPills.map((p) => p.hanzi).join("，");
    speakMandarin(wordsToSpeak);
  }, [currentCard, cardStatus, allEligibleWords, speakMandarin]);

  const handleSkipCard = useCallback(() => {
    if (!currentCard || cardStatus !== "idle") return;
    ttsEngine.stop();
    setPlayingHanzi(null);

    setSkippedCardIds((prev) =>
      prev.includes(currentCard.id) ? prev : [...prev, currentCard.id]
    );

    // Move skipped card to end of queue if there are remaining cards after currentIndex
    if (currentIndex < cards.length - 1) {
      const nextCards = [...cards];
      const [skipped] = nextCards.splice(currentIndex, 1);
      nextCards.push(skipped);
      setCards(nextCards);
      setSelectedPillIds([]);
      setCardStatus("idle");
    } else {
      // Only card left—move to summary cleanly
      setStage("summary");
    }
  }, [currentCard, cardStatus, currentIndex, cards]);

  const handleNextCard = useCallback(() => {
    if (!currentCard || cardStatus === "idle") return;
    ttsEngine.stop();
    setPlayingHanzi(null);

    setHistoryStack((prev) => [
      ...prev,
      {
        cardIndex: currentIndex,
        selectedPillIds: [...selectedPillIds],
        cardStatus,
      },
    ]);

    if (currentIndex + 1 < cards.length) {
      const nextIdx = currentIndex + 1;
      const nextCard = cards[nextIdx];
      const existingSnap = nextCard ? evaluatedSnapshots[nextCard.id] : undefined;
      setCurrentIndex(nextIdx);
      setSelectedPillIds(existingSnap ? existingSnap.selectedPillIds : []);
      setCardStatus(existingSnap ? existingSnap.cardStatus : "idle");
    } else {
      setStage("summary");
    }
  }, [currentCard, cardStatus, currentIndex, selectedPillIds, cards, evaluatedSnapshots]);

  const handlePreviousCard = useCallback(() => {
    if (historyStack.length === 0) return;
    ttsEngine.stop();
    setPlayingHanzi(null);

    const nextHistory = [...historyStack];
    const lastSnapshot = nextHistory.pop()!;
    setHistoryStack(nextHistory);

    const targetCard = cards[lastSnapshot.cardIndex];
    const savedSnap = targetCard ? evaluatedSnapshots[targetCard.id] : undefined;

    setCurrentIndex(lastSnapshot.cardIndex);
    setSelectedPillIds(savedSnap ? savedSnap.selectedPillIds : lastSnapshot.selectedPillIds);
    setCardStatus(savedSnap ? savedSnap.cardStatus : lastSnapshot.cardStatus);
  }, [historyStack, cards, evaluatedSnapshots]);

  const handleConfirmResetTracker = () => {
    ttsEngine.stop();
    resetCompoundQuizLedger();
    const freshStats = getCompoundQuizTrackerStats(eligibleEntries);
    setTrackerStats(freshStats);
    setShowResetConfirm(false);

    if (stage === "active") {
      // Rebuild active session cleanly from fresh tracker
      startSession(selectedSessionSize, "standard");
    }
  };

  // Keyboard shortcuts (Escape exits back to Dictionary across all stages; quiz keys during active stage)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (showResetConfirm) {
          setShowResetConfirm(false);
        } else {
          handleExitToDictionary();
        }
        return;
      }

      if (stage !== "active" || !currentCard || showResetConfirm) return;

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (cardStatus === "idle") {
        const numKey = parseInt(e.key, 10);
        if (numKey >= 1 && numKey <= 6 && currentCard.options[numKey - 1]) {
          e.preventDefault();
          e.stopPropagation();
          handleTogglePill(currentCard.options[numKey - 1].id);
        } else if (e.key === "h" || e.key === "H" || e.key === "?") {
          e.preventDefault();
          e.stopPropagation();
          handleRevealAnswer();
        } else if (e.key === "s" || e.key === "S") {
          e.preventDefault();
          e.stopPropagation();
          handleSkipCard();
        } else if (e.key === "p" || e.key === "P" || e.key === "ArrowLeft") {
          e.preventDefault();
          e.stopPropagation();
          handlePreviousCard();
        }
      } else {
        if (e.key === "Enter" || e.key === " " || e.key === "ArrowRight") {
          e.preventDefault();
          e.stopPropagation();
          handleNextCard();
        } else if (e.key === "p" || e.key === "P" || e.key === "ArrowLeft") {
          e.preventDefault();
          e.stopPropagation();
          handlePreviousCard();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [
    stage,
    currentCard,
    cardStatus,
    showResetConfirm,
    handleExitToDictionary,
    handleTogglePill,
    handleRevealAnswer,
    handleSkipCard,
    handlePreviousCard,
    handleNextCard,
  ]);

  const evaluatedCount = nailedCards.length + reviewCards.length;
  const accuracyPercent =
    evaluatedCount > 0 ? Math.round((nailedCards.length / evaluatedCount) * 100) : 0;
  const progressPercent =
    cards.length > 0 ? Math.min(100, Math.round(((currentIndex + 1) / cards.length) * 100)) : 0;

  const skippedPoolCount =
    breakdown.disabledCount + breakdown.quizExcludedCount + breakdown.untranslatedCount;

  return (
    <div
      id="compound-dict-quiz-container"
      data-testid="compound-dict-quiz-container"
      className="flex flex-col flex-1 min-h-0 overflow-hidden bg-white dark:bg-slate-900"
    >
      {/* Quiz Top Header */}
      <div className="px-4 sm:px-5 py-3 sm:py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-gradient-to-r from-teal-50/70 via-emerald-50/40 to-transparent dark:from-teal-950/40 dark:via-emerald-950/20 dark:to-transparent shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            id="btn-quiz-back-to-dict"
            data-testid="btn-quiz-back-to-dict"
            onClick={handleExitToDictionary}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer shrink-0 shadow-2xs"
            title="Return to Custom Compound Word Dictionary"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden xs:inline">Dictionary</span>
          </button>

          <div className="w-8 h-8 rounded-xl bg-teal-500/15 dark:bg-teal-500/20 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0 border border-teal-500/25">
            <GraduationCap className="w-4 h-4" />
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                Compound Dictionary Quiz
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-100 dark:bg-teal-900/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-700 shrink-0">
                Words Format
              </span>
              {stage === "active" && cards.length > 0 && (
                <span
                  id="compound-quiz-card-counter"
                  className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 shrink-0"
                >
                  Card {currentIndex + 1} / {cards.length}
                </span>
              )}
            </div>
            <p className="text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 truncate">
              Independent quiz · Enabled &amp; Quiz-On compound words only
            </p>
          </div>
        </div>

        <button
          type="button"
          id="btn-quiz-close-to-dict"
          data-testid="btn-quiz-close-to-dict"
          onClick={handleExitToDictionary}
          className="p-1.5 sm:p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          title="Exit Quiz & Return to Custom Compound Word Dictionary"
          aria-label="Exit Quiz and return to Custom Compound Word Dictionary"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Progress Bar during Active Quiz */}
      {stage === "active" && (
        <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 shrink-0 overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-teal-500 to-emerald-500 transition-all duration-300"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      )}

      {/* Main Scrollable Stage */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
        {stage === "setup" && (
          <div
            id="compound-quiz-setup-view"
            data-testid="compound-quiz-setup-view"
            className="space-y-5 max-w-2xl mx-auto"
          >
            {/* Readiness Overview Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Eligible Pool
                </div>
                <div className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-0.5">
                  {trackerStats.totalEligible}
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Enabled &amp; translated
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-teal-50/70 dark:bg-teal-950/35 border border-teal-200/90 dark:border-teal-800/70">
                <div className="text-[10px] font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400">
                  Fresh in Cycle #{trackerStats.cycleNumber}
                </div>
                <div className="text-xl font-bold font-mono text-teal-700 dark:text-teal-300 mt-0.5">
                  {trackerStats.untestedInCycle}
                </div>
                <div className="text-[10px] text-teal-600/80 dark:text-teal-400/80 mt-0.5">
                  {trackerStats.testedInCycle} already seen
                </div>
              </div>

              <div
                className={`p-3 rounded-2xl border ${
                  trackerStats.reinforcementCount > 0
                    ? "bg-rose-50/80 dark:bg-rose-950/35 border-rose-200 dark:border-rose-800/80"
                    : "bg-emerald-50/60 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/70"
                }`}
              >
                <div
                  className={`text-[10px] font-bold uppercase tracking-wider ${
                    trackerStats.reinforcementCount > 0
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-emerald-600 dark:text-emerald-400"
                  }`}
                >
                  Needs Review
                </div>
                <div
                  className={`text-xl font-bold font-mono mt-0.5 ${
                    trackerStats.reinforcementCount > 0
                      ? "text-rose-700 dark:text-rose-300"
                      : "text-emerald-700 dark:text-emerald-300"
                  }`}
                >
                  {trackerStats.reinforcementCount}
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {trackerStats.reinforcementCount > 0
                    ? "Prioritized next quiz"
                    : "No missed queue"}
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Skipped Entries
                </div>
                <div className="text-xl font-bold font-mono text-slate-700 dark:text-slate-300 mt-0.5">
                  {skippedPoolCount}
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 truncate" title={`${breakdown.disabledCount} disabled, ${breakdown.quizExcludedCount} quiz off, ${breakdown.untranslatedCount} untranslated`}>
                  {breakdown.disabledCount} off · {breakdown.quizExcludedCount} quiz-off · {breakdown.untranslatedCount} no gloss
                </div>
              </div>
            </div>

            {/* Session Size Picker (10, 20, 30 Cards) */}
            <div className="p-4 sm:p-5 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-3.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Layers className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                    <span>Select Quiz Length</span>
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Each card displays 3 English definitions and 6 selectable Hanzi + Pinyin pills.
                  </p>
                </div>
                <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
                  3 words per card
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {([10, 20, 30] as CompoundQuizSessionSize[]).map((size) => {
                  const isSelected = selectedSessionSize === size;
                  const targetWordsCount = size * 3;
                  const adjustedCards = Math.min(size, maxUniqueCardsPossible);
                  const isCapped = canStartQuiz && adjustedCards < size;

                  return (
                    <button
                      key={size}
                      type="button"
                      id={`btn-compound-quiz-size-${size}`}
                      data-testid={`btn-compound-quiz-size-${size}`}
                      onClick={() => handleSelectSessionSize(size)}
                      className={`p-3.5 rounded-2xl border-2 text-left transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                        isSelected
                          ? "bg-teal-50 dark:bg-teal-950/60 border-teal-500 ring-2 ring-teal-500/25 shadow-sm"
                          : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-teal-400 dark:hover:border-teal-600"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`text-base font-extrabold font-mono ${
                            isSelected
                              ? "text-teal-700 dark:text-teal-300"
                              : "text-slate-900 dark:text-white"
                          }`}
                        >
                          {size} Cards
                        </span>
                        {isSelected ? (
                          <CheckCircle2 className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
                        ) : (
                          <span className="w-4 h-4 rounded-full border border-slate-300 dark:border-slate-600 shrink-0" />
                        )}
                      </div>
                      <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        {isCapped
                          ? `Runs ${adjustedCards} cards (${adjustedCards * 3} eligible words)`
                          : `Tests ${targetWordsCount} compound words`}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* How Reinforcement & Cycle Tracking Work */}
              <div className="p-3 rounded-xl bg-white/80 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-700/80 flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                <Sparkles className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold text-slate-800 dark:text-slate-100">
                    Smart Rotation &amp; Missed Reinforcement:
                  </span>{" "}
                  Previously missed words are surfaced first for review, followed by fresh untested entries across your{" "}
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {trackerStats.totalEligible}
                  </span>{" "}
                  eligible words so nothing repeats prematurely.
                </div>
              </div>
            </div>

            {/* Insufficient Eligible Words Warning */}
            {!canStartQuiz && (
              <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-start gap-3 text-xs text-amber-800 dark:text-amber-200">
                <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-bold text-sm">Not Enough Eligible Words Yet</div>
                  <p className="leading-relaxed">
                    This quiz needs at least <strong>6 eligible compound words</strong> (enabled, not marked Quiz Off, and with an English translation) so every card can show 3 definitions and 6 option pills. Currently eligible:{" "}
                    <strong>{eligibleEntries.length}</strong>.
                  </p>
                </div>
              </div>
            )}

            {/* Inline Reset Confirmation */}
            {showResetConfirm && (
              <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-rose-800 dark:text-rose-200">
                  <span className="font-bold">Reset Compound Dictionary Quiz Tracker?</span> This clears seen-word cycle progress and queued missed words for this quiz only (Practice Mode is untouched).
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowResetConfirm(false)}
                    className="px-3 py-1.5 rounded-xl text-xs font-bold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    id="btn-confirm-reset-compound-quiz-tracker"
                    onClick={handleConfirmResetTracker}
                    className="px-3 py-1.5 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer"
                  >
                    Confirm Reset
                  </button>
                </div>
              </div>
            )}

            {/* Setup Action Bar */}
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-1">
              <button
                type="button"
                id="btn-reset-compound-quiz-tracker"
                onClick={() => setShowResetConfirm((prev) => !prev)}
                disabled={trackerStats.totalEverTested === 0 && trackerStats.testedInCycle === 0}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Quiz Tracker</span>
              </button>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                {canStartQuiz && trackerStats.reinforcementCount > 0 && (
                  <button
                    type="button"
                    id="btn-start-missed-compound-quiz"
                    onClick={() => startSession(selectedSessionSize, "missed_only")}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-rose-700 dark:text-rose-300 text-xs font-bold transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Drill Missed ({trackerStats.reinforcementCount})</span>
                  </button>
                )}

                <button
                  type="button"
                  id="btn-start-compound-quiz"
                  data-testid="btn-start-compound-quiz"
                  disabled={!canStartQuiz}
                  onClick={() => startSession(selectedSessionSize, "standard")}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-bold shadow-md shadow-teal-600/20 active:scale-98 transition-all cursor-pointer"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>
                    {canStartQuiz
                      ? `Start Quiz (${effectivePlannedCards} Card${effectivePlannedCards === 1 ? "" : "s"})`
                      : "Start Quiz"}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}

        {stage === "active" && currentCard && (
          <div
            id="compound-quiz-active-view"
            data-testid="compound-quiz-active-view"
            className="space-y-4 max-w-2xl mx-auto"
          >
            {/* Cycle rollover notice when starting a fresh cycle */}
            {currentIndex === 0 && sessionBannerInfo?.cycleRolledOver && (
              <div className="px-3.5 py-2 rounded-xl bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 text-xs font-semibold text-teal-700 dark:text-teal-300 flex items-center gap-2">
                <Sparkles className="w-4 h-4 shrink-0" />
                <span>
                  All eligible words in the previous cycle were covered! Started Cycle #{trackerStats.cycleNumber}.
                </span>
              </div>
            )}

            {/* Question Header & 3 Simultaneous English Target Definitions */}
            <div className="p-3.5 sm:p-5 rounded-2xl sm:rounded-3xl bg-slate-50/80 dark:bg-slate-800/45 border border-slate-200/90 dark:border-slate-800 space-y-4">
              {/* Card Status Meta Header */}
              <div className="flex flex-wrap items-center justify-between text-[11px] font-semibold text-slate-400 dark:text-slate-500 pb-2.5 border-b border-slate-200/70 dark:border-slate-800 gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="w-1.5 h-1.5 rounded-full bg-teal-500" />
                  <span className="font-bold text-teal-700 dark:text-teal-300">
                    {sessionModeLabel === "missed_only" ? "Missed Words Drill" : "Compound Words"}
                  </span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-teal-100 dark:bg-teal-950/70 text-teal-700 dark:text-teal-300 font-semibold border border-teal-200 dark:border-teal-800">
                    3 Definitions · 6 Option Pills
                  </span>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {trackerStats.reinforcementCount > 0 && (
                    <span
                      className="inline-flex items-center gap-1 text-[10px] font-mono font-bold px-2 py-0.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-800/80"
                      title="Incorrect words queued for priority reinforcement"
                    >
                      <RefreshCw className="w-2.5 h-2.5" />
                      <span>{trackerStats.reinforcementCount} review</span>
                    </span>
                  )}

                  <span
                    id="compound-quiz-tracker-badge"
                    className="inline-flex items-center gap-1 text-[10px] font-mono font-medium px-2 py-0.5 rounded-lg bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200/80 dark:border-teal-800/80"
                    title={`Cycle #${trackerStats.cycleNumber}: ${trackerStats.testedInCycle} of ${trackerStats.totalEligible} eligible words tested.`}
                  >
                    <RotateCcw className="w-2.5 h-2.5 text-teal-500" />
                    <span>
                      {trackerStats.untestedInCycle > 0
                        ? `${trackerStats.untestedInCycle} fresh left`
                        : `All ${trackerStats.totalEligible} seen`}
                    </span>
                  </span>

                  <button
                    type="button"
                    onClick={() => setShowResetConfirm((prev) => !prev)}
                    className="p-1 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-400 hover:text-teal-600 dark:hover:text-teal-400 rounded-md transition-colors cursor-pointer"
                    title="Reset Compound Dictionary quiz tracker"
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {showResetConfirm && (
                <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-800 dark:text-rose-200">
                  <span className="font-semibold">Reset independent dictionary quiz tracker &amp; restart?</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowResetConfirm(false)}
                      className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-bold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmResetTracker}
                      className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold cursor-pointer"
                    >
                      Reset
                    </button>
                  </div>
                </div>
              )}

              {/* 3 English Target Definitions */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1.5">
                    <Target className="w-3.5 h-3.5 text-teal-500 shrink-0" />
                    <span>3 Target English Definitions (Select 3 Matching Words)</span>
                  </div>
                  <span
                    id="compound-quiz-selection-counter"
                    data-testid="compound-quiz-selection-counter"
                    className="text-xs font-bold text-teal-600 dark:text-teal-400 bg-teal-50 dark:bg-teal-950/60 px-2 py-0.5 rounded-lg border border-teal-200/80 dark:border-teal-800/80 shrink-0"
                  >
                    {selectedPillIds.length} / 3 selected
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-2.5 pt-1">
                  {currentCard.targets.map((tgt, tgtIdx) => {
                    const isResolved = cardStatus !== "idle";
                    return (
                      <div
                        key={tgt.id}
                        id={`compound-quiz-target-${tgtIdx}`}
                        data-testid={`compound-quiz-target-${tgtIdx}`}
                        className={`p-3 sm:p-3.5 rounded-xl sm:rounded-2xl border transition-all flex flex-col justify-between gap-2.5 ${
                          isResolved
                            ? cardStatus === "correct"
                              ? "bg-emerald-50/85 dark:bg-emerald-950/45 border-emerald-300 dark:border-emerald-700 shadow-xs"
                              : "bg-amber-50/60 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700/80 shadow-xs"
                            : "bg-white dark:bg-slate-800/90 border-slate-200 dark:border-slate-700/80 shadow-xs"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-teal-100 dark:bg-teal-900/60 text-teal-700 dark:text-teal-300 text-[10px] font-mono font-bold shrink-0">
                            {tgtIdx + 1}
                          </span>
                          {tgt.isReinforcement && (
                            <span
                              className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-rose-100 dark:bg-rose-900/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800"
                              title="Previously missed — prioritized for reinforcement"
                            >
                              <RefreshCw className="w-2.5 h-2.5" />
                              <span>Review</span>
                            </span>
                          )}
                        </div>

                        <p className="text-xs sm:text-sm md:text-base font-bold text-slate-800 dark:text-slate-100 leading-snug break-words italic">
                          &ldquo;{tgt.english}&rdquo;
                        </p>

                        {isResolved && (
                          <div
                            className={`pt-2 border-t flex items-center justify-between gap-1.5 text-xs font-bold ${
                              cardStatus === "correct"
                                ? "border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
                                : "border-amber-200 dark:border-amber-800 text-slate-900 dark:text-slate-100"
                            }`}
                          >
                            <div className="flex items-center gap-1 min-w-0">
                              <span className="text-base font-bold truncate">{tgt.hanzi}</span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  speakMandarin(tgt.hanzi);
                                }}
                                className={`p-1 rounded-md transition-colors cursor-pointer shrink-0 ${
                                  playingHanzi === tgt.hanzi
                                    ? "bg-teal-600 text-white"
                                    : "hover:bg-emerald-200/60 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300"
                                }`}
                                title={`Listen to "${tgt.hanzi}" (${tgt.pinyin})`}
                              >
                                <Volume2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <span className="text-[11px] font-sans text-emerald-600 dark:text-emerald-400 font-semibold truncate">
                              {tgt.pinyin}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Controls Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <div className="text-[11px] text-slate-400 dark:text-slate-500 font-medium hidden sm:block">
                Keys <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[10px]">1</kbd>–<kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[10px]">6</kbd> select · <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[10px]">Enter</kbd> next
              </div>

              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 ml-auto">
                <button
                  type="button"
                  id="btn-compound-quiz-prev"
                  onClick={handlePreviousCard}
                  disabled={historyStack.length === 0}
                  className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                    historyStack.length === 0
                      ? "opacity-40 cursor-not-allowed border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-600"
                      : "text-slate-600 dark:text-slate-300 hover:text-teal-600 dark:hover:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 border-slate-200 dark:border-slate-700 cursor-pointer"
                  }`}
                  title="Previous card (P or Left Arrow)"
                >
                  <SkipBack className="w-3.5 h-3.5" />
                  <span>Previous</span>
                </button>

                {cardStatus === "idle" ? (
                  <>
                    <button
                      type="button"
                      id="btn-compound-quiz-skip"
                      onClick={handleSkipCard}
                      className="px-2.5 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 border border-slate-200 dark:border-slate-700 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      title="Move card to end of session (S)"
                    >
                      <SkipForward className="w-3.5 h-3.5" />
                      <span>Skip</span>
                    </button>

                    <button
                      type="button"
                      id="btn-compound-quiz-reveal"
                      onClick={handleRevealAnswer}
                      className="px-2.5 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-teal-600 dark:hover:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 border border-slate-200 dark:border-slate-700 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      title="Reveal matching words (H or ?)"
                    >
                      <HelpCircle className="w-3.5 h-3.5" />
                      <span>Reveal Answer</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    id="btn-compound-quiz-next"
                    data-testid="btn-compound-quiz-next"
                    onClick={handleNextCard}
                    className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-teal-600 hover:bg-teal-700 text-white shadow-sm transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    title="Proceed (Enter or Space)"
                  >
                    <span>
                      {currentIndex + 1 < cards.length ? "Next Card" : "Finish Quiz"}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* 6 Selectable Hanzi + Pinyin Option Pills */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-3">
              {currentCard.options.map((pill, pillIdx) => {
                const isSelected = selectedPillIds.includes(pill.id);
                const isEvaluated = cardStatus !== "idle";
                const isCorrectMatch = pill.isCorrect;

                let pillStyle = "";
                if (isEvaluated) {
                  if (isCorrectMatch) {
                    pillStyle =
                      "bg-emerald-500 text-white border-emerald-600 shadow-md shadow-emerald-500/20 scale-[1.02] cursor-default";
                  } else if (isSelected && !isCorrectMatch) {
                    pillStyle =
                      "bg-rose-500 text-white border-rose-600 shadow-md shadow-rose-500/20 cursor-default";
                  } else {
                    pillStyle =
                      "bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500 opacity-60 cursor-not-allowed pointer-events-none";
                  }
                } else if (isSelected) {
                  pillStyle =
                    "bg-teal-50 dark:bg-teal-950/70 border-teal-500 text-teal-900 dark:text-teal-100 shadow-sm ring-2 ring-teal-500/30 scale-[1.01] cursor-pointer";
                } else {
                  pillStyle =
                    "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700/80 hover:border-teal-400 dark:hover:border-teal-500 hover:bg-teal-50/40 dark:hover:bg-teal-950/20 text-slate-900 dark:text-white cursor-pointer";
                }

                return (
                  <button
                    key={pill.id}
                    type="button"
                    id={`btn-compound-quiz-pill-${pillIdx}`}
                    data-testid={`btn-compound-quiz-pill-${pillIdx}`}
                    onClick={() => handleTogglePill(pill.id)}
                    disabled={isEvaluated}
                    className={`p-3 sm:p-4 rounded-xl sm:rounded-2xl border-2 text-left transition-all flex flex-col justify-between gap-2.5 select-none active:scale-98 shadow-xs ${pillStyle}`}
                  >
                    <div className="flex items-center justify-between gap-1 w-full">
                      <span
                        className={`w-5 h-5 rounded-md text-[10px] font-mono font-bold flex items-center justify-center shrink-0 ${
                          isEvaluated && (isCorrectMatch || isSelected)
                            ? "bg-white/20 text-white"
                            : isSelected
                            ? "bg-teal-600 text-white"
                            : "bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400"
                        }`}
                      >
                        {pillIdx + 1}
                      </span>

                      {isEvaluated ? (
                        isCorrectMatch ? (
                          <CheckCircle2 className="w-5 h-5 text-white shrink-0" />
                        ) : isSelected ? (
                          <XCircle className="w-5 h-5 text-white shrink-0" />
                        ) : null
                      ) : isSelected ? (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-teal-600 text-white shrink-0">
                          Selected
                        </span>
                      ) : null}
                    </div>

                    <div className="min-w-0 flex flex-col">
                      <span className="font-bold text-base sm:text-xl tracking-wide leading-tight break-words">
                        {pill.hanzi}
                      </span>
                      <span
                        className={`text-xs sm:text-sm font-sans font-semibold tracking-wide leading-tight mt-1 break-words ${
                          isEvaluated && (isCorrectMatch || isSelected)
                            ? "text-white/90"
                            : "text-rose-600 dark:text-rose-400"
                        }`}
                      >
                        {pill.pinyin}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Dual-Coded Evaluation Feedback Banners */}
            {cardStatus === "correct" && (
              <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/80 flex items-center justify-between gap-2 text-xs text-emerald-700 dark:text-emerald-300">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span className="font-semibold">
                    Excellent! All 3 compound words correctly matched.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleNextCard}
                  className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold shrink-0 cursor-pointer"
                >
                  {currentIndex + 1 < cards.length ? "Next →" : "Finish →"}
                </button>
              </div>
            )}

            {cardStatus === "incorrect" && (
              <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/80 flex items-center justify-between gap-2 text-xs text-rose-700 dark:text-rose-300">
                <div className="flex items-center gap-2">
                  <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                  <span className="font-semibold">
                    Incorrect match. The 3 correct compounds are highlighted in green and queued for future reinforcement.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleNextCard}
                  className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold shrink-0 cursor-pointer"
                >
                  {currentIndex + 1 < cards.length ? "Next →" : "Finish →"}
                </button>
              </div>
            )}

            {cardStatus === "revealed" && (
              <div className="p-3.5 rounded-2xl bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800/80 flex items-center justify-between gap-2 text-xs text-teal-700 dark:text-teal-300">
                <div className="flex items-center gap-2">
                  <HelpCircle className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
                  <span className="font-semibold">
                    Answer revealed. These 3 compounds are queued for reinforcement in upcoming quizzes.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleNextCard}
                  className="px-3 py-1 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-bold shrink-0 cursor-pointer"
                >
                  {currentIndex + 1 < cards.length ? "Next →" : "Finish →"}
                </button>
              </div>
            )}
          </div>
        )}

        {stage === "summary" && (
          <div
            id="compound-quiz-summary-view"
            data-testid="compound-quiz-summary-view"
            className="space-y-5 max-w-2xl mx-auto"
          >
            {/* Summary Banner */}
            <div className="p-5 rounded-3xl bg-gradient-to-br from-teal-50 via-emerald-50/60 to-white dark:from-teal-950/50 dark:via-emerald-950/30 dark:to-slate-900 border border-teal-200 dark:border-teal-800/80 text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-teal-100 dark:bg-teal-900/70 text-teal-600 dark:text-teal-300 flex items-center justify-center mx-auto border border-teal-200 dark:border-teal-700">
                <Trophy className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                Compound Quiz Complete
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Cycle #{trackerStats.cycleNumber} progress: {trackerStats.testedInCycle} /{" "}
                {trackerStats.totalEligible} eligible words tested ·{" "}
                {trackerStats.untestedInCycle} fresh remaining
              </p>
            </div>

            {/* Metric Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-center">
                <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">Accuracy</div>
                <div className="text-xl font-bold font-mono text-slate-900 dark:text-white mt-0.5">
                  {accuracyPercent}%
                </div>
              </div>
              <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/80 text-center">
                <div className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                  Cards Nailed
                </div>
                <div className="text-xl font-bold font-mono text-emerald-700 dark:text-emerald-300 mt-0.5">
                  {nailedCards.length}
                </div>
              </div>
              <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/80 text-center">
                <div className="text-xs text-rose-600 dark:text-rose-400 font-medium">
                  Needs Review
                </div>
                <div className="text-xl font-bold font-mono text-rose-700 dark:text-rose-300 mt-0.5">
                  {reviewCards.length}
                </div>
              </div>
              <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 text-center">
                <div className="text-xs text-amber-600 dark:text-amber-400 font-medium">
                  {skippedCardIds.length > 0 ? "Skipped" : "Total Cards"}
                </div>
                <div className="text-xl font-bold font-mono text-amber-700 dark:text-amber-300 mt-0.5">
                  {skippedCardIds.length > 0 ? skippedCardIds.length : initialCardCount}
                </div>
              </div>
            </div>

            {/* Terms That Need Extra Review */}
            {reviewCards.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Terms That Need Extra Review ({reviewCards.length} cards)</span>
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {reviewCards.map((card) => (
                    <div
                      key={card.id}
                      className="p-3 rounded-xl border border-rose-200 dark:border-rose-800/80 bg-rose-50/50 dark:bg-rose-950/30 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {card.targets.map((tgt, tIdx) => (
                            <span
                              key={tgt.id}
                              className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white"
                            >
                              {tgt.hanzi}{" "}
                              <span className="text-[11px] font-normal text-rose-600 dark:text-rose-400">
                                ({tgt.pinyin})
                              </span>
                              {tIdx < card.targets.length - 1 && (
                                <span className="text-slate-300 dark:text-slate-600 mx-0.5">·</span>
                              )}
                            </span>
                          ))}
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 break-words leading-relaxed">
                          {card.targets.map((tgt) => `"${tgt.english}"`).join(", ")}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => speakMandarin(card.targets.map((t) => t.hanzi).join("，"))}
                        className="p-1.5 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-600 dark:text-rose-300 transition-colors shrink-0 cursor-pointer"
                        title="Listen to pronunciation"
                      >
                        <Volume2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Words Nailed Section */}
            {nailedCards.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Words You Nailed ({nailedCards.length} cards)</span>
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {nailedCards.map((card) => (
                    <div
                      key={card.id}
                      className="p-3 rounded-xl border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/50 dark:bg-emerald-950/30 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {card.targets.map((tgt, tIdx) => (
                            <span
                              key={tgt.id}
                              className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white"
                            >
                              {tgt.hanzi}{" "}
                              <span className="text-[11px] font-normal text-emerald-600 dark:text-emerald-400">
                                ({tgt.pinyin})
                              </span>
                              {tIdx < card.targets.length - 1 && (
                                <span className="text-slate-300 dark:text-slate-600 mx-0.5">·</span>
                              )}
                            </span>
                          ))}
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 break-words leading-relaxed">
                          {card.targets.map((tgt) => `"${tgt.english}"`).join(", ")}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => speakMandarin(card.targets.map((t) => t.hanzi).join("，"))}
                        className="p-1.5 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-600 dark:text-emerald-300 transition-colors shrink-0 cursor-pointer"
                        title="Listen to pronunciation"
                      >
                        <Volume2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Summary Action Buttons */}
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
              <button
                type="button"
                id="btn-summary-back-to-dict"
                data-testid="btn-summary-back-to-dict"
                onClick={handleExitToDictionary}
                className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer"
              >
                Back to Dictionary
              </button>

              {trackerStats.reinforcementCount > 0 && canStartQuiz && (
                <button
                  type="button"
                  id="btn-practice-missed-compound-words"
                  onClick={() => startSession(selectedSessionSize, "missed_only")}
                  className="px-4 py-2.5 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Practice Missed Words ({trackerStats.reinforcementCount})</span>
                </button>
              )}

              <button
                type="button"
                id="btn-new-compound-quiz-session"
                onClick={() => {
                  ttsEngine.stop();
                  setTrackerStats(getCompoundQuizTrackerStats(eligibleEntries));
                  setStage("setup");
                }}
                className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold shadow-md shadow-teal-600/20 flex items-center justify-center gap-1.5 transition-all cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Start New Quiz</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
