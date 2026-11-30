import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  X,
  Plus,
  Search,
  Trash2,
  Edit2,
  Sparkles,
  BookMarked,
  Check,
  Loader2,
  AlertCircle,
  AlertTriangle,
  Wand2,
  ArrowDownAZ,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  CheckCircle2,
  XCircle,
  Zap,
  Download,
  Upload,
  FileJson,
  FileSpreadsheet,
  Table,
  RotateCcw,
  Volume2,
  MoreVertical,
  Copy,
  Ban,
  Globe,
  ExternalLink,
  Pencil,
  GraduationCap,
} from "lucide-react";
import { CustomCompoundEntry, Sentence, CompoundDictLaunchContext } from "../types";
import { ttsEngine } from "../utils/speechSynthesis";
import { CompoundDictionaryQuizView } from "./CompoundDictionaryQuizView";
import {
  COMPOUND_DICT_QUIZ_UPDATED_EVENT,
  CompoundQuizSelectionInfo,
  formatCompoundQuizShortDate,
  getCompoundQuizEligibilityBreakdown,
  getCompoundQuizSelectionMap,
} from "../utils/compoundDictQuiz";
import {
  getCustomCompoundEntries,
  getCustomCompoundEntryByWord,
  saveCustomCompoundEntry,
  updateCustomCompoundEntry,
  toggleCustomCompoundEntryEnabled,
  toggleCustomCompoundEntryQuizExcluded,
  deleteCustomCompoundEntry,
  clearAllCustomCompoundEntries,
  importCustomCompoundEntries,
} from "../utils/mandarinDictionary";
import { convertToPinyin } from "../utils/pinyinUtils";
import { translationService } from "../utils/translationService";
import { logCompoundDictActivity } from "../utils/systemHistory";
import { escapeCSVField, parseCSVLine } from "../utils/vocabularyBackup";
import { trackChapterModification } from "../utils/chapterChangesTracker";
import {
  normalizeExternalReferenceUrl,
  getSafeExternalHref,
} from "../utils/cloudImportUtils";

interface CustomCompoundDictionaryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApplyAndResegment: (savedEntry?: CustomCompoundEntry, previousWord?: string) => void;
  currentDocumentSentences?: Sentence[];
  initialWordToCreate?: string;
  initialContext?: CompoundDictLaunchContext;
}

export const CustomCompoundDictionaryModal: React.FC<CustomCompoundDictionaryModalProps> = ({
  isOpen,
  onClose,
  onApplyAndResegment,
  currentDocumentSentences,
  initialWordToCreate,
  initialContext,
}) => {
  const [entries, setEntries] = useState<CustomCompoundEntry[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "enabled" | "disabled" | "quiz_excluded" | "quizzed" | "unquizzed"
  >("enabled");
  const [quizSelectionMap, setQuizSelectionMap] = useState<
    Record<string, CompoundQuizSelectionInfo>
  >(() => getCompoundQuizSelectionMap());
  const [sortBy, setSortBy] = useState<"pinyin" | "hanzi" | "english">(() => {
    try {
      const saved = localStorage.getItem("mandarin_compound_sort_by");
      if (saved === "pinyin" || saved === "hanzi" || saved === "english") return saved;
    } catch {}
    return "pinyin";
  });
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">(() => {
    try {
      const saved = localStorage.getItem("mandarin_compound_sort_dir");
      if (saved === "asc" || saved === "desc") return saved;
    } catch {}
    return "asc";
  });
  const [highlightedEntryId, setHighlightedEntryId] = useState<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const handleSelectSortField = (field: "pinyin" | "hanzi" | "english") => {
    let nextBy = field;
    let nextDir: "asc" | "desc" = "asc";
    if (sortBy === field) {
      nextDir = sortDirection === "asc" ? "desc" : "asc";
    }
    setSortBy(nextBy);
    setSortDirection(nextDir);
    try {
      localStorage.setItem("mandarin_compound_sort_by", nextBy);
      localStorage.setItem("mandarin_compound_sort_dir", nextDir);
    } catch {}
  };
  
  // Editor Form State
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formWord, setFormWord] = useState("");
  const [formPinyin, setFormPinyin] = useState("");
  const [formTranslation, setFormTranslation] = useState("");
  const [formNotes, setFormNotes] = useState("");
  const [formReferenceUrl, setFormReferenceUrl] = useState("");
  const [formReferenceUrlError, setFormReferenceUrlError] = useState<string | null>(null);
  const [formEnabled, setFormEnabled] = useState(true);
  const [formExcludeFromQuiz, setFormExcludeFromQuiz] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isTranslating, setIsTranslating] = useState(false);
  const [translationLatency, setTranslationLatency] = useState<number | null>(null);

  // Inline Reference URL editing on individual word cards
  const [inlineRefEditId, setInlineRefEditId] = useState<string | null>(null);
  const [inlineRefValue, setInlineRefValue] = useState("");
  const [inlineRefError, setInlineRefError] = useState<string | null>(null);

  // Individual and batch translation states for instant UI feedback
  const [translatingEntryIds, setTranslatingEntryIds] = useState<Set<string>>(new Set());
  const [isTranslatingAll, setIsTranslatingAll] = useState(false);

  // Debounce ref for live input typing
  const wordDebounceRef = useRef<NodeJS.Timeout | null>(null);

  // Audio playback state for individual cards
  const [playingCardId, setPlayingCardId] = useState<string | null>(null);

  // Clipboard copy state for individual cards
  const [copiedCardId, setCopiedCardId] = useState<string | null>(null);

  const handleCopyCompoundWord = (entry: CustomCompoundEntry, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!entry.word) return;
    try {
      navigator.clipboard.writeText(entry.word);
      setCopiedCardId(entry.id);
      setTimeout(() => {
        setCopiedCardId((prev) => (prev === entry.id ? null : prev));
      }, 2000);
    } catch (err) {
      console.warn("Failed to copy compound word to clipboard", err);
    }
  };

  // Header 3-dots dropdown menu state & ref
  const [isHeaderMenuOpen, setIsHeaderMenuOpen] = useState(false);
  const headerMenuRef = useRef<HTMLDivElement>(null);

  // Standalone Compound Dictionary Quiz view state
  const [isQuizOpen, setIsQuizOpen] = useState(false);

  // Deletion confirmation
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [showClearAllConfirm, setShowClearAllConfirm] = useState(false);

  // Import Confirmation State (Wipe previous dictionary and restore from file)
  const [pendingImportData, setPendingImportData] = useState<{
    fileName: string;
    entries: Partial<CustomCompoundEntry>[];
  } | null>(null);
  const [showImportConfirmModal, setShowImportConfirmModal] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Notification / Feedback banner
  const [feedbackMessage, setFeedbackMessage] = useState<{
    type: "success" | "error" | "info";
    text: string;
  } | null>(null);

  // Export File Name Prompt State
  const getDefaultExportFileName = (): string => {
    return "Compound-Master";
  };

  const [showExportFileNamePrompt, setShowExportFileNamePrompt] = useState(false);
  const [exportFormat, setExportFormat] = useState<"csv" | "json">("json");
  const [exportFileNameInput, setExportFileNameInput] = useState(getDefaultExportFileName);
  const jsonBackupExportButtonRef = useRef<HTMLButtonElement | null>(null);

  // Set default auto-focus to 'JSON Backup' on the Export Compound Dictionary screen
  useEffect(() => {
    if (showExportFileNamePrompt) {
      const timer = setTimeout(() => {
        if (jsonBackupExportButtonRef.current) {
          jsonBackupExportButtonRef.current.focus();
        }
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [showExportFileNamePrompt]);

  // Sanitize filename removing illegal OS characters (\ / : * ? " < > | and control characters)
  const sanitizeExportFileName = (name: string, format: "csv" | "json" = exportFormat): string => {
    let cleaned = name.trim();
    // Strip trailing .json or .csv if typed by user
    if (cleaned.toLowerCase().endsWith(".json")) {
      cleaned = cleaned.slice(0, -5).trim();
    } else if (cleaned.toLowerCase().endsWith(".csv")) {
      cleaned = cleaned.slice(0, -4).trim();
    }
    // Replace illegal filename characters with "-"
    cleaned = cleaned.replace(/[\/\\:*?"<>|\x00-\x1F]/g, "-");
    // Replace multiple consecutive hyphens with a single hyphen
    cleaned = cleaned.replace(/-+/g, "-");
    // Trim leading/trailing hyphens, periods, or whitespace
    cleaned = cleaned.replace(/^[\.\s-]+|[\.\s-]+$/g, "");

    if (!cleaned) {
      cleaned = getDefaultExportFileName();
    }
    const ext = format === "csv" ? ".csv" : ".json";
    return `${cleaned}${ext}`;
  };

  const showToast = (text: string, type: "success" | "error" | "info" = "success") => {
    setFeedbackMessage({ type, text });
    setTimeout(() => {
      setFeedbackMessage(null);
    }, 4000);
  };

  // Eager Background Prefetcher for Untranslated Custom Compound Words
  const prefetchUntranslatedEntries = async (loadedEntries: CustomCompoundEntry[]) => {
    const untranslated = loadedEntries.filter(
      (e) => !e.englishTranslation || !e.englishTranslation.trim() || e.englishTranslation === "Mandarin Character" || e.englishTranslation === "Mandarin Word"
    );

    if (untranslated.length === 0) return;

    // Prefetch all uncached words into memory / Redis cache
    const wordsToFetch = untranslated.map((e) => e.word);
    translationService.prefetchBatch(wordsToFetch);

    // Concurrently resolve missing translations with sub-300ms backend/GTX cache
    let updatedAny = false;
    await Promise.all(
      untranslated.map(async (entry) => {
        try {
          const cached = translationService.getCached(entry.word);
          if (cached && cached !== "Mandarin Character" && cached !== "Mandarin Word" && cached !== entry.word) {
            updateCustomCompoundEntry(entry.id, { englishTranslation: cached });
            updatedAny = true;
            return;
          }
          const trans = await translationService.translate(entry.word);
          if (trans && trans.trim() && trans !== "Mandarin Character" && trans !== "Mandarin Word" && trans !== entry.word) {
            updateCustomCompoundEntry(entry.id, { englishTranslation: trans.trim() });
            updatedAny = true;
          }
        } catch {}
      })
    );

    if (updatedAny) {
      const refreshed = getCustomCompoundEntries();
      setEntries(refreshed);
      onApplyAndResegment?.();
    }
  };

  // Load entries on modal open or change
  const reloadEntries = () => {
    const loaded = getCustomCompoundEntries();
    setEntries(loaded);
    return loaded;
  };

  // Synchronize entries and quiz selection badges reactively
  useEffect(() => {
    const handleGlobalUpdate = () => {
      reloadEntries();
      setQuizSelectionMap(getCompoundQuizSelectionMap());
    };
    const handleQuizUpdate = () => {
      setQuizSelectionMap(getCompoundQuizSelectionMap());
    };
    window.addEventListener("mandarin_custom_compounds_updated", handleGlobalUpdate);
    window.addEventListener("mandarin_word_translation_updated", handleGlobalUpdate);
    window.addEventListener(COMPOUND_DICT_QUIZ_UPDATED_EVENT, handleQuizUpdate);
    window.addEventListener("storage", handleQuizUpdate);
    return () => {
      window.removeEventListener("mandarin_custom_compounds_updated", handleGlobalUpdate);
      window.removeEventListener("mandarin_word_translation_updated", handleGlobalUpdate);
      window.removeEventListener(COMPOUND_DICT_QUIZ_UPDATED_EVENT, handleQuizUpdate);
      window.removeEventListener("storage", handleQuizUpdate);
    };
  }, []);

  // Scroll to and center-focus on a compound word entry element
  const scrollToAndFocusEntry = (entryId: string) => {
    const rowEl = document.getElementById(`compound-entry-row-${entryId}`);
    if (!rowEl) return false;
    rowEl.scrollIntoView({ behavior: "smooth", block: "center" });
    try {
      rowEl.focus({ preventScroll: true });
    } catch {
      // Ignore if browser prevents programmatic focus
    }
    return true;
  };

  // Automatically scroll and center-focus on newly saved compound word, clearing highlight after 3.2s
  useEffect(() => {
    if (!highlightedEntryId || !isOpen || isEditorOpen) return;

    const tryScroll = () => {
      scrollToAndFocusEntry(highlightedEntryId);
    };

    // Staggered ticks ensure DOM elements exist after closing editor and re-rendering entries list
    const timer1 = setTimeout(tryScroll, 50);
    const timer2 = setTimeout(tryScroll, 180);

    // Apply brief visual highlight, then clear
    const clearTimer = setTimeout(() => {
      setHighlightedEntryId(null);
    }, 3200);

    return () => {
      clearTimeout(timer1);
      clearTimeout(timer2);
      clearTimeout(clearTimer);
    };
  }, [highlightedEntryId, entries, isOpen, isEditorOpen]);

  useEffect(() => {
    if (isOpen) {
      setStatusFilter("enabled");
      const loaded = reloadEntries();
      setQuizSelectionMap(getCompoundQuizSelectionMap());
      // Trigger background prefetch for any untranslated words
      prefetchUntranslatedEntries(loaded);

      const effectiveWord = (initialContext?.word || initialWordToCreate || "").trim();
      if (effectiveWord.length >= 2) {
        const existingEntry =
          (initialContext?.entryId
            ? loaded.find((e) => e.id === initialContext.entryId)
            : undefined) ||
          loaded.find((e) => (e.word || "").trim() === effectiveWord) ||
          getCustomCompoundEntryByWord(effectiveWord, true);

        if (existingEntry) {
          openEditWithContext(existingEntry, initialContext);
        } else {
          startCreateWithWord(effectiveWord, initialContext);
        }
      }
    } else {
      setIsHeaderMenuOpen(false);
      setIsQuizOpen(false);
      ttsEngine.stop();
      setPlayingCardId(null);
      setIsEditorOpen(false);
      setEditingId(null);
      setHighlightedEntryId(null);
      setDeleteConfirmId(null);
      setShowClearAllConfirm(false);
      setFormError(null);
      setFormReferenceUrl("");
      setFormReferenceUrlError(null);
      setInlineRefEditId(null);
      setInlineRefValue("");
      setInlineRefError(null);
      setTranslationLatency(null);
      if (wordDebounceRef.current) {
        clearTimeout(wordDebounceRef.current);
      }
    }
  }, [isOpen, initialWordToCreate, initialContext]);

  // Close header 3-dots dropdown menu on outside click or Escape
  useEffect(() => {
    if (!isHeaderMenuOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (headerMenuRef.current && !headerMenuRef.current.contains(e.target as Node)) {
        setIsHeaderMenuOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsHeaderMenuOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isHeaderMenuOpen]);

  // Clean up any ongoing TTS audio when component unmounts
  useEffect(() => {
    return () => {
      ttsEngine.stop();
    };
  }, []);

  // Play Mandarin audio for a compound entry, cancelling any active playback
  const handlePlayAudio = (entry: CustomCompoundEntry) => {
    // If the same card is already playing, cancel/stop playback (toggle off)
    if (playingCardId === entry.id) {
      ttsEngine.stop();
      setPlayingCardId(null);
      return;
    }

    // Cancel any active playback on other cards or speech synthesis immediately
    ttsEngine.stop();
    setPlayingCardId(entry.id);

    ttsEngine.speak(entry.word, {
      rate: 0.85,
      onStart: () => {
        setPlayingCardId(entry.id);
      },
      onEnd: () => {
        setPlayingCardId((curr) => (curr === entry.id ? null : curr));
      },
      onError: () => {
        setPlayingCardId((curr) => (curr === entry.id ? null : curr));
      },
    });
  };

  // Start editing an existing entry pre-populated with stored + Word Detail context
  const openEditWithContext = (entry: CustomCompoundEntry, context?: CompoundDictLaunchContext) => {
    setHighlightedEntryId(null);
    setEditingId(entry.id);
    setFormWord(entry.word);
    setFormPinyin(
      (entry.pinyin && entry.pinyin.trim()) ||
        (context?.pinyin && context.pinyin.trim()) ||
        convertToPinyin(entry.word)
    );
    const contextTrans =
      context?.englishTranslation &&
      context.englishTranslation.trim() &&
      context.englishTranslation !== "Mandarin Character" &&
      context.englishTranslation !== "Mandarin Word"
        ? context.englishTranslation.trim()
        : "";
    setFormTranslation((entry.englishTranslation && entry.englishTranslation.trim()) || contextTrans);
    setFormNotes(entry.notes || context?.notes || "");
    setFormReferenceUrl(entry.referenceUrl || context?.referenceUrl || "");
    setFormReferenceUrlError(null);
    const isEnabled = entry.enabled !== false && entry.isEnabled !== false;
    setFormEnabled(isEnabled);
    setFormExcludeFromQuiz(Boolean(entry.excludeFromQuiz));
    setFormError(null);
    setTranslationLatency(null);
    setIsEditorOpen(true);

    if (!isEnabled) {
      setStatusFilter("all");
    }
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  };

  // Start creation form with prefilled word & active Word Detail context
  const startCreateWithWord = (word: string, context?: CompoundDictLaunchContext) => {
    setHighlightedEntryId(null);
    setEditingId(null);
    setFormWord(word);
    const autoPinyin = (context?.pinyin && context.pinyin.trim()) || convertToPinyin(word);
    setFormPinyin(autoPinyin);
    const contextTrans =
      context?.englishTranslation &&
      context.englishTranslation.trim() &&
      context.englishTranslation !== "Mandarin Character" &&
      context.englishTranslation !== "Mandarin Word"
        ? context.englishTranslation.trim()
        : "";
    setFormTranslation(contextTrans || translationService.getCached(word) || "");
    setFormNotes(context?.notes || "");
    setFormReferenceUrl(context?.referenceUrl || "");
    setFormReferenceUrlError(null);
    setFormEnabled(context?.enabled !== undefined ? context.enabled : true);
    setFormExcludeFromQuiz(Boolean(context?.excludeFromQuiz));
    setFormError(null);
    setTranslationLatency(null);
    setIsEditorOpen(true);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  };

  // Handle word input change and auto-generate pinyin & translation
  const handleWordChange = (newWord: string) => {
    setFormWord(newWord);
    setFormError(null);

    const clean = newWord.trim();
    if (clean.length >= 2 && /[\u4e00-\u9fa5]/.test(clean)) {
      // Auto-compute pinyin if empty or default
      const autoPinyin = convertToPinyin(clean);
      setFormPinyin(autoPinyin);

      // Check existing custom compound entry
      const existingEntry = getCustomCompoundEntryByWord(clean);
      if (existingEntry?.englishTranslation) {
        setFormTranslation(existingEntry.englishTranslation);
        setTranslationLatency(0);
        return;
      }

      // Check cached translation (0ms)
      const cached = translationService.getCached(clean);
      if (cached && cached !== "Mandarin Character" && cached !== "Mandarin Word") {
        setFormTranslation(cached);
        setTranslationLatency(0);
      } else {
        // Eagerly prefetch in background and debounce form update
        if (wordDebounceRef.current) {
          clearTimeout(wordDebounceRef.current);
        }
        wordDebounceRef.current = setTimeout(() => {
          const startTime = performance.now();
          translationService.translate(clean).then((trans) => {
            if (trans && trans.trim() && trans !== "Mandarin Character" && trans !== "Mandarin Word") {
              const elapsed = Math.round(performance.now() - startTime);
              setFormTranslation((prev) => (prev ? prev : trans.trim()));
              setTranslationLatency(elapsed);
            }
          }).catch(() => {});
        }, 120);
      }
    }
  };

  // Auto-fetch English translation via translation service with latency measurement
  const handleAutoTranslate = async () => {
    if (!formWord.trim()) return;
    setIsTranslating(true);
    const startTime = performance.now();
    try {
      const res = await translationService.translate(formWord.trim());
      const elapsed = Math.round(performance.now() - startTime);
      setTranslationLatency(elapsed);
      if (res && res.trim() && res !== "Mandarin Character" && res !== "Mandarin Word") {
        setFormTranslation(res.trim());
        showToast(`⚡ Translated in ${elapsed}ms: "${res.trim()}"`, "info");
      }
    } catch {
      showToast("Could not fetch automatic translation.", "error");
    } finally {
      setIsTranslating(false);
    }
  };

  // Translate a single untranslated entry directly from the list (<300ms)
  const handleTranslateSingleEntry = async (entry: CustomCompoundEntry, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (translatingEntryIds.has(entry.id)) return;

    setTranslatingEntryIds((prev) => new Set(prev).add(entry.id));
    const start = performance.now();
    try {
      const res = await translationService.translate(entry.word);
      const latency = Math.round(performance.now() - start);
      if (res && res.trim() && res !== "Mandarin Character" && res !== "Mandarin Word" && res !== entry.word) {
        updateCustomCompoundEntry(entry.id, { englishTranslation: res.trim() });
        reloadEntries();
        onApplyAndResegment?.();
        showToast(`⚡ Translated "${entry.word}" to "${res.trim()}" in ${latency}ms`, "success");
      } else {
        showToast(`Could not automatically translate "${entry.word}".`, "error");
      }
    } catch {
      showToast(`Error translating "${entry.word}".`, "error");
    } finally {
      setTranslatingEntryIds((prev) => {
        const next = new Set(prev);
        next.delete(entry.id);
        return next;
      });
    }
  };

  // Translate all untranslated entries in bulk
  const handleTranslateAllUntranslated = async () => {
    const untranslated = entries.filter(
      (e) => !e.englishTranslation || !e.englishTranslation.trim() || e.englishTranslation === "Mandarin Character" || e.englishTranslation === "Mandarin Word"
    );
    if (untranslated.length === 0) {
      showToast("All custom compounds already have English definitions.", "info");
      return;
    }

    setIsTranslatingAll(true);
    const start = performance.now();
    let count = 0;
    try {
      await Promise.all(
        untranslated.map(async (entry) => {
          try {
            const res = await translationService.translate(entry.word);
            if (res && res.trim() && res !== "Mandarin Character" && res !== "Mandarin Word" && res !== entry.word) {
              updateCustomCompoundEntry(entry.id, { englishTranslation: res.trim() });
              count++;
            }
          } catch {}
        })
      );
      const latency = Math.round(performance.now() - start);
      reloadEntries();
      onApplyAndResegment?.();
      showToast(`⚡ Translated ${count} compound words in ${latency}ms (avg ${Math.round(latency / Math.max(count, 1))}ms/term)`, "success");
    } catch {
      showToast("Some translations could not be loaded.", "error");
    } finally {
      setIsTranslatingAll(false);
    }
  };

  // Open editor for existing entry
  const handleEditEntry = (entry: CustomCompoundEntry) => {
    setHighlightedEntryId(null);
    setInlineRefEditId(null);
    setInlineRefError(null);
    setEditingId(entry.id);
    setFormWord(entry.word);
    setFormPinyin(entry.pinyin || convertToPinyin(entry.word));
    setFormTranslation(entry.englishTranslation || "");
    setFormNotes(entry.notes || "");
    setFormReferenceUrl(entry.referenceUrl || "");
    setFormReferenceUrlError(null);
    setFormEnabled(entry.enabled !== false);
    setFormExcludeFromQuiz(Boolean(entry.excludeFromQuiz));
    setFormError(null);
    setTranslationLatency(null);
    setIsEditorOpen(true);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  };

  // Inline card Reference URL handlers
  const startInlineRefEdit = (entry: CustomCompoundEntry) => {
    setInlineRefEditId(entry.id);
    setInlineRefValue(entry.referenceUrl || "");
    setInlineRefError(null);
  };

  const cancelInlineRefEdit = () => {
    setInlineRefEditId(null);
    setInlineRefValue("");
    setInlineRefError(null);
  };

  const handleSaveCardReferenceUrl = (entry: CustomCompoundEntry) => {
    const check = normalizeExternalReferenceUrl(inlineRefValue);
    if (check.error) {
      setInlineRefError(check.error);
      return;
    }
    const nextUrl = check.url || "";
    const updated = updateCustomCompoundEntry(entry.id, { referenceUrl: nextUrl });
    reloadEntries();
    if (editingId === entry.id) {
      setFormReferenceUrl(nextUrl);
      setFormReferenceUrlError(null);
    }
    setInlineRefEditId(null);
    setInlineRefValue("");
    setInlineRefError(null);
    onApplyAndResegment?.(updated || undefined, entry.word);
    showToast(
      nextUrl
        ? `Saved reference URL for "${entry.word}".`
        : `Removed reference URL for "${entry.word}".`,
      "success"
    );
  };

  const handleClearCardReferenceUrl = (entry: CustomCompoundEntry) => {
    const updated = updateCustomCompoundEntry(entry.id, { referenceUrl: "" });
    reloadEntries();
    if (editingId === entry.id) {
      setFormReferenceUrl("");
      setFormReferenceUrlError(null);
    }
    setInlineRefEditId(null);
    setInlineRefValue("");
    setInlineRefError(null);
    onApplyAndResegment?.(updated || undefined, entry.word);
    showToast(`Cleared reference URL for "${entry.word}".`, "info");
  };

  const getActiveChapter = (): string => {
    if (currentDocumentSentences && currentDocumentSentences.length > 0) {
      const sentWithCh = currentDocumentSentences.find((s) => s.chapterNumber?.trim());
      if (sentWithCh?.chapterNumber) return sentWithCh.chapterNumber.trim();
    }
    try {
      const docRaw = localStorage.getItem("mandarin_last_uploaded_doc");
      if (docRaw) {
        const doc = JSON.parse(docRaw);
        const match = doc?.title?.match(/Chapter\s*(\d+)/i)?.[1];
        if (match) return match;
        if (doc?.title && doc.title !== "Mandarin Reader") return doc.title;
      }
    } catch {}
    return "General";
  };

  // Toggle single entry enabled/disabled status
  const handleToggleEntry = (entry: CustomCompoundEntry, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const updated = toggleCustomCompoundEntryEnabled(entry.id);
    reloadEntries();
    if (updated) {
      const ch = getActiveChapter();
      trackChapterModification({
        chapter: ch,
        type: "update",
        description: `${updated.enabled !== false ? "Enabled" : "Disabled"} compound dictionary item "${updated.word}"`,
      });
      showToast(
        updated.enabled !== false
          ? `Enabled "${updated.word}" (unified compound).`
          : `Disabled "${updated.word}" (characters will remain separated).`,
        "info"
      );
    }
    onApplyAndResegment?.();
  };

  // Toggle single entry quiz exclusion flag
  const handleToggleExcludeQuiz = (entry: CustomCompoundEntry, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const updated = toggleCustomCompoundEntryQuizExcluded(entry.id);
    reloadEntries();
    if (updated) {
      const isExcluded = Boolean(updated.excludeFromQuiz);
      const ch = getActiveChapter();
      trackChapterModification({
        chapter: ch,
        type: "update",
        description: `${isExcluded ? "Excluded from quizzes" : "Included in quizzes"}: compound "${updated.word}"`,
      });
      showToast(
        isExcluded
          ? `Flagged "${updated.word}": excluded from word quizzes & distractors (Pinyin underlined in light grey).`
          : `Unflagged "${updated.word}": now eligible for word quizzes & distractors.`,
        "info"
      );
      onApplyAndResegment?.(updated, updated.word);
    }
  };

  // Save new or updated compound entry
  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanWord = formWord.trim();

    if (!cleanWord) {
      setFormError("Please enter a Chinese compound word.");
      return;
    }
    if (cleanWord.length < 2) {
      setFormError("Compound words must be at least 2 characters long.");
      return;
    }
    if (!/[\u4e00-\u9fa5]/.test(cleanWord)) {
      setFormError("Compound words must contain Chinese characters.");
      return;
    }

    const refUrlCheck = normalizeExternalReferenceUrl(formReferenceUrl);
    if (refUrlCheck.error) {
      setFormReferenceUrlError(refUrlCheck.error);
      setFormError(refUrlCheck.error);
      return;
    }
    const cleanRefUrl = refUrlCheck.url;

    try {
      const previousEntry = editingId
        ? entries.find((entry) => entry.id === editingId) ||
          getCustomCompoundEntries().find((entry) => entry.id === editingId)
        : undefined;
      const previousWord = previousEntry?.word;

      let finalTranslation = formTranslation.trim() || undefined;

      // Only pull from cache when creating a new entry or when the edited entry didn't intentionally clear an existing translation
      if (!finalTranslation && (!editingId || !previousEntry?.englishTranslation)) {
        const cached = translationService.getCached(cleanWord);
        if (cached && cached !== "Mandarin Character" && cached !== "Mandarin Word") {
          finalTranslation = cached;
        }
      }

      let savedEntry: CustomCompoundEntry | null = null;
      let savedEntryId: string | null = null;
      const ch = getActiveChapter();

      if (editingId) {
        savedEntry =
          updateCustomCompoundEntry(editingId, {
            word: cleanWord,
            pinyin: formPinyin.trim() || undefined,
            englishTranslation: finalTranslation,
            notes: formNotes.trim() || undefined,
            referenceUrl: cleanRefUrl || "",
            enabled: formEnabled,
            excludeFromQuiz: formExcludeFromQuiz,
          }) ||
          saveCustomCompoundEntry({
            id: editingId,
            word: cleanWord,
            pinyin: formPinyin.trim() || undefined,
            englishTranslation: finalTranslation,
            notes: formNotes.trim() || undefined,
            referenceUrl: cleanRefUrl || "",
            enabled: formEnabled,
            excludeFromQuiz: formExcludeFromQuiz,
          });
        savedEntryId = savedEntry?.id || editingId;
        trackChapterModification({
          chapter: ch,
          type: "update",
          description: `Updated compound dictionary item "${cleanWord}"`,
        });
        showToast(`Updated compound word "${cleanWord}"!`);
      } else {
        savedEntry = saveCustomCompoundEntry({
          word: cleanWord,
          pinyin: formPinyin.trim() || undefined,
          englishTranslation: finalTranslation,
          notes: formNotes.trim() || undefined,
          referenceUrl: cleanRefUrl,
          enabled: formEnabled,
          excludeFromQuiz: formExcludeFromQuiz,
        });
        savedEntryId = savedEntry?.id || getCustomCompoundEntryByWord(cleanWord)?.id || null;
        trackChapterModification({
          chapter: ch,
          type: "addition",
          description: `Added compound dictionary item "${cleanWord}"`,
        });
        showToast(`Created custom compound "${cleanWord}"!`);
      }

      // If translation was missing on a newly created entry, asynchronously fetch in background and update entry
      if (!finalTranslation && !editingId) {
        translationService.translate(cleanWord).then((autoTrans) => {
          if (autoTrans && autoTrans.trim() && autoTrans !== "Mandarin Character" && autoTrans !== "Mandarin Word") {
            const currentEntry = getCustomCompoundEntryByWord(cleanWord);
            if (currentEntry && !currentEntry.englishTranslation) {
              const updatedAuto = updateCustomCompoundEntry(currentEntry.id, {
                englishTranslation: autoTrans.trim(),
              });
              reloadEntries();
              onApplyAndResegment?.(updatedAuto || undefined, cleanWord);
            }
          }
        }).catch(() => {});
      }

      reloadEntries();
      setIsEditorOpen(false);
      setEditingId(null);
      setFormWord("");
      setFormPinyin("");
      setFormTranslation("");
      setFormNotes("");
      setFormReferenceUrl("");
      setFormReferenceUrlError(null);
      setFormEnabled(true);
      setFormExcludeFromQuiz(false);
      setFormError(null);
      onApplyAndResegment?.(savedEntry || undefined, previousWord);

      // Automatically scroll to and center-focus on the newly added compound word with visual highlight
      if (savedEntryId) {
        if (searchQuery.trim()) {
          setSearchQuery("");
        }
        if (statusFilter === "disabled" && formEnabled) {
          setStatusFilter("all");
        } else if (statusFilter === "enabled" && !formEnabled) {
          setStatusFilter("all");
        }
        setHighlightedEntryId(savedEntryId);
        setTimeout(() => {
          if (savedEntryId) {
            scrollToAndFocusEntry(savedEntryId);
          }
        }, 60);
      }
    } catch (err: any) {
      setFormError(err?.message || "Failed to save compound entry.");
    }
  };

  // Delete single entry
  const handleDeleteEntry = (id: string, word: string) => {
    if (playingCardId === id) {
      ttsEngine.stop();
      setPlayingCardId(null);
    }
    deleteCustomCompoundEntry(id);
    const ch = getActiveChapter();
    trackChapterModification({
      chapter: ch,
      type: "update",
      description: `Removed compound dictionary item "${word}"`,
    });
    reloadEntries();
    setDeleteConfirmId(null);
    showToast(`Removed "${word}" from compound dictionary.`, "info");
    onApplyAndResegment?.();
  };

  // Clear all entries
  const handleConfirmClearAll = () => {
    ttsEngine.stop();
    setPlayingCardId(null);
    clearAllCustomCompoundEntries();
    reloadEntries();
    setShowClearAllConfirm(false);
    showToast("Cleared all custom compound words.", "info");
    onApplyAndResegment?.();
  };

  // Open Export file name prompt
  const handleOpenExportModal = () => {
    setExportFormat("json");
    setExportFileNameInput(getDefaultExportFileName());
    setShowExportFileNamePrompt(true);
  };

  // Download exported file in CSV or JSON format with sanitized custom filename
  const handleDownloadExport = (fileNameInput: string, format: "csv" | "json" = exportFormat) => {
    const current = getCustomCompoundEntries();
    const finalFileName = sanitizeExportFileName(fileNameInput, format);

    if (format === "csv") {
      const headers = [
        "Compound Word",
        "Pinyin",
        "English Translation",
        "Notes",
        "Reference URL",
        "Status",
        "Quiz Status",
        "Created At",
      ];
      const rows = current.map((e) => {
        const status = e.enabled !== false ? "Enabled" : "Disabled";
        const quizStatus = e.excludeFromQuiz ? "Excluded" : "Included";
        const dateStr = e.createdAt
          ? new Date(e.createdAt).toISOString().replace("T", " ").slice(0, 19)
          : "";
        return [
          escapeCSVField(e.word),
          escapeCSVField(e.pinyin || ""),
          escapeCSVField(e.englishTranslation || ""),
          escapeCSVField(e.notes || ""),
          escapeCSVField(e.referenceUrl || ""),
          escapeCSVField(status),
          escapeCSVField(quizStatus),
          escapeCSVField(dateStr),
        ].join(",");
      });

      // UTF-8 BOM (\uFEFF) for Excel, Numbers, and Google Sheets compatibility
      const csvContent = "\uFEFF" + [headers.join(","), ...rows].join("\r\n");
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = finalFileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      logCompoundDictActivity({
        operationType: "Export",
        entryCount: current.length,
        fileName: finalFileName,
        details: `Exported ${current.length} custom compound words (${current.filter((e) => e.enabled !== false).length} active, ${current.filter((e) => e.enabled === false).length} inactive) to CSV (CVS) format file`,
      });

      showToast(`Exported compound dictionary as "${finalFileName}"!`);
    } else {
      const dataStr = JSON.stringify(current, null, 2);
      const blob = new Blob([dataStr], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = finalFileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      // Log tracking metrics for Custom Compound Dictionary Export
      logCompoundDictActivity({
        operationType: "Export",
        entryCount: current.length,
        fileName: finalFileName,
        details: `Exported ${current.length} custom compound words (${current.filter((e) => e.enabled).length} active, ${current.filter((e) => !e.enabled).length} inactive) to JSON backup`,
      });

      showToast(`Exported custom dictionary as "${finalFileName}"!`);
    }

    setShowExportFileNamePrompt(false);
  };

  const handleDownloadExportJSON = (fileNameInput: string) => {
    handleDownloadExport(fileNameInput, "json");
  };

  // Import from JSON or CSV file: parses file and prompts user with confirmation before wiping and restoring
  const handleImportJSON = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const isCSV =
      file.name.toLowerCase().endsWith(".csv") ||
      file.type === "text/csv" ||
      file.type === "application/vnd.ms-excel";

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = (event.target?.result as string) || "";
        let validItems: Partial<CustomCompoundEntry>[] = [];

        if (isCSV) {
          const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
          const lines = clean.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
          if (lines.length === 0) {
            throw new Error("The uploaded CSV file is empty.");
          }

          const firstLineCols = parseCSVLine(lines[0]).map((c) => c.toLowerCase());
          let wordIdx = 0;
          let pinyinIdx = 1;
          let meaningIdx = 2;
          let notesIdx = 3;
          let refUrlIdx = -1;
          let statusIdx = 4;
          let quizStatusIdx = -1;
          let hasHeader = false;

          if (
            firstLineCols.some((c) =>
              ["compound", "word", "hanzi", "chinese"].some((k) => c.includes(k))
            )
          ) {
            hasHeader = true;
            firstLineCols.forEach((col, idx) => {
              if (
                col.includes("word") ||
                col.includes("compound") ||
                col.includes("hanzi") ||
                col.includes("chinese")
              ) {
                wordIdx = idx;
              } else if (col.includes("pinyin")) {
                pinyinIdx = idx;
              } else if (
                col.includes("meaning") ||
                col.includes("translation") ||
                col.includes("definition") ||
                col.includes("english")
              ) {
                meaningIdx = idx;
              } else if (col.includes("note") || col.includes("category")) {
                notesIdx = idx;
              } else if (col.includes("reference") || col.includes("url") || col.includes("link")) {
                refUrlIdx = idx;
              } else if (col.includes("quiz")) {
                quizStatusIdx = idx;
              } else if (col.includes("status") || col.includes("enable")) {
                statusIdx = idx;
              }
            });
          }

          const startIndex = hasHeader ? 1 : 0;
          for (let i = startIndex; i < lines.length; i++) {
            const cols = parseCSVLine(lines[i]);
            const word = (cols[wordIdx] || "").trim();
            if (!word || word.length < 2) continue;

            const pinyin = (cols[pinyinIdx] || "").trim();
            const englishTranslation = (cols[meaningIdx] || "").trim();
            const notes = (cols[notesIdx] || "").trim();
            const rawRefUrl = refUrlIdx >= 0 ? (cols[refUrlIdx] || "").trim() : "";
            const normalizedRefUrl = rawRefUrl ? normalizeExternalReferenceUrl(rawRefUrl).url : undefined;
            const statusRaw = (cols[statusIdx] || "").toLowerCase().trim();
            const enabled =
              statusRaw === "disabled" || statusRaw === "inactive" || statusRaw === "false"
                ? false
                : true;
            const quizRaw = quizStatusIdx >= 0 ? (cols[quizStatusIdx] || "").toLowerCase().trim() : "";
            const excludeFromQuiz =
              quizRaw === "excluded" || quizRaw === "exclude" || quizRaw === "true";

            validItems.push({
              word,
              pinyin: pinyin || undefined,
              englishTranslation: englishTranslation || undefined,
              notes: notes || undefined,
              referenceUrl: normalizedRefUrl,
              enabled,
              isEnabled: enabled,
              is_enabled: enabled,
              excludeFromQuiz,
              isUserManual: true,
              createdAt: Date.now(),
            });
          }
        } else {
          const parsed = JSON.parse(text);
          let itemsToImport: Partial<CustomCompoundEntry>[] = [];
          if (Array.isArray(parsed)) {
            itemsToImport = parsed;
          } else if (parsed.customCompoundEntries && Array.isArray(parsed.customCompoundEntries)) {
            itemsToImport = parsed.customCompoundEntries;
          } else if (parsed.customCompoundWords && Array.isArray(parsed.customCompoundWords)) {
            itemsToImport = parsed.customCompoundWords.map((w: string) => ({ word: w }));
          }

          validItems = itemsToImport.filter(
            (item) => item && typeof item.word === "string" && item.word.trim().length >= 2
          );
        }

        if (validItems.length === 0) {
          throw new Error("No valid compound entries (minimum 2 characters) found in file.");
        }

        setPendingImportData({
          fileName: file.name,
          entries: validItems,
        });
        setShowImportConfirmModal(true);
      } catch (err: any) {
        showToast(err?.message || "Failed to parse file.", "error");
        if (fileInputRef.current) {
          fileInputRef.current.value = "";
        }
      }
    };
    reader.readAsText(file);
  };

  // Perform full dictionary wipe and restore imported entries upon user confirmation
  const handleConfirmWipeAndImport = () => {
    if (!pendingImportData) return;

    try {
      // replace = true performs a full dictionary wipe of previous entries and sets the imported entries
      importCustomCompoundEntries(pendingImportData.entries, true);
      reloadEntries();

      // Log tracking metrics for Custom Compound Dictionary Import (Wipe & Restore)
      logCompoundDictActivity({
        operationType: "Import",
        entryCount: pendingImportData.entries.length,
        fileName: pendingImportData.fileName,
        details: `Wiped previous dictionary entries and restored ${pendingImportData.entries.length} custom compound words from file`,
      });

      const ch = getActiveChapter();
      trackChapterModification({
        chapter: ch,
        type: "addition",
        description: `Imported ${pendingImportData.entries.length} compound dictionary items`,
      });

      showToast(
        `Wiped previous dictionary and restored ${pendingImportData.entries.length} compound words from "${pendingImportData.fileName}"!`,
        "success"
      );
      onApplyAndResegment?.();
    } catch (err: any) {
      showToast(err?.message || "Failed to restore compound entries.", "error");
    } finally {
      setShowImportConfirmModal(false);
      setPendingImportData(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  // Cancel import and clear staged state
  const handleCancelImport = () => {
    setShowImportConfirmModal(false);
    setPendingImportData(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  // Counts for enabled vs disabled
  const enabledCount = useMemo(() => {
    return entries.filter((e) =>
      e.is_enabled !== undefined
        ? e.is_enabled === true
        : e.isEnabled !== undefined
        ? e.isEnabled === true
        : e.enabled !== false
    ).length;
  }, [entries]);

  const disabledCount = useMemo(() => {
    return entries.filter((e) =>
      e.is_enabled !== undefined
        ? e.is_enabled === false
        : e.isEnabled !== undefined
        ? e.isEnabled === false
        : e.enabled === false
    ).length;
  }, [entries]);

  const quizExcludedCount = useMemo(() => {
    return entries.filter((e) => Boolean(e.excludeFromQuiz)).length;
  }, [entries]);

  const quizEligibleCount = useMemo(() => {
    return getCompoundQuizEligibilityBreakdown(entries).eligible.length;
  }, [entries]);

  const quizzedCount = useMemo(() => {
    return entries.filter((e) => (quizSelectionMap[(e.word || "").trim()]?.count || 0) > 0).length;
  }, [entries, quizSelectionMap]);

  const unquizzedCount = useMemo(() => {
    return Math.max(0, entries.length - quizzedCount);
  }, [entries.length, quizzedCount]);

  // Filtered entries sorted strictly in ascending Pinyin order (A → Z)
  const filteredEntries = useMemo(() => {
    const list = entries.filter((e) => {
      const q = searchQuery.toLowerCase().trim();
      const matchesQuery =
        !q ||
        e.word.toLowerCase().includes(q) ||
        (e.pinyin && e.pinyin.toLowerCase().includes(q)) ||
        (e.englishTranslation && e.englishTranslation.toLowerCase().includes(q)) ||
        (e.notes && e.notes.toLowerCase().includes(q)) ||
        (e.referenceUrl && e.referenceUrl.toLowerCase().includes(q));

      const isEntryActive =
        e.is_enabled !== undefined
          ? e.is_enabled === true
          : e.isEnabled !== undefined
          ? e.isEnabled === true
          : e.enabled !== false;

      const isQuizExcluded = Boolean(e.excludeFromQuiz);
      const quizSelections = quizSelectionMap[(e.word || "").trim()]?.count || 0;

      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "enabled" && isEntryActive) ||
        (statusFilter === "disabled" && !isEntryActive) ||
        (statusFilter === "quiz_excluded" && isQuizExcluded) ||
        (statusFilter === "quizzed" && quizSelections > 0) ||
        (statusFilter === "unquizzed" && quizSelections === 0);

      return matchesQuery && matchesStatus;
    });

    const dir = sortDirection === "asc" ? 1 : -1;

    const compareByPinyin = (a: CustomCompoundEntry, b: CustomCompoundEntry): number => {
      const pA = (a.pinyin && a.pinyin.trim()) || convertToPinyin(a.word) || "";
      const pB = (b.pinyin && b.pinyin.trim()) || convertToPinyin(b.word) || "";

      // Strip tone marks / diacritics for base Latin alphabetical comparison (a, b, c...)
      const baseA = pA
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
      const baseB = pB
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");

      const baseComp = baseA.localeCompare(baseB, "en");
      if (baseComp !== 0) return baseComp;

      // Secondary tie-breaker: compare full tone-marked Pinyin
      const toneComp = pA.toLowerCase().localeCompare(pB.toLowerCase(), "en");
      if (toneComp !== 0) return toneComp;

      // Tertiary tie-breaker: compare Hanzi characters
      return (a.word || "").localeCompare(b.word || "", "zh-Hans-CN");
    };

    const getCleanEnglish = (entry: CustomCompoundEntry): string => {
      const raw = (entry.englishTranslation || "").trim();
      if (!raw || raw === "Mandarin Character" || raw === "Mandarin Word") return "";
      return raw;
    };

    return list.sort((a, b) => {
      if (sortBy === "hanzi") {
        const wA = (a.word || "").trim();
        const wB = (b.word || "").trim();
        const cmp = wA.localeCompare(wB, "zh-Hans-CN") || wA.localeCompare(wB);
        if (cmp !== 0) return cmp * dir;
        return compareByPinyin(a, b);
      }

      if (sortBy === "english") {
        const enA = getCleanEnglish(a);
        const enB = getCleanEnglish(b);
        // Keep untranslated items at the bottom regardless of sort direction
        if (!enA && enB) return 1;
        if (enA && !enB) return -1;
        if (enA && enB) {
          const enCmp = enA.localeCompare(enB, "en", { sensitivity: "base" });
          if (enCmp !== 0) return enCmp * dir;
        }
        return compareByPinyin(a, b);
      }

      // Default: sort by Pinyin
      return compareByPinyin(a, b) * dir;
    });
  }, [entries, searchQuery, statusFilter, sortBy, sortDirection, quizSelectionMap]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 md:p-5 overflow-y-auto animate-in fade-in duration-200"
      onClick={(e) => e.stopPropagation()}
    >
      <div
        id="custom-compound-dict-modal"
        className={`bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl border shadow-2xl w-full max-w-3xl max-h-[94vh] sm:max-h-[90vh] flex flex-col overflow-hidden text-slate-900 dark:text-slate-100 my-auto ${
          isEditorOpen && editingId
            ? "border-2 border-solid border-red-500 dark:border-red-500"
            : "border-slate-200 dark:border-slate-800"
        }`}
      >
        {isQuizOpen ? (
          <CompoundDictionaryQuizView
            entries={entries}
            onExitQuiz={() => {
              setIsQuizOpen(false);
              reloadEntries();
              setQuizSelectionMap(getCompoundQuizSelectionMap());
            }}
          />
        ) : (
          <>
        {/* Modal Header */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-gradient-to-r from-emerald-50/50 via-teal-50/30 to-transparent dark:from-emerald-950/30 dark:via-teal-950/20 dark:to-transparent shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-emerald-500/10 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 border border-emerald-500/20">
              <BookMarked className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base md:text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
                  Custom Compound Word Dictionary
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] sm:text-[11px] font-extrabold bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-700 shrink-0">
                  {enabledCount} Active / {entries.length} Total
                </span>
                {disabledCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] sm:text-[11px] font-extrabold bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-300 dark:border-slate-700 shrink-0">
                    {disabledCount} Disabled
                  </span>
                )}
                {quizExcludedCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] sm:text-[11px] font-extrabold bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-600 shrink-0">
                    {quizExcludedCount} Quiz Excluded
                  </span>
                )}
              </div>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                Enable/disable compound words to unify multi-character terms or keep characters separated in all sentences
              </p>
            </div>
          </div>

          {/* Top-Right Header Toolbar */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* 3-dots (⋮) Header Dropdown Menu */}
            <div className="relative" ref={headerMenuRef}>
              <button
                type="button"
                id="btn-compound-header-menu"
                onClick={() => setIsHeaderMenuOpen((prev) => !prev)}
                className={`p-1.5 sm:p-2 rounded-xl transition-all cursor-pointer border ${
                  isHeaderMenuOpen
                    ? "bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700 shadow-xs"
                    : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border-transparent"
                }`}
                title="Options menu"
                aria-label="Options menu"
                aria-haspopup="true"
                aria-expanded={isHeaderMenuOpen}
              >
                <MoreVertical className="w-5 h-5" />
              </button>

              {/* Dropdown Menu */}
              {isHeaderMenuOpen && (
                <div
                  id="compound-header-dropdown-menu"
                  className="absolute right-0 top-full mt-1.5 w-56 bg-white dark:bg-slate-800 rounded-xl shadow-xl border border-slate-200 dark:border-slate-700 py-1.5 z-50 animate-in fade-in zoom-in-95 duration-150 text-xs"
                  role="menu"
                >
                  {/* Add Compound */}
                  <button
                    type="button"
                    id="btn-add-custom-compound"
                    role="menuitem"
                    onClick={() => {
                      setIsHeaderMenuOpen(false);
                      setEditingId(null);
                      setFormWord("");
                      setFormPinyin("");
                      setFormTranslation("");
                      setFormNotes("");
                      setFormReferenceUrl("");
                      setFormReferenceUrlError(null);
                      setFormEnabled(true);
                      setFormExcludeFromQuiz(false);
                      setFormError(null);
                      setIsEditorOpen(true);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-slate-800 dark:text-slate-100 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors font-medium cursor-pointer"
                  >
                    <div className="w-6 h-6 rounded-lg bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                      <Plus className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-slate-900 dark:text-slate-100">Add Compound</div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">Create new custom term</div>
                    </div>
                  </button>

                  {/* Compound Quiz */}
                  <button
                    type="button"
                    id="btn-open-compound-dict-quiz"
                    data-testid="btn-open-compound-dict-quiz"
                    role="menuitem"
                    onClick={() => {
                      setIsHeaderMenuOpen(false);
                      ttsEngine.stop();
                      setPlayingCardId(null);
                      setIsQuizOpen(true);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-slate-800 dark:text-slate-100 hover:bg-teal-50 dark:hover:bg-teal-950/60 hover:text-teal-700 dark:hover:text-teal-300 transition-colors font-medium cursor-pointer"
                    title="Launch independent Words-format quiz for enabled Compound Dictionary entries"
                  >
                    <div className="w-6 h-6 rounded-lg bg-teal-100 dark:bg-teal-900/60 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
                      <GraduationCap className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-slate-900 dark:text-slate-100">Quiz</div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        {quizEligibleCount} eligible · Words test
                      </div>
                    </div>
                  </button>

                  <div className="my-1 border-t border-slate-100 dark:border-slate-700/80" />

                  {/* Export */}
                  <button
                    type="button"
                    id="btn-export-custom-compounds"
                    role="menuitem"
                    disabled={entries.length === 0}
                    onClick={() => {
                      setIsHeaderMenuOpen(false);
                      handleOpenExportModal();
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700/70 disabled:opacity-40 disabled:cursor-not-allowed transition-colors font-medium cursor-pointer"
                    title={entries.length === 0 ? "No entries to export" : "Export custom dictionary to CSV or JSON file"}
                  >
                    <div className="w-6 h-6 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                      <Download className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-slate-900 dark:text-slate-100">Export</div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">Save as CSV or JSON backup</div>
                    </div>
                  </button>

                  {/* Import */}
                  <button
                    type="button"
                    id="btn-import-custom-compounds"
                    role="menuitem"
                    onClick={() => {
                      setIsHeaderMenuOpen(false);
                      if (fileInputRef.current) {
                        fileInputRef.current.value = "";
                        fileInputRef.current.click();
                      }
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700/70 transition-colors font-medium cursor-pointer"
                    title="Import custom dictionary from JSON or CSV file"
                  >
                    <div className="w-6 h-6 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                      <Upload className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-slate-900 dark:text-slate-100">Import</div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">Restore from JSON or CSV</div>
                    </div>
                  </button>
                </div>
              )}
            </div>

            {/* Hidden file input for Import */}
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json,.csv,text/csv"
              onChange={handleImportJSON}
              className="hidden"
            />

            {/* Close Button */}
            <button
              onClick={onClose}
              className="p-1.5 sm:p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              title="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Notification / Toast Banner */}
        {feedbackMessage && (
          <div
            className={`px-4 py-2 text-xs font-semibold flex items-center justify-between transition-all shrink-0 ${
              feedbackMessage.type === "success"
                ? "bg-emerald-500 text-white"
                : feedbackMessage.type === "error"
                ? "bg-rose-500 text-white"
                : "bg-sky-600 text-white"
            }`}
          >
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>{feedbackMessage.text}</span>
            </div>
            <button
              onClick={() => setFeedbackMessage(null)}
              className="p-1 hover:opacity-80 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Toolbar & Top Controls */}
        <div className="p-3.5 sm:p-4 border-b border-slate-200 dark:border-slate-800 space-y-2.5 sm:space-y-3 bg-slate-50/50 dark:bg-slate-900/50 shrink-0">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            {/* Search Input */}
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Hanzi, Pinyin, English, Notes, or Reference URL..."
                className="w-full pl-9 pr-8 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-slate-100 placeholder-slate-400 outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Sort By Controls: Hanzi, Pinyin, English */}
            <div
              className="flex items-center gap-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-1 shrink-0"
              role="group"
              aria-label="Sort compound dictionary"
            >
              <span className="flex items-center gap-1 pl-1.5 pr-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 select-none">
                <ArrowUpDown className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                <span>Sort</span>
              </span>
              {(
                [
                  { id: "hanzi", label: "Hanzi" },
                  { id: "pinyin", label: "Pinyin" },
                  { id: "english", label: "English" },
                ] as const
              ).map((option) => {
                const isActive = sortBy === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    id={`btn-sort-compound-${option.id}`}
                    data-testid={`btn-sort-compound-${option.id}`}
                    aria-pressed={isActive}
                    onClick={() => handleSelectSortField(option.id)}
                    className={`flex-1 sm:flex-initial flex items-center justify-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                      isActive
                        ? "bg-emerald-600 text-white shadow-xs"
                        : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700/80"
                    }`}
                    title={
                      isActive
                        ? `Sorted by ${option.label} (${sortDirection === "asc" ? "Ascending" : "Descending"}). Click to reverse.`
                        : `Sort by ${option.label}`
                    }
                  >
                    <span>{option.label}</span>
                    {isActive &&
                      (sortDirection === "asc" ? (
                        <ArrowUp className="w-3 h-3 shrink-0" />
                      ) : (
                        <ArrowDown className="w-3 h-3 shrink-0" />
                      ))}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Filter Buttons */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-2 pt-1 border-t border-slate-200/60 dark:border-slate-800/60">
            <div className="flex items-center flex-wrap gap-1 sm:gap-1.5 w-full sm:w-auto">
              <button
                id="btn-filter-status-all"
                onClick={() => setStatusFilter("all")}
                className={`px-2 sm:px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                  statusFilter === "all"
                    ? "bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900"
                    : "bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-300 dark:hover:bg-slate-700"
                }`}
              >
                All ({entries.length})
              </button>
              <button
                id="btn-filter-status-enabled"
                onClick={() => setStatusFilter("enabled")}
                className={`px-2.5 sm:px-3 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                  statusFilter === "enabled"
                    ? "bg-emerald-600 text-white shadow-xs ring-2 ring-emerald-400/50 font-extrabold"
                    : "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60"
                }`}
              >
                {statusFilter === "enabled" && <Check className="w-3 h-3 text-emerald-100 shrink-0" />}
                <span>Enabled ({enabledCount})</span>
              </button>
              <button
                id="btn-filter-status-disabled"
                onClick={() => setStatusFilter("disabled")}
                className={`px-2 sm:px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                  statusFilter === "disabled"
                    ? "bg-amber-600 text-white"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700"
                }`}
              >
                Disabled ({disabledCount})
              </button>
              <button
                id="btn-filter-status-quiz-excluded"
                onClick={() => setStatusFilter("quiz_excluded")}
                className={`px-2 sm:px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1 ${
                  statusFilter === "quiz_excluded"
                    ? "bg-slate-700 text-white dark:bg-slate-200 dark:text-slate-900 shadow-xs"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700"
                }`}
              >
                <Ban className="w-3 h-3 shrink-0" />
                <span>Quiz Excluded ({quizExcludedCount})</span>
              </button>
              <button
                id="btn-filter-status-quizzed"
                data-testid="btn-filter-status-quizzed"
                onClick={() => setStatusFilter("quizzed")}
                className={`px-2 sm:px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap flex items-center gap-1 ${
                  statusFilter === "quizzed"
                    ? "bg-teal-600 text-white shadow-xs ring-2 ring-teal-400/50 font-extrabold"
                    : "bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 border border-teal-200 dark:border-teal-800/60 hover:bg-teal-100 dark:hover:bg-teal-900/60"
                }`}
              >
                <GraduationCap className="w-3 h-3 shrink-0" />
                <span>Quizzed ({quizzedCount})</span>
              </button>
              <button
                id="btn-filter-status-unquizzed"
                data-testid="btn-filter-status-unquizzed"
                onClick={() => setStatusFilter("unquizzed")}
                className={`px-2 sm:px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                  statusFilter === "unquizzed"
                    ? "bg-slate-700 text-white dark:bg-slate-200 dark:text-slate-900 shadow-xs"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700"
                }`}
              >
                Unquizzed ({unquizzedCount})
              </button>
            </div>

            {/* Quick Auto-Translate Untranslated Button */}
            {entries.some((e) => !e.englishTranslation || !e.englishTranslation.trim() || e.englishTranslation === "Mandarin Character" || e.englishTranslation === "Mandarin Word") && (
              <button
                id="btn-translate-all-untranslated"
                onClick={handleTranslateAllUntranslated}
                disabled={isTranslatingAll}
                className="w-full sm:w-auto sm:ml-auto flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 active:scale-95 text-white font-bold text-[11px] shadow-xs transition-all cursor-pointer disabled:opacity-50"
                title="Fetch sub-300ms translations for all untranslated compound words"
              >
                {isTranslatingAll ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Zap className="w-3 h-3 text-amber-100" />
                )}
                <span>Auto-Translate Untranslated</span>
              </button>
            )}
          </div>
        </div>

        {/* Main Scrollable Content Area */}
        <div
          id="custom-compound-entries-container"
          ref={scrollContainerRef}
          className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800"
        >
          {/* Inline Entry Creation / Edit Form Card */}
          {isEditorOpen && (
            <div
              id="edit-custom-compound-word-screen"
              className="p-3.5 sm:p-5 bg-emerald-50/40 dark:bg-emerald-950/30 border-2 border-solid border-red-500 dark:border-red-500"
            >
              <form onSubmit={handleSaveForm} className="space-y-3.5 sm:space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-emerald-500 text-white flex items-center justify-center font-bold text-xs shrink-0">
                      {editingId ? <Edit2 className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                    </div>
                    <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                      {editingId ? "Edit Custom Compound Word" : "Add New Custom Compound Word"}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsEditorOpen(false)}
                    className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {formError && (
                  <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Word Hanzi Input */}
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                      <span>Chinese Compound (2+ characters) *</span>
                      <span className="text-[10px] text-slate-400 font-normal">e.g. 深度学习, 吃瓜群众</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={formWord}
                      onChange={(e) => handleWordChange(e.target.value)}
                      placeholder="输入中文词语 (e.g. 人工智能)"
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-slate-100 outline-none focus:ring-2 focus:ring-emerald-500"
                      autoFocus
                    />
                  </div>

                  {/* Pinyin Override Input */}
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                      <span>Pinyin & Tone Marks</span>
                      <span className="text-[10px] text-slate-400 font-normal">Auto-generated or custom</span>
                    </label>
                    <input
                      type="text"
                      value={formPinyin}
                      onChange={(e) => setFormPinyin(e.target.value)}
                      placeholder="e.g. shēn dù xué xí"
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm font-semibold text-slate-900 dark:text-slate-100 outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>

                  {/* English Translation */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                          English Definition / Meaning
                        </label>
                        {translationLatency !== null && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold border border-emerald-300 dark:border-emerald-700">
                            <Zap className="w-2.5 h-2.5" />
                            {translationLatency === 0 ? "Instant (0ms)" : `${translationLatency}ms`}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={handleAutoTranslate}
                        disabled={isTranslating || !formWord.trim()}
                        className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                      >
                        {isTranslating ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Wand2 className="w-3 h-3" />
                        )}
                        <span>Translate</span>
                      </button>
                    </div>
                    <input
                      type="text"
                      value={formTranslation}
                      onChange={(e) => setFormTranslation(e.target.value)}
                      placeholder="e.g. Deep learning (branch of machine learning)"
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-slate-100 outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>

                  {/* Notes / Category Tag */}
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      Category or Note
                    </label>
                    <input
                      type="text"
                      value={formNotes}
                      onChange={(e) => setFormNotes(e.target.value)}
                      placeholder="e.g. Technology, Slang, Business, Proper Noun"
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-slate-100 outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>

                  {/* Reference URL Input */}
                  <div className="space-y-1 sm:col-span-2">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="input-compound-form-reference-url"
                        className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5"
                      >
                        <Globe className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                        <span>Reference URL</span>
                        <span className="text-[10px] text-slate-400 font-normal">(optional external link)</span>
                      </label>
                      {getSafeExternalHref(formReferenceUrl) && (
                        <a
                          href={getSafeExternalHref(formReferenceUrl)!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-600 dark:text-sky-400 hover:underline"
                        >
                          <span>Test Link</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                    <input
                      id="input-compound-form-reference-url"
                      data-testid="input-compound-form-reference-url"
                      type="url"
                      value={formReferenceUrl}
                      onChange={(e) => {
                        setFormReferenceUrl(e.target.value);
                        setFormReferenceUrlError(null);
                        setFormError(null);
                      }}
                      placeholder="https://example.com/word-resource"
                      className={`w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border text-xs font-mono text-slate-900 dark:text-slate-100 placeholder-slate-400 outline-none focus:ring-2 ${
                        formReferenceUrlError
                          ? "border-rose-400 dark:border-rose-600 focus:ring-rose-500"
                          : "border-slate-300 dark:border-slate-700 focus:ring-emerald-500"
                      }`}
                    />
                    {formReferenceUrlError && (
                      <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                        {formReferenceUrlError}
                      </p>
                    )}
                  </div>
                </div>

                {/* Enable / Disable Switch Toggle in Form */}
                <div className="p-3 rounded-xl bg-white dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2 flex-wrap">
                      <span>Segmentation Status:</span>
                      {formEnabled ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700">
                          <CheckCircle2 className="w-3 h-3" /> Enabled (Unified Compound)
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-600">
                          <XCircle className="w-3 h-3" /> Disabled (Separated Characters)
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {formEnabled
                        ? "When enabled, this compound is parsed as a single unified term with custom pinyin & translation."
                        : "When disabled, this compound is split into separate individual characters during all sentences."}
                    </p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={formEnabled}
                    onClick={() => setFormEnabled(!formEnabled)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                      formEnabled ? "bg-emerald-600 dark:bg-emerald-500" : "bg-slate-300 dark:bg-slate-600"
                    }`}
                    title={formEnabled ? "Disable compound word" : "Enable compound word"}
                  >
                    <span className="sr-only">Toggle compound status</span>
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                        formEnabled ? "translate-x-5" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>

                {/* Exclude from Quiz Switch Toggle in Form */}
                <div className="p-3 rounded-xl bg-white dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2 flex-wrap">
                      <span>Quiz Participation:</span>
                      {formExcludeFromQuiz ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600">
                          <Ban className="w-3 h-3" /> Excluded from Word Quizzes & Distractors
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700">
                          <CheckCircle2 className="w-3 h-3" /> Eligible for Quizzes
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {formExcludeFromQuiz
                        ? "Flagged: excluded from all word quizzes and never picked as a distractor. Pinyin is underlined in light grey on the Main screen."
                        : "Eligible to appear in word quizzes and as a distractor option."}
                    </p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={formExcludeFromQuiz}
                    onClick={() => setFormExcludeFromQuiz(!formExcludeFromQuiz)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-slate-500 ${
                      formExcludeFromQuiz ? "bg-slate-600 dark:bg-slate-400" : "bg-slate-300 dark:bg-slate-700"
                    }`}
                    title={formExcludeFromQuiz ? "Allow word in quizzes" : "Exclude word from all word quizzes and distractors"}
                  >
                    <span className="sr-only">Toggle exclude from quiz</span>
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                        formExcludeFromQuiz ? "translate-x-5" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>

                {/* Live Card Preview */}
                {formWord.trim().length >= 2 && (
                  <div
                    className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-all ${
                      formEnabled
                        ? "bg-white dark:bg-slate-900 border-emerald-200 dark:border-emerald-800"
                        : "bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 opacity-80"
                    }`}
                  >
                    <div className="flex items-start sm:items-center gap-3 min-w-0">
                      <div
                        className={`px-3 py-1.5 rounded-lg border text-center shrink-0 min-w-[64px] sm:min-w-[72px] ${
                          formEnabled
                            ? "bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700/80"
                            : "bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700"
                        }`}
                      >
                        <div
                          className={`text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate max-w-[120px] ${
                            formExcludeFromQuiz ? "underline decoration-slate-300 dark:decoration-slate-500 decoration-2 underline-offset-2" : ""
                          }`}
                        >
                          {formPinyin || convertToPinyin(formWord)}
                        </div>
                        <div
                          className={`text-base font-bold truncate max-w-[120px] ${
                            formEnabled
                              ? "text-emerald-700 dark:text-emerald-300"
                              : "text-slate-700 dark:text-slate-300"
                          }`}
                        >
                          {formWord}
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-800 dark:text-slate-200 break-words">
                          {formTranslation || "No English definition specified"}
                        </div>
                        {formNotes && (
                          <span className="inline-block mt-0.5 px-2 py-0.2 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold text-slate-500 dark:text-slate-400 break-all">
                            {formNotes}
                          </span>
                        )}
                        {getSafeExternalHref(formReferenceUrl) && (
                          <div className="mt-0.5 flex items-center gap-1 text-[10px] font-mono text-sky-600 dark:text-sky-400 truncate max-w-[260px]">
                            <Globe className="w-2.5 h-2.5 shrink-0" />
                            <span className="truncate">{getSafeExternalHref(formReferenceUrl)}</span>
                          </div>
                        )}
                      </div>
                    </div>
                    <span
                      className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md uppercase self-start sm:self-center shrink-0 ${
                        formEnabled
                          ? "bg-emerald-600 text-white"
                          : "bg-slate-500 text-white"
                      }`}
                    >
                      {formEnabled ? "Preview (Unified)" : "Preview (Disabled)"}
                    </span>
                  </div>
                )}

                {/* Form Buttons */}
                <div className="flex items-center justify-between gap-2 pt-1 flex-wrap sm:flex-nowrap">
                  {editingId ? (
                    <button
                      type="button"
                      onClick={() => {
                        const entry = entries.find((e) => e.id === editingId);
                        if (entry) {
                          handleDeleteEntry(entry.id, entry.word);
                          setIsEditorOpen(false);
                          setEditingId(null);
                        }
                      }}
                      className="px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-800/80 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-xs font-bold hover:bg-rose-100 dark:hover:bg-rose-900/60 cursor-pointer flex items-center gap-1.5 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  ) : (
                    <div></div>
                  )}
                  <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setIsEditorOpen(false);
                        setEditingId(null);
                      }}
                      className="flex-1 sm:flex-initial px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer text-center"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="flex-1 sm:flex-initial px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white text-xs font-bold shadow-md shadow-emerald-600/20 transition-all cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{editingId ? "Update Compound" : "Save Compound"}</span>
                    </button>
                  </div>
                </div>
              </form>
            </div>
          )}

          {/* Compound Entries List */}
          <div className="p-3.5 sm:p-5 space-y-2.5 min-h-[120px]">
            {filteredEntries.length > 0 && (
              <div className="flex items-center justify-between px-1 pb-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <span className="flex items-center gap-1.5">
                  <ArrowDownAZ className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    {sortBy === "hanzi"
                      ? `Sorted by Hanzi (${sortDirection === "asc" ? "Ascending" : "Descending"})`
                      : sortBy === "english"
                      ? `Sorted by English (${sortDirection === "asc" ? "A → Z" : "Z → A"})`
                      : `Sorted by Pinyin (${sortDirection === "asc" ? "A → Z" : "Z → A"})`}
                  </span>
                </span>
                <span>
                  {filteredEntries.length} {filteredEntries.length === 1 ? "word" : "words"} ({filteredEntries.filter(e => e.enabled !== false).length} enabled)
                </span>
              </div>
            )}

            {filteredEntries.length === 0 ? (
              <div className="py-8 sm:py-12 px-4 text-center space-y-3">
                <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto border border-emerald-200 dark:border-emerald-800">
                  <BookMarked className="w-6 h-6 sm:w-7 sm:h-7" />
                </div>
                <div className="max-w-md mx-auto">
                  <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    {searchQuery || statusFilter !== "all"
                      ? "No matching compound words found"
                      : "No Custom Compound Words Yet"}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                    {searchQuery || statusFilter !== "all"
                      ? "Try adjusting your search query or status filter."
                      : "Add custom multi-character phrases, names, slang, or technical jargon to customize sentence segmentation."}
                  </p>
                </div>
                {!searchQuery && statusFilter === "all" && !isEditorOpen && (
                  <div className="flex items-center justify-center gap-2 pt-2">
                    <button
                      onClick={() => {
                        setFormWord("");
                        setFormPinyin("");
                        setFormTranslation("");
                        setFormNotes("");
                        setFormReferenceUrl("");
                        setFormReferenceUrlError(null);
                        setFormEnabled(true);
                        setFormExcludeFromQuiz(false);
                        setIsEditorOpen(true);
                      }}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition-all shadow-xs cursor-pointer"
                    >
                      + Add First Compound
                    </button>
                  </div>
                )}
              </div>
            ) : (
              filteredEntries.map((entry, index) => {
                const isDeleting = deleteConfirmId === entry.id;
                const isEnabled = entry.enabled !== false;
                const indexNumber = index + 1;
                const isHighlighted = highlightedEntryId === entry.id;
                const isPlaying = playingCardId === entry.id;

                const isEditingRef = inlineRefEditId === entry.id;
                const safeRefHref = getSafeExternalHref(entry.referenceUrl);
                const quizSelection = quizSelectionMap[(entry.word || "").trim()];

                return (
                  <div
                    key={entry.id}
                    id={`compound-entry-row-${entry.id}`}
                    data-index={indexNumber}
                    tabIndex={-1}
                    onMouseEnter={() => translationService.prefetch(entry.word)}
                    className={`p-3.5 rounded-2xl border transition-all duration-300 flex flex-col gap-2.5 group outline-none ${
                      isHighlighted
                        ? "bg-emerald-50 dark:bg-emerald-950/80 border-emerald-500 dark:border-emerald-400 ring-4 ring-emerald-500/40 dark:ring-emerald-400/40 shadow-xl shadow-emerald-500/20 scale-[1.01]"
                        : isPlaying
                        ? "bg-emerald-50/70 dark:bg-emerald-950/50 border-emerald-400 dark:border-emerald-500/80 shadow-md ring-2 ring-emerald-400/40 scale-[1.005]"
                        : isEnabled
                        ? "bg-white dark:bg-slate-800/90 border-slate-200/90 dark:border-slate-700/80 hover:border-emerald-300 dark:hover:border-emerald-700 shadow-xs hover:shadow-md"
                        : "bg-slate-50/80 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 opacity-75 hover:opacity-100"
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    {/* Left info */}
                    <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                      {/* Prominent sequential 1-based number index badge (e.g. 1., 2., 3.) */}
                      <div
                        id={`compound-entry-index-${indexNumber}`}
                        className={`flex items-center justify-center min-w-[34px] sm:min-w-[38px] h-8 px-1.5 rounded-xl font-mono text-xs sm:text-sm font-extrabold tabular-nums select-none shrink-0 border transition-all ${
                          isHighlighted
                            ? "bg-emerald-600 text-white border-emerald-700 shadow-md ring-2 ring-emerald-400/50"
                            : isEnabled
                            ? "bg-emerald-100 dark:bg-emerald-950/80 text-emerald-900 dark:text-emerald-200 border-emerald-300 dark:border-emerald-700/80 group-hover:bg-emerald-200 group-hover:border-emerald-400 shadow-xs"
                            : "bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-300 dark:border-slate-700"
                        }`}
                        title={`Entry #${indexNumber}`}
                      >
                        {indexNumber}.
                      </div>

                      <div
                        className={`px-3 py-2 rounded-xl border text-center shrink-0 min-w-[64px] sm:min-w-[72px] transition-colors ${
                          isHighlighted
                            ? "bg-emerald-100 dark:bg-emerald-900/90 border-emerald-400 dark:border-emerald-600"
                            : isEnabled
                            ? "bg-emerald-50/80 dark:bg-emerald-950/60 border-emerald-200/80 dark:border-emerald-800/80"
                            : "bg-slate-200/60 dark:bg-slate-800/80 border-slate-300 dark:border-slate-700"
                        }`}
                      >
                        <div
                          className={`text-[11px] font-semibold text-slate-500 dark:text-slate-400 ${
                            entry.excludeFromQuiz
                              ? "underline decoration-slate-300 dark:decoration-slate-500 decoration-2 underline-offset-2"
                              : ""
                          }`}
                        >
                          {entry.pinyin || convertToPinyin(entry.word)}
                        </div>
                        <div
                          className={`text-base font-bold ${
                            isHighlighted
                              ? "text-emerald-950 dark:text-emerald-100 font-black"
                              : isEnabled
                              ? "text-emerald-800 dark:text-emerald-300"
                              : "text-slate-600 dark:text-slate-400"
                          }`}
                        >
                          {entry.word}
                        </div>
                      </div>

                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          {entry.englishTranslation &&
                          entry.englishTranslation.trim() &&
                          entry.englishTranslation !== "Mandarin Character" &&
                          entry.englishTranslation !== "Mandarin Word" ? (
                            <span
                              className={`text-xs sm:text-sm font-bold break-words ${
                                isEnabled
                                  ? "text-slate-900 dark:text-slate-100"
                                  : "text-slate-600 dark:text-slate-400"
                              }`}
                            >
                              {entry.englishTranslation}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={(e) => handleTranslateSingleEntry(entry, e)}
                              disabled={translatingEntryIds.has(entry.id)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/60 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200 text-xs font-bold cursor-pointer transition-all active:scale-95 disabled:opacity-50"
                              title="Click to fetch sub-300ms translation"
                            >
                              {translatingEntryIds.has(entry.id) ? (
                                <>
                                  <Loader2 className="w-3 h-3 animate-spin text-amber-600 dark:text-amber-400" />
                                  <span>Translating...</span>
                                </>
                              ) : (
                                <>
                                  <Zap className="w-3 h-3 text-amber-500 fill-amber-500" />
                                  <span>⚡ Auto-translate</span>
                                </>
                              )}
                            </button>
                          )}
                          {entry.notes && (
                            <span className="px-2 py-0.2 rounded-md bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 text-[10px] font-semibold">
                              {entry.notes}
                            </span>
                          )}
                          {entry.excludeFromQuiz && (
                            <span
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600"
                              title="Excluded from all word quizzes & distractors; Pinyin underlined in light grey on Main screen"
                            >
                              <Ban className="w-2.5 h-2.5" />
                              <span>Quiz Excluded</span>
                            </span>
                          )}
                          {quizSelection && quizSelection.count > 0 && (
                            <span
                              id={`compound-quiz-badge-${entry.id}`}
                              data-testid="compound-quiz-selection-badge"
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold font-mono bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800/80 tabular-nums"
                              title={`Selected in Compound Dictionary Quiz ${quizSelection.count} time${
                                quizSelection.count === 1 ? "" : "s"
                              }${
                                quizSelection.lastSelectedAt
                                  ? ` · Last selected ${new Date(quizSelection.lastSelectedAt).toLocaleString()}`
                                  : ""
                              }`}
                            >
                              <GraduationCap className="w-2.5 h-2.5 shrink-0" />
                              <span>
                                {quizSelection.count}× · {formatCompoundQuizShortDate(quizSelection.lastSelectedAt)}
                              </span>
                            </span>
                          )}
                          {isHighlighted && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-emerald-600 text-white shadow-xs animate-pulse">
                              <Sparkles className="w-2.5 h-2.5" />
                              <span>Newly Added</span>
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400 flex items-center gap-2 flex-wrap">
                          <span>{isEnabled ? "Unified Term" : "Disabled (Separated chars)"} ({entry.word.length} chars)</span>
                          {entry.updatedAt && <span>• Updated {new Date(entry.updatedAt).toLocaleDateString()}</span>}
                        </div>
                      </div>
                    </div>

                    {/* Right actions: Exclude from Quiz + Enable Toggle + Speaker + Copy + Edit + Delete */}
                    <div className="flex items-center gap-1.5 sm:gap-2 self-end sm:self-center shrink-0 flex-wrap justify-end">
                      {/* Exclude from Quiz Flag Button */}
                      <button
                        type="button"
                        id={`btn-exclude-quiz-compound-${entry.id}`}
                        data-testid={`btn-exclude-quiz-compound-${entry.id}`}
                        aria-pressed={Boolean(entry.excludeFromQuiz)}
                        onClick={(e) => handleToggleExcludeQuiz(entry, e)}
                        className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold border transition-all cursor-pointer select-none ${
                          entry.excludeFromQuiz
                            ? "bg-slate-700 dark:bg-slate-200 text-white dark:text-slate-900 border-slate-700 dark:border-slate-300 shadow-2xs"
                            : "bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                        }`}
                        title={
                          entry.excludeFromQuiz
                            ? "Flagged: excluded from word quizzes & distractors (Click to include in quizzes)"
                            : "Flag word to exclude from all word quizzes and distractors"
                        }
                      >
                        <Ban className="w-3 h-3 shrink-0" />
                        <span>{entry.excludeFromQuiz ? "Quiz Off" : "Quiz On"}</span>
                      </button>

                      {/* Enable / Disable Switch */}
                      <div className="flex items-center gap-1.5 pr-1 border-r border-slate-200 dark:border-slate-700">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={isEnabled}
                          onClick={(e) => handleToggleEntry(entry, e)}
                          className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                            isEnabled
                              ? "bg-emerald-600 dark:bg-emerald-500"
                              : "bg-slate-300 dark:bg-slate-600"
                          }`}
                          title={
                            isEnabled
                              ? "Click to disable (characters will remain separated during all sentences)"
                              : "Click to enable (unify compound word in reader)"
                          }
                        >
                          <span className="sr-only">Toggle compound status</span>
                          <span
                            className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                              isEnabled ? "translate-x-4" : "translate-x-0"
                            }`}
                          />
                        </button>
                        <span
                          className={`text-[11px] font-bold select-none cursor-pointer ${
                            isEnabled
                              ? "text-emerald-700 dark:text-emerald-400"
                              : "text-slate-400 dark:text-slate-500"
                          }`}
                          onClick={(e) => handleToggleEntry(entry, e)}
                        >
                          {isEnabled ? "On" : "Off"}
                        </span>
                      </div>

                      {/* Interactive Speaker Icon (🔊 Mandarin Pronunciation Audio) */}
                      <button
                        type="button"
                        id={`compound-play-audio-${entry.id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handlePlayAudio(entry);
                        }}
                        className={`relative p-1.5 rounded-lg transition-all duration-200 cursor-pointer ${
                          isPlaying
                            ? "bg-emerald-100 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400 ring-2 ring-emerald-500/60 shadow-sm scale-105"
                            : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-emerald-600"
                        }`}
                        title={
                          isPlaying
                            ? `Playing "${entry.word}" (tap to stop)`
                            : `Listen to "${entry.word}" in Mandarin`
                        }
                        aria-label={
                          isPlaying
                            ? `Stop audio for ${entry.word}`
                            : `Play Mandarin audio for ${entry.word}`
                        }
                      >
                        {isPlaying && (
                          <span className="absolute -inset-1 rounded-lg bg-emerald-500/30 animate-ping pointer-events-none" />
                        )}
                        <div className="flex items-center gap-1">
                          <Volume2
                            className={`w-4 h-4 ${
                              isPlaying
                                ? "animate-pulse text-emerald-600 dark:text-emerald-400"
                                : ""
                            }`}
                          />
                          {isPlaying && (
                            <span className="flex items-end gap-0.5 h-3">
                              <span className="w-0.5 h-full bg-emerald-500 animate-pulse rounded-full" />
                              <span className="w-0.5 h-2 bg-emerald-500 animate-pulse rounded-full" />
                              <span className="w-0.5 h-3 bg-emerald-500 animate-pulse rounded-full" />
                            </span>
                          )}
                        </div>
                      </button>

                      {/* Copy to Clipboard Icon Button */}
                      <button
                        type="button"
                        id={`btn-copy-compound-${entry.id}`}
                        data-testid={`btn-copy-compound-${entry.id}`}
                        onClick={(e) => handleCopyCompoundWord(entry, e)}
                        className={`p-1.5 rounded-lg transition-all duration-200 cursor-pointer ${
                          copiedCardId === entry.id
                            ? "bg-emerald-100 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400 ring-2 ring-emerald-500/60 shadow-xs scale-105"
                            : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-emerald-600"
                        }`}
                        title={copiedCardId === entry.id ? `Copied "${entry.word}"!` : `Copy "${entry.word}" to clipboard`}
                        aria-label={`Copy "${entry.word}" to clipboard`}
                      >
                        {copiedCardId === entry.id ? (
                          <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </button>

                      <button
                        onClick={() => handleEditEntry(entry)}
                        className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-emerald-600 transition-colors cursor-pointer"
                        title="Edit Compound Word"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>

                      {isDeleting ? (
                        <div className="flex items-center gap-1 bg-rose-50 dark:bg-rose-950/60 p-1 rounded-lg border border-rose-200 dark:border-rose-800 animate-in fade-in">
                          <span className="text-[10px] font-bold text-rose-600 dark:text-rose-400 px-1">
                            Delete?
                          </span>
                          <button
                            onClick={() => handleDeleteEntry(entry.id, entry.word)}
                            className="px-2 py-0.5 rounded bg-rose-600 text-white font-bold text-[10px] hover:bg-rose-700 cursor-pointer"
                          >
                            Yes
                          </button>
                          <button
                            onClick={() => setDeleteConfirmId(null)}
                            className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[10px] hover:bg-slate-300 cursor-pointer"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => setDeleteConfirmId(entry.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                          title="Delete Compound Word"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                    </div>

                    {/* Reference URL Field Section on Word Card */}
                    <div
                      id={`compound-card-ref-url-container-${entry.id}`}
                      data-testid={`compound-card-ref-url-container-${entry.id}`}
                      className="pt-2 border-t border-slate-100 dark:border-slate-700/70"
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          <Globe className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 shrink-0">
                            Reference URL:
                          </span>
                          {!isEditingRef && (
                            safeRefHref ? (
                              <a
                                id={`link-compound-ref-url-${entry.id}`}
                                data-testid={`link-compound-ref-url-${entry.id}`}
                                href={safeRefHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1 text-[11px] font-mono text-sky-700 dark:text-sky-300 hover:underline truncate min-w-0"
                                title={`Open external reference: ${safeRefHref}`}
                              >
                                <span className="truncate">{entry.referenceUrl}</span>
                                <ExternalLink className="w-3 h-3 shrink-0" />
                              </a>
                            ) : (
                              <span className="text-[11px] text-slate-400 dark:text-slate-500 italic truncate">
                                No reference URL
                              </span>
                            )
                          )}
                        </div>

                        {!isEditingRef && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            {safeRefHref && (
                              <a
                                id={`btn-open-compound-ref-url-${entry.id}`}
                                data-testid={`btn-open-compound-ref-url-${entry.id}`}
                                href={safeRefHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 dark:hover:bg-sky-900/70 border border-sky-200 dark:border-sky-800 transition-colors"
                                title={`Open reference URL in new tab: ${safeRefHref}`}
                              >
                                <span>Open</span>
                                <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                              </a>
                            )}
                            <button
                              id={`btn-edit-compound-ref-url-${entry.id}`}
                              data-testid={`btn-edit-compound-ref-url-${entry.id}`}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                startInlineRefEdit(entry);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
                              title={entry.referenceUrl ? "Edit Reference URL" : "Add Reference URL"}
                            >
                              <Pencil className="w-2.5 h-2.5 shrink-0" />
                              <span>{entry.referenceUrl ? "Edit URL" : "Add URL"}</span>
                            </button>
                          </div>
                        )}
                      </div>

                      {isEditingRef && (
                        <div className="mt-1.5 space-y-1.5" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center gap-1.5 flex-wrap sm:flex-nowrap">
                            <input
                              id={`input-card-compound-ref-url-${entry.id}`}
                              data-testid={`input-card-compound-ref-url-${entry.id}`}
                              type="url"
                              value={inlineRefValue}
                              onChange={(e) => {
                                setInlineRefValue(e.target.value);
                                setInlineRefError(null);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  handleSaveCardReferenceUrl(entry);
                                } else if (e.key === "Escape") {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  cancelInlineRefEdit();
                                }
                              }}
                              placeholder="https://example.com/word-resource"
                              autoFocus
                              className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded-lg text-[11px] font-mono border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
                            />
                            <button
                              id={`btn-save-compound-ref-url-${entry.id}`}
                              data-testid={`btn-save-compound-ref-url-${entry.id}`}
                              type="button"
                              onClick={() => handleSaveCardReferenceUrl(entry)}
                              className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-white bg-sky-600 hover:bg-sky-700 transition-colors cursor-pointer shrink-0 inline-flex items-center gap-1"
                            >
                              <Check className="w-3 h-3" />
                              <span>Save</span>
                            </button>
                            {entry.referenceUrl && (
                              <button
                                id={`btn-clear-compound-ref-url-${entry.id}`}
                                type="button"
                                onClick={() => handleClearCardReferenceUrl(entry)}
                                className="px-2 py-1.5 rounded-lg text-[11px] font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 border border-rose-200 dark:border-rose-800 transition-colors cursor-pointer shrink-0"
                                title="Remove saved Reference URL"
                              >
                                Clear
                              </button>
                            )}
                            <button
                              id={`btn-cancel-compound-ref-url-${entry.id}`}
                              type="button"
                              onClick={cancelInlineRefEdit}
                              className="px-2 py-1.5 rounded-lg text-[11px] font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer shrink-0"
                            >
                              Cancel
                            </button>
                          </div>
                          {inlineRefError && (
                            <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                              {inlineRefError}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-4 sm:px-5 py-3 sm:py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 flex items-center justify-end gap-2 shrink-0">
          {entries.length > 0 && (
            <button
              type="button"
              onClick={() => setShowClearAllConfirm(true)}
              className="px-3 py-2 rounded-xl text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-bold transition-colors cursor-pointer mr-auto"
            >
              Clear All
            </button>
          )}

          <button
            id="btn-apply-resegment"
            type="button"
            onClick={() => {
              onApplyAndResegment();
              onClose();
            }}
            className="flex-1 sm:flex-initial flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white font-bold text-xs shadow-md shadow-emerald-600/20 transition-all cursor-pointer"
            title="Re-segment active document with current compound dictionary"
          >
            <Sparkles className="w-4 h-4" />
            <span>Apply & Resegment Reader</span>
          </button>
        </div>

        {/* Export File Name & Format Prompt Dialog */}
        {showExportFileNamePrompt && (
          <div
            id="modal-export-compound-backdrop"
            className="fixed inset-0 z-60 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
            onClick={() => setShowExportFileNamePrompt(false)}
          >
            <div
              id="modal-export-compound"
              className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4 animate-in zoom-in-95 duration-150"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/80 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                    <Download className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                      Export Compound Dictionary
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Choose format and customize file name ({entries.length} compound words)
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  id="btn-close-export-compound-modal"
                  onClick={() => setShowExportFileNamePrompt(false)}
                  className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
                  title="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Format Selection Cards */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Export Format:
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {/* CSV / CVS Option */}
                  <button
                    type="button"
                    id="btn-compound-export-format-csv"
                    onClick={() => {
                      setExportFormat("csv");
                      setExportFileNameInput((prev) => {
                        const base = prev.replace(/\.(json|csv)$/i, "");
                        return base || getDefaultExportFileName();
                      });
                    }}
                    className={`p-3 rounded-xl border text-left transition-all flex flex-col justify-between cursor-pointer ${
                      exportFormat === "csv"
                        ? "bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500 text-emerald-900 dark:text-emerald-100 ring-2 ring-emerald-500/20"
                        : "bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <div className="flex items-center gap-1.5 font-bold text-xs">
                        <FileSpreadsheet
                          className={`w-4 h-4 ${
                            exportFormat === "csv"
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-slate-400"
                          }`}
                        />
                        <span>CVS / CSV Format</span>
                      </div>
                      {exportFormat === "csv" && (
                        <div className="w-4 h-4 rounded-full bg-emerald-500 text-white flex items-center justify-center">
                          <Check className="w-2.5 h-2.5 stroke-[3]" />
                        </div>
                      )}
                    </div>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
                      Excel, Google Sheets, Numbers & Anki (.csv)
                    </p>
                  </button>

                  {/* JSON Option */}
                  <button
                    ref={jsonBackupExportButtonRef}
                    autoFocus
                    type="button"
                    id="btn-compound-export-format-json"
                    data-testid="btn-compound-export-format-json"
                    onClick={() => {
                      setExportFormat("json");
                      setExportFileNameInput((prev) => {
                        const base = prev.replace(/\.(json|csv)$/i, "");
                        return base || getDefaultExportFileName();
                      });
                    }}
                    className={`p-3 rounded-xl border text-left transition-all flex flex-col justify-between cursor-pointer focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                      exportFormat === "json"
                        ? "bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500 text-emerald-900 dark:text-emerald-100 ring-2 ring-emerald-500/20"
                        : "bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <div className="flex items-center gap-1.5 font-bold text-xs">
                        <FileJson
                          className={`w-4 h-4 ${
                            exportFormat === "json"
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-slate-400"
                          }`}
                        />
                        <span>JSON Backup</span>
                      </div>
                      {exportFormat === "json" && (
                        <div className="w-4 h-4 rounded-full bg-emerald-500 text-white flex items-center justify-center">
                          <Check className="w-2.5 h-2.5 stroke-[3]" />
                        </div>
                      )}
                    </div>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
                      Full dictionary backup with metadata (.json)
                    </p>
                  </button>
                </div>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleDownloadExport(exportFileNameInput, exportFormat);
                }}
                className="space-y-3.5"
              >
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    File Name
                  </label>
                  <div className="flex items-center rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus-within:ring-2 focus-within:ring-emerald-500 overflow-hidden">
                    <input
                      type="text"
                      value={exportFileNameInput}
                      onChange={(e) => setExportFileNameInput(e.target.value)}
                      placeholder={
                        exportFormat === "csv"
                          ? "e.g. Compound-Master"
                          : "e.g. Compound-Master"
                      }
                      className="flex-1 px-3 py-2.5 text-xs text-slate-900 dark:text-slate-100 bg-transparent focus:outline-none font-mono"
                    />
                    <span className="px-3 py-2.5 text-xs font-bold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 select-none">
                      .{exportFormat}
                    </span>
                  </div>
                </div>

                {/* Quick Reset to Default Button & Sanitized Preview */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-500 dark:text-slate-400">Preview saved file:</span>
                    <button
                      type="button"
                      onClick={() => setExportFileNameInput(getDefaultExportFileName())}
                      className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 hover:underline font-medium cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reset to Default
                    </button>
                  </div>
                  <div className="px-3 py-2 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-900/60 font-mono text-xs text-emerald-800 dark:text-emerald-300 break-all flex items-center gap-1.5">
                    {exportFormat === "csv" ? (
                      <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    ) : (
                      <FileJson className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    )}
                    <span className="font-semibold">
                      {sanitizeExportFileName(exportFileNameInput, exportFormat)}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-400 dark:text-slate-500 leading-tight">
                    Illegal characters (<code className="font-mono text-[10px]">/\:*?&quot;&lt;&gt;|</code>) are automatically sanitized.
                  </p>
                </div>

                {/* Format Details / Schema Box */}
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/80 flex items-start gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  {exportFormat === "csv" ? (
                    <>
                      <Table className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                      <span>
                        <strong>Columns:</strong> Compound Word, Pinyin, English Translation, Notes, Reference URL, Status, Quiz Status, Created At (UTF-8 BOM encoded).
                      </span>
                    </>
                  ) : (
                    <>
                      <FileJson className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                      <span>Full JSON array format compatible with Compound Dictionary restoration.</span>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setShowExportFileNamePrompt(false)}
                    className="flex-1 py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-all shadow-md shadow-emerald-600/20 active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>
                      {exportFormat === "csv" ? "Download CSV (.csv)" : "Download JSON (.json)"}
                    </span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Clear All Confirmation Dialog */}
        {showClearAllConfirm && (
          <div className="fixed inset-0 z-60 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 max-w-sm w-full border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4 text-center">
              <div className="w-12 h-12 rounded-full bg-rose-100 dark:bg-rose-950/80 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
                <Trash2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Clear All Custom Compounds?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                  This will remove all {entries.length} custom compound words and pinyin overrides.
                </p>
              </div>
              <div className="flex items-center gap-2 pt-2">
                <button
                  onClick={() => setShowClearAllConfirm(false)}
                  className="flex-1 py-2 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={handleConfirmClearAll}
                  className="flex-1 py-2 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-md shadow-rose-600/20 cursor-pointer"
                >
                  Yes, Clear All
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Import Wipe & Restore Confirmation Dialog */}
        {showImportConfirmModal && pendingImportData && (
          <div className="fixed inset-0 z-60 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl p-6 max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4 text-center animate-in zoom-in-95 duration-200">
              <div className="w-12 h-12 rounded-2xl bg-amber-100 dark:bg-amber-950/80 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto border border-amber-200 dark:border-amber-800/60">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Wipe & Restore Dictionary?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 leading-relaxed">
                  Importing will perform a <span className="font-semibold text-rose-600 dark:text-rose-400">full dictionary wipe</span> of all{" "}
                  <span className="font-semibold text-slate-800 dark:text-slate-200">{entries.length} existing entries</span> prior to restoring{" "}
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">{pendingImportData.entries.length} entries</span> from{" "}
                  <span className="font-medium text-slate-700 dark:text-slate-300">"{pendingImportData.fileName}"</span>.
                </p>
                <div className="mt-3 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 text-left flex items-start gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-emerald-100 dark:bg-emerald-950/80 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 border border-emerald-200 dark:border-emerald-800/60">
                    <FileJson className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-bold truncate text-slate-800 dark:text-slate-200">{pendingImportData.fileName}</div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">
                      {pendingImportData.entries.length} compound words ready to restore
                    </div>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  id="btn-cancel-import-wipe"
                  onClick={handleCancelImport}
                  className="flex-1 py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  id="btn-confirm-import-wipe"
                  onClick={handleConfirmWipeAndImport}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-all shadow-md shadow-rose-600/20 active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Wipe & Import</span>
                </button>
              </div>
            </div>
          </div>
        )}
          </>
        )}
      </div>
    </div>
  );
};
