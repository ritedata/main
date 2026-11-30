import React from "react";
import {
  Play,
  Pause,
  Square,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Moon,
  Sun,
  Timer,
  Repeat,
  Headphones,
  Plus,
  Trash2,
  Music,
  Volume2,
  X,
  Sparkles,
} from "lucide-react";
import { Sentence } from "../types";
import {
  groupWordsWithPunctuation,
  segmentMandarinText,
  convertToPinyin,
  formatCompoundWordPinyin,
} from "../utils/pinyinUtils";
import {
  PlaylistStep,
  PlaylistStepType,
  PlaylistLoopMode,
  SleepTimerMinutes,
  SleepPlaylistConfig,
  SLEEP_PLAYLIST_PRESETS,
  PLAYLIST_SPEED_OPTIONS,
  PLAYLIST_PAUSE_OPTIONS,
  SLEEP_TIMER_OPTIONS,
  LOOP_MODE_OPTIONS,
  formatStepRate,
  formatStepShortLabel,
  formatSleepTimerMmSs,
} from "../utils/sleepPlaylistUtils";

export type SleepStepAudioSource = "mp3" | "tts-zh" | "tts-en" | "pause" | null;
export type SleepPlaylistMode = "mp3" | "tts-en" | "tts-zh";

interface SleepCommutePlaylistPanelProps {
  isOpen: boolean;
  lessonTitle?: string;
  config: SleepPlaylistConfig;
  status: "stopped" | "playing" | "paused";
  activeCard: Sentence | null;
  activeCardDisplayIdx: number; // 0-based index inside displaySentences
  unmutedPosition: number; // 1-based position among unmuted cards
  totalUnmutedCount: number;
  activeCardEnglish: string;
  activeStepIdx: number;
  audioSource: SleepStepAudioSource;
  playlistMode?: SleepPlaylistMode;
  pauseRemainingMs: number | null;
  sleepTimerRemainingSec: number | null;
  hasLessonMp3: boolean;
  activeCardHasTimestamp: boolean;
  errorNotice: string | null;
  onMinimize: () => void;
  onStopAndClose: () => void;
  onPlayPause: () => void;
  onStop: () => void;
  onPrevStep?: () => void;
  onNextStep?: () => void;
  onJumpToStep: (stepIdx: number) => void;
  onPrevCard: () => void;
  onNextCard: () => void;
  onSelectPreset: (presetId: string) => void;
  onAddStep: (type: PlaylistStepType) => void;
  onUpdateStep: (stepId: string, patch: Partial<PlaylistStep>) => void;
  onMoveStep: (index: number, direction: -1 | 1) => void;
  onRemoveStep: (stepId: string) => void;
  onChangeLoopMode: (mode: PlaylistLoopMode) => void;
  onChangeSleepTimer: (minutes: SleepTimerMinutes) => void;
  onToggleNightstandDim: () => void;
}

export const SleepCommutePlaylistPanel: React.FC<SleepCommutePlaylistPanelProps> = ({
  isOpen,
  lessonTitle,
  config,
  status,
  activeCard,
  unmutedPosition,
  totalUnmutedCount,
  activeCardEnglish,
  activeStepIdx,
  audioSource,
  playlistMode = "mp3",
  pauseRemainingMs,
  sleepTimerRemainingSec,
  hasLessonMp3,
  activeCardHasTimestamp,
  errorNotice,
  onMinimize,
  onStopAndClose,
  onPlayPause,
  onStop,
  onJumpToStep,
  onPrevCard,
  onNextCard,
  onSelectPreset,
  onAddStep,
  onUpdateStep,
  onMoveStep,
  onRemoveStep,
  onChangeLoopMode,
  onChangeSleepTimer,
  onToggleNightstandDim,
}) => {
  const displayWords = React.useMemo(() => {
    if (!activeCard) return [];
    if (
      activeCard.words &&
      activeCard.words.length > 0 &&
      !activeCard.words.some((w) => w.detachedFromCompound)
    ) {
      return activeCard.words;
    }
    const rawText = (activeCard.text || "").trim();
    return rawText ? segmentMandarinText(rawText) : [];
  }, [activeCard]);

  const wordUnits = React.useMemo(() => {
    return groupWordsWithPunctuation(displayWords);
  }, [displayWords]);

  if (!isOpen) return null;

  const isDim = config.nightstandDim;
  const steps = config.customSteps;
  const activeStep = steps[activeStepIdx] || steps[0] || null;
  const isPlaying = status === "playing";
  const isPaused = status === "paused";
  const isActiveSession = isPlaying || isPaused;

  const activePreset = SLEEP_PLAYLIST_PRESETS.find((p) => p.id === config.presetId);
  const isCustomModified =
    !activePreset ||
    activePreset.steps.length !== steps.length ||
    activePreset.steps.some((ps, idx) => {
      const cur = steps[idx];
      if (!cur || ps.type !== cur.type) return true;
      if (ps.type === "pause") {
        return Math.abs((ps.pauseSeconds ?? 2) - (cur.pauseSeconds ?? 2)) > 0.01;
      }
      return Math.abs((ps.rate ?? 1) - (cur.rate ?? 1)) > 0.01;
    });

  const pauseTotalMs =
    activeStep?.type === "pause" ? Math.max(500, (activeStep.pauseSeconds ?? 2) * 1000) : 2000;
  const pauseProgressPct =
    activeStep?.type === "pause" && pauseRemainingMs !== null
      ? Math.max(0, Math.min(100, ((pauseTotalMs - pauseRemainingMs) / pauseTotalMs) * 100))
      : 0;

  const surfaceBg = isDim
    ? "bg-slate-950 text-slate-100 border-slate-800"
    : "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border-slate-200 dark:border-slate-800";

  const mutedText = isDim
    ? "text-slate-400"
    : "text-slate-500 dark:text-slate-400";

  const subtleCardBg = isDim
    ? "bg-slate-900/90 border-slate-800"
    : "bg-slate-50 dark:bg-slate-800/70 border-slate-200/80 dark:border-slate-700/80";

  const isTtsOnlyMode = playlistMode === "tts-en" || playlistMode === "tts-zh";

  const sourceLabel = (() => {
    if (isTtsOnlyMode) {
      if (audioSource === "tts-zh") return "Mandarin TTS";
      if (audioSource === "tts-en") return "English TTS";
      if (audioSource === "pause") return "Recall Pause";
      return playlistMode === "tts-en"
        ? "TTS Ready · English Flow"
        : "TTS Ready · Mandarin Flow";
    }
    if (audioSource === "mp3") return "MP3 Clip";
    if (audioSource === "tts-zh") return hasLessonMp3 ? "Mandarin TTS Fallback" : "Mandarin TTS";
    if (audioSource === "tts-en") return "English TTS";
    if (audioSource === "pause") return "Recall Pause";
    if (hasLessonMp3 && activeCardHasTimestamp) return "MP3 Sync Ready";
    return "TTS Ready";
  })();

  return (
    <div
      id="sleep-commute-playlist-modal"
      data-testid="sleep-commute-playlist-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Audio-Only Sleep and Commute Playlist"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-sm sm:p-4"
    >
      {/* Backdrop tap minimizes if active, closes if stopped */}
      <div
        className="absolute inset-0"
        onClick={isActiveSession ? onMinimize : onStopAndClose}
        aria-hidden="true"
      />

      {/* Responsive Sheet / Studio Panel */}
      <div
        className={`relative z-10 w-full sm:max-w-5xl max-h-[94dvh] sm:max-h-[88dvh] rounded-t-3xl sm:rounded-3xl border shadow-2xl flex flex-col overflow-hidden transition-colors ${surfaceBg}`}
      >
        {/* Mobile Drag Handle Affordance */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
          <div
            className={`w-10 h-1.5 rounded-full ${
              isDim ? "bg-slate-700" : "bg-slate-300 dark:bg-slate-700"
            }`}
          />
        </div>

        {/* Sticky Sheet Header */}
        <div
          className={`flex items-center justify-between gap-3 px-4 sm:px-6 py-3 sm:py-4 border-b shrink-0 ${
            isDim ? "border-slate-800" : "border-slate-200 dark:border-slate-800"
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                isDim
                  ? "bg-indigo-950 text-indigo-300 border border-indigo-800/70"
                  : "bg-indigo-600 text-white shadow-xs"
              }`}
            >
              <Headphones className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-bold tracking-tight truncate">
                  Sleep &amp; Commute Audio
                </h2>
                {isPlaying && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-500">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                    <span>Playing</span>
                  </span>
                )}
                {isPaused && (
                  <span className="text-[11px] font-semibold text-amber-500">
                    Paused
                  </span>
                )}
              </div>
              <p className={`text-xs truncate ${mutedText}`}>
                {lessonTitle || "Audio-Only Study Playlist"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Live Sleep Timer Readout */}
            {sleepTimerRemainingSec !== null && sleepTimerRemainingSec > 0 && (
              <div
                id="sleep-timer-countdown-badge"
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-mono font-bold tabular-nums ${
                  isDim
                    ? "bg-indigo-950/70 border-indigo-800 text-indigo-200"
                    : "bg-indigo-50 dark:bg-indigo-950/70 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-200"
                }`}
                title="Sleep timer remaining"
              >
                <Timer className="w-3.5 h-3.5 shrink-0" />
                <span>{formatSleepTimerMmSs(sleepTimerRemainingSec)}</span>
              </div>
            )}

            {/* Nightstand Dim Toggle */}
            <button
              id="btn-toggle-nightstand-dim"
              type="button"
              onClick={onToggleNightstandDim}
              className={`min-h-[44px] min-w-[44px] px-2.5 rounded-xl border flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                isDim
                  ? "bg-slate-900 border-slate-700 text-amber-300 hover:bg-slate-800"
                  : "bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
              }`}
              title={isDim ? "Switch back to standard brightness" : "Nightstand Dim Mode (low glare)"}
              aria-label={isDim ? "Disable Nightstand Dim mode" : "Enable Nightstand Dim mode"}
            >
              {isDim ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              <span className="hidden md:inline">{isDim ? "Bright" : "Nightstand"}</span>
            </button>

            {/* Close / Stop */}
            <button
              id="btn-close-sleep-playlist"
              type="button"
              onClick={onStopAndClose}
              className={`min-h-[44px] min-w-[44px] rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                isDim
                  ? "bg-slate-900 border-slate-700 text-slate-300 hover:bg-rose-950 hover:text-rose-300"
                  : "bg-slate-100 hover:bg-rose-50 dark:bg-slate-800 dark:hover:bg-rose-950/60 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-rose-600"
              }`}
              title="Stop playlist and close"
              aria-label="Stop playlist and close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Two-Column Studio Content */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6">
            {/* LEFT COLUMN: Now Playing Card, Step Track & Large Thumb Transport */}
            <div className="lg:col-span-6 flex flex-col gap-4">
              {/* Now Playing Card */}
              <div className={`rounded-2xl border p-4 sm:p-5 flex flex-col gap-3 ${subtleCardBg}`}>
                {/* Card Counter + Audio Source + Card Jump */}
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono font-bold tabular-nums">
                      Card {totalUnmutedCount > 0 ? unmutedPosition : 0} / {totalUnmutedCount}
                    </span>
                    <span className={`text-[11px] font-medium ${mutedText}`}>
                      · {sourceLabel}
                    </span>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      id="btn-sleep-prev-card"
                      type="button"
                      onClick={onPrevCard}
                      disabled={totalUnmutedCount === 0}
                      className={`min-h-[44px] min-w-[44px] px-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        isDim
                          ? "bg-slate-950 border-slate-800 text-slate-300 hover:bg-slate-800"
                          : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                      }`}
                      title="Jump to previous card"
                      aria-label="Previous card"
                    >
                      <ChevronLeft className="w-4 h-4" />
                      <span className="hidden xs:inline">Card</span>
                    </button>
                    <button
                      id="btn-sleep-next-card"
                      type="button"
                      onClick={onNextCard}
                      disabled={totalUnmutedCount === 0}
                      className={`min-h-[44px] min-w-[44px] px-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        isDim
                          ? "bg-slate-950 border-slate-800 text-slate-300 hover:bg-slate-800"
                          : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                      }`}
                      title="Jump to next card"
                      aria-label="Next card"
                    >
                      <span className="hidden xs:inline">Card</span>
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Active Sentence Display */}
                {activeCard ? (
                  <div className="py-2 space-y-3">
                    {wordUnits.length > 0 ? (
                      <div
                        data-testid="sleep-active-card-hanzi"
                        aria-label={activeCard.text}
                        className={`flex flex-wrap items-start gap-x-3.5 sm:gap-x-4 gap-y-3 ${
                          isDim ? "text-slate-100" : "text-slate-900 dark:text-white"
                        }`}
                      >
                        {wordUnits.map((unit) => {
                          if (unit.isStandalonePunctuation && unit.standaloneText) {
                            return (
                              <span
                                key={unit.id}
                                className="inline-block text-2xl sm:text-3xl font-bold leading-snug tracking-tight whitespace-nowrap shrink-0 select-none"
                              >
                                {unit.standaloneText}
                              </span>
                            );
                          }

                          if (!unit.word) return null;
                          const word = unit.word;
                          const cleanChar = (word.char || "").trim();
                          const hasChineseChar = /[\u4e00-\u9fa5]/.test(cleanChar);
                          const isCompound =
                            (word.charDetails && word.charDetails.length >= 2) ||
                            (Array.from(cleanChar).length >= 2 && hasChineseChar);
                          const rawWordPinyin =
                            (word.pinyin || "").trim() ||
                            (hasChineseChar ? convertToPinyin(cleanChar) : "");
                          const displayWordPinyin = rawWordPinyin
                            ? formatCompoundWordPinyin(rawWordPinyin, Boolean(isCompound))
                            : "";

                          return (
                            <div
                              key={unit.id}
                              data-testid="sleep-word-unit"
                              className="inline-flex items-start flex-nowrap shrink-0"
                            >
                              {unit.leadingPunctuation && (
                                <span className="text-2xl sm:text-3xl font-bold leading-snug tracking-tight whitespace-nowrap select-none mr-0.5">
                                  {unit.leadingPunctuation}
                                </span>
                              )}
                              <div className="flex flex-col items-center">
                                <span className="text-2xl sm:text-3xl font-bold leading-snug tracking-tight whitespace-nowrap">
                                  {word.char}
                                </span>
                                {displayWordPinyin && (
                                  <span
                                    data-testid="sleep-word-pinyin"
                                    className={`text-xs sm:text-sm font-sans font-medium leading-tight tracking-wide text-center whitespace-nowrap mt-1 ${
                                      isDim ? "text-indigo-300/90" : "text-indigo-700 dark:text-indigo-300"
                                    }`}
                                  >
                                    {displayWordPinyin}
                                  </span>
                                )}
                              </div>
                              {unit.trailingPunctuation && (
                                <span className="text-2xl sm:text-3xl font-bold leading-snug tracking-tight whitespace-nowrap select-none ml-0.5">
                                  {unit.trailingPunctuation}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <>
                        <p
                          data-testid="sleep-active-card-hanzi"
                          className={`text-2xl sm:text-3xl font-bold leading-snug tracking-tight break-words ${
                            isDim ? "text-slate-100" : "text-slate-900 dark:text-white"
                          }`}
                        >
                          {activeCard.text}
                        </p>
                        {activeCard.pinyin && (
                          <p
                            className={`text-sm sm:text-base font-medium leading-relaxed ${
                              isDim ? "text-indigo-300/90" : "text-indigo-700 dark:text-indigo-300"
                            }`}
                          >
                            {activeCard.pinyin}
                          </p>
                        )}
                      </>
                    )}
                    <p className={`text-sm leading-relaxed ${mutedText}`}>
                      {activeCardEnglish || "English translation will resolve automatically when played."}
                    </p>
                  </div>
                ) : (
                  <div className={`py-6 text-center text-sm ${mutedText}`}>
                    No unmuted cards are available in the current view.
                  </div>
                )}

                {/* Pause Countdown Progress Bar */}
                {activeStep?.type === "pause" && pauseRemainingMs !== null && isActiveSession && (
                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                      <span className={mutedText}>Recall pause</span>
                      <span className="font-bold text-amber-500">
                        {(Math.max(0, pauseRemainingMs) / 1000).toFixed(1)}s left
                      </span>
                    </div>
                    <div
                      className={`w-full h-1.5 rounded-full overflow-hidden ${
                        isDim ? "bg-slate-800" : "bg-slate-200 dark:bg-slate-700"
                      }`}
                    >
                      <div
                        className="h-full bg-amber-500 transition-all duration-100"
                        style={{ width: `${pauseProgressPct}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Active Step Sequence Strip (Clickable to jump to step) */}
                <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
                  <div className={`text-[11px] font-semibold uppercase tracking-wider mb-2 ${mutedText}`}>
                    Card Pattern ({steps.length} {steps.length === 1 ? "Step" : "Steps"})
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {steps.map((step, idx) => {
                      const isCurrent = idx === activeStepIdx;
                      return (
                        <button
                          key={step.id}
                          type="button"
                          onClick={() => onJumpToStep(idx)}
                          className={`min-h-[44px] px-2.5 py-1.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-center ${
                            isCurrent
                              ? isDim
                                ? "bg-indigo-950 border-indigo-500 text-indigo-100 ring-1 ring-indigo-500/50"
                                : "bg-indigo-600 border-indigo-600 text-white shadow-xs"
                              : isDim
                              ? "bg-slate-950/70 border-slate-800 text-slate-300 hover:bg-slate-800"
                              : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-indigo-300 dark:hover:border-indigo-700"
                          }`}
                          title={`Jump to Step ${idx + 1}: ${formatStepShortLabel(step)}`}
                        >
                          <span
                            className={`text-[10px] font-mono font-bold uppercase tabular-nums ${
                              isCurrent
                                ? isDim
                                  ? "text-indigo-300"
                                  : "text-indigo-100"
                                : mutedText
                            }`}
                          >
                            Step {idx + 1}
                          </span>
                          <span className="text-xs font-bold truncate tabular-nums">
                            {formatStepShortLabel(step)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Error / Notice Banner */}
              {errorNotice && (
                <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 px-3.5 py-2.5 text-xs font-medium text-amber-800 dark:text-amber-200">
                  {errorNotice}
                </div>
              )}

              {/* Thumb-Zone Transport Controls (>= 44x44px minimum, 56px primary CTA) */}
              <div
                className={`rounded-2xl border p-3.5 sm:p-4 flex flex-col gap-3 ${subtleCardBg}`}
              >
                <div className="flex items-center justify-center gap-2.5">
                  <button
                    id="btn-sleep-play-pause"
                    data-testid="btn-sleep-play-pause"
                    type="button"
                    onClick={onPlayPause}
                    disabled={totalUnmutedCount === 0 || steps.length === 0}
                    className={`min-h-[56px] w-full max-w-[240px] px-5 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 transition-all shadow-md cursor-pointer active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed ${
                      isPlaying
                        ? "bg-amber-500 hover:bg-amber-600 text-white"
                        : isDim
                        ? "bg-indigo-600 hover:bg-indigo-500 text-white"
                        : "bg-emerald-600 hover:bg-emerald-700 text-white"
                    }`}
                    aria-label={isPlaying ? "Pause playlist" : "Start audio playlist"}
                  >
                    {isPlaying ? (
                      <>
                        <Pause className="w-5 h-5 fill-current shrink-0" />
                        <span>Pause</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-5 h-5 fill-current shrink-0" />
                        <span>{isPaused ? "Resume" : "Start Playlist"}</span>
                      </>
                    )}
                  </button>

                  {isActiveSession && (
                    <button
                      id="btn-sleep-stop"
                      data-testid="btn-sleep-stop"
                      type="button"
                      onClick={onStop}
                      className={`min-h-[56px] min-w-[56px] rounded-2xl border flex items-center justify-center shrink-0 transition-colors cursor-pointer active:scale-95 ${
                        isDim
                          ? "bg-slate-950 border-slate-800 text-rose-400 hover:bg-rose-950/60"
                          : "bg-slate-900 dark:bg-slate-800 border-slate-800 text-rose-400 hover:bg-slate-800"
                      }`}
                      title="Stop playlist playback"
                      aria-label="Stop playlist playback"
                    >
                      <Square className="w-4 h-4 fill-current" />
                    </button>
                  )}
                </div>

                <p className={`text-[11px] text-center ${mutedText}`}>
                  OS lock-screen &amp; headset media controls active
                </p>
              </div>
            </div>

            {/* RIGHT COLUMN: Loop Mode, Sleep Timer, Presets & Custom Step Builder */}
            <div className="lg:col-span-6 flex flex-col gap-4">
              {/* Loop Mode & Sleep Timer */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Loop Mode Selector */}
                <div className={`rounded-2xl border p-3.5 space-y-2.5 ${subtleCardBg}`}>
                  <div className="flex items-center gap-1.5 text-xs font-bold">
                    <Repeat className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                    <span>Loop Behavior</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {LOOP_MODE_OPTIONS.filter((opt) => opt.value !== "single-card").map((opt) => {
                      const active = config.loopMode === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => onChangeLoopMode(opt.value)}
                          title={opt.hint}
                          className={`min-h-[44px] px-2 py-1.5 rounded-xl border text-[11px] font-bold transition-colors cursor-pointer ${
                            active
                              ? "bg-indigo-600 border-indigo-600 text-white shadow-xs"
                              : isDim
                              ? "bg-slate-950 border-slate-800 text-slate-300 hover:bg-slate-800"
                              : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Sleep Timer Selector */}
                <div className={`rounded-2xl border p-3.5 space-y-2.5 ${subtleCardBg}`}>
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="flex items-center gap-1.5">
                      <Timer className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                      <span>Sleep Timer</span>
                    </span>
                    {sleepTimerRemainingSec !== null && sleepTimerRemainingSec > 0 && (
                      <span className="font-mono text-indigo-500 tabular-nums">
                        {formatSleepTimerMmSs(sleepTimerRemainingSec)}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {SLEEP_TIMER_OPTIONS.map((opt) => {
                      const active = config.sleepTimerMinutes === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => onChangeSleepTimer(opt.value)}
                          className={`min-h-[44px] px-2 py-1.5 rounded-xl border text-xs font-mono font-bold transition-colors cursor-pointer tabular-nums ${
                            active
                              ? "bg-indigo-600 border-indigo-600 text-white shadow-xs"
                              : isDim
                              ? "bg-slate-950 border-slate-800 text-slate-300 hover:bg-slate-800"
                              : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Study Pattern Presets */}
              <div className={`rounded-2xl border p-3.5 sm:p-4 space-y-2.5 ${subtleCardBg}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                    <span>Pattern Presets</span>
                  </div>
                  {isCustomModified && (
                    <span className="text-[11px] font-semibold text-indigo-500">
                      Custom pattern active
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {SLEEP_PLAYLIST_PRESETS.map((preset) => {
                    const isSelected = !isCustomModified && config.presetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => onSelectPreset(preset.id)}
                        className={`min-h-[52px] px-3 py-2 rounded-xl border text-left transition-all cursor-pointer ${
                          isSelected
                            ? isDim
                              ? "bg-indigo-950 border-indigo-500 text-indigo-100"
                              : "bg-indigo-50 dark:bg-indigo-950/60 border-indigo-500 text-indigo-950 dark:text-indigo-100"
                            : isDim
                            ? "bg-slate-950 border-slate-800 text-slate-200 hover:bg-slate-800"
                            : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:border-indigo-300 dark:hover:border-indigo-700"
                        }`}
                      >
                        <div className="text-xs font-bold">{preset.label}</div>
                        <div className={`text-[11px] truncate ${mutedText}`}>
                          {preset.description}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Customizable Step Builder */}
              <div className={`rounded-2xl border p-3.5 sm:p-4 space-y-3 ${subtleCardBg}`}>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-bold">Customize Steps Per Card</span>
                  <span className={`text-[11px] ${mutedText}`}>
                    {isTtsOnlyMode
                      ? "Hands-free TTS playback · MP3 audio bypassed"
                      : "MP3 clips play when timestamped · TTS fallback otherwise"}
                  </span>
                </div>

                {/* Hairline Step List */}
                <div
                  className={`divide-y rounded-xl border overflow-hidden ${
                    isDim
                      ? "divide-slate-800 border-slate-800 bg-slate-950/80"
                      : "divide-slate-200 dark:divide-slate-700/80 border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900"
                  }`}
                >
                  {steps.map((step, index) => (
                    <div
                      key={step.id}
                      data-testid={`sleep-custom-step-row-${index}`}
                      className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2 sm:py-2"
                    >
                      <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap min-w-0 flex-1">
                        <span
                          className={`w-6 h-6 rounded-lg text-[11px] font-mono font-bold flex items-center justify-center shrink-0 tabular-nums ${
                            index === activeStepIdx
                              ? "bg-indigo-600 text-white"
                              : isDim
                              ? "bg-slate-800 text-slate-300"
                              : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                          }`}
                        >
                          {index + 1}
                        </span>

                        {/* Step Audio Type */}
                        <select
                          aria-label={`Step ${index + 1} type`}
                          value={step.type}
                          onChange={(e) => {
                            const nextType = e.target.value as PlaylistStepType;
                            onUpdateStep(step.id, {
                              type: nextType,
                              rate: nextType === "pause" ? undefined : step.rate ?? 1.0,
                              pauseSeconds: nextType === "pause" ? step.pauseSeconds ?? 2.0 : undefined,
                            });
                          }}
                          className={`min-h-[40px] flex-1 min-w-[96px] sm:flex-none px-2.5 rounded-lg border text-xs font-bold cursor-pointer outline-none ${
                            isDim
                              ? "bg-slate-900 border-slate-700 text-slate-100"
                              : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100"
                          }`}
                        >
                          <option value="mandarin">Mandarin</option>
                          <option value="english">English</option>
                          <option value="pause">Pause</option>
                        </select>

                        {/* Rate or Pause Duration Control */}
                        {step.type === "pause" ? (
                          <select
                            aria-label={`Step ${index + 1} pause duration`}
                            value={String(step.pauseSeconds ?? 2)}
                            onChange={(e) =>
                              onUpdateStep(step.id, {
                                pauseSeconds: parseFloat(e.target.value),
                              })
                            }
                            className={`min-h-[40px] shrink-0 px-2.5 rounded-lg border text-xs font-mono font-bold cursor-pointer outline-none tabular-nums ${
                              isDim
                                ? "bg-slate-900 border-slate-700 text-amber-300"
                                : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-amber-700 dark:text-amber-300"
                            }`}
                          >
                            {PLAYLIST_PAUSE_OPTIONS.map((secs) => (
                              <option key={secs} value={String(secs)}>
                                {secs % 1 === 0 ? `${secs}.0s` : `${secs}s`}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <select
                            aria-label={`Step ${index + 1} playback speed`}
                            value={String(step.rate ?? 1)}
                            onChange={(e) =>
                              onUpdateStep(step.id, {
                                rate: parseFloat(e.target.value),
                              })
                            }
                            className={`min-h-[40px] shrink-0 px-2.5 rounded-lg border text-xs font-mono font-bold cursor-pointer outline-none tabular-nums ${
                              isDim
                                ? "bg-slate-900 border-slate-700 text-indigo-300"
                                : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-indigo-700 dark:text-indigo-300"
                            }`}
                          >
                            {PLAYLIST_SPEED_OPTIONS.map((rateVal) => (
                              <option key={rateVal} value={String(rateVal)}>
                                {formatStepRate(rateVal)}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>

                      {/* Reorder & Remove Controls */}
                      <div
                        className={`flex items-center justify-end gap-1.5 sm:gap-1 shrink-0 pt-1.5 sm:pt-0 border-t sm:border-t-0 ${
                          isDim ? "border-slate-800" : "border-slate-100 dark:border-slate-800/80"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onMoveStep(index, -1)}
                          disabled={index === 0}
                          className={`min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${
                            isDim
                              ? "text-slate-300 hover:bg-slate-800"
                              : "text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                          }`}
                          title="Move step up"
                          aria-label={`Move step ${index + 1} up`}
                        >
                          <ChevronUp className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onMoveStep(index, 1)}
                          disabled={index === steps.length - 1}
                          className={`min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${
                            isDim
                              ? "text-slate-300 hover:bg-slate-800"
                              : "text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                          }`}
                          title="Move step down"
                          aria-label={`Move step ${index + 1} down`}
                        >
                          <ChevronDown className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveStep(step.id)}
                          disabled={steps.length <= 1}
                          className={`min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${
                            isDim
                              ? "text-rose-400 hover:bg-rose-950/60"
                              : "text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                          }`}
                          title={steps.length <= 1 ? "At least 1 step is required" : "Remove step"}
                          aria-label={`Remove step ${index + 1}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Add Step Buttons */}
                <div className="flex flex-wrap sm:grid sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => onAddStep("mandarin")}
                    className={`min-h-[44px] flex-1 min-w-[116px] sm:min-w-0 px-2.5 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                      isDim
                        ? "bg-slate-950 border-slate-800 text-indigo-300 hover:bg-slate-800"
                        : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-slate-800"
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <Music className="w-3.5 h-3.5 shrink-0" />
                    <span>Mandarin</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onAddStep("pause")}
                    className={`min-h-[44px] flex-1 min-w-[116px] sm:min-w-0 px-2.5 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                      isDim
                        ? "bg-slate-950 border-slate-800 text-amber-300 hover:bg-slate-800"
                        : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-slate-800"
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <Timer className="w-3.5 h-3.5 shrink-0" />
                    <span>Pause</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onAddStep("english")}
                    className={`min-h-[44px] flex-1 min-w-[116px] sm:min-w-0 px-2.5 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                      isDim
                        ? "bg-slate-950 border-slate-800 text-emerald-300 hover:bg-slate-800"
                        : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-slate-800"
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <Volume2 className="w-3.5 h-3.5 shrink-0" />
                    <span>English</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
