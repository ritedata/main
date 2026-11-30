import React, { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import {
  Play,
  Pause,
  Square,
  Volume1,
  Volume2,
  Sliders,
  Type,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Check,
  RotateCcw,
  BookOpen,
  Trash2,
  ArrowUpDown,
  Shuffle,
  AlertTriangle,
  Languages,
  Loader2,
  Star,
  Bookmark,
  Layers,
  Hash,
  Filter,
  X,
  Upload,
  FileText,
  Focus,
  Minimize2,
  Mic,
  MicOff,
  Repeat,
  StickyNote,
  Search,
  Eye,
  EyeOff,
  Edit3,
  VolumeX,
  Network,
  Unlink,
  LayoutList,
  CloudDownload,
  Copy,
  Tag,
  Music,
  GraduationCap,
  Ban,
  GitBranch,
  Gauge,
  Link2,
  Headphones,
} from "lucide-react";
import {
  getLedgerScopeKey,
  loadSentenceLedger,
  loadWordsLedger,
  loadSavedPracticeSession,
  getSentenceQuizStatus,
  isWordTestedInWordsLedger,
  getSentenceUniqueKey,
  isSentenceFlaggedToResumeLater,
  PRACTICE_LEDGER_UPDATED_EVENT,
  SentenceLedgerState,
  WordsLedgerState,
} from "../utils/practiceLedger";
import {
  TextDocument,
  Sentence,
  WordItem,
  AudioSettings,
  SavedWord,
  StarredSentence,
  SentenceLoopCount,
  CustomCompoundEntry,
  SentenceVariantsResult,
} from "../types";
import { pinyin } from "pinyin-pro";
import { ttsEngine } from "../utils/speechSynthesis";
import {
  getToneColorClass,
  groupWordsWithPunctuation,
  detachCompoundWords,
  sentenceContainsSavedWord,
  convertToPinyin,
  segmentMandarinText,
  isChinese,
  applyPinyinToWords,
  getSentenceImportIndex,
} from "../utils/pinyinUtils";
import { lookupBuiltInDictionary } from "../utils/hskDictionary";
import { getCustomCompoundEntryByWord, getCustomCompoundEntries, isCustomCompoundWord, getQuizExcludedCompoundWordsSet } from "../utils/mandarinDictionary";
import { getQuizExcludedSingleCharRuleOverridesSet, RULE_BASED_UPDATED_EVENT, RULE_BASED_STORAGE_KEY } from "../utils/ruleBasedDictionary";
import { isSentenceExcludedFromQuiz } from "../utils/properNounUtils";
import { ExamplePhrasesModal } from "./ExamplePhrasesModal";
import { SentenceSyntaxModal } from "./SentenceSyntaxModal";
import { SentenceVariantsModal } from "./SentenceVariantsModal";
import {
  prefetchSyntaxAnalysis,
  initSyntaxCache,
  getCachedSyntaxAnalysis,
  extractConstituentSequence,
  getOrComputeSentenceConstituentSequence,
  computeSyntacticComplexityScore,
} from "../utils/syntaxCache";
import { SentenceCategoryModal, CategoryApplyScope } from "./SentenceCategoryModal";
import { EditSentenceModal } from "./EditSentenceModal";
import { SentenceTranslationField } from "./SentenceTranslationField";
import { SentenceNotesField } from "./SentenceNotesField";
import { translationService } from "../utils/translationService";
import { getCloudRegistry, transformCloudUrl, getStreamableAudioUrl, getSafeExternalHref } from "../utils/cloudImportUtils";
import { formatSecondsToMmSs } from "../utils/audioSyncUtils";
import { resolveOfflineAudioUrl } from "../utils/offlineCacheService";
import {
  SleepCommutePlaylistPanel,
  SleepPlaylistMode,
  SleepStepAudioSource,
} from "./SleepCommutePlaylistPanel";
import {
  PlaylistStep,
  PlaylistStepType,
  PlaylistLoopMode,
  SleepTimerMinutes,
  SleepPlaylistConfig,
  SLEEP_PLAYLIST_PRESETS,
  loadSleepPlaylistConfig,
  saveSleepPlaylistConfig,
  clonePlaylistSteps,
  createPlaylistStep,
  computeSentenceClipWindows,
  getSilentKeepAliveWavUrl,
  formatStepShortLabel,
  formatSleepTimerMmSs,
} from "../utils/sleepPlaylistUtils";

type SentenceSortMode = "original" | "random" | "pinyin-asc" | "length-asc" | "length-desc" | "syntax-asc" | "syntax-desc";
type MuteFilterMode = "all" | "unmuted" | "muted";
export type TestedFilterMode = "all" | "tested" | "resume_later" | "untested";
export type QuizStatusFilterMode = "all" | "included" | "excluded" | "contains_excluded_words" | "with_url";

interface FilterOption {
  id: string;
  label: string;
  count: number;
}

interface MultiSelectFilterProps {
  label: string;
  shortLabel: string;
  icon: React.ReactNode;
  accentColor: "indigo" | "teal" | "purple";
  allLabel: string;
  options: FilterOption[];
  uncategorizedOption?: FilterOption;
  selectedIds: string[];
  onChange: (selected: string[]) => void;
  onStopPlayback?: () => void;
  onOpenChange?: (isOpen: boolean) => void;
  disabled?: boolean;
  disabledTooltip?: string;
}

const MultiSelectFilter: React.FC<MultiSelectFilterProps> = ({
  label,
  shortLabel,
  icon,
  accentColor,
  allLabel,
  options,
  uncategorizedOption,
  selectedIds,
  onChange,
  onStopPlayback,
  onOpenChange,
  disabled = false,
  disabledTooltip,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Notify parent component of filter open/closed state
  useEffect(() => {
    onOpenChange?.(isOpen);
  }, [isOpen, onOpenChange]);

  // Close menu if disabled state becomes active
  useEffect(() => {
    if (disabled && isOpen) {
      setIsOpen(false);
    }
  }, [disabled, isOpen]);

  // Compute exact viewport-safe position on open, resize, and scroll
  useLayoutEffect(() => {
    if (!isOpen) return;

    const updatePosition = () => {
      if (!dropdownRef.current) return;
      const rect = dropdownRef.current.getBoundingClientRect();
      const viewportWidth = Math.min(
        window.innerWidth || Infinity,
        document.documentElement.clientWidth || Infinity,
        document.body.clientWidth || Infinity
      );

      // Fit comfortable menu width between 200px and (screen - 24px)
      const maxAvailableWidth = Math.max(200, viewportWidth - 24);
      const menuWidth = Math.min(260, maxAvailableWidth);

      const viewportHeight = Math.min(
        window.innerHeight || Infinity,
        document.documentElement.clientHeight || Infinity
      );

      // Ensure menu remains within 12px margin of both viewport edges
      let desiredScreenLeft = rect.left;
      if (desiredScreenLeft + menuWidth > viewportWidth - 12) {
        desiredScreenLeft = viewportWidth - 12 - menuWidth;
      }
      if (desiredScreenLeft < 12) {
        desiredScreenLeft = 12;
      }

      const relativeLeft = desiredScreenLeft - rect.left;
      const spaceBelow = viewportHeight - rect.bottom - 16;
      const maxMenuHeight = Math.max(200, Math.min(480, spaceBelow));

      setMenuStyle({
        left: `${relativeLeft}px`,
        width: `${menuWidth}px`,
        maxWidth: `calc(100vw - 24px)`,
        maxHeight: `${maxMenuHeight}px`,
        overflowY: "auto",
      });
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [isOpen]);

  // Close dropdown on outside click or Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  const allAvailableIds = useMemo(() => {
    const ids = options.map((o) => o.id);
    if (uncategorizedOption && uncategorizedOption.count > 0) {
      ids.push("uncategorized");
    }
    return ids;
  }, [options, uncategorizedOption]);

  const totalCount = useMemo(() => {
    let sum = options.reduce((acc, o) => acc + o.count, 0);
    if (uncategorizedOption) sum += uncategorizedOption.count;
    return sum;
  }, [options, uncategorizedOption]);

  const isAllSelected =
    selectedIds.length === 0 ||
    (allAvailableIds.length > 0 && selectedIds.length === allAvailableIds.length);

  const toggleOption = (id: string) => {
    onStopPlayback?.();
    if (selectedIds.length === 0) {
      // Previously "All" -> selecting this single one
      onChange([id]);
      return;
    }

    if (selectedIds.includes(id)) {
      const next = selectedIds.filter((item) => item !== id);
      onChange(next);
    } else {
      const next = [...selectedIds, id];
      if (allAvailableIds.length > 0 && next.length === allAvailableIds.length) {
        onChange([]);
      } else {
        onChange(next);
      }
    }
  };

  const handleSelectAll = () => {
    onStopPlayback?.();
    onChange([]);
  };

  const handleClear = () => {
    onStopPlayback?.();
    onChange([]);
  };

  // Determine trigger button display text
  let buttonDisplayText = "All";
  if (selectedIds.length === 1) {
    if (selectedIds[0] === "uncategorized") {
      buttonDisplayText = uncategorizedOption?.label || "None";
    } else {
      const matched = options.find((o) => o.id === selectedIds[0]);
      if (matched) {
        // Strip redundant prefix so "Class: Class 1" becomes "Class: 1"
        const simplified = matched.label.replace(
          new RegExp(`^(${label}|${shortLabel}|Chapter|Class)\\s*`, "i"),
          ""
        );
        buttonDisplayText = simplified || matched.label;
      } else {
        buttonDisplayText = selectedIds[0];
      }
    }
  } else if (selectedIds.length > 1 && !isAllSelected) {
    buttonDisplayText = `${selectedIds.length} Sel`;
  }

  const isFiltered = selectedIds.length > 0 && !isAllSelected;

  const accentStyles =
    accentColor === "purple"
      ? {
          activeBorder:
            "border-purple-400 dark:border-purple-600 bg-purple-50/80 dark:bg-purple-950/60 text-purple-900 dark:text-purple-200 ring-2 ring-purple-500/20",
          badge: "bg-purple-600 text-white",
          checkboxActive: "bg-purple-600 border-purple-600 text-white",
          activeBg: "bg-purple-50/70 dark:bg-purple-950/50 text-purple-950 dark:text-purple-200",
        }
      : accentColor === "indigo"
      ? {
          activeBorder:
            "border-indigo-400 dark:border-indigo-600 bg-indigo-50/80 dark:bg-indigo-950/60 text-indigo-900 dark:text-indigo-200 ring-2 ring-indigo-500/20",
          badge: "bg-indigo-600 text-white",
          checkboxActive: "bg-indigo-600 border-indigo-600 text-white",
          activeBg: "bg-indigo-50/70 dark:bg-indigo-950/50 text-indigo-950 dark:text-indigo-200",
        }
      : {
          activeBorder:
            "border-teal-400 dark:border-teal-600 bg-teal-50/80 dark:bg-teal-950/60 text-teal-900 dark:text-teal-200 ring-2 ring-teal-500/20",
          badge: "bg-teal-600 text-white",
          checkboxActive: "bg-teal-600 border-teal-600 text-white",
          activeBg: "bg-teal-50/70 dark:bg-teal-950/50 text-teal-950 dark:text-teal-200",
        };

  return (
    <div className="relative shrink-0" ref={dropdownRef}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          if (!disabled) {
            setIsOpen((prev) => !prev);
          }
        }}
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-all select-none shrink-0 ${
          disabled
            ? "opacity-40 bg-slate-100/70 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed shadow-none"
            : isFiltered
            ? `${accentStyles.activeBorder} cursor-pointer`
            : "bg-slate-100 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700/80 cursor-pointer"
        }`}
        title={
          disabled
            ? disabledTooltip || `No ${label.toLowerCase()} available in this text`
            : `Filter by ${label} (Click for multi-selection)`
        }
      >
        {icon}
        <span className="text-slate-500 dark:text-slate-400 text-[11px] font-bold shrink-0">
          {shortLabel}:
        </span>
        <span className="font-bold text-xs whitespace-nowrap">
          {buttonDisplayText}
        </span>
        {isFiltered && (
          <span
            className={`px-1.5 py-0.2 rounded-full font-extrabold text-[10px] shrink-0 ${accentStyles.badge}`}
          >
            {selectedIds.length}
          </span>
        )}
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 shrink-0 ${
            isOpen ? "rotate-180" : ""
          }`}
        />
      </button>

      {isOpen && (
        <div
          style={{
            ...menuStyle,
            maxHeight: menuStyle.maxHeight || "min(480px, 60vh)",
            overflowY: "auto",
          }}
          className="absolute top-full mt-1.5 z-50 bg-white dark:bg-slate-900 rounded-2xl p-2.5 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-1.5 animate-in fade-in zoom-in-95 max-w-[calc(100vw-24px)] box-border max-h-[60vh] sm:max-h-[75vh] overflow-y-auto"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-2 py-1 border-b border-slate-100 dark:border-slate-800">
            <span className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 min-w-0">
              {icon}
              <span className="truncate">{label}</span>
            </span>
            <button
              type="button"
              onClick={isFiltered ? handleClear : handleSelectAll}
              className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer shrink-0 ml-2"
            >
              {isFiltered ? "Reset (All)" : "All"}
            </button>
          </div>

          {/* Option list */}
          <div className="max-h-60 overflow-y-auto space-y-0.5 pr-0.5 custom-scrollbar">
            {/* "All" checkbox */}
            <button
              type="button"
              onClick={handleSelectAll}
              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-left text-xs font-semibold transition-colors cursor-pointer ${
                isAllSelected
                  ? "bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  : "hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-300"
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <div
                  className={`w-4 h-4 rounded-md border flex items-center justify-center transition-colors shrink-0 ${
                    isAllSelected
                      ? accentStyles.checkboxActive
                      : "border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                  }`}
                >
                  {isAllSelected && <Check className="w-3 h-3 text-white stroke-[3]" />}
                </div>
                <span className="font-bold whitespace-nowrap">{allLabel}</span>
              </div>
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 font-mono shrink-0 ml-2">
                {totalCount}
              </span>
            </button>

            <div className="h-px bg-slate-100 dark:bg-slate-800 my-1" />

            {/* Individual chapter/class options with checkboxes */}
            {options.map((opt) => {
              const isChecked = selectedIds.includes(opt.id);
              return (
                <button
                  type="button"
                  key={opt.id}
                  onClick={() => toggleOption(opt.id)}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-left text-xs font-semibold transition-colors cursor-pointer ${
                    isChecked
                      ? accentStyles.activeBg
                      : "hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-300"
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <div
                      className={`w-4 h-4 rounded-md border flex items-center justify-center transition-colors shrink-0 ${
                        isChecked
                          ? accentStyles.checkboxActive
                          : "border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                      }`}
                    >
                      {isChecked && <Check className="w-3 h-3 text-white stroke-[3]" />}
                    </div>
                    <span className="break-words leading-tight">{opt.label}</span>
                  </div>
                  <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 font-mono shrink-0 ml-2">
                    {opt.count}
                  </span>
                </button>
              );
            })}

            {/* Uncategorized option if present */}
            {uncategorizedOption && uncategorizedOption.count > 0 && (
              <button
                type="button"
                onClick={() => toggleOption("uncategorized")}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-left text-xs font-semibold transition-colors cursor-pointer ${
                  selectedIds.includes("uncategorized")
                    ? accentStyles.activeBg
                    : "hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-300"
                }`}
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <div
                    className={`w-4 h-4 rounded-md border flex items-center justify-center transition-colors shrink-0 ${
                      selectedIds.includes("uncategorized")
                        ? accentStyles.checkboxActive
                        : "border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                    }`}
                  >
                    {selectedIds.includes("uncategorized") && (
                      <Check className="w-3 h-3 text-white stroke-[3]" />
                    )}
                  </div>
                  <span className="italic text-slate-600 dark:text-slate-400 break-words leading-tight">
                    {uncategorizedOption.label}
                  </span>
                </div>
                <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 font-mono shrink-0 ml-2">
                  {uncategorizedOption.count}
                </span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export type CardLayoutMode = "compact" | "standard";

interface TextReaderViewProps {
  document: TextDocument | null;
  settings: AudioSettings;
  cardLayoutMode?: CardLayoutMode;
  onToggleCardLayoutMode?: (mode: CardLayoutMode) => void;
  savedWords?: SavedWord[];
  customCompounds?: CustomCompoundEntry[];
  starredSentenceIds?: string[];
  starredSentences?: StarredSentence[];
  activeVocabFilters?: string[];
  onUpdateVocabFilters?: (vocabFilters: string[]) => void;
  isFocusMode?: boolean;
  onToggleFocusMode?: () => void;
  isControlsHidden?: boolean;
  onToggleHideControls?: () => void;
  onSetHideControls?: (hidden: boolean) => void;
  onUpdateSettings: (newSettings: AudioSettings) => void;
  onUpdateSentenceNotes?: (sentenceId: string, notes: string) => void;
  onUpdateSentenceTranslation?: (sentenceId: string, translation: string) => void;
  onEditSentence?: (
    sentenceId: string,
    newText: string,
    newPinyin?: string,
    newTranslation?: string,
    newNotes?: string,
    chapterNumber?: string,
    classNumber?: string,
    originalText?: string
  ) => void;
  onAppendExampleToDeck?: (example: {
    chinese: string;
    pinyin?: string;
    english?: string;
    sourceSentence?: Sentence | null;
    notes?: string;
  }) => void;
  onSelectWord: (word: WordItem, sentenceContext: string) => void;
  onOpenPronunciationStudio: (sentence: Sentence) => void;
  onOpenAnalysis?: () => void;
  onClearAll?: () => void;
  onDeleteSentence?: (sentenceId: string) => void;
  onToggleMuteSentence?: (sentence: Sentence) => void;
  onToggleExcludeQuizSentence?: (sentence: Sentence) => void;
  onToggleTagSentence?: (sentence: Sentence) => void;
  onToggleStarSentence?: (sentence: Sentence) => void;
  onAssignSentenceCategory?: (
    sentenceId: string,
    chapterNumber: string,
    classNumber: string,
    scope: CategoryApplyScope
  ) => void;
  onOpenReviewLater?: () => void;
  onOpenUpload?: () => void;
  onOpenCloudImport?: () => void;
  showAllTranslations?: boolean;
  activeCardId?: string | null;
  onClearActiveCardId?: () => void;
  targetScrollSentenceId?: string | null;
  onClearTargetScrollSentenceId?: () => void;
}

interface VocabItemOption {
  word: string;
  pinyin?: string;
  meaning?: string;
  count: number;
  isSaved: boolean;
}

/**
 * Checks whether a word token matches any active vocabulary / word filters.
 * Matches exact word, or substring if multi-character (e.g. compound tokens or detached characters).
 */
export const isWordMatchingFilter = (
  wordChar: string | undefined,
  filterList: string[] | undefined
): boolean => {
  if (!filterList || filterList.length === 0 || !wordChar) return false;
  const cleanChar = wordChar.trim();
  if (!cleanChar) return false;
  return filterList.some((v) => {
    const cleanV = v.trim();
    if (!cleanV) return false;
    return (
      cleanV === cleanChar ||
      (cleanChar.length > 1 && cleanChar.includes(cleanV)) ||
      (cleanV.length > 1 && cleanV.includes(cleanChar))
    );
  });
};

/**
 * Utility to highlight matching filter words within raw text strings
 * (used as a fallback when sentence.words is unavailable).
 */
export const renderHighlightedText = (
  text: string,
  filterList: string[] | undefined,
  highlightClass = "bg-emerald-100 dark:bg-emerald-950/80 border border-emerald-500 dark:border-emerald-400 text-emerald-950 dark:text-emerald-100 px-1 py-0.5 rounded-md font-bold",
  style?: React.CSSProperties
) => {
  if (!text || !filterList || filterList.length === 0) return text;
  const validFilters = filterList.map((f) => f.trim()).filter(Boolean);
  if (validFilters.length === 0) return text;

  const escaped = validFilters.map((f) => f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  if (!escaped) return text;
  const regex = new RegExp(`(${escaped})`, "g");
  const parts = text.split(regex);

  return parts.map((part, i) => {
    if (validFilters.includes(part)) {
      return (
        <span key={i} data-filtered-vocab="true" className={highlightClass} style={style}>
          {part}
        </span>
      );
    }
    return part;
  });
};

interface VocabMultiSelectFilterProps {
  savedWords?: SavedWord[];
  documentSentences?: Sentence[];
  selectedWords: string[];
  onChange: (selected: string[]) => void;
  onStopPlayback?: () => void;
  onOpenChange?: (isOpen: boolean) => void;
}

const VocabMultiSelectFilter: React.FC<VocabMultiSelectFilterProps> = ({
  savedWords = [],
  documentSentences = [],
  selectedWords,
  onChange,
  onStopPlayback,
  onOpenChange,
}) => {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    onOpenChange?.(isOpen);
  }, [isOpen, onOpenChange]);
  const [filterTab, setFilterTab] = useState<"all" | "saved">("all");
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});
  const [dynamicTranslations, setDynamicTranslations] = useState<Record<string, string>>({});
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      return window.innerWidth < 640;
    }
    return false;
  });
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const updateMobile = () => {
      setIsMobile(window.innerWidth < 640);
    };
    updateMobile();
    window.addEventListener("resize", updateMobile);
    return () => {
      window.removeEventListener("resize", updateMobile);
    };
  }, []);

  // Synchronize dynamicTranslations if a global cascade translation update occurs
  useEffect(() => {
    const handleWordUpdated = (e: Event) => {
      const customEvt = e as CustomEvent<{ word: string; translation: string }>;
      if (!customEvt.detail) return;
      const { word, translation } = customEvt.detail;
      setDynamicTranslations((prev) => ({
        ...prev,
        [word]: translation,
      }));
    };
    window.addEventListener("mandarin_word_translation_updated", handleWordUpdated);
    return () => {
      window.removeEventListener("mandarin_word_translation_updated", handleWordUpdated);
    };
  }, []);

  // Viewport positioning and vertical constraints
  useLayoutEffect(() => {
    if (!isOpen) return;
    const updatePosition = () => {
      const viewportWidth = Math.min(
        window.innerWidth || Infinity,
        document.documentElement.clientWidth || Infinity,
        document.body.clientWidth || Infinity
      );
      const viewportHeight = Math.min(
        window.innerHeight || Infinity,
        document.documentElement.clientHeight || Infinity
      );

      const isMobileView = viewportWidth < 640;
      setIsMobile(isMobileView);

      if (isMobileView) {
        setMenuStyle({
          maxHeight: "60vh",
          overflowY: "auto",
        });
        return;
      }

      if (!dropdownRef.current) return;
      const rect = dropdownRef.current.getBoundingClientRect();
      const maxAvailableWidth = Math.max(200, viewportWidth - 24);
      const menuWidth = Math.min(380, maxAvailableWidth);
      let desiredScreenLeft = rect.left;
      if (desiredScreenLeft + menuWidth > viewportWidth - 12) {
        desiredScreenLeft = viewportWidth - 12 - menuWidth;
      }
      if (desiredScreenLeft < 12) {
        desiredScreenLeft = 12;
      }
      const relativeLeft = desiredScreenLeft - rect.left;

      // Available space below the trigger button
      const spaceBelow = viewportHeight - rect.bottom - 16;
      const maxMenuHeight = Math.max(240, Math.min(520, spaceBelow));

      setMenuStyle({
        left: `${relativeLeft}px`,
        width: `${menuWidth}px`,
        maxWidth: `calc(100vw - 24px)`,
        maxHeight: `${maxMenuHeight}px`,
        overflowY: "auto",
      });
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      const menuEl = document.getElementById("vocab-dropdown-menu");
      if (menuEl && menuEl.contains(e.target as Node)) {
        return;
      }
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  // Aggregate vocabulary list from savedWords & document sentences
  const vocabOptions: VocabItemOption[] = useMemo(() => {
    const map = new Map<string, VocabItemOption>();

    // 1. Add saved words
    savedWords.forEach((sw) => {
      const w = sw.word.trim();
      if (!w) return;
      const cachedMeaning =
        sw.englishTranslation ||
        sw.meaning ||
        translationService.getCached(w) ||
        lookupBuiltInDictionary(w);

      map.set(w, {
        word: w,
        pinyin: sw.pinyin || (isChinese(w) ? convertToPinyin(w) : ""),
        meaning:
          cachedMeaning && cachedMeaning !== "Mandarin Character" && cachedMeaning !== "Mandarin Word"
            ? cachedMeaning
            : undefined,
        count: 0,
        isSaved: true,
      });
    });

    // 2. Add document parsed words
    documentSentences.forEach((sentence) => {
      const sentenceText = sentence.text || "";
      sentence.words?.forEach((item) => {
        const char = (item.char || (item as any).word || "").trim();
        if (!char || /^[，。！？,.!?:;"'“”‘’\s\d]+$/.test(char)) return;
        if (!map.has(char)) {
          const dictEntry = getCustomCompoundEntryByWord(char, false);
          const cachedMeaning =
            item.meaning ||
            dictEntry?.englishTranslation ||
            translationService.getCached(char) ||
            lookupBuiltInDictionary(char);

          map.set(char, {
            word: char,
            pinyin:
              item.pinyin ||
              dictEntry?.pinyin ||
              (isChinese(char) ? convertToPinyin(char) : ""),
            meaning:
              cachedMeaning && cachedMeaning !== "Mandarin Character" && cachedMeaning !== "Mandarin Word"
                ? cachedMeaning
                : undefined,
            count: 0,
            isSaved: false,
          });
        }
      });

      // Calculate sentence occurrence counts for all tracked words
      map.forEach((opt, key) => {
        if (
          sentenceText.includes(key) ||
          sentence.words?.some((w) => w.char === key || (w as any).word === key)
        ) {
          opt.count += 1;
        }
      });
    });

    const list = Array.from(map.values());
    const activeOrPresent = list.filter(
      (opt) => opt.count > 0 || opt.isSaved || selectedWords.includes(opt.word)
    );

    // Sort in ascending order: Pinyin A-Z, then Chinese characters
    return activeOrPresent.sort((a, b) => {
      const pinyinA = (a.pinyin || pinyin(a.word, { toneType: "none", type: "string" })).toLowerCase();
      const pinyinB = (b.pinyin || pinyin(b.word, { toneType: "none", type: "string" })).toLowerCase();
      const cmp = pinyinA.localeCompare(pinyinB);
      if (cmp !== 0) return cmp;
      return a.word.localeCompare(b.word, "zh-CN");
    });
  }, [savedWords, documentSentences, selectedWords]);

  // Mandarin-only options for "All Words" filter tab (excluding standalone English vocabulary words)
  const mandarinVocabOptions = useMemo(() => {
    return vocabOptions.filter((v) => isChinese(v.word));
  }, [vocabOptions]);

  // Asynchronously resolve and cache missing translations for Mandarin headwords when dropdown is opened
  useEffect(() => {
    if (!isOpen) return;
    const wordsNeedingTranslation = mandarinVocabOptions.filter(
      (item) => !item.meaning && !dynamicTranslations[item.word] && !translationService.getCached(item.word)
    );
    if (wordsNeedingTranslation.length === 0) return;

    let isMounted = true;
    wordsNeedingTranslation.slice(0, 30).forEach(async (item) => {
      try {
        const trans = await translationService.lookupWord(item.word);
        if (isMounted && trans && trans.translation && trans.translation !== item.word && trans.translation !== "Mandarin Character") {
          setDynamicTranslations((prev) => ({
            ...prev,
            [item.word]: trans.translation,
          }));
        }
      } catch {
        // Ignore lookup errors
      }
    });

    return () => {
      isMounted = false;
    };
  }, [isOpen, mandarinVocabOptions, dynamicTranslations]);

  const filteredVocabOptions = useMemo(() => {
    // When on the 'saved' tab, keep all saved words with rules & logic unchanged.
    // When on the 'all' tab, display only Mandarin headwords (excluding standalone English words).
    const list = filterTab === "saved" ? vocabOptions.filter((v) => v.isSaved) : mandarinVocabOptions;

    // Sort in ascending order: Pinyin A-Z, then Chinese characters
    return [...list].sort((a, b) => {
      const pinyinA = (a.pinyin || pinyin(a.word, { toneType: "none", type: "string" })).toLowerCase();
      const pinyinB = (b.pinyin || pinyin(b.word, { toneType: "none", type: "string" })).toLowerCase();
      const cmp = pinyinA.localeCompare(pinyinB);
      if (cmp !== 0) return cmp;
      return a.word.localeCompare(b.word, "zh-CN");
    });
  }, [vocabOptions, mandarinVocabOptions, filterTab]);

  const isFiltered = selectedWords.length > 0;

  const toggleWord = (word: string) => {
    onStopPlayback?.();
    if (selectedWords.includes(word)) {
      onChange(selectedWords.filter((w) => w !== word));
    } else {
      onChange([...selectedWords, word]);
    }
  };

  const handleClear = () => {
    onStopPlayback?.();
    onChange([]);
  };

  let triggerText = "All";
  if (selectedWords.length === 1) {
    triggerText = selectedWords[0];
  } else if (selectedWords.length > 1) {
    triggerText = `${selectedWords.length} Words`;
  }

  const renderMenuContent = () => (
    <>
      {/* Header */}
      <div className="flex items-center justify-between px-1 py-0.5 border-b border-slate-100 dark:border-slate-800 pb-1.5 shrink-0">
        <span className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 min-w-0">
          <Filter className="w-3.5 h-3.5 text-amber-500 shrink-0" />
          <span className="truncate">Filter by Vocabulary</span>
        </span>
        <div className="flex items-center gap-2 shrink-0 ml-2">
          {isFiltered && (
            <button
              type="button"
              onClick={handleClear}
              className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
            >
              Clear ({selectedWords.length})
            </button>
          )}
          {isMobile && (
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              title="Close vocabulary filter"
              aria-label="Close vocabulary filter"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Tabs if saved words exist */}
      {savedWords.length > 0 && (
        <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg text-[11px] font-bold shrink-0">
          <button
            type="button"
            onClick={() => setFilterTab("all")}
            className={`flex-1 py-1 rounded-md text-center transition-colors cursor-pointer ${
              filterTab === "all"
                ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-2xs"
                : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
            }`}
          >
            All Words ({mandarinVocabOptions.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterTab("saved")}
            className={`flex-1 py-1 rounded-md text-center transition-colors cursor-pointer flex items-center justify-center gap-1 ${
              filterTab === "saved"
                ? "bg-amber-100 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200 shadow-2xs"
                : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
            }`}
          >
            <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-500" />
            <span>Saved ({vocabOptions.filter((v) => v.isSaved).length})</span>
          </button>
        </div>
      )}

      {/* All Sentences option */}
      <button
        type="button"
        onClick={handleClear}
        className={`w-full flex items-center justify-between px-2 py-1.5 rounded-xl text-left text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
          !isFiltered
            ? "bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            : "hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-300"
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`w-4 h-4 rounded-md border flex items-center justify-center transition-colors shrink-0 ${
              !isFiltered
                ? "bg-amber-600 border-amber-600 text-white"
                : "border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
            }`}
          >
            {!isFiltered && <Check className="w-3 h-3 text-white stroke-[3]" />}
          </div>
          <span className="font-bold">All Sentences (No Filter)</span>
        </div>
        <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 font-mono shrink-0 ml-2">
          {documentSentences.length}
        </span>
      </button>

      <div className="h-px bg-slate-100 dark:bg-slate-800 my-1 shrink-0" />

      {/* List of Vocabulary Words */}
      <div className="flex-1 min-h-0 overflow-y-auto space-y-0.5 pr-0.5 custom-scrollbar">
        {filteredVocabOptions.length === 0 ? (
          <div className="py-4 text-center text-xs text-slate-400 dark:text-slate-500">
            No vocabulary words found
          </div>
        ) : (
          filteredVocabOptions.map((item, index) => {
            const isChecked = selectedWords.includes(item.word);
            const resolvedMeaning =
              item.meaning ||
              dynamicTranslations[item.word] ||
              translationService.getCached(item.word) ||
              lookupBuiltInDictionary(item.word);
            const indexNumber = index + 1;

            return (
              <button
                type="button"
                key={item.word}
                onClick={() => toggleWord(item.word)}
                className={`w-full flex items-center justify-between px-2 py-1.5 rounded-xl text-left text-xs font-semibold transition-colors cursor-pointer ${
                  isChecked
                    ? "bg-emerald-50/90 dark:bg-emerald-950/70 text-emerald-950 dark:text-emerald-200"
                    : "hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-300"
                }`}
              >
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  {/* Sequential 1-based dynamic index (e.g. 1., 2., 3.) */}
                  <span className="font-mono text-[11px] font-bold text-slate-400 dark:text-slate-500 tabular-nums min-w-[20px] text-right shrink-0 select-none">
                    {indexNumber}.
                  </span>
                  <div
                    className={`w-4 h-4 rounded-md border flex items-center justify-center transition-colors shrink-0 ${
                      isChecked
                        ? "bg-emerald-600 border-emerald-600 text-white"
                        : "border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800"
                    }`}
                  >
                    {isChecked && <Check className="w-3 h-3 text-white stroke-[3]" />}
                  </div>
                  <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
                    <span className="font-bold text-sm text-slate-900 dark:text-slate-100 shrink-0">
                      {item.word}
                    </span>
                    {item.pinyin && (
                      <span className="text-[11px] text-amber-700 dark:text-amber-300 font-mono shrink-0">
                        {item.pinyin}
                      </span>
                    )}
                    {resolvedMeaning && (
                      <span
                        className="text-[11px] text-slate-500 dark:text-slate-400 truncate min-w-0 flex-1"
                        title={resolvedMeaning}
                      >
                        • {resolvedMeaning}
                      </span>
                    )}
                    {item.isSaved && (
                      <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-500 shrink-0 ml-auto" />
                    )}
                  </div>
                </div>
                <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 font-mono shrink-0 ml-2">
                  {item.count}
                </span>
              </button>
            );
          })
        )}
      </div>
    </>
  );

  return (
    <div className="relative shrink-0" ref={dropdownRef}>
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer select-none shrink-0 ${
          isFiltered
            ? "border-emerald-400 dark:border-emerald-600 bg-emerald-50/90 dark:bg-emerald-950/70 text-emerald-900 dark:text-emerald-200 ring-2 ring-emerald-500/20 shadow-xs"
            : "bg-slate-100 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700/80"
        }`}
        title="Filter sentences by vocabulary words (Click to choose words)"
      >
        <Filter className={`w-3.5 h-3.5 ${isFiltered ? "text-emerald-600 dark:text-emerald-400" : "text-emerald-500"} shrink-0`} />
        <span className="text-slate-500 dark:text-slate-400 text-[11px] font-bold shrink-0">
          Vocab:
        </span>
        <span className="font-bold text-xs whitespace-nowrap">
          {triggerText}
        </span>
        {isFiltered && (
          <span className="px-1.5 py-0.2 rounded-full font-extrabold text-[10px] shrink-0 bg-emerald-600 text-white">
            {selectedWords.length}
          </span>
        )}
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 shrink-0 ${
            isOpen ? "rotate-180" : ""
          }`}
        />
      </button>

      {isOpen && (
        <>
          {/* Full viewport semi-transparent dimmed backdrop (rgba(0, 0, 0, 0.62)) rendered in Portal */}
          {typeof document !== "undefined" &&
            createPortal(
              <>
                <div
                  id="vocab-dropdown-backdrop"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsOpen(false);
                  }}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    setIsOpen(false);
                  }}
                  onTouchStart={(e) => {
                    e.stopPropagation();
                    setIsOpen(false);
                  }}
                  className="fixed inset-0 z-40 cursor-pointer animate-in fade-in duration-150 backdrop-blur-[1px]"
                  style={{ backgroundColor: "rgba(0, 0, 0, 0.62)" }}
                  aria-hidden="true"
                />

                {/* Mobile Bottom-Sheet Modal: constrained to max-height 60vh and overflow-y: auto */}
                {isMobile && (
                  <div
                    id="vocab-dropdown-menu"
                    style={{ maxHeight: "60vh", overflowY: "auto" }}
                    onClick={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                    onTouchStart={(e) => e.stopPropagation()}
                    className="fixed inset-x-3 bottom-3 z-50 bg-white dark:bg-slate-900 rounded-2xl p-3 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-2 animate-in slide-in-from-bottom-6 duration-200 max-h-[60vh] overflow-y-auto flex flex-col box-border"
                  >
                    {/* Pull indicator bar for mobile bottom-sheet */}
                    <div className="w-10 h-1 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mb-1 shrink-0" />
                    {renderMenuContent()}
                  </div>
                )}
              </>,
              document.body
            )}

          {/* Desktop dropdown anchored below the trigger button */}
          {!isMobile && (
            <div
              id="vocab-dropdown-menu"
              style={{
                ...menuStyle,
                maxHeight: menuStyle.maxHeight || "min(520px, 75vh)",
                overflowY: "auto",
              }}
              onClick={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              className="absolute top-full mt-1.5 z-50 bg-white dark:bg-slate-900 rounded-2xl p-2.5 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-2 animate-in fade-in zoom-in-95 max-w-[calc(100vw-24px)] box-border max-h-[75vh] flex flex-col overflow-y-auto"
            >
              {renderMenuContent()}
            </div>
          )}
        </>
      )}
    </div>
  );
};

export const TextReaderView: React.FC<TextReaderViewProps> = ({
  document,
  settings,
  cardLayoutMode: propCardLayoutMode,
  onToggleCardLayoutMode,
  savedWords = [],
  customCompounds,
  starredSentenceIds = [],
  starredSentences = [],
  activeVocabFilters,
  onUpdateVocabFilters,
  isFocusMode = false,
  onToggleFocusMode,
  isControlsHidden = true,
  onToggleHideControls,
  onSetHideControls,
  onUpdateSettings,
  onUpdateSentenceNotes,
  onUpdateSentenceTranslation,
  onEditSentence,
  onAppendExampleToDeck,
  onSelectWord,
  onOpenPronunciationStudio,
  onOpenAnalysis,
  onClearAll,
  onDeleteSentence,
  onToggleMuteSentence,
  onToggleExcludeQuizSentence,
  onToggleTagSentence,
  onToggleStarSentence,
  onAssignSentenceCategory,
  onOpenReviewLater,
  onOpenUpload,
  onOpenCloudImport,
  showAllTranslations = false,
  activeCardId,
  onClearActiveCardId,
  targetScrollSentenceId,
  onClearTargetScrollSentenceId,
}) => {
  const [activeSentenceIdx, setActiveSentenceIdx] = useState<number | null>(null);
  const [lastPlayedIdx, setLastPlayedIdx] = useState<number | null>(null);
  const [isPlayingAll, setIsPlayingAll] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [pauseCountdown, setPauseCountdown] = useState<number | null>(null);
  const fontSize = settings.pinyinFontSize || "base";
  const compactFontSize = settings.compactSentenceFontSize || "base";
  const [sortMode, setSortMode] = useState<SentenceSortMode>("original");
  const [filterStarredOnly, setFilterStarredOnly] = useState<boolean>(false);
  const [filterTaggedOnly, setFilterTaggedOnly] = useState<boolean>(false);
  const [filterHasNotesOnly, setFilterHasNotesOnly] = useState<boolean>(false);
  const [filterUnderlineOnly, setFilterUnderlineOnly] = useState<boolean>(false);
  const [testedFilterMode, setTestedFilterMode] = useState<TestedFilterMode>("all");
  const [isTestedFilterDropdownOpen, setIsTestedFilterDropdownOpen] = useState<boolean>(false);
  const testedFilterMenuRef = useRef<HTMLDivElement>(null);
  const filterTestedOnly = testedFilterMode === "tested";
  const [tappedTooltipSentenceId, setTappedTooltipSentenceId] = useState<string | null>(null);
  const [filterMuteMode, setFilterMuteMode] = useState<MuteFilterMode>("all");
  const [isVocabFilterOpen, setIsVocabFilterOpen] = useState<boolean>(false);
  const [isChapterFilterOpen, setIsChapterFilterOpen] = useState<boolean>(false);
  const [isClassFilterOpen, setIsClassFilterOpen] = useState<boolean>(false);
  const [isSyntaxFilterOpen, setIsSyntaxFilterOpen] = useState<boolean>(false);
  const [quizStatusFilterMode, setQuizStatusFilterMode] = useState<QuizStatusFilterMode>("all");
  const [isQuizStatusFilterOpen, setIsQuizStatusFilterOpen] = useState<boolean>(false);
  const [quizStatusMenuStyle, setQuizStatusMenuStyle] = useState<React.CSSProperties>({});
  const quizStatusFilterMenuRef = useRef<HTMLDivElement>(null);
  const isAnyFilterOpen =
    isVocabFilterOpen ||
    isChapterFilterOpen ||
    isClassFilterOpen ||
    isSyntaxFilterOpen ||
    isQuizStatusFilterOpen;

  // Scope key for Practice Mode Tracking Ledgers
  const scopeKey = useMemo(() => {
    return getLedgerScopeKey(document?.id, document?.title);
  }, [document?.id, document?.title]);

  const [sentenceLedger, setSentenceLedger] = useState<SentenceLedgerState>(() =>
    loadSentenceLedger(scopeKey)
  );
  const [wordsLedger, setWordsLedger] = useState<WordsLedgerState>(() =>
    loadWordsLedger(scopeKey)
  );
  const [savedPracticeSession, setSavedPracticeSession] = useState<any>(() =>
    loadSavedPracticeSession()
  );

  const [compoundExcludeVersion, setCompoundExcludeVersion] = useState(0);

  // Sentence update tick to guarantee real-time UI refresh of sentence cards on edit
  const [sentenceUpdateTick, setSentenceUpdateTick] = useState<number>(0);

  // Listen for real-time sentence update events from anywhere in the application
  useEffect(() => {
    const handleSentenceUpdated = () => {
      setSentenceUpdateTick((prev) => prev + 1);
    };
    window.addEventListener("mandarin_sentence_updated", handleSentenceUpdated);
    return () => {
      window.removeEventListener("mandarin_sentence_updated", handleSentenceUpdated);
    };
  }, []);

  // Synchronize practice tracking ledger, custom compound exclusions, and saved session state in real-time
  useEffect(() => {
    const syncLedgerState = () => {
      setSentenceLedger(loadSentenceLedger(scopeKey));
      setWordsLedger(loadWordsLedger(scopeKey));
      setSavedPracticeSession(loadSavedPracticeSession());
    };
    const syncCompoundExclusions = () => {
      setCompoundExcludeVersion((v) => v + 1);
    };
    const syncRuleBasedStorage = (e: StorageEvent) => {
      if (!e.key || e.key === RULE_BASED_STORAGE_KEY) {
        syncCompoundExclusions();
      }
    };
    syncLedgerState();

    window.addEventListener(PRACTICE_LEDGER_UPDATED_EVENT, syncLedgerState);
    window.addEventListener("mandarin_custom_compounds_updated", syncCompoundExclusions);
    window.addEventListener(RULE_BASED_UPDATED_EVENT, syncCompoundExclusions);
    window.addEventListener("storage", syncLedgerState);
    window.addEventListener("storage", syncCompoundExclusions);
    window.addEventListener("storage", syncRuleBasedStorage);
    return () => {
      window.removeEventListener(PRACTICE_LEDGER_UPDATED_EVENT, syncLedgerState);
      window.removeEventListener("mandarin_custom_compounds_updated", syncCompoundExclusions);
      window.removeEventListener(RULE_BASED_UPDATED_EVENT, syncCompoundExclusions);
      window.removeEventListener("storage", syncLedgerState);
      window.removeEventListener("storage", syncCompoundExclusions);
      window.removeEventListener("storage", syncRuleBasedStorage);
    };
  }, [scopeKey]);

  const excludedCompoundWordsSet = useMemo(() => {
    return getQuizExcludedCompoundWordsSet(customCompounds);
  }, [customCompounds, compoundExcludeVersion]);

  const excludedSingleCharRulesSet = useMemo(() => {
    return getQuizExcludedSingleCharRuleOverridesSet();
  }, [compoundExcludeVersion]);

  const compoundReferenceUrlsMap = useMemo(() => {
    const map = new Map<string, string>();
    const liveEntries = getCustomCompoundEntries();
    const sourceEntries =
      liveEntries.length > 0 || compoundExcludeVersion > 0
        ? liveEntries
        : Array.isArray(customCompounds)
        ? customCompounds
        : [];
    for (const entry of sourceEntries) {
      if (!entry || !entry.word) continue;
      const cleanWord = entry.word.trim();
      if (!cleanWord) continue;
      const safeHref = getSafeExternalHref(entry.referenceUrl);
      if (safeHref) {
        map.set(cleanWord, safeHref);
      }
    }
    return map;
  }, [customCompounds, compoundExcludeVersion]);

  // Dismiss interactive tooltip when tapping outside
  useEffect(() => {
    const handleDocClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest("[data-quiz-status-icon]")) {
        setTappedTooltipSentenceId(null);
      }
    };
    window.addEventListener("click", handleDocClick);
    return () => window.removeEventListener("click", handleDocClick);
  }, []);

  // Ensure exact navbar rendered height is synchronized into CSS variable
  useEffect(() => {
    const updateNavbarHeight = () => {
      const navbarEl = window.document.getElementById("app-navbar");
      if (navbarEl) {
        const height = navbarEl.getBoundingClientRect().height;
        if (height > 0) {
          window.document.documentElement.style.setProperty("--navbar-height", `${height}px`);
        }
      }
    };
    updateNavbarHeight();
    window.addEventListener("resize", updateNavbarHeight);
    return () => window.removeEventListener("resize", updateNavbarHeight);
  }, []);

  // Card Layout Mode: 'compact' or 'standard'. When 'compact', sentence cards are strictly read-only with audio playback
  const [internalCardLayoutMode, setInternalCardLayoutMode] = useState<CardLayoutMode>(() => {
    try {
      return localStorage.getItem("mandarin_compact_card_mode") === "true" ? "compact" : "standard";
    } catch {
      return "standard";
    }
  });

  const cardLayoutMode: CardLayoutMode = propCardLayoutMode !== undefined ? propCardLayoutMode : internalCardLayoutMode;
  const isCompactMode = cardLayoutMode === "compact";

  // Constituent Sequence mapping ($S + T + P + V + O$, including Adv and C, excluding particles)
  const [constituentSequences, setConstituentSequences] = useState<Record<string, string>>(() => {
    try {
      const docId = document?.id || "default";
      const raw = localStorage.getItem(`mandarin_constituent_sequences_${docId}`);
      if (raw) return JSON.parse(raw);
    } catch {}
    return {};
  });

  // Persist constituentSequences
  useEffect(() => {
    try {
      const docId = document?.id || "default";
      localStorage.setItem(`mandarin_constituent_sequences_${docId}`, JSON.stringify(constituentSequences));
    } catch {}
  }, [constituentSequences, document?.id]);

  // MP3 Audio Player State (Dedicated Lesson MP3 file playback controls)
  const MP3_SPEED_PRESETS = [
    { value: 0.5, label: "0.50x", id: "0-50" },
    { value: 0.75, label: "0.75x", id: "0-75" },
    { value: 1.0, label: "1.0x", id: "1-0" },
  ] as const;

  const mp3AudioRef = useRef<HTMLAudioElement | null>(null);
  const [isMp3ModeActive, setIsMp3ModeActive] = useState<boolean>(false);
  const [isMp3Playing, setIsMp3Playing] = useState<boolean>(false);
  const [mp3PlaybackStatus, setMp3PlaybackStatus] = useState<"playing" | "paused" | "stopped">("stopped");
  const [isMp3Loading, setIsMp3Loading] = useState<boolean>(false);
  const [mp3CurrentTime, setMp3CurrentTime] = useState<number>(0);
  const [mp3Duration, setMp3Duration] = useState<number>(0);
  const [mp3Error, setMp3Error] = useState<string | null>(null);
  const [registryUpdateTrigger, setRegistryUpdateTrigger] = useState<number>(0);
  const [mp3PlaybackRate, setMp3PlaybackRate] = useState<number>(() => {
    try {
      const stored = parseFloat(localStorage.getItem("mandarin_mp3_playback_rate") || "1");
      if (Number.isFinite(stored) && [0.5, 0.75, 1.0].some((v) => Math.abs(v - stored) < 0.01)) {
        return stored;
      }
    } catch {}
    return 1;
  });
  const mp3PlaybackRateRef = useRef<number>(mp3PlaybackRate);
  const mp3CurrentTimeRef = useRef<number>(0);

  useEffect(() => {
    mp3CurrentTimeRef.current = mp3CurrentTime;
  }, [mp3CurrentTime]);

  useEffect(() => {
    mp3PlaybackRateRef.current = mp3PlaybackRate;
    try {
      localStorage.setItem("mandarin_mp3_playback_rate", String(mp3PlaybackRate));
    } catch {}
    const audio = mp3AudioRef.current;
    if (audio) {
      const preservedTime = audio.currentTime;
      audio.defaultPlaybackRate = mp3PlaybackRate;
      audio.playbackRate = mp3PlaybackRate;
      try {
        (audio as any).preservesPitch = true;
        (audio as any).mozPreservesPitch = true;
        (audio as any).webkitPreservesPitch = true;
      } catch {}
      if (
        Number.isFinite(preservedTime) &&
        preservedTime > 0 &&
        Math.abs(audio.currentTime - preservedTime) > 0.25
      ) {
        audio.currentTime = preservedTime;
      }
    }
  }, [mp3PlaybackRate]);

  const handleChangeMp3PlaybackRate = (nextRate: number) => {
    if (!Number.isFinite(nextRate) || nextRate <= 0) return;
    mp3PlaybackRateRef.current = nextRate;
    setMp3PlaybackRate(nextRate);
    try {
      localStorage.setItem("mandarin_mp3_playback_rate", String(nextRate));
    } catch {}

    const audio = mp3AudioRef.current;
    if (audio) {
      const preservedTime = audio.currentTime;
      audio.defaultPlaybackRate = nextRate;
      audio.playbackRate = nextRate;
      try {
        (audio as any).preservesPitch = true;
        (audio as any).mozPreservesPitch = true;
        (audio as any).webkitPreservesPitch = true;
      } catch {}
      if (
        Number.isFinite(preservedTime) &&
        preservedTime > 0 &&
        Math.abs(audio.currentTime - preservedTime) > 0.25
      ) {
        audio.currentTime = preservedTime;
      }
      mp3CurrentTimeRef.current = audio.currentTime;
      setMp3CurrentTime(audio.currentTime);
    }
  };

  // Audio Synchronize: lockstep tracking toggle
  const [isAudioSyncEnabled, setIsAudioSyncEnabled] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem("mandarin_mp3_audio_sync_enabled");
      return stored !== "false";
    } catch {
      return true;
    }
  });

  const handleToggleAudioSync = () => {
    setIsAudioSyncEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("mandarin_mp3_audio_sync_enabled", String(next));
      } catch {}
      return next;
    });
  };

  // Listen to registry and MP3 updates across the application
  useEffect(() => {
    const onRegistryUpdate = () => setRegistryUpdateTrigger((prev) => prev + 1);
    window.addEventListener("cloud_registry_updated", onRegistryUpdate);
    window.addEventListener("mandarin_mp3_updated", onRegistryUpdate);
    window.addEventListener("cloud_lesson_metadata_updated", onRegistryUpdate);
    window.addEventListener("storage", onRegistryUpdate);
    return () => {
      window.removeEventListener("cloud_registry_updated", onRegistryUpdate);
      window.removeEventListener("mandarin_mp3_updated", onRegistryUpdate);
      window.removeEventListener("cloud_lesson_metadata_updated", onRegistryUpdate);
      window.removeEventListener("storage", onRegistryUpdate);
    };
  }, []);

  // Resolve the MP3 link for the currently active lesson
  const activeLessonMp3Url = useMemo(() => {
    if (document?.mp3Url && document.mp3Url.trim()) {
      return document.mp3Url.trim();
    }
    if (document?.title) {
      try {
        const registry = getCloudRegistry();
        const match = registry.find(
          (item) =>
            item.mp3Url &&
            item.mp3Url.trim() &&
            (item.name === document.title ||
              item.title === document.title ||
              item.id === document.id)
        );
        if (match?.mp3Url?.trim()) {
          return match.mp3Url.trim();
        }
      } catch {}
    }
    return "";
  }, [document, registryUpdateTrigger]);

  // Transformed streamable direct URL (handles Google Drive, Dropbox, GitHub, etc.)
  const streamableMp3Url = useMemo(() => {
    if (!activeLessonMp3Url) return "";
    try {
      return getStreamableAudioUrl(activeLessonMp3Url);
    } catch {
      return activeLessonMp3Url;
    }
  }, [activeLessonMp3Url]);

  const [offlineMp3Url, setOfflineMp3Url] = useState<string>("");

  useEffect(() => {
    let cancelled = false;
    const syncOfflineUrl = () => {
      if (!activeLessonMp3Url) {
        if (!cancelled) setOfflineMp3Url("");
        return;
      }
      resolveOfflineAudioUrl(activeLessonMp3Url)
        .then((resolved) => {
          if (!cancelled) {
            setOfflineMp3Url(resolved || "");
          }
        })
        .catch(() => {
          if (!cancelled) setOfflineMp3Url("");
        });
    };
    syncOfflineUrl();
    window.addEventListener("offline_lesson_cache_updated", syncOfflineUrl);
    return () => {
      cancelled = true;
      window.removeEventListener("offline_lesson_cache_updated", syncOfflineUrl);
    };
  }, [activeLessonMp3Url, registryUpdateTrigger]);

  const effectiveMp3Url = offlineMp3Url || streamableMp3Url;
  const hasLessonMp3 = Boolean(effectiveMp3Url);

  // Cleanup & stop MP3 playback on document change or unmount
  useEffect(() => {
    if (mp3AudioRef.current) {
      mp3AudioRef.current.pause();
      mp3AudioRef.current.src = "";
      mp3AudioRef.current = null;
    }
    setIsMp3Playing(false);
    setMp3PlaybackStatus("stopped");
    setIsMp3ModeActive(false);
    setMp3CurrentTime(0);
    mp3CurrentTimeRef.current = 0;
    setMp3Duration(0);
    setMp3Error(null);
  }, [document?.id]);

  useEffect(() => {
    return () => {
      if (mp3AudioRef.current) {
        mp3AudioRef.current.pause();
        mp3AudioRef.current.src = "";
        mp3AudioRef.current = null;
      }
    };
  }, []);

  // Robust check if a sentence is tagged as Starred / Review Later
  const isSentenceStarred = (sentence: Sentence | null | undefined): boolean => {
    if (!sentence) return false;
    if (sentence.isStarred) return true;
    if (starredSentenceIds.includes(sentence.id)) return true;
    if (starredSentences && starredSentences.length > 0) {
      const mandarinText =
        sentence.words && sentence.words.length > 0
          ? sentence.words.map((w) => w.char).join("")
          : sentence.text;
      if (
        starredSentences.some(
          (s) =>
            s.id === sentence.id ||
            (s.text === mandarinText && (!s.documentId || !document?.id || s.documentId === document?.id))
        )
      ) {
        return true;
      }
    }
    // Dynamic check: sentence contains one or more words from Saved Vocabulary
    if (savedWords && savedWords.length > 0) {
      return sentenceContainsSavedWord(sentence, savedWords);
    }
    return false;
  };

  // Check if a sentence card contains red-underlined compound words (compounds missing from Custom Compound Word Dictionary)
  const sentenceHasUnregisteredCompound = (sentence: Sentence | null | undefined): boolean => {
    if (!sentence || !sentence.words || sentence.words.length === 0) return false;
    return sentence.words.some((word) => {
      if (!word || !word.char) return false;
      const isCompoundWord =
        (word.charDetails && word.charDetails.length >= 2) ||
        (Array.from(word.char.trim()).length >= 2 && /[\u4e00-\u9fa5]/.test(word.char));
      if (!isCompoundWord) return false;
      const isCustom =
        isCustomCompoundWord(word.char) ||
        Boolean(word.isCustomCompound) ||
        Boolean(getCustomCompoundEntryByWord(word.char, false));
      return !isCustom;
    });
  };

  // Active starred sentence count within the current document
  const currentDocStarredCount = useMemo(() => {
    if (!document?.sentences || document.sentences.length === 0) return 0;
    const baseList = isCompactMode
      ? document.sentences.filter((s) => !s.isMuted)
      : document.sentences;
    return baseList.filter((s) => isSentenceStarred(s)).length;
  }, [document?.sentences, isCompactMode, starredSentenceIds, starredSentences, savedWords]);

  // Active tagged sentence count within the current document
  const currentDocTaggedCount = useMemo(() => {
    if (!document?.sentences || document.sentences.length === 0) return 0;
    const baseList = isCompactMode
      ? document.sentences.filter((s) => !s.isMuted)
      : document.sentences;
    return baseList.filter((s) => Boolean(s.isTagged || s.is_tagged)).length;
  }, [document?.sentences, isCompactMode]);

  // Active sentence cards count with non-empty user notes within current document (note IS NOT NULL AND TRIM(note) != '')
  const currentDocHasNotesCount = useMemo(() => {
    if (!document?.sentences || document.sentences.length === 0) return 0;
    const baseList = isCompactMode
      ? document.sentences.filter((s) => !s.isMuted)
      : document.sentences;
    return baseList.filter((s) => Boolean(s.notes && s.notes.trim() !== "")).length;
  }, [document?.sentences, isCompactMode]);

  // Active sentence cards count containing red-underlined compound words
  const currentDocUnderlineCount = useMemo(() => {
    if (!document?.sentences || document.sentences.length === 0) return 0;
    const baseList = isCompactMode
      ? document.sentences.filter((s) => !s.isMuted)
      : document.sentences;
    return baseList.filter((s) => sentenceHasUnregisteredCompound(s)).length;
  }, [document?.sentences, isCompactMode]);

  // Active muted sentence count within the current document
  const currentDocMutedCount = useMemo(() => {
    if (!document?.sentences || document.sentences.length === 0) return 0;
    return document.sentences.filter((s) => Boolean(s.isMuted)).length;
  }, [document?.sentences]);

  const currentDocUnmutedCount = useMemo(() => {
    if (!document?.sentences) return 0;
    return document.sentences.length - currentDocMutedCount;
  }, [document?.sentences, currentDocMutedCount]);

  // Auto-reset starred filter when no sentences are starred in current document
  useEffect(() => {
    if (currentDocStarredCount === 0 && filterStarredOnly) {
      setFilterStarredOnly(false);
    }
  }, [currentDocStarredCount, filterStarredOnly]);

  // Auto-reset tagged filter when no sentences are tagged in current document
  useEffect(() => {
    if (currentDocTaggedCount === 0 && filterTaggedOnly) {
      setFilterTaggedOnly(false);
    }
  }, [currentDocTaggedCount, filterTaggedOnly]);

  // Auto-reset has notes filter when no sentences have notes in current document
  useEffect(() => {
    if (currentDocHasNotesCount === 0 && filterHasNotesOnly) {
      setFilterHasNotesOnly(false);
    }
  }, [currentDocHasNotesCount, filterHasNotesOnly]);

  // Active sentence cards count tested in Practice Mode (participated in active cycle ledger)
  const participatedSentenceKeysSet = useMemo(() => {
    return new Set(sentenceLedger.participatedSentenceKeys || []);
  }, [sentenceLedger]);

  const isSentenceTestedInLedger = useCallback(
    (sentence: Sentence | null | undefined): boolean => {
      if (!sentence) return false;
      const sentKey = getSentenceUniqueKey(sentence);
      const sentId = sentence.id?.trim();
      return (
        participatedSentenceKeysSet.has(sentKey) ||
        (Boolean(sentId) && participatedSentenceKeysSet.has(sentId!))
      );
    },
    [participatedSentenceKeysSet]
  );

  const isSentenceFlaggedForResumeLater = useCallback(
    (sentence: Sentence | null | undefined): boolean => {
      if (!sentence) return false;
      return isSentenceFlaggedToResumeLater(sentence, scopeKey, savedPracticeSession);
    },
    [scopeKey, savedPracticeSession]
  );

  const currentDocTestedCount = useMemo(() => {
    if (!document?.sentences || document.sentences.length === 0) return 0;
    const baseList = isCompactMode
      ? document.sentences.filter((s) => !s.isMuted)
      : document.sentences;
    return baseList.filter((s) => isSentenceTestedInLedger(s)).length;
  }, [document?.sentences, isCompactMode, isSentenceTestedInLedger]);

  const currentDocResumeLaterCount = useMemo(() => {
    if (!document?.sentences || document.sentences.length === 0) return 0;
    const baseList = isCompactMode
      ? document.sentences.filter((s) => !s.isMuted)
      : document.sentences;
    return baseList.filter((s) => isSentenceFlaggedForResumeLater(s)).length;
  }, [document?.sentences, isCompactMode, isSentenceFlaggedForResumeLater]);

  const currentDocUntestedCount = useMemo(() => {
    if (!document?.sentences || document.sentences.length === 0) return 0;
    const baseList = isCompactMode
      ? document.sentences.filter((s) => !s.isMuted)
      : document.sentences;
    return baseList.filter((s) => !isSentenceTestedInLedger(s)).length;
  }, [document?.sentences, isCompactMode, isSentenceTestedInLedger]);

  const currentDocTotalAvailableSentences = useMemo(() => {
    if (!document?.sentences || document.sentences.length === 0) return 0;
    return isCompactMode
      ? document.sentences.filter((s) => !s.isMuted).length
      : document.sentences.length;
  }, [document?.sentences, isCompactMode]);

  // Auto-reset tested filter when the active filter mode has no matching sentences in current document
  useEffect(() => {
    if (testedFilterMode === "tested" && currentDocTestedCount === 0) {
      setTestedFilterMode("all");
    } else if (testedFilterMode === "resume_later" && currentDocResumeLaterCount === 0) {
      setTestedFilterMode("all");
    } else if (testedFilterMode === "untested" && currentDocUntestedCount === 0) {
      setTestedFilterMode("all");
    }
  }, [currentDocTestedCount, currentDocResumeLaterCount, currentDocUntestedCount, testedFilterMode]);

  // Close tested filter dropdown on outside click or Escape
  useEffect(() => {
    if (!isTestedFilterDropdownOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (testedFilterMenuRef.current && !testedFilterMenuRef.current.contains(e.target as Node)) {
        setIsTestedFilterDropdownOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsTestedFilterDropdownOpen(false);
      }
    };
    window.document.addEventListener("mousedown", handleClickOutside);
    window.document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.document.removeEventListener("mousedown", handleClickOutside);
      window.document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isTestedFilterDropdownOpen]);

  const sentenceContainsQuizExcludedWord = useCallback(
    (sentence: Sentence | null | undefined): boolean => {
      if (!sentence) return false;
      if (excludedCompoundWordsSet.size === 0 && excludedSingleCharRulesSet.size === 0) {
        return false;
      }
      const tokens =
        sentence.words && sentence.words.length > 0
          ? sentence.words
          : sentence.text && sentence.text.trim()
          ? segmentMandarinText(sentence.text.trim())
          : [];
      return tokens.some((w) => {
        const cleanChar = (w.char || (w as any).word || "").trim();
        if (!cleanChar) return false;
        if (excludedCompoundWordsSet.has(cleanChar)) return true;
        if (
          !w.detachedFromCompound &&
          Array.from(cleanChar).length === 1 &&
          excludedSingleCharRulesSet.has(cleanChar)
        ) {
          return true;
        }
        return false;
      });
    },
    [excludedCompoundWordsSet, excludedSingleCharRulesSet]
  );

  const sentenceContainsCompoundReferenceUrl = useCallback(
    (sentence: Sentence | null | undefined): boolean => {
      if (!sentence || compoundReferenceUrlsMap.size === 0) {
        return false;
      }
      const tokens =
        sentence.words && sentence.words.length > 0
          ? sentence.words
          : sentence.text && sentence.text.trim()
          ? segmentMandarinText(sentence.text.trim())
          : [];
      return tokens.some((w) => {
        const cleanChar = (w.char || (w as any).word || "").trim();
        if (!cleanChar) return false;
        return compoundReferenceUrlsMap.has(cleanChar);
      });
    },
    [compoundReferenceUrlsMap]
  );

  const currentDocQuizStatusCounts = useMemo(() => {
    if (!document?.sentences || document.sentences.length === 0) {
      return { all: 0, included: 0, excluded: 0, containsExcludedWords: 0, withUrl: 0 };
    }
    const baseList = isCompactMode
      ? document.sentences.filter((s) => !s.isMuted)
      : document.sentences;
    let included = 0;
    let excluded = 0;
    let containsExcludedWords = 0;
    let withUrl = 0;
    for (const s of baseList) {
      if (isSentenceExcludedFromQuiz(s)) {
        excluded++;
      } else {
        included++;
      }
      if (sentenceContainsQuizExcludedWord(s)) {
        containsExcludedWords++;
      }
      if (sentenceContainsCompoundReferenceUrl(s)) {
        withUrl++;
      }
    }
    return {
      all: baseList.length,
      included,
      excluded,
      containsExcludedWords,
      withUrl,
    };
  }, [
    document?.sentences,
    isCompactMode,
    sentenceContainsQuizExcludedWord,
    sentenceContainsCompoundReferenceUrl,
    sentenceUpdateTick,
  ]);

  // Compute viewport-safe position for the Quiz Status dropdown menu
  useLayoutEffect(() => {
    if (!isQuizStatusFilterOpen) return;
    const updatePosition = () => {
      if (!quizStatusFilterMenuRef.current) return;
      const rect = quizStatusFilterMenuRef.current.getBoundingClientRect();
      const viewportWidth = Math.min(
        window.innerWidth || Infinity,
        window.document.documentElement.clientWidth || Infinity,
        window.document.body.clientWidth || Infinity
      );
      const viewportHeight = Math.min(
        window.innerHeight || Infinity,
        window.document.documentElement.clientHeight || Infinity
      );
      const maxAvailableWidth = Math.max(220, viewportWidth - 24);
      const menuWidth = Math.min(288, maxAvailableWidth);

      let desiredScreenLeft = rect.left;
      if (desiredScreenLeft + menuWidth > viewportWidth - 12) {
        desiredScreenLeft = viewportWidth - 12 - menuWidth;
      }
      if (desiredScreenLeft < 12) {
        desiredScreenLeft = 12;
      }
      const relativeLeft = desiredScreenLeft - rect.left;
      const spaceBelow = viewportHeight - rect.bottom - 16;
      const maxMenuHeight = Math.max(180, Math.min(420, spaceBelow));

      setQuizStatusMenuStyle({
        left: `${relativeLeft}px`,
        width: `${menuWidth}px`,
        maxWidth: "calc(100vw - 24px)",
        maxHeight: `${maxMenuHeight}px`,
        overflowY: "auto",
      });
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [isQuizStatusFilterOpen]);

  // Close Quiz Status filter dropdown on outside click or Escape
  useEffect(() => {
    if (!isQuizStatusFilterOpen) return;
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (
        quizStatusFilterMenuRef.current &&
        !quizStatusFilterMenuRef.current.contains(e.target as Node)
      ) {
        setIsQuizStatusFilterOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsQuizStatusFilterOpen(false);
      }
    };
    window.document.addEventListener("mousedown", handleClickOutside);
    window.document.addEventListener("touchstart", handleClickOutside);
    window.document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.document.removeEventListener("mousedown", handleClickOutside);
      window.document.removeEventListener("touchstart", handleClickOutside);
      window.document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isQuizStatusFilterOpen]);

  // Words mode tested vocabulary for green underline highlighting (rendered exclusively in Non-Compact Mode)
  const participatedWordsList = useMemo(() => {
    return wordsLedger.participatedWords || [];
  }, [wordsLedger]);

  const isWordTestedInWordsMode = useCallback(
    (wordChar?: string): boolean => {
      if (!wordChar) return false;
      return isWordTestedInWordsLedger(wordChar, participatedWordsList);
    },
    [participatedWordsList]
  );

  // Word English translations cache for lightweight hover tooltips
  const [dynamicWordTranslations, setDynamicWordTranslations] = useState<Record<string, string>>({});

  const resolveWordEnglishTranslation = useCallback((word: WordItem): string => {
    // 1. Direct meaning on word if already set
    if (word.meaning && word.meaning.trim() && word.meaning.trim() !== "Mandarin Character") {
      return word.meaning.trim();
    }
    // 2. Custom compound dictionary entry
    const customEntry = getCustomCompoundEntryByWord(word.char, false);
    if (customEntry?.englishTranslation && customEntry.englishTranslation.trim() && customEntry.englishTranslation.trim() !== "Mandarin Character") {
      return customEntry.englishTranslation.trim();
    }
    // 3. Fast cached translation via translationService or memory cache
    const cleanChar = word.char ? word.char.trim() : "";
    if (cleanChar) {
      const cached = translationService.getCached(cleanChar);
      if (cached && cached.trim() && cached.trim() !== "Mandarin Character") {
        return cached.trim();
      }
      if (dynamicWordTranslations[cleanChar] && dynamicWordTranslations[cleanChar].trim() !== "Mandarin Character") {
        return dynamicWordTranslations[cleanChar].trim();
      }
    }
    const cleanWord = word.word ? word.word.trim() : "";
    if (cleanWord) {
      const cached = translationService.getCached(cleanWord);
      if (cached && cached.trim() && cached.trim() !== "Mandarin Character") {
        return cached.trim();
      }
      if (dynamicWordTranslations[cleanWord] && dynamicWordTranslations[cleanWord].trim() !== "Mandarin Character") {
        return dynamicWordTranslations[cleanWord].trim();
      }
    }
    return "";
  }, [dynamicWordTranslations]);

  const handleWordHoverLookup = useCallback((word: WordItem) => {
    const cleanChar = word.char ? word.char.trim() : "";
    if (!cleanChar) return;
    translationService.prefetch(cleanChar);
    if (!resolveWordEnglishTranslation(word)) {
      translationService.translate(cleanChar).then((trans) => {
        if (trans && trans.trim() && trans.trim() !== "Mandarin Character") {
          setDynamicWordTranslations((prev) => {
            if (prev[cleanChar] === trans.trim()) return prev;
            return { ...prev, [cleanChar]: trans.trim() };
          });
        }
      });
    }
  }, [resolveWordEnglishTranslation]);

  // Visual Focus Mode State:
  // Triggered when clicking 'English' or 'Mandarin' audio buttons.
  // Non-active sibling cards are dimmed (50% opacity) while the active card stays at 100% opacity.
  // Persists uninterrupted through 'Pause' and 'Resume' actions, clearing only when playback finishes or stops.
  const [isVisualFocusActive, setIsVisualFocusActive] = useState<boolean>(false);


  // Toggle Tag Sentence handler
  const handleToggleTag = (sentence: Sentence) => {
    if (onToggleTagSentence) {
      onToggleTagSentence(sentence);
    } else {
      const currentStatus = Boolean(sentence.isTagged ?? sentence.is_tagged);
      const nextStatus = !currentStatus;
      sentence.isTagged = nextStatus;
      sentence.is_tagged = nextStatus;
    }
  };

  // Auto-reset underline filter when no sentences contain unregistered compounds
  useEffect(() => {
    if (currentDocUnderlineCount === 0 && filterUnderlineOnly) {
      setFilterUnderlineOnly(false);
    }
  }, [currentDocUnderlineCount, filterUnderlineOnly]);

  // Auto-reset mute filter when no sentences are muted in current document
  useEffect(() => {
    if (currentDocMutedCount === 0 && filterMuteMode !== "all") {
      setFilterMuteMode("all");
    }
  }, [currentDocMutedCount, filterMuteMode]);
  const [selectedChapterFilters, setSelectedChapterFilters] = useState<string[]>([]);
  const [selectedClassFilters, setSelectedClassFilters] = useState<string[]>([]);
  const [selectedSyntaxFilters, setSelectedSyntaxFilters] = useState<string[]>([]);
  const [internalVocabFilters, setInternalVocabFilters] = useState<string[]>([]);
  const selectedVocabFilters =
    activeVocabFilters !== undefined ? activeVocabFilters : internalVocabFilters;

  const setSelectedVocabFilters = (
    filters: string[] | ((prev: string[]) => string[])
  ) => {
    const next =
      typeof filters === "function" ? filters(selectedVocabFilters) : filters;
    if (onUpdateVocabFilters) {
      onUpdateVocabFilters(next);
    }
    setInternalVocabFilters(next);
  };

  const [searchQuery, setSearchQuery] = useState<string>("");
  const [shuffleSeed, setShuffleSeed] = useState<number>(0);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [sentenceToDelete, setSentenceToDelete] = useState<Sentence | null>(null);
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [loadingTranslations, setLoadingTranslations] = useState<Record<string, boolean>>({});
  const [visibleTranslations, setVisibleTranslations] = useState<Record<string, boolean>>({});
  const [selectedExampleSentence, setSelectedExampleSentence] = useState<Sentence | null>(null);
  const [selectedExampleSentenceIdx, setSelectedExampleSentenceIdx] = useState<number | null>(null);
  const [selectedExampleWord, setSelectedExampleWord] = useState<string | undefined>(undefined);
  const [variantsTargetSentence, setVariantsTargetSentence] = useState<Sentence | null>(null);
  const [variantsTargetSentenceIdx, setVariantsTargetSentenceIdx] = useState<number | null>(null);
  const [variantsCacheByCardId, setVariantsCacheByCardId] = useState<
    Record<string, SentenceVariantsResult>
  >(() => {
    try {
      const raw = localStorage.getItem("mandarin_sentence_variants_cache_v1");
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  const handleSaveVariantsCache = useCallback(
    (sentenceId: string, result: SentenceVariantsResult) => {
      if (!sentenceId) return;
      setVariantsCacheByCardId((prev) => {
        const next = { ...prev, [sentenceId]: result };
        try {
          localStorage.setItem(
            "mandarin_sentence_variants_cache_v1",
            JSON.stringify(next)
          );
        } catch {
          // ignore storage quota errors
        }
        return next;
      });
    },
    []
  );
  const [analyzingSentence, setAnalyzingSentence] = useState<Sentence | null>(null);
  const [analyzingSentenceIdx, setAnalyzingSentenceIdx] = useState<number | null>(null);
  const [categorizingSentence, setCategorizingSentence] = useState<Sentence | null>(null);
  const [categorizingSentenceIdx, setCategorizingSentenceIdx] = useState<number | null>(null);
  const [editingSentence, setEditingSentence] = useState<Sentence | null>(null);
  const [editingSentenceIdx, setEditingSentenceIdx] = useState<number | null>(null);

  // Active focused sentence card state on the Main Screen
  const [focusedSentenceCardId, setFocusedSentenceCardId] = useState<string | null>(null);
  const [srAnnouncement, setSrAnnouncement] = useState<string>("");

  // Copied Mandarin sentence feedback state
  const [copiedSentenceId, setCopiedSentenceId] = useState<string | null>(null);
  const copyFeedbackTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    return () => {
      if (copyFeedbackTimerRef.current) {
        clearTimeout(copyFeedbackTimerRef.current);
      }
    };
  }, []);

  const handleCopySentence = useCallback(async (sentence: Sentence) => {
    const textToCopy = sentence.text?.trim() || "";
    if (!textToCopy) return;

    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(textToCopy);
      } else if (typeof window !== "undefined") {
        const textArea = window.document.createElement("textarea");
        textArea.value = textToCopy;
        textArea.style.position = "fixed";
        textArea.style.opacity = "0";
        window.document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        window.document.execCommand("copy");
        window.document.body.removeChild(textArea);
      }
    } catch {
      try {
        if (typeof window !== "undefined") {
          const textArea = window.document.createElement("textarea");
          textArea.value = textToCopy;
          textArea.style.position = "fixed";
          textArea.style.opacity = "0";
          window.document.body.appendChild(textArea);
          textArea.focus();
          textArea.select();
          window.document.execCommand("copy");
          window.document.body.removeChild(textArea);
        }
      } catch (err) {
        console.error("Failed to copy Mandarin sentence:", err);
      }
    }

    setCopiedSentenceId(sentence.id);
    if (copyFeedbackTimerRef.current) {
      clearTimeout(copyFeedbackTimerRef.current);
    }
    copyFeedbackTimerRef.current = setTimeout(() => {
      setCopiedSentenceId(null);
    }, 2000);

    window.dispatchEvent(
      new CustomEvent("app_toast_notification", {
        detail: `Copied Mandarin sentence: "${textToCopy}"`,
      })
    );
  }, []);

  // Playback Refs for synchronous state validation across async render & scroll delays
  const isPlayingAllRef = useRef(false);
  isPlayingAllRef.current = isPlayingAll;
  const activeSentenceIdxRef = useRef<number | null>(null);
  activeSentenceIdxRef.current = activeSentenceIdx;

  // Bilingual Playback State (English first, followed by Mandarin)
  const [isPlayingBilingual, setIsPlayingBilingual] = useState(false);
  const isPlayingBilingualRef = useRef(false);
  isPlayingBilingualRef.current = isPlayingBilingual;
  const bilingualDelayTimerRef = useRef<NodeJS.Timeout | null>(null);
  const [activeSpeakingLanguage, setActiveSpeakingLanguage] = useState<"en" | "zh" | null>(null);
  const [ttsReadyLanguage, setTtsReadyLanguage] = useState<"en" | "zh" | null>(null);
  const ttsReadyLanguageRef = useRef<"en" | "zh" | null>(null);
  ttsReadyLanguageRef.current = ttsReadyLanguage;

  // Mandarin Audio Speed Control for Main screen English/Mandarin playback (0.5x, 0.75x, 1.0x)
  // Initialized from Preferences & Settings default speed (settings.rate) and applies ONLY to Mandarin audio.
  const MANDARIN_TTS_SPEED_PRESETS = [
    { value: 0.5, label: "0.5x", id: "0-5" },
    { value: 0.75, label: "0.75x", id: "0-75" },
    { value: 1.0, label: "1.0x", id: "1-0" },
  ] as const;

  const [mandarinPlaybackRate, setMandarinPlaybackRate] = useState<number>(() => settings.rate ?? 0.75);
  const mandarinPlaybackRateRef = useRef<number>(mandarinPlaybackRate);
  mandarinPlaybackRateRef.current = mandarinPlaybackRate;

  useEffect(() => {
    const configuredRate = settings.rate ?? 0.75;
    mandarinPlaybackRateRef.current = configuredRate;
    setMandarinPlaybackRate(configuredRate);
  }, [settings.rate]);

  // Sentence Audio Repetition Loop State (1x, 2x, 3x)
  const [sentenceLoopCount, setSentenceLoopCount] = useState<SentenceLoopCount>(() => {
    if (settings.sentenceLoopCount !== undefined && settings.sentenceLoopCount !== ("infinity" as any)) {
      return settings.sentenceLoopCount;
    }
    try {
      const saved = localStorage.getItem("mandarin_sentence_loop_count");
      if (saved === "2") return 2;
      if (saved === "3") return 3;
      return 1;
    } catch {
      return 1;
    }
  });
  const sentenceLoopCountRef = useRef<SentenceLoopCount>(sentenceLoopCount);
  sentenceLoopCountRef.current = sentenceLoopCount;

  // Active Mandarin repeat counter (1, 2, 3) for visual badge feedback
  const [currentMandarinRepeat, setCurrentMandarinRepeat] = useState<number>(1);
  const currentMandarinRepeatRef = useRef<number>(1);
  currentMandarinRepeatRef.current = currentMandarinRepeat;
  const mandarinRepeatTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Sync with prop updates if settings change externally
  useEffect(() => {
    if (settings.sentenceLoopCount !== undefined) {
      const val = settings.sentenceLoopCount === ("infinity" as any) ? 1 : settings.sentenceLoopCount;
      setSentenceLoopCount(val);
      sentenceLoopCountRef.current = val;
    }
  }, [settings.sentenceLoopCount]);

  const handleSetSentenceLoopCount = (newCount: SentenceLoopCount) => {
    setSentenceLoopCount(newCount);
    sentenceLoopCountRef.current = newCount;
    try {
      localStorage.setItem("mandarin_sentence_loop_count", String(newCount));
    } catch (e) {
      console.error("Failed to persist sentence loop count", e);
    }
    if (onUpdateSettings) {
      onUpdateSettings({ ...settings, sentenceLoopCount: newCount });
    }
  };

  const handleCycleSentenceLoopCount = () => {
    const sequence: SentenceLoopCount[] = [1, 2, 3];
    const currentIdx = sequence.indexOf(sentenceLoopCountRef.current);
    const nextCount = sequence[(currentIdx + 1) % sequence.length];
    handleSetSentenceLoopCount(nextCount);
  };

  // Real-time listener for global word translation cascade updates
  useEffect(() => {
    const handleGlobalWordUpdated = (e: Event) => {
      const customEvt = e as CustomEvent<{ word: string; translation: string }>;
      if (!customEvt.detail) return;
      const { word, translation } = customEvt.detail;

      setSelectedExampleSentence((prev) => {
        if (!prev || !prev.words) return prev;
        let changed = false;
        const newWords = prev.words.map((w) => {
          if (w.char === word || (w.char || "").trim() === word || (w as any).word === word) {
            changed = true;
            return { ...w, meaning: translation };
          }
          return w;
        });
        return changed ? { ...prev, words: newWords } : prev;
      });

      setAnalyzingSentence((prev) => {
        if (!prev || !prev.words) return prev;
        let changed = false;
        const newWords = prev.words.map((w) => {
          if (w.char === word || (w.char || "").trim() === word || (w as any).word === word) {
            changed = true;
            return { ...w, meaning: translation };
          }
          return w;
        });
        return changed ? { ...prev, words: newWords } : prev;
      });
    };

    window.addEventListener("mandarin_word_translation_updated", handleGlobalWordUpdated);
    return () => {
      window.removeEventListener("mandarin_word_translation_updated", handleGlobalWordUpdated);
    };
  }, []);

  // Purely in-memory UI layout mode: Detach compound words into single individual characters
  const [isDetached, setIsDetached] = useState<boolean>(false);

  // When Detach mode is ON, close any pending sentence edit/category/delete modals to lock in Read-Only mode
  useEffect(() => {
    if (isDetached) {
      setEditingSentence(null);
      setEditingSentenceIdx(null);
      setCategorizingSentence(null);
      setCategorizingSentenceIdx(null);
      setSentenceToDelete(null);
    }
  }, [isDetached]);


  // Auto-fetch English translations in batch for any uncached sentences when Compact mode is enabled
  useEffect(() => {
    if (!isCompactMode || !document?.sentences || document.sentences.length === 0) return;

    const uncachedTexts: string[] = [];
    document.sentences.forEach((sentence) => {
      const mandarinText =
        sentence.words && sentence.words.length > 0
          ? sentence.words.map((w) => w.char).join("")
          : sentence.text;

      const existingTrans =
        translations[sentence.id] ||
        sentence.englishTranslation ||
        sentence.translation ||
        translationService.getCached(mandarinText);

      if (!existingTrans && mandarinText && !uncachedTexts.includes(mandarinText)) {
        uncachedTexts.push(mandarinText);
      }
    });

    if (uncachedTexts.length > 0) {
      translationService
        .translateBatch(uncachedTexts)
        .then((batchResults) => {
          if (Object.keys(batchResults).length > 0) {
            setTranslations((prev) => {
              const updated = { ...prev };
              document.sentences.forEach((s) => {
                const text =
                  s.words && s.words.length > 0
                    ? s.words.map((w) => w.char).join("")
                    : s.text;
                if (batchResults[text] && !updated[s.id]) {
                  updated[s.id] = batchResults[text];
                }
              });
              return updated;
            });
          }
        })
        .catch((e) => console.debug("Compact mode translation batch error:", e));
    }
  }, [isCompactMode, document?.id, document?.sentences]);

  // Focus Mode specific playback state
  const [isFocusPlaying, setIsFocusPlaying] = useState(false);
  const [isFocusLooping, setIsFocusLooping] = useState(false);
  const [isFocusSlow, setIsFocusSlow] = useState(false);
  const isFocusLoopingRef = useRef(false);
  isFocusLoopingRef.current = isFocusLooping;
  const focusLoopTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const pauseTimerRef = useRef<NodeJS.Timeout | null>(null);
  const countdownIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const nextSentenceIdxRef = useRef<number | null>(null);

  const clearPauseTimers = () => {
    if (pauseTimerRef.current) {
      clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
    if (countdownIntervalRef.current) {
      clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }
    if (bilingualDelayTimerRef.current) {
      clearTimeout(bilingualDelayTimerRef.current);
      bilingualDelayTimerRef.current = null;
    }
    if (mandarinRepeatTimerRef.current) {
      clearTimeout(mandarinRepeatTimerRef.current);
      mandarinRepeatTimerRef.current = null;
    }
    if (focusLoopTimeoutRef.current) {
      clearTimeout(focusLoopTimeoutRef.current);
      focusLoopTimeoutRef.current = null;
    }
  };

  useEffect(() => {
    // Initialize syntax cache
    initSyntaxCache();
  }, []);

  // Prefetch syntax analysis for active and adjacent sentences in background (non-blocking)
  useEffect(() => {
    if (!document?.sentences || document.sentences.length === 0) return;
    
    // Determine priority sentences to prefetch
    const currentIdx = activeSentenceIdx ?? lastPlayedIdx ?? 0;
    const targetIndices: number[] = [currentIdx];
    if (currentIdx + 1 < document.sentences.length) targetIndices.push(currentIdx + 1);
    if (currentIdx - 1 >= 0) targetIndices.push(currentIdx - 1);

    const timer = setTimeout(() => {
      targetIndices.forEach((idx) => {
        const s = document.sentences[idx];
        if (s) {
          const text = s.words && s.words.length > 0 ? s.words.map((w) => w.char).join("") : s.text;
          if (text) {
            prefetchSyntaxAnalysis(text, s.pinyin, translations[s.id] || s.englishTranslation || s.translation);
          }
        }
      });
    }, 300);

    return () => clearTimeout(timer);
  }, [activeSentenceIdx, lastPlayedIdx, document?.id]);

  useEffect(() => {
    // Reset reader on document change
    ttsEngine.stop();
    clearPauseTimers();
    setActiveSentenceIdx(null);
    setActiveSpeakingLanguage(null);
    setIsPlayingAll(false);
    setIsPlayingBilingual(false);
    setIsPaused(false);
    setIsFocusPlaying(false);
    setPauseCountdown(null);
    setSelectedChapterFilters([]);
    setSelectedClassFilters([]);
    setSelectedVocabFilters([]);
    setFilterTaggedOnly(false);
    setFilterHasNotesOnly(false);
    setFilterUnderlineOnly(false);
    setQuizStatusFilterMode("all");
    setIsQuizStatusFilterOpen(false);
    setSearchQuery("");
  }, [document?.id]);

  // Extract unique chapters & classes for filters & suggestions
  const existingChapters = useMemo(() => {
    if (!document || !document.sentences) return [];
    const set = new Set<string>();
    document.sentences.forEach((s) => {
      if (s.chapterNumber && s.chapterNumber.trim()) {
        set.add(s.chapterNumber.trim());
      }
    });
    return Array.from(set).sort((a, b) => {
      const numA = parseFloat(a);
      const numB = parseFloat(b);
      if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
      return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
    });
  }, [document?.sentences]);

  const existingClasses = useMemo(() => {
    if (!document || !document.sentences) return [];
    const set = new Set<string>();
    document.sentences.forEach((s) => {
      if (s.classNumber && s.classNumber.trim()) {
        set.add(s.classNumber.trim());
      }
    });
    return Array.from(set).sort((a, b) => {
      const numA = parseFloat(a);
      const numB = parseFloat(b);
      if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
      return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
    });
  }, [document?.sentences]);

  // Auto-reset chapter & class filters when no tagged sentences exist
  useEffect(() => {
    if (existingChapters.length === 0 && selectedChapterFilters.length > 0) {
      setSelectedChapterFilters([]);
    }
  }, [existingChapters.length, selectedChapterFilters.length]);

  useEffect(() => {
    if (existingClasses.length === 0 && selectedClassFilters.length > 0) {
      setSelectedClassFilters([]);
    }
  }, [existingClasses.length, selectedClassFilters.length]);

  // Sentence counts per chapter and class
  const chapterCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    let uncategorized = 0;
    document?.sentences?.forEach((s) => {
      if (s.chapterNumber && s.chapterNumber.trim()) {
        const ch = s.chapterNumber.trim();
        counts[ch] = (counts[ch] || 0) + 1;
      } else {
        uncategorized++;
      }
    });
    return { counts, uncategorized };
  }, [document?.sentences]);

  const classCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    let uncategorized = 0;
    document?.sentences?.forEach((s) => {
      if (s.classNumber && s.classNumber.trim()) {
        const cl = s.classNumber.trim();
        counts[cl] = (counts[cl] || 0) + 1;
      } else {
        uncategorized++;
      }
    });
    return { counts, uncategorized };
  }, [document?.sentences]);

  const chapterOptions = useMemo(() => {
    return existingChapters.map((ch) => ({
      id: ch,
      label: `Chapter ${ch}`,
      count: chapterCounts.counts[ch] || 0,
    }));
  }, [existingChapters, chapterCounts]);

  const classOptions = useMemo(() => {
    return existingClasses.map((cl) => ({
      id: cl,
      label: `Class ${cl}`,
      count: classCounts.counts[cl] || 0,
    }));
  }, [existingClasses, classCounts]);

  // Helper to retrieve or calculate a sentence's grammar pattern (e.g. "S + T + P + V + O")
  const getSentenceGrammarPattern = useCallback(
    (sentence: Sentence): string => {
      const text = sentence.text?.trim() || "";
      if (constituentSequences[sentence.id]) {
        return constituentSequences[sentence.id];
      }
      if (text && constituentSequences[text]) {
        return constituentSequences[text];
      }
      if ((sentence as any).constituentSequence) {
        return (sentence as any).constituentSequence;
      }
      return getOrComputeSentenceConstituentSequence(text, sentence.pinyin);
    },
    [constituentSequences]
  );

  // Helper to calculate a sentence's syntactic structural complexity score
  const getSentenceComplexity = useCallback(
    (sentence: Sentence): number => {
      const pattern = getSentenceGrammarPattern(sentence);
      const wordCount = sentence.words?.length || 0;
      const charLength = sentence.text?.length || 0;
      return computeSyntacticComplexityScore(pattern, wordCount, charLength);
    },
    [getSentenceGrammarPattern]
  );

  // Grammar pattern options for Syntactic Analysis multi-tag filter
  const syntaxPatternOptions = useMemo<FilterOption[]>(() => {
    if (!document?.sentences || document.sentences.length === 0) return [];
    const counts: Record<string, number> = {};
    document.sentences.forEach((s) => {
      const pattern = getSentenceGrammarPattern(s);
      if (pattern) {
        counts[pattern] = (counts[pattern] || 0) + 1;
      }
    });

    return Object.entries(counts)
      .map(([pattern, count]) => ({
        id: pattern,
        label: pattern,
        count,
      }))
      .sort((a, b) => {
        if (b.count !== a.count) return b.count - a.count;
        return a.label.localeCompare(b.label);
      });
  }, [document?.sentences, getSentenceGrammarPattern]);

  // Count sentences with no syntactic pattern detected
  const syntaxUncategorizedCount = useMemo(() => {
    if (!document?.sentences || document.sentences.length === 0) return 0;
    let count = 0;
    document.sentences.forEach((s) => {
      const pattern = getSentenceGrammarPattern(s);
      if (!pattern || !pattern.trim()) {
        count++;
      }
    });
    return count;
  }, [document?.sentences, getSentenceGrammarPattern]);

  // Auto-reset syntactic analysis filter when no grammar patterns exist
  useEffect(() => {
    if (syntaxPatternOptions.length === 0 && syntaxUncategorizedCount === 0 && selectedSyntaxFilters.length > 0) {
      setSelectedSyntaxFilters([]);
    }
  }, [syntaxPatternOptions.length, syntaxUncategorizedCount, selectedSyntaxFilters.length]);

  // Helper function to strip tone marks / diacritics from pinyin for accent-insensitive search
  const stripDiacritics = (str: string) =>
    str.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  // Compute sorted, filtered, or searched sentences list
  const displaySentences = useMemo(() => {
    if (!document || !document.sentences) return [];
    let list = [...document.sentences];

    if (filterStarredOnly) {
      list = list.filter((s) => isSentenceStarred(s));
    }

    if (filterTaggedOnly) {
      list = list.filter((s) => Boolean(s.isTagged || s.is_tagged));
    }

    if (filterHasNotesOnly) {
      list = list.filter((s) => Boolean(s.notes && s.notes.trim() !== ""));
    }

    if (filterUnderlineOnly) {
      list = list.filter((s) => sentenceHasUnregisteredCompound(s));
    }

    if (testedFilterMode === "tested") {
      list = list.filter((s) => isSentenceTestedInLedger(s));
    } else if (testedFilterMode === "resume_later") {
      list = list.filter((s) => isSentenceFlaggedForResumeLater(s));
    } else if (testedFilterMode === "untested") {
      list = list.filter((s) => !isSentenceTestedInLedger(s));
    }

    if (quizStatusFilterMode === "included") {
      list = list.filter((s) => !isSentenceExcludedFromQuiz(s));
    } else if (quizStatusFilterMode === "excluded") {
      list = list.filter((s) => isSentenceExcludedFromQuiz(s));
    } else if (quizStatusFilterMode === "contains_excluded_words") {
      list = list.filter((s) => sentenceContainsQuizExcludedWord(s));
    } else if (quizStatusFilterMode === "with_url") {
      list = list.filter((s) => sentenceContainsCompoundReferenceUrl(s));
    }

    // In Compact View mode, automatically hide all muted cards (isMuted === true).
    // In Standard View mode, apply normal Mute Filter controls (all, unmuted, or muted).
    if (isCompactMode) {
      list = list.filter((s) => !s.isMuted);
    } else {
      if (filterMuteMode === "unmuted") {
        list = list.filter((s) => !s.isMuted);
      } else if (filterMuteMode === "muted") {
        list = list.filter((s) => Boolean(s.isMuted));
      }
    }

    // Multi-select Chapter Filtering
    if (selectedChapterFilters.length > 0) {
      list = list.filter((s) => {
        const hasChapter = s.chapterNumber && s.chapterNumber.trim();
        if (!hasChapter) {
          return selectedChapterFilters.includes("uncategorized");
        }
        return selectedChapterFilters.includes(s.chapterNumber!.trim());
      });
    }

    // Multi-select Class Filtering
    if (selectedClassFilters.length > 0) {
      list = list.filter((s) => {
        const hasClass = s.classNumber && s.classNumber.trim();
        if (!hasClass) {
          return selectedClassFilters.includes("uncategorized");
        }
        return selectedClassFilters.includes(s.classNumber!.trim());
      });
    }

    // Multi-select Syntactic Analysis (Grammar Patterns) Filtering
    if (selectedSyntaxFilters.length > 0) {
      list = list.filter((s) => {
        const pattern = getSentenceGrammarPattern(s);
        if (!pattern || !pattern.trim()) {
          return selectedSyntaxFilters.includes("uncategorized");
        }
        return selectedSyntaxFilters.includes(pattern);
      });
    }

    // Dynamic Vocabulary Filtering
    if (selectedVocabFilters.length > 0) {
      list = list.filter((s) => {
        const sentenceText = s.text || "";
        return selectedVocabFilters.some((vocab) => {
          const v = vocab.trim();
          if (!v) return false;
          if (sentenceText.includes(v)) return true;
          if (
            s.words &&
            s.words.some(
              (w) =>
                (w.char && (w.char === v || (w.char.length > 1 && w.char.includes(v)) || (v.length > 1 && v.includes(w.char)))) ||
                ((w as any).word && ((w as any).word === v || ((w as any).word.length > 1 && (w as any).word.includes(v)) || (v.length > 1 && v.includes((w as any).word))))
            )
          ) {
            return true;
          }
          return false;
        });
      });
    }

    // Search query across Mandarin, Pinyin, and English
    if (searchQuery.trim()) {
      const qRaw = searchQuery.trim().toLowerCase();
      const qClean = stripDiacritics(qRaw);

      list = list.filter((s) => {
        // 1. Mandarin Character Query
        const mandarinText = (s.text || "").toLowerCase();
        const wordsChars = s.words?.map((w) => w.char || "").join("").toLowerCase() || "";
        const mandarinMatch =
          mandarinText.includes(qRaw) ||
          wordsChars.includes(qRaw) ||
          s.words?.some((w) => (w.char || "").toLowerCase().includes(qRaw));

        // 2. Pinyin Query (Both raw tonal pinyin and tone-stripped accents)
        const pinyinWords = s.words?.map((w) => w.pinyin || "").join(" ").toLowerCase() || "";
        const sentencePinyin = (s.pinyin || "").toLowerCase();
        const pinyinWordsClean = stripDiacritics(pinyinWords);
        const sentencePinyinClean = stripDiacritics(sentencePinyin);

        const pinyinMatch =
          sentencePinyin.includes(qRaw) ||
          pinyinWords.includes(qRaw) ||
          sentencePinyinClean.includes(qClean) ||
          pinyinWordsClean.includes(qClean);

        // 3. English Meaning / Translation Query
        const engTrans = (
          s.englishTranslation ||
          s.translation ||
          translations[s.id] ||
          ""
        ).toLowerCase();
        const wordMeanings = s.words?.map((w) => w.meaning || "").join(" ").toLowerCase() || "";
        const notes = (s.notes || "").toLowerCase();

        const englishMatch =
          engTrans.includes(qRaw) ||
          wordMeanings.includes(qRaw) ||
          notes.includes(qRaw);

        return mandarinMatch || pinyinMatch || englishMatch;
      });
    }

    if (sortMode === "pinyin-asc") {
      list.sort((a, b) => {
        const pinyinA = a.words.map((w) => w.pinyin || w.char).join(" ");
        const pinyinB = b.words.map((w) => w.pinyin || w.char).join(" ");
        return pinyinA.localeCompare(pinyinB, "en", { sensitivity: "base" });
      });
    } else if (sortMode === "length-asc") {
      list.sort((a, b) => a.text.length - b.text.length);
    } else if (sortMode === "length-desc") {
      list.sort((a, b) => b.text.length - a.text.length);
    } else if (sortMode === "syntax-asc") {
      list.sort((a, b) => {
        const scoreA = getSentenceComplexity(a);
        const scoreB = getSentenceComplexity(b);
        if (scoreA !== scoreB) {
          return scoreA - scoreB;
        }
        if (a.text.length !== b.text.length) {
          return a.text.length - b.text.length;
        }
        return (a.index ?? 0) - (b.index ?? 0);
      });
    } else if (sortMode === "syntax-desc") {
      list.sort((a, b) => {
        const scoreA = getSentenceComplexity(a);
        const scoreB = getSentenceComplexity(b);
        if (scoreA !== scoreB) {
          return scoreB - scoreA;
        }
        if (b.text.length !== a.text.length) {
          return b.text.length - a.text.length;
        }
        return (a.index ?? 0) - (b.index ?? 0);
      });
    } else if (sortMode === "random") {
      const arr = [...list];
      let seed = shuffleSeed || 12345;
      const rng = () => {
        seed = (seed * 9301 + 49297) % 233280;
        return seed / 233280;
      };
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      return arr;
    }

    return list;
  }, [
    document?.sentences,
    sortMode,
    shuffleSeed,
    filterStarredOnly,
    filterTaggedOnly,
    filterHasNotesOnly,
    filterUnderlineOnly,
    testedFilterMode,
    quizStatusFilterMode,
    excludedCompoundWordsSet,
    sentenceContainsQuizExcludedWord,
    sentenceContainsCompoundReferenceUrl,
    isSentenceTestedInLedger,
    isSentenceFlaggedForResumeLater,
    filterMuteMode,
    isCompactMode,
    starredSentenceIds,
    selectedChapterFilters,
    selectedClassFilters,
    selectedVocabFilters,
    selectedSyntaxFilters,
    searchQuery,
    translations,
    sentenceUpdateTick,
    getSentenceComplexity,
    getSentenceGrammarPattern,
  ]);

  // On the Main Screen, synchronize card activation with DOM focus: ensure sentence card on focus
  // and active state remain 1:1. Exactly one card is active and exactly one card is focused at any moment.
  const effectiveActiveIdx = useMemo(() => {
    if (displaySentences.length === 0) return -1;
    if (isPlayingAll && activeSentenceIdx !== null && activeSentenceIdx >= 0 && activeSentenceIdx < displaySentences.length) {
      return activeSentenceIdx;
    }
    if (focusedSentenceCardId) {
      const foundIdx = displaySentences.findIndex((s) => s.id === focusedSentenceCardId);
      if (foundIdx !== -1) return foundIdx;
    }
    if (activeSentenceIdx !== null && activeSentenceIdx >= 0 && activeSentenceIdx < displaySentences.length) {
      return activeSentenceIdx;
    }
    if (lastPlayedIdx !== null && lastPlayedIdx >= 0 && lastPlayedIdx < displaySentences.length) {
      return lastPlayedIdx;
    }
    return 0;
  }, [displaySentences, isPlayingAll, activeSentenceIdx, focusedSentenceCardId, lastPlayedIdx]);

  const effectiveActiveCardId =
    effectiveActiveIdx >= 0 && displaySentences[effectiveActiveIdx]
      ? displaySentences[effectiveActiveIdx].id
      : null;

  // Synchronize focusedSentenceCardId with effectiveActiveCardId so they never diverge
  useEffect(() => {
    if (effectiveActiveCardId && focusedSentenceCardId !== effectiveActiveCardId) {
      setFocusedSentenceCardId(effectiveActiveCardId);
    }
  }, [effectiveActiveCardId, focusedSentenceCardId]);

  // ================= SIDE-BY-SIDE VOICE RECORDING ("RECORD & COMPARE") =================
  type MicAvailability = "ready" | "denied" | "unsupported" | "no_device";
  const [micAvailability, setMicAvailability] = useState<MicAvailability>(() => {
    if (
      typeof window === "undefined" ||
      !navigator?.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      return "unsupported";
    }
    return "ready";
  });
  const [micDisabledReason, setMicDisabledReason] = useState<string | null>(() => {
    if (
      typeof window === "undefined" ||
      !navigator?.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      return "Voice recording is unsupported in this browser or requires a secure (HTTPS) connection.";
    }
    return null;
  });

  const [recordingSentenceId, setRecordingSentenceId] = useState<string | null>(null);
  const [isPreparingRecording, setIsPreparingRecording] = useState<boolean>(false);
  const [recordingElapsedSec, setRecordingElapsedSec] = useState<number>(0);
  const [recordedCompareAudio, setRecordedCompareAudio] = useState<{
    sentenceId: string;
    url: string;
    mimeType: string;
  } | null>(null);
  const [comparePhase, setComparePhase] = useState<{
    sentenceId: string;
    step: "native" | "user";
  } | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const abortRecordingRef = useRef<boolean>(false);
  const recordingSentenceIdRef = useRef<string | null>(null);
  const pendingRecordSentenceIdRef = useRef<string | null>(null);
  const recordedCompareAudioRef = useRef<{
    sentenceId: string;
    url: string;
    mimeType: string;
  } | null>(null);
  const compareAudioRef = useRef<HTMLAudioElement | null>(null);
  const comparePlaybackTokenRef = useRef<number>(0);
  const compareDelayTimerRef = useRef<NodeJS.Timeout | null>(null);
  const recordingTimerRef = useRef<NodeJS.Timeout | null>(null);
  const effectiveActiveCardIdRef = useRef<string | null>(effectiveActiveCardId);
  effectiveActiveCardIdRef.current = effectiveActiveCardId;
  const isCompareUnmountedRef = useRef<boolean>(false);
  const prevCompareDocIdRef = useRef<string | null>(document?.id ?? null);

  const getSupportedRecordMimeType = (): string => {
    if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
      return "";
    }
    const candidates = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/mp4;codecs=mp4a.40.2",
      "audio/mp4",
      "audio/aac",
      "audio/ogg;codecs=opus",
      "audio/3gpp",
    ];
    for (const mime of candidates) {
      try {
        if (MediaRecorder.isTypeSupported(mime)) {
          return mime;
        }
      } catch {
        // Ignore unsupported checks
      }
    }
    return "";
  };

  const stopComparePlayback = useCallback((stopTts: boolean = true) => {
    comparePlaybackTokenRef.current += 1;
    if (compareDelayTimerRef.current) {
      clearTimeout(compareDelayTimerRef.current);
      compareDelayTimerRef.current = null;
    }
    if (compareAudioRef.current) {
      try {
        compareAudioRef.current.onended = null;
        compareAudioRef.current.onerror = null;
        compareAudioRef.current.pause();
        compareAudioRef.current.src = "";
      } catch {
        // Ignore audio cleanup errors
      }
      compareAudioRef.current = null;
    }
    if (stopTts) {
      ttsEngine.stop();
    }
    setComparePhase(null);
  }, []);

  const clearRecordedCompareAudio = useCallback(() => {
    if (recordedCompareAudioRef.current?.url) {
      try {
        URL.revokeObjectURL(recordedCompareAudioRef.current.url);
      } catch {
        // Ignore object URL revocation errors
      }
    }
    recordedCompareAudioRef.current = null;
    setRecordedCompareAudio(null);
  }, []);

  const abortActiveRecording = useCallback(() => {
    abortRecordingRef.current = true;
    pendingRecordSentenceIdRef.current = null;
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore stop error on abort
      }
    }
    mediaRecorderRef.current = null;
    if (mediaStreamRef.current) {
      try {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      } catch {
        // Ignore track stop errors
      }
      mediaStreamRef.current = null;
    }
    audioChunksRef.current = [];
    recordingSentenceIdRef.current = null;
    setRecordingSentenceId(null);
    setIsPreparingRecording(false);
    setRecordingElapsedSec(0);
  }, []);

  // Detect microphone support & permission changes gracefully
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      !navigator?.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setMicAvailability("unsupported");
      setMicDisabledReason(
        "Voice recording is unsupported in this browser or requires a secure (HTTPS) connection."
      );
      return;
    }

    let isCancelled = false;
    let permissionStatus: PermissionStatus | null = null;

    const applyPermissionState = (state: PermissionState) => {
      if (isCancelled) return;
      if (state === "denied") {
        setMicAvailability("denied");
        setMicDisabledReason(
          "Microphone permission is denied. Enable microphone access in your browser settings to use Record & Compare."
        );
      } else {
        setMicAvailability((prev) => (prev === "no_device" ? prev : "ready"));
        setMicDisabledReason((prev) =>
          prev && prev.includes("No microphone") ? prev : null
        );
      }
    };

    if (navigator.permissions?.query) {
      navigator.permissions
        .query({ name: "microphone" as PermissionName })
        .then((status) => {
          if (isCancelled) return;
          permissionStatus = status;
          applyPermissionState(status.state);
          status.onchange = () => {
            applyPermissionState(status.state);
          };
        })
        .catch(() => {
          // Permissions API may not support querying 'microphone' in some browsers (e.g. Safari)
        });
    }

    return () => {
      isCancelled = true;
      if (permissionStatus) {
        permissionStatus.onchange = null;
      }
    };
  }, []);

  // Strictly clear temporary recorded audio when switching cards or changing documents
  useEffect(() => {
    const currentDocId = document?.id ?? null;
    const docChanged = prevCompareDocIdRef.current !== currentDocId;
    prevCompareDocIdRef.current = currentDocId;

    if (docChanged) {
      abortActiveRecording();
      stopComparePlayback();
      clearRecordedCompareAudio();
      return;
    }

    const activeRecordingTarget = recordingSentenceIdRef.current || pendingRecordSentenceIdRef.current;
    if (activeRecordingTarget && activeRecordingTarget !== effectiveActiveCardId) {
      abortActiveRecording();
    }

    if (
      recordedCompareAudioRef.current &&
      recordedCompareAudioRef.current.sentenceId !== effectiveActiveCardId
    ) {
      stopComparePlayback();
      clearRecordedCompareAudio();
    }
  }, [
    effectiveActiveCardId,
    document?.id,
    abortActiveRecording,
    stopComparePlayback,
    clearRecordedCompareAudio,
  ]);

  // Cleanup all temporary streams, timers, audio elements, and object URLs on unmount
  useEffect(() => {
    isCompareUnmountedRef.current = false;
    return () => {
      isCompareUnmountedRef.current = true;
      abortActiveRecording();
      stopComparePlayback();
      clearRecordedCompareAudio();
    };
  }, [abortActiveRecording, stopComparePlayback, clearRecordedCompareAudio]);

  // Visual Focus Mode Lifecycle:
  // Non-active cards dim at 50% opacity when clicking 'English' or 'Mandarin' audio buttons.
  // Sibling card dimming persists uninterrupted through 'Pause' and 'Resume' actions,
  // clearing only when playback finishes or stops.
  useEffect(() => {
    if (!isPlayingAll && pauseCountdown === null && !ttsReadyLanguage && isVisualFocusActive) {
      setIsVisualFocusActive(false);
    }
  }, [isPlayingAll, pauseCountdown, ttsReadyLanguage, isVisualFocusActive]);

  // Save last played sentence index to localStorage
  const saveLastPlayedIndex = (idx: number) => {
    if (!document?.id || idx < 0 || idx >= displaySentences.length) return;
    setLastPlayedIdx(idx);
    setActiveSentenceIdx(idx);
    if (displaySentences[idx]) {
      setFocusedSentenceCardId(displaySentences[idx].id);
    }
    try {
      const sentence = displaySentences[idx];
      localStorage.setItem(
        `mandarin_last_sentence_${document.id}`,
        JSON.stringify({
          sentenceId: sentence?.id,
          index: idx,
          timestamp: Date.now(),
        })
      );
    } catch (e) {
      console.error("Failed to save last played sentence index", e);
    }
  };

  /**
   * Universal sentence index resolver that synchronizes any Practice Mode card representation
   * (sentence.id, "sentence-card-[id]", card badge "#104", numeric index "104", practice-[id]-... question ID,
   * or sentence text) with the exact index in displaySentences.
   */
  const findSentenceIndex = useCallback(
    (target: string | number | null | undefined): number => {
      if (target === null || target === undefined) return -1;
      const targetStr = String(target).trim();
      if (!targetStr) return -1;

      const cleanId = targetStr.replace(/^sentence-card-/, "").replace(/^#/, "");

      // 1. Direct match on sentence.id
      let idx = displaySentences.findIndex(
        (s) =>
          s.id === targetStr ||
          s.id === cleanId ||
          `sentence-card-${s.id}` === targetStr
      );
      if (idx !== -1) return idx;

      // 2. Match by importNumber / importIndex (#104, 104, etc.)
      idx = displaySentences.findIndex((s, sIdx) => {
        const importNum = getSentenceImportIndex(s, sIdx);
        return (
          String(importNum) === cleanId ||
          `#${importNum}` === targetStr ||
          String(s.import_index) === cleanId ||
          String(s.importIndex) === cleanId ||
          String(s.index !== undefined ? s.index + 1 : "") === cleanId
        );
      });
      if (idx !== -1) return idx;

      // 3. Match if target is a practice question ID (e.g. practice-[sentId]-...)
      if (cleanId.startsWith("practice-")) {
        idx = displaySentences.findIndex((s) => cleanId.includes(s.id));
        if (idx !== -1) return idx;
      }

      // 4. Match by sentence text if targetStr contains Chinese characters
      if (/[\u4e00-\u9fa5]/.test(targetStr)) {
        idx = displaySentences.findIndex(
          (s) =>
            s.text.trim() === targetStr ||
            s.text.includes(targetStr) ||
            targetStr.includes(s.text.trim())
        );
        if (idx !== -1) return idx;
      }

      // 5. Match by stored sentence text if available
      try {
        const savedText = localStorage.getItem("mandarin_active_card_text");
        if (savedText) {
          idx = displaySentences.findIndex((s) => s.text.trim() === savedText.trim());
          if (idx !== -1) return idx;
        }
      } catch {}

      // 6. Match by stored import number badge if available
      try {
        const savedNum = localStorage.getItem("mandarin_active_card_import_num");
        if (savedNum) {
          idx = displaySentences.findIndex((s, sIdx) => {
            const importNum = getSentenceImportIndex(s, sIdx);
            return String(importNum) === savedNum || `#${importNum}` === savedNum;
          });
          if (idx !== -1) return idx;
        }
      } catch {}

      return -1;
    },
    [displaySentences]
  );

  // Restore last played sentence index for current document, ensuring exactly one card is active and focused
  useEffect(() => {
    if (!document?.id || displaySentences.length === 0) {
      setLastPlayedIdx(null);
      setActiveSentenceIdx(null);
      setFocusedSentenceCardId(null);
      return;
    }

    // Check if there is an active card target pending (from Practice Mode, navigation, or storage)
    const pendingTargetId =
      activeCardId ||
      targetScrollSentenceId ||
      (() => {
        try {
          return (
            localStorage.getItem("mandarin_active_card_id") ||
            localStorage.getItem("mandarin_last_active_sentence_id") ||
            localStorage.getItem("mandarin_active_card_badge") ||
            null
          );
        } catch {
          return null;
        }
      })();

    if (pendingTargetId) {
      const pendingIdx = findSentenceIndex(pendingTargetId);
      if (pendingIdx !== -1) {
        setLastPlayedIdx(pendingIdx);
        setActiveSentenceIdx(pendingIdx);
        setFocusedSentenceCardId(displaySentences[pendingIdx].id);
        const timer = setTimeout(() => {
          const activeSentence = displaySentences[pendingIdx];
          if (activeSentence) {
            transferFocusToSentenceCard(activeSentence.id, { smoothScroll: true });
          }
        }, 150);
        return () => clearTimeout(timer);
      }
    }

    try {
      const raw = localStorage.getItem(`mandarin_last_sentence_${document.id}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          let foundIdx = -1;
          if (parsed.sentenceId) {
            foundIdx = displaySentences.findIndex((s) => s.id === parsed.sentenceId);
          }
          const existsInDoc =
            parsed.sentenceId && document.sentences?.some((s) => s.id === parsed.sentenceId);
          if (foundIdx === -1 && !existsInDoc && typeof parsed.index === "number") {
            foundIdx = parsed.index;
          }
          if (foundIdx >= 0 && foundIdx < displaySentences.length) {
            setLastPlayedIdx(foundIdx);
            setActiveSentenceIdx(foundIdx);
            setFocusedSentenceCardId(displaySentences[foundIdx].id);

            const timer = setTimeout(() => {
              const activeSentence = displaySentences[foundIdx];
              if (activeSentence) {
                transferFocusToSentenceCard(activeSentence.id, { smoothScroll: true });
              }
            }, 300);

            return () => clearTimeout(timer);
          }
        }
      }
    } catch (e) {
      console.error("Failed to load last played sentence index", e);
    }
    // If no prior index in localStorage, initialize to sentence 0 so exactly one card is active & focused
    if (displaySentences.length > 0) {
      setLastPlayedIdx(0);
      setActiveSentenceIdx(0);
      setFocusedSentenceCardId(displaySentences[0].id);
    } else {
      setLastPlayedIdx(null);
      setActiveSentenceIdx(null);
      setFocusedSentenceCardId(null);
    }
  }, [document?.id, displaySentences]);

  // Helper to find next playable (unmuted) sentence index
  const findNextUnmutedIdx = useCallback(
    (fromIdx: number): number => {
      for (let i = Math.max(0, fromIdx); i < displaySentences.length; i++) {
        if (!displaySentences[i]?.isMuted) {
          return i;
        }
      }
      return -1;
    },
    [displaySentences]
  );

  // Lock to avoid competing scroll commands while smoothly centering active card
  const isCenteringRef = useRef<boolean>(false);
  const centeringTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  /**
   * Ensures the sentence card DOM element is fully rendered and visible in the viewport,
   * then enforces a 1-second delay prior to initiating text-to-speech (TTS) audio playback.
   */
  const ensureSentenceCardVisible = (
    sentenceId: string,
    smooth: boolean = true
  ): Promise<boolean> => {
    return new Promise((resolve) => {
      // Step 1: Wait two animation frames for React component state to commit and DOM elements to paint
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          const el = window.document.getElementById(`sentence-card-${sentenceId}`);
          const postRenderDelay = 1000; // Enforce 1-second delay after card finishes rendering

          if (!el) {
            // If the element is not mounted in standard list view (e.g. Focus mode), wait the 1-second delay
            setTimeout(() => resolve(true), postRenderDelay);
            return;
          }

          // Ensure DOM focus is transferred to the card container
          el.focus({ preventScroll: true });

          const navbarEl = window.document.getElementById("app-navbar");
          const toolbarEl = window.document.getElementById("reader-toolbar");

          const navHeight = navbarEl
            ? navbarEl.getBoundingClientRect().height
            : window.innerWidth < 640
            ? 56
            : 64;
          const toolHeight = toolbarEl ? toolbarEl.getBoundingClientRect().height : 56;
          const topObstacleHeight = navHeight + toolHeight;
          const totalHeaderOffset = topObstacleHeight + 16;

          const rect = el.getBoundingClientRect();
          const viewportHeight =
            window.innerHeight || (typeof window !== "undefined" && window.document?.documentElement?.clientHeight) || 800;
          const viewportWidth =
            window.innerWidth || (typeof window !== "undefined" && window.document?.documentElement?.clientWidth) || 1024;

          // Vertical centering within visible viewport space below sticky headers
          const availableHeight = Math.max(0, viewportHeight - topObstacleHeight);
          let targetTopInViewport = topObstacleHeight + (availableHeight - rect.height) / 2;
          if (rect.height >= availableHeight || targetTopInViewport < topObstacleHeight + 12) {
            targetTopInViewport = topObstacleHeight + 12;
          }

          // Horizontal centering within viewport
          const targetLeftInViewport = (viewportWidth - rect.width) / 2;
          const deltaY = rect.top - targetTopInViewport;
          const deltaX = rect.left - targetLeftInViewport;

          const targetY = Math.max(0, Math.round(window.scrollY + deltaY));
          const targetX = Math.max(0, Math.round(window.scrollX + deltaX));

          // Check if already nicely centered or an explicit user-initiated center animation is in progress
          const isNicelyPositioned = Math.abs(deltaY) < 30 && Math.abs(deltaX) < 30;

          if (isNicelyPositioned || isCenteringRef.current) {
            // Already centered or active centering animation is handling it; enforce the 1-second delay
            setTimeout(() => resolve(true), postRenderDelay);
          } else {
            // Smoothly scroll the card into center view both vertically and horizontally
            window.scrollTo({
              left: targetX,
              top: targetY,
              behavior: smooth ? "smooth" : "auto",
            });
            // Allow smooth scroll to settle, then enforce the 1-second delay
            const scrollSettleTime = smooth ? 280 : 80;
            setTimeout(() => {
              setTimeout(() => resolve(true), postRenderDelay);
            }, scrollSettleTime);
          }
        });
      });
    });
  };

  // Auto-scroll active sentence into view at top of screen when reading document out loud
  useEffect(() => {
    if (activeSentenceIdx !== null && isPlayingAll) {
      const activeSentence = displaySentences[activeSentenceIdx];
      if (activeSentence) {
        ensureSentenceCardVisible(activeSentence.id, true);
      }
    }
  }, [activeSentenceIdx, isPlayingAll, displaySentences]);

  /**
   * Smoothly scrolls the sentence card into full center view if it is partially obscured
   * by the sticky navbar/toolbar at top or cut off at the bottom of the viewport.
   */
  const scrollCardIntoViewIfObscured = (
    cardEl: HTMLElement,
    smooth: boolean = true
  ) => {
    if (!cardEl || typeof window === "undefined") return;
    if (isCenteringRef.current) return;

    const navbarEl = window.document.getElementById("app-navbar");
    const toolbarEl = window.document.getElementById("reader-toolbar");

    const navHeight = navbarEl
      ? navbarEl.getBoundingClientRect().height
      : window.innerWidth < 640
      ? 56
      : 64;
    const toolHeight = toolbarEl
      ? toolbarEl.getBoundingClientRect().height
      : 56;

    // Header safe offset with comfortable 16px reading clearance
    const topObstacleHeight = navHeight + toolHeight;
    const totalHeaderOffset = topObstacleHeight + 16;
    const viewportHeight =
      window.innerHeight ||
      window.document?.documentElement?.clientHeight ||
      800;
    const viewportWidth =
      window.innerWidth ||
      window.document?.documentElement?.clientWidth ||
      1024;

    const rect = cardEl.getBoundingClientRect();

    // Check if card is partially obscured:
    // 1. Top obscured by sticky navbar / toolbar
    // 2. Bottom obscured past viewport bottom
    const isTopObscured = rect.top < totalHeaderOffset;
    const isBottomObscured = rect.bottom > viewportHeight - 16;
    const isPartiallyObscured = isTopObscured || isBottomObscured;

    if (isPartiallyObscured) {
      const availableHeight = Math.max(0, viewportHeight - topObstacleHeight);
      let targetTopInViewport = topObstacleHeight + (availableHeight - rect.height) / 2;
      if (rect.height >= availableHeight || targetTopInViewport < topObstacleHeight + 12) {
        targetTopInViewport = topObstacleHeight + 12;
      }
      const deltaY = rect.top - targetTopInViewport;
      const targetY = Math.max(0, Math.round(window.scrollY + deltaY));

      const targetLeftInViewport = (viewportWidth - rect.width) / 2;
      const deltaX = rect.left - targetLeftInViewport;
      const targetX = Math.max(0, Math.round(window.scrollX + deltaX));

      window.scrollTo({
        left: targetX,
        top: targetY,
        behavior: smooth ? "smooth" : "auto",
      });
    }
  };

  /**
   * Smoothly centers the active sentence card both vertically and horizontally on screen,
   * applicable in both Compacted and Non-Compacted (Standard) modes.
   */
  const smoothlyCenterActiveSentenceCard = useCallback(
    (targetSentenceId?: string, targetIndex?: number, behavior: ScrollBehavior = "smooth") => {
      if (typeof window === "undefined" || !displaySentences || displaySentences.length === 0) return;

      // 1. Resolve target sentence index
      let resolvedIdx = -1;
      if (typeof targetIndex === "number" && targetIndex >= 0 && targetIndex < displaySentences.length) {
        resolvedIdx = targetIndex;
      } else if (targetSentenceId) {
        resolvedIdx = displaySentences.findIndex((s) => s.id === targetSentenceId);
      }

      if (resolvedIdx === -1) {
        if (activeSentenceIdx !== null && activeSentenceIdx >= 0 && activeSentenceIdx < displaySentences.length) {
          resolvedIdx = activeSentenceIdx;
        } else if (focusedSentenceCardId) {
          resolvedIdx = displaySentences.findIndex((s) => s.id === focusedSentenceCardId);
        } else if (lastPlayedIdx !== null && lastPlayedIdx >= 0 && lastPlayedIdx < displaySentences.length) {
          resolvedIdx = lastPlayedIdx;
        } else {
          const firstUnmuted = findNextUnmutedIdx(0);
          resolvedIdx = firstUnmuted !== -1 ? firstUnmuted : 0;
        }
      }

      if (resolvedIdx < 0 || resolvedIdx >= displaySentences.length) {
        resolvedIdx = 0;
      }

      // If resolved sentence is muted and not explicitly targeted, seek next playable unmuted sentence
      if (typeof targetIndex !== "number" && !targetSentenceId && displaySentences[resolvedIdx]?.isMuted) {
        const nextUnmuted = findNextUnmutedIdx(resolvedIdx);
        if (nextUnmuted !== -1) {
          resolvedIdx = nextUnmuted;
        }
      }

      const sentence = displaySentences[resolvedIdx];
      if (!sentence) return;

      setActiveSentenceIdx(resolvedIdx);
      setFocusedSentenceCardId(sentence.id);
      setLastPlayedIdx(resolvedIdx);

      const cleanId = sentence.id.replace(/^sentence-card-/, "").replace(/^#/, "");
      const cardDomId = `sentence-card-${cleanId}`;
      const importNum = getSentenceImportIndex(sentence, resolvedIdx);

      // Lock centering flag for 600ms to prevent competing scroll listeners or handlers from interrupting animation
      if (centeringTimeoutRef.current) {
        clearTimeout(centeringTimeoutRef.current);
        centeringTimeoutRef.current = null;
      }
      isCenteringRef.current = true;
      centeringTimeoutRef.current = setTimeout(() => {
        isCenteringRef.current = false;
        centeringTimeoutRef.current = null;
      }, 600);

      const executeCenterScroll = (attempts: number = 0) => {
        const el =
          window.document.getElementById(cardDomId) ||
          window.document.getElementById(`sentence-card-${sentence.id}`) ||
          window.document.getElementById(sentence.id) ||
          (window.document.querySelector(`[data-sentence-id="${sentence.id}"]`) as HTMLElement | null) ||
          (importNum !== null
            ? (window.document.querySelector(`[data-import-index="${importNum}"]`) as HTMLElement | null)
            : null);

        if (!el) {
          if (attempts < 12) {
            requestAnimationFrame(() => executeCenterScroll(attempts + 1));
          }
          return;
        }

        // Give DOM focus to the card container for keyboard & accessibility
        try {
          el.focus({ preventScroll: true });
        } catch {}

        // Calculate sticky navbar and toolbar heights
        const navbarEl = window.document.getElementById("app-navbar");
        const toolbarEl = window.document.getElementById("reader-toolbar");

        const navHeight = navbarEl
          ? navbarEl.getBoundingClientRect().height
          : window.innerWidth < 640
          ? 56
          : 64;
        const toolHeight = toolbarEl ? toolbarEl.getBoundingClientRect().height : 56;
        const topObstacleHeight = navHeight + toolHeight;

        const viewportHeight =
          window.innerHeight || window.document.documentElement.clientHeight || 800;
        const viewportWidth =
          window.innerWidth || window.document.documentElement.clientWidth || 1024;

        const rect = el.getBoundingClientRect();

        // Vertical centering: center the card within the visible space below the sticky toolbar
        const availableHeight = Math.max(0, viewportHeight - topObstacleHeight);
        let targetTopInViewport = topObstacleHeight + (availableHeight - rect.height) / 2;

        // Prevent top of card from being hidden under sticky headers if card is taller than visible area
        if (rect.height >= availableHeight || targetTopInViewport < topObstacleHeight + 12) {
          targetTopInViewport = topObstacleHeight + 12;
        }

        const deltaY = rect.top - targetTopInViewport;
        const targetScrollY = Math.max(0, Math.round(window.scrollY + deltaY));

        // Horizontal centering: center the card horizontally across the screen width
        const targetLeftInViewport = (viewportWidth - rect.width) / 2;
        const deltaX = rect.left - targetLeftInViewport;
        const targetScrollX = Math.max(0, Math.round(window.scrollX + deltaX));

        window.scrollTo({
          left: targetScrollX,
          top: targetScrollY,
          behavior,
        });
      };

      executeCenterScroll();
    },
    [displaySentences, activeSentenceIdx, focusedSentenceCardId, lastPlayedIdx, findNextUnmutedIdx]
  );

  /**
   * Programmatically transfers active DOM focus to the parent Sentence Card container,
   * keeping sentence card focus and active state synchronized 1:1, aligns screen-reader focus,
   * and smoothly scrolls it into full view if partially obscured.
   */
  const transferFocusToSentenceCard = (
    sentenceId: string,
    options: { smoothScroll?: boolean } = { smoothScroll: true }
  ) => {
    setFocusedSentenceCardId(sentenceId);
    const sIdx = displaySentences.findIndex((s) => s.id === sentenceId);
    if (sIdx !== -1) {
      setActiveSentenceIdx(sIdx);
      setLastPlayedIdx(sIdx);
      try {
        const sentence = displaySentences[sIdx];
        if (document?.id && sentence) {
          localStorage.setItem(
            `mandarin_last_sentence_${document.id}`,
            JSON.stringify({
              sentenceId: sentence.id,
              index: sIdx,
              timestamp: Date.now(),
            })
          );
        }
      } catch (e) {
        console.error("Failed to save last played sentence index", e);
      }
    }

    const performFocusTransfer = () => {
      const cardEl = window.document.getElementById(`sentence-card-${sentenceId}`);
      if (!cardEl) return;

      // Transfer active DOM focus to parent card container
      cardEl.focus({ preventScroll: true });

      // Update screen-reader announcement
      if (sIdx !== -1 && displaySentences[sIdx]) {
        const sentence = displaySentences[sIdx];
        const importNumber = getSentenceImportIndex(sentence, sIdx);
        setSrAnnouncement(`Sentence ${importNumber} focused: ${sentence.text}`);
      }

      // Smoothly scroll into full view if partially obscured and not currently actively centering
      if (options.smoothScroll !== false && !isCenteringRef.current) {
        scrollCardIntoViewIfObscured(cardEl, true);
      }
    };

    // Immediate attempt
    performFocusTransfer();

    // Scheduled attempts to ensure active focus transfer settles after browser default button-click handling
    requestAnimationFrame(() => {
      performFocusTransfer();
    });
    setTimeout(() => {
      performFocusTransfer();
    }, 0);
  };

  // Play Native Mandarin audio followed immediately by the user's temporary recorded audio
  const playSideBySideComparison = useCallback(
    (sentence: Sentence, userAudioUrl: string) => {
      if (!sentence || !userAudioUrl) return;

      clearPauseTimers();
      setPauseCountdown(null);
      setIsPlayingAll(false);
      isPlayingAllRef.current = false;
      setIsPlayingBilingual(false);
      isPlayingBilingualRef.current = false;
      setIsPaused(false);
      setIsFocusPlaying(false);
      setActiveSpeakingLanguage(null);

      if (mp3AudioRef.current && !mp3AudioRef.current.paused) {
        mp3AudioRef.current.pause();
        setIsMp3Playing(false);
        setMp3PlaybackStatus("paused");
      }

      stopComparePlayback(true);
      const token = ++comparePlaybackTokenRef.current;

      const startUserPlayback = () => {
        if (comparePlaybackTokenRef.current !== token || isCompareUnmountedRef.current) return;
        compareDelayTimerRef.current = setTimeout(() => {
          if (comparePlaybackTokenRef.current !== token || isCompareUnmountedRef.current) return;
          setComparePhase({ sentenceId: sentence.id, step: "user" });

          const audio = new Audio(userAudioUrl);
          compareAudioRef.current = audio;

          const finishCompare = () => {
            if (comparePlaybackTokenRef.current === token) {
              compareAudioRef.current = null;
              setComparePhase(null);
            }
          };

          audio.onended = finishCompare;
          audio.onerror = finishCompare;
          audio.play().catch(finishCompare);
        }, 250);
      };

      setComparePhase({ sentenceId: sentence.id, step: "native" });
      ttsEngine.speak(sentence.text, {
        rate: settings.rate,
        pitch: settings.pitch,
        preservePitch: settings.preservePitch ?? true,
        gender: settings.mandarinGender ?? "auto",
        voiceName: settings.voiceName,
        onStart: () => {
          if (comparePlaybackTokenRef.current === token) {
            setComparePhase({ sentenceId: sentence.id, step: "native" });
          }
        },
        onEnd: startUserPlayback,
        onError: startUserPlayback,
      });
    },
    [
      clearPauseTimers,
      settings.rate,
      settings.pitch,
      settings.preservePitch,
      settings.mandarinGender,
      settings.voiceName,
      stopComparePlayback,
    ]
  );

  // Toggle Side-by-Side Voice Recording ("Record & Compare") for a sentence card
  const handleToggleRecordCompare = useCallback(
    async (sentence: Sentence) => {
      if (!sentence || sentence.isMuted || micAvailability !== "ready" || isPreparingRecording) {
        return;
      }

      // If currently recording this card, stop recording & immediately play Native -> Your Voice
      if (recordingSentenceIdRef.current === sentence.id) {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
          abortRecordingRef.current = false;
          try {
            mediaRecorderRef.current.stop();
          } catch {
            abortActiveRecording();
          }
        } else {
          abortActiveRecording();
        }
        return;
      }

      // Stop any active audio playback or prior recording before starting a fresh take
      clearPauseTimers();
      setPauseCountdown(null);
      setIsPlayingAll(false);
      isPlayingAllRef.current = false;
      setIsPlayingBilingual(false);
      isPlayingBilingualRef.current = false;
      setIsPaused(false);
      setIsFocusPlaying(false);
      setActiveSpeakingLanguage(null);

      if (mp3AudioRef.current && !mp3AudioRef.current.paused) {
        mp3AudioRef.current.pause();
        setIsMp3Playing(false);
        setMp3PlaybackStatus("paused");
      }

      if (recordingSentenceIdRef.current) {
        abortActiveRecording();
      }
      stopComparePlayback(true);
      clearRecordedCompareAudio();

      pendingRecordSentenceIdRef.current = sentence.id;
      setIsPreparingRecording(true);

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });

        // If unmounted or user switched cards while waiting for mic stream, release tracks immediately
        if (
          isCompareUnmountedRef.current ||
          pendingRecordSentenceIdRef.current !== sentence.id ||
          (effectiveActiveCardIdRef.current && effectiveActiveCardIdRef.current !== sentence.id)
        ) {
          stream.getTracks().forEach((track) => track.stop());
          setIsPreparingRecording(false);
          if (pendingRecordSentenceIdRef.current === sentence.id) {
            pendingRecordSentenceIdRef.current = null;
          }
          return;
        }

        setMicAvailability("ready");
        setMicDisabledReason(null);
        mediaStreamRef.current = stream;

        const mimeType = getSupportedRecordMimeType();
        const recorder = mimeType
          ? new MediaRecorder(stream, { mimeType })
          : new MediaRecorder(stream);

        mediaRecorderRef.current = recorder;
        audioChunksRef.current = [];
        abortRecordingRef.current = false;
        recordingSentenceIdRef.current = sentence.id;
        pendingRecordSentenceIdRef.current = null;

        setIsPreparingRecording(false);
        setRecordingSentenceId(sentence.id);
        setRecordingElapsedSec(0);

        if (recordingTimerRef.current) {
          clearInterval(recordingTimerRef.current);
        }
        const startedAt = Date.now();
        recordingTimerRef.current = setInterval(() => {
          const elapsed = Math.floor((Date.now() - startedAt) / 1000);
          setRecordingElapsedSec(elapsed);
          // Safety cap at 30 seconds so an open mic doesn't run indefinitely
          if (elapsed >= 30 && mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
            abortRecordingRef.current = false;
            try {
              mediaRecorderRef.current.stop();
            } catch {
              abortActiveRecording();
            }
          }
        }, 250);

        recorder.ondataavailable = (event: BlobEvent) => {
          if (event.data && event.data.size > 0) {
            audioChunksRef.current.push(event.data);
          }
        };

        recorder.onstop = () => {
          if (recordingTimerRef.current) {
            clearInterval(recordingTimerRef.current);
            recordingTimerRef.current = null;
          }

          if (mediaStreamRef.current) {
            try {
              mediaStreamRef.current.getTracks().forEach((track) => track.stop());
            } catch {
              // Ignore track stop errors
            }
            mediaStreamRef.current = null;
          }

          mediaRecorderRef.current = null;
          recordingSentenceIdRef.current = null;
          setRecordingSentenceId(null);
          setRecordingElapsedSec(0);

          const chunks = audioChunksRef.current;
          audioChunksRef.current = [];

          if (
            abortRecordingRef.current ||
            isCompareUnmountedRef.current ||
            (effectiveActiveCardIdRef.current && effectiveActiveCardIdRef.current !== sentence.id)
          ) {
            return;
          }

          const finalMimeType = recorder.mimeType || mimeType || "audio/webm";
          const blob = new Blob(chunks, { type: finalMimeType });
          if (blob.size === 0) {
            window.dispatchEvent(
              new CustomEvent("app_toast_notification", {
                detail: "No audio captured. Please try speaking closer to the microphone.",
              })
            );
            return;
          }

          const objectUrl = URL.createObjectURL(blob);
          if (recordedCompareAudioRef.current?.url) {
            try {
              URL.revokeObjectURL(recordedCompareAudioRef.current.url);
            } catch {
              // Ignore revoke errors
            }
          }

          const nextRecorded = {
            sentenceId: sentence.id,
            url: objectUrl,
            mimeType: finalMimeType,
          };
          recordedCompareAudioRef.current = nextRecorded;
          setRecordedCompareAudio(nextRecorded);

          // Immediately play native Mandarin audio followed by the user's recorded voice
          playSideBySideComparison(sentence, objectUrl);
        };

        recorder.onerror = () => {
          abortActiveRecording();
          window.dispatchEvent(
            new CustomEvent("app_toast_notification", {
              detail: "Recording error occurred. Please try again.",
            })
          );
        };

        recorder.start(100);
      } catch (err: any) {
        pendingRecordSentenceIdRef.current = null;
        recordingSentenceIdRef.current = null;
        setRecordingSentenceId(null);
        setIsPreparingRecording(false);

        const errName = err?.name || "";
        if (
          errName === "NotAllowedError" ||
          errName === "PermissionDeniedError" ||
          errName === "SecurityError"
        ) {
          const msg =
            "Microphone permission denied. Allow microphone access in your browser settings to use Record & Compare.";
          setMicAvailability("denied");
          setMicDisabledReason(msg);
          window.dispatchEvent(new CustomEvent("app_toast_notification", { detail: msg }));
        } else if (errName === "NotFoundError" || errName === "DevicesNotFoundError") {
          const msg = "No microphone detected on this device.";
          setMicAvailability("no_device");
          setMicDisabledReason(msg);
          window.dispatchEvent(new CustomEvent("app_toast_notification", { detail: msg }));
        } else if (errName === "NotSupportedError") {
          const msg = "Voice recording is not supported in this browser.";
          setMicAvailability("unsupported");
          setMicDisabledReason(msg);
          window.dispatchEvent(new CustomEvent("app_toast_notification", { detail: msg }));
        } else {
          window.dispatchEvent(
            new CustomEvent("app_toast_notification", {
              detail: "Unable to access microphone. Please check if another app is using it.",
            })
          );
        }
      }
    },
    [
      micAvailability,
      isPreparingRecording,
      abortActiveRecording,
      clearPauseTimers,
      stopComparePlayback,
      clearRecordedCompareAudio,
      playSideBySideComparison,
    ]
  );

  /**
   * Scrolls the list directly to the specified sentence item ID.
   * Runs multiple retry passes across requestAnimationFrames and setTimeout ticks
   * to guarantee that once the view mounts or navigates back from Practice Mode,
   * the card container element is located, focused, and smoothly scrolled into view
   * beneath the sticky navbar and toolbar.
   */
  const scrollToItem = useCallback(
    (
      itemId: string,
      options: { behavior?: ScrollBehavior; block?: ScrollLogicalPosition; focus?: boolean } = {}
    ) => {
      if (!itemId) return;
      const { behavior = "smooth", block = "start", focus = true } = options;

      const targetIdx = findSentenceIndex(itemId);
      const targetSentence = targetIdx !== -1 ? displaySentences[targetIdx] : null;

      if (targetIdx !== -1 && targetSentence) {
        setActiveSentenceIdx(targetIdx);
        setLastPlayedIdx(targetIdx);
        setFocusedSentenceCardId(targetSentence.id);
        try {
          if (document?.id) {
            localStorage.setItem(
              `mandarin_last_sentence_${document.id}`,
              JSON.stringify({
                sentenceId: targetSentence.id,
                index: targetIdx,
                timestamp: Date.now(),
              })
            );
          }
        } catch {}
      }

      const cleanId = itemId.replace(/^sentence-card-/, "").replace(/^#/, "");
      const resolvedSentenceId = targetSentence ? targetSentence.id : cleanId;
      const domId = `sentence-card-${resolvedSentenceId}`;
      const importNum = targetSentence ? getSentenceImportIndex(targetSentence, targetIdx) : null;

      let attempts = 0;
      const maxAttempts = 20;

      const performScroll = (): boolean => {
        attempts++;
        const el =
          window.document.getElementById(domId) ||
          window.document.getElementById(`sentence-card-${itemId}`) ||
          window.document.getElementById(itemId) ||
          (importNum !== null
            ? (window.document.querySelector(`[data-import-index="${importNum}"]`) as HTMLElement | null)
            : null);
        if (!el) {
          if (attempts < maxAttempts) {
            requestAnimationFrame(performScroll);
          }
          return false;
        }

        if (focus) {
          el.focus({ preventScroll: true });
        }

        const navbarEl = window.document.getElementById("app-navbar");
        const toolbarEl = window.document.getElementById("reader-toolbar");
        const navHeight = navbarEl
          ? navbarEl.getBoundingClientRect().height
          : window.innerWidth < 640
          ? 56
          : 64;
        const toolHeight = toolbarEl ? toolbarEl.getBoundingClientRect().height : 56;
        const totalHeaderOffset = navHeight + toolHeight + 16;

        const rect = el.getBoundingClientRect();
        const targetY = Math.max(0, window.scrollY + rect.top - totalHeaderOffset);

        window.scrollTo({
          top: targetY,
          behavior,
        });

        // Also call element scrollIntoView for robust positioning
        try {
          el.scrollIntoView({
            behavior,
            block: block === "start" ? "nearest" : block,
          });
        } catch {}

        return true;
      };

      if (!performScroll()) {
        setTimeout(performScroll, 30);
        setTimeout(performScroll, 100);
        setTimeout(performScroll, 250);
        setTimeout(performScroll, 500);
      }
    },
    [displaySentences, document?.id, findSentenceIndex]
  );

  /**
   * Scrolls the list directly to the specified sentence index.
   */
  const scrollToIndex = useCallback(
    (
      index: number,
      options: { behavior?: ScrollBehavior; block?: ScrollLogicalPosition; focus?: boolean } = {}
    ) => {
      if (index < 0 || index >= displaySentences.length) return;
      const targetSentence = displaySentences[index];
      if (targetSentence) {
        scrollToItem(targetSentence.id, options);
      }
    },
    [displaySentences, scrollToItem]
  );

  // Ensure the list triggers a scrollToIndex or scrollToItem call once the view mounts or on activeCardId navigation
  useEffect(() => {
    const targetId =
      activeCardId ||
      targetScrollSentenceId ||
      (() => {
        try {
          return (
            localStorage.getItem("mandarin_active_card_id") ||
            localStorage.getItem("mandarin_last_active_sentence_id") ||
            localStorage.getItem("mandarin_active_card_badge") ||
            null
          );
        } catch {
          return null;
        }
      })();

    if (!targetId || displaySentences.length === 0) return;

    const foundIdx = findSentenceIndex(targetId);

    if (foundIdx !== -1) {
      scrollToIndex(foundIdx, { behavior: "smooth" });
    } else {
      scrollToItem(targetId, { behavior: "smooth" });
    }

    if (onClearActiveCardId) onClearActiveCardId();
    if (onClearTargetScrollSentenceId) onClearTargetScrollSentenceId();
    try {
      localStorage.removeItem("mandarin_active_card_id");
      localStorage.removeItem("mandarin_practice_last_sentence_id");
      localStorage.removeItem("mandarin_active_card_badge");
      localStorage.removeItem("mandarin_active_card_import_num");
      localStorage.removeItem("mandarin_active_card_text");
    } catch {}
  }, [
    activeCardId,
    targetScrollSentenceId,
    displaySentences,
    findSentenceIndex,
    scrollToIndex,
    scrollToItem,
    onClearActiveCardId,
    onClearTargetScrollSentenceId,
  ]);

  // Window event listener for scrolling to a specific sentence card (e.g. from Practice Mode or external action)
  useEffect(() => {
    const handleScrollToCardEvent = (e: any) => {
      const sentenceId =
        e.detail?.sentenceId ||
        e.detail?.activeCardId ||
        e.detail?.importNumber ||
        e.detail?.sentenceText;
      if (!sentenceId || displaySentences.length === 0) return;
      const sIdx = findSentenceIndex(sentenceId);
      if (sIdx !== -1) {
        scrollToIndex(sIdx, { behavior: "smooth" });
      } else {
        scrollToItem(sentenceId, { behavior: "smooth" });
      }
    };
    window.addEventListener("scroll_to_sentence_card", handleScrollToCardEvent);
    return () => {
      window.removeEventListener("scroll_to_sentence_card", handleScrollToCardEvent);
    };
  }, [displaySentences, findSentenceIndex, scrollToIndex, scrollToItem]);

  const startPauseBeforeNextSentence = (
    currentIdx: number,
    nextIdx: number,
    durationSec: number,
    isBilingual: boolean = false
  ) => {
    clearPauseTimers();
    nextSentenceIdxRef.current = nextIdx;
    
    // Explicitly maintain the current sentence card as active & visible on screen during the full pause duration
    setActiveSentenceIdx(currentIdx);
    setLastPlayedIdx(currentIdx);

    if (durationSec <= 0) {
      if (isBilingual || isPlayingBilingualRef.current) {
        handlePlayBilingual(nextIdx);
      } else {
        handlePlayAll(nextIdx);
      }
      return;
    }

    setPauseCountdown(durationSec);

    let remaining = durationSec;
    countdownIntervalRef.current = setInterval(() => {
      remaining -= 1;
      if (remaining >= 0) {
        setPauseCountdown(remaining);
      }
    }, 1000);

    pauseTimerRef.current = setTimeout(() => {
      clearPauseTimers();
      setPauseCountdown(null);
      if (isBilingual || isPlayingBilingualRef.current) {
        handlePlayBilingual(nextIdx);
      } else {
        handlePlayAll(nextIdx);
      }
    }, durationSec * 1000);
  };


  const skipPause = () => {
    if (nextSentenceIdxRef.current !== null) {
      const targetIdx = findNextUnmutedIdx(nextSentenceIdxRef.current);
      clearPauseTimers();
      setPauseCountdown(null);
      if (targetIdx === -1) {
        setIsPlayingAll(false);
        isPlayingAllRef.current = false;
        setIsPlayingBilingual(false);
        isPlayingBilingualRef.current = false;
        setActiveSentenceIdx(null);
        setActiveSpeakingLanguage(null);
        setIsVisualFocusActive(false);
        return;
      }
      if (isPlayingBilingualRef.current) {
        handlePlayBilingual(targetIdx);
      } else {
        handlePlayAll(targetIdx);
      }
    }
  };

  // Play single sentence with Mandarin repetition loop support
  const handlePlaySentence = async (idx: number) => {
    abortActiveRecording();
    stopComparePlayback(false);
    clearPauseTimers();
    setPauseCountdown(null);
    const sentence = displaySentences[idx];
    if (!sentence || sentence.isMuted) return;

    setTtsReadyLanguage(null);
    ttsReadyLanguageRef.current = null;
    setIsPlayingAll(false);
    isPlayingAllRef.current = false;
    setIsPlayingBilingual(false);
    isPlayingBilingualRef.current = false;
    setIsPaused(false);
    setActiveSentenceIdx(idx);
    setActiveSpeakingLanguage("zh");
    saveLastPlayedIndex(idx);
    transferFocusToSentenceCard(sentence.id, { smoothScroll: true });

    // Ensure the sentence card is fully rendered and visible, then wait the 1-second delay prior to TTS playback
    await ensureSentenceCardVisible(sentence.id, true);

    // If active sentence changed or playback was stopped during the 1-second delay, abort audio
    if (activeSentenceIdxRef.current !== idx) {
      return;
    }

    const playSingleMandarinWithRepeat = (currentRepeat: number) => {
      if (activeSentenceIdxRef.current !== idx) return;

      setActiveSpeakingLanguage("zh");
      setCurrentMandarinRepeat(currentRepeat);
      currentMandarinRepeatRef.current = currentRepeat;

      ttsEngine.speak(sentence.text, {
        rate: settings.rate,
        pitch: settings.pitch,
        preservePitch: settings.preservePitch ?? true,
        gender: settings.mandarinGender ?? "auto",
        voiceName: settings.voiceName,
        onStart: () => {
          setActiveSpeakingLanguage("zh");
        },
        onEnd: () => {
          if (activeSentenceIdxRef.current !== idx) return;

          const loopSetting = sentenceLoopCountRef.current;
          const shouldRepeat = typeof loopSetting === "number" && currentRepeat < loopSetting;

          if (shouldRepeat) {
            // Fixed 2-second delay applies exclusively to Mandarin audio repetitions
            mandarinRepeatTimerRef.current = setTimeout(() => {
              mandarinRepeatTimerRef.current = null;
              if (activeSentenceIdxRef.current !== idx) return;
              playSingleMandarinWithRepeat(currentRepeat + 1);
            }, 2000);
          } else {
            setActiveSentenceIdx(null);
            setActiveSpeakingLanguage(null);
            setCurrentMandarinRepeat(1);
            currentMandarinRepeatRef.current = 1;
          }
        },
        onError: () => {
          setActiveSentenceIdx(null);
          setActiveSpeakingLanguage(null);
          setCurrentMandarinRepeat(1);
          currentMandarinRepeatRef.current = 1;
        },
      });
    };

    playSingleMandarinWithRepeat(1);
  };

  // Prepare English or Mandarin TTS mode in a ready state without starting audio immediately
  const handlePrepareTtsMode = (language: "en" | "zh") => {
    if (language === "en" && !showAllTranslations) return;
    stopSleepPlaylistRef.current?.();
    abortActiveRecording();
    stopComparePlayback(false);
    ttsEngine.stop();
    clearPauseTimers();
    setPauseCountdown(null);

    const initialRate = settings.rate ?? 0.75;
    mandarinPlaybackRateRef.current = initialRate;
    setMandarinPlaybackRate(initialRate);

    setIsPlayingAll(false);
    isPlayingAllRef.current = false;
    setIsPaused(false);
    setActiveSpeakingLanguage(null);

    const isBilingualMode = language === "en";
    setIsPlayingBilingual(isBilingualMode);
    isPlayingBilingualRef.current = isBilingualMode;
    setTtsReadyLanguage(language);
    ttsReadyLanguageRef.current = language;
    setIsVisualFocusActive(true);

    if (onSetHideControls) {
      onSetHideControls(true);
    } else if (!isControlsHidden && onToggleHideControls) {
      onToggleHideControls();
    }

    const preferredStartIdx =
      lastPlayedIdx !== null && lastPlayedIdx < displaySentences.length
        ? lastPlayedIdx
        : 0;
    const unmutedStartIdx = findNextUnmutedIdx(preferredStartIdx);
    const targetIdx =
      unmutedStartIdx !== -1
        ? unmutedStartIdx
        : displaySentences.length > 0
        ? Math.min(preferredStartIdx, displaySentences.length - 1)
        : 0;

    const targetSentence = displaySentences[targetIdx];
    if (targetSentence) {
      setActiveSentenceIdx(targetIdx);
      setFocusedSentenceCardId(targetSentence.id);
      if (isBilingualMode) {
        setVisibleTranslations((prev) => ({ ...prev, [targetSentence.id]: true }));
      }
      smoothlyCenterActiveSentenceCard(targetSentence.id, targetIdx);
    }
  };

  // Start TTS playback once user explicitly clicks Play from ready state
  const handleStartReadyTtsPlayback = () => {
    const readyLang = ttsReadyLanguageRef.current;
    if (!readyLang) return;

    const targetIdx =
      effectiveActiveIdx >= 0 && effectiveActiveIdx < displaySentences.length
        ? effectiveActiveIdx
        : lastPlayedIdx !== null && lastPlayedIdx < displaySentences.length
        ? lastPlayedIdx
        : 0;

    setTtsReadyLanguage(null);
    ttsReadyLanguageRef.current = null;
    setIsVisualFocusActive(true);

    if (readyLang === "en") {
      handlePlayBilingual(targetIdx);
    } else {
      handlePlayAll(targetIdx);
    }
  };

  // Play All Sentences sequentially (Mandarin audio repetition loop with 2s delay + global inter-sentence delay)
  const handlePlayAll = async (startFromIdx: number = 0) => {
    stopSleepPlaylistRef.current?.();
    abortActiveRecording();
    stopComparePlayback(false);
    clearPauseTimers();
    setPauseCountdown(null);
    setTtsReadyLanguage(null);
    ttsReadyLanguageRef.current = null;

    const targetIdx = findNextUnmutedIdx(startFromIdx);
    if (targetIdx === -1) {
      setIsPlayingAll(false);
      isPlayingAllRef.current = false;
      setIsPlayingBilingual(false);
      isPlayingBilingualRef.current = false;
      setActiveSentenceIdx(null);
      setActiveSpeakingLanguage(null);
      return;
    }

    setIsPlayingAll(true);
    isPlayingAllRef.current = true;
    setIsPlayingBilingual(false);
    isPlayingBilingualRef.current = false;
    setIsPaused(false);
    setActiveSentenceIdx(targetIdx);
    setActiveSpeakingLanguage("zh");
    saveLastPlayedIndex(targetIdx);

    const sentence = displaySentences[targetIdx];
    if (!sentence || sentence.isMuted) return;

    transferFocusToSentenceCard(sentence.id, { smoothScroll: true });

    // Ensure the next sentence card is fully rendered and visible on screen, then wait the 1-second delay prior to TTS audio playback
    await ensureSentenceCardVisible(sentence.id, true);

    // Verify playback was not aborted during render/scroll settling and 1-second delay
    if (!isPlayingAllRef.current || activeSentenceIdxRef.current !== targetIdx) {
      return;
    }

    playSequentialMandarinWithRepeat(targetIdx, 1);
  };

  // Sequential Mandarin audio player supporting repetition loop (1x, 2x, 3x, ∞) with fixed 2-second delay
  const playSequentialMandarinWithRepeat = (cardIdx: number, currentRepeat: number) => {
    if (!isPlayingAllRef.current || activeSentenceIdxRef.current !== cardIdx) {
      return;
    }

    const sentence = displaySentences[cardIdx];
    if (!sentence || sentence.isMuted) return;

    setActiveSpeakingLanguage("zh");
    setCurrentMandarinRepeat(currentRepeat);
    currentMandarinRepeatRef.current = currentRepeat;

    ttsEngine.speak(sentence.text, {
      rate: mandarinPlaybackRateRef.current,
      pitch: settings.pitch,
      preservePitch: settings.preservePitch ?? true,
      gender: settings.mandarinGender ?? "auto",
      voiceName: settings.voiceName,
      onStart: () => {
        setActiveSpeakingLanguage("zh");
      },
      onEnd: () => {
        if (!isPlayingAllRef.current || activeSentenceIdxRef.current !== cardIdx) {
          return;
        }

        const loopSetting = sentenceLoopCountRef.current;
        const shouldRepeat = typeof loopSetting === "number" && currentRepeat < loopSetting;

        if (shouldRepeat) {
          // The repetition loop and a fixed 2-second delay apply exclusively to the Mandarin audio
          mandarinRepeatTimerRef.current = setTimeout(() => {
            mandarinRepeatTimerRef.current = null;
            if (!isPlayingAllRef.current || activeSentenceIdxRef.current !== cardIdx) {
              return;
            }
            if (currentRepeat >= sentenceLoopCountRef.current) {
              setActiveSpeakingLanguage(null);
              setCurrentMandarinRepeat(1);
              currentMandarinRepeatRef.current = 1;
              if (settings.autoAdvance) {
                const pauseSec = settings.sentencePauseDuration ?? 2;
                const nextIdx = findNextUnmutedIdx(cardIdx + 1);
                if (nextIdx !== -1) {
                  startPauseBeforeNextSentence(cardIdx, nextIdx, pauseSec, false);
                } else {
                  setIsPlayingAll(false);
                  isPlayingAllRef.current = false;
                  setIsPlayingBilingual(false);
                  isPlayingBilingualRef.current = false;
                  setActiveSentenceIdx(null);
                  setActiveSpeakingLanguage(null);
                  setIsVisualFocusActive(false);
                }
              } else {
                setIsPlayingAll(false);
                isPlayingAllRef.current = false;
                setIsPlayingBilingual(false);
                isPlayingBilingualRef.current = false;
                setActiveSentenceIdx(null);
                setActiveSpeakingLanguage(null);
                setIsVisualFocusActive(false);
              }
              return;
            }
            playSequentialMandarinWithRepeat(cardIdx, currentRepeat + 1);
          }, 2000);
        } else {
          // After completing all Mandarin repeats for a card, apply the global inter-sentence delay setting from Preferences & Settings
          setActiveSpeakingLanguage(null);
          setCurrentMandarinRepeat(1);
          currentMandarinRepeatRef.current = 1;

          if (settings.autoAdvance) {
            const pauseSec = settings.sentencePauseDuration ?? 2;
            const nextIdx = findNextUnmutedIdx(cardIdx + 1);
            if (nextIdx !== -1) {
              startPauseBeforeNextSentence(cardIdx, nextIdx, pauseSec, false);
            } else {
              setIsPlayingAll(false);
              isPlayingAllRef.current = false;
              setIsPlayingBilingual(false);
              isPlayingBilingualRef.current = false;
              setActiveSentenceIdx(null);
              setActiveSpeakingLanguage(null);
              setIsVisualFocusActive(false);
            }
          } else {
            setIsPlayingAll(false);
            isPlayingAllRef.current = false;
            setIsPlayingBilingual(false);
            isPlayingBilingualRef.current = false;
            setActiveSentenceIdx(null);
            setActiveSpeakingLanguage(null);
            setIsVisualFocusActive(false);
          }
        }
      },
      onError: () => {
        setIsPlayingAll(false);
        isPlayingAllRef.current = false;
        setIsPlayingBilingual(false);
        isPlayingBilingualRef.current = false;
        setActiveSentenceIdx(null);
        setActiveSpeakingLanguage(null);
        setIsVisualFocusActive(false);
        setCurrentMandarinRepeat(1);
        currentMandarinRepeatRef.current = 1;
      },
    });
  };

  // Play each sentence in English first, followed by Mandarin (Mandarin repetition loop with 2s delay + global inter-sentence delay)
  const handlePlayBilingual = async (startFromIdx: number = 0) => {
    stopSleepPlaylistRef.current?.();
    abortActiveRecording();
    stopComparePlayback(false);
    clearPauseTimers();
    setPauseCountdown(null);
    setTtsReadyLanguage(null);
    ttsReadyLanguageRef.current = null;

    const targetIdx = findNextUnmutedIdx(startFromIdx);
    if (targetIdx === -1) {
      setIsPlayingAll(false);
      isPlayingAllRef.current = false;
      setIsPlayingBilingual(false);
      isPlayingBilingualRef.current = false;
      setActiveSentenceIdx(null);
      setActiveSpeakingLanguage(null);
      return;
    }

    // Set synchronous playing flags immediately
    isPlayingBilingualRef.current = true;
    setIsPlayingAll(true);
    isPlayingAllRef.current = true;
    setIsPlayingBilingual(true);
    setIsPaused(false);
    setActiveSentenceIdx(targetIdx);
    setActiveSpeakingLanguage("en");
    saveLastPlayedIndex(targetIdx);

    const sentence = displaySentences[targetIdx];
    if (!sentence || sentence.isMuted) return;

    transferFocusToSentenceCard(sentence.id, { smoothScroll: true });

    // Always make English translation visible on the card
    setVisibleTranslations((prev) => ({ ...prev, [sentence.id]: true }));

    // Ensure the next sentence card is fully rendered and visible on screen, then wait the 1-second delay prior to TTS audio playback
    await ensureSentenceCardVisible(sentence.id, true);

    // If playback stopped during render/scroll and 1-second delay, do not speak
    if (!isPlayingBilingualRef.current || activeSentenceIdxRef.current !== targetIdx) {
      return;
    }

    const mandarinText = sentence.words && sentence.words.length > 0
      ? sentence.words.map((w) => w.char).join("")
      : sentence.text;

    // 1. Get or fetch English translation
    let englishText = translations[sentence.id] || translationService.getCached(mandarinText) || "";
    
    // Quick fallback from sentence word meanings
    const fallbackKeywords = sentence.words && sentence.words.length > 0
      ? sentence.words.map((w) => w.meaning).filter(Boolean).join(" ")
      : "";

    if (!englishText) {
      if (fallbackKeywords) {
        englishText = fallbackKeywords;
      }
      // Attempt fast translation with a 1.2s timeout to avoid any TTS delay
      try {
        const timeoutPromise = new Promise<string>((resolve) =>
          setTimeout(() => resolve(""), 1200)
        );
        const translated = await Promise.race([
          translationService.translate(mandarinText, fallbackKeywords),
          timeoutPromise,
        ]);
        if (translated) {
          englishText = translated;
          setTranslations((prev) => ({ ...prev, [sentence.id]: translated }));
        }
      } catch (err) {
        console.debug("Bilingual translation fallback:", err);
      }
    }

    // If playback stopped while translation was processing, do not speak
    if (!isPlayingBilingualRef.current || activeSentenceIdxRef.current !== targetIdx) {
      return;
    }

    const textToSpeakInEnglish = englishText || fallbackKeywords || sentence.text;

    // 2. Play English translation ONCE (English is played at 1.0x standard natural speed)
    ttsEngine.speakEnglish(textToSpeakInEnglish, {
      rate: 1.0, // Standard 1.0x natural speed for English speech audio
      pitch: settings.pitch,
      preservePitch: settings.preservePitch ?? true,
      gender: settings.englishGender ?? "auto",
      voiceName: settings.englishVoiceName,
      onStart: () => {
        setActiveSpeakingLanguage("en");
      },
      onEnd: () => {
        if (!isPlayingBilingualRef.current || activeSentenceIdxRef.current !== targetIdx) return;
        // 3. Short natural transition pause (350ms) before Mandarin playback
        bilingualDelayTimerRef.current = setTimeout(() => {
          if (!isPlayingBilingualRef.current || activeSentenceIdxRef.current !== targetIdx) return;
          playBilingualMandarinWithRepeat(targetIdx, 1);
        }, 350);
      },
      onError: () => {
        // Fallback directly to Mandarin if English speech synthesis fails
        if (!isPlayingBilingualRef.current || activeSentenceIdxRef.current !== targetIdx) return;
        playBilingualMandarinWithRepeat(targetIdx, 1);
      },
    });
  };

  // Bilingual Mandarin audio player supporting repetition loop (1x, 2x, 3x, ∞) with fixed 2-second delay
  const playBilingualMandarinWithRepeat = (cardIdx: number, currentRepeat: number) => {
    if (!isPlayingBilingualRef.current || activeSentenceIdxRef.current !== cardIdx) {
      return;
    }

    const sentence = displaySentences[cardIdx];
    if (!sentence || sentence.isMuted) return;

    setActiveSpeakingLanguage("zh");
    setCurrentMandarinRepeat(currentRepeat);
    currentMandarinRepeatRef.current = currentRepeat;

    ttsEngine.speak(sentence.text, {
      rate: mandarinPlaybackRateRef.current,
      pitch: settings.pitch,
      preservePitch: settings.preservePitch ?? true,
      gender: settings.mandarinGender ?? "auto",
      voiceName: settings.voiceName,
      onStart: () => {
        setActiveSpeakingLanguage("zh");
      },
      onEnd: () => {
        if (!isPlayingBilingualRef.current || activeSentenceIdxRef.current !== cardIdx) return;

        const loopSetting = sentenceLoopCountRef.current;
        const shouldRepeat = typeof loopSetting === "number" && currentRepeat < loopSetting;

        if (shouldRepeat) {
          // The repetition loop and a fixed 2-second delay apply exclusively to the Mandarin audio
          mandarinRepeatTimerRef.current = setTimeout(() => {
            mandarinRepeatTimerRef.current = null;
            if (!isPlayingBilingualRef.current || activeSentenceIdxRef.current !== cardIdx) return;
            if (currentRepeat >= sentenceLoopCountRef.current) {
              setActiveSpeakingLanguage(null);
              setCurrentMandarinRepeat(1);
              currentMandarinRepeatRef.current = 1;
              if (settings.autoAdvance) {
                const pauseSec = settings.sentencePauseDuration ?? 2;
                const nextIdx = findNextUnmutedIdx(cardIdx + 1);
                if (nextIdx !== -1) {
                  startPauseBeforeNextSentence(cardIdx, nextIdx, pauseSec, true);
                } else {
                  setIsPlayingAll(false);
                  isPlayingAllRef.current = false;
                  setIsPlayingBilingual(false);
                  isPlayingBilingualRef.current = false;
                  setActiveSentenceIdx(null);
                  setActiveSpeakingLanguage(null);
                  setIsVisualFocusActive(false);
                }
              } else {
                setIsPlayingAll(false);
                isPlayingAllRef.current = false;
                setIsPlayingBilingual(false);
                isPlayingBilingualRef.current = false;
                setActiveSentenceIdx(null);
                setActiveSpeakingLanguage(null);
                setIsVisualFocusActive(false);
              }
              return;
            }
            playBilingualMandarinWithRepeat(cardIdx, currentRepeat + 1);
          }, 2000);
        } else {
          // After completing all Mandarin repeats for a card, apply the global inter-sentence delay setting from Preferences & Settings
          setActiveSpeakingLanguage(null);
          setCurrentMandarinRepeat(1);
          currentMandarinRepeatRef.current = 1;

          if (settings.autoAdvance) {
            const pauseSec = settings.sentencePauseDuration ?? 2;
            const nextIdx = findNextUnmutedIdx(cardIdx + 1);
            if (nextIdx !== -1) {
              startPauseBeforeNextSentence(cardIdx, nextIdx, pauseSec, true);
            } else {
              setIsPlayingAll(false);
              isPlayingAllRef.current = false;
              setIsPlayingBilingual(false);
              isPlayingBilingualRef.current = false;
              setActiveSentenceIdx(null);
              setActiveSpeakingLanguage(null);
              setIsVisualFocusActive(false);
            }
          } else {
            setIsPlayingAll(false);
            isPlayingAllRef.current = false;
            setIsPlayingBilingual(false);
            isPlayingBilingualRef.current = false;
            setActiveSentenceIdx(null);
            setActiveSpeakingLanguage(null);
            setIsVisualFocusActive(false);
          }
        }
      },
      onError: () => {
        setIsPlayingAll(false);
        isPlayingAllRef.current = false;
        setIsPlayingBilingual(false);
        isPlayingBilingualRef.current = false;
        setActiveSentenceIdx(null);
        setActiveSpeakingLanguage(null);
        setIsVisualFocusActive(false);
        setCurrentMandarinRepeat(1);
        currentMandarinRepeatRef.current = 1;
      },
    });
  };

  const handleRestart = () => {
    abortActiveRecording();
    stopComparePlayback(false);
    clearPauseTimers();
    setPauseCountdown(null);
    setTtsReadyLanguage(null);
    ttsReadyLanguageRef.current = null;
    setIsPlayingAll(false);
    isPlayingAllRef.current = false;
    setIsPlayingBilingual(false);
    isPlayingBilingualRef.current = false;
    setIsPaused(false);
    setIsVisualFocusActive(false);
    ttsEngine.stop();
    if (document?.id) {
      try {
        localStorage.removeItem(`mandarin_last_sentence_${document.id}`);
      } catch (e) {
        console.error("Failed to clear saved reading state", e);
      }
    }
    const firstUnmutedIdx = findNextUnmutedIdx(0);
    const targetIdx = firstUnmutedIdx !== -1 ? firstUnmutedIdx : 0;

    setLastPlayedIdx(targetIdx);
    setActiveSentenceIdx(targetIdx);

    if (displaySentences.length > 0) {
      const targetSentence = displaySentences[targetIdx] || displaySentences[0];
      if (targetSentence) {
        ensureSentenceCardVisible(targetSentence.id, true);
      }
    }
  };

  const handlePauseResume = () => {
    if (pauseCountdown !== null) {
      if (isPaused) {
        setIsPaused(false);
        const remaining = pauseCountdown > 0 ? pauseCountdown : 1;
        const currentIdx = activeSentenceIdx ?? 0;
        const nextIdx = nextSentenceIdxRef.current ?? (currentIdx + 1);
        startPauseBeforeNextSentence(currentIdx, nextIdx, remaining, isPlayingBilingualRef.current);
      } else {
        clearPauseTimers();
        setIsPaused(true);
      }
      return;
    }

    if (ttsEngine.isSpeaking()) {
      if (ttsEngine.isPaused()) {
        ttsEngine.resume();
        setIsPaused(false);
      } else {
        ttsEngine.pause();
        setIsPaused(true);
      }
    }
  };

  const handleChangeMandarinPlaybackRate = (nextRate: number) => {
    if (!Number.isFinite(nextRate) || nextRate <= 0) return;
    mandarinPlaybackRateRef.current = nextRate;
    setMandarinPlaybackRate(nextRate);

    // Adjust only Mandarin audio; leave English audio strictly unchanged at 1.0x normal speed.
    if (
      isPlayingAllRef.current &&
      !isPaused &&
      pauseCountdown === null &&
      activeSpeakingLanguage === "zh" &&
      activeSentenceIdxRef.current !== null &&
      mandarinRepeatTimerRef.current === null &&
      ttsEngine.isSpeaking()
    ) {
      const cardIdx = activeSentenceIdxRef.current;
      const repeatNum = currentMandarinRepeatRef.current || 1;
      ttsEngine.stop();
      if (isPlayingBilingualRef.current) {
        playBilingualMandarinWithRepeat(cardIdx, repeatNum);
      } else {
        playSequentialMandarinWithRepeat(cardIdx, repeatNum);
      }
    }
  };

  const handleStop = () => {
    stopSleepPlaylistRef.current?.();
    abortActiveRecording();
    stopComparePlayback(false);
    ttsEngine.stop();
    clearPauseTimers();
    setTtsReadyLanguage(null);
    ttsReadyLanguageRef.current = null;
    setIsPlayingAll(false);
    setIsPlayingBilingual(false);
    isPlayingBilingualRef.current = false;
    setIsPaused(false);
    setActiveSentenceIdx(null);
    setActiveSpeakingLanguage(null);
    setPauseCountdown(null);
    setIsVisualFocusActive(false);
    if (mp3AudioRef.current && !mp3AudioRef.current.paused) {
      mp3AudioRef.current.pause();
      setIsMp3Playing(false);
      setMp3PlaybackStatus("paused");
    }
  };

  // Cycle through filter modes: all -> tested -> resume_later (if available) -> untested -> all
  const handleCycleTestedFilter = useCallback(() => {
    handleStop();
    setTestedFilterMode((prev) => {
      if (prev === "all") {
        if (currentDocTestedCount > 0) return "tested";
        if (currentDocResumeLaterCount > 0) return "resume_later";
        if (currentDocUntestedCount > 0) return "untested";
        return "all";
      }
      if (prev === "tested") {
        if (currentDocResumeLaterCount > 0) return "resume_later";
        if (currentDocUntestedCount > 0) return "untested";
        return "all";
      }
      if (prev === "resume_later") {
        if (currentDocUntestedCount > 0) return "untested";
        return "all";
      }
      return "all";
    });
  }, [currentDocTestedCount, currentDocResumeLaterCount, currentDocUntestedCount]);

  const handleOpenMp3Mode = () => {
    if (isPlayingAll || ttsReadyLanguageRef.current !== null || window.speechSynthesis.speaking) {
      handleStop();
    }
    setIsMp3ModeActive(true);
    setMp3Error(null);
    smoothlyCenterActiveSentenceCard();
  };

  const handleMp3Play = () => {
    if (!effectiveMp3Url) return;

    stopSleepPlaylistRef.current?.();
    abortActiveRecording();
    stopComparePlayback();
    if (isPlayingAll || window.speechSynthesis.speaking) {
      handleStop();
    }

    smoothlyCenterActiveSentenceCard();

    // Reset audio instance if previously errored or URL changed
    if (
      mp3AudioRef.current &&
      (mp3AudioRef.current.error ||
        (mp3AudioRef.current.src !== effectiveMp3Url &&
          !mp3AudioRef.current.src.endsWith(effectiveMp3Url)))
    ) {
      try {
        mp3AudioRef.current.pause();
        mp3AudioRef.current.src = "";
      } catch {}
      mp3AudioRef.current = null;
    }

    if (!mp3AudioRef.current) {
      const audio = new Audio();
      audio.preload = "auto";
      audio.defaultPlaybackRate = mp3PlaybackRateRef.current;
      audio.playbackRate = mp3PlaybackRateRef.current;
      try {
        (audio as any).preservesPitch = true;
        (audio as any).mozPreservesPitch = true;
        (audio as any).webkitPreservesPitch = true;
      } catch {}
      // Avoid crossOrigin="anonymous" to prevent spurious CORS rejections on audio streams
      audio.src = effectiveMp3Url;
      mp3AudioRef.current = audio;

      audio.onloadstart = () => {
        setIsMp3Loading(true);
        setMp3Error(null);
      };
      audio.oncanplay = () => {
        audio.defaultPlaybackRate = mp3PlaybackRateRef.current;
        audio.playbackRate = mp3PlaybackRateRef.current;
        setIsMp3Loading(false);
        setMp3Error(null);
      };
      audio.onplay = () => {
        audio.defaultPlaybackRate = mp3PlaybackRateRef.current;
        audio.playbackRate = mp3PlaybackRateRef.current;
        setIsMp3Playing(true);
        setMp3PlaybackStatus("playing");
        setIsMp3Loading(false);
        setMp3Error(null);
      };
      audio.onpause = () => {
        setIsMp3Playing(false);
        setMp3PlaybackStatus((prev) => (prev === "playing" ? "paused" : prev));
      };
      audio.onended = () => {
        setIsMp3Playing(false);
        mp3CurrentTimeRef.current = 0;
        setMp3CurrentTime(0);
        setMp3PlaybackStatus("stopped");
      };
      audio.ontimeupdate = () => {
        mp3CurrentTimeRef.current = audio.currentTime;
        setMp3CurrentTime(audio.currentTime);
        if (audio.currentTime > 0) {
          setMp3Error(null);
        }
      };
      audio.onseeked = () => {
        audio.playbackRate = mp3PlaybackRateRef.current;
        mp3CurrentTimeRef.current = audio.currentTime;
        setMp3CurrentTime(audio.currentTime);
      };
      audio.onloadedmetadata = () => {
        if (!isNaN(audio.duration) && audio.duration > 0) {
          setMp3Duration(audio.duration);
        }
        audio.defaultPlaybackRate = mp3PlaybackRateRef.current;
        audio.playbackRate = mp3PlaybackRateRef.current;
        if (mp3CurrentTimeRef.current > 0 && audio.currentTime < 0.05) {
          const clamped =
            !isNaN(audio.duration) && audio.duration > 0
              ? Math.min(mp3CurrentTimeRef.current, audio.duration)
              : mp3CurrentTimeRef.current;
          audio.currentTime = clamped;
        }
        setMp3Error(null);
      };
      audio.onerror = () => {
        // Disregard if audio src was cleared or empty
        if (!audio.src || audio.src === window.location.href || audio.src === "" || audio.src.endsWith("/")) {
          return;
        }

        // Disregard benign MEDIA_ERR_ABORTED (code 1)
        const err = audio.error;
        if (err && err.code === 1) {
          return;
        }

        // If audio has already buffered data or is playing, ignore spurious error events
        if (audio.readyState >= 2 || audio.currentTime > 0 || isMp3Playing) {
          return;
        }

        setIsMp3Playing(false);
        setIsMp3Loading(false);
        setMp3PlaybackStatus("stopped");
        let msg = "Unable to load audio from link. Verify link permissions or check file URL.";
        if (err) {
          if (err.code === 3) {
            msg = "Media codec error: Audio stream could not be decoded. Ensure the file is a valid MP3 audio track.";
          } else if (err.code === 2) {
            msg = "Network error loading audio stream. Check your connection.";
          } else if (err.code === 4) {
            msg = "Unable to stream audio. Please ensure the link is publicly accessible ('Anyone with the link can view').";
          }
        }
        setMp3Error(msg);
      };
    } else {
      if (
        mp3AudioRef.current.src !== effectiveMp3Url &&
        !mp3AudioRef.current.src.endsWith(effectiveMp3Url)
      ) {
        mp3AudioRef.current.src = effectiveMp3Url;
      }
      mp3AudioRef.current.defaultPlaybackRate = mp3PlaybackRateRef.current;
      mp3AudioRef.current.playbackRate = mp3PlaybackRateRef.current;
    }

    setIsMp3Loading(true);
    setMp3Error(null);
    mp3AudioRef.current
      .play()
      .then(() => {
        if (mp3AudioRef.current) {
          mp3AudioRef.current.playbackRate = mp3PlaybackRateRef.current;
        }
        setIsMp3Playing(true);
        setMp3PlaybackStatus("playing");
        setIsMp3Loading(false);
        setMp3Error(null);
      })
      .catch((err) => {
        console.warn("MP3 playback error:", err);
        setIsMp3Playing(false);
        setIsMp3Loading(false);
        setMp3PlaybackStatus("stopped");
        if (err?.name === "NotAllowedError") {
          setMp3Error("Playback was blocked by browser autoplay policy. Click Play to listen.");
        } else {
          setMp3Error(
            "Audio playback error: Direct link or media codec error. Please verify the cloud file sharing permissions."
          );
        }
      });
  };

  // Lockstep Audio Synchronize: during MP3 playback, continuously compare audio current time
  // to timestamp minutes/seconds to decide which card to highlight and scroll to
  const lastSyncedSentenceIdRef = useRef<string | null>(null);

  const syncCardHighlightToTime = useCallback(
    (timeSeconds: number, resetIfBeforeFirst: boolean = false) => {
      if (!isAudioSyncEnabled || !displaySentences || displaySentences.length === 0) {
        return;
      }

      let targetIdx = -1;
      let maxStartTime = -1;

      for (let i = 0; i < displaySentences.length; i++) {
        const s = displaySentences[i];
        if (!s.isMuted && s.audioStartTime !== undefined && s.audioStartTime <= timeSeconds) {
          if (s.audioStartTime >= maxStartTime) {
            maxStartTime = s.audioStartTime;
            targetIdx = i;
          }
        }
      }

      if (targetIdx !== -1 && targetIdx < displaySentences.length) {
        const targetSentence = displaySentences[targetIdx];
        if (targetSentence && targetSentence.id !== lastSyncedSentenceIdRef.current) {
          lastSyncedSentenceIdRef.current = targetSentence.id;
          setActiveSentenceIdx(targetIdx);
          setFocusedSentenceCardId(targetSentence.id);

          // Smoothly scroll the container to the newly active synchronized card
          const cardEl = window.document.getElementById(`sentence-card-${targetSentence.id}`);
          if (cardEl) {
            scrollCardIntoViewIfObscured(cardEl, true);
          } else {
            scrollToItem(targetSentence.id, { behavior: "smooth", focus: false });
          }
        }
      } else if (resetIfBeforeFirst && lastSyncedSentenceIdRef.current !== null) {
        lastSyncedSentenceIdRef.current = null;
      }
    },
    [isAudioSyncEnabled, displaySentences, scrollCardIntoViewIfObscured, scrollToItem]
  );

  const handleMp3Seek = (newTime: number, syncHighlight: boolean = false) => {
    if (isNaN(newTime)) return;
    const clampedTime =
      mp3Duration > 0 ? Math.max(0, Math.min(newTime, mp3Duration)) : Math.max(0, newTime);
    if (mp3AudioRef.current) {
      mp3AudioRef.current.currentTime = clampedTime;
      mp3AudioRef.current.playbackRate = mp3PlaybackRateRef.current;
    }
    mp3CurrentTimeRef.current = clampedTime;
    setMp3CurrentTime(clampedTime);
    if (syncHighlight) {
      syncCardHighlightToTime(clampedTime, true);
    }
  };

  const handleMp3Pause = () => {
    if (mp3AudioRef.current) {
      mp3AudioRef.current.pause();
      setIsMp3Playing(false);
      setMp3PlaybackStatus("paused");
    }
  };

  const handleMp3Stop = () => {
    stopSleepPlaylistRef.current?.();
    abortActiveRecording();
    stopComparePlayback(false);
    if (mp3AudioRef.current) {
      mp3AudioRef.current.pause();
      mp3AudioRef.current.currentTime = 0;
    }
    setIsMp3Playing(false);
    mp3CurrentTimeRef.current = 0;
    setMp3CurrentTime(0);
    setMp3Error(null);
    setMp3PlaybackStatus("stopped");
    lastSyncedSentenceIdRef.current = null;
    // Clicking on the "Stop" button stops the audio and returns control to the default buttons
    setIsMp3ModeActive(false);
  };

  // High-frequency timeline polling during active playback so slider & timestamp sync stay accurate across all speeds
  useEffect(() => {
    if (mp3PlaybackStatus !== "playing") return;
    let rafId: number | null = null;
    let lastReported = -1;

    const tick = () => {
      const audio = mp3AudioRef.current;
      if (audio && !audio.paused) {
        const current = audio.currentTime;
        if (Math.abs(current - lastReported) >= 0.04) {
          lastReported = current;
          mp3CurrentTimeRef.current = current;
          setMp3CurrentTime(current);
        }
        if (Math.abs(audio.playbackRate - mp3PlaybackRateRef.current) > 0.001) {
          audio.playbackRate = mp3PlaybackRateRef.current;
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
    };
  }, [mp3PlaybackStatus]);

  useEffect(() => {
    if (!isAudioSyncEnabled || mp3PlaybackStatus !== "playing") {
      return;
    }
    syncCardHighlightToTime(mp3CurrentTime, false);
  }, [
    mp3CurrentTime,
    isAudioSyncEnabled,
    mp3PlaybackStatus,
    syncCardHighlightToTime,
  ]);

  const formatAudioTime = (seconds: number): string => {
    if (isNaN(seconds) || seconds < 0) return "0:00";
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s < 10 ? "0" : ""}${s}`;
  };

  // Active cards in displaySentences that possess a defined audio timestamp
  const timestampedCards = useMemo(() => {
    if (!displaySentences) return [];
    return displaySentences
      .map((sentence, index) => ({ sentence, index }))
      .filter(
        (item) => !item.sentence.isMuted && typeof item.sentence.audioStartTime === "number"
      );
  }, [displaySentences]);

  // Index in timestampedCards of the currently active card based on mp3CurrentTime
  const currentTimestampCardIdx = useMemo(() => {
    if (timestampedCards.length === 0) return -1;
    let matched = -1;
    let maxTime = -1;
    for (let i = 0; i < timestampedCards.length; i++) {
      const item = timestampedCards[i];
      const t = item.sentence.audioStartTime!;
      if (t <= mp3CurrentTime + 0.15) {
        if (t >= maxTime) {
          maxTime = t;
          matched = i;
        }
      }
    }
    return matched;
  }, [timestampedCards, mp3CurrentTime]);

  // Prior card target
  const prevCardTarget = useMemo(() => {
    if (timestampedCards.length === 0) return null;
    if (currentTimestampCardIdx > 0) {
      return timestampedCards[currentTimestampCardIdx - 1];
    }
    if (currentTimestampCardIdx === 0) {
      if (mp3CurrentTime > timestampedCards[0].sentence.audioStartTime! + 0.3) {
        return timestampedCards[0];
      }
    }
    return null;
  }, [timestampedCards, currentTimestampCardIdx, mp3CurrentTime]);

  // Next card target
  const nextCardTarget = useMemo(() => {
    if (timestampedCards.length === 0) return null;
    if (currentTimestampCardIdx === -1) {
      return timestampedCards[0];
    }
    if (currentTimestampCardIdx < timestampedCards.length - 1) {
      return timestampedCards[currentTimestampCardIdx + 1];
    }
    return null;
  }, [timestampedCards, currentTimestampCardIdx]);

  const isPrevTimestampDisabled = timestampedCards.length > 0 ? !prevCardTarget : effectiveActiveIdx <= 0;
  const isNextTimestampDisabled = timestampedCards.length > 0 ? !nextCardTarget : effectiveActiveIdx >= displaySentences.length - 1;

  const handleJumpToCardTimestamp = (targetSentence: Sentence, targetIdx: number) => {
    if (typeof targetSentence.audioStartTime === "number") {
      const startTime = targetSentence.audioStartTime;
      // Seek MP3 audio to target timestamp
      handleMp3Seek(startTime);
    }

    // Synchronize card highlight and view
    lastSyncedSentenceIdRef.current = targetSentence.id;
    setActiveSentenceIdx(targetIdx);
    setFocusedSentenceCardId(targetSentence.id);

    // Smoothly center active card on screen both vertically and horizontally
    smoothlyCenterActiveSentenceCard(targetSentence.id, targetIdx);
  };

  const handleJumpToPrevCardTimestamp = () => {
    if (prevCardTarget) {
      handleJumpToCardTimestamp(prevCardTarget.sentence, prevCardTarget.index);
    } else if (displaySentences.length > 0) {
      const prevIdx = Math.max(0, (effectiveActiveIdx >= 0 ? effectiveActiveIdx : 0) - 1);
      const targetSent = displaySentences[prevIdx];
      if (targetSent) {
        handleJumpToCardTimestamp(targetSent, prevIdx);
      }
    }
  };

  const handleJumpToNextCardTimestamp = () => {
    if (nextCardTarget) {
      handleJumpToCardTimestamp(nextCardTarget.sentence, nextCardTarget.index);
    } else if (displaySentences.length > 0) {
      const nextIdx = Math.min(displaySentences.length - 1, (effectiveActiveIdx >= 0 ? effectiveActiveIdx : 0) + 1);
      const targetSent = displaySentences[nextIdx];
      if (targetSent) {
        handleJumpToCardTimestamp(targetSent, nextIdx);
      }
    }
  };

  // ============================================================================
  // Audio-Only Sleep / Commute Playlist Mode (Lock-Screen Friendly Sequencer)
  // ============================================================================
  const [sleepPlaylistConfig, setSleepPlaylistConfig] = useState<SleepPlaylistConfig>(() =>
    loadSleepPlaylistConfig()
  );
  const [isSleepPlaylistOpen, setIsSleepPlaylistOpen] = useState<boolean>(false);
  const [sleepPlaylistStatus, setSleepPlaylistStatus] = useState<"stopped" | "playing" | "paused">("stopped");
  const [sleepCardIdx, setSleepCardIdx] = useState<number>(0);
  const [sleepStepIdx, setSleepStepIdx] = useState<number>(0);
  const [sleepStepAudioSource, setSleepStepAudioSource] = useState<SleepStepAudioSource>(null);
  const [sleepPlaylistMode, setSleepPlaylistMode] = useState<SleepPlaylistMode>("mp3");
  const [sleepPauseRemainingMs, setSleepPauseRemainingMs] = useState<number | null>(null);
  const [sleepTimerRemainingSec, setSleepTimerRemainingSec] = useState<number | null>(() =>
    sleepPlaylistConfig.sleepTimerMinutes > 0 ? sleepPlaylistConfig.sleepTimerMinutes * 60 : null
  );
  const [sleepPlaylistNotice, setSleepPlaylistNotice] = useState<string | null>(null);

  const sleepConfigRef = useRef<SleepPlaylistConfig>(sleepPlaylistConfig);
  const sleepStatusRef = useRef<"stopped" | "playing" | "paused">(sleepPlaylistStatus);
  const sleepPlaylistModeRef = useRef<SleepPlaylistMode>(sleepPlaylistMode);
  const sleepCardIdxRef = useRef<number>(sleepCardIdx);
  const sleepStepIdxRef = useRef<number>(sleepStepIdx);
  const sleepRunIdRef = useRef<number>(0);
  const keepAliveAudioRef = useRef<HTMLAudioElement | null>(null);
  const sleepClipMonitorCleanupRef = useRef<(() => void) | null>(null);
  const sleepPauseIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const sleepPauseRemainingMsRef = useRef<number | null>(null);
  const stopSleepPlaylistRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    sleepPlaylistModeRef.current = sleepPlaylistMode;
  }, [sleepPlaylistMode]);

  useEffect(() => {
    sleepConfigRef.current = sleepPlaylistConfig;
    saveSleepPlaylistConfig(sleepPlaylistConfig);
  }, [sleepPlaylistConfig]);

  useEffect(() => {
    sleepStatusRef.current = sleepPlaylistStatus;
  }, [sleepPlaylistStatus]);

  useEffect(() => {
    sleepCardIdxRef.current = sleepCardIdx;
  }, [sleepCardIdx]);

  useEffect(() => {
    sleepStepIdxRef.current = sleepStepIdx;
  }, [sleepStepIdx]);

  const unmutedSleepIndices = useMemo(() => {
    const indices: number[] = [];
    for (let i = 0; i < displaySentences.length; i++) {
      if (!displaySentences[i].isMuted) {
        indices.push(i);
      }
    }
    return indices;
  }, [displaySentences]);

  const unmutedSleepIndicesRef = useRef<number[]>(unmutedSleepIndices);
  useEffect(() => {
    unmutedSleepIndicesRef.current = unmutedSleepIndices;
  }, [unmutedSleepIndices]);

  const clipWindowsMap = useMemo(
    () => computeSentenceClipWindows(displaySentences, mp3Duration > 0 ? mp3Duration : undefined),
    [displaySentences, mp3Duration]
  );

  const startKeepAliveAudio = useCallback(() => {
    const wavUrl = getSilentKeepAliveWavUrl();
    if (!wavUrl) return;
    try {
      if (!keepAliveAudioRef.current) {
        const silentAudio = new Audio(wavUrl);
        silentAudio.loop = true;
        silentAudio.volume = 0.01;
        keepAliveAudioRef.current = silentAudio;
      }
      if (keepAliveAudioRef.current.paused) {
        keepAliveAudioRef.current.play().catch(() => {});
      }
    } catch {}
  }, []);

  const pauseKeepAliveAudio = useCallback(() => {
    try {
      if (keepAliveAudioRef.current && !keepAliveAudioRef.current.paused) {
        keepAliveAudioRef.current.pause();
      }
    } catch {}
  }, []);

  const clearActiveSleepStepResources = useCallback(() => {
    if (sleepClipMonitorCleanupRef.current) {
      try {
        sleepClipMonitorCleanupRef.current();
      } catch {}
      sleepClipMonitorCleanupRef.current = null;
    }
    if (sleepPauseIntervalRef.current) {
      clearInterval(sleepPauseIntervalRef.current);
      sleepPauseIntervalRef.current = null;
    }
    ttsEngine.stop();
    if (mp3AudioRef.current && !mp3AudioRef.current.paused) {
      try {
        mp3AudioRef.current.pause();
      } catch {}
    }
  }, []);

  const updateSleepMediaSession = useCallback(
    (cardIdx: number, stepIdx: number, status: "playing" | "paused" | "stopped", source: SleepStepAudioSource) => {
      if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
      try {
        if (status === "stopped") {
          navigator.mediaSession.playbackState = "none";
          return;
        }
        navigator.mediaSession.playbackState = status === "playing" ? "playing" : "paused";
        const sentence = displaySentences[cardIdx];
        const steps = sleepConfigRef.current.customSteps;
        const step = steps[stepIdx] || steps[0];
        if (!sentence || !step) return;

        const mandarinText =
          sentence.words && sentence.words.length > 0
            ? sentence.words.map((w) => w.char).join("")
            : sentence.text;
        const engText =
          translations[sentence.id] ||
          sentence.translation ||
          sentence.englishTranslation ||
          translationService.getCached(mandarinText) ||
          "";
        const shortEng = engText.length > 48 ? `${engText.slice(0, 45)}...` : engText;

        const unmutedList = unmutedSleepIndicesRef.current;
        const posInUnmuted = Math.max(1, unmutedList.indexOf(cardIdx) + 1);
        const sourceTag =
          source === "mp3"
            ? "MP3"
            : source === "tts-zh"
            ? "TTS"
            : source === "tts-en"
            ? "EN TTS"
            : "Pause";

        if (typeof MediaMetadata !== "undefined") {
          navigator.mediaSession.metadata = new MediaMetadata({
            title: shortEng ? `${sentence.text} — ${shortEng}` : sentence.text,
            artist: `Step ${stepIdx + 1}/${steps.length}: ${formatStepShortLabel(step)} (${sourceTag})`,
            album: `${document?.title || "Mandarin Reader"} · Card ${posInUnmuted}/${Math.max(1, unmutedList.length)}`,
          });
        }
      } catch {}
    },
    [displaySentences, translations, document?.title]
  );

  const ensureMp3ReadyForPlaylist = useCallback(async (): Promise<HTMLAudioElement | null> => {
    if (!effectiveMp3Url) return null;

    if (
      mp3AudioRef.current &&
      (mp3AudioRef.current.error ||
        (mp3AudioRef.current.src !== effectiveMp3Url &&
          !mp3AudioRef.current.src.endsWith(effectiveMp3Url)))
    ) {
      try {
        mp3AudioRef.current.pause();
        mp3AudioRef.current.src = "";
      } catch {}
      mp3AudioRef.current = null;
    }

    if (!mp3AudioRef.current) {
      const audio = new Audio();
      audio.preload = "auto";
      audio.src = effectiveMp3Url;
      mp3AudioRef.current = audio;
    } else if (
      mp3AudioRef.current.src !== effectiveMp3Url &&
      !mp3AudioRef.current.src.endsWith(effectiveMp3Url)
    ) {
      mp3AudioRef.current.src = effectiveMp3Url;
    }

    const audio = mp3AudioRef.current;
    try {
      (audio as any).preservesPitch = true;
      (audio as any).mozPreservesPitch = true;
      (audio as any).webkitPreservesPitch = true;
    } catch {}

    if (audio.readyState >= 1 && Number.isFinite(audio.duration) && audio.duration > 0) {
      if (mp3Duration <= 0) setMp3Duration(audio.duration);
      return audio;
    }

    return new Promise<HTMLAudioElement | null>((resolve) => {
      let settled = false;
      const cleanup = () => {
        audio.removeEventListener("loadedmetadata", onReady);
        audio.removeEventListener("canplay", onReady);
        audio.removeEventListener("error", onErr);
        clearTimeout(timeoutId);
      };
      const onReady = () => {
        if (settled) return;
        settled = true;
        cleanup();
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          setMp3Duration(audio.duration);
        }
        resolve(audio);
      };
      const onErr = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(null);
      };
      const timeoutId = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(audio.readyState >= 1 ? audio : null);
      }, 3200);

      audio.addEventListener("loadedmetadata", onReady);
      audio.addEventListener("canplay", onReady);
      audio.addEventListener("error", onErr);
      try {
        audio.load();
      } catch {}
    });
  }, [effectiveMp3Url, mp3Duration]);

  const executeSleepPlaylistStepRef = useRef<
    ((cardIdx: number, stepIdx: number, resumePauseMs?: number | null) => void) | null
  >(null);

  const stopSleepPlaylist = useCallback(() => {
    sleepRunIdRef.current += 1;
    clearActiveSleepStepResources();
    pauseKeepAliveAudio();
    sleepPauseRemainingMsRef.current = null;
    setSleepPauseRemainingMs(null);
    setSleepStepAudioSource(null);
    setSleepPlaylistStatus("stopped");
    sleepStatusRef.current = "stopped";
    setIsMp3Playing(false);
    setMp3PlaybackStatus("stopped");
    updateSleepMediaSession(sleepCardIdxRef.current, sleepStepIdxRef.current, "stopped", null);
  }, [clearActiveSleepStepResources, pauseKeepAliveAudio, updateSleepMediaSession]);

  useEffect(() => {
    stopSleepPlaylistRef.current = stopSleepPlaylist;
  }, [stopSleepPlaylist]);

  const resolveSleepTargetStep = useCallback(
    (delta: 1 | -1): { cardIdx: number; stepIdx: number; finishedOnce: boolean } => {
      const unmuted = unmutedSleepIndicesRef.current;
      const steps = sleepConfigRef.current.customSteps;
      const loopMode = sleepConfigRef.current.loopMode;
      if (unmuted.length === 0 || steps.length === 0) {
        return { cardIdx: 0, stepIdx: 0, finishedOnce: true };
      }

      const curCardIdx = sleepCardIdxRef.current;
      let unmutedPos = unmuted.indexOf(curCardIdx);
      if (unmutedPos === -1) unmutedPos = 0;

      const nextStepRaw = sleepStepIdxRef.current + delta;
      if (nextStepRaw >= 0 && nextStepRaw < steps.length) {
        return { cardIdx: unmuted[unmutedPos], stepIdx: nextStepRaw, finishedOnce: false };
      }

      // Crossed step boundary
      if (loopMode === "single-card") {
        return {
          cardIdx: unmuted[unmutedPos],
          stepIdx: delta > 0 ? 0 : steps.length - 1,
          finishedOnce: false,
        };
      }

      if (delta > 0) {
        if (unmutedPos + 1 < unmuted.length) {
          return { cardIdx: unmuted[unmutedPos + 1], stepIdx: 0, finishedOnce: false };
        }
        if (loopMode === "playlist") {
          return { cardIdx: unmuted[0], stepIdx: 0, finishedOnce: false };
        }
        return { cardIdx: unmuted[unmutedPos], stepIdx: 0, finishedOnce: true };
      } else {
        if (unmutedPos - 1 >= 0) {
          return {
            cardIdx: unmuted[unmutedPos - 1],
            stepIdx: steps.length - 1,
            finishedOnce: false,
          };
        }
        if (loopMode === "playlist") {
          return {
            cardIdx: unmuted[unmuted.length - 1],
            stepIdx: steps.length - 1,
            finishedOnce: false,
          };
        }
        return { cardIdx: unmuted[0], stepIdx: 0, finishedOnce: false };
      }
    },
    []
  );

  const stepSleepPlaylist = useCallback(
    (delta: 1 | -1) => {
      const unmuted = unmutedSleepIndicesRef.current;
      const steps = sleepConfigRef.current.customSteps;
      if (unmuted.length === 0 || steps.length === 0) return;

      const target = resolveSleepTargetStep(delta);
      if (target.finishedOnce) {
        stopSleepPlaylist();
        return;
      }

      sleepCardIdxRef.current = target.cardIdx;
      sleepStepIdxRef.current = target.stepIdx;
      setSleepCardIdx(target.cardIdx);
      setSleepStepIdx(target.stepIdx);
      sleepPauseRemainingMsRef.current = null;
      setSleepPauseRemainingMs(null);

      const sentence = displaySentences[target.cardIdx];
      if (sentence) {
        setActiveSentenceIdx(target.cardIdx);
        setFocusedSentenceCardId(sentence.id);
        if (sleepPlaylistModeRef.current !== "mp3") {
          saveLastPlayedIndex(target.cardIdx);
        }
        smoothlyCenterActiveSentenceCard(sentence.id, target.cardIdx);
      }

      if (sleepStatusRef.current === "playing") {
        executeSleepPlaylistStepRef.current?.(target.cardIdx, target.stepIdx, null);
      } else {
        updateSleepMediaSession(
          target.cardIdx,
          target.stepIdx,
          sleepStatusRef.current,
          null
        );
      }
    },
    [
      displaySentences,
      resolveSleepTargetStep,
      smoothlyCenterActiveSentenceCard,
      stopSleepPlaylist,
      updateSleepMediaSession,
    ]
  );

  const executeSleepPlaylistStep = useCallback(
    async (cardIdx: number, stepIdx: number, resumePauseMs: number | null = null) => {
      const unmuted = unmutedSleepIndicesRef.current;
      const steps = sleepConfigRef.current.customSteps;
      if (unmuted.length === 0 || steps.length === 0) {
        setSleepPlaylistNotice("No unmuted sentence cards are available to play.");
        stopSleepPlaylist();
        return;
      }

      let resolvedCardIdx = cardIdx;
      if (!displaySentences[resolvedCardIdx] || displaySentences[resolvedCardIdx].isMuted) {
        resolvedCardIdx = unmuted[0];
      }
      const resolvedStepIdx = Math.max(0, Math.min(stepIdx, steps.length - 1));
      const sentence = displaySentences[resolvedCardIdx];
      const step = steps[resolvedStepIdx];
      if (!sentence || !step) {
        stopSleepPlaylist();
        return;
      }

      const runId = ++sleepRunIdRef.current;
      clearActiveSleepStepResources();

      sleepCardIdxRef.current = resolvedCardIdx;
      sleepStepIdxRef.current = resolvedStepIdx;
      setSleepCardIdx(resolvedCardIdx);
      setSleepStepIdx(resolvedStepIdx);
      setSleepPlaylistStatus("playing");
      sleepStatusRef.current = "playing";
      setSleepPlaylistNotice(null);

      setActiveSentenceIdx(resolvedCardIdx);
      setFocusedSentenceCardId(sentence.id);
      lastSyncedSentenceIdRef.current = sentence.id;
      if (sleepPlaylistModeRef.current !== "mp3") {
        saveLastPlayedIndex(resolvedCardIdx);
      }
      smoothlyCenterActiveSentenceCard(sentence.id, resolvedCardIdx);

      const advanceNext = () => {
        if (sleepRunIdRef.current !== runId || sleepStatusRef.current !== "playing") return;
        stepSleepPlaylist(1);
      };

      const mandarinText =
        sentence.words && sentence.words.length > 0
          ? sentence.words.map((w) => w.char).join("")
          : sentence.text;

      // Step Type 1: Silent Recall Pause
      if (step.type === "pause") {
        const totalMs =
          typeof resumePauseMs === "number" && resumePauseMs > 100
            ? resumePauseMs
            : Math.max(500, Math.round((step.pauseSeconds ?? 2.0) * 1000));
        sleepPauseRemainingMsRef.current = totalMs;
        setSleepPauseRemainingMs(totalMs);
        setSleepStepAudioSource("pause");
        startKeepAliveAudio();
        updateSleepMediaSession(resolvedCardIdx, resolvedStepIdx, "playing", "pause");

        const targetEndAt = Date.now() + totalMs;
        sleepPauseIntervalRef.current = setInterval(() => {
          if (sleepRunIdRef.current !== runId || sleepStatusRef.current !== "playing") {
            if (sleepPauseIntervalRef.current) {
              clearInterval(sleepPauseIntervalRef.current);
              sleepPauseIntervalRef.current = null;
            }
            return;
          }
          const left = Math.max(0, targetEndAt - Date.now());
          sleepPauseRemainingMsRef.current = left;
          setSleepPauseRemainingMs(left);
          if (left <= 0) {
            if (sleepPauseIntervalRef.current) {
              clearInterval(sleepPauseIntervalRef.current);
              sleepPauseIntervalRef.current = null;
            }
            sleepPauseRemainingMsRef.current = null;
            setSleepPauseRemainingMs(null);
            advanceNext();
          }
        }, 80);
        return;
      }

      sleepPauseRemainingMsRef.current = null;
      setSleepPauseRemainingMs(null);

      // Step Type 2: English Translation TTS
      if (step.type === "english") {
        setSleepStepAudioSource("tts-en");
        startKeepAliveAudio();
        updateSleepMediaSession(resolvedCardIdx, resolvedStepIdx, "playing", "tts-en");

        let englishText =
          translations[sentence.id] ||
          sentence.translation ||
          sentence.englishTranslation ||
          translationService.getCached(mandarinText) ||
          "";

        const fallbackKeywords =
          sentence.words && sentence.words.length > 0
            ? sentence.words.map((w) => w.meaning).filter(Boolean).join(" ")
            : "";

        if (!englishText) {
          if (fallbackKeywords) englishText = fallbackKeywords;
          try {
            const translated = await Promise.race([
              translationService.translate(mandarinText, fallbackKeywords),
              new Promise<string>((resolve) => setTimeout(() => resolve(""), 1500)),
            ]);
            if (sleepRunIdRef.current !== runId || sleepStatusRef.current !== "playing") return;
            if (translated) {
              englishText = translated;
              setTranslations((prev) => ({ ...prev, [sentence.id]: translated }));
            }
          } catch {}
        }

        const textToSpeak = englishText || fallbackKeywords;
        if (!textToSpeak) {
          setTimeout(advanceNext, 250);
          return;
        }

        ttsEngine.speakEnglish(textToSpeak, {
          rate: step.rate ?? 1.0,
          pitch: settings.pitch,
          preservePitch: settings.preservePitch ?? true,
          gender: settings.englishGender ?? "auto",
          voiceName: settings.englishVoiceName,
          onEnd: advanceNext,
          onError: advanceNext,
        });
        return;
      }

      // Step Type 3: Mandarin — Synced MP3 Timestamp Clip with Mandarin TTS Fallback
      const speakMandarinFallback = () => {
        if (sleepRunIdRef.current !== runId || sleepStatusRef.current !== "playing") return;
        setSleepStepAudioSource("tts-zh");
        startKeepAliveAudio();
        updateSleepMediaSession(resolvedCardIdx, resolvedStepIdx, "playing", "tts-zh");
        ttsEngine.speak(mandarinText, {
          rate: step.rate ?? 1.0,
          pitch: settings.pitch,
          preservePitch: settings.preservePitch ?? true,
          gender: settings.mandarinGender ?? "auto",
          voiceName: settings.voiceName,
          onEnd: advanceNext,
          onError: advanceNext,
        });
      };

      // English & Mandarin button sessions always use TTS engine even when an MP3 exists
      if (sleepPlaylistModeRef.current !== "mp3") {
        speakMandarinFallback();
        return;
      }

      const rawWindow = clipWindowsMap.get(sentence.id);
      if (!effectiveMp3Url || !rawWindow) {
        speakMandarinFallback();
        return;
      }

      const audio = await ensureMp3ReadyForPlaylist();
      if (sleepRunIdRef.current !== runId || sleepStatusRef.current !== "playing") return;

      if (!audio) {
        speakMandarinFallback();
        return;
      }

      const endTime =
        rawWindow.endTime !== null
          ? rawWindow.endTime
          : Number.isFinite(audio.duration) && audio.duration > rawWindow.startTime + 0.15
          ? audio.duration
          : null;

      if (endTime === null || endTime - rawWindow.startTime < 0.15) {
        speakMandarinFallback();
        return;
      }

      // Play synced MP3 clip window
      pauseKeepAliveAudio();
      setSleepStepAudioSource("mp3");
      updateSleepMediaSession(resolvedCardIdx, resolvedStepIdx, "playing", "mp3");

      const clipRate = step.rate ?? 1.0;
      let clipFinished = false;

      const finishClip = () => {
        if (clipFinished) return;
        clipFinished = true;
        if (sleepClipMonitorCleanupRef.current) {
          sleepClipMonitorCleanupRef.current();
          sleepClipMonitorCleanupRef.current = null;
        }
        try {
          audio.pause();
        } catch {}
        setIsMp3Playing(false);
        setMp3PlaybackStatus("paused");
        advanceNext();
      };

      const checkBoundary = () => {
        if (sleepRunIdRef.current !== runId || sleepStatusRef.current !== "playing") {
          if (sleepClipMonitorCleanupRef.current) {
            sleepClipMonitorCleanupRef.current();
            sleepClipMonitorCleanupRef.current = null;
          }
          return;
        }
        const cur = audio.currentTime;
        mp3CurrentTimeRef.current = cur;
        setMp3CurrentTime(cur);
        if (Math.abs(audio.playbackRate - clipRate) > 0.01) {
          audio.playbackRate = clipRate;
        }
        if (cur >= endTime - 0.06) {
          finishClip();
        }
      };

      const onClipEnded = () => finishClip();
      const onClipError = () => {
        if (clipFinished) return;
        clipFinished = true;
        if (sleepClipMonitorCleanupRef.current) {
          sleepClipMonitorCleanupRef.current();
          sleepClipMonitorCleanupRef.current = null;
        }
        speakMandarinFallback();
      };

      const pollInterval = setInterval(checkBoundary, 90);
      audio.addEventListener("timeupdate", checkBoundary);
      audio.addEventListener("ended", onClipEnded);
      audio.addEventListener("error", onClipError);

      sleepClipMonitorCleanupRef.current = () => {
        clearInterval(pollInterval);
        audio.removeEventListener("timeupdate", checkBoundary);
        audio.removeEventListener("ended", onClipEnded);
        audio.removeEventListener("error", onClipError);
      };

      try {
        audio.defaultPlaybackRate = clipRate;
        audio.playbackRate = clipRate;
        audio.currentTime = rawWindow.startTime;
        mp3CurrentTimeRef.current = rawWindow.startTime;
        setMp3CurrentTime(rawWindow.startTime);
        await audio.play();
        if (sleepRunIdRef.current !== runId || sleepStatusRef.current !== "playing") {
          audio.pause();
          return;
        }
        audio.playbackRate = clipRate;
        setIsMp3Playing(true);
        setMp3PlaybackStatus("playing");
      } catch {
        if (sleepClipMonitorCleanupRef.current) {
          sleepClipMonitorCleanupRef.current();
          sleepClipMonitorCleanupRef.current = null;
        }
        speakMandarinFallback();
      }
    },
    [
      clearActiveSleepStepResources,
      clipWindowsMap,
      displaySentences,
      effectiveMp3Url,
      ensureMp3ReadyForPlaylist,
      pauseKeepAliveAudio,
      settings.englishGender,
      settings.englishVoiceName,
      settings.mandarinGender,
      settings.pitch,
      settings.preservePitch,
      settings.voiceName,
      smoothlyCenterActiveSentenceCard,
      startKeepAliveAudio,
      stepSleepPlaylist,
      stopSleepPlaylist,
      translations,
      updateSleepMediaSession,
    ]
  );

  useEffect(() => {
    executeSleepPlaylistStepRef.current = executeSleepPlaylistStep;
  }, [executeSleepPlaylistStep]);

  const handleOpenSleepPlaylist = useCallback(
    (requestedMode?: SleepPlaylistMode) => {
      abortActiveRecording();
      stopComparePlayback(false);

      if (sleepStatusRef.current === "stopped") {
        const resolvedMode: SleepPlaylistMode = requestedMode ?? "mp3";
        sleepPlaylistModeRef.current = resolvedMode;
        setSleepPlaylistMode(resolvedMode);

        const unmuted = unmutedSleepIndicesRef.current;
        const candidate =
          unmuted.length > 0
            ? effectiveActiveIdx >= 0 &&
              displaySentences[effectiveActiveIdx] &&
              !displaySentences[effectiveActiveIdx].isMuted
              ? effectiveActiveIdx
              : unmuted[0]
            : 0;

        if (
          isPlayingAll ||
          pauseCountdown !== null ||
          ttsReadyLanguageRef.current !== null ||
          window.speechSynthesis.speaking
        ) {
          handleStop();
        }
        if (mp3AudioRef.current && !mp3AudioRef.current.paused) {
          mp3AudioRef.current.pause();
          setIsMp3Playing(false);
          setMp3PlaybackStatus("paused");
        }

        if (unmuted.length > 0) {
          sleepCardIdxRef.current = candidate;
          sleepStepIdxRef.current = 0;
          setSleepCardIdx(candidate);
          setSleepStepIdx(0);
          if (resolvedMode !== "mp3") {
            setActiveSentenceIdx(candidate);
            const candidateSentence = displaySentences[candidate];
            if (candidateSentence) {
              setFocusedSentenceCardId(candidateSentence.id);
            }
            saveLastPlayedIndex(candidate);
          }
          if (sleepConfigRef.current.sleepTimerMinutes > 0 && sleepTimerRemainingSec === null) {
            setSleepTimerRemainingSec(sleepConfigRef.current.sleepTimerMinutes * 60);
          }
        }
      }

      setSleepPlaylistNotice(null);
      setIsSleepPlaylistOpen(true);
    },
    [displaySentences, effectiveActiveIdx, isPlayingAll, pauseCountdown, sleepTimerRemainingSec]
  );

  const handlePauseSleepPlaylist = useCallback(() => {
    if (sleepStatusRef.current !== "playing") return;
    sleepRunIdRef.current += 1;
    clearActiveSleepStepResources();
    pauseKeepAliveAudio();
    setSleepPlaylistStatus("paused");
    sleepStatusRef.current = "paused";
    setIsMp3Playing(false);
    setMp3PlaybackStatus("paused");
    updateSleepMediaSession(
      sleepCardIdxRef.current,
      sleepStepIdxRef.current,
      "paused",
      sleepStepAudioSource
    );
  }, [clearActiveSleepStepResources, pauseKeepAliveAudio, sleepStepAudioSource, updateSleepMediaSession]);

  const handleToggleSleepPlayPause = useCallback(() => {
    if (sleepStatusRef.current === "playing") {
      handlePauseSleepPlaylist();
      return;
    }

    if (sleepStatusRef.current === "stopped" && sleepConfigRef.current.sleepTimerMinutes > 0 && !sleepTimerRemainingSec) {
      setSleepTimerRemainingSec(sleepConfigRef.current.sleepTimerMinutes * 60);
    }

    const resumeMs =
      sleepStatusRef.current === "paused" ? sleepPauseRemainingMsRef.current : null;
    executeSleepPlaylistStep(sleepCardIdxRef.current, sleepStepIdxRef.current, resumeMs);
  }, [executeSleepPlaylistStep, handlePauseSleepPlaylist, sleepTimerRemainingSec]);

  const handleJumpSleepStep = useCallback(
    (targetStepIdx: number) => {
      const steps = sleepConfigRef.current.customSteps;
      if (steps.length === 0) return;
      const clamped = Math.max(0, Math.min(targetStepIdx, steps.length - 1));
      sleepStepIdxRef.current = clamped;
      setSleepStepIdx(clamped);
      sleepPauseRemainingMsRef.current = null;
      setSleepPauseRemainingMs(null);
      if (sleepStatusRef.current === "playing") {
        executeSleepPlaylistStep(sleepCardIdxRef.current, clamped, null);
      }
    },
    [executeSleepPlaylistStep]
  );

  const handleJumpSleepCard = useCallback(
    (delta: 1 | -1) => {
      const unmuted = unmutedSleepIndicesRef.current;
      if (unmuted.length === 0) return;
      const curPos = Math.max(0, unmuted.indexOf(sleepCardIdxRef.current));
      const nextPos = (curPos + delta + unmuted.length) % unmuted.length;
      const nextCardIdx = unmuted[nextPos];
      sleepCardIdxRef.current = nextCardIdx;
      sleepStepIdxRef.current = 0;
      setSleepCardIdx(nextCardIdx);
      setSleepStepIdx(0);
      sleepPauseRemainingMsRef.current = null;
      setSleepPauseRemainingMs(null);

      const sentence = displaySentences[nextCardIdx];
      if (sentence) {
        setActiveSentenceIdx(nextCardIdx);
        setFocusedSentenceCardId(sentence.id);
        if (sleepPlaylistModeRef.current !== "mp3") {
          saveLastPlayedIndex(nextCardIdx);
        }
        smoothlyCenterActiveSentenceCard(sentence.id, nextCardIdx);
      }

      if (sleepStatusRef.current === "playing") {
        executeSleepPlaylistStep(nextCardIdx, 0, null);
      } else {
        updateSleepMediaSession(nextCardIdx, 0, sleepStatusRef.current, null);
      }
    },
    [displaySentences, executeSleepPlaylistStep, smoothlyCenterActiveSentenceCard, updateSleepMediaSession]
  );

  // Register OS lock-screen / MediaNotification transport handlers while playlist is active
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    if (sleepPlaylistStatus === "stopped") {
      try {
        navigator.mediaSession.setActionHandler("play", null);
        navigator.mediaSession.setActionHandler("pause", null);
        navigator.mediaSession.setActionHandler("stop", null);
        navigator.mediaSession.setActionHandler("nexttrack", null);
        navigator.mediaSession.setActionHandler("previoustrack", null);
      } catch {}
      return;
    }

    try {
      navigator.mediaSession.setActionHandler("play", () => {
        if (sleepStatusRef.current !== "playing") {
          handleToggleSleepPlayPause();
        }
      });
      navigator.mediaSession.setActionHandler("pause", () => {
        if (sleepStatusRef.current === "playing") {
          handlePauseSleepPlaylist();
        }
      });
      navigator.mediaSession.setActionHandler("stop", () => {
        stopSleepPlaylist();
      });
      navigator.mediaSession.setActionHandler("nexttrack", () => {
        stepSleepPlaylist(1);
      });
      navigator.mediaSession.setActionHandler("previoustrack", () => {
        stepSleepPlaylist(-1);
      });
    } catch {}

    return () => {
      try {
        navigator.mediaSession.setActionHandler("play", null);
        navigator.mediaSession.setActionHandler("pause", null);
        navigator.mediaSession.setActionHandler("stop", null);
        navigator.mediaSession.setActionHandler("nexttrack", null);
        navigator.mediaSession.setActionHandler("previoustrack", null);
      } catch {}
    };
  }, [
    sleepPlaylistStatus,
    handleToggleSleepPlayPause,
    handlePauseSleepPlaylist,
    stopSleepPlaylist,
    stepSleepPlaylist,
  ]);

  // Sleep Timer 1-second countdown while playing
  useEffect(() => {
    if (sleepPlaylistStatus !== "playing" || sleepTimerRemainingSec === null) return;
    if (sleepTimerRemainingSec <= 0) {
      handlePauseSleepPlaylist();
      setSleepTimerRemainingSec(null);
      setSleepPlaylistNotice("Sleep timer finished — playback paused gently.");
      return;
    }

    const timer = setInterval(() => {
      setSleepTimerRemainingSec((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          handlePauseSleepPlaylist();
          setSleepPlaylistNotice("Sleep timer finished — playback paused gently.");
          return null;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [sleepPlaylistStatus, sleepTimerRemainingSec, handlePauseSleepPlaylist]);

  // Stop Sleep/Commute Playlist cleanly on document change or component unmount
  useEffect(() => {
    stopSleepPlaylist();
    setIsSleepPlaylistOpen(false);
    setTtsReadyLanguage(null);
    ttsReadyLanguageRef.current = null;
    sleepPlaylistModeRef.current = "mp3";
    setSleepPlaylistMode("mp3");
    sleepCardIdxRef.current = 0;
    sleepStepIdxRef.current = 0;
    setSleepCardIdx(0);
    setSleepStepIdx(0);
  }, [document?.id]);

  useEffect(() => {
    return () => {
      sleepRunIdRef.current += 1;
      clearActiveSleepStepResources();
      pauseKeepAliveAudio();
      if (keepAliveAudioRef.current) {
        try {
          keepAliveAudioRef.current.src = "";
        } catch {}
        keepAliveAudioRef.current = null;
      }
    };
  }, [clearActiveSleepStepResources, pauseKeepAliveAudio]);

  // Step builder & config mutation handlers
  const handleSelectSleepPreset = (presetId: string) => {
    const preset = SLEEP_PLAYLIST_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const cloned = clonePlaylistSteps(preset.steps);
    setSleepPlaylistConfig((prev) => ({
      ...prev,
      presetId: preset.id,
      customSteps: cloned,
    }));
    sleepStepIdxRef.current = 0;
    setSleepStepIdx(0);
    if (sleepStatusRef.current === "playing") {
      setTimeout(() => {
        executeSleepPlaylistStep(sleepCardIdxRef.current, 0, null);
      }, 0);
    }
  };

  const handleAddSleepStep = (type: PlaylistStepType) => {
    const newStep = createPlaylistStep(type);
    setSleepPlaylistConfig((prev) => ({
      ...prev,
      customSteps: [...prev.customSteps, newStep],
    }));
  };

  const handleUpdateSleepStep = (stepId: string, patch: Partial<PlaylistStep>) => {
    setSleepPlaylistConfig((prev) => ({
      ...prev,
      customSteps: prev.customSteps.map((s) => (s.id === stepId ? { ...s, ...patch } : s)),
    }));
  };

  const handleMoveSleepStep = (index: number, direction: -1 | 1) => {
    setSleepPlaylistConfig((prev) => {
      const next = [...prev.customSteps];
      const targetIdx = index + direction;
      if (targetIdx < 0 || targetIdx >= next.length) return prev;
      const [moved] = next.splice(index, 1);
      next.splice(targetIdx, 0, moved);
      return { ...prev, customSteps: next };
    });
  };

  const handleRemoveSleepStep = (stepId: string) => {
    setSleepPlaylistConfig((prev) => {
      if (prev.customSteps.length <= 1) return prev;
      const nextSteps = prev.customSteps.filter((s) => s.id !== stepId);
      const safeIdx = Math.min(sleepStepIdxRef.current, nextSteps.length - 1);
      sleepStepIdxRef.current = safeIdx;
      setSleepStepIdx(safeIdx);
      return { ...prev, customSteps: nextSteps };
    });
  };

  const handleChangeSleepLoopMode = (loopMode: PlaylistLoopMode) => {
    setSleepPlaylistConfig((prev) => ({ ...prev, loopMode }));
  };

  const handleChangeSleepTimerMinutes = (minutes: SleepTimerMinutes) => {
    setSleepPlaylistConfig((prev) => ({ ...prev, sleepTimerMinutes: minutes }));
    setSleepTimerRemainingSec(minutes > 0 ? minutes * 60 : null);
    setSleepPlaylistNotice(null);
  };

  const handleToggleNightstandDim = () => {
    setSleepPlaylistConfig((prev) => ({ ...prev, nightstandDim: !prev.nightstandDim }));
  };

  const handleClearAll = () => {
    setShowClearConfirm(true);
  };

  const handleConfirmClear = () => {
    handleStop();
    setShowClearConfirm(false);
    if (onClearAll) {
      onClearAll();
    }
  };

  // Interface for capturing viewport scroll anchor data during card layout mode transitions
  interface ScrollAnchorData {
    sentenceId: string;
    topOffset: number;
    indexInDoc: number;
  }

  const scrollAnchorRef = useRef<ScrollAnchorData | null>(null);
  const prevCardLayoutModeRef = useRef<CardLayoutMode>(cardLayoutMode);

  /**
   * Captures the currently focused, active, or visible sentence card element in the viewport.
   * Calculates its exact visual offset relative to the viewport top so it can be pinned
   * seamlessly after switching between Compact (read-only) and Standard modes.
   */
  const captureScrollAnchor = (): ScrollAnchorData | null => {
    if (typeof window === "undefined" || !document?.sentences || document.sentences.length === 0) {
      return null;
    }

    const navbarEl = window.document.getElementById("app-navbar");
    const toolbarEl = window.document.getElementById("reader-toolbar");

    const navHeight = navbarEl
      ? navbarEl.getBoundingClientRect().height
      : window.innerWidth < 640
      ? 56
      : 64;
    const toolHeight = toolbarEl ? toolbarEl.getBoundingClientRect().height : 56;
    const totalHeaderOffset = navHeight + toolHeight;
    const viewportHeight =
      window.innerHeight ||
      (typeof window !== "undefined" && window.document.documentElement
        ? window.document.documentElement.clientHeight
        : 800);

    // 1. Check if user currently has active DOM focus inside a sentence card (input, button, or card)
    const activeDomEl = window.document.activeElement;
    if (activeDomEl && activeDomEl !== window.document.body) {
      const cardEl = activeDomEl.closest?.('[id^="sentence-card-"]') as HTMLElement | null;
      if (cardEl && cardEl.id) {
        const sentenceId = cardEl.id.replace("sentence-card-", "");
        const rect = cardEl.getBoundingClientRect();
        if (rect.bottom > totalHeaderOffset && rect.top < viewportHeight) {
          const docIdx = document.sentences.findIndex((s) => s.id === sentenceId);
          return { sentenceId, topOffset: rect.top, indexInDoc: docIdx !== -1 ? docIdx : 0 };
        }
      }
    }

    // 2. Check if active sentence (currently playing or selected) is in viewport
    if (activeSentenceIdx !== null && displaySentences[activeSentenceIdx]) {
      const activeSentence = displaySentences[activeSentenceIdx];
      const el = window.document.getElementById(`sentence-card-${activeSentence.id}`);
      if (el) {
        const rect = el.getBoundingClientRect();
        if (rect.bottom > totalHeaderOffset && rect.top < viewportHeight) {
          const docIdx = document.sentences.findIndex((s) => s.id === activeSentence.id);
          return { sentenceId: activeSentence.id, topOffset: rect.top, indexInDoc: docIdx !== -1 ? docIdx : 0 };
        }
      }
    }

    // 3. Check if last played sentence is in viewport
    if (lastPlayedIdx !== null && displaySentences[lastPlayedIdx]) {
      const lastSentence = displaySentences[lastPlayedIdx];
      const el = window.document.getElementById(`sentence-card-${lastSentence.id}`);
      if (el) {
        const rect = el.getBoundingClientRect();
        if (rect.bottom > totalHeaderOffset && rect.top < viewportHeight) {
          const docIdx = document.sentences.findIndex((s) => s.id === lastSentence.id);
          return { sentenceId: lastSentence.id, topOffset: rect.top, indexInDoc: docIdx !== -1 ? docIdx : 0 };
        }
      }
    }

    // 4. Find the most relevant visible sentence card currently in the viewport reading zone
    let bestCandidate: { sentenceId: string; topOffset: number; indexInDoc: number; score: number } | null = null;
    for (let i = 0; i < displaySentences.length; i++) {
      const s = displaySentences[i];
      const el = window.document.getElementById(`sentence-card-${s.id}`);
      if (!el) continue;
      const rect = el.getBoundingClientRect();

      // Check if the card intersects the viewport below the sticky toolbar
      if (rect.bottom > totalHeaderOffset + 4 && rect.top < viewportHeight - 16) {
        const dist = Math.abs(rect.top - totalHeaderOffset);
        if (!bestCandidate || dist < bestCandidate.score) {
          const docIdx = document.sentences.findIndex((item) => item.id === s.id);
          bestCandidate = {
            sentenceId: s.id,
            topOffset: rect.top,
            indexInDoc: docIdx !== -1 ? docIdx : i,
            score: dist,
          };
        }
      }
    }

    if (bestCandidate) {
      return {
        sentenceId: bestCandidate.sentenceId,
        topOffset: bestCandidate.topOffset,
        indexInDoc: bestCandidate.indexInDoc,
      };
    }

    // Fallback: If no card found in viewport, pick first displayed sentence if available
    if (displaySentences.length > 0) {
      const first = displaySentences[0];
      const el = window.document.getElementById(`sentence-card-${first.id}`);
      if (el) {
        const docIdx = document.sentences.findIndex((item) => item.id === first.id);
        return {
          sentenceId: first.id,
          topOffset: el.getBoundingClientRect().top,
          indexInDoc: docIdx !== -1 ? docIdx : 0,
        };
      }
    }

    return null;
  };

  /**
   * Restores scroll position so that the anchored sentence card remains pinned in the exact
   * same relative visual viewport position after switching between Compact and Standard modes.
   */
  const restoreScrollAnchor = (anchor: ScrollAnchorData) => {
    if (typeof window === "undefined") return;

    let targetEl = window.document.getElementById(`sentence-card-${anchor.sentenceId}`);

    // If exact card is missing (e.g. muted sentence hidden when switching to compact), find nearest visible card
    if (!targetEl && displaySentences.length > 0 && document?.sentences) {
      let closestSentence = displaySentences[0];
      let minDiff = Infinity;
      for (const s of displaySentences) {
        const sDocIdx = document.sentences.findIndex((item) => item.id === s.id);
        if (sDocIdx !== -1) {
          const diff = Math.abs(sDocIdx - anchor.indexInDoc);
          if (diff < minDiff) {
            minDiff = diff;
            closestSentence = s;
          }
        }
      }
      if (closestSentence) {
        targetEl = window.document.getElementById(`sentence-card-${closestSentence.id}`);
      }
    }

    if (!targetEl) return;

    const navbarEl = window.document.getElementById("app-navbar");
    const toolbarEl = window.document.getElementById("reader-toolbar");

    const navHeight = navbarEl
      ? navbarEl.getBoundingClientRect().height
      : window.innerWidth < 640
      ? 56
      : 64;
    const toolHeight = toolbarEl ? toolbarEl.getBoundingClientRect().height : 56;
    const totalHeaderOffset = navHeight + toolHeight;
    const viewportHeight = window.innerHeight || 800;

    // Ensure the card is visible below sticky headers and above viewport bottom
    const minSafeTop = totalHeaderOffset + 8;
    const maxSafeTop = Math.max(minSafeTop, viewportHeight - 120);

    let desiredTop = anchor.topOffset;
    if (desiredTop < minSafeTop) {
      desiredTop = minSafeTop;
    } else if (desiredTop > maxSafeTop) {
      desiredTop = maxSafeTop;
    }

    const currentRect = targetEl.getBoundingClientRect();
    const deltaY = currentRect.top - desiredTop;

    if (Math.abs(deltaY) > 1) {
      const targetScrollY = Math.max(0, window.scrollY + deltaY);
      window.scrollTo({
        top: targetScrollY,
        behavior: "instant" as ScrollBehavior,
      });
    }
  };

  // If cardLayoutMode changed via props, ensure anchor is captured before new layout mounts
  if (prevCardLayoutModeRef.current !== cardLayoutMode) {
    if (!scrollAnchorRef.current) {
      scrollAnchorRef.current = captureScrollAnchor();
    }
    prevCardLayoutModeRef.current = cardLayoutMode;
  }

  // Preserve scroll anchoring synchronously on card layout change and check subcomponent frames
  useLayoutEffect(() => {
    if (scrollAnchorRef.current) {
      const anchor = scrollAnchorRef.current;
      restoreScrollAnchor(anchor);

      const raf1 = requestAnimationFrame(() => {
        restoreScrollAnchor(anchor);
        const raf2 = requestAnimationFrame(() => {
          restoreScrollAnchor(anchor);
          scrollAnchorRef.current = null;
        });
        return () => cancelAnimationFrame(raf2);
      });

      return () => cancelAnimationFrame(raf1);
    }
  }, [cardLayoutMode]);

  /**
   * Toggles between Compact (read-only cards) and Standard view modes while preserving
   * viewport scroll anchoring so the currently focused or visible card remains pinned.
   */
  const toggleCompactMode = () => {
    // 1. Capture the scroll anchor position BEFORE stopping audio or mutating layout state
    const anchor = captureScrollAnchor();
    scrollAnchorRef.current = anchor;

    // 2. Stop active playback cleanly
    handleStop();

    // 3. Toggle and persist mode
    const nextMode: CardLayoutMode = isCompactMode ? "standard" : "compact";
    try {
      localStorage.setItem("mandarin_compact_card_mode", String(nextMode === "compact"));
    } catch (e) {
      console.error("Failed to persist compact mode", e);
    }
    setInternalCardLayoutMode(nextMode);
    onToggleCardLayoutMode?.(nextMode);
  };

  // Check whether any search query or sentence filter toggle is actively restricting the view
  const hasActiveFiltersOrSearch = useMemo(() => {
    return Boolean(
      searchQuery.trim() !== "" ||
      filterStarredOnly ||
      filterTaggedOnly ||
      filterHasNotesOnly ||
      filterUnderlineOnly ||
      testedFilterMode !== "all" ||
      quizStatusFilterMode !== "all" ||
      filterMuteMode !== "all" ||
      selectedChapterFilters.length > 0 ||
      selectedClassFilters.length > 0 ||
      selectedVocabFilters.length > 0 ||
      selectedSyntaxFilters.length > 0 ||
      sortMode !== "original"
    );
  }, [
    searchQuery,
    filterStarredOnly,
    filterTaggedOnly,
    filterHasNotesOnly,
    filterUnderlineOnly,
    testedFilterMode,
    quizStatusFilterMode,
    filterMuteMode,
    selectedChapterFilters,
    selectedClassFilters,
    selectedVocabFilters,
    selectedSyntaxFilters,
    sortMode,
  ]);

  // Clears all active search inputs and resets filter toggles back to default state,
  // clears/nulls index synchronization between Practice Card mode and the main sentence card list,
  // and automatically scrolls to and focuses the very first card.
  const handleResetAllFilters = () => {
    handleStop();
    setSearchQuery("");
    setFilterStarredOnly(false);
    setFilterTaggedOnly(false);
    setFilterHasNotesOnly(false);
    setFilterUnderlineOnly(false);
    setTestedFilterMode("all");
    setQuizStatusFilterMode("all");
    setIsQuizStatusFilterOpen(false);
    setFilterMuteMode("all");
    setSelectedChapterFilters([]);
    setSelectedClassFilters([]);
    setSelectedVocabFilters([]);
    setSelectedSyntaxFilters([]);
    setSortMode("original");
    setShuffleSeed(0);

    // Clear and null index synchronization between Practice Card mode and main sentence card list
    if (onClearActiveCardId) onClearActiveCardId();
    if (onClearTargetScrollSentenceId) onClearTargetScrollSentenceId();
    setLastPlayedIdx(null);

    try {
      localStorage.removeItem("mandarin_active_card_id");
      localStorage.removeItem("mandarin_practice_last_sentence_id");
      localStorage.removeItem("mandarin_last_active_sentence_id");
      localStorage.removeItem("mandarin_active_card_badge");
      localStorage.removeItem("mandarin_active_card_import_num");
      localStorage.removeItem("mandarin_active_card_text");
      if (document?.id) {
        localStorage.removeItem(`mandarin_last_sentence_${document.id}`);
      }
    } catch (e) {
      console.error("Failed to clear practice card synchronization keys:", e);
    }

    // Automatically scroll to position the very first card (Index 0) at the top of the list view and focus it
    const firstSentence = document?.sentences && document.sentences.length > 0 ? document.sentences[0] : null;
    if (firstSentence) {
      setActiveSentenceIdx(0);
      setLastPlayedIdx(0);
      setFocusedSentenceCardId(firstSentence.id);

      try {
        if (document?.id) {
          localStorage.setItem(
            `mandarin_last_sentence_${document.id}`,
            JSON.stringify({
              sentenceId: firstSentence.id,
              index: 0,
              timestamp: Date.now(),
            })
          );
        }
      } catch (e) {
        console.error("Failed to save last sentence index on reset:", e);
      }

      // Calculate target Y position so Card 0 is positioned at the top of the list view beneath sticky headers
      const navbarEl = window.document.getElementById("app-navbar");
      const toolbarEl = window.document.getElementById("reader-toolbar");
      const navHeight = navbarEl ? navbarEl.getBoundingClientRect().height : (window.innerWidth < 640 ? 56 : 64);
      const toolHeight = toolbarEl ? toolbarEl.getBoundingClientRect().height : 56;
      const totalHeaderOffset = navHeight + toolHeight;

      const cardEl =
        window.document.getElementById(`sentence-card-${firstSentence.id}`) ||
        (window.document.querySelector('[data-import-index="1"]') as HTMLElement | null);

      let targetY = 0;
      if (cardEl) {
        const rect = cardEl.getBoundingClientRect();
        targetY = Math.max(0, Math.round(window.scrollY + rect.top - totalHeaderOffset));
      }

      // Automated scroll to position the very first card (Index 0) at the top of the list view
      window.scrollTo({
        top: targetY,
        behavior: "smooth",
      });

      // Update screen-reader announcement
      const importNumber = getSentenceImportIndex(firstSentence, 0);
      setSrAnnouncement(`Sentence ${importNumber} focused: ${firstSentence.text}`);

      // Ensure focus on the very first card container once mounted, preventing scroll disruptions
      requestAnimationFrame(() => {
        const targetCardEl =
          window.document.getElementById(`sentence-card-${firstSentence.id}`) ||
          (window.document.querySelector('[data-import-index="1"]') as HTMLElement | null);
        if (targetCardEl) {
          targetCardEl.focus({ preventScroll: true });
        } else {
          setTimeout(() => {
            const retryEl =
              window.document.getElementById(`sentence-card-${firstSentence.id}`) ||
              (window.document.querySelector('[data-import-index="1"]') as HTMLElement | null);
            if (retryEl) {
              retryEl.focus({ preventScroll: true });
            }
          }, 60);
        }
      });
    } else {
      setActiveSentenceIdx(null);
      setLastPlayedIdx(null);
      setFocusedSentenceCardId(null);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handleConfirmDeleteSentence = () => {
    if (sentenceToDelete) {
      handleStop();
      if (onDeleteSentence) {
        onDeleteSentence(sentenceToDelete.id);
      }
      setSentenceToDelete(null);
    }
  };

  // Preload cached translations on document load or changes
  useEffect(() => {
    if (!document?.sentences || document.sentences.length === 0) return;

    const initialTranslations: Record<string, string> = {};
    const uncachedTexts: string[] = [];

    document.sentences.forEach((sentence) => {
      const mandarinText =
        sentence.words && sentence.words.length > 0
          ? sentence.words.map((w) => w.char).join("")
          : sentence.text;
      const initialTrans =
        sentence.englishTranslation ||
        sentence.translation ||
        translationService.getCached(mandarinText) ||
        "";

      if (initialTrans) {
        initialTranslations[sentence.id] = initialTrans;
      } else if (mandarinText) {
        uncachedTexts.push(mandarinText);
      }
    });

    // Prefetch all distinct individual vocabulary words into local fast cache
    const allWordsInDoc: string[] = [];
    document.sentences.forEach((s) => {
      if (s.words) {
        s.words.forEach((w) => {
          if (w.char && w.char.trim()) {
            allWordsInDoc.push(w.char.trim());
          }
        });
      }
    });
    if (allWordsInDoc.length > 0) {
      translationService.prefetchBatch(Array.from(new Set(allWordsInDoc)));
    }

    setTranslations((prev) => {
      const updated = { ...prev, ...initialTranslations };
      return updated;
    });

    // Background pre-fetch for any remaining uncached sentences to guarantee instant responses
    if (uncachedTexts.length > 0) {
      const timer = setTimeout(() => {
        translationService.translateBatch(uncachedTexts).then((batchResults) => {
          if (Object.keys(batchResults).length > 0) {
            setTranslations((prev) => {
              const updated = { ...prev };
              document.sentences.forEach((s) => {
                const text = s.words && s.words.length > 0 ? s.words.map((w) => w.char).join("") : s.text;
                if (batchResults[text] && !updated[s.id]) {
                  updated[s.id] = batchResults[text];
                }
              });
              return updated;
            });
          }
        }).catch((e) => console.debug("Background prefetch caught:", e));
      }, 500);

      return () => clearTimeout(timer);
    }
  }, [document?.id, document?.sentences]);

  // Bulk show / hide all translations triggered from Options dropdown toggle switch
  useEffect(() => {
    if (!document?.sentences || document.sentences.length === 0) return;

    if (showAllTranslations) {
      const nextVisible: Record<string, boolean> = {};
      const nextTranslations: Record<string, string> = { ...translations };
      const uncachedTexts: string[] = [];

      document.sentences.forEach((sentence) => {
        nextVisible[sentence.id] = true;

        const mandarinText =
          sentence.words && sentence.words.length > 0
            ? sentence.words.map((w) => w.char).join("")
            : sentence.text;

        const existingTrans =
          translations[sentence.id] ||
          sentence.englishTranslation ||
          sentence.translation ||
          translationService.getCached(mandarinText);

        if (existingTrans) {
          nextTranslations[sentence.id] = existingTrans;
        } else if (mandarinText && !uncachedTexts.includes(mandarinText)) {
          uncachedTexts.push(mandarinText);
        }
      });

      setVisibleTranslations(nextVisible);
      setTranslations(nextTranslations);

      if (uncachedTexts.length > 0) {
        translationService
          .translateBatch(uncachedTexts)
          .then((batchResults) => {
            if (Object.keys(batchResults).length > 0) {
              setTranslations((prev) => {
                const updated = { ...prev };
                document.sentences.forEach((s) => {
                  const text =
                    s.words && s.words.length > 0
                      ? s.words.map((w) => w.char).join("")
                      : s.text;
                  if (batchResults[text] && !updated[s.id]) {
                    updated[s.id] = batchResults[text];
                  }
                });
                return updated;
              });
            }
          })
          .catch((e) => console.debug("Bulk show translation batch error:", e));
      }
    } else {
      const nextVisible: Record<string, boolean> = {};
      document.sentences.forEach((sentence) => {
        nextVisible[sentence.id] = false;
      });
      setVisibleTranslations(nextVisible);

      // Stop any active bilingual playback if translations are turned off
      if (isPlayingBilingualRef.current) {
        handleStop();
      }
    }
  }, [showAllTranslations, document?.id, document?.sentences]);

  const handleTranslateSentence = async (sentence: Sentence) => {
    if (translations[sentence.id]) {
      // Toggle visibility if already translated
      setVisibleTranslations((prev) => ({
        ...prev,
        [sentence.id]: prev[sentence.id] === false ? true : false,
      }));
      return;
    }

    // Extract strictly the Mandarin Chinese characters (汉字) for translation, avoiding pinyin
    const mandarinText = sentence.words && sentence.words.length > 0
      ? sentence.words.map((w) => w.char).join("")
      : sentence.text;

    // Check synchronous cache first (0ms instant response)
    const cached = translationService.getCached(mandarinText);
    if (cached) {
      setTranslations((prev) => ({ ...prev, [sentence.id]: cached }));
      setVisibleTranslations((prev) => ({ ...prev, [sentence.id]: true }));
      return;
    }

    setLoadingTranslations((prev) => ({ ...prev, [sentence.id]: true }));
    setVisibleTranslations((prev) => ({ ...prev, [sentence.id]: true }));

    const fallbackKeywords = sentence.words
      ? sentence.words.map((w) => w.meaning).filter(Boolean).join(" ")
      : "";

    try {
      const result = await translationService.translate(mandarinText, fallbackKeywords);
      setTranslations((prev) => ({ ...prev, [sentence.id]: result }));
    } catch (err) {
      console.error("Failed to translate sentence:", err);
      setTranslations((prev) => ({
        ...prev,
        [sentence.id]: fallbackKeywords || "Translation unavailable",
      }));
    } finally {
      setLoadingTranslations((prev) => ({ ...prev, [sentence.id]: false }));
    }
  };

  const getFontSizeClasses = () => {
    switch (fontSize) {
      case "xs":
        return { char: "text-xl sm:text-2xl", pinyin: "text-xs sm:text-sm" };
      case "sm":
        return { char: "text-2xl sm:text-3xl", pinyin: "text-sm sm:text-base" };
      case "base":
        return { char: "text-3xl sm:text-4xl", pinyin: "text-base sm:text-lg" };
      case "lg":
      case "xl":
      default:
        return { char: "text-4xl sm:text-5xl", pinyin: "text-lg sm:text-xl" };
    }
  };

  const getCompactFontSizeClasses = () => {
    switch (compactFontSize) {
      case "xs":
        return { char: "text-xs sm:text-sm", pinyin: "text-[10px] sm:text-xs" };
      case "sm":
        return { char: "text-sm sm:text-base", pinyin: "text-[11px] sm:text-xs" };
      case "base":
        return { char: "text-base sm:text-lg", pinyin: "text-xs sm:text-sm" };
      case "lg":
      case "xl":
      default:
        return { char: "text-lg sm:text-xl", pinyin: "text-sm sm:text-base" };
    }
  };

  const fontSizes = getFontSizeClasses();
  const compactFontSizes = getCompactFontSizeClasses();

  // Focus Mode current sentence and navigation calculations
  const currentFocusIdx = Math.max(
    0,
    Math.min(activeSentenceIdx ?? lastPlayedIdx ?? 0, displaySentences.length - 1)
  );

  const focusSentence = displaySentences[currentFocusIdx] || null;

  const handlePlayFocusSentence = (
    idx: number = currentFocusIdx,
    rateOverride?: number
  ) => {
    abortActiveRecording();
    stopComparePlayback(false);
    clearPauseTimers();
    const sentence = displaySentences[idx];
    if (!sentence) return;

    setIsPlayingAll(false);
    setIsPaused(false);
    setActiveSentenceIdx(idx);
    saveLastPlayedIndex(idx);
    setIsFocusPlaying(true);

    const rate =
      rateOverride !== undefined
        ? rateOverride
        : isFocusSlow
        ? Math.max(0.5, Math.min(0.7, settings.rate * 0.75))
        : settings.rate;

    ttsEngine.speak(sentence.text, {
      rate,
      pitch: settings.pitch,
      preservePitch: settings.preservePitch ?? true,
      gender: settings.mandarinGender ?? "auto",
      voiceName: settings.voiceName,
      onEnd: () => {
        setIsFocusPlaying(false);
        if (isFocusLoopingRef.current) {
          focusLoopTimeoutRef.current = setTimeout(() => {
            if (isFocusLoopingRef.current) {
              handlePlayFocusSentence(idx, rateOverride);
            }
          }, 1200);
        }
      },
      onError: () => {
        setIsFocusPlaying(false);
      },
    });
  };

  const handleStopFocusPlayback = () => {
    abortActiveRecording();
    stopComparePlayback(false);
    clearPauseTimers();
    ttsEngine.stop();
    setIsFocusPlaying(false);
  };

  const handleFocusPrev = () => {
    if (currentFocusIdx > 0) {
      handleStopFocusPlayback();
      const target = currentFocusIdx - 1;
      saveLastPlayedIndex(target);
    }
  };

  const handleFocusNext = () => {
    if (currentFocusIdx < displaySentences.length - 1) {
      handleStopFocusPlayback();
      const target = currentFocusIdx + 1;
      saveLastPlayedIndex(target);
    }
  };

  // Focus Mode Keyboard Navigation & Actions
  useEffect(() => {
    if (!isFocusMode) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === "Escape") {
        e.preventDefault();
        handleStopFocusPlayback();
        onToggleFocusMode?.();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        handleFocusPrev();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        handleFocusNext();
      } else if (e.key === " " || e.code === "Space") {
        e.preventDefault();
        if (isFocusPlaying || ttsEngine.isSpeaking()) {
          handleStopFocusPlayback();
        } else {
          handlePlayFocusSentence(currentFocusIdx);
        }
      } else if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        if (focusSentence) {
          handleStopFocusPlayback();
          onOpenPronunciationStudio({
            ...focusSentence,
            englishTranslation:
              translations[focusSentence.id] ||
              focusSentence.englishTranslation ||
              focusSentence.translation ||
              translationService.getCached(focusSentence.text),
          });
        }
      } else if (e.key === "t" || e.key === "T") {
        e.preventDefault();
        if (focusSentence) {
          handleTranslateSentence(focusSentence);
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    isFocusMode,
    currentFocusIdx,
    focusSentence,
    displaySentences,
    isFocusPlaying,
    isFocusSlow,
    settings,
  ]);

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-slate-50/50 dark:bg-slate-950 relative">
      {isFocusMode ? (
        /* ================= FOCUS MODE: SINGLE SENTENCE CONCENTRATION STAGE ================= */
        <div className="flex-1 max-w-4xl mx-auto w-full px-2.5 py-2 sm:px-6 sm:py-6 flex flex-col justify-start sm:justify-center animate-in fade-in zoom-in-95 duration-200">
          {/* Focus Mode Navigation & Info Bar */}
          {!isControlsHidden && (
            <div className="w-full mb-1.5 sm:mb-3 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 sm:gap-2">
                <span className="inline-flex items-center gap-1 sm:gap-1.5 px-2.5 py-0.5 sm:px-3 sm:py-1 rounded-full bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 font-bold text-[11px] sm:text-xs border border-rose-200 dark:border-rose-800 shadow-2xs">
                  <Focus className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-rose-500 animate-pulse" />
                  <span>Focus Mode</span>
                </span>
                <span className="font-bold text-slate-600 dark:text-slate-300 text-[11px] sm:text-xs">
                  Sentence {currentFocusIdx + 1} of {displaySentences.length}
                </span>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2">
                {onToggleFocusMode && (
                  <button
                    onClick={() => {
                      handleStopFocusPlayback();
                      onToggleFocusMode();
                    }}
                    className="flex items-center gap-1 sm:gap-1.5 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-lg sm:rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] sm:text-xs font-bold border border-slate-200 dark:border-slate-700 transition-all shadow-xs cursor-pointer active:scale-95"
                    title="Exit Focus Mode (Esc)"
                  >
                    <Minimize2 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                    <span>Exit Focus</span>
                    <kbd className="hidden sm:inline-block ml-1 text-[10px] px-1.5 py-0.2 rounded bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 font-mono">
                      Esc
                    </kbd>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Progress Bar */}
          {!isControlsHidden && (
            <div className="w-full bg-slate-200 dark:bg-slate-800 h-1 sm:h-1.5 rounded-full overflow-hidden mb-2 sm:mb-4 shadow-inner">
              <div
                className="bg-gradient-to-r from-rose-500 via-rose-600 to-amber-500 h-full transition-all duration-300 ease-out"
                style={{
                  width: `${((currentFocusIdx + 1) / displaySentences.length) * 100}%`,
                }}
              />
            </div>
          )}

          {/* Focus Card */}
          {focusSentence ? (
            <div className="w-full bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl border-2 border-rose-500/50 dark:border-rose-500/60 shadow-lg sm:shadow-xl p-3.5 sm:p-6 md:p-8 space-y-2.5 sm:space-y-4 relative">
              {/* Top Meta Details Row */}
              {!isControlsHidden && (
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-1.5 sm:pb-2.5">
                  <div className="flex items-center gap-1.5 sm:gap-2">
                    <span className="text-[11px] sm:text-xs font-mono font-extrabold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-md sm:rounded-lg border border-rose-200 dark:border-rose-800">
                      Sentence #{getSentenceImportIndex(focusSentence, currentFocusIdx)}
                    </span>
                    {(focusSentence.chapterNumber || focusSentence.classNumber) && (
                      <span className="text-[11px] sm:text-xs font-semibold px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-md sm:rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                        {focusSentence.chapterNumber ? `Ch.${focusSentence.chapterNumber} ` : ""}
                        {focusSentence.classNumber ? `Class ${focusSentence.classNumber}` : ""}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {/* Quiz Exclude Toggle */}
                    {onToggleExcludeQuizSentence && (
                      <button
                        type="button"
                        onClick={() => {
                          if (focusSentence) {
                            onToggleExcludeQuizSentence(focusSentence);
                          }
                        }}
                        className={`flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg sm:rounded-xl text-xs font-semibold transition-all border cursor-pointer ${
                          focusSentence.excludeFromQuiz
                            ? "bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/80 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-700 shadow-2xs"
                            : "bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                        }`}
                        title={
                          focusSentence.excludeFromQuiz
                            ? "Excluded from all sentence quizzes (Click to include in quizzes)"
                            : "Exclude sentence from all sentence quizzes (still readable and playable)"
                        }
                      >
                        <Ban
                          className={`w-3.5 h-3.5 ${
                            focusSentence.excludeFromQuiz
                              ? "text-amber-600 dark:text-amber-400"
                              : "text-slate-500 dark:text-slate-400"
                          }`}
                        />
                        <span>{focusSentence.excludeFromQuiz ? "Quiz Off" : "Exclude Quiz"}</span>
                      </button>
                    )}

                    {/* Mute / Unmute Toggle */}
                    {onToggleMuteSentence && (
                      <button
                        onClick={() => {
                          if (focusSentence) {
                            if (activeSentenceIdx === currentFocusIdx) {
                              handleStopFocusPlayback();
                            }
                            onToggleMuteSentence(focusSentence);
                          }
                        }}
                        className={`flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg sm:rounded-xl text-xs font-semibold transition-all border cursor-pointer ${
                          focusSentence.isMuted
                            ? "bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/80 text-blue-700 dark:text-blue-300 border-blue-300 dark:border-blue-700 shadow-2xs"
                            : "bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                        }`}
                        title={focusSentence.isMuted ? "Unmute sentence" : "Mute sentence"}
                      >
                        {focusSentence.isMuted ? (
                          <>
                            <VolumeX className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                            <span>Unmute</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
                            <span>Mute</span>
                          </>
                        )}
                      </button>
                    )}

                    {/* Edit Sentence */}
                    <button
                      disabled={isDetached}
                      onClick={() => {
                        if (isDetached) return;
                        handleStopFocusPlayback();
                        setEditingSentence(focusSentence);
                        setEditingSentenceIdx(currentFocusIdx);
                      }}
                      className={`p-1.5 sm:p-2 rounded-lg sm:rounded-xl border transition-all ${
                        isDetached
                          ? "bg-slate-100 dark:bg-slate-800 text-slate-300 dark:text-slate-600 border-slate-200 dark:border-slate-800 opacity-40 cursor-not-allowed"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 border-slate-200 dark:border-slate-700 cursor-pointer"
                      }`}
                      title={
                        isDetached
                          ? "Card editing locked in Read-Only Detach mode"
                          : "Edit Mandarin sentence text, Pinyin, translation, and notes"
                      }
                    >
                      <Edit3 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    </button>

                    {/* Star Status (Read-Only) */}
                    <div
                      className={`p-1.5 sm:p-2 rounded-lg sm:rounded-xl select-none cursor-default transition-all ${
                        isSentenceStarred(focusSentence)
                          ? "bg-amber-100 dark:bg-amber-950/80 text-amber-500 border border-amber-300 dark:border-amber-700 shadow-xs"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-slate-700"
                      }`}
                      title={
                        isSentenceStarred(focusSentence)
                          ? "Starred sentence (Review Later)"
                          : "Not starred"
                      }
                      aria-label={
                        isSentenceStarred(focusSentence)
                          ? "Starred sentence"
                          : "Unstarred sentence"
                      }
                    >
                      <Star
                        className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${
                          isSentenceStarred(focusSentence)
                            ? "fill-amber-400 text-amber-500"
                            : ""
                        }`}
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Chinese Character & Pinyin Display */}
              <div className="flex flex-wrap items-end justify-center gap-x-2 sm:gap-x-4 md:gap-x-6 gap-y-2 sm:gap-y-4 py-1.5 sm:py-3 min-h-0">
                {groupWordsWithPunctuation(
                  isDetached ? detachCompoundWords(focusSentence.words) : focusSentence.words
                ).map((unit) => {
                  if (unit.isStandalonePunctuation && unit.standaloneText) {
                    return (
                      <span
                        key={unit.id}
                        className={`${fontSizes.char} font-bold text-slate-700 dark:text-slate-300 select-none leading-none mb-0.5`}
                      >
                        {unit.standaloneText}
                      </span>
                    );
                  }

                  if (!unit.word) return null;
                  const word = unit.word;
                  const showPinyin = settings.pinyinDisplay !== "none" && word.pinyin;
                  const toneColorClass = settings.toneColoring
                    ? getToneColorClass(word.toneNumber)
                    : "text-slate-900 dark:text-white font-medium";

                  const isSavedVocab = Boolean(
                    savedWords &&
                      savedWords.length > 0 &&
                      word.char.trim() &&
                      savedWords.some((sw) => {
                        const saved = sw.word.trim();
                        const char = word.char.trim();
                        if (!saved || !char) return false;
                        return saved === char;
                      })
                  );

                  const isFilteredVocab = isWordMatchingFilter(
                    word.char || (word as any).word,
                    selectedVocabFilters
                  );

                  const isCompoundWord =
                    (word.charDetails && word.charDetails.length >= 2) ||
                    (Array.from(word.char.trim()).length >= 2 && /[\u4e00-\u9fa5]/.test(word.char));
                  const isCustom =
                    isCustomCompoundWord(word.char) ||
                    !!word.isCustomCompound ||
                    !!getCustomCompoundEntryByWord(word.char, false);
                  const isUnregisteredCompound = isCompoundWord && !isCustom;
                  const cleanFocusWordChar = (word.char || "").trim();
                  const focusCompoundReferenceHref = cleanFocusWordChar
                    ? compoundReferenceUrlsMap.get(cleanFocusWordChar)
                    : undefined;
                  const hasFocusCompoundReferenceUrl = Boolean(focusCompoundReferenceHref);
                  const wordEnglish = resolveWordEnglishTranslation(word);

                  return (
                    <div key={unit.id} className="inline-flex items-end flex-nowrap shrink-0">
                      {unit.leadingPunctuation && (
                        <span
                          className={`${fontSizes.char} font-bold text-slate-700 dark:text-slate-300 select-none leading-none mb-0.5 mr-0.5`}
                        >
                          {unit.leadingPunctuation}
                        </span>
                      )}

                      <div
                        onClick={() => {
                          if (isDetached) return;
                          onSelectWord(word, focusSentence.text);
                        }}
                        onMouseEnter={() => {
                          if (!isDetached) handleWordHoverLookup(word);
                        }}
                        onPointerEnter={() => {
                          if (!isDetached) handleWordHoverLookup(word);
                        }}
                        data-saved-vocab={isSavedVocab ? "true" : undefined}
                        data-filtered-vocab={isFilteredVocab ? "true" : undefined}
                        data-has-reference-link={!isCompactMode && hasFocusCompoundReferenceUrl ? "true" : undefined}
                        className={`group/word flex flex-col items-center transition-all relative ${
                          isDetached
                            ? "cursor-default select-text"
                            : "cursor-pointer hover:z-40 hover:scale-115 active:scale-95"
                        } ${
                          isFilteredVocab
                            ? "bg-emerald-100 dark:bg-emerald-950/80 border-2 border-emerald-500 dark:border-emerald-400 text-emerald-950 dark:text-emerald-100 px-2 sm:px-3 py-1 sm:py-1.5 rounded-xl sm:rounded-2xl shadow-md ring-2 ring-emerald-500/40"
                            : isSavedVocab
                            ? "bg-amber-300 dark:bg-amber-400/30 border border-amber-400 dark:border-amber-400/60 px-2 sm:px-3 py-1 sm:py-1.5 rounded-xl sm:rounded-2xl shadow-xs ring-1 sm:ring-2 ring-amber-400/50"
                            : "px-1 py-0.5 hover:bg-slate-100 dark:hover:bg-slate-800/60 rounded-lg sm:rounded-xl"
                        }`}
                      >
                        {!isCompactMode && hasFocusCompoundReferenceUrl && settings.pinyinDisplay === "above" && showPinyin && (
                          <span
                            data-testid="word-reference-link-indicator"
                            aria-label="Has Reference Link in Custom Compound Dictionary"
                            title={`Reference Link: ${focusCompoundReferenceHref}`}
                            className="pointer-events-none select-none absolute -top-1.5 -right-1.5 inline-flex items-center justify-center z-20"
                          >
                            <Check
                              className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-emerald-600 dark:text-emerald-400 drop-shadow-[0_1px_1px_rgba(255,255,255,0.95)] dark:drop-shadow-[0_1px_1px_rgba(15,23,42,0.95)]"
                              strokeWidth={3.25}
                            />
                          </span>
                        )}
                        {/* Compact Word Hover Tooltip - English Translation Only */}
                        {wordEnglish && (
                          <span
                            role="tooltip"
                            className="pointer-events-none absolute bottom-full mb-1 left-1/2 -translate-x-1/2 opacity-0 group-hover/word:opacity-100 transition-opacity duration-150 z-50 whitespace-nowrap max-w-[200px] sm:max-w-xs truncate rounded bg-amber-100 dark:bg-amber-200 text-amber-950 dark:text-slate-950 px-1.5 py-0.5 text-[10px] sm:text-[11px] font-semibold leading-tight shadow-md border border-amber-300 dark:border-amber-400 select-none"
                          >
                            {wordEnglish}
                          </span>
                        )}
                        {/* Pinyin Above */}
                        {settings.pinyinDisplay === "above" && showPinyin && (
                          <span
                            className={`${fontSizes.pinyin} font-sans font-bold tracking-wider ${
                              isFilteredVocab
                                ? "text-emerald-950 dark:text-emerald-200 font-bold"
                                : isSavedVocab
                                ? "text-amber-950 dark:text-amber-200 font-bold"
                                : settings.toneColoring
                                ? getToneColorClass(word.toneNumber)
                                : "text-slate-700 dark:text-slate-200"
                            } mb-0.5 sm:mb-1`}
                          >
                            {word.pinyin}
                          </span>
                        )}

                        {/* Character */}
                        <span
                          data-saved-vocab={isSavedVocab ? "true" : undefined}
                          data-filtered-vocab={isFilteredVocab ? "true" : undefined}
                          className={`relative ${fontSizes.char} font-black leading-none ${
                            isFilteredVocab
                              ? "text-emerald-950 dark:text-emerald-100 font-extrabold"
                              : isSavedVocab && !settings.toneColoring
                              ? "text-amber-950 dark:text-amber-100 font-extrabold"
                              : toneColorClass
                          } tracking-widest ${
                            !isCompactMode && isWordTestedInWordsMode(word.char)
                              ? "underline decoration-emerald-500 dark:decoration-emerald-400 decoration-2 underline-offset-4"
                              : isUnregisteredCompound && !isFilteredVocab
                              ? "underline decoration-red-500 decoration-2 underline-offset-4"
                              : ""
                          }`}
                        >
                          {!isCompactMode && hasFocusCompoundReferenceUrl && !(settings.pinyinDisplay === "above" && showPinyin) && (
                            <span
                              data-testid="word-reference-link-indicator"
                              aria-label="Has Reference Link in Custom Compound Dictionary"
                              title={`Reference Link: ${focusCompoundReferenceHref}`}
                              className="pointer-events-none select-none absolute -top-2.5 -right-2 inline-flex items-center justify-center z-20"
                            >
                              <Check
                                className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-emerald-600 dark:text-emerald-400 drop-shadow-[0_1px_1px_rgba(255,255,255,0.95)] dark:drop-shadow-[0_1px_1px_rgba(15,23,42,0.95)]"
                                strokeWidth={3.25}
                              />
                            </span>
                          )}
                          {word.char}
                        </span>

                        {/* Pinyin Below */}
                        {settings.pinyinDisplay === "below" && showPinyin && (
                          <span
                            className={`${fontSizes.pinyin} font-sans font-bold tracking-wider ${
                              isFilteredVocab
                                ? "text-emerald-950 dark:text-emerald-200 font-bold"
                                : isSavedVocab
                                ? "text-amber-950 dark:text-amber-200 font-bold"
                                : settings.toneColoring
                                ? getToneColorClass(word.toneNumber)
                                : "text-slate-700 dark:text-slate-200"
                            } mt-0.5 sm:mt-1`}
                          >
                            {word.pinyin}
                          </span>
                        )}
                      </div>

                      {unit.trailingPunctuation && (
                        <span
                          className={`${fontSizes.char} font-bold text-slate-700 dark:text-slate-300 select-none leading-none mb-0.5 ml-0 sm:ml-0.5`}
                        >
                          {unit.trailingPunctuation}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Editable Sentence English Translation Field */}
              <SentenceTranslationField
                sentenceId={focusSentence.id}
                chineseText={
                  focusSentence.words && focusSentence.words.length > 0
                    ? focusSentence.words.map((w) => w.char).join("")
                    : focusSentence.text
                }
                pinyinText={focusSentence.pinyin}
                initialTranslation={
                  translations[focusSentence.id] ||
                  focusSentence.englishTranslation ||
                  focusSentence.translation
                }
                isVisible={visibleTranslations[focusSentence.id] !== false}
                onToggleVisible={() => handleTranslateSentence(focusSentence)}
                onUpdateTranslation={(id, newTrans) => {
                  setTranslations((prev) => ({ ...prev, [id]: newTrans }));
                  onUpdateSentenceTranslation?.(id, newTrans);
                }}
                readOnly={isDetached}
                className="mt-1 sm:mt-2"
              />

              {/* Editable Sentence Notes Field directly underneath English Translation */}
              <SentenceNotesField
                sentenceId={focusSentence.id}
                notes={focusSentence.notes}
                onUpdateNotes={onUpdateSentenceNotes}
                readOnly={isDetached}
                className="mt-1 sm:mt-2"
              />

              {/* Pronunciation & Audio Practice Control Command Center */}
              {!isControlsHidden && (
                <div className="p-2.5 sm:p-4 rounded-xl sm:rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 space-y-2.5 sm:space-y-3">
                  {/* AI Speech & Pronunciation Studio + Example Phrases */}
                  <div className="flex items-center justify-center gap-2 flex-wrap">
                    <button
                      onClick={() => {
                        handleStopFocusPlayback();
                        onOpenPronunciationStudio({
                          ...focusSentence,
                          englishTranslation:
                            translations[focusSentence.id] ||
                            focusSentence.englishTranslation ||
                            focusSentence.translation ||
                            translationService.getCached(focusSentence.text),
                        });
                      }}
                      className="flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl bg-gradient-to-r from-rose-600 to-rose-700 hover:from-rose-700 hover:to-rose-800 text-white font-bold text-xs shadow-xs sm:shadow-md shadow-rose-600/30 transition-all hover:scale-105 active:scale-95 cursor-pointer"
                      title="Open AI Pronunciation Studio to record and analyze speech tones (Press M)"
                    >
                      <Mic className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                      <span className="hidden xs:inline">AI Pronunciation Studio (M)</span>
                      <span className="inline xs:hidden">AI Studio (M)</span>
                    </button>

                    <button
                      onClick={() => {
                        setSelectedExampleSentence(focusSentence);
                        setSelectedExampleSentenceIdx(currentFocusIdx);
                      }}
                      className="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 hover:text-indigo-600 text-xs font-bold border border-slate-200 dark:border-slate-700 shadow-xs transition-colors cursor-pointer"
                      title="Generate 3 practical example sentences using vocabulary from this sentence"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                      <span>Examples</span>
                    </button>

                    <button
                      id="btn-variants-focus-sentence"
                      onClick={() => {
                        setVariantsTargetSentence(focusSentence);
                        setVariantsTargetSentenceIdx(currentFocusIdx);
                      }}
                      className="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 hover:text-indigo-600 text-xs font-bold border border-slate-200 dark:border-slate-700 shadow-xs transition-colors cursor-pointer"
                      title="Show 2–3 natural ways to say this sentence (Everyday Casual, Concise/Idiomatic, Polite/Formal)"
                    >
                      <GitBranch className="w-3.5 h-3.5 text-indigo-500" />
                      <span>Variants</span>
                    </button>

                    <button
                      onClick={() => {
                        setAnalyzingSentence(focusSentence);
                        setAnalyzingSentenceIdx(currentFocusIdx);
                      }}
                      className="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 hover:text-indigo-600 text-xs font-bold border border-slate-200 dark:border-slate-700 shadow-xs transition-colors cursor-pointer"
                      title="Analyze sentence syntactic structure (Subject, Time, Place, Verb, Object)"
                    >
                      <Network className="w-3.5 h-3.5 text-indigo-500" />
                      <span>Analyze</span>
                    </button>
                  </div>

                  {/* Sentence Navigation Buttons */}
                  <div className="flex items-center justify-between pt-1.5 sm:pt-2 border-t border-slate-200/80 dark:border-slate-700/60">
                    <button
                      onClick={handleFocusPrev}
                      disabled={currentFocusIdx <= 0}
                      className={`flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-xl text-xs font-bold transition-all ${
                        currentFocusIdx <= 0
                          ? "opacity-40 cursor-not-allowed text-slate-400 bg-slate-100 dark:bg-slate-800"
                          : "bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-rose-50 dark:hover:bg-rose-950/50 hover:text-rose-600 border border-slate-200 dark:border-slate-700 shadow-xs cursor-pointer active:scale-95"
                      }`}
                    >
                      <ChevronLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                      <span>Prev</span>
                    </button>

                    <span className="text-xs font-mono font-bold text-slate-400">
                      {currentFocusIdx + 1} / {displaySentences.length}
                    </span>

                    <button
                      onClick={handleFocusNext}
                      disabled={currentFocusIdx >= displaySentences.length - 1}
                      className={`flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-xl text-xs font-bold transition-all ${
                        currentFocusIdx >= displaySentences.length - 1
                          ? "opacity-40 cursor-not-allowed text-slate-400 bg-slate-100 dark:bg-slate-800"
                          : "bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-rose-50 dark:hover:bg-rose-950/50 hover:text-rose-600 border border-slate-200 dark:border-slate-700 shadow-xs cursor-pointer active:scale-95"
                      }`}
                    >
                      <span>Next</span>
                      <ChevronRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    </button>
                  </div>

                  {/* Main Listen Native Button and Binary Tag Toggle centered below navigation bar */}
                  <div className="flex items-center justify-center flex-nowrap pt-1 gap-1.5 sm:gap-2.5">
                    <button
                      id="btn-listen-focus-sentence"
                      onClick={() => {
                        if (isFocusPlaying || ttsEngine.isSpeaking()) {
                          handleStopFocusPlayback();
                        } else {
                          handlePlayFocusSentence(currentFocusIdx);
                        }
                      }}
                      className={`flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-6 py-2 sm:py-2.5 rounded-xl font-bold text-xs sm:text-sm shadow-xs sm:shadow-md transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                        isFocusPlaying
                          ? "bg-amber-500 hover:bg-amber-600 text-white animate-pulse"
                          : "bg-[#1d293d] hover:bg-[#152030] text-white hover:scale-105 active:scale-95"
                      }`}
                      title="Play native Chinese pronunciation (Spacebar)"
                    >
                      {isFocusPlaying ? (
                        <>
                          <Pause className="w-4 h-4 fill-current shrink-0" />
                          <span>Pause Audio</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="w-4 h-4 shrink-0" />
                          <span>Listen Native</span>
                        </>
                      )}
                    </button>

                    {/* Binary ON/OFF Tag Toggle positioned directly to the right of Listen Native */}
                    {focusSentence && (
                      <button
                        id="btn-tag-focus-sentence"
                        type="button"
                        aria-label={Boolean(focusSentence.isTagged ?? focusSentence.is_tagged) ? "Tagged (Click to turn Tag OFF)" : "Untagged (Click to turn Tag ON)"}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleTag(focusSentence);
                        }}
                        className={`flex items-center justify-center gap-1 sm:gap-1.5 px-2.5 sm:px-4 py-2 sm:py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all shadow-xs sm:shadow-md border select-none whitespace-nowrap shrink-0 cursor-pointer active:scale-95 ${
                          Boolean(focusSentence.isTagged ?? focusSentence.is_tagged)
                            ? "bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-500 ring-2 ring-emerald-400/40 ring-offset-1 dark:ring-offset-slate-900"
                            : "bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                        }`}
                        title={
                          Boolean(focusSentence.isTagged ?? focusSentence.is_tagged)
                            ? "Tag is ON (Click to turn OFF)"
                            : "Tag is OFF (Click to turn ON)"
                        }
                      >
                        <Tag
                          className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 transition-transform ${
                            Boolean(focusSentence.isTagged ?? focusSentence.is_tagged) ? "fill-white text-white rotate-12" : "text-slate-400 dark:text-slate-500"
                          }`}
                        />
                        <span>{Boolean(focusSentence.isTagged ?? focusSentence.is_tagged) ? "Tag ON" : "Tag OFF"}</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Keyboard Shortcuts Hint Bar */}
              {!isControlsHidden && (
                <div className="hidden sm:block text-center text-[11px] text-slate-400 dark:text-slate-500 font-medium">
                  Shortcuts: <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[10px]">Space</kbd> Play/Pause • <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[10px]">← / →</kbd> Navigate • <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[10px]">M</kbd> Voice Studio • <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[10px]">T</kbd> Translate • <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[10px]">Esc</kbd> Exit
                </div>
              )}
            </div>
          ) : (
            <div className="w-full bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-md p-8 sm:p-12 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/80 text-rose-500 flex items-center justify-center mx-auto">
                <CloudDownload className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  No records available
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto">
                  The sentence list is currently empty. Use Cloud Lesson Import to fetch lessons and study materials.
                </p>
              </div>
              <div className="flex items-center justify-center gap-3 pt-2">
                {onOpenCloudImport && (
                  <button
                    onClick={onOpenCloudImport}
                    className="flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-all cursor-pointer"
                  >
                    <CloudDownload className="w-4 h-4" />
                    <span>Cloud Lesson Import</span>
                  </button>
                )}
                {onToggleFocusMode && (
                  <button
                    onClick={onToggleFocusMode}
                    className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all cursor-pointer"
                  >
                    Exit Focus Mode
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* ================= STANDARD MULTI-SENTENCE READER VIEW ================= */
        <>
          {/* Sticky Reader Controls Toolbar - English, Resume, and Restart remain permanently visible at all times */}
          <div
            id="reader-toolbar"
            style={{ top: "var(--navbar-height, 56px)" }}
            className={`sticky ${isAnyFilterOpen ? "z-50" : "z-30"} bg-white/98 dark:bg-slate-900/98 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-3 sm:px-4 py-2 sm:py-2.5 shadow-xs transition-all duration-200`}
          >
            <div className="max-w-5xl mx-auto flex flex-col gap-2">
              {/* Action Buttons: English, Resume, Restart, Sentence Loop, Detach, and Compact Controls */}
              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                {isMp3ModeActive ? (
                  /* Dedicated MP3 Audio Playback Control Toolbar */
                  <div
                    id="mp3-playback-controls"
                    data-testid="mp3-playback-controls"
                    className="w-full sm:w-auto flex items-center gap-1.5 sm:gap-2 bg-indigo-50/90 dark:bg-slate-800/90 p-1 sm:p-1.5 rounded-xl border border-indigo-200 dark:border-indigo-900/60 flex-wrap"
                  >
                    {/* MP3 Badge & Status Indicator */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 text-white font-bold text-xs shadow-xs">
                        <Music className="w-3.5 h-3.5" />
                        <span>MP3</span>
                      </span>
                      <span
                        id="mp3-playback-status-badge"
                        data-testid="mp3-playback-status-badge"
                        className={`text-[10px] sm:text-[11px] font-bold px-2 py-1 rounded-md border flex items-center gap-1 shrink-0 transition-colors ${
                          mp3PlaybackStatus === "playing"
                            ? "bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800"
                            : mp3PlaybackStatus === "paused"
                            ? "bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800"
                            : "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700"
                        }`}
                        title={`Current audio status: ${mp3PlaybackStatus}`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            mp3PlaybackStatus === "playing"
                              ? "bg-emerald-500 animate-ping"
                              : mp3PlaybackStatus === "paused"
                              ? "bg-amber-500"
                              : "bg-slate-400"
                          }`}
                        />
                        <span className="capitalize">{mp3PlaybackStatus}</span>
                      </span>
                    </div>

                    {/* Dynamic Play / Pause Toggle Button */}
                    <button
                      id="btn-mp3-play-pause"
                      data-testid="btn-mp3-play-pause"
                      type="button"
                      onClick={mp3PlaybackStatus === "playing" ? handleMp3Pause : handleMp3Play}
                      disabled={isMp3Loading}
                      className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-bold text-xs transition-all shadow-xs cursor-pointer active:scale-95 ${
                        isMp3Loading
                          ? "bg-slate-100 dark:bg-slate-800/60 text-slate-400 dark:text-slate-500 border border-slate-200/80 dark:border-slate-700/60 opacity-60 cursor-not-allowed shadow-none"
                          : mp3PlaybackStatus === "playing"
                          ? "bg-amber-500 hover:bg-amber-600 text-white shadow-xs"
                          : "bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs"
                      }`}
                      title={
                        isMp3Loading
                          ? "Loading audio..."
                          : mp3PlaybackStatus === "playing"
                          ? "Pause MP3 audio"
                          : "Play MP3 audio"
                      }
                      aria-label={mp3PlaybackStatus === "playing" ? "Pause MP3 audio" : "Play MP3 audio"}
                    >
                      {mp3PlaybackStatus === "playing" ? (
                        <>
                          <Pause className="w-3.5 h-3.5 fill-current text-white shrink-0" />
                          <span>Pause</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5 fill-current text-white shrink-0" />
                          <span>Play</span>
                        </>
                      )}
                    </button>

                    {/* Stop Button */}
                    <button
                      id="btn-mp3-stop"
                      data-testid="btn-mp3-stop"
                      onClick={handleMp3Stop}
                      className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 text-white font-bold text-xs transition-all shadow-xs cursor-pointer active:scale-95"
                      title="Stop audio and return to default buttons"
                    >
                      <Square className="w-3.5 h-3.5 fill-current text-rose-400" />
                      <span>Stop</span>
                    </button>

                    {/* Audio Time & Progress */}
                    {mp3Duration > 0 && (
                      <div className="flex items-center gap-1.5 px-2 py-1 bg-white dark:bg-slate-900 rounded-md border border-indigo-200 dark:border-indigo-800 shadow-xs">
                        <input
                          id="input-mp3-seek-slider"
                          data-testid="input-mp3-seek-slider"
                          type="range"
                          min={0}
                          max={mp3Duration}
                          step={0.1}
                          value={Math.min(mp3CurrentTime, mp3Duration)}
                          onChange={(e) => handleMp3Seek(parseFloat(e.target.value), true)}
                          className="w-16 sm:w-24 h-1.5 bg-indigo-100 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                          title="Seek audio track position"
                        />
                        <span className="text-[11px] font-mono font-bold text-indigo-900 dark:text-indigo-200 whitespace-nowrap tabular-nums">
                          {formatAudioTime(mp3CurrentTime)} / {formatAudioTime(mp3Duration)}
                        </span>
                      </div>
                    )}

                    {/* Audio Playback Speed Control */}
                    <div
                      id="mp3-playback-speed-controls"
                      data-testid="mp3-playback-speed-controls"
                      role="group"
                      aria-label="MP3 playback speed"
                      className="flex items-center gap-0.5 p-0.5 bg-white dark:bg-slate-900 rounded-lg border border-indigo-200 dark:border-indigo-800 shadow-xs shrink-0"
                    >
                      <span
                        className="pl-1.5 pr-1 text-indigo-600 dark:text-indigo-400 flex items-center"
                        title="Playback speed"
                      >
                        <Gauge className="w-3.5 h-3.5 shrink-0" />
                      </span>
                      {MP3_SPEED_PRESETS.map((preset) => {
                        const isSelected = Math.abs(mp3PlaybackRate - preset.value) < 0.01;
                        return (
                          <button
                            key={preset.id}
                            id={`btn-mp3-speed-${preset.id}`}
                            data-testid={`btn-mp3-speed-${preset.label}`}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => handleChangeMp3PlaybackRate(preset.value)}
                            className={`px-2 py-1 rounded-md text-[11px] font-mono font-bold transition-all cursor-pointer whitespace-nowrap tabular-nums ${
                              isSelected
                                ? "bg-indigo-600 text-white shadow-2xs"
                                : "text-slate-600 dark:text-slate-300 hover:bg-indigo-50 dark:hover:bg-slate-800"
                            }`}
                            title={`Set MP3 playback speed to ${preset.label}`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>

                    {/* Synchronize Button */}
                    <button
                      id="btn-mp3-synchronize-toggle"
                      data-testid="btn-mp3-synchronize"
                      type="button"
                      onClick={handleToggleAudioSync}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition-all shadow-xs cursor-pointer active:scale-95 shrink-0 whitespace-nowrap ${
                        isAudioSyncEnabled
                          ? "bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-500 ring-2 ring-emerald-400/40"
                          : "bg-white hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 border-indigo-200 dark:border-indigo-800"
                      }`}
                      title={
                        isAudioSyncEnabled
                          ? "Synchronize: ON (Highlights and scrolls cards in lockstep with MP3)"
                          : "Synchronize: OFF (Click to synchronize cards with MP3)"
                      }
                    >
                      <RotateCcw
                        className={`w-3.5 h-3.5 ${isAudioSyncEnabled && mp3PlaybackStatus === "playing" ? "animate-spin" : ""}`}
                        style={{ animationDuration: "4s" }}
                      />
                      <span>Synchronize</span>
                      {isAudioSyncEnabled && (
                        <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse shrink-0" />
                      )}
                    </button>

                    {/* Previous and Next Card Navigation Jump Buttons & Dynamic Record Counter */}
                    <button
                      id="btn-mp3-prev-card-timestamp"
                      data-testid="btn-mp3-prev-card-timestamp"
                      type="button"
                      onClick={handleJumpToPrevCardTimestamp}
                      disabled={isPrevTimestampDisabled}
                      className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-all shadow-xs shrink-0 whitespace-nowrap ${
                        isPrevTimestampDisabled
                          ? "bg-slate-100 dark:bg-slate-800/40 text-slate-400 dark:text-slate-600 border-slate-200 dark:border-slate-800 cursor-not-allowed opacity-50 shadow-none"
                          : "bg-white hover:bg-indigo-50 dark:bg-slate-900 dark:hover:bg-slate-800 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800 hover:border-indigo-300 cursor-pointer active:scale-95"
                      }`}
                      title={
                        prevCardTarget
                          ? `Jump to prior card #${getSentenceImportIndex(prevCardTarget.sentence, prevCardTarget.index)} timestamp (${formatAudioTime(prevCardTarget.sentence.audioStartTime!)})`
                          : effectiveActiveIdx > 0 && effectiveActiveIdx < displaySentences.length
                          ? `Jump to card #${getSentenceImportIndex(displaySentences[effectiveActiveIdx - 1], effectiveActiveIdx - 1)}`
                          : "No prior card"
                      }
                      aria-label="Previous card audio timestamp"
                    >
                      <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
                      <span>Previous</span>
                    </button>

                    <button
                      id="btn-mp3-next-card-timestamp"
                      data-testid="btn-mp3-next-card-timestamp"
                      type="button"
                      onClick={handleJumpToNextCardTimestamp}
                      disabled={isNextTimestampDisabled}
                      className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-all shadow-xs shrink-0 whitespace-nowrap ${
                        isNextTimestampDisabled
                          ? "bg-slate-100 dark:bg-slate-800/40 text-slate-400 dark:text-slate-600 border-slate-200 dark:border-slate-800 cursor-not-allowed opacity-50 shadow-none"
                          : "bg-white hover:bg-indigo-50 dark:bg-slate-900 dark:hover:bg-slate-800 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800 hover:border-indigo-300 cursor-pointer active:scale-95"
                      }`}
                      title={
                        nextCardTarget
                          ? `Jump to next card #${getSentenceImportIndex(nextCardTarget.sentence, nextCardTarget.index)} timestamp (${formatAudioTime(nextCardTarget.sentence.audioStartTime!)})`
                          : effectiveActiveIdx >= 0 && effectiveActiveIdx < displaySentences.length - 1
                          ? `Jump to card #${getSentenceImportIndex(displaySentences[effectiveActiveIdx + 1], effectiveActiveIdx + 1)}`
                          : "No next card"
                      }
                      aria-label="Next card audio timestamp"
                    >
                      <span>Next</span>
                      <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                    </button>

                    {/* Dynamic Record Counter: positioned directly to the right side of the 'Next' button */}
                    {(() => {
                      const totalRecords = displaySentences.length;
                      const activeSent =
                        effectiveActiveIdx >= 0 && effectiveActiveIdx < totalRecords
                          ? displaySentences[effectiveActiveIdx]
                          : null;
                      const currentRecordNum = activeSent
                        ? getSentenceImportIndex(activeSent, effectiveActiveIdx)
                        : (effectiveActiveIdx >= 0 ? effectiveActiveIdx + 1 : (totalRecords > 0 ? 1 : 0));

                      return (
                        <span
                          id="mp3-record-counter"
                          data-testid="mp3-record-counter"
                          className="text-[11px] font-mono font-bold text-indigo-900 dark:text-indigo-200 px-2 py-1.5 bg-white dark:bg-slate-900 rounded-lg border border-indigo-200 dark:border-indigo-800/80 shadow-xs shrink-0 whitespace-nowrap flex items-center tabular-nums"
                          title={`Card ${currentRecordNum} of ${totalRecords}`}
                          aria-label={`Card ${currentRecordNum} of ${totalRecords}`}
                        >
                          {currentRecordNum}/{totalRecords}
                        </span>
                      );
                    })()}

                    {/* Audio-Only Sleep / Commute Playlist Mode Trigger */}
                    <button
                      id="btn-mp3-sleep-playlist"
                      data-testid="btn-mp3-sleep-playlist"
                      type="button"
                      onClick={() => handleOpenSleepPlaylist("mp3")}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition-all shadow-xs cursor-pointer active:scale-95 shrink-0 whitespace-nowrap ${
                        sleepPlaylistStatus !== "stopped"
                          ? "bg-indigo-600 hover:bg-indigo-700 text-white border-indigo-500 ring-2 ring-indigo-400/40"
                          : "bg-white hover:bg-indigo-50 dark:bg-slate-900 dark:hover:bg-slate-800 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800"
                      }`}
                      title="Open Audio-Only Sleep / Commute Playlist with lock-screen media controls"
                    >
                      <Headphones className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {sleepPlaylistStatus === "playing"
                          ? `Sleep · Step ${sleepStepIdx + 1}/${sleepPlaylistConfig.customSteps.length}`
                          : sleepPlaylistStatus === "paused"
                          ? "Sleep (Paused)"
                          : "Sleep / Commute"}
                      </span>
                      {sleepPlaylistStatus === "playing" && sleepTimerRemainingSec !== null && sleepTimerRemainingSec > 0 && (
                        <span className="font-mono text-[10px] opacity-90 tabular-nums">
                          {formatSleepTimerMmSs(sleepTimerRemainingSec)}
                        </span>
                      )}
                    </button>

                    {isMp3Loading && (
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 animate-pulse">
                        Loading...
                      </span>
                    )}

                    {mp3Error && (
                      <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                        {mp3Error}
                      </span>
                    )}
                  </div>
                ) : !isPlayingAll && pauseCountdown === null && sleepPlaylistStatus !== "stopped" ? (
                  /* Active Minimized Sleep / Commute Control Strip for English / Mandarin Mode */
                  <div
                    id="sleep-active-playback-controls"
                    data-testid="sleep-active-playback-controls"
                    className="w-full sm:w-auto flex items-center gap-1.5 sm:gap-2 bg-slate-100 dark:bg-slate-800/90 p-1 rounded-xl border border-slate-200 dark:border-slate-700 flex-wrap"
                  >
                    <button
                      id="btn-sleep-reopen-drawer"
                      data-testid="btn-sleep-reopen-drawer"
                      type="button"
                      onClick={() => handleOpenSleepPlaylist(sleepPlaylistModeRef.current)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition-all shadow-xs cursor-pointer active:scale-95 shrink-0 whitespace-nowrap bg-indigo-600 hover:bg-indigo-700 text-white border-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                      title="Open Sleep / Commute Audio drawer"
                    >
                      <Headphones className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {sleepPlaylistStatus === "playing"
                          ? `Sleep · Step ${sleepStepIdx + 1}/${sleepPlaylistConfig.customSteps.length}`
                          : "Sleep (Paused)"}
                      </span>
                      {sleepPlaylistStatus === "playing" && sleepTimerRemainingSec !== null && sleepTimerRemainingSec > 0 && (
                        <span className="font-mono text-[10px] opacity-90 tabular-nums">
                          {formatSleepTimerMmSs(sleepTimerRemainingSec)}
                        </span>
                      )}
                    </button>

                    <button
                      id="btn-sleep-toolbar-play-pause"
                      data-testid="btn-sleep-toolbar-play-pause"
                      type="button"
                      onClick={handleToggleSleepPlayPause}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs transition-colors shadow-sm cursor-pointer active:scale-95 shrink-0 whitespace-nowrap"
                      title={sleepPlaylistStatus === "playing" ? "Pause Sleep / Commute playback" : "Resume Sleep / Commute playback"}
                    >
                      {sleepPlaylistStatus === "playing" ? (
                        <Pause className="w-3.5 h-3.5 fill-current shrink-0" />
                      ) : (
                        <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                      )}
                      <span>{sleepPlaylistStatus === "playing" ? "Pause" : "Resume"}</span>
                    </button>

                    <button
                      id="btn-sleep-toolbar-stop"
                      data-testid="btn-sleep-toolbar-stop"
                      type="button"
                      onClick={stopSleepPlaylist}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 text-white font-bold text-xs transition-colors shadow-sm cursor-pointer active:scale-95 shrink-0 whitespace-nowrap"
                      title="Stop Sleep / Commute playback"
                    >
                      <Square className="w-3.5 h-3.5 fill-current text-rose-400 shrink-0" />
                      <span>Stop</span>
                    </button>

                    {(() => {
                      const activeSent = displaySentences[sleepCardIdx] || null;
                      const activeImportNum = activeSent
                        ? getSentenceImportIndex(activeSent, sleepCardIdx)
                        : sleepCardIdx + 1;
                      return (
                        <span
                          className="text-[11px] font-mono font-bold text-slate-600 dark:text-slate-300 px-2 py-1 bg-white dark:bg-slate-900 rounded-md border border-slate-200 dark:border-slate-700 tabular-nums whitespace-nowrap"
                          title={`Sentence #${activeImportNum} (${sleepCardIdx + 1} of ${displaySentences.length})`}
                        >
                          #{activeImportNum} / {displaySentences.length}
                        </span>
                      );
                    })()}
                  </div>
                ) : !isPlayingAll && pauseCountdown === null && ttsReadyLanguage === null ? (
                  <div className="w-full sm:w-auto flex items-center gap-1.5 sm:gap-2 flex-wrap">
                    {/* English button to the left of Resume button */}
                    <button
                      id="btn-read-english-mode"
                      disabled={!showAllTranslations}
                      onClick={() => handlePrepareTtsMode("en")}
                      className={`flex items-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-xl font-bold text-xs transition-all border shadow-xs shrink-0 whitespace-nowrap ${
                        showAllTranslations
                          ? "bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:scale-105 active:scale-95 cursor-pointer"
                          : "bg-slate-100 dark:bg-slate-800/60 text-slate-400 dark:text-slate-500 border-slate-200 dark:border-slate-800 cursor-not-allowed opacity-50 shadow-none"
                      }`}
                      title={
                        showAllTranslations
                          ? "Open English + Mandarin TTS mode (press Play to start audio)"
                          : "English playback is disabled because 'Show All Translations' is toggled OFF in Options"
                      }
                    >
                      <Languages className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400 shrink-0" />
                      <span className="whitespace-nowrap">English</span>
                    </button>

                    {/* Mandarin Playback Button */}
                    <button
                      id="btn-resume-playback"
                      data-testid="btn-mandarin-playback"
                      aria-label="Mandarin"
                      title={
                        lastPlayedIdx !== null && lastPlayedIdx < displaySentences.length
                          ? `Open Mandarin from #${lastPlayedIdx + 1} (press Play to start audio)`
                          : "Open Mandarin TTS mode (press Play to start audio)"
                      }
                      onClick={() => handlePrepareTtsMode("zh")}
                      className="flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl bg-[#1d293d] hover:bg-[#152030] text-white font-bold text-xs shadow-md transition-all hover:scale-105 active:scale-95 cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      <Languages
                        id="icon-mandarin"
                        data-testid="mandarin-icon"
                        className="w-4 h-4 text-rose-400 dark:text-rose-300 shrink-0"
                        aria-label="Mandarin"
                      />
                      <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                      <span className="whitespace-nowrap">Mandarin</span>
                    </button>

                    {(() => {
                      const firstUnmutedIdx = findNextUnmutedIdx(0);
                      const targetRestartIdx = firstUnmutedIdx !== -1 ? firstUnmutedIdx : 0;
                      const hasPriorProgress =
                        lastPlayedIdx !== null &&
                        lastPlayedIdx > targetRestartIdx &&
                        lastPlayedIdx < displaySentences.length;

                      if (!hasPriorProgress) return null;

                      return (
                        <button
                          id="btn-restart-playback"
                          onClick={handleRestart}
                          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-xs transition-all border border-slate-200 dark:border-slate-700 shadow-xs cursor-pointer active:scale-95 shrink-0 whitespace-nowrap"
                          title={`Restart playback from sentence #${targetRestartIdx + 1}`}
                        >
                          <RotateCcw className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                          <span className="whitespace-nowrap">Restart (#{targetRestartIdx + 1})</span>
                        </button>
                      );
                    })()}

                    {/* Sentence Loop Repetition Selector Button in Main Toolbar */}
                    <div
                      id="btn-sentence-loop"
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-all shadow-xs shrink-0 whitespace-nowrap ${
                        sentenceLoopCount !== 1
                          ? "bg-amber-50 dark:bg-amber-950/70 border-amber-300 dark:border-amber-700/80 text-amber-900 dark:text-amber-200"
                          : "bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700"
                      }`}
                      title="Set number of Mandarin audio repetitions per sentence card (with 2s pause between loops)"
                    >
                      <Repeat
                        className={`w-3.5 h-3.5 shrink-0 ${
                          sentenceLoopCount !== 1
                            ? "text-amber-600 dark:text-amber-400"
                            : "text-slate-500 dark:text-slate-400"
                        }`}
                      />
                      <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        Loop:
                      </span>
                      <select
                        id="select-sentence-loop"
                        value={String(sentenceLoopCount)}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === "2") handleSetSentenceLoopCount(2);
                          else if (val === "3") handleSetSentenceLoopCount(3);
                          else handleSetSentenceLoopCount(1);
                        }}
                        className="bg-transparent font-bold text-xs outline-none cursor-pointer pr-1 shrink-0"
                      >
                        <option value="1" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">
                          1x
                        </option>
                        <option value="2" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">
                          2x
                        </option>
                        <option value="3" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">
                          3x
                        </option>
                      </select>
                    </div>

                    {/* Detach Compound Words Button (Located to the right of the Loop button) */}
                    <button
                      id="btn-detach-compounds"
                      onClick={() => setIsDetached((prev) => !prev)}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all shadow-xs cursor-pointer active:scale-95 shrink-0 whitespace-nowrap ${
                        isDetached
                          ? "bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/70 dark:hover:bg-indigo-900/80 border-indigo-300 dark:border-indigo-700/80 text-indigo-900 dark:text-indigo-200"
                          : "bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700"
                      }`}
                      title={
                        isDetached
                          ? "Detach mode active: Compound words broken down into individual characters. Click to reattach."
                          : "Temporarily break all compound words down into single individual characters in UI"
                      }
                    >
                      <Unlink
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isDetached
                            ? "text-indigo-600 dark:text-indigo-400"
                            : "text-slate-500 dark:text-slate-400"
                        }`}
                      />
                      <span className="whitespace-nowrap">Detach</span>
                      {isDetached && (
                        <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0 animate-pulse" />
                      )}
                    </button>

                    {/* Compact Card View Mode Toggle Button (Located next to the Detach button) */}
                    <button
                      id="btn-toggle-compact-mode"
                      aria-label={
                        isCompactMode
                          ? "Switch to Standard View to restore editing"
                          : "Switch to Compact View (Read-Only mode with audio playback)"
                      }
                      onClick={() => {
                        toggleCompactMode();
                      }}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all shadow-xs cursor-pointer active:scale-95 shrink-0 whitespace-nowrap ${
                        isCompactMode
                          ? "bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/70 dark:hover:bg-indigo-900/80 border-indigo-300 dark:border-indigo-700/80 text-indigo-900 dark:text-indigo-200"
                          : "bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700"
                      }`}
                      title={
                        isCompactMode
                          ? "Compact View active: Read-Only mode on sentence cards. Click to switch to Standard View and restore editing."
                          : "Switch to Compact View: Read-Only mode on sentence cards with audio playback"
                      }
                    >
                      <LayoutList
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isCompactMode
                            ? "text-indigo-600 dark:text-indigo-400"
                            : "text-slate-500 dark:text-slate-400"
                        }`}
                      />
                      <span className="whitespace-nowrap">Compact</span>
                      {isCompactMode && (
                        <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0 animate-pulse" />
                      )}
                    </button>

                    {/* Reset Button (Located directly adjacent to the Compact button on the main screen toolbar) */}
                    <button
                      id="btn-reset-filters-toolbar"
                      data-testid="btn-reset-filters"
                      aria-label="Reset all search inputs and filter toggles"
                      onClick={handleResetAllFilters}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all shadow-xs cursor-pointer active:scale-95 shrink-0 whitespace-nowrap ${
                        hasActiveFiltersOrSearch
                          ? "bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/70 dark:hover:bg-rose-900/80 border-rose-300 dark:border-rose-700/80 text-rose-900 dark:text-rose-200"
                          : "bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:text-rose-600 dark:hover:text-rose-400"
                      }`}
                      title={
                        hasActiveFiltersOrSearch
                          ? "Clear active search inputs and reset all filter toggles back to default (restores full sentence view)"
                          : "Reset all search inputs and filter toggles back to default"
                      }
                    >
                      <RotateCcw
                        className={`w-3.5 h-3.5 shrink-0 ${
                          hasActiveFiltersOrSearch
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-slate-500 dark:text-slate-400"
                        }`}
                      />
                      <span className="whitespace-nowrap">Reset</span>
                      {hasActiveFiltersOrSearch && (
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0 animate-pulse" />
                      )}
                    </button>

                    {/* Hide/Show Controls Toggle Button (Relocated directly onto the main screen toolbar next to Reset button) */}
                    {onToggleHideControls && (
                      <button
                        id="btn-toggle-hide-controls-toolbar"
                        data-testid="btn-toggle-hide-controls"
                        aria-label={isControlsHidden ? "Controls" : "Hide Controls"}
                        onClick={onToggleHideControls}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all shadow-xs cursor-pointer active:scale-95 shrink-0 whitespace-nowrap bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:text-slate-900 dark:hover:text-white"
                        title={
                          isControlsHidden
                            ? "Controls: Restore sorting, filter, and search controls"
                            : "Hide Controls: Leave only sentences and playback buttons visible"
                        }
                      >
                        {isControlsHidden ? (
                          <Eye className="w-3.5 h-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
                        )}
                        <span className="whitespace-nowrap">
                          {isControlsHidden ? "Controls" : "Hide Controls"}
                        </span>
                      </button>
                    )}

                    {/* MP3 Button (Created next to the "Controls" button when a lesson has an MP3 file) */}
                    {hasLessonMp3 && (
                      <button
                        id="btn-main-mp3"
                        data-testid="btn-main-mp3"
                        aria-label="MP3"
                        onClick={() => {
                          handleOpenMp3Mode();
                          smoothlyCenterActiveSentenceCard();
                        }}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-all shadow-xs cursor-pointer active:scale-95 shrink-0 whitespace-nowrap bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/70 dark:hover:bg-indigo-900/80 text-indigo-700 dark:text-indigo-300 border-indigo-300 dark:border-indigo-700 hover:border-indigo-400"
                        title="MP3: Listen to lesson audio recording"
                      >
                        <Music className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <span className="whitespace-nowrap">MP3</span>
                      </button>
                    )}

                    {/* Live Card Position Counter immediately after MP3 button */}
                    <span
                      id="main-card-counter"
                      data-testid="main-card-counter"
                      aria-live="polite"
                      aria-label={
                        displaySentences.length > 0
                          ? `Card ${effectiveActiveIdx >= 0 ? effectiveActiveIdx + 1 : 1} of ${displaySentences.length}`
                          : "0 of 0 cards"
                      }
                      className="inline-flex items-center px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 text-xs font-mono font-bold shadow-xs shrink-0 whitespace-nowrap tabular-nums"
                      title={
                        displaySentences.length > 0
                          ? `Active card ${effectiveActiveIdx >= 0 ? effectiveActiveIdx + 1 : 1} of ${displaySentences.length} visible cards`
                          : "No visible cards"
                      }
                    >
                      {displaySentences.length > 0
                        ? `${effectiveActiveIdx >= 0 ? effectiveActiveIdx + 1 : 1} / ${displaySentences.length}`
                        : "0 / 0"}
                    </span>
                  </div>
                ) : (
                  <div className="w-full sm:w-auto flex items-center gap-1.5 sm:gap-2 bg-slate-100 dark:bg-slate-800/90 p-1 rounded-xl border border-slate-200 dark:border-slate-700 flex-wrap">
                    {!isPlayingAll && pauseCountdown === null && ttsReadyLanguage !== null ? (
                      <button
                        id="btn-tts-play-ready"
                        data-testid="btn-tts-play-ready"
                        type="button"
                        onClick={handleStartReadyTtsPlayback}
                        className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition-colors shadow-sm cursor-pointer active:scale-95"
                        title={
                          ttsReadyLanguage === "en"
                            ? "Start English + Mandarin TTS playback"
                            : "Start Mandarin TTS playback"
                        }
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>Play</span>
                      </button>
                    ) : (
                      <button
                        onClick={handlePauseResume}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs transition-colors shadow-sm cursor-pointer"
                        title={isPaused ? "Resume Speech" : "Pause Speech"}
                      >
                        {isPaused ? <Play className="w-3.5 h-3.5 fill-current" /> : <Pause className="w-3.5 h-3.5 fill-current" />}
                        <span>{isPaused ? "Resume" : "Pause"}</span>
                      </button>
                    )}
                    <button
                      onClick={handleStop}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 text-white font-bold text-xs transition-colors shadow-sm cursor-pointer"
                      title="Stop Speech"
                    >
                      <Square className="w-3.5 h-3.5 fill-current text-rose-400" />
                      <span>Stop</span>
                    </button>

                    {/* Mandarin Audio Playback Speed Control (0.5x, 0.75x, 1.0x) */}
                    <div
                      id="tts-mandarin-speed-controls"
                      data-testid="tts-mandarin-speed-controls"
                      role="group"
                      aria-label="Mandarin audio speed"
                      className="flex items-center gap-0.5 p-0.5 bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-700 shadow-xs shrink-0"
                      title="Adjust Mandarin audio speed (English stays at 1.0x normal speed)"
                    >
                      <span
                        className="pl-1.5 pr-1 text-rose-500 dark:text-rose-400 flex items-center"
                        title="Mandarin speech speed"
                      >
                        <Gauge className="w-3.5 h-3.5 shrink-0" />
                      </span>
                      {MANDARIN_TTS_SPEED_PRESETS.map((preset) => {
                        const isSelected = Math.abs(mandarinPlaybackRate - preset.value) < 0.01;
                        return (
                          <button
                            key={preset.id}
                            id={`btn-tts-speed-${preset.id}`}
                            data-testid={`btn-tts-speed-${preset.label}`}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => handleChangeMandarinPlaybackRate(preset.value)}
                            className={`px-2 py-1 rounded-md text-[11px] font-mono font-bold transition-all cursor-pointer whitespace-nowrap tabular-nums ${
                              isSelected
                                ? "bg-rose-600 text-white shadow-2xs"
                                : "text-slate-600 dark:text-slate-300 hover:bg-rose-50 dark:hover:bg-slate-800"
                            }`}
                            title={`Set Mandarin playback speed to ${preset.label}`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>

                    {/* Sentence playback badge indicator */}
                    {(() => {
                      const activeSent = effectiveActiveIdx >= 0 ? displaySentences[effectiveActiveIdx] : null;
                      const activeImportNum = activeSent ? getSentenceImportIndex(activeSent, effectiveActiveIdx) : (effectiveActiveIdx >= 0 ? effectiveActiveIdx + 1 : 1);
                      return (
                        <span
                          className="text-[11px] font-mono font-bold text-slate-600 dark:text-slate-300 px-2 py-1 bg-white dark:bg-slate-900 rounded-md border border-slate-200 dark:border-slate-700"
                          title={`Sentence #${activeImportNum} (${effectiveActiveIdx + 1} of ${displaySentences.length})`}
                        >
                          #{activeImportNum} / {displaySentences.length}
                        </span>
                      );
                    })()}

                    {(isPlayingBilingual || ttsReadyLanguage !== null) && (
                      <span
                        data-testid="tts-language-mode-badge"
                        className="flex items-center gap-1 px-2 py-1 rounded-md bg-indigo-50 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[10px] sm:text-[11px] font-bold shadow-xs"
                      >
                        <Languages
                          className={`w-3 h-3 text-indigo-500 ${
                            ttsReadyLanguage === null ? "animate-pulse" : ""
                          }`}
                        />
                        <span>
                          {ttsReadyLanguage === "en"
                            ? "English · Ready"
                            : ttsReadyLanguage === "zh"
                            ? "Mandarin · Ready"
                            : activeSpeakingLanguage === "en"
                            ? "English"
                            : activeSpeakingLanguage === "zh"
                            ? "Mandarin"
                            : "Bilingual"}
                        </span>
                      </span>
                    )}

                    {/* Interactive 'Loops: ?x' Button (visible and interactive during English or Mandarin playback) */}
                    <button
                      id="btn-playback-loop"
                      data-testid="btn-playback-loop"
                      type="button"
                      onClick={handleCycleSentenceLoopCount}
                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-all shadow-xs cursor-pointer active:scale-95 shrink-0 whitespace-nowrap ${
                        sentenceLoopCount !== 1
                          ? "bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/80 dark:hover:bg-amber-900/80 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700"
                          : "bg-white hover:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700"
                      }`}
                      title={`Mandarin Sentence Loop Repetitions: ${sentenceLoopCount}x (Click to adjust live without interrupting playback)`}
                      aria-label={`Loops: ${sentenceLoopCount}x`}
                    >
                      <Repeat
                        className={`w-3.5 h-3.5 shrink-0 ${
                          sentenceLoopCount !== 1
                            ? "text-amber-500 animate-spin"
                            : "text-slate-400 dark:text-slate-500"
                        }`}
                        style={{ animationDuration: "3s" }}
                      />
                      <span>Loops: {sentenceLoopCount}x</span>
                      {sentenceLoopCount > 1 && (
                        <span className="px-1 py-0.5 rounded bg-amber-200/70 dark:bg-amber-900/70 text-[10px] font-mono leading-none tabular-nums">
                          {Math.min(currentMandarinRepeat, sentenceLoopCount)}/{sentenceLoopCount}
                        </span>
                      )}
                    </button>

                    {/* Audio-Only Sleep / Commute Playlist Mode Trigger */}
                    <button
                      id="btn-tts-sleep-playlist"
                      data-testid="btn-tts-sleep-playlist"
                      type="button"
                      onClick={() =>
                        handleOpenSleepPlaylist(
                          ttsReadyLanguageRef.current === "en" || isPlayingBilingualRef.current
                            ? "tts-en"
                            : "tts-zh"
                        )
                      }
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition-all shadow-xs cursor-pointer active:scale-95 shrink-0 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                        sleepPlaylistStatus !== "stopped"
                          ? "bg-indigo-600 hover:bg-indigo-700 text-white border-indigo-500 ring-2 ring-indigo-400/40"
                          : "bg-white hover:bg-indigo-50 dark:bg-slate-900 dark:hover:bg-slate-800 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800"
                      }`}
                      title="Open Audio-Only Sleep / Commute Playlist with lock-screen media controls"
                    >
                      <Headphones className="w-3.5 h-3.5 shrink-0" />
                      <span>Sleep / Commute</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Subtle 1px horizontal divider line: placed directly below the Compact button and directly above the Sort button */}
              {!isControlsHidden && !isMp3ModeActive && (
                <div
                  id="toolbar-divider-compact-sort"
                  className="w-full h-px bg-slate-200 dark:bg-slate-800 my-0.5 sm:my-1 transition-colors"
                  role="separator"
                  aria-orientation="horizontal"
                />
              )}

              {/* Sentence Sorting & Filter Controls (hidden when isControlsHidden or isMp3ModeActive is true) */}
              {!isControlsHidden && !isMp3ModeActive && (
                <div className="flex items-center gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800/80 p-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold">
                  <ArrowUpDown className="w-3.5 h-3.5 text-rose-500 ml-1 shrink-0" />
                  <span className="text-slate-500 dark:text-slate-400 text-[11px] font-bold">Sort:</span>
                  <select
                    value={sortMode}
                    onChange={(e) => {
                      handleStop();
                      const newMode = e.target.value as SentenceSortMode;
                      setSortMode(newMode);
                      if (newMode === "random") {
                        setShuffleSeed(Date.now());
                      }
                    }}
                    className="bg-transparent text-slate-800 dark:text-slate-200 font-bold text-xs outline-none cursor-pointer pr-1"
                  >
                    <option value="original" className="bg-white dark:bg-slate-900">Original Order</option>
                    <option value="random" className="bg-white dark:bg-slate-900">Random / Shuffle 🎲</option>
                    <option value="pinyin-asc" className="bg-white dark:bg-slate-900">Pinyin A–Z ↑</option>
                    <option value="length-asc" className="bg-white dark:bg-slate-900">Shortest First ↑</option>
                    <option value="length-desc" className="bg-white dark:bg-slate-900">Longest First ↓</option>
                    <option value="syntax-asc" className="bg-white dark:bg-slate-900">Syntactic Analysis (Ascending)</option>
                    <option value="syntax-desc" className="bg-white dark:bg-slate-900">Syntactic Analysis (Descending)</option>
                  </select>

                  {sortMode === "random" && (
                    <button
                      onClick={() => {
                        handleStop();
                        setShuffleSeed(Date.now());
                      }}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs transition-all shadow-xs active:scale-95 cursor-pointer"
                      title="Reshuffle sentences randomly"
                    >
                      <Shuffle className="w-3 h-3" />
                      <span>Reshuffle</span>
                    </button>
                  )}
                </div>

                {/* Mute Filter Control: All, Unmuted, or Muted cards (Hidden in Compact View; restored in Standard View) */}
                {!isCompactMode && (
                  <div
                    id="btn-filter-mute"
                    className={`flex items-center gap-1.5 p-1.5 rounded-xl border text-xs font-semibold transition-all select-none ${
                      currentDocMutedCount === 0
                        ? "opacity-40 cursor-not-allowed bg-slate-100/70 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500"
                        : filterMuteMode === "muted"
                        ? "bg-blue-50 dark:bg-blue-950/80 border-blue-300 dark:border-blue-700 text-blue-800 dark:text-blue-200 shadow-xs ring-2 ring-blue-400/40"
                        : filterMuteMode === "unmuted"
                        ? "bg-emerald-50 dark:bg-emerald-950/80 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 shadow-xs ring-2 ring-emerald-400/40"
                        : "bg-slate-100 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700/80"
                    }`}
                    title={
                      currentDocMutedCount === 0
                        ? "No muted sentences (Mute any sentence to enable filter)"
                        : `Filter list by Mute status (${currentDocMutedCount} muted, ${currentDocUnmutedCount} unmuted)`
                    }
                  >
                    {filterMuteMode === "muted" ? (
                      <VolumeX className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 ml-1 shrink-0" />
                    ) : filterMuteMode === "unmuted" ? (
                      <Volume2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 ml-1 shrink-0" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 ml-1 shrink-0" />
                    )}
                    <span className="text-slate-500 dark:text-slate-400 text-[11px] font-bold">Mute:</span>
                    <select
                      id="select-filter-mute"
                      disabled={currentDocMutedCount === 0}
                      value={filterMuteMode}
                      onChange={(e) => {
                        handleStop();
                        setFilterMuteMode(e.target.value as MuteFilterMode);
                      }}
                      className={`bg-transparent font-bold text-xs outline-none cursor-pointer pr-1 ${
                        currentDocMutedCount === 0
                          ? "cursor-not-allowed text-slate-400 dark:text-slate-500"
                          : filterMuteMode === "muted"
                          ? "text-blue-800 dark:text-blue-200"
                          : filterMuteMode === "unmuted"
                          ? "text-emerald-800 dark:text-emerald-200"
                          : "text-slate-800 dark:text-slate-200"
                      }`}
                    >
                      <option value="all" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                        All {currentDocMutedCount > 0 ? `(${document?.sentences?.length || 0})` : ""}
                      </option>
                      <option value="unmuted" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                        Unmuted ({currentDocUnmutedCount})
                      </option>
                      <option value="muted" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                        Muted ({currentDocMutedCount})
                      </option>
                    </select>

                    {currentDocMutedCount > 0 && filterMuteMode !== "all" && (
                      <button
                        onClick={() => {
                          handleStop();
                          setFilterMuteMode("all");
                        }}
                        className="p-0.5 rounded-md hover:bg-black/10 dark:hover:bg-white/10 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors mr-0.5 cursor-pointer"
                        title="Reset mute filter to All"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                )}

                {/* Syntactic Analysis Multi-Select Filter (moved next to Mute filter) */}
                <MultiSelectFilter
                  label="Syntactic Analysis"
                  shortLabel="Syntax"
                  icon={<Network className="w-3.5 h-3.5 text-purple-500 shrink-0" />}
                  accentColor="purple"
                  allLabel="All Syntax Patterns"
                  options={syntaxPatternOptions}
                  uncategorizedOption={
                    syntaxUncategorizedCount > 0
                      ? {
                          id: "uncategorized",
                          label: "No Pattern",
                          count: syntaxUncategorizedCount,
                        }
                      : undefined
                  }
                  selectedIds={selectedSyntaxFilters}
                  onChange={setSelectedSyntaxFilters}
                  onStopPlayback={handleStop}
                  onOpenChange={setIsSyntaxFilterOpen}
                  disabled={syntaxPatternOptions.length === 0 && syntaxUncategorizedCount === 0}
                  disabledTooltip="No syntactic patterns detected in current sentences"
                />

                {/* Chapter, Class, Tagged, Starred & Categorization Filters */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  {/* Tagged Only filter button */}
                  <button
                    id="btn-filter-tagged-only"
                    data-testid="btn-filter-tagged"
                    disabled={currentDocTaggedCount === 0}
                    onClick={() => {
                      if (currentDocTaggedCount === 0) return;
                      handleStop();
                      setFilterTaggedOnly((prev) => !prev);
                    }}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-all select-none shrink-0 ${
                      currentDocTaggedCount === 0
                        ? "opacity-40 cursor-not-allowed bg-slate-100/70 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500 shadow-none"
                        : filterTaggedOnly
                        ? "bg-emerald-600 text-white border-emerald-700 shadow-xs ring-2 ring-emerald-400/40 cursor-pointer active:scale-95"
                        : "bg-slate-100 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700/80 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer active:scale-95"
                    }`}
                    title={
                      currentDocTaggedCount === 0
                        ? "No sentences tagged yet (Turn ON the Tag toggle on any sentence card to enable)"
                        : filterTaggedOnly
                        ? "Showing tagged sentences only (Click to show all)"
                        : `Filter by ${currentDocTaggedCount} tagged sentence${currentDocTaggedCount > 1 ? "s" : ""}`
                    }
                  >
                    <Tag
                      className={`w-3.5 h-3.5 shrink-0 ${
                        currentDocTaggedCount === 0
                          ? "text-slate-400 dark:text-slate-500"
                          : filterTaggedOnly
                          ? "fill-white text-white rotate-12"
                          : "text-emerald-600 dark:text-emerald-400"
                      }`}
                    />
                    <span className="font-bold text-xs whitespace-nowrap">Tagged Only</span>
                    {currentDocTaggedCount > 0 && (
                      <span
                        className={`px-1.5 py-0.2 rounded-full font-extrabold text-[10px] shrink-0 ${
                          filterTaggedOnly
                            ? "bg-white text-emerald-800"
                            : "bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700/80"
                        }`}
                      >
                        {currentDocTaggedCount}
                      </span>
                    )}
                  </button>

                  {/* Starred filter button */}
                  <button
                    id="btn-filter-starred"
                    disabled={currentDocStarredCount === 0}
                    onClick={() => {
                      if (currentDocStarredCount === 0) return;
                      setFilterStarredOnly((prev) => !prev);
                    }}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-all select-none shrink-0 ${
                      currentDocStarredCount === 0
                        ? "opacity-40 cursor-not-allowed bg-slate-100/70 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500 shadow-none"
                        : filterStarredOnly
                        ? "bg-amber-400 text-slate-900 border-amber-500 shadow-xs ring-2 ring-amber-400/40 cursor-pointer active:scale-95"
                        : "bg-slate-100 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700/80 hover:text-amber-600 cursor-pointer active:scale-95"
                    }`}
                    title={
                      currentDocStarredCount === 0
                        ? "No sentences saved for review yet (Star any sentence to enable)"
                        : filterStarredOnly
                        ? "Showing starred sentences only (Click to show all)"
                        : `Filter by ${currentDocStarredCount} starred sentence${currentDocStarredCount > 1 ? "s" : ""}`
                    }
                  >
                    <Star
                      className={`w-3.5 h-3.5 shrink-0 ${
                        currentDocStarredCount === 0
                          ? "text-slate-400 dark:text-slate-500"
                          : filterStarredOnly
                          ? "fill-slate-900 text-slate-900"
                          : "text-amber-500"
                      }`}
                    />
                    <span className="font-bold text-xs whitespace-nowrap">Starred</span>
                    {currentDocStarredCount > 0 && (
                      <span
                        className={`px-1.5 py-0.2 rounded-full font-extrabold text-[10px] shrink-0 ${
                          filterStarredOnly
                            ? "bg-slate-900 text-amber-300"
                            : "bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700/80"
                        }`}
                      >
                        {currentDocStarredCount}
                      </span>
                    )}
                  </button>

                  {/* Tested, Flagged to Resume Later & Untested Filter Toggle Button with Dropdown Selector */}
                  <div ref={testedFilterMenuRef} className="relative inline-flex items-center shrink-0">
                    <div
                      className={`inline-flex items-center rounded-xl border text-xs font-semibold transition-all select-none shadow-xs ${
                        currentDocTotalAvailableSentences === 0
                          ? "opacity-40 cursor-not-allowed bg-slate-100/70 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500 shadow-none"
                          : testedFilterMode === "tested"
                          ? "bg-emerald-600 text-white border-emerald-700 ring-2 ring-emerald-500/40"
                          : testedFilterMode === "resume_later"
                          ? "bg-amber-500 text-white border-amber-600 ring-2 ring-amber-400/40"
                          : testedFilterMode === "untested"
                          ? "bg-sky-600 text-white border-sky-700 ring-2 ring-sky-400/40"
                          : "bg-slate-100 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700/80 hover:text-emerald-600 dark:hover:text-emerald-400"
                      }`}
                    >
                      {/* Main Click Button (Cycles modes: All -> Tested -> Resume Later -> Untested -> All) */}
                      <button
                        id="btn-filter-tested"
                        data-testid="btn-filter-tested"
                        type="button"
                        disabled={currentDocTotalAvailableSentences === 0}
                        onClick={handleCycleTestedFilter}
                        className={`flex items-center gap-1.5 px-2.5 py-1.5 cursor-pointer active:scale-95 transition-transform ${
                          currentDocTotalAvailableSentences === 0 ? "cursor-not-allowed" : ""
                        }`}
                        title={
                          currentDocTotalAvailableSentences === 0
                            ? "No sentences in current document"
                            : testedFilterMode === "tested"
                            ? "Filtered by Tested sentences (Click to cycle to Resume Later / Untested / All)"
                            : testedFilterMode === "resume_later"
                            ? "Filtered by Flagged to Resume Later sentences (Click to cycle)"
                            : testedFilterMode === "untested"
                            ? "Filtered by Untested sentences (Click to cycle)"
                            : `Filter by Practice Status (${currentDocTestedCount} tested, ${currentDocResumeLaterCount} resume later, ${currentDocUntestedCount} untested)`
                        }
                      >
                        {testedFilterMode === "resume_later" ? (
                          <Bookmark className="w-3.5 h-3.5 shrink-0 fill-white text-white" />
                        ) : (
                          <GraduationCap
                            className={`w-3.5 h-3.5 shrink-0 ${
                              currentDocTotalAvailableSentences === 0
                                ? "text-slate-400 dark:text-slate-500"
                                : testedFilterMode !== "all"
                                ? "text-white"
                                : "text-emerald-600 dark:text-emerald-400"
                            }`}
                          />
                        )}
                        <span className="font-bold text-xs whitespace-nowrap">
                          {testedFilterMode === "tested"
                            ? "Tested"
                            : testedFilterMode === "resume_later"
                            ? "Resume Later"
                            : testedFilterMode === "untested"
                            ? "Untested"
                            : "Tested"}
                        </span>
                        {/* Dynamic Count Badge */}
                        {(() => {
                          const badgeCount =
                            testedFilterMode === "tested"
                              ? currentDocTestedCount
                              : testedFilterMode === "resume_later"
                              ? currentDocResumeLaterCount
                              : testedFilterMode === "untested"
                              ? currentDocUntestedCount
                              : currentDocTestedCount;
                          if (badgeCount > 0) {
                            return (
                              <span
                                className={`px-1.5 py-0.2 rounded-full font-extrabold text-[10px] shrink-0 ${
                                  testedFilterMode === "tested"
                                    ? "bg-white text-emerald-900"
                                    : testedFilterMode === "resume_later"
                                    ? "bg-white text-amber-900"
                                    : testedFilterMode === "untested"
                                    ? "bg-white text-sky-900"
                                    : "bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700/80"
                                }`}
                              >
                                {badgeCount}
                              </span>
                            );
                          }
                          return null;
                        })()}
                      </button>

                      {/* Dropdown Chevron Toggle Button */}
                      <button
                        id="btn-filter-tested-dropdown"
                        data-testid="btn-filter-tested-dropdown"
                        type="button"
                        disabled={currentDocTotalAvailableSentences === 0}
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsTestedFilterDropdownOpen((prev) => !prev);
                        }}
                        className={`px-1 py-1.5 border-l border-current/20 hover:bg-black/10 dark:hover:bg-white/10 transition-colors cursor-pointer rounded-r-xl ${
                          currentDocTotalAvailableSentences === 0 ? "cursor-not-allowed opacity-50" : ""
                        }`}
                        title="Select Practice filter options"
                        aria-label="Practice filter options menu"
                        aria-expanded={isTestedFilterDropdownOpen}
                      >
                        <ChevronDown
                          className={`w-3 h-3 transition-transform duration-200 ${
                            isTestedFilterDropdownOpen ? "rotate-180" : ""
                          }`}
                        />
                      </button>
                    </div>

                    {/* Direct Selection Dropdown Menu */}
                    {isTestedFilterDropdownOpen && (
                      <div
                        id="tested-filter-dropdown-menu"
                        data-testid="tested-filter-dropdown-menu"
                        className="absolute top-full left-0 mt-1.5 w-60 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl py-1.5 z-50 animate-in fade-in zoom-in-95 duration-150"
                      >
                        <div className="px-3 py-1 text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                          Practice Status Filter
                        </div>

                        {/* All Option */}
                        <button
                          type="button"
                          onClick={() => {
                            handleStop();
                            setTestedFilterMode("all");
                            setIsTestedFilterDropdownOpen(false);
                          }}
                          className={`w-full flex items-center justify-between px-3 py-2 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer text-left ${
                            testedFilterMode === "all"
                              ? "text-indigo-600 dark:text-indigo-400 font-bold bg-slate-50 dark:bg-slate-800/50"
                              : "text-slate-700 dark:text-slate-200"
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <span className="w-2 h-2 rounded-full bg-slate-300 dark:bg-slate-600" />
                            <span>All Sentences</span>
                          </span>
                          <span className="text-[11px] text-slate-400 font-mono">
                            {currentDocTotalAvailableSentences}
                          </span>
                        </button>

                        {/* Tested Option */}
                        <button
                          type="button"
                          disabled={currentDocTestedCount === 0}
                          onClick={() => {
                            if (currentDocTestedCount === 0) return;
                            handleStop();
                            setTestedFilterMode("tested");
                            setIsTestedFilterDropdownOpen(false);
                          }}
                          className={`w-full flex items-center justify-between px-3 py-2 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer text-left ${
                            currentDocTestedCount === 0
                              ? "opacity-40 cursor-not-allowed text-slate-400"
                              : testedFilterMode === "tested"
                              ? "text-emerald-600 dark:text-emerald-400 font-bold bg-emerald-50/60 dark:bg-emerald-950/40"
                              : "text-slate-700 dark:text-slate-200"
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <GraduationCap className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            <span>Tested</span>
                          </span>
                          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300">
                            {currentDocTestedCount}
                          </span>
                        </button>

                        {/* Flagged to Resume Later Option */}
                        <button
                          type="button"
                          disabled={currentDocResumeLaterCount === 0}
                          onClick={() => {
                            if (currentDocResumeLaterCount === 0) return;
                            handleStop();
                            setTestedFilterMode("resume_later");
                            setIsTestedFilterDropdownOpen(false);
                          }}
                          className={`w-full flex items-center justify-between px-3 py-2 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer text-left ${
                            currentDocResumeLaterCount === 0
                              ? "opacity-40 cursor-not-allowed text-slate-400"
                              : testedFilterMode === "resume_later"
                              ? "text-amber-600 dark:text-amber-400 font-bold bg-amber-50/60 dark:bg-amber-950/40"
                              : "text-slate-700 dark:text-slate-200"
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <Bookmark className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                            <span>Flagged to Resume Later</span>
                          </span>
                          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300">
                            {currentDocResumeLaterCount}
                          </span>
                        </button>

                        {/* Untested Option */}
                        <button
                          type="button"
                          disabled={currentDocUntestedCount === 0}
                          onClick={() => {
                            if (currentDocUntestedCount === 0) return;
                            handleStop();
                            setTestedFilterMode("untested");
                            setIsTestedFilterDropdownOpen(false);
                          }}
                          className={`w-full flex items-center justify-between px-3 py-2 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer text-left ${
                            currentDocUntestedCount === 0
                              ? "opacity-40 cursor-not-allowed text-slate-400"
                              : testedFilterMode === "untested"
                              ? "text-sky-600 dark:text-sky-400 font-bold bg-sky-50/60 dark:bg-sky-950/40"
                              : "text-slate-700 dark:text-slate-200"
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <GraduationCap className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                            <span>Untested</span>
                          </span>
                          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 dark:bg-sky-950/80 text-sky-800 dark:text-sky-300">
                            {currentDocUntestedCount}
                          </span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Has Notes filter toggle button */}
                  <button
                    id="btn-filter-has-notes"
                    data-testid="btn-filter-has-notes"
                    disabled={currentDocHasNotesCount === 0}
                    onClick={() => {
                      if (currentDocHasNotesCount === 0) return;
                      handleStop();
                      setFilterHasNotesOnly((prev) => !prev);
                    }}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-all select-none shrink-0 ${
                      currentDocHasNotesCount === 0
                        ? "opacity-40 cursor-not-allowed bg-slate-100/70 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500 shadow-none"
                        : filterHasNotesOnly
                        ? "bg-amber-500 text-white border-amber-600 shadow-xs ring-2 ring-amber-400/40 cursor-pointer active:scale-95"
                        : "bg-slate-100 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700/80 hover:text-amber-600 dark:hover:text-amber-400 cursor-pointer active:scale-95"
                    }`}
                    title={
                      currentDocHasNotesCount === 0
                        ? "No sentences with user notes in this text (Add notes to any sentence to enable)"
                        : filterHasNotesOnly
                        ? "Showing sentences with user notes only (Click to show all)"
                        : `Filter by ${currentDocHasNotesCount} sentence${currentDocHasNotesCount > 1 ? "s" : ""} with user notes`
                    }
                  >
                    <StickyNote
                      className={`w-3.5 h-3.5 shrink-0 ${
                        currentDocHasNotesCount === 0
                          ? "text-slate-400 dark:text-slate-500"
                          : filterHasNotesOnly
                          ? "fill-white text-white"
                          : "text-amber-600 dark:text-amber-400"
                      }`}
                    />
                    <span className="font-bold text-xs whitespace-nowrap">Has Notes</span>
                    {currentDocHasNotesCount > 0 && (
                      <span
                        className={`px-1.5 py-0.2 rounded-full font-extrabold text-[10px] shrink-0 ${
                          filterHasNotesOnly
                            ? "bg-white text-amber-900"
                            : "bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700/80"
                        }`}
                      >
                        {currentDocHasNotesCount}
                      </span>
                    )}
                  </button>

                  {/* Vocabulary Multi-Select Filter */}
                  <VocabMultiSelectFilter
                    savedWords={savedWords}
                    documentSentences={document?.sentences || []}
                    selectedWords={selectedVocabFilters}
                    onChange={setSelectedVocabFilters}
                    onStopPlayback={handleStop}
                    onOpenChange={setIsVocabFilterOpen}
                  />

                  {/* Unified Quiz Status Filter (All Phrases, Included in Quiz, Excluded from Quiz, Contains Excluded Words) */}
                  <div ref={quizStatusFilterMenuRef} className="relative inline-flex items-center shrink-0">
                    {(() => {
                      const isQuizFiltered = quizStatusFilterMode !== "all";
                      const activeOptionLabel =
                        quizStatusFilterMode === "included"
                          ? "Included in Quiz"
                          : quizStatusFilterMode === "excluded"
                          ? "Excluded from Quiz"
                          : quizStatusFilterMode === "contains_excluded_words"
                          ? "Contains Excluded Words"
                          : quizStatusFilterMode === "with_url"
                          ? "With URL"
                          : "All Phrases";
                      const activeBadgeCount =
                        quizStatusFilterMode === "included"
                          ? currentDocQuizStatusCounts.included
                          : quizStatusFilterMode === "excluded"
                          ? currentDocQuizStatusCounts.excluded
                          : quizStatusFilterMode === "contains_excluded_words"
                          ? currentDocQuizStatusCounts.containsExcludedWords
                          : quizStatusFilterMode === "with_url"
                          ? currentDocQuizStatusCounts.withUrl
                          : 0;

                      return (
                        <>
                          <button
                            id="btn-filter-quiz-status"
                            data-testid="btn-filter-quiz-status"
                            type="button"
                            disabled={currentDocQuizStatusCounts.all === 0}
                            onClick={() => {
                              if (currentDocQuizStatusCounts.all === 0) return;
                              setIsQuizStatusFilterOpen((prev) => !prev);
                            }}
                            aria-haspopup="listbox"
                            aria-expanded={isQuizStatusFilterOpen}
                            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-all select-none shrink-0 ${
                              currentDocQuizStatusCounts.all === 0
                                ? "opacity-40 bg-slate-100/70 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed shadow-none"
                                : quizStatusFilterMode === "included"
                                ? "border-emerald-400 dark:border-emerald-600 bg-emerald-50/90 dark:bg-emerald-950/70 text-emerald-900 dark:text-emerald-200 ring-2 ring-emerald-500/20 shadow-xs cursor-pointer"
                                : quizStatusFilterMode === "excluded"
                                ? "border-amber-400 dark:border-amber-600 bg-amber-50/90 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 ring-2 ring-amber-500/20 shadow-xs cursor-pointer"
                                : quizStatusFilterMode === "contains_excluded_words"
                                ? "border-orange-400 dark:border-orange-600 bg-orange-50/90 dark:bg-orange-950/70 text-orange-900 dark:text-orange-200 ring-2 ring-orange-500/20 shadow-xs cursor-pointer"
                                : quizStatusFilterMode === "with_url"
                                ? "border-sky-400 dark:border-sky-600 bg-sky-50/90 dark:bg-sky-950/70 text-sky-900 dark:text-sky-200 ring-2 ring-sky-500/20 shadow-xs cursor-pointer"
                                : "bg-slate-100 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700/80 cursor-pointer"
                            }`}
                            title={`Filter by Quiz Status (${currentDocQuizStatusCounts.included} included, ${currentDocQuizStatusCounts.excluded} excluded, ${currentDocQuizStatusCounts.containsExcludedWords} with excluded words, ${currentDocQuizStatusCounts.withUrl} with URL)`}
                          >
                            {quizStatusFilterMode === "excluded" ? (
                              <Ban className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                            ) : quizStatusFilterMode === "contains_excluded_words" ? (
                              <AlertTriangle className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400 shrink-0" />
                            ) : quizStatusFilterMode === "with_url" ? (
                              <Link2 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                            ) : quizStatusFilterMode === "included" ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            ) : (
                              <Filter className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                            )}
                            <span className="text-slate-500 dark:text-slate-400 text-[11px] font-bold shrink-0">
                              Quiz / URL:
                            </span>
                            <span className="font-bold text-xs whitespace-nowrap">
                              {activeOptionLabel}
                            </span>
                            {isQuizFiltered && (
                              <span
                                className={`px-1.5 py-0.2 rounded-full font-extrabold text-[10px] shrink-0 ${
                                  quizStatusFilterMode === "included"
                                    ? "bg-emerald-600 text-white"
                                    : quizStatusFilterMode === "excluded"
                                    ? "bg-amber-600 text-white"
                                    : quizStatusFilterMode === "with_url"
                                    ? "bg-sky-600 text-white"
                                    : "bg-orange-600 text-white"
                                }`}
                              >
                                {activeBadgeCount}
                              </span>
                            )}
                            <ChevronDown
                              className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 shrink-0 ${
                                isQuizStatusFilterOpen ? "rotate-180" : ""
                              }`}
                            />
                          </button>

                          {isQuizStatusFilterOpen && (
                            <div
                              id="quiz-status-filter-dropdown-menu"
                              data-testid="quiz-status-filter-dropdown-menu"
                              role="listbox"
                              aria-label="Quiz / URL filter options"
                              style={{
                                ...quizStatusMenuStyle,
                                maxHeight: quizStatusMenuStyle.maxHeight || "min(380px, 60vh)",
                                overflowY: "auto",
                              }}
                              className="absolute top-full mt-1.5 z-50 bg-white dark:bg-slate-900 rounded-2xl p-2 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-1 animate-in fade-in zoom-in-95 duration-150 box-border"
                            >
                              <div className="flex items-center justify-between px-2 py-1 border-b border-slate-100 dark:border-slate-800">
                                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                                  Quiz / URL Filter
                                </span>
                                {isQuizFiltered && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      handleStop();
                                      setQuizStatusFilterMode("all");
                                      setIsQuizStatusFilterOpen(false);
                                    }}
                                    className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                                  >
                                    Reset (All)
                                  </button>
                                )}
                              </div>

                              {(
                                [
                                  {
                                    mode: "all" as QuizStatusFilterMode,
                                    label: "All Phrases",
                                    count: currentDocQuizStatusCounts.all,
                                    icon: <span className="w-2.5 h-2.5 rounded-full bg-slate-300 dark:bg-slate-600 shrink-0" />,
                                    activeClass:
                                      "bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-bold",
                                    badgeClass:
                                      "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300",
                                  },
                                  {
                                    mode: "included" as QuizStatusFilterMode,
                                    label: "Included in Quiz",
                                    count: currentDocQuizStatusCounts.included,
                                    icon: <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />,
                                    activeClass:
                                      "bg-emerald-50/80 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 font-bold",
                                    badgeClass:
                                      "bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300",
                                  },
                                  {
                                    mode: "excluded" as QuizStatusFilterMode,
                                    label: "Excluded from Quiz",
                                    count: currentDocQuizStatusCounts.excluded,
                                    icon: <Ban className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />,
                                    activeClass:
                                      "bg-amber-50/80 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 font-bold",
                                    badgeClass:
                                      "bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300",
                                  },
                                  {
                                    mode: "contains_excluded_words" as QuizStatusFilterMode,
                                    label: "Contains Excluded Words",
                                    subtitle: "Compound Dictionary word exclusions",
                                    count: currentDocQuizStatusCounts.containsExcludedWords,
                                    icon: <AlertTriangle className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400 shrink-0" />,
                                    activeClass:
                                      "bg-orange-50/80 dark:bg-orange-950/60 text-orange-800 dark:text-orange-200 font-bold",
                                    badgeClass:
                                      "bg-orange-100 dark:bg-orange-950/80 text-orange-800 dark:text-orange-300",
                                  },
                                  {
                                    mode: "with_url" as QuizStatusFilterMode,
                                    label: "With URL",
                                    subtitle: "Compound word Reference URL",
                                    count: currentDocQuizStatusCounts.withUrl,
                                    icon: <Link2 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />,
                                    activeClass:
                                      "bg-sky-50/80 dark:bg-sky-950/60 text-sky-800 dark:text-sky-200 font-bold",
                                    badgeClass:
                                      "bg-sky-100 dark:bg-sky-950/80 text-sky-800 dark:text-sky-300",
                                  },
                                ] as const
                              ).map((opt) => {
                                const isSelected = quizStatusFilterMode === opt.mode;
                                return (
                                  <button
                                    key={opt.mode}
                                    type="button"
                                    role="option"
                                    aria-selected={isSelected}
                                    data-testid={`quiz-status-option-${opt.mode}`}
                                    onClick={() => {
                                      handleStop();
                                      setQuizStatusFilterMode(opt.mode);
                                      setIsQuizStatusFilterOpen(false);
                                    }}
                                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer text-left ${
                                      isSelected
                                        ? opt.activeClass
                                        : "text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70"
                                    }`}
                                  >
                                    <span className="flex items-center gap-2 min-w-0">
                                      {opt.icon}
                                      <span className="flex flex-col min-w-0">
                                        <span className="leading-tight">{opt.label}</span>
                                        {"subtitle" in opt && opt.subtitle && (
                                          <span className="text-[10px] font-medium text-slate-400 dark:text-slate-500 leading-tight mt-0.5">
                                            {opt.subtitle}
                                          </span>
                                        )}
                                      </span>
                                    </span>
                                    <span className="flex items-center gap-1.5 shrink-0">
                                      {isSelected && (
                                        <Check className="w-3.5 h-3.5 text-current shrink-0" />
                                      )}
                                      <span
                                        className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold font-mono ${opt.badgeClass}`}
                                      >
                                        {opt.count}
                                      </span>
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </>
                      );
                    })()}
                  </div>

                  {/* Chapter Multi-Select Filter */}
                  <MultiSelectFilter
                    label="Filter Chapters"
                    shortLabel="Ch"
                    icon={<Layers className="w-3.5 h-3.5 text-indigo-500 shrink-0" />}
                    accentColor="indigo"
                    allLabel="All Chapters"
                    options={chapterOptions}
                    uncategorizedOption={
                      chapterCounts.uncategorized > 0
                        ? {
                            id: "uncategorized",
                            label: "No Chapter",
                            count: chapterCounts.uncategorized,
                          }
                        : undefined
                    }
                    selectedIds={selectedChapterFilters}
                    onChange={setSelectedChapterFilters}
                    onStopPlayback={handleStop}
                    onOpenChange={setIsChapterFilterOpen}
                    disabled={existingChapters.length === 0}
                    disabledTooltip="No chapter-tagged sentences in this text"
                  />

                  {/* Class Multi-Select Filter */}
                  <MultiSelectFilter
                    label="Filter Classes"
                    shortLabel="Class"
                    icon={<Hash className="w-3.5 h-3.5 text-teal-500 shrink-0" />}
                    accentColor="teal"
                    allLabel="All Classes"
                    options={classOptions}
                    uncategorizedOption={
                      classCounts.uncategorized > 0
                        ? {
                            id: "uncategorized",
                            label: "No Class",
                            count: classCounts.uncategorized,
                          }
                        : undefined
                    }
                    selectedIds={selectedClassFilters}
                    onChange={setSelectedClassFilters}
                    onStopPlayback={handleStop}
                    onOpenChange={setIsClassFilterOpen}
                    disabled={existingClasses.length === 0}
                    disabledTooltip="No class-tagged sentences in this text"
                  />

                  {/* Underline Filter Button (moved next to '# Class' filter) */}
                  <button
                    id="btn-filter-underline"
                    disabled={currentDocUnderlineCount === 0}
                    onClick={() => {
                      if (currentDocUnderlineCount === 0) return;
                      handleStop();
                      setFilterUnderlineOnly((prev) => !prev);
                    }}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-all select-none shrink-0 ${
                      currentDocUnderlineCount === 0
                        ? "opacity-40 cursor-not-allowed bg-slate-100/70 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500 shadow-none"
                        : filterUnderlineOnly
                        ? "bg-rose-600 text-white border-rose-700 shadow-xs ring-2 ring-rose-400/40 cursor-pointer active:scale-95"
                        : "bg-slate-100 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700/80 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer active:scale-95"
                    }`}
                    title={
                      currentDocUnderlineCount === 0
                        ? "No red-underlined compound words found (compounds missing from Custom Compound Word Dictionary)"
                        : filterUnderlineOnly
                        ? "Showing cards with red-underlined compound words only (Click to show all)"
                        : `Filter active deck by ${currentDocUnderlineCount} sentence card${currentDocUnderlineCount > 1 ? "s" : ""} containing red-underlined compound words`
                    }
                  >
                    <span className="font-bold text-xs whitespace-nowrap">Underline</span>
                    {currentDocUnderlineCount > 0 && (
                      <span
                        className={`px-1.5 py-0.2 rounded-full font-extrabold text-[10px] shrink-0 ${
                          filterUnderlineOnly
                            ? "bg-white text-rose-700"
                            : "bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-700/80"
                        }`}
                      >
                        {currentDocUnderlineCount}
                      </span>
                    )}
                  </button>

                  {/* Search Input across Mandarin, Pinyin, and English */}
                  <div
                    id="search-input-container"
                    className="w-full sm:w-auto flex items-center bg-slate-100 dark:bg-slate-800/80 px-3 py-1.5 sm:px-2.5 sm:py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                  >
                    <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
                    <input
                      id="search-input-field"
                      type="text"
                      value={searchQuery}
                      onChange={(e) => {
                        handleStop();
                        setSearchQuery(e.target.value);
                      }}
                      placeholder="Search Mandarin, Pinyin, English..."
                      className="bg-transparent text-slate-800 dark:text-slate-200 placeholder-slate-400 dark:placeholder-slate-500 font-medium text-xs outline-none px-2 sm:px-2 flex-1 min-w-0 w-full sm:w-52"
                    />
                    {searchQuery && (
                      <button
                        id="btn-clear-search"
                        onClick={() => {
                          handleStop();
                          setSearchQuery("");
                        }}
                        className="p-0.5 rounded-md hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors mr-0.5 cursor-pointer shrink-0"
                        title="Clear search"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
              )}
            </div>
          </div>

      {/* Main Reading Document Canvas - isolated stacking context ensures all scrolling sentence cards stay contained beneath sticky header bar */}
      <div id="sentence-card-list-container" className="flex-1 max-w-4xl mx-auto w-full px-3 sm:px-6 pt-2 sm:pt-3 pb-8 relative z-0 isolate">
        {!document || !document.sentences || document.sentences.length === 0 ? (
          <div className="py-16 sm:py-24 text-center px-4 max-w-lg mx-auto space-y-6">
            <div className="w-16 h-16 rounded-2xl bg-rose-50 dark:bg-rose-950/50 text-rose-500 border border-rose-200 dark:border-rose-800/80 flex items-center justify-center mx-auto shadow-sm">
              <CloudDownload className="w-8 h-8" />
            </div>
            <div className="space-y-2">
              <h3 className="text-xl font-bold text-slate-900 dark:text-white">
                No records available
              </h3>
              <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                The reading database is currently empty. Use <span className="font-semibold text-rose-600 dark:text-rose-400">Cloud Lesson Import</span> to import your lessons from Google Drive, Dropbox, or a direct link.
              </p>
            </div>
            <div className="flex items-center justify-center gap-3 flex-wrap pt-2">
              {onOpenCloudImport && (
                <button
                  id="btn-empty-cloud-import"
                  data-testid="btn-empty-cloud-import"
                  onClick={onOpenCloudImport}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-md shadow-rose-600/20 transition-all hover:scale-105 active:scale-95 cursor-pointer"
                  title="Import lessons and backups via Cloud Lesson Import"
                >
                  <CloudDownload className="w-4 h-4" />
                  <span>Cloud Lesson Import</span>
                </button>
              )}
              {onOpenUpload && (
                <button
                  onClick={onOpenUpload}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold text-xs border border-slate-200 dark:border-slate-700 shadow-xs transition-all hover:scale-105 active:scale-95 cursor-pointer"
                  title="Upload Excel spreadsheet (.xlsx, .xls) or custom .TXT file"
                >
                  <Upload className="w-4 h-4" />
                  <span>Upload Text / Excel</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Sentences Container or Empty Search State */}
            {displaySentences.length === 0 ? (
              <div className="py-16 text-center px-4 max-w-md mx-auto space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/80 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
                  <Filter className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    No records available
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {testedFilterMode === "tested"
                      ? "No sentences found that have participated in Practice Mode matching the active filters."
                      : testedFilterMode === "resume_later"
                      ? "No sentences found that are currently flagged to Resume Later matching the active filters."
                      : testedFilterMode === "untested"
                      ? "No untested sentences found in this document matching the active filters."
                      : quizStatusFilterMode === "included"
                      ? "No phrases included in quizzes match the active filters."
                      : quizStatusFilterMode === "excluded"
                      ? "No phrases excluded from quizzes match the active filters."
                      : quizStatusFilterMode === "contains_excluded_words"
                      ? "No phrases containing Compound Dictionary quiz-excluded words match the active filters."
                      : quizStatusFilterMode === "with_url"
                      ? "No sentences containing a Custom Compound word with a Reference URL match the active filters."
                      : filterTaggedOnly
                      ? "No sentences found with Tag ON matching the active filters."
                      : filterHasNotesOnly
                      ? "No sentences found with notes matching the active filters."
                      : filterUnderlineOnly
                      ? "No sentences found containing red-underlined compound words (compounds missing from the Custom Compound Word Dictionary)."
                      : isCompactMode && currentDocUnmutedCount === 0 && (document?.sentences?.length || 0) > 0
                      ? "All sentences in this document are currently muted. Compact View displays active, unmuted cards only."
                      : selectedVocabFilters.length > 0
                      ? `No sentences found containing the selected vocabulary (${selectedVocabFilters.join(", ")}).`
                      : selectedSyntaxFilters.length > 0
                      ? `No sentences matched the selected syntactic patterns (${selectedSyntaxFilters.join(", ")}).`
                      : "No sentences matched your query across Mandarin characters, Pinyin, or English translations."}
                  </p>
                </div>
                <div className="flex items-center justify-center gap-2 flex-wrap pt-1">
                  {isCompactMode && currentDocUnmutedCount === 0 && (document?.sentences?.length || 0) > 0 && (
                    <button
                      onClick={() => {
                        toggleCompactMode();
                      }}
                      className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs transition-all shadow-xs cursor-pointer active:scale-95"
                    >
                      Switch to Standard View
                    </button>
                  )}
                  {testedFilterMode !== "all" && (
                    <button
                      onClick={() => {
                        handleStop();
                        setTestedFilterMode("all");
                      }}
                      className={`px-4 py-2 rounded-xl text-white font-bold text-xs transition-all shadow-xs cursor-pointer active:scale-95 ${
                        testedFilterMode === "resume_later"
                          ? "bg-amber-600 hover:bg-amber-700"
                          : testedFilterMode === "untested"
                          ? "bg-sky-600 hover:bg-sky-700"
                          : "bg-emerald-600 hover:bg-emerald-700"
                      }`}
                    >
                      {testedFilterMode === "resume_later"
                        ? "Clear Resume Later Filter"
                        : testedFilterMode === "untested"
                        ? "Clear Untested Filter"
                        : "Clear Tested Filter"}
                    </button>
                  )}
                  {quizStatusFilterMode !== "all" && (
                    <button
                      onClick={() => {
                        handleStop();
                        setQuizStatusFilterMode("all");
                      }}
                      className={`px-4 py-2 rounded-xl text-white font-bold text-xs transition-all shadow-xs cursor-pointer active:scale-95 ${
                        quizStatusFilterMode === "included"
                          ? "bg-emerald-600 hover:bg-emerald-700"
                          : quizStatusFilterMode === "excluded"
                          ? "bg-amber-600 hover:bg-amber-700"
                          : quizStatusFilterMode === "with_url"
                          ? "bg-sky-600 hover:bg-sky-700"
                          : "bg-orange-600 hover:bg-orange-700"
                      }`}
                    >
                      Clear Quiz Filter
                    </button>
                  )}
                  {filterTaggedOnly && (
                    <button
                      onClick={() => {
                        handleStop();
                        setFilterTaggedOnly(false);
                      }}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition-all shadow-xs cursor-pointer active:scale-95"
                    >
                      Clear Tagged Filter
                    </button>
                  )}
                  {filterHasNotesOnly && (
                    <button
                      onClick={() => {
                        handleStop();
                        setFilterHasNotesOnly(false);
                      }}
                      className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs transition-all shadow-xs cursor-pointer active:scale-95"
                    >
                      Clear Notes Filter
                    </button>
                  )}
                  {filterUnderlineOnly && (
                    <button
                      onClick={() => {
                        handleStop();
                        setFilterUnderlineOnly(false);
                      }}
                      className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs transition-all shadow-xs cursor-pointer active:scale-95"
                    >
                      Clear Underline Filter
                    </button>
                  )}
                  {selectedVocabFilters.length > 0 && (
                    <button
                      onClick={() => {
                        handleStop();
                        setSelectedVocabFilters([]);
                      }}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition-all shadow-xs cursor-pointer active:scale-95"
                    >
                      Clear Vocabulary Filter
                    </button>
                  )}
                  {selectedSyntaxFilters.length > 0 && (
                    <button
                      onClick={() => {
                        handleStop();
                        setSelectedSyntaxFilters([]);
                      }}
                      className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs transition-all shadow-xs cursor-pointer active:scale-95"
                    >
                      Clear Syntactic Filter
                    </button>
                  )}
                  <button
                    onClick={handleResetAllFilters}
                    className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs transition-colors cursor-pointer border border-slate-200 dark:border-slate-700"
                  >
                    Reset All Filters
                  </button>
                </div>
              </div>
            ) : (
            <div className={isCompactMode ? "space-y-2.5 sm:space-y-3" : "space-y-6"}>
              {/* Screen reader live region for accessibility focus announcements */}
              <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
                {srAnnouncement}
              </div>
          {displaySentences.map((sentence, sIdx) => {
            const isActive = sIdx === effectiveActiveIdx;
            const isStarred = isSentenceStarred(sentence);
            const isMuted = Boolean(sentence.isMuted);
            const isExcludedFromQuiz = isSentenceExcludedFromQuiz(sentence);
            const isCardFocused = isActive;
            const importNumber = getSentenceImportIndex(sentence, sIdx);
            const isMp3AudioPlayback = Boolean(isMp3Playing || mp3PlaybackStatus === "playing");
            const isMp3Dimmed = isMp3AudioPlayback && !isActive;
            const isTtsDimmed = isVisualFocusActive && !isActive;

            // Resolved Constituent Sequence ($S + T + P + V + O$, including Adv and C, excluding particles)
            const cardConstituentSeq =
              constituentSequences[sentence.id] ||
              (sentence.text ? constituentSequences[sentence.text.trim()] : undefined) ||
              (sentence as any).constituentSequence ||
              (() => {
                const cached = getCachedSyntaxAnalysis(sentence.text?.trim());
                if (cached) return extractConstituentSequence(cached);
                return undefined;
              })();

            // Compact Card View Mode: Strictly enforces a Read-Only state on sentence cards.
            // All edit buttons, inline text inputs, and save actions are hidden.
            // Audio playback and word character lookup/selection remain fully functional.
            if (isCompactMode) {
              const mandarinText =
                sentence.words && sentence.words.length > 0
                  ? sentence.words.map((w) => w.char).join("")
                  : sentence.text;

              const effectiveTranslation =
                translations[sentence.id] ||
                sentence.englishTranslation ||
                sentence.translation ||
                translationService.getCached(mandarinText) ||
                "";

              return (
                <div
                  key={sentence.id}
                  id={`sentence-card-${sentence.id}`}
                  data-sentence-pinyin={sentence.pinyin}
                  data-import-index={importNumber}
                  data-card-id={`#${importNumber}`}
                  data-sentence-id={sentence.id}
                  data-card-layout-mode="compact"
                  data-read-only="true"
                  data-focused={isActive ? "true" : undefined}
                  data-active={isActive ? "true" : undefined}
                  data-dimmed={isMp3Dimmed ? "true" : isTtsDimmed ? "true" : undefined}
                  data-mp3-dimmed={isMp3Dimmed ? "true" : undefined}
                  tabIndex={isActive ? 0 : -1}
                  role="region"
                  aria-label={`Sentence ${importNumber}: ${sentence.text}`}
                  aria-current={isActive ? "true" : undefined}
                  onFocus={() => {
                    if (effectiveActiveIdx !== sIdx) {
                      transferFocusToSentenceCard(sentence.id, { smoothScroll: false });
                    }
                  }}
                  onKeyDown={(e) => {
                    const target = e.target as HTMLElement;
                    if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable) {
                      return;
                    }
                    if (e.key === "ArrowDown" || e.key === "j" || e.key === "J") {
                      e.preventDefault();
                      const nextIdx = Math.min(sIdx + 1, displaySentences.length - 1);
                      if (nextIdx !== sIdx && displaySentences[nextIdx]) {
                        transferFocusToSentenceCard(displaySentences[nextIdx].id, { smoothScroll: true });
                      }
                    } else if (e.key === "ArrowUp" || e.key === "k" || e.key === "K") {
                      e.preventDefault();
                      const prevIdx = Math.max(sIdx - 1, 0);
                      if (prevIdx !== sIdx && displaySentences[prevIdx]) {
                        transferFocusToSentenceCard(displaySentences[prevIdx].id, { smoothScroll: true });
                      }
                    } else if (e.key === "Enter" || e.key === " ") {
                      if (e.target === e.currentTarget) {
                        e.preventDefault();
                        handlePlaySentence(sIdx);
                      }
                    }
                  }}
                  onClickCapture={(e) => {
                    const target = e.target as HTMLElement;
                    const button = target.closest("button, [role='button']");
                    if (button && e.currentTarget.contains(button)) {
                      transferFocusToSentenceCard(sentence.id, { smoothScroll: false });
                    }
                  }}
                  onClick={() => {
                    if (isMuted) return;
                    transferFocusToSentenceCard(sentence.id, { smoothScroll: false });
                    if ((isMp3ModeActive || isMp3Playing) && sentence.audioStartTime !== undefined) {
                      handleMp3Seek(sentence.audioStartTime);
                      if (mp3PlaybackStatus !== "playing") {
                        handleMp3Play();
                      }
                    } else {
                      handlePlaySentence(sIdx);
                    }
                  }}
                  className={`group px-3 sm:px-4 py-9 sm:py-10 rounded-xl border transition-all duration-300 relative scroll-mt-56 sm:scroll-mt-40 outline-none focus:outline-none focus-visible:outline-none hover:z-10 ${
                    isMp3Dimmed
                      ? "opacity-50"
                      : isTtsDimmed
                      ? "opacity-50"
                      : isMuted && !isActive
                      ? "opacity-60"
                      : "opacity-100"
                  } ${
                    isActive
                      ? !isMuted || isMp3AudioPlayback
                        ? "active-sentence bg-rose-50 dark:bg-rose-950/60 border-rose-500 dark:border-rose-400 ring-4 ring-rose-500/50 dark:ring-rose-400/60 shadow-md cursor-pointer"
                        : "active-sentence bg-slate-100 dark:bg-slate-800/60 border-slate-400 dark:border-slate-600 ring-2 ring-slate-400/40 shadow-sm cursor-pointer"
                      : "bg-white dark:bg-slate-900/80 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 shadow-2xs cursor-pointer"
                  }`}
                  style={
                    isMp3Dimmed
                      ? { opacity: 0.5 }
                      : isTtsDimmed
                      ? { opacity: 0.5 }
                      : isMp3AudioPlayback && isActive
                      ? { opacity: 1 }
                      : undefined
                  }
                >
                  {/* Mobile Top Header Row / Desktop Top-Right: Audio Controls & Sentence Number in Compact Read-Only View */}
                  <div className="absolute top-2.5 left-3 right-3 pb-1.5 border-b border-slate-200/70 dark:border-slate-800/80 flex items-center justify-between gap-2 sm:left-auto sm:top-9 sm:right-3 sm:pb-0 sm:border-b-0 sm:justify-start sm:items-start sm:gap-1.5 z-10">
                    {/* Sentence number */}
                    <span
                      id={`sentence-counter-${sIdx}`}
                      data-sentence-id={sentence.id}
                      data-import-index={importNumber}
                      className={`text-[11px] font-mono font-bold text-center select-none leading-none tracking-tight transition-colors shrink-0 sm:pt-2 ${
                        isCardFocused ? "text-sky-600 dark:text-sky-400 font-extrabold" : "text-slate-400 dark:text-slate-500"
                      }`}
                      title={`Sentence #${importNumber}`}
                    >
                      #{importNumber}
                    </span>

                    {/* Speaker Audio Playback Button & Timestamp (inline on mobile row, stacked below Speaker on desktop) */}
                    <div className="flex items-center gap-1.5 sm:flex-col sm:items-center shrink-0">
                      {/* Audio Playback Button (Icon-only in Compact Read-Only View) */}
                      <button
                        id={`btn-listen-sentence-${sIdx}`}
                        type="button"
                        aria-label="Listen"
                        onClick={(e) => {
                          e.stopPropagation();
                          transferFocusToSentenceCard(sentence.id);
                          handlePlaySentence(sIdx);
                        }}
                        className={`p-1.5 sm:p-2 rounded-lg transition-all shadow-2xs cursor-pointer shrink-0 ${
                          isActive && (isPlayingAll || activeSentenceIdx === sIdx)
                            ? "bg-rose-600 hover:bg-rose-700 text-white ring-2 ring-rose-400 active:scale-95"
                            : "bg-rose-50 dark:bg-rose-950/80 hover:bg-rose-100 dark:hover:bg-rose-900 text-rose-700 dark:text-rose-200 border border-rose-200 dark:border-rose-800 active:scale-95"
                        }`}
                        title={
                          isActive && activeSentenceIdx === sIdx && sentenceLoopCount !== 1
                            ? `Listen (${currentMandarinRepeat}/${sentenceLoopCount})`
                            : "Listen"
                        }
                      >
                        <Volume2
                          className={`w-4 h-4 shrink-0 ${
                            isActive && (isPlayingAll || activeSentenceIdx === sIdx)
                              ? "text-white animate-pulse"
                              : "text-rose-600 dark:text-rose-400"
                          }`}
                        />
                      </button>

                      {/* Timestamp MM:SS badge */}
                      {sentence.audioStartTime !== undefined && (
                        <button
                          id={`btn-timestamp-compact-sentence-${sIdx}`}
                          data-sentence-id={sentence.id}
                          data-audio-start-time={sentence.audioStartTime}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            transferFocusToSentenceCard(sentence.id, { smoothScroll: false });
                            if (!isMp3ModeActive) {
                              setIsMp3ModeActive(true);
                            }
                            handleMp3Seek(sentence.audioStartTime!);
                            handleMp3Play();
                          }}
                          className="sm:mt-1 text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/80 dark:hover:bg-indigo-900 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 transition-colors cursor-pointer select-none shrink-0"
                          title={`Audio timestamp: ${formatSecondsToMmSs(sentence.audioStartTime)}. Click to play from here.`}
                        >
                          {formatSecondsToMmSs(sentence.audioStartTime)}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Read-Only Mandarin Text & Pinyin (Full card width on mobile, reserves right controls space on desktop) */}
                  <div className={`w-full mt-8 sm:mt-0 pr-0 sm:pr-20 ${sentence.audioStartTime !== undefined ? "sm:min-h-[3.5rem]" : ""}`}>
                    {sentence.words && sentence.words.length > 0 ? (
                      <div className="flex flex-wrap items-end gap-x-2 gap-y-2 select-text">
                        {groupWordsWithPunctuation(
                          isDetached ? detachCompoundWords(sentence.words) : sentence.words
                        ).map((unit) => {
                          if (unit.isStandalonePunctuation && unit.standaloneText) {
                            return (
                              <span
                                key={unit.id}
                                className={`${compactFontSizes.char} font-medium text-slate-700 dark:text-slate-300 select-none leading-none mb-0.5`}
                              >
                                {unit.standaloneText}
                              </span>
                            );
                          }

                          if (!unit.word) return null;
                          const word = unit.word;
                          const toneColorClass = settings.toneColoring
                            ? getToneColorClass(word.toneNumber)
                            : "text-slate-900 dark:text-white font-medium";

                          const isCompoundWord =
                            (word.charDetails && word.charDetails.length >= 2) ||
                            (Array.from(word.char.trim()).length >= 2 && /[\u4e00-\u9fa5]/.test(word.char));
                          const isCustom =
                            isCustomCompoundWord(word.char) ||
                            !!word.isCustomCompound ||
                            !!getCustomCompoundEntryByWord(word.char, false);
                          const isUnregisteredCompound = isCompoundWord && !isCustom;
                          const cleanWordChar = (word.char || "").trim();
                          const isQuizExcludedWord =
                            excludedCompoundWordsSet.has(cleanWordChar) ||
                            (!word.detachedFromCompound &&
                              Array.from(cleanWordChar).length === 1 &&
                              excludedSingleCharRulesSet.has(cleanWordChar));

                          // Check if word matches an entry in Saved Vocab
                          const isSavedVocab = Boolean(
                            savedWords &&
                            savedWords.length > 0 &&
                            word.char.trim() &&
                            savedWords.some((sw) => {
                              const saved = sw.word.trim();
                              const char = word.char.trim();
                              if (!saved || !char) return false;
                              return saved === char;
                            })
                          );

                          // Check if word matches an active vocabulary filter
                          const isFilteredVocab = isWordMatchingFilter(
                            word.char || (word as any).word,
                            selectedVocabFilters
                          );
                          const wordEnglish = resolveWordEnglishTranslation(word);

                          return (
                            <div key={unit.id} className="inline-flex items-end flex-nowrap shrink-0">
                              {unit.leadingPunctuation && (
                                <span className={`${compactFontSizes.char} font-medium text-slate-700 dark:text-slate-300 select-none leading-none mb-0.5 mr-0.5`}>
                                  {unit.leadingPunctuation}
                                </span>
                              )}
                              <div
                                onClick={(e) => {
                                  e.stopPropagation();
                                  saveLastPlayedIndex(sIdx);
                                  onSelectWord(word, sentence.text);
                                }}
                                onMouseEnter={() => {
                                  handleWordHoverLookup(word);
                                }}
                                onPointerEnter={() => {
                                  handleWordHoverLookup(word);
                                }}
                                data-saved-vocab={isSavedVocab && !isFilteredVocab && selectedVocabFilters.length === 0 ? "true" : undefined}
                                data-filtered-vocab={isFilteredVocab ? "true" : undefined}
                                data-quiz-excluded-word={isQuizExcludedWord ? "true" : undefined}
                                className="group/word flex flex-col items-center select-text cursor-pointer relative hover:z-30 hover:scale-105 active:scale-95 transition-all px-0.5 py-0.5 bg-transparent"
                              >
                                {/* Compact Word Hover Tooltip - English Translation Only */}
                                {wordEnglish && (
                                  <span
                                    role="tooltip"
                                    className="pointer-events-none absolute bottom-full mb-1 left-1/2 -translate-x-1/2 opacity-0 group-hover/word:opacity-100 transition-opacity duration-150 z-50 whitespace-nowrap max-w-[200px] sm:max-w-xs truncate rounded bg-amber-100 dark:bg-amber-200 text-amber-950 dark:text-slate-950 px-1.5 py-0.5 text-[10px] sm:text-[11px] font-semibold leading-tight shadow-md border border-amber-300 dark:border-amber-400 select-none"
                                  >
                                    {wordEnglish}
                                  </span>
                                )}
                                {/* Pinyin Above */}
                                {settings.pinyinDisplay !== "below" && (
                                  <span
                                    className={`${compactFontSizes.pinyin} font-sans font-semibold tracking-wide text-slate-600 dark:text-slate-300 mb-0.5`}
                                  >
                                    {!settings.toneColoring ? (
                                      word.pinyin
                                    ) : word.charDetails && word.charDetails.length > 1 ? (
                                      word.charDetails.map((cd, cdIdx) => (
                                        <span key={cdIdx} className={getToneColorClass(cd.toneNumber)}>
                                          {cd.pinyin}
                                        </span>
                                      ))
                                    ) : (
                                      <span className={getToneColorClass(word.toneNumber)}>
                                        {word.pinyin}
                                      </span>
                                    )}
                                  </span>
                                )}
                                {/* Mandarin Character */}
                                <span
                                  data-saved-vocab={isSavedVocab && !isFilteredVocab && selectedVocabFilters.length === 0 ? "true" : undefined}
                                  data-filtered-vocab={isFilteredVocab ? "true" : undefined}
                                  style={
                                    isFilteredVocab
                                      ? {
                                          borderBottom: "2px solid var(--color-filter-green)",
                                          color: "inherit",
                                        }
                                      : undefined
                                  }
                                  className={`${compactFontSizes.char} font-bold leading-none bg-transparent ${toneColorClass} ${
                                    isFilteredVocab
                                      ? "border-b-2 border-[var(--color-filter-green)] [border-bottom:2px_solid_var(--color-filter-green)]"
                                      : !isFilteredVocab && isSavedVocab && selectedVocabFilters.length === 0
                                      ? "underline decoration-yellow-400 dark:decoration-yellow-400 decoration-2 underline-offset-4"
                                      : !isFilteredVocab && isUnregisteredCompound
                                      ? "underline decoration-red-500 decoration-2 underline-offset-4"
                                      : ""
                                  }`}
                                >
                                  {word.char}
                                </span>
                                {/* Pinyin Below (when pinyinDisplay is below) */}
                                {settings.pinyinDisplay === "below" && (
                                  <span
                                    className={`${compactFontSizes.pinyin} font-sans font-semibold tracking-wide text-slate-600 dark:text-slate-300 mt-0.5`}
                                  >
                                    {!settings.toneColoring ? (
                                      word.pinyin
                                    ) : word.charDetails && word.charDetails.length > 1 ? (
                                      word.charDetails.map((cd, cdIdx) => (
                                        <span key={cdIdx} className={getToneColorClass(cd.toneNumber)}>
                                          {cd.pinyin}
                                        </span>
                                      ))
                                    ) : (
                                      <span className={getToneColorClass(word.toneNumber)}>
                                        {word.pinyin}
                                      </span>
                                    )}
                                  </span>
                                )}
                              </div>
                              {unit.trailingPunctuation && (
                                <span className={`${compactFontSizes.char} font-medium text-slate-700 dark:text-slate-300 select-none leading-none mb-0.5 ml-0.5`}>
                                  {unit.trailingPunctuation}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="space-y-1 select-text w-full min-w-0">
                        <div className={`${compactFontSizes.char} font-bold text-slate-900 dark:text-white leading-snug break-words`}>
                          {renderHighlightedText(
                            sentence.text,
                            selectedVocabFilters,
                            "border-b-2 border-[var(--color-filter-green)] [border-bottom:2px_solid_var(--color-filter-green)] bg-transparent font-bold",
                            {
                              borderBottom: "2px solid var(--color-filter-green)",
                              color: "inherit",
                            }
                          )}
                        </div>
                        {sentence.pinyin && (
                          <div className={`${compactFontSizes.pinyin} font-sans font-semibold text-slate-600 dark:text-slate-300 tracking-wide break-words`}>
                            {sentence.pinyin}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Read-Only English Translation */}
                  <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-xs sm:text-sm text-slate-600 dark:text-slate-300 font-sans italic leading-relaxed select-text">
                    {effectiveTranslation ? (
                      <span>{effectiveTranslation}</span>
                    ) : loadingTranslations[sentence.id] ? (
                      <span className="inline-flex items-center gap-1.5 text-slate-400 not-italic text-xs">
                        <Loader2 className="w-3 h-3 animate-spin text-sky-500 shrink-0" />
                        <span>Translating...</span>
                      </span>
                    ) : (
                      <span className="text-slate-400 dark:text-slate-500 not-italic text-xs">
                        No translation available
                      </span>
                    )}
                  </div>
                </div>
              );
            }

            return (
              <div
                key={sentence.id}
                id={`sentence-card-${sentence.id}`}
                data-sentence-pinyin={sentence.pinyin}
                data-import-index={importNumber}
                data-card-id={`#${importNumber}`}
                data-sentence-id={sentence.id}
                data-focused={isActive ? "true" : undefined}
                data-active={isActive ? "true" : undefined}
                data-dimmed={isMp3Dimmed ? "true" : isTtsDimmed ? "true" : undefined}
                data-mp3-dimmed={isMp3Dimmed ? "true" : undefined}
                tabIndex={isActive ? 0 : -1}
                role="region"
                aria-label={`Sentence ${importNumber}: ${sentence.text}`}
                aria-current={isActive ? "true" : undefined}
                onFocus={() => {
                  if (effectiveActiveIdx !== sIdx) {
                    transferFocusToSentenceCard(sentence.id, { smoothScroll: false });
                  }
                }}
                onKeyDown={(e) => {
                  const target = e.target as HTMLElement;
                  if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable) {
                    return;
                  }
                  if (e.key === "ArrowDown" || e.key === "j" || e.key === "J") {
                    e.preventDefault();
                    const nextIdx = Math.min(sIdx + 1, displaySentences.length - 1);
                    if (nextIdx !== sIdx && displaySentences[nextIdx]) {
                      transferFocusToSentenceCard(displaySentences[nextIdx].id, { smoothScroll: true });
                    }
                  } else if (e.key === "ArrowUp" || e.key === "k" || e.key === "K") {
                    e.preventDefault();
                    const prevIdx = Math.max(sIdx - 1, 0);
                    if (prevIdx !== sIdx && displaySentences[prevIdx]) {
                      transferFocusToSentenceCard(displaySentences[prevIdx].id, { smoothScroll: true });
                    }
                  } else if (e.key === "Enter" || e.key === " ") {
                    if (e.target === e.currentTarget) {
                      e.preventDefault();
                      handlePlaySentence(sIdx);
                    }
                  }
                }}
                onClickCapture={(e) => {
                  const target = e.target as HTMLElement;
                  const button = target.closest("button, [role='button']");
                  if (button && e.currentTarget.contains(button)) {
                    transferFocusToSentenceCard(sentence.id, { smoothScroll: false });
                  }
                }}
                onClick={() => {
                  if (isMuted) return;
                  transferFocusToSentenceCard(sentence.id, { smoothScroll: false });
                  if ((isMp3ModeActive || isMp3Playing) && sentence.audioStartTime !== undefined) {
                    handleMp3Seek(sentence.audioStartTime);
                    if (mp3PlaybackStatus !== "playing") {
                      handleMp3Play();
                    }
                  }
                }}
                className={`group p-4 sm:p-6 rounded-2xl border transition-all duration-300 relative scroll-mt-56 sm:scroll-mt-40 outline-none focus:outline-none focus-visible:outline-none hover:z-10 ${
                  isMp3Dimmed
                    ? "opacity-50"
                    : isTtsDimmed
                    ? "opacity-50"
                    : isMuted && !isActive
                    ? "opacity-60"
                    : "opacity-100"
                } ${
                  isActive
                    ? !isMuted || isMp3AudioPlayback
                      ? "active-sentence bg-rose-50 dark:bg-rose-950/60 border-rose-500 dark:border-rose-400 ring-4 ring-rose-500/50 dark:ring-rose-400/60 shadow-lg cursor-pointer"
                      : "active-sentence bg-slate-100 dark:bg-slate-800/60 border-slate-400 dark:border-slate-600 ring-2 ring-slate-400/40 shadow-sm cursor-pointer"
                    : "bg-white dark:bg-slate-900/80 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 shadow-xs cursor-pointer"
                }`}
                style={
                  isMp3Dimmed
                    ? { opacity: 0.5 }
                    : isTtsDimmed
                    ? { opacity: 0.5 }
                    : isMp3AudioPlayback && isActive
                    ? { opacity: 1 }
                    : undefined
                }
              >
                {/* Read-Only Star Status Indicator, Quiz Exclusion Status, Quiz Status Indicator & Centered Sentence Counter */}
                <div className="absolute top-3.5 right-3.5 sm:top-4 sm:right-4 flex flex-col items-center gap-1 z-10">
                  {!isMuted && (
                    <div className="flex items-center gap-1.5">
                      {/* Sentence Quiz Exclusion Badge Indicator */}
                      {isExcludedFromQuiz && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onToggleExcludeQuizSentence) {
                              onToggleExcludeQuizSentence(sentence);
                            }
                          }}
                          className="p-2 rounded-xl select-none transition-all duration-200 cursor-pointer shadow-xs bg-amber-100 dark:bg-amber-950/80 text-amber-600 dark:text-amber-400 border border-amber-300 dark:border-amber-700 hover:ring-2 hover:ring-amber-400/50"
                          title="Excluded from all sentence quizzes (click to re-include in quizzes)"
                          aria-label="Excluded from quiz"
                        >
                          <Ban className="w-4 h-4" />
                        </button>
                      )}
                      {/* Sentence Card Quiz Status Icon: Rendered directly to the left of the Star icon in non-compact view */}
                      {(() => {
                        const quizStatus = getSentenceQuizStatus(
                          sentence,
                          scopeKey,
                          sentenceLedger.participatedSentenceKeys,
                          savedPracticeSession
                        );
                        if (!quizStatus.isTested) return null;
                        return (
                          <div className="relative group/quiz-status" data-quiz-status-icon="true">
                            <button
                              id={`quiz-status-sentence-${sIdx}`}
                              data-testid={`quiz-status-sentence-${sIdx}`}
                              type="button"
                              aria-label={`Quiz status: ${quizStatus.tooltipText}`}
                              title={quizStatus.tooltipText}
                              onClick={(e) => {
                                e.stopPropagation();
                                setTappedTooltipSentenceId((prev) =>
                                  prev === sentence.id ? null : sentence.id
                                );
                              }}
                              className={`p-2 rounded-xl select-none transition-all duration-200 cursor-pointer shadow-xs focus:outline-hidden ${
                                quizStatus.isResumedLater
                                  ? "bg-amber-100 dark:bg-amber-950/80 text-amber-600 dark:text-amber-400 border border-amber-300 dark:border-amber-700 hover:ring-2 hover:ring-amber-400/50"
                                  : "bg-emerald-100 dark:bg-emerald-950/80 text-emerald-600 dark:text-emerald-400 border border-emerald-300 dark:border-emerald-700 hover:ring-2 hover:ring-emerald-400/50"
                              }`}
                            >
                              <GraduationCap className="w-4 h-4" />
                            </button>

                            {/* Hover / Tap Tooltip */}
                            <div
                              role="tooltip"
                              className={`absolute top-full right-0 mt-1.5 z-50 whitespace-nowrap px-2.5 py-1 rounded-lg text-[11px] font-semibold shadow-lg transition-all pointer-events-none select-none ${
                                tappedTooltipSentenceId === sentence.id
                                  ? "opacity-100 visible"
                                  : "opacity-0 invisible group-hover/quiz-status:opacity-100 group-hover/quiz-status:visible"
                              } ${
                                quizStatus.isResumedLater
                                  ? "bg-amber-900 text-amber-100 border border-amber-700"
                                  : "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 border border-slate-700 dark:border-slate-300"
                              }`}
                            >
                              {quizStatus.tooltipText}
                            </div>
                          </div>
                        );
                      })()}

                      {/* Read-Only Star Status Indicator (Saved for Review Later) */}
                      <div
                        id={`star-sentence-${sIdx}`}
                        className={`p-2 rounded-xl select-none transition-all duration-200 cursor-default ${
                          isStarred
                            ? "bg-amber-100 dark:bg-amber-950/80 text-amber-500 shadow-xs border border-amber-300 dark:border-amber-700"
                            : "bg-slate-100/70 dark:bg-slate-800/60 text-slate-400 dark:text-slate-500 border border-slate-200/60 dark:border-slate-700/60"
                        }`}
                        title={isStarred ? "Starred sentence (Review Later)" : "Not starred"}
                        aria-label={isStarred ? "Starred sentence" : "Unstarred sentence"}
                      >
                        <Star
                          className={`w-4 h-4 ${
                            isStarred ? "fill-amber-400 text-amber-500" : ""
                          }`}
                        />
                      </div>
                    </div>
                  )}

                  {/* Sentence Counter */}
                  <div className="flex flex-col items-center">
                    <span
                      id={`sentence-counter-${sIdx}`}
                      data-sentence-id={sentence.id}
                      data-import-index={importNumber}
                      className={`text-[11px] font-mono font-bold text-center select-none leading-none tracking-tight transition-colors ${
                        isCardFocused ? "text-sky-600 dark:text-sky-400 font-extrabold" : "text-slate-400 dark:text-slate-500"
                      }`}
                      title={`Sentence #${importNumber}`}
                    >
                      #{importNumber}
                    </span>
                    {sentence.audioStartTime !== undefined && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          transferFocusToSentenceCard(sentence.id, { smoothScroll: false });
                          if (!isMp3ModeActive) {
                            setIsMp3ModeActive(true);
                          }
                          handleMp3Seek(sentence.audioStartTime!);
                          handleMp3Play();
                        }}
                        className="mt-1 text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/80 dark:hover:bg-indigo-900 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 transition-colors cursor-pointer select-none"
                        title={`Audio timestamp: ${formatSecondsToMmSs(sentence.audioStartTime)}. Click to play from here.`}
                      >
                        {formatSecondsToMmSs(sentence.audioStartTime)}
                      </button>
                    )}
                  </div>
                </div>

                {/* Constituent Sequence Display ($S + T + P + V + O$, including Adv and C, excluding particles) */}
                {cardConstituentSeq && (
                  <div
                    id={`constituent-sequence-${sIdx}`}
                    data-sentence-id={sentence.id}
                    data-constituent-sequence={cardConstituentSeq}
                    className="mb-2 sm:mb-2.5 flex items-center gap-1.5 flex-wrap"
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        saveLastPlayedIndex(sIdx);
                        transferFocusToSentenceCard(sentence.id);
                        setAnalyzingSentence(sentence);
                        setAnalyzingSentenceIdx(sIdx);
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-indigo-50/90 hover:bg-indigo-100/90 dark:bg-indigo-950/70 dark:hover:bg-indigo-900/70 border border-indigo-200/80 dark:border-indigo-800/60 shadow-2xs transition-all cursor-pointer group/seq"
                      title="Click to view full Mandarin Syntactic Analysis breakdown"
                    >
                      <Network className="w-3 h-3 text-indigo-600 dark:text-indigo-400 shrink-0 group-hover/seq:scale-110 transition-transform" />
                      <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                        Syntax:
                      </span>
                      <span className="text-[11px] sm:text-xs font-mono font-bold text-indigo-700 dark:text-indigo-300 tracking-wide">
                        {cardConstituentSeq}
                      </span>
                    </button>
                  </div>
                )}

                {/* Sentence Words Grid (with right padding to prevent characters & Pinyin from overlapping the Save for Review Later star icon) */}
                <div className="flex flex-wrap items-end gap-x-2.5 gap-y-4 pr-12 sm:pr-14">
                  {groupWordsWithPunctuation(
                    isDetached ? detachCompoundWords(sentence.words) : sentence.words
                  ).map((unit) => {
                    if (unit.isStandalonePunctuation && unit.standaloneText) {
                      return (
                        <span
                          key={unit.id}
                          className={`${fontSizes.char} font-medium text-slate-700 dark:text-slate-300 select-none leading-none mb-0.5`}
                        >
                          {unit.standaloneText}
                        </span>
                      );
                    }

                    if (!unit.word) return null;
                    const word = unit.word;
                    const showPinyin = settings.pinyinDisplay !== "none" && word.pinyin;
                    const toneColorClass = settings.toneColoring
                      ? getToneColorClass(word.toneNumber)
                      : "text-slate-900 dark:text-white font-medium";

                    // Check if word matches an entry in Saved Vocab
                    const isSavedVocab = Boolean(
                      savedWords &&
                      savedWords.length > 0 &&
                      word.char.trim() &&
                      savedWords.some((sw) => {
                        const saved = sw.word.trim();
                        const char = word.char.trim();
                        if (!saved || !char) return false;
                        return saved === char;
                      })
                    );

                    // Check if word matches an active vocabulary filter
                    const isFilteredVocab = isWordMatchingFilter(
                      word.char || (word as any).word,
                      selectedVocabFilters
                    );

                    const isCompoundWord =
                      (word.charDetails && word.charDetails.length >= 2) ||
                      (Array.from(word.char.trim()).length >= 2 && /[\u4e00-\u9fa5]/.test(word.char));
                    const isCustom =
                      isCustomCompoundWord(word.char) ||
                      !!word.isCustomCompound ||
                      !!getCustomCompoundEntryByWord(word.char, false);
                    const isUnregisteredCompound = isCompoundWord && !isCustom;
                    const cleanWordChar = (word.char || "").trim();
                    const isQuizExcludedWord =
                      excludedCompoundWordsSet.has(cleanWordChar) ||
                      (!word.detachedFromCompound &&
                        Array.from(cleanWordChar).length === 1 &&
                        excludedSingleCharRulesSet.has(cleanWordChar));
                    const compoundReferenceHref = cleanWordChar
                      ? compoundReferenceUrlsMap.get(cleanWordChar)
                      : undefined;
                    const hasCompoundReferenceUrl = Boolean(compoundReferenceHref);
                    const wordEnglish = resolveWordEnglishTranslation(word);

                    return (
                      <div key={unit.id} className="inline-flex items-end flex-nowrap shrink-0">
                        {unit.leadingPunctuation && (
                          <span
                            className={`${fontSizes.char} font-medium text-slate-700 dark:text-slate-300 select-none leading-none mb-0.5 mr-0.5`}
                          >
                            {unit.leadingPunctuation}
                          </span>
                        )}

                        <div
                          onClick={(e) => {
                            e.stopPropagation();
                            if (isDetached) return;
                            saveLastPlayedIndex(sIdx);
                            onSelectWord(word, sentence.text);
                          }}
                          onMouseEnter={() => {
                            if (!isDetached) handleWordHoverLookup(word);
                          }}
                          onPointerEnter={() => {
                            if (!isDetached) handleWordHoverLookup(word);
                          }}
                          data-saved-vocab={isSavedVocab ? "true" : undefined}
                          data-filtered-vocab={isFilteredVocab ? "true" : undefined}
                          data-quiz-excluded-word={isQuizExcludedWord ? "true" : undefined}
                          data-has-reference-link={!isCompactMode && hasCompoundReferenceUrl ? "true" : undefined}
                          className={`group/word flex flex-col items-center transition-all relative ${
                            isDetached
                              ? "cursor-default select-text"
                              : "cursor-pointer hover:z-30 hover:scale-110 active:scale-95"
                          } ${
                            isFilteredVocab
                              ? "bg-emerald-100 dark:bg-emerald-950/80 border-2 border-emerald-500 dark:border-emerald-400 text-emerald-950 dark:text-emerald-100 px-2 py-1 rounded-xl shadow-md ring-2 ring-emerald-500/40"
                              : isSavedVocab
                              ? "bg-amber-200/90 dark:bg-amber-400/30 border border-amber-400 dark:border-amber-400/60 px-2 py-1 rounded-xl shadow-xs ring-2 ring-amber-400/50"
                              : "px-0.5 py-0.5"
                          }`}
                        >
                          {!isCompactMode && hasCompoundReferenceUrl && settings.pinyinDisplay === "above" && showPinyin && (
                            <span
                              data-testid="word-reference-link-indicator"
                              aria-label="Has Reference Link in Custom Compound Dictionary"
                              title={`Reference Link: ${compoundReferenceHref}`}
                              className="pointer-events-none select-none absolute -top-1.5 -right-1.5 inline-flex items-center justify-center z-20"
                            >
                              <Check
                                className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-emerald-600 dark:text-emerald-400 drop-shadow-[0_1px_1px_rgba(255,255,255,0.95)] dark:drop-shadow-[0_1px_1px_rgba(15,23,42,0.95)]"
                                strokeWidth={3.25}
                              />
                            </span>
                          )}
                          {/* Compact Word Hover Tooltip - English Translation Only */}
                          {wordEnglish && (
                            <span
                              role="tooltip"
                              className="pointer-events-none absolute bottom-full mb-1 left-1/2 -translate-x-1/2 opacity-0 group-hover/word:opacity-100 transition-opacity duration-150 z-50 whitespace-nowrap max-w-[200px] sm:max-w-xs truncate rounded bg-amber-100 dark:bg-amber-200 text-amber-950 dark:text-slate-950 px-1.5 py-0.5 text-[10px] sm:text-[11px] font-semibold leading-tight shadow-md border border-amber-300 dark:border-amber-400 select-none"
                            >
                              {wordEnglish}
                            </span>
                          )}
                          {/* Pinyin Above */}
                          {settings.pinyinDisplay === "above" && showPinyin && (
                            <span
                              title={isQuizExcludedWord ? "Excluded from all word quizzes & distractors" : undefined}
                              className={`${fontSizes.pinyin} font-sans font-semibold tracking-wide ${
                                isFilteredVocab
                                  ? "text-emerald-950 dark:text-emerald-200 font-bold"
                                  : isSavedVocab
                                  ? "text-amber-950 dark:text-amber-200 font-bold"
                                  : ""
                              } mb-1 flex items-center gap-1 ${
                                isQuizExcludedWord
                                  ? "underline decoration-slate-300 dark:decoration-slate-500 decoration-2 underline-offset-2 [&>span]:underline [&>span]:decoration-slate-300 dark:[&>span]:decoration-slate-500 [&>span]:decoration-2 [&>span]:underline-offset-2"
                                  : ""
                              }`}
                            >
                              {isFilteredVocab ? (
                                <span className="text-emerald-950 dark:text-emerald-200">
                                  {word.pinyin}
                                </span>
                              ) : isSavedVocab || !settings.toneColoring ? (
                                <span className={isSavedVocab ? "" : "text-slate-700 dark:text-slate-200"}>
                                  {word.pinyin}
                                </span>
                              ) : word.charDetails && word.charDetails.length > 1 ? (
                                word.charDetails.map((cd, cdIdx) => (
                                  <span key={cdIdx} className={getToneColorClass(cd.toneNumber)}>
                                    {cd.pinyin}
                                  </span>
                                ))
                              ) : (
                                <span className={getToneColorClass(word.toneNumber)}>
                                  {word.pinyin}
                                </span>
                              )}
                            </span>
                          )}

                          {/* Character Display */}
                          <span
                            data-saved-vocab={isSavedVocab ? "true" : undefined}
                            data-filtered-vocab={isFilteredVocab ? "true" : undefined}
                            className={`relative ${fontSizes.char} font-bold leading-none ${
                              isFilteredVocab
                                ? "text-emerald-950 dark:text-emerald-100 font-extrabold"
                                : isSavedVocab && !settings.toneColoring
                                ? "text-amber-950 dark:text-amber-100 font-extrabold"
                                : ""
                            } tracking-wider flex items-center ${
                              !isCompactMode && isWordTestedInWordsMode(word.char)
                                ? "underline decoration-emerald-500 dark:decoration-emerald-400 decoration-2 underline-offset-4"
                                : isUnregisteredCompound && !isFilteredVocab
                                ? "underline decoration-red-500 decoration-2 underline-offset-4"
                                : ""
                            }`}
                          >
                            {!isCompactMode && hasCompoundReferenceUrl && !(settings.pinyinDisplay === "above" && showPinyin) && (
                              <span
                                data-testid="word-reference-link-indicator"
                                aria-label="Has Reference Link in Custom Compound Dictionary"
                                title={`Reference Link: ${compoundReferenceHref}`}
                                className="pointer-events-none select-none absolute -top-2.5 -right-2 inline-flex items-center justify-center z-20"
                              >
                                <Check
                                  className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-emerald-600 dark:text-emerald-400 drop-shadow-[0_1px_1px_rgba(255,255,255,0.95)] dark:drop-shadow-[0_1px_1px_rgba(15,23,42,0.95)]"
                                  strokeWidth={3.25}
                                />
                              </span>
                            )}
                            {isFilteredVocab ? (
                              <span className="text-emerald-950 dark:text-emerald-100 font-extrabold">
                                {word.char}
                              </span>
                            ) : isSavedVocab || !settings.toneColoring ? (
                              <span className={isSavedVocab ? "" : "text-slate-900 dark:text-white font-medium"}>
                                {word.char}
                              </span>
                            ) : word.charDetails && word.charDetails.length > 1 ? (
                              word.charDetails.map((cd, cdIdx) => (
                                <span key={cdIdx} className={getToneColorClass(cd.toneNumber)}>
                                  {cd.char}
                                </span>
                              ))
                            ) : (
                              <span className={toneColorClass}>
                                {word.char}
                              </span>
                            )}
                          </span>

                          {/* Pinyin Below */}
                          {settings.pinyinDisplay === "below" && showPinyin && (
                            <span
                              title={isQuizExcludedWord ? "Excluded from all word quizzes & distractors" : undefined}
                              className={`${fontSizes.pinyin} font-sans font-semibold tracking-wide ${
                                isFilteredVocab
                                  ? "text-emerald-950 dark:text-emerald-200 font-bold"
                                  : isSavedVocab
                                  ? "text-amber-950 dark:text-amber-200 font-bold"
                                  : ""
                              } mt-1 flex items-center gap-1 ${
                                isQuizExcludedWord
                                  ? "underline decoration-slate-300 dark:decoration-slate-500 decoration-2 underline-offset-2 [&>span]:underline [&>span]:decoration-slate-300 dark:[&>span]:decoration-slate-500 [&>span]:decoration-2 [&>span]:underline-offset-2"
                                  : ""
                              }`}
                            >
                              {isFilteredVocab ? (
                                <span className="text-emerald-950 dark:text-emerald-200">
                                  {word.pinyin}
                                </span>
                              ) : isSavedVocab || !settings.toneColoring ? (
                                <span className={isSavedVocab ? "" : "text-slate-700 dark:text-slate-200"}>
                                  {word.pinyin}
                                </span>
                              ) : word.charDetails && word.charDetails.length > 1 ? (
                                word.charDetails.map((cd, cdIdx) => (
                                  <span key={cdIdx} className={getToneColorClass(cd.toneNumber)}>
                                    {cd.pinyin}
                                  </span>
                                ))
                              ) : (
                                <span className={getToneColorClass(word.toneNumber)}>
                                  {word.pinyin}
                                </span>
                              )}
                            </span>
                          )}
                        </div>

                        {unit.trailingPunctuation && (
                          <span
                            className={`${fontSizes.char} font-medium text-slate-700 dark:text-slate-300 select-none leading-none mb-0.5 ml-0 sm:ml-0.5`}
                            title="Punctuation"
                          >
                            {unit.trailingPunctuation}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Editable Sentence English Translation Field */}
                {!isMuted &&
                  (loadingTranslations[sentence.id] ||
                    (translations[sentence.id] && visibleTranslations[sentence.id] !== false)) && (
                    <div>
                      <SentenceTranslationField
                        sentenceId={sentence.id}
                        chineseText={
                          sentence.words && sentence.words.length > 0
                            ? sentence.words.map((w) => w.char).join("")
                            : sentence.text
                        }
                        pinyinText={sentence.pinyin}
                        initialTranslation={
                          translations[sentence.id] ||
                          sentence.englishTranslation ||
                          sentence.translation
                        }
                        isVisible={visibleTranslations[sentence.id] !== false}
                        onToggleVisible={() => handleTranslateSentence(sentence)}
                        onUpdateTranslation={(id, newTrans) => {
                          setTranslations((prev) => ({ ...prev, [id]: newTrans }));
                          onUpdateSentenceTranslation?.(id, newTrans);
                        }}
                        readOnly={isDetached}
                        className="mt-3.5"
                      />
                    </div>
                  )}

                {/* Editable Sentence Notes Field directly underneath English Translation */}
                {!isMuted && (
                  <div>
                    <SentenceNotesField
                      sentenceId={sentence.id}
                      notes={sentence.notes}
                      onUpdateNotes={onUpdateSentenceNotes}
                      readOnly={isDetached}
                      className={
                        loadingTranslations[sentence.id] ||
                        (translations[sentence.id] && visibleTranslations[sentence.id] !== false)
                          ? "mt-2.5"
                          : "mt-3.5"
                      }
                    />
                  </div>
                )}

                {/* Action Toolbar on Hover / Active */}
                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800/80">
                  {isMuted ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-400 dark:text-slate-500 italic">
                        Sentence is muted (skipped during playback)
                      </span>
                      {/* Active Blue Unmute Button */}
                      <button
                        id={`btn-mute-sentence-${sIdx}`}
                        type="button"
                        aria-label="Unmute sentence"
                        onClick={(e) => {
                          e.stopPropagation();
                          transferFocusToSentenceCard(sentence.id);
                          if (activeSentenceIdx === sIdx) {
                            handleStop();
                          }
                          if (onToggleMuteSentence) {
                            onToggleMuteSentence(sentence);
                          }
                        }}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all shrink-0 border bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/80 text-blue-700 dark:text-blue-300 border-blue-300 dark:border-blue-700 shadow-2xs cursor-pointer"
                        title="Unmute sentence"
                      >
                        <VolumeX className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                        <span>Unmute</span>
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                          {lastPlayedIdx === sIdx && !isActive && (
                            <span className="text-[10px] font-bold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60 px-2 py-0.5 rounded-full border border-rose-200 dark:border-rose-800 shrink-0 mr-1">
                              Resume position
                            </span>
                          )}

                          {/* 1. Translate / Hide Button */}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              saveLastPlayedIndex(sIdx);
                              transferFocusToSentenceCard(sentence.id);
                              handleTranslateSentence(sentence);
                            }}
                            disabled={loadingTranslations[sentence.id]}
                            className={`flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-all shrink-0 ${
                              translations[sentence.id] && visibleTranslations[sentence.id] !== false
                                ? "bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-300 border border-sky-200 dark:border-sky-800 cursor-pointer"
                                : "bg-slate-100 dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-sky-950/50 hover:text-sky-600 dark:hover:text-sky-400 text-slate-700 dark:text-slate-200 cursor-pointer"
                            }`}
                            title="Translate sentence to English"
                          >
                            {loadingTranslations[sentence.id] ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-500 shrink-0" />
                            ) : (
                              <Languages className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                            )}
                            <span>
                              {loadingTranslations[sentence.id] ? (
                                "Translating..."
                              ) : translations[sentence.id] ? (
                                visibleTranslations[sentence.id] !== false ? (
                                  <>
                                    <span className="inline sm:hidden">Hide</span>
                                    <span className="hidden sm:inline">Hide Translation</span>
                                  </>
                                ) : (
                                  <>
                                    <span className="inline sm:hidden">Show</span>
                                    <span className="hidden sm:inline">Show Translation</span>
                                  </>
                                )
                              ) : (
                                "Trans"
                              )}
                            </span>
                          </button>

                          {/* 2. Example Phrases Generator inline button ('Examples') */}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              saveLastPlayedIndex(sIdx);
                              transferFocusToSentenceCard(sentence.id);
                              setSelectedExampleSentence(sentence);
                              setSelectedExampleSentenceIdx(sIdx);
                            }}
                            className="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors shrink-0 bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
                            title="Generate 3 example phrases using words from this sentence"
                          >
                            <Sparkles className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                            <span>Examples</span>
                          </button>

                          {/* 2b. Sentence Variants Generator inline button ('Variants') */}
                          <button
                            id={`btn-variants-sentence-${sIdx}`}
                            data-testid={`btn-variants-sentence-${sIdx}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              saveLastPlayedIndex(sIdx);
                              transferFocusToSentenceCard(sentence.id);
                              setVariantsTargetSentence(sentence);
                              setVariantsTargetSentenceIdx(sIdx);
                            }}
                            className="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors shrink-0 bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
                            title="Analyze sentence and show 2–3 natural ways to say it (Everyday Casual, Concise/Idiomatic, Polite/Formal)"
                          >
                            <GitBranch className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                            <span>Variants</span>
                          </button>

                          {/* 3. Syntactic Analysis (S-T-P-V-O) Button ('Analyze') */}
                          <button
                            id={`btn-analyze-sentence-${sIdx}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              saveLastPlayedIndex(sIdx);
                              transferFocusToSentenceCard(sentence.id);
                              setAnalyzingSentence(sentence);
                              setAnalyzingSentenceIdx(sIdx);
                            }}
                            className="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors shrink-0 bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
                            title="Analyze sentence syntactic structure: Subject (S), Time (T), Place (P), Action/Verb (V), Object (O)"
                          >
                            <Network className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                            <span>Analyze</span>
                          </button>

                          {/* 4. Assign Chapter & Class button ('Ch x Cl x') */}
                          {onAssignSentenceCategory && (
                            <button
                              disabled={isDetached}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (isDetached) return;
                                saveLastPlayedIndex(sIdx);
                                transferFocusToSentenceCard(sentence.id);
                                setCategorizingSentence(sentence);
                                setCategorizingSentenceIdx(sIdx);
                              }}
                              className={`flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors shrink-0 ${
                                isDetached
                                  ? "bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-600 border border-slate-200 dark:border-slate-800 opacity-40 cursor-not-allowed"
                                  : sentence.chapterNumber || sentence.classNumber
                                  ? "bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 cursor-pointer"
                                  : "bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 hover:text-indigo-600 dark:hover:text-indigo-400 text-slate-700 dark:text-slate-200 cursor-pointer"
                              }`}
                              title={
                                isDetached
                                  ? "Category assignment locked in Read-Only Detach mode"
                                  : "Assign Chapter # and Class #"
                              }
                            >
                              <Layers className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                              <span>
                                {sentence.chapterNumber || sentence.classNumber
                                  ? `${sentence.chapterNumber ? `Ch.${sentence.chapterNumber}` : ""}${sentence.chapterNumber && sentence.classNumber ? " " : ""}${sentence.classNumber ? `Cl.${sentence.classNumber}` : ""}`
                                  : "Ch / Class"}
                              </span>
                            </button>
                          )}

                          {/* 5. Edit Mandarin Sentence button ('Edit') */}
                          <button
                            id={`btn-edit-sentence-${sIdx}`}
                            disabled={isDetached}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (isDetached) return;
                              saveLastPlayedIndex(sIdx);
                              transferFocusToSentenceCard(sentence.id);
                              setEditingSentence(sentence);
                              setEditingSentenceIdx(sIdx);
                            }}
                            className={`flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors shrink-0 border ${
                              isDetached
                                ? "bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-600 border-slate-200 dark:border-slate-800 opacity-40 cursor-not-allowed"
                                : "bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/60 text-slate-700 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 border-slate-200 dark:border-slate-700 cursor-pointer"
                            }`}
                            title={
                              isDetached
                                ? "Card editing locked in Read-Only Detach mode"
                                : "Edit Mandarin sentence text, Pinyin, translation, and notes"
                            }
                          >
                            <Edit3 className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                            <span>Edit</span>
                          </button>

                          {/* 6. Delete sentence manually button ('Delete') */}
                          <button
                            id={`btn-delete-sentence-${sIdx}`}
                            disabled={isDetached}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (isDetached) return;
                              transferFocusToSentenceCard(sentence.id);
                              setSentenceToDelete(sentence);
                            }}
                            className={`flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors shrink-0 border ${
                              isDetached
                                ? "bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-600 border-slate-200 dark:border-slate-800 opacity-40 cursor-not-allowed"
                                : "bg-slate-100 dark:bg-slate-800 hover:bg-rose-100 dark:hover:bg-rose-950 hover:text-rose-600 dark:hover:text-rose-400 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700 cursor-pointer"
                            }`}
                            title={
                              isDetached
                                ? "Card deletion locked in Read-Only Detach mode"
                                : "Delete sentence"
                            }
                          >
                            <Trash2 className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                            <span>Delete</span>
                          </button>

                          {/* 7. Mute button (neutral styling) */}
                          <button
                            id={`btn-mute-sentence-${sIdx}`}
                            type="button"
                            aria-label="Mute sentence"
                            onClick={(e) => {
                              e.stopPropagation();
                              transferFocusToSentenceCard(sentence.id);
                              if (activeSentenceIdx === sIdx) {
                                handleStop();
                              }
                              if (onToggleMuteSentence) {
                                onToggleMuteSentence(sentence);
                              }
                            }}
                            className="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors shrink-0 border bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 cursor-pointer"
                            title="Mute sentence"
                          >
                            <Volume2 className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400 shrink-0" />
                            <span>Mute</span>
                          </button>

                          {/* 8. Exclude from Quiz button */}
                          {onToggleExcludeQuizSentence && (
                            <button
                              id={`btn-exclude-quiz-sentence-${sIdx}`}
                              type="button"
                              aria-label={isExcludedFromQuiz ? "Excluded from quiz (Click to include in quiz)" : "Exclude sentence from quiz"}
                              onClick={(e) => {
                                e.stopPropagation();
                                transferFocusToSentenceCard(sentence.id);
                                onToggleExcludeQuizSentence(sentence);
                              }}
                              className={`flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors shrink-0 border cursor-pointer ${
                                isExcludedFromQuiz
                                  ? "bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/80 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-700 shadow-2xs"
                                  : "bg-slate-100 dark:bg-slate-800 hover:bg-amber-50 dark:hover:bg-amber-950/50 hover:text-amber-700 dark:hover:text-amber-300 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                              }`}
                              title={
                                isExcludedFromQuiz
                                  ? "Excluded from all sentence quizzes (still readable and playable). Click to re-include."
                                  : "Exclude sentence from all sentence quizzes (still readable and playable)"
                              }
                            >
                              <Ban
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  isExcludedFromQuiz
                                    ? "text-amber-600 dark:text-amber-400"
                                    : "text-slate-600 dark:text-slate-400"
                                }`}
                              />
                              <span>{isExcludedFromQuiz ? "Quiz Excluded" : "Exclude Quiz"}</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Centered Read sentence native voice ('Listen'), binary ON/OFF Tag toggle, and Copy icon on one line */}
                      <div className="flex items-center justify-center flex-nowrap pt-1 gap-1.5 sm:gap-2.5">
                        <button
                          id={`btn-listen-sentence-${sIdx}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            transferFocusToSentenceCard(sentence.id);
                            handlePlaySentence(sIdx);
                          }}
                          className={`flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-7 py-2 sm:py-2.5 rounded-xl text-xs sm:text-base font-extrabold transition-all whitespace-nowrap shrink-0 shadow-xs sm:shadow-sm ${
                            isActive && (isPlayingAll || activeSentenceIdx === sIdx)
                              ? "bg-rose-600 hover:bg-rose-700 text-white ring-2 ring-rose-400 ring-offset-2 dark:ring-offset-slate-900 cursor-pointer active:scale-95"
                              : "bg-rose-100/80 dark:bg-rose-950/90 hover:bg-rose-200 dark:hover:bg-rose-900 text-rose-800 dark:text-rose-100 border border-rose-300 dark:border-rose-800 cursor-pointer active:scale-95"
                          }`}
                          title="Listen Native Voice"
                        >
                          <Volume2
                            className={`w-4 h-4 sm:w-5 sm:h-5 shrink-0 ${
                              isActive && (isPlayingAll || activeSentenceIdx === sIdx)
                                ? "text-white"
                                : "text-rose-600 dark:text-rose-400"
                            }`}
                          />
                          <span>
                            {isActive && activeSentenceIdx === sIdx && sentenceLoopCount !== 1
                              ? `Listen (${currentMandarinRepeat}/${sentenceLoopCount})`
                              : "Listen"}
                          </span>
                        </button>

                        {/* Binary ON/OFF Tag Toggle positioned directly to the right of Listen */}
                        <button
                          id={`btn-tag-sentence-${sIdx}`}
                          type="button"
                          aria-label={Boolean(sentence.isTagged ?? sentence.is_tagged) ? "Tagged (Click to turn Tag OFF)" : "Untagged (Click to turn Tag ON)"}
                          onClick={(e) => {
                            e.stopPropagation();
                            transferFocusToSentenceCard(sentence.id);
                            handleToggleTag(sentence);
                          }}
                          className={`flex items-center justify-center gap-1 sm:gap-1.5 px-2.5 sm:px-4 py-2 sm:py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap shrink-0 select-none cursor-pointer active:scale-95 shadow-xs border ${
                            Boolean(sentence.isTagged ?? sentence.is_tagged)
                              ? "bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-500 ring-2 ring-emerald-400/40 ring-offset-1 dark:ring-offset-slate-900"
                              : "bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                          }`}
                          title={Boolean(sentence.isTagged ?? sentence.is_tagged) ? "Tag is ON (Click to turn OFF)" : "Tag is OFF (Click to turn ON)"}
                        >
                          <Tag
                            className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 transition-transform ${
                              Boolean(sentence.isTagged ?? sentence.is_tagged) ? "fill-white text-white rotate-12" : "text-slate-400 dark:text-slate-500"
                            }`}
                          />
                          <span>{Boolean(sentence.isTagged ?? sentence.is_tagged) ? "Tag ON" : "Tag OFF"}</span>
                        </button>

                        {/* Copy Mandarin Sentence to Clipboard */}
                        <button
                          id={`btn-copy-sentence-${sIdx}`}
                          type="button"
                          aria-label={
                            copiedSentenceId === sentence.id
                              ? "Mandarin sentence copied to clipboard"
                              : "Copy Mandarin sentence to clipboard"
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            transferFocusToSentenceCard(sentence.id);
                            handleCopySentence(sentence);
                          }}
                          className={`flex items-center justify-center p-2 sm:px-3 sm:py-2.5 rounded-xl transition-all shrink-0 select-none cursor-pointer active:scale-95 shadow-xs border ${
                            copiedSentenceId === sentence.id
                              ? "bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-500 ring-2 ring-emerald-400/40 ring-offset-1 dark:ring-offset-slate-900"
                              : "bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:text-slate-900 dark:hover:text-white"
                          }`}
                          title={
                            copiedSentenceId === sentence.id
                              ? "Copied to clipboard!"
                              : "Copy Mandarin sentence to clipboard"
                          }
                        >
                          {copiedSentenceId === sentence.id ? (
                            <Check className="w-4 h-4 shrink-0 stroke-[2.5]" />
                          ) : (
                            <Copy className="w-4 h-4 shrink-0" />
                          )}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
            </div>
          )}
          </>
        )}
      </div>
        </>
      )}

      {/* Confirmation Modal before Deleting a Single Sentence */}
      {sentenceToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 max-w-sm w-full border border-slate-200 dark:border-slate-800 shadow-xl space-y-4 text-center">
            <div className="w-12 h-12 rounded-full bg-rose-100 dark:bg-rose-950/80 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
              <Trash2 className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Delete Sentence?
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                Are you sure you want to delete this sentence?
              </p>
              <div className="mt-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold text-left line-clamp-3">
                "{sentenceToDelete.text}"
              </div>
            </div>
            <div className="flex items-center gap-2 pt-2">
              <button
                onClick={() => setSentenceToDelete(null)}
                className="flex-1 py-2 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmDeleteSentence}
                className="flex-1 py-2 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-all shadow-md shadow-rose-600/20 active:scale-95"
              >
                Yes, Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal before Clearing All Sentences */}
      {showClearConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 max-w-sm w-full border border-slate-200 dark:border-slate-800 shadow-xl space-y-4 text-center">
            <div className="w-12 h-12 rounded-full bg-rose-100 dark:bg-rose-950/80 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Clear All Sentences?
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                Are you sure you want to clear all sentences? This will remove the current document from the reader. Your Saved Vocabulary will not be erased.
              </p>
            </div>
            <div className="flex items-center gap-2 pt-2">
              <button
                onClick={() => setShowClearConfirm(false)}
                className="flex-1 py-2 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmClear}
                className="flex-1 py-2 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-all shadow-md shadow-rose-600/20 active:scale-95"
              >
                Yes, Clear All
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Example Phrases Modal Screen */}
      {selectedExampleSentence && (
        <ExamplePhrasesModal
          sentence={selectedExampleSentence}
          sentenceIndex={selectedExampleSentenceIdx ?? selectedExampleSentence.index}
          englishTranslation={translations[selectedExampleSentence.id]}
          initialTargetWord={selectedExampleWord}
          settings={settings}
          existingSentenceTexts={(document?.sentences || []).map((s) => s.text.trim())}
          onAddToActiveDeck={
            onAppendExampleToDeck
              ? (phrase) =>
                  onAppendExampleToDeck({
                    ...phrase,
                    sourceSentence: selectedExampleSentence,
                  })
              : undefined
          }
          onClose={() => {
            setSelectedExampleSentence(null);
            setSelectedExampleSentenceIdx(null);
            setSelectedExampleWord(undefined);
          }}
        />
      )}

      {/* Sentence Variants Modal Screen (cached independently per sentence.id) */}
      {variantsTargetSentence && (
        <SentenceVariantsModal
          sentence={variantsTargetSentence}
          sentenceIndex={variantsTargetSentenceIdx ?? variantsTargetSentence.index}
          englishTranslation={translations[variantsTargetSentence.id]}
          settings={settings}
          cachedResult={variantsCacheByCardId[variantsTargetSentence.id] || null}
          existingSentenceTexts={(document?.sentences || []).map((s) => s.text.trim())}
          onSaveCache={handleSaveVariantsCache}
          onAddToActiveDeck={
            onAppendExampleToDeck
              ? (variant) =>
                  onAppendExampleToDeck({
                    ...variant,
                    sourceSentence: variantsTargetSentence,
                  })
              : undefined
          }
          onClose={() => {
            setVariantsTargetSentence(null);
            setVariantsTargetSentenceIdx(null);
          }}
        />
      )}

      {/* Syntactic Analysis (S-T-P-V-O) Modal */}
      {analyzingSentence && (
        <SentenceSyntaxModal
          sentence={analyzingSentence}
          sentenceIndex={analyzingSentenceIdx ?? analyzingSentence.index}
          englishTranslation={translations[analyzingSentence.id]}
          settings={settings}
          allSentences={displaySentences}
          onUpdateSentenceNotes={onUpdateSentenceNotes}
          onBatchConstituentSequences={(newSeqs) => {
            setConstituentSequences((prev) => ({ ...prev, ...newSeqs }));
          }}
          onClose={() => {
            setAnalyzingSentence(null);
            setAnalyzingSentenceIdx(null);
          }}
        />
      )}

      {/* Chapter & Class Categorization Modal */}
      {categorizingSentence && (
        <SentenceCategoryModal
          isOpen={true}
          sentence={categorizingSentence}
          sentenceIndex={categorizingSentenceIdx ?? categorizingSentence.index}
          totalSentences={document?.sentences?.length || 1}
          existingChapters={existingChapters}
          existingClasses={existingClasses}
          onClose={() => {
            setCategorizingSentence(null);
            setCategorizingSentenceIdx(null);
          }}
          onSave={(sentenceId, chapter, classNum, scope) => {
            if (onAssignSentenceCategory) {
              onAssignSentenceCategory(sentenceId, chapter, classNum, scope);
            }
            setCategorizingSentence(null);
            setCategorizingSentenceIdx(null);
          }}
          onRemove={(sentenceId) => {
            if (onAssignSentenceCategory) {
              onAssignSentenceCategory(sentenceId, "", "", "single");
            }
            setCategorizingSentence(null);
            setCategorizingSentenceIdx(null);
          }}
        />
      )}

      {/* Audio-Only Sleep / Commute Playlist Drawer */}
      {isSleepPlaylistOpen && (() => {
        const activeCard = displaySentences[sleepCardIdx] || null;
        const activeMandarinText = activeCard
          ? activeCard.words && activeCard.words.length > 0
            ? activeCard.words.map((w) => w.char).join("")
            : activeCard.text
          : "";
        const activeCardEnglish = activeCard
          ? translations[activeCard.id] ||
            activeCard.translation ||
            activeCard.englishTranslation ||
            translationService.getCached(activeMandarinText) ||
            ""
          : "";
        const unmutedPos =
          activeCard && !activeCard.isMuted
            ? Math.max(1, unmutedSleepIndices.indexOf(sleepCardIdx) + 1)
            : unmutedSleepIndices.length > 0
            ? 1
            : 0;
        const activeCardHasTimestamp = Boolean(activeCard && clipWindowsMap.has(activeCard.id));

        return (
          <SleepCommutePlaylistPanel
            isOpen={isSleepPlaylistOpen}
            lessonTitle={document?.title}
            config={sleepPlaylistConfig}
            status={sleepPlaylistStatus}
            activeCard={activeCard}
            activeCardDisplayIdx={sleepCardIdx}
            unmutedPosition={unmutedPos}
            totalUnmutedCount={unmutedSleepIndices.length}
            activeCardEnglish={activeCardEnglish}
            activeStepIdx={sleepStepIdx}
            audioSource={sleepStepAudioSource}
            playlistMode={sleepPlaylistMode}
            pauseRemainingMs={sleepPauseRemainingMs}
            sleepTimerRemainingSec={sleepTimerRemainingSec}
            hasLessonMp3={hasLessonMp3}
            activeCardHasTimestamp={activeCardHasTimestamp}
            errorNotice={sleepPlaylistNotice}
            onMinimize={() => setIsSleepPlaylistOpen(false)}
            onStopAndClose={() => {
              stopSleepPlaylist();
              setIsSleepPlaylistOpen(false);
            }}
            onPlayPause={handleToggleSleepPlayPause}
            onStop={stopSleepPlaylist}
            onPrevStep={() => stepSleepPlaylist(-1)}
            onNextStep={() => stepSleepPlaylist(1)}
            onJumpToStep={handleJumpSleepStep}
            onPrevCard={() => handleJumpSleepCard(-1)}
            onNextCard={() => handleJumpSleepCard(1)}
            onSelectPreset={handleSelectSleepPreset}
            onAddStep={handleAddSleepStep}
            onUpdateStep={handleUpdateSleepStep}
            onMoveStep={handleMoveSleepStep}
            onRemoveStep={handleRemoveSleepStep}
            onChangeLoopMode={handleChangeSleepLoopMode}
            onChangeSleepTimer={handleChangeSleepTimerMinutes}
            onToggleNightstandDim={handleToggleNightstandDim}
          />
        );
      })()}

      {/* Edit Mandarin Sentence Modal */}
      {editingSentence && (
        <EditSentenceModal
          isOpen={true}
          sentence={editingSentence}
          sentenceIndex={editingSentenceIdx ?? editingSentence.index}
          onClose={() => {
            setEditingSentence(null);
            setEditingSentenceIdx(null);
          }}
          onSave={(sentenceId, newText, newPinyin, newTranslation, newNotes, chapterNum, classNum, origText) => {
            const cleanTrans = newTranslation ? newTranslation.trim() : "";
            setTranslations((prev) => {
              const next = { ...prev };
              if (cleanTrans) {
                next[sentenceId] = cleanTrans;
              } else {
                delete next[sentenceId];
              }
              return next;
            });

            const cleanPinyin = newPinyin?.trim() || convertToPinyin(newText.trim());
            const wordsWithPinyin = applyPinyinToWords(segmentMandarinText(newText.trim()), cleanPinyin);

            if (
              selectedExampleSentence &&
              (selectedExampleSentence.id === sentenceId ||
                (editingSentence && selectedExampleSentence.text === editingSentence.text))
            ) {
              setSelectedExampleSentence({
                ...selectedExampleSentence,
                text: newText.trim(),
                pinyin: cleanPinyin,
                words: wordsWithPinyin,
                translation: cleanTrans || undefined,
                englishTranslation: cleanTrans || undefined,
                notes: newNotes?.trim() || undefined,
              });
            }

            if (
              variantsTargetSentence &&
              variantsTargetSentence.id === sentenceId
            ) {
              setVariantsTargetSentence({
                ...variantsTargetSentence,
                text: newText.trim(),
                pinyin: cleanPinyin,
                words: wordsWithPinyin,
                translation: cleanTrans || undefined,
                englishTranslation: cleanTrans || undefined,
                notes: newNotes?.trim() || undefined,
              });
            }

            if (
              analyzingSentence &&
              (analyzingSentence.id === sentenceId ||
                (editingSentence && analyzingSentence.text === editingSentence.text))
            ) {
              setAnalyzingSentence({
                ...analyzingSentence,
                text: newText.trim(),
                pinyin: cleanPinyin,
                words: wordsWithPinyin,
                translation: cleanTrans || undefined,
                englishTranslation: cleanTrans || undefined,
                notes: newNotes?.trim() || undefined,
              });
            }

            if (onEditSentence) {
              onEditSentence(
                sentenceId,
                newText,
                newPinyin,
                newTranslation,
                newNotes,
                chapterNum,
                classNum,
                origText
              );
            }
            setSentenceUpdateTick((t) => t + 1);
            setEditingSentence(null);
            setEditingSentenceIdx(null);
          }}
        />
      )}
    </div>
  );
};
