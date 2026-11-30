import React, { useState, useEffect, useMemo, useRef } from "react";
import { Check, X } from "lucide-react";
import {
  ChapterModification,
  getChapterModifications,
  getChapterModificationsSummary,
  CHAPTER_MODS_EVENT,
  CHAPTER_MODS_SAVED_EVENT,
} from "../utils/chapterChangesTracker";

interface ChapterModificationsBannerProps {
  onCommitSave?: () => void;
  className?: string;
  onDismiss?: () => void;
}

/**
 * Clean status indicator banner displaying active chapter modification counts in real-time.
 * All modification actions (Save, Export CSV, Detailed Breakdown, History Audit) are centralized
 * on the standalone Active Changes screen accessed via Options menu → Active Changes.
 */
export const ChapterModificationsBanner: React.FC<ChapterModificationsBannerProps> = ({
  className = "",
  onDismiss,
}) => {
  const [modifications, setModifications] = useState<ChapterModification[]>(() =>
    getChapterModifications()
  );
  const [latestModification, setLatestModification] = useState<ChapterModification | null>(() => {
    const initial = getChapterModifications();
    return initial.length > 0 ? initial[0] : null;
  });
  const [isSavedRecently, setIsSavedRecently] = useState<boolean>(false);
  const [isDismissed, setIsDismissed] = useState<boolean>(false);
  const [countdownKey, setCountdownKey] = useState<number>(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(10);

  const bannerRef = useRef<HTMLElement>(null);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sync state whenever chapter modifications change or are saved
  useEffect(() => {
    const handleModsChanged = (e: any) => {
      const updated = e.detail?.modifications ?? getChapterModifications();
      setModifications(updated);
      if (e.detail?.latest) {
        setLatestModification(e.detail.latest);
      } else if (updated.length > 0) {
        setLatestModification(updated[0]);
      } else {
        setLatestModification(null);
      }

      if (updated.length > 0) {
        if (savedTimerRef.current) {
          clearTimeout(savedTimerRef.current);
          savedTimerRef.current = null;
        }
        setIsDismissed(false); // Make status indicator visible on new changes
        setIsSavedRecently(false);
        setRemainingSeconds(10);
        setCountdownKey((prev) => prev + 1); // Reset 10-second countdown on any new change
      }
    };

    const handleSaved = () => {
      if (savedTimerRef.current) {
        clearTimeout(savedTimerRef.current);
      }
      setIsSavedRecently(true);
      savedTimerRef.current = setTimeout(() => {
        setIsSavedRecently(false);
        setModifications([]);
        setLatestModification(null);
        savedTimerRef.current = null;
      }, 2500);
    };

    window.addEventListener(CHAPTER_MODS_EVENT, handleModsChanged);
    window.addEventListener(CHAPTER_MODS_SAVED_EVENT, handleSaved);

    return () => {
      window.removeEventListener(CHAPTER_MODS_EVENT, handleModsChanged);
      window.removeEventListener(CHAPTER_MODS_SAVED_EVENT, handleSaved);
      if (savedTimerRef.current) {
        clearTimeout(savedTimerRef.current);
        savedTimerRef.current = null;
      }
    };
  }, []);

  // Automatically close the pending-changes banner after 10 seconds, resetting whenever countdownKey increments
  useEffect(() => {
    if (modifications.length === 0 || isDismissed || isSavedRecently) {
      return;
    }

    setRemainingSeconds(10);

    const intervalId = setInterval(() => {
      setRemainingSeconds((prev) => (prev > 1 ? prev - 1 : 1));
    }, 1000);

    const timeoutId = setTimeout(() => {
      setIsDismissed(true);
    }, 10000);

    return () => {
      clearInterval(intervalId);
      clearTimeout(timeoutId);
    };
  }, [modifications.length, isDismissed, isSavedRecently, countdownKey]);

  const summary = useMemo(
    () => getChapterModificationsSummary(modifications),
    [modifications]
  );

  const handleDismiss = () => {
    setIsDismissed(true);
    if (onDismiss) onDismiss();
  };

  // If there are no modifications and not just saved, don't show anything
  if (modifications.length === 0 && !isSavedRecently) {
    return null;
  }

  // If user dismissed this instance and not just saved
  if (isDismissed && !isSavedRecently) {
    return null;
  }

  // Saved successfully confirmation indicator
  if (isSavedRecently) {
    return (
      <aside
        ref={bannerRef}
        id="chapter-modifications-banner"
        data-testid="chapter-modifications-banner"
        aria-label="Chapter modifications saved confirmation banner"
        className={`w-full bg-emerald-500/15 dark:bg-emerald-500/20 border-b border-emerald-400 dark:border-emerald-700 text-emerald-950 dark:text-emerald-100 px-3 sm:px-4 py-1.5 transition-all duration-300 z-30 shadow-2xs ${className}`}
      >
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <div className="flex items-center justify-center w-4 h-4 rounded-md bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 shrink-0">
              <Check className="w-3 h-3 animate-in zoom-in duration-200" />
            </div>
            <span className="text-emerald-800 dark:text-emerald-200 font-bold">
              Changes saved successfully! All chapter modifications committed and permanently logged.
            </span>
          </div>
        </div>
      </aside>
    );
  }

  return (
    <aside
      ref={bannerRef}
      id="chapter-modifications-banner"
      data-testid="chapter-modifications-banner"
      aria-label="Chapter active modifications status indicator"
      className={`w-full bg-gradient-to-r from-amber-50/95 via-amber-100/75 to-orange-50/95 dark:from-amber-950/40 dark:via-slate-900/90 dark:to-orange-950/30 border-b border-amber-300/80 dark:border-amber-800/80 text-amber-950 dark:text-amber-100 transition-all duration-300 z-30 shadow-2xs ${className}`}
    >
      <div className="max-w-7xl mx-auto px-3 sm:px-4 py-1.5 sm:py-2">
        {/* Clean Status Indicator Bar */}
        <div className="flex items-center justify-between gap-2 min-w-0">
          {/* Left section: Pulse dot & active changes summary */}
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                modifications.length > 0
                  ? "bg-amber-500 animate-pulse"
                  : "bg-emerald-500"
              }`}
            />
            <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate min-w-0">
              <span className="font-bold text-amber-900 dark:text-amber-200">Active changes:</span>{" "}
              <span className="text-slate-700 dark:text-slate-300">
                {summary.typesLabel} ({summary.totalCount} total)
              </span>
              {latestModification && (
                <span className="hidden md:inline text-amber-800/80 dark:text-amber-400/80 text-[11px] font-normal ml-2 truncate">
                  • Latest: {latestModification.description}
                </span>
              )}
            </div>
          </div>

          {/* Right section: Centralized action hint, countdown & dismiss button */}
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[11px] text-amber-800/80 dark:text-amber-300/80 font-medium hidden sm:inline">
              Manage in Options → Active Changes
            </span>

            <span
              id="chapter-banner-countdown"
              data-testid="chapter-banner-countdown"
              className="px-1.5 py-0.5 rounded-md bg-amber-200/70 dark:bg-amber-900/50 text-amber-900 dark:text-amber-200 text-[10px] font-mono font-bold tabular-nums select-none"
              title={`Automatically closes in ${remainingSeconds}s`}
            >
              {remainingSeconds}s
            </span>

            {/* Dismiss Button */}
            <button
              type="button"
              id="btn-dismiss-chapter-banner"
              data-testid="btn-dismiss-chapter-banner"
              onClick={handleDismiss}
              className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
              title="Dismiss status indicator"
              aria-label="Dismiss banner"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
};
