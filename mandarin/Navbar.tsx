import React, { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import {
  Upload,
  Download,
  Settings,
  History,
  Languages,
  ArrowRightLeft,
  Focus,
  ChevronDown,
  Menu,
  Check,
  Trash2,
  AlertTriangle,
  Eye,
  EyeOff,
  Sparkles,
  BookMarked,
  Info,
  Database,
  FileText,
  BookmarkCheck,
  CheckSquare,
  Square,
  X,
  CloudDownload,
  Cloud,
  BookOpen,
  GraduationCap,
  Clock,
  ArrowUpDown,
  Music,
  Layers,
  FileCode,
} from "lucide-react";
import { translationService } from "../utils/translationService";
import { ttsEngine } from "../utils/speechSynthesis";
import {
  getCloudRegistry,
  clearCloudRegistry,
  clearAllCachedSyncDataFromIDB,
  CLOUD_LESSON_REGISTRY_KEY,
  REGISTRY_STORAGE_KEY,
  CLOUD_LESSON_PINNED_IDS_STORAGE_KEY,
} from "../utils/cloudImportUtils";
import {
  RULE_BASED_STORAGE_KEY,
  RULE_BASED_UPDATED_EVENT,
  getRuleBasedOverrides,
} from "../utils/ruleBasedDictionary";
import { clearAllCustomCompoundEntries } from "../utils/mandarinDictionary";
import {
  getHistoryEvents,
  getCompoundDictActivityLogs,
  getSavedVocabAuditLogs,
  clearAllStudyReviewHistory,
} from "../utils/systemHistory";
import {
  getChapterModifications,
  getPermanentChapterChangeLogs,
  clearChapterModifications,
  clearPermanentChapterChangeLogs,
  CHAPTER_MODS_EVENT,
  CHAPTER_MODS_SAVED_EVENT,
  PERMANENT_CHAPTER_LOGS_EVENT,
  OPEN_CHAPTER_MODS_DETAIL_EVENT,
} from "../utils/chapterChangesTracker";

interface NavbarProps {
  onOpenUpload: () => void;
  onOpenSettings: () => void;
  onOpenVocab: () => void;
  onOpenActiveChanges?: () => void;
  onOpenSync?: () => void;
  onOpenCloudImport?: () => void;
  onOpenAbout?: () => void;
  onOpenReviewLater?: () => void;
  onClearAll?: () => void;
  onClearVocabulary?: () => void;
  onClearCompoundDictionary?: () => void;
  onClearEntireDatabase?: () => void;
  onClearMultiple?: (options: {
    sentences: boolean;
    vocabulary: boolean;
    compounds: boolean;
    translationCache: boolean;
    cloudRegistry: boolean;
    historyLogs: boolean;
    audioSync: boolean;
    activeChanges?: boolean;
  }) => void;
  audioTimestampCount?: number;
  onRefreshCompoundWords?: () => void;
  onOpenCompoundDict?: () => void;
  customCompoundCount?: number;
  savedWordsCount?: number;
  sentenceCount?: number;
  hasDocument?: boolean;
  isFocusMode?: boolean;
  onToggleFocusMode?: () => void;
  isControlsHidden?: boolean;
  onToggleHideControls?: () => void;
  documentTitle: string;
  hskLevel?: string;
  geminiAvailable: boolean;
  isDarkMode?: boolean;
  starredCount?: number;
  onToggleDarkMode?: () => void;
  showAllTranslations?: boolean;
  onToggleShowAllTranslations?: () => void;
  onOpenPracticeMode?: () => void;
  practiceCount?: number;
  hasMp3?: boolean;
  onOpenAudioSync?: () => void;
  onOpenRearrangeCards?: () => void;
  onOpenRuleBasedModal?: () => void;
  ruleBasedCount?: number;
  onOptionsOpenChange?: (isOpen: boolean) => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  onOpenUpload,
  onOpenSettings,
  onOpenVocab,
  onOpenSync,
  onOpenCloudImport,
  onOpenAbout,
  onOpenReviewLater,
  onOpenPracticeMode,
  onOpenRuleBasedModal,
  ruleBasedCount,
  practiceCount = 0,
  hasMp3 = false,
  audioTimestampCount = 0,
  onOpenAudioSync,
  onOpenRearrangeCards,
  onClearAll,
  onClearVocabulary,
  onClearCompoundDictionary,
  onClearEntireDatabase,
  onClearMultiple,
  onRefreshCompoundWords,
  onOpenCompoundDict,
  customCompoundCount = 0,
  showAllTranslations = false,
  onToggleShowAllTranslations,
  savedWordsCount = 0,
  sentenceCount = 0,
  hasDocument = false,
  isFocusMode = false,
  onToggleFocusMode,
  isControlsHidden = true,
  onToggleHideControls,
  documentTitle,
  hskLevel,
  isDarkMode = true,
  starredCount = 0,
  onToggleDarkMode,
  onOpenActiveChanges,
  onOptionsOpenChange,
}) => {
  const [isOptionsOpen, setIsOptionsOpen] = useState(false);

  useEffect(() => {
    onOptionsOpenChange?.(isOptionsOpen);
  }, [isOptionsOpen, onOptionsOpenChange]);

  const [activeChangesCount, setActiveChangesCount] = useState<number>(() => {
    return getChapterModifications().length;
  });
  const navbarRef = useRef<HTMLElement>(null);

  // Synchronize active chapter modification count & permanent change logs
  const [permanentLogsCount, setPermanentLogsCount] = useState<number>(() => {
    return getPermanentChapterChangeLogs().length;
  });

  useEffect(() => {
    const handleModsUpdate = () => {
      setActiveChangesCount(getChapterModifications().length);
      setPermanentLogsCount(getPermanentChapterChangeLogs().length);
    };
    window.addEventListener(CHAPTER_MODS_EVENT, handleModsUpdate);
    window.addEventListener(CHAPTER_MODS_SAVED_EVENT, handleModsUpdate);
    window.addEventListener(PERMANENT_CHAPTER_LOGS_EVENT, handleModsUpdate);
    return () => {
      window.removeEventListener(CHAPTER_MODS_EVENT, handleModsUpdate);
      window.removeEventListener(CHAPTER_MODS_SAVED_EVENT, handleModsUpdate);
      window.removeEventListener(PERMANENT_CHAPTER_LOGS_EVENT, handleModsUpdate);
    };
  }, []);

  // Synchronize exact navbar rendered height into CSS variable for sticky header containment
  useEffect(() => {
    const updateNavbarHeight = () => {
      if (navbarRef.current) {
        const height = navbarRef.current.getBoundingClientRect().height;
        if (height > 0) {
          document.documentElement.style.setProperty("--navbar-height", `${height}px`);
        }
      }
    };

    updateNavbarHeight();

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && navbarRef.current) {
      resizeObserver = new ResizeObserver(() => {
        updateNavbarHeight();
      });
      resizeObserver.observe(navbarRef.current);
    }

    window.addEventListener("resize", updateNavbarHeight);
    return () => {
      if (resizeObserver) resizeObserver.disconnect();
      window.removeEventListener("resize", updateNavbarHeight);
    };
  }, []);
  const [showClearConfirmModal, setShowClearConfirmModal] = useState(false);
  const [showDeleteConfirmationPrompt, setShowDeleteConfirmationPrompt] = useState(false);
  const [showTranslationCacheConfirmPrompt, setShowTranslationCacheConfirmPrompt] = useState(false);
  const [selectedClearOptions, setSelectedClearOptions] = useState<{
    sentences: boolean;
    vocabulary: boolean;
    compounds: boolean;
    translationCache: boolean;
    cloudRegistry: boolean;
    historyLogs: boolean;
    audioSync: boolean;
    activeChanges: boolean;
  }>({
    sentences: false,
    vocabulary: false,
    compounds: false,
    translationCache: false,
    cloudRegistry: false,
    historyLogs: false,
    audioSync: false,
    activeChanges: false,
  });
  const [cloudRegistryCount, setCloudRegistryCount] = useState(0);
  const [historyCount, setHistoryCount] = useState(0);
  const [internalRuleBasedCount, setInternalRuleBasedCount] = useState<number>(() => {
    try {
      return getRuleBasedOverrides().filter((r) => r.enabled !== false).length;
    } catch {
      return 0;
    }
  });

  const refreshCounts = () => {
    try {
      setCloudRegistryCount(getCloudRegistry().length);
      const hist = getHistoryEvents();
      const compLogs = getCompoundDictActivityLogs();
      const vocabLogs = getSavedVocabAuditLogs();
      setHistoryCount(hist.length + compLogs.length + vocabLogs.length);
      setActiveChangesCount(getChapterModifications().length);
      setPermanentLogsCount(getPermanentChapterChangeLogs().length);
      const activeRules = getRuleBasedOverrides().filter((r) => r.enabled !== false).length;
      setInternalRuleBasedCount(activeRules);
    } catch {}
  };

  useEffect(() => {
    refreshCounts();
    const handleUpdate = () => refreshCounts();
    window.addEventListener("cloud_registry_updated", handleUpdate);
    window.addEventListener("storage", handleUpdate);
    window.addEventListener(CHAPTER_MODS_EVENT, handleUpdate);
    window.addEventListener(CHAPTER_MODS_SAVED_EVENT, handleUpdate);
    window.addEventListener(PERMANENT_CHAPTER_LOGS_EVENT, handleUpdate);
    window.addEventListener(RULE_BASED_UPDATED_EVENT, handleUpdate);
    return () => {
      window.removeEventListener("cloud_registry_updated", handleUpdate);
      window.removeEventListener("storage", handleUpdate);
      window.removeEventListener(CHAPTER_MODS_EVENT, handleUpdate);
      window.removeEventListener(CHAPTER_MODS_SAVED_EVENT, handleUpdate);
      window.removeEventListener(PERMANENT_CHAPTER_LOGS_EVENT, handleUpdate);
      window.removeEventListener(RULE_BASED_UPDATED_EVENT, handleUpdate);
    };
  }, []);

  useEffect(() => {
    if (isOptionsOpen) {
      refreshCounts();
    }
  }, [isOptionsOpen]);

  const optionsRef = useRef<HTMLDivElement>(null);

  // Close dropdown on outside click or Escape
  useEffect(() => {
    if (!isOptionsOpen && !showClearConfirmModal && !showDeleteConfirmationPrompt && !showTranslationCacheConfirmPrompt) {
      return;
    }

    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (optionsRef.current && !optionsRef.current.contains(e.target as Node)) {
        setIsOptionsOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (showTranslationCacheConfirmPrompt) {
          setShowTranslationCacheConfirmPrompt(false);
          setSelectedClearOptions((prev) => ({
            ...prev,
            translationCache: false,
          }));
        } else if (showDeleteConfirmationPrompt) {
          setShowDeleteConfirmationPrompt(false);
        } else if (showClearConfirmModal) {
          setShowClearConfirmModal(false);
        } else if (isOptionsOpen) {
          setIsOptionsOpen(false);
        }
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
  }, [isOptionsOpen, showClearConfirmModal, showDeleteConfirmationPrompt, showTranslationCacheConfirmPrompt]);

  const displayRuleBasedCount = typeof ruleBasedCount === "number" ? ruleBasedCount : internalRuleBasedCount;
  const selectedCount = Object.values(selectedClearOptions).filter(Boolean).length;
  const isAllSelected =
    selectedClearOptions.sentences &&
    selectedClearOptions.vocabulary &&
    selectedClearOptions.compounds &&
    selectedClearOptions.translationCache &&
    selectedClearOptions.cloudRegistry &&
    selectedClearOptions.historyLogs &&
    selectedClearOptions.audioSync &&
    selectedClearOptions.activeChanges;

  const toggleOption = (key: keyof typeof selectedClearOptions) => {
    setSelectedClearOptions((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const handleSelectAll = () => {
    setSelectedClearOptions({
      sentences: true,
      vocabulary: true,
      compounds: true,
      translationCache: true,
      cloudRegistry: true,
      historyLogs: true,
      audioSync: true,
      activeChanges: true,
    });
  };

  const handleToggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedClearOptions({
        sentences: false,
        vocabulary: false,
        compounds: false,
        translationCache: false,
        cloudRegistry: false,
        historyLogs: false,
        audioSync: false,
        activeChanges: false,
      });
    } else {
      handleSelectAll();
    }
  };

  const executeTranslationCacheWipeAndReload = () => {
    // 0. Explicitly wipe all sentences and text datasets
    if (onClearAll) {
      try {
        onClearAll();
      } catch {}
    }
    try {
      localStorage.removeItem("mandarin_last_uploaded_doc");
      localStorage.removeItem("mandarin_starred_sentences");
      localStorage.removeItem("mandarin_tagged_sentence_ids");
      localStorage.removeItem("mandarin_last_played_idx");
      localStorage.removeItem("mandarin_last_sentence_update");
      localStorage.removeItem("mandarin_sentences");
      localStorage.removeItem("sentences");
      localStorage.setItem("mandarin_doc_cleared", "true");
      sessionStorage.removeItem("mandarin_sentences");
      sessionStorage.removeItem("sentences");
      clearChapterModifications();

      Object.keys(localStorage).forEach((key) => {
        if (key.startsWith("mandarin_last_sentence_") || key.startsWith("mandarin_sentence_")) {
          localStorage.removeItem(key);
        }
      });

      fetch("/api/sentences", { method: "DELETE" }).catch(() => {});
      fetch("/api/sentences/clear", { method: "POST" }).catch(() => {});
      fetch("/api/clear-all", { method: "POST" }).catch(() => {});
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("mandarin_sentence_updated"));
      }
    } catch {}

    // 1. Halt all active audio buffers
    try {
      ttsEngine.stop();
    } catch {}
    if (typeof window !== "undefined" && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    if (typeof document !== "undefined") {
      document.querySelectorAll("audio").forEach((el) => {
        try {
          el.pause();
          el.removeAttribute("src");
          el.src = "";
          el.load();
        } catch {}
      });
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("mandarin_stop_audio"));
    }

    // 2. Clear translation memory and service caches
    translationService.clearCache();

    // 3. Clear IndexedDB lesson caches
    try {
      clearAllCachedSyncDataFromIDB();
    } catch {}
    if (typeof window !== "undefined" && window.indexedDB) {
      const lessonDbs = [
        "mandarin_cloud_lesson_cache_v1",
        "mandarin_lesson_cache",
        "lesson_cache",
        "mandarin",
        "mandarin_flow",
        "mandarin_db",
        "sentences",
        "app_db",
        "MandarinFlow",
        "db",
      ];
      lessonDbs.forEach((dbName) => {
        try {
          window.indexedDB.deleteDatabase(dbName);
        } catch {}
      });
    }

    // 4. Wipe local storage and session storage (preserving Cloud Lesson Registry)
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        const registryKeys = [
          CLOUD_LESSON_REGISTRY_KEY,
          REGISTRY_STORAGE_KEY,
          CLOUD_LESSON_PINNED_IDS_STORAGE_KEY,
          RULE_BASED_STORAGE_KEY,
        ];

        // Backup registry values before wiping
        const preservedRegistryData: Record<string, string | null> = {};
        registryKeys.forEach((key) => {
          try {
            const val = localStorage.getItem(key);
            if (val !== null) preservedRegistryData[key] = val;
          } catch {}
        });

        let preservedSessionRegistry: string | null = null;
        if (typeof window.sessionStorage !== "undefined") {
          try {
            preservedSessionRegistry = sessionStorage.getItem(CLOUD_LESSON_REGISTRY_KEY);
          } catch {}
        }

        // Collect all non-registry keys to remove
        const keysToRemove: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && !registryKeys.includes(k)) {
            keysToRemove.push(k);
          }
        }
        keysToRemove.forEach((k) => {
          try {
            localStorage.removeItem(k);
          } catch {}
        });

        // Clear session storage except registry
        if (typeof window.sessionStorage !== "undefined") {
          try {
            sessionStorage.clear();
            if (preservedSessionRegistry !== null) {
              sessionStorage.setItem(CLOUD_LESSON_REGISTRY_KEY, preservedSessionRegistry);
            }
          } catch {}
        }

        // Restore and verify preserved registry items
        Object.entries(preservedRegistryData).forEach(([key, val]) => {
          if (val !== null) {
            try {
              localStorage.setItem(key, val);
            } catch {}
          }
        });
      }
    } catch (e) {
      console.error("Failed to wipe local storage preserving registry", e);
    }

    // 5. Reload the app to free up memory
    if (typeof window !== "undefined") {
      setTimeout(() => {
        window.location.reload();
      }, 120);
    }
  };

  const handleSelectTranslationCacheOption = () => {
    if (selectedClearOptions.translationCache) {
      setSelectedClearOptions((prev) => ({
        ...prev,
        translationCache: false,
      }));
    } else {
      setSelectedClearOptions((prev) => ({
        ...prev,
        translationCache: true,
      }));
      setShowTranslationCacheConfirmPrompt(true);
    }
  };

  const handleCancelTranslationCachePrompt = () => {
    setShowTranslationCacheConfirmPrompt(false);
    setSelectedClearOptions((prev) => ({
      ...prev,
      translationCache: false,
    }));
  };

  const handleConfirmTranslationCachePrompt = () => {
    setShowTranslationCacheConfirmPrompt(false);
    if (onClearMultiple) {
      onClearMultiple({
        sentences: true,
        vocabulary: false,
        compounds: false,
        translationCache: true,
        cloudRegistry: false,
        historyLogs: false,
        audioSync: false,
        activeChanges: false,
      });
    } else {
      executeTranslationCacheWipeAndReload();
    }
  };

  const handlePromptClearSelection = () => {
    if (selectedCount === 0) return;
    setShowDeleteConfirmationPrompt(true);
  };

  const handleExecuteClearSelection = () => {
    if (selectedCount === 0) return;

    if (onClearMultiple) {
      // Delegate bulk deletion to onClearMultiple which enforces atomic query execution order:
      // dependent tables & caches first, followed by Sentence & Text table
      onClearMultiple(selectedClearOptions);
    } else if (isAllSelected && onClearEntireDatabase) {
      // Unified entire database atomic reset
      onClearEntireDatabase();
      if (selectedClearOptions.cloudRegistry) {
        clearCloudRegistry();
      }
      if (selectedClearOptions.historyLogs) {
        clearAllStudyReviewHistory();
      }
      if (selectedClearOptions.activeChanges) {
        clearChapterModifications();
        clearPermanentChapterChangeLogs();
      }
    } else {
      // Fallback query execution order: dependent tables first, then sentences table
      if (selectedClearOptions.activeChanges) {
        clearChapterModifications();
        clearPermanentChapterChangeLogs();
      }
      if (selectedClearOptions.historyLogs) {
        clearAllStudyReviewHistory();
      }
      if (selectedClearOptions.cloudRegistry) {
        clearCloudRegistry();
      }
      if (selectedClearOptions.translationCache) {
        executeTranslationCacheWipeAndReload();
        return;
      }
      if (selectedClearOptions.compounds) {
        if (selectedClearOptions.sentences) {
          // Purging sentences alongside compounds: clear compound entries without resegmenting sentences!
          clearAllCustomCompoundEntries();
        } else if (onClearCompoundDictionary) {
          onClearCompoundDictionary();
        } else {
          clearAllCustomCompoundEntries();
        }
      }
      if (selectedClearOptions.vocabulary && onClearVocabulary) {
        onClearVocabulary();
      }
      if (selectedClearOptions.audioSync && !selectedClearOptions.sentences) {
        try {
          const docStr = localStorage.getItem("mandarin_last_uploaded_doc");
          if (docStr) {
            const doc = JSON.parse(docStr);
            if (doc && Array.isArray(doc.sentences)) {
              doc.sentences = doc.sentences.map((s: any) => {
                const { audioStartTime, ...rest } = s;
                return rest;
              });
              doc.mp3Url = undefined;
              localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(doc));
            }
          }
          const sentsStr = localStorage.getItem("mandarin_sentences");
          if (sentsStr) {
            const sents = JSON.parse(sentsStr);
            if (Array.isArray(sents)) {
              const updated = sents.map((s: any) => {
                const { audioStartTime, ...rest } = s;
                return rest;
              });
              localStorage.setItem("mandarin_sentences", JSON.stringify(updated));
            }
          }
        } catch (e) {
          console.error("Failed to clear audio sync in localStorage fallback", e);
        }
      }
      if (selectedClearOptions.sentences) {
        try {
          localStorage.removeItem("mandarin_last_uploaded_doc");
          localStorage.removeItem("mandarin_starred_sentences");
          localStorage.removeItem("mandarin_tagged_sentence_ids");
          localStorage.removeItem("mandarin_last_played_idx");
          localStorage.removeItem("mandarin_last_sentence_update");
          localStorage.removeItem("mandarin_sentences");
          localStorage.removeItem("sentences");
          localStorage.setItem("mandarin_sentences", JSON.stringify([]));
          localStorage.setItem("sentences", JSON.stringify([]));
          sessionStorage.removeItem("mandarin_sentences");
          sessionStorage.removeItem("sentences");
          sessionStorage.setItem("sentences", JSON.stringify([]));
          localStorage.setItem("mandarin_doc_cleared", "true");
        } catch (e) {
          console.error("Failed to delete records from sentences table in localStorage", e);
        }

        // Purge any IndexedDB 'sentences' store
        if (typeof window !== "undefined" && window.indexedDB) {
          try {
            ["mandarin", "mandarin_flow", "mandarin_db", "sentences", "app_db", "MandarinFlow", "db"].forEach((dbName) => {
              try {
                const req = window.indexedDB.open(dbName);
                req.onsuccess = () => {
                  const db = req.result;
                  ["sentences", "mandarin_sentences"].forEach((storeName) => {
                    if (db.objectStoreNames && db.objectStoreNames.contains(storeName)) {
                      try {
                        const tx = db.transaction(storeName, "readwrite");
                        tx.objectStore(storeName).clear();
                      } catch {}
                    }
                  });
                };
              } catch {}
            });
          } catch {}
        }

        // Clean up individual sentence position pointers
        try {
          Object.keys(localStorage).forEach((key) => {
            if (key.startsWith("mandarin_last_sentence_") || key.startsWith("mandarin_sentence_")) {
              localStorage.removeItem(key);
            }
          });
        } catch {}

        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("mandarin_sentence_updated"));
          window.dispatchEvent(new CustomEvent("storage"));
        }

        try {
          fetch("/api/sentences", { method: "DELETE" }).catch(() => {});
          fetch("/api/sentences/clear", { method: "POST" }).catch(() => {});
        } catch {}

        if (onClearAll) {
          onClearAll();
        }
      }
    }

    setSelectedClearOptions({
      sentences: false,
      vocabulary: false,
      compounds: false,
      translationCache: false,
      cloudRegistry: false,
      historyLogs: false,
      audioSync: false,
      activeChanges: false,
    });
    refreshCounts();
    setShowDeleteConfirmationPrompt(false);
    setShowClearConfirmModal(false);
  };

  const handleExitDialog = () => {
    setShowDeleteConfirmationPrompt(false);
    setShowClearConfirmModal(false);
  };

  return (
    <header
      ref={navbarRef}
      id="app-navbar"
      className={`sticky top-0 ${isOptionsOpen ? "z-50" : "z-40"} bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3 sm:px-4 py-2.5 sm:py-3`}
    >
      {/* 50% opacity dimming backdrop when Options dropdown is open on Main Screen */}
      {isOptionsOpen && (
        <div
          id="options-menu-backdrop"
          data-testid="options-menu-backdrop"
          className="fixed inset-0 bg-black/50 z-40 transition-opacity duration-150 animate-in fade-in cursor-pointer"
          onClick={() => setIsOptionsOpen(false)}
          aria-hidden="true"
        />
      )}

      <div className="max-w-7xl mx-auto flex items-center justify-between gap-2 sm:gap-4">
        {/* Brand & Active Doc info */}
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 sm:flex-initial">
          <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br from-red-500 via-rose-500 to-amber-500 flex items-center justify-center text-white shadow-md shadow-rose-500/20 shrink-0">
            <Languages className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <h1 className="font-bold text-base sm:text-lg text-slate-900 dark:text-white leading-tight truncate">
                华语声浪 <span className="text-[11px] sm:text-xs font-semibold px-1.5 sm:px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">MandarinFlow</span>
              </h1>
              {isFocusMode && (
                <span className="hidden xs:inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-bold px-1.5 sm:px-2 py-0.5 rounded-full bg-rose-500 text-white shadow-xs animate-pulse shrink-0">
                  <Focus className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                  <span>Focus</span>
                </span>
              )}
            </div>
            <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 font-medium truncate max-w-[140px] xs:max-w-[200px] sm:max-w-[280px]">
              {documentTitle || "Read-Aloud & Pronunciation Coach"}
            </p>
          </div>
        </div>

        {/* Far-Right Controls Container (Options Dropdown) */}
        <div className="flex items-center gap-2 shrink-0 ml-auto justify-end">
          {!isFocusMode && documentTitle && documentTitle !== "Mandarin Reader" && documentTitle !== "Read-Aloud & Pronunciation Coach" && (
            <div
              id="badge-active-lesson-top"
              className="hidden lg:flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/70 text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-800 shadow-2xs truncate max-w-[240px]"
              title={`Active Lesson: ${documentTitle}`}
            >
              <BookOpen className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
              <span className="truncate">{documentTitle}</span>
            </div>
          )}
          {!isFocusMode && hskLevel && (
            <span className="hidden md:inline-flex text-xs font-semibold px-2.5 py-1 rounded-md bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
              {hskLevel}
            </span>
          )}

          {/* Options Dropdown Menu Button */}
          <div
            className={`relative shrink-0 p-0.5 sm:p-1 ${isOptionsOpen ? "z-50" : ""}`}
            style={{ flexShrink: 0 }}
            ref={optionsRef}
          >
            <button
              id="btn-options-menu-toggle"
              type="button"
              onClick={() => setIsOptionsOpen((prev) => !prev)}
              aria-expanded={isOptionsOpen}
              aria-haspopup="true"
              className={`relative z-50 flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all shadow-xs cursor-pointer select-none whitespace-nowrap shrink-0 ${
                isOptionsOpen
                  ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 ring-2 ring-rose-500/40"
                  : isFocusMode
                  ? "bg-rose-50 dark:bg-rose-950/70 hover:bg-rose-100 dark:hover:bg-rose-900/80 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800"
                  : "bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700"
              }`}
              title="Options & Features Menu"
            >
              <Menu className="w-3.5 h-3.5 text-rose-500 shrink-0" />
              <span className="whitespace-nowrap shrink-0">Options</span>
              {isFocusMode && (
                <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse shrink-0" />
              )}
              <ChevronDown
                className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform duration-200 ${
                  isOptionsOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {/* Dropdown Menu Content */}
            {isOptionsOpen && (
              <div className="absolute right-0 top-full mt-1.5 w-64 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl py-1.5 z-50 max-h-[calc(100vh-80px)] overflow-y-auto animate-in fade-in duration-100">
                <div className="px-3 py-1.5 border-b border-slate-100 dark:border-slate-800/80">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Application Options
                  </p>
                </div>

                <div className="p-1 space-y-0.5">
                  {/* Show All Translations Toggle Item */}
                  {onToggleShowAllTranslations && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsOptionsOpen(false);
                        onToggleShowAllTranslations();
                      }}
                      className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-semibold transition-colors cursor-pointer ${
                        showAllTranslations
                          ? "bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/60"
                          : "text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                      }`}
                      title={
                        showAllTranslations
                          ? "English translations are shown for all sentences. Click to hide all."
                          : "Click to show English translations for all sentences."
                      }
                    >
                      <div className="flex items-center gap-2.5">
                        {showAllTranslations ? (
                          <Eye className="w-4 h-4 text-sky-500 shrink-0" />
                        ) : (
                          <EyeOff className="w-4 h-4 text-slate-400 shrink-0" />
                        )}
                        <div>
                          <div className="font-bold">Show All Translations</div>
                          <div className="text-[10px] text-slate-400 font-normal">
                            {showAllTranslations
                              ? "Translations visible for all sentences"
                              : "English sentence translations hidden"}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <div
                          className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                            showAllTranslations
                              ? "bg-sky-600 dark:bg-sky-500"
                              : "bg-slate-300 dark:bg-slate-700"
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                              showAllTranslations ? "translate-x-4.5" : "translate-x-0.5"
                            }`}
                          />
                        </div>
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                            showAllTranslations
                              ? "bg-sky-100 dark:bg-sky-900 text-sky-700 dark:text-sky-300"
                              : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
                          }`}
                        >
                          {showAllTranslations ? "ON" : "OFF"}
                        </span>
                      </div>
                    </button>
                  )}

                  {/* Audio Synchronize Setting (Available when MP3 is present) */}
                  {hasMp3 && onOpenAudioSync && (
                    <button
                      id="btn-options-audio-sync"
                      data-testid="btn-options-audio-sync"
                      type="button"
                      onClick={() => {
                        setIsOptionsOpen(false);
                        onOpenAudioSync();
                      }}
                      className="w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors cursor-pointer"
                      title="Audio Synchronize: Assign timestamps to sync lockstep with MP3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Clock className="w-4 h-4 text-indigo-500 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-bold truncate">Audio Synchronize</div>
                          <div className="text-[10px] text-slate-400 font-normal truncate">
                            Assign sentence timestamps to MP3
                          </div>
                        </div>
                      </div>
                    </button>
                  )}

                  {/* 3. Upload Text / Excel Item */}
                  <button
                    id="btn-options-upload-txt"
                    data-testid="btn-options-upload-txt"
                    type="button"
                    onClick={() => {
                      setIsOptionsOpen(false);
                      onOpenUpload();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <Upload className="w-4 h-4 text-emerald-500 shrink-0" />
                    <div>
                      <div className="font-bold">Upload Text / Excel</div>
                      <div className="text-[10px] text-slate-400 font-normal">
                        Import Excel (.xlsx, .xls) or .TXT
                      </div>
                    </div>
                  </button>

                  {/* 4. Sync & Backup Item */}
                  {onOpenSync && (
                    <button
                      id="btn-options-sync-backup"
                      data-testid="btn-options-sync-backup"
                      type="button"
                      onClick={() => {
                        setIsOptionsOpen(false);
                        onOpenSync();
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      <ArrowRightLeft className="w-4 h-4 text-indigo-500 shrink-0" />
                      <div>
                        <div className="font-bold">Sync & Backup</div>
                        <div className="text-[10px] text-slate-400 font-normal">
                          Transfer data across Mobile & PC
                        </div>
                      </div>
                    </button>
                  )}

                  {/* 5. Save Vocabulary Item (placed directly above Compound Dictionary) */}
                  <button
                    id="btn-save-vocab-options"
                    data-testid="btn-save-vocab-options"
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsOptionsOpen(false);
                      if (onOpenVocab) {
                        onOpenVocab();
                      }
                    }}
                    className="w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-amber-50 dark:hover:bg-amber-950/40 hover:text-amber-700 dark:hover:text-amber-300 transition-colors cursor-pointer"
                    title="Saved vocabulary notebook & word list"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <History className="w-4 h-4 text-amber-500 shrink-0" />
                      <div className="min-w-0">
                        <div className="font-bold truncate">Save Vocabulary</div>
                        <div className="text-[10px] text-slate-400 font-normal truncate">
                          Saved word list & dictionary notebook
                        </div>
                      </div>
                    </div>
                    <span
                      id="badge-saved-vocab-count"
                      className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-700 shrink-0"
                    >
                      {savedWordsCount}
                    </span>
                  </button>

                  {/* 6. Custom Compound Word Dictionary Item */}
                  {onOpenCompoundDict && (
                    <button
                      id="btn-custom-compound-dict"
                      type="button"
                      onClick={() => {
                        setIsOptionsOpen(false);
                        onOpenCompoundDict();
                      }}
                      className="w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors cursor-pointer"
                      title="Manage custom compound words, pinyin corrections, and segmentation rules"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <BookMarked className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-bold truncate">Compound Dictionary</div>
                          <div className="text-[10px] text-slate-400 font-normal truncate">
                            Manage custom word mappings
                          </div>
                        </div>
                      </div>
                      <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-700 shrink-0">
                        {customCompoundCount}
                      </span>
                    </button>
                  )}

                  {/* 6.3. Rule Based Overrides Item with Dynamic Counter Badge */}
                  <button
                    id="btn-options-rule-based-dict"
                    data-testid="btn-options-rule-based-dict"
                    type="button"
                    onClick={() => {
                      setIsOptionsOpen(false);
                      if (onOpenRuleBasedModal) {
                        onOpenRuleBasedModal();
                      } else {
                        window.dispatchEvent(
                          new CustomEvent("mandarin_open_rule_based_modal")
                        );
                      }
                    }}
                    className="w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-amber-50 dark:hover:bg-amber-950/40 hover:text-amber-700 dark:hover:text-amber-300 transition-colors cursor-pointer group"
                    title="Rule Based Overrides: Manage global Hanzi Pinyin and English rules"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileCode className="w-4 h-4 text-amber-500 shrink-0 group-hover:scale-110 transition-transform" />
                      <div className="min-w-0">
                        <div className="font-bold truncate">Rule Based Overrides</div>
                        <div className="text-[10px] text-slate-400 font-normal truncate">
                          {displayRuleBasedCount > 0
                            ? `${displayRuleBasedCount} active rule${displayRuleBasedCount > 1 ? "s" : ""} • Custom mappings`
                            : "Custom Pinyin & English dictionary mappings"}
                        </div>
                      </div>
                    </div>
                    <span
                      id="badge-rule-based-overrides-count"
                      data-testid="badge-rule-based-overrides-count"
                      className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-700 shrink-0"
                    >
                      {displayRuleBasedCount}
                    </span>
                  </button>

                  {/* 6.5. Practice Mode Item (Cloze Test) */}
                  {onOpenPracticeMode && (
                    <button
                      id="btn-options-practice-mode"
                      data-testid="btn-options-practice-mode"
                      type="button"
                      onClick={() => {
                        setIsOptionsOpen(false);
                        onOpenPracticeMode();
                      }}
                      className="w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-violet-50 dark:hover:bg-violet-950/40 hover:text-violet-700 dark:hover:text-violet-300 transition-colors cursor-pointer"
                      title="Practice Mode: Fill-in-the-Blank Cloze test on starred sentences"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <GraduationCap className="w-4 h-4 text-violet-500 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-bold truncate">Practice Mode</div>
                          <div className="text-[10px] text-slate-400 font-normal truncate">
                            Fill-in-the-blank cloze test
                          </div>
                        </div>
                      </div>
                    </button>
                  )}

                  {/* 6.8. Rearrange Cards Item (Opens dedicated drag-and-drop reordering screen) */}
                  {onOpenRearrangeCards && (
                    <button
                      id="btn-options-rearrange-cards"
                      data-testid="btn-options-rearrange-cards"
                      type="button"
                      onClick={() => {
                        setIsOptionsOpen(false);
                        onOpenRearrangeCards();
                      }}
                      className="w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-700 dark:hover:text-rose-300 transition-colors cursor-pointer"
                      title="Rearrange Cards: Drag-and-drop sequence management in compact mode"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <ArrowUpDown className="w-4 h-4 text-rose-500 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-bold truncate">Rearrange Cards</div>
                          <div className="text-[10px] text-slate-400 font-normal truncate">
                            Drag-and-drop sequence management
                          </div>
                        </div>
                      </div>
                    </button>
                  )}

                  {/* 7. Cloud Lesson Import Item (Positioned directly above Clear All) */}
                  {onOpenCloudImport && (
                    <button
                      id="btn-cloud-lesson-import"
                      data-testid="btn-cloud-lesson-import"
                      type="button"
                      onClick={() => {
                        setIsOptionsOpen(false);
                        onOpenCloudImport();
                      }}
                      className="w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-sky-50 dark:hover:bg-sky-950/40 hover:text-sky-700 dark:hover:text-sky-300 transition-colors cursor-pointer"
                      title="Import remote .json full-backup lesson from Google Drive, Dropbox, or Cloud URL"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <CloudDownload className="w-4 h-4 text-sky-500 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-bold truncate">Cloud Lesson Import</div>
                          <div className="text-[10px] text-slate-400 font-normal truncate">
                            Fetch & load .json from Google Drive or Dropbox
                          </div>
                        </div>
                      </div>
                      <span
                        id="badge-cloud-registry-count"
                        data-testid="badge-cloud-registry-count"
                        className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full bg-sky-100 dark:bg-sky-900/60 text-sky-500 border border-sky-200 dark:border-sky-700 shrink-0"
                        title={`${cloudRegistryCount} lesson${cloudRegistryCount === 1 ? "" : "s"} in Cloud Lesson Registry`}
                      >
                        {cloudRegistryCount}
                      </span>
                    </button>
                  )}

                  {/* 8. Clear All Item */}
                  {(onClearAll || onClearEntireDatabase) && (
                    <button
                      id="btn-options-clear-all"
                      type="button"
                      onClick={() => {
                        setIsOptionsOpen(false);
                        refreshCounts();
                        setSelectedClearOptions({
                          sentences: false,
                          vocabulary: false,
                          compounds: false,
                          translationCache: false,
                          cloudRegistry: false,
                          historyLogs: false,
                          audioSync: false,
                          activeChanges: false,
                        });
                        setShowClearConfirmModal(true);
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                      title="Clear sentences, vocabulary, dictionary, or entire database"
                    >
                      <Trash2 className="w-4 h-4 text-slate-500 shrink-0" />
                      <div>
                        <div className="font-bold">Clear all</div>
                        <div className="text-[10px] text-slate-400 font-normal">
                          Reset sentences, vocabulary, or database
                        </div>
                      </div>
                    </button>
                  )}

                  {/* 9. Active Changes Item (Positioned directly below Clear all) */}
                  <button
                    id="btn-options-active-changes"
                    data-testid="btn-options-active-changes"
                    type="button"
                    onClick={() => {
                      setIsOptionsOpen(false);
                      if (onOpenActiveChanges) {
                        onOpenActiveChanges();
                      } else {
                        window.dispatchEvent(
                          new CustomEvent(OPEN_CHAPTER_MODS_DETAIL_EVENT)
                        );
                      }
                    }}
                    className="w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-amber-50 dark:hover:bg-amber-950/40 hover:text-amber-900 dark:hover:text-amber-200 transition-colors cursor-pointer group"
                    title="Active Changes: Open detailed breakdown and export of chapter updates"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Layers className="w-4 h-4 text-amber-500 shrink-0 group-hover:scale-110 transition-transform" />
                      <div className="min-w-0">
                        <div className="font-bold truncate">Active Changes</div>
                        <div className="text-[10px] text-slate-400 font-normal truncate">
                          {activeChangesCount > 0
                            ? `${activeChangesCount} active change${activeChangesCount > 1 ? "s" : ""} • Detailed breakdown`
                            : "Detailed chapter updates log & export"}
                        </div>
                      </div>
                    </div>
                    <span
                      id="badge-active-changes-count"
                      data-testid="badge-active-changes-count"
                      className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-700 shrink-0"
                    >
                      {activeChangesCount}
                    </span>
                  </button>

                  {/* 8. Audio, Pinyin & Voice Settings */}
                  <button
                    id="btn-options-preferences"
                    data-testid="btn-options-preferences"
                    type="button"
                    onClick={() => {
                      setIsOptionsOpen(false);
                      onOpenSettings();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <Settings className="w-4 h-4 text-slate-500 shrink-0" />
                    <div>
                      <div className="font-bold">Preferences & Settings</div>
                      <div className="text-[10px] text-slate-400 font-normal">
                        Theme, pinyin font size, tones, voice & speed
                      </div>
                    </div>
                  </button>

                  {/* 10. About & System Metadata */}
                  {onOpenAbout && (
                    <button
                      id="btn-about-system-metadata"
                      data-testid="btn-about-system-metadata"
                      type="button"
                      onClick={() => {
                        setIsOptionsOpen(false);
                        onOpenAbout();
                      }}
                      className="w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-700 dark:hover:text-rose-300 transition-colors cursor-pointer"
                      title="View App version, live corpus stats, device info & history"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Info className="w-4 h-4 text-rose-500 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-bold truncate">About</div>
                          <div className="text-[10px] text-slate-400 font-normal truncate">
                            App version, history & system stats
                          </div>
                        </div>
                      </div>
                      <span
                        id="badge-about-sentence-count"
                        data-testid="badge-about-sentence-count"
                        className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full bg-rose-100 dark:bg-rose-900/60 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-700 shrink-0"
                      >
                        {sentenceCount}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Multiple-Choice Clear & Reset Confirmation Modal (Rendered in Portal at document.body with high z-index) */}
      {showClearConfirmModal &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            id="modal-clear-all-confirmation"
            className="fixed inset-0 z-[100] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-200"
            onClick={(e) => {
              // Click outside modal content exits dialog
              if (e.target === e.currentTarget) {
                handleExitDialog();
              }
            }}
          >
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-6 max-w-lg w-full border border-slate-200 dark:border-slate-800 shadow-2xl my-auto max-h-[92vh] flex flex-col min-h-0 animate-in zoom-in-95 duration-200 relative z-[101]">
              {/* Modal Header */}
              <div className="flex items-start justify-between gap-3 shrink-0 pb-3.5 border-b border-slate-100 dark:border-slate-800/80">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center justify-center shrink-0">
                    <Trash2 className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                      Clear Data (Multiple Choice)
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Check the items you want to delete, then confirm
                    </p>
                  </div>
                </div>

                {/* Quick Select All / Deselect All */}
                <button
                  id="btn-clear-select-all"
                  data-testid="btn-clear-select-all"
                  type="button"
                  onClick={handleToggleSelectAll}
                  className="shrink-0 text-[11px] font-bold px-2.5 py-1 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition-all cursor-pointer"
                >
                  {isAllSelected ? "Deselect All" : "Select All"}
                </button>
              </div>

              {/* Scrollable Multiple Choice Items List */}
              <div className="space-y-2 pt-3 overflow-y-auto min-h-0 pr-0.5">
                {/* 1. Sentences & Current Document */}
                <div
                  id="opt-clear-sentences"
                  data-testid="opt-clear-sentences"
                  onClick={() => toggleOption("sentences")}
                  className="w-full group p-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all cursor-pointer flex items-center gap-3 select-none"
                >
                  <div className="shrink-0 text-slate-600 dark:text-slate-300">
                    {selectedClearOptions.sentences ? (
                      <CheckSquare className="w-5 h-5 text-slate-900 dark:text-slate-100" />
                    ) : (
                      <Square className="w-5 h-5 text-slate-400 dark:text-slate-500" />
                    )}
                  </div>
                  <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center justify-between">
                      <span>Clear Sentences & Text</span>
                      {hasDocument && (
                        <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                          Active document
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5">
                      Removes active document, reader sentences & starred items
                    </p>
                  </div>
                </div>

                {/* 2. Saved Vocabulary */}
                <div
                  id="opt-clear-saved-vocabulary"
                  onClick={() => toggleOption("vocabulary")}
                  className="w-full group p-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all cursor-pointer flex items-center gap-3 select-none"
                >
                  <div className="shrink-0 text-slate-600 dark:text-slate-300">
                    {selectedClearOptions.vocabulary ? (
                      <CheckSquare className="w-5 h-5 text-slate-900 dark:text-slate-100" />
                    ) : (
                      <Square className="w-5 h-5 text-slate-400 dark:text-slate-500" />
                    )}
                  </div>
                  <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                    <BookmarkCheck className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center justify-between">
                      <span>Clear Saved Vocabulary</span>
                      {savedWordsCount > 0 && (
                        <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                          {savedWordsCount} items
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5">
                      Erases all saved words & notes from your vocabulary notebook
                    </p>
                  </div>
                </div>

                {/* 3. Compound Dictionary */}
                <div
                  id="opt-clear-compound-dictionary"
                  onClick={() => toggleOption("compounds")}
                  className={`w-full group p-3 rounded-2xl border transition-all cursor-pointer flex items-center gap-3 select-none ${
                    selectedClearOptions.compounds
                      ? "border-rose-400 dark:border-rose-700 bg-rose-50/80 dark:bg-rose-950/40 text-rose-950 dark:text-rose-100 shadow-xs ring-1 ring-rose-400/40"
                      : "border-rose-200/90 dark:border-rose-900/60 bg-rose-50/30 dark:bg-rose-950/20 hover:bg-rose-50/60 dark:hover:bg-rose-950/30 text-rose-900 dark:text-rose-200"
                  }`}
                >
                  <div className="shrink-0 text-rose-600 dark:text-rose-400">
                    {selectedClearOptions.compounds ? (
                      <CheckSquare className="w-5 h-5 text-rose-600 dark:text-rose-400" />
                    ) : (
                      <Square className="w-5 h-5 text-rose-400/80 dark:text-rose-500/80" />
                    )}
                  </div>
                  <div className="w-8 h-8 rounded-xl bg-rose-100 dark:bg-rose-900/50 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                    <BookMarked className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-rose-900 dark:text-rose-200 flex items-center justify-between">
                      <span>Clear Compound Dictionary</span>
                      {customCompoundCount > 0 && (
                        <span className="text-[10px] font-medium text-rose-700 dark:text-rose-300">
                          {customCompoundCount} entries
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-rose-700/80 dark:text-rose-300/80 leading-tight mt-0.5">
                      Erases custom compound definitions & re-segments text
                    </p>
                  </div>
                </div>

                {/* 4. Translation Cache */}
                <div
                  id="opt-clear-translation-cache"
                  data-testid="opt-clear-translation-cache"
                  onClick={handleSelectTranslationCacheOption}
                  className={`w-full group p-3.5 rounded-2xl border-2 transition-all cursor-pointer flex items-center gap-3 select-none ${
                    selectedClearOptions.translationCache
                      ? "border-red-600 dark:border-red-500 bg-red-600 text-white shadow-lg shadow-red-600/35 ring-2 ring-red-400"
                      : "border-red-500 dark:border-red-500 bg-red-600 hover:bg-red-700 active:bg-red-800 text-white shadow-md shadow-red-600/25"
                  }`}
                >
                  <div className="shrink-0 text-white">
                    {selectedClearOptions.translationCache ? (
                      <CheckSquare className="w-5 h-5 text-white" />
                    ) : (
                      <Square className="w-5 h-5 text-red-200 group-hover:text-white" />
                    )}
                  </div>
                  <div className="w-8 h-8 rounded-xl bg-white/20 text-white flex items-center justify-center shrink-0 shadow-xs">
                    <Database className="w-4 h-4 text-white" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-white flex items-center gap-1.5 flex-wrap">
                      <span>Clear Translation Cache</span>
                      <span className="text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-white text-red-700 shadow-xs tracking-wide">
                        Wipe & Reload
                      </span>
                    </div>
                    <p className="text-[11px] text-red-100 leading-tight mt-0.5">
                      Explicitly wipes all sentences, text datasets & translation caches (preserves only Cloud Lesson Registry) & reloads app
                    </p>
                  </div>
                </div>

                {/* 5. Cloud Lesson Registry */}
                <div
                  id="opt-clear-cloud-registry"
                  onClick={() => toggleOption("cloudRegistry")}
                  className={`w-full group p-3 rounded-2xl border transition-all cursor-pointer flex items-center gap-3 select-none ${
                    selectedClearOptions.cloudRegistry
                      ? "border-rose-400 dark:border-rose-700 bg-rose-50/80 dark:bg-rose-950/40 text-rose-950 dark:text-rose-100 shadow-xs ring-1 ring-rose-400/40"
                      : "border-rose-200/90 dark:border-rose-900/60 bg-rose-50/30 dark:bg-rose-950/20 hover:bg-rose-50/60 dark:hover:bg-rose-950/30 text-rose-900 dark:text-rose-200"
                  }`}
                >
                  <div className="shrink-0 text-rose-600 dark:text-rose-400">
                    {selectedClearOptions.cloudRegistry ? (
                      <CheckSquare className="w-5 h-5 text-rose-600 dark:text-rose-400" />
                    ) : (
                      <Square className="w-5 h-5 text-rose-400/80 dark:text-rose-500/80" />
                    )}
                  </div>
                  <div className="w-8 h-8 rounded-xl bg-rose-100 dark:bg-rose-900/50 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                    <CloudDownload className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-rose-900 dark:text-rose-200 flex items-center justify-between">
                      <span>Cloud Lesson Registry</span>
                      {cloudRegistryCount > 0 && (
                        <span className="text-[10px] font-medium text-rose-700 dark:text-rose-300">
                          {cloudRegistryCount} {cloudRegistryCount === 1 ? "lesson" : "lessons"}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-rose-700/80 dark:text-rose-300/80 leading-tight mt-0.5">
                      Purges saved cloud lesson links, remote registry entries & imported lesson queue
                    </p>
                  </div>
                </div>

                {/* 6. History Logs */}
                <div
                  id="opt-clear-history-logs"
                  onClick={() => toggleOption("historyLogs")}
                  className="w-full group p-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all cursor-pointer flex items-center gap-3 select-none"
                >
                  <div className="shrink-0 text-slate-600 dark:text-slate-300">
                    {selectedClearOptions.historyLogs ? (
                      <CheckSquare className="w-5 h-5 text-slate-900 dark:text-slate-100" />
                    ) : (
                      <Square className="w-5 h-5 text-slate-400 dark:text-slate-500" />
                    )}
                  </div>
                  <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                    <History className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center justify-between">
                      <span>History Logs</span>
                      {historyCount > 0 && (
                        <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                          {historyCount} {historyCount === 1 ? "record" : "records"}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5">
                      Purges study review history, audit logs & system activity telemetry
                    </p>
                  </div>
                </div>

                {/* 7. Audio Synchronize */}
                <div
                  id="opt-clear-audio-sync"
                  data-testid="opt-clear-audio-sync"
                  onClick={() => toggleOption("audioSync")}
                  className="w-full group p-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all cursor-pointer flex items-center gap-3 select-none"
                >
                  <div className="shrink-0 text-slate-600 dark:text-slate-300">
                    {selectedClearOptions.audioSync ? (
                      <CheckSquare className="w-5 h-5 text-slate-900 dark:text-slate-100" />
                    ) : (
                      <Square className="w-5 h-5 text-slate-400 dark:text-slate-500" />
                    )}
                  </div>
                  <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                    <Music className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center justify-between">
                      <span>Audio Synchronize</span>
                      {(audioTimestampCount > 0 || hasMp3) && (
                        <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                          {audioTimestampCount > 0
                            ? `${audioTimestampCount} ${audioTimestampCount === 1 ? "timestamp" : "timestamps"}`
                            : "Audio file linked"}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5">
                      Deletes saved audio timing files, MP3 links & sentence timestamp alignments
                    </p>
                  </div>
                </div>

                {/* 8. Active Changes */}
                <div
                  id="opt-clear-active-changes"
                  data-testid="opt-clear-active-changes"
                  onClick={() => toggleOption("activeChanges")}
                  className="w-full group p-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all cursor-pointer flex items-center gap-3 select-none"
                >
                  <div className="shrink-0 text-slate-600 dark:text-slate-300">
                    {selectedClearOptions.activeChanges ? (
                      <CheckSquare className="w-5 h-5 text-slate-900 dark:text-slate-100" />
                    ) : (
                      <Square className="w-5 h-5 text-slate-400 dark:text-slate-500" />
                    )}
                  </div>
                  <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                    <Layers className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center justify-between">
                      <span>Active Changes</span>
                      {(activeChangesCount > 0 || permanentLogsCount > 0) && (
                        <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                          {activeChangesCount > 0
                            ? `${activeChangesCount} ${activeChangesCount === 1 ? "active change" : "active changes"}`
                            : `${permanentLogsCount} ${permanentLogsCount === 1 ? "log entry" : "log entries"}`}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5">
                      Wipes active chapter modification logs, banner changes & saved edit records
                    </p>
                  </div>
                </div>

                {/* Full Reset Alert Indicator */}
                {isAllSelected && (
                  <div className="p-2.5 rounded-2xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 flex items-center gap-2 mt-1">
                    <AlertTriangle className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                    <span className="font-medium">
                      All data categories selected: Sentences, vocabulary notebook, custom compounds, cache, cloud registry, history logs, audio synchronize & active changes.
                    </span>
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-2 pt-4 mt-2 border-t border-slate-100 dark:border-slate-800/80 shrink-0">
                <button
                  id="btn-clear-exit"
                  type="button"
                  onClick={handleExitDialog}
                  className="flex-1 py-2.5 px-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-center transition-all cursor-pointer text-slate-600 dark:text-slate-300 font-bold text-xs flex items-center justify-center gap-1.5"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Exit</span>
                </button>

                <button
                  id="btn-execute-clear-selection"
                  data-testid="btn-execute-clear-selection"
                  type="button"
                  disabled={selectedCount === 0}
                  onClick={handlePromptClearSelection}
                  className={`flex-[1.5] py-2.5 px-3 rounded-2xl border text-center font-bold text-xs flex items-center justify-center gap-2 transition-all ${
                    selectedCount === 0
                      ? "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-400 dark:text-slate-500 cursor-not-allowed opacity-60"
                      : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer active:scale-98"
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                  <span>
                    {selectedCount === 0
                      ? "Select Items to Clear"
                      : isAllSelected
                      ? "Clear Selection (All 8)..."
                      : `Clear Selection (${selectedCount})...`}
                  </span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Confirmation Warning Modal for Clear Selection */}
      {showDeleteConfirmationPrompt &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            id="modal-confirm-deletion-warning"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-deletion-title"
            aria-describedby="confirm-deletion-desc"
            className="fixed inset-0 z-[120] bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setShowDeleteConfirmationPrompt(false);
              }
            }}
          >
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-6 max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4 animate-in zoom-in-95 duration-150">
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-2xl bg-rose-100 dark:bg-rose-950/80 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 id="confirm-deletion-title" className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Confirm Permanent Deletion
                  </h3>
                  <p id="confirm-deletion-desc" className="text-xs text-rose-600 dark:text-rose-400 font-semibold mt-1 leading-relaxed">
                    Warning: This action is permanent and cannot be undone. All selected data will be irreversibly deleted.
                  </p>
                </div>
              </div>

              {/* Selected Categories Summary */}
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Selected Categories ({selectedCount}):
                  </span>
                  {isAllSelected && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-950/80 dark:text-rose-300">
                      Entire Database
                    </span>
                  )}
                </div>

                <div className="space-y-1.5 text-slate-700 dark:text-slate-300 font-medium divide-y divide-slate-100 dark:divide-slate-800/60">
                  {selectedClearOptions.sentences && (
                    <div className="flex items-start gap-2.5 pt-1.5 first:pt-0">
                      <FileText className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-slate-900 dark:text-slate-100 text-xs">
                          Sentences & Active Document
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Active document, parsed sentence segments & starred sentences
                        </div>
                      </div>
                    </div>
                  )}
                  {selectedClearOptions.vocabulary && (
                    <div className="flex items-start gap-2.5 pt-1.5 first:pt-0">
                      <BookmarkCheck className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-slate-900 dark:text-slate-100 text-xs">
                          Saved Vocabulary Notebook
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {savedWordsCount} saved words, pinyin annotations & personal notes
                        </div>
                      </div>
                    </div>
                  )}
                  {selectedClearOptions.compounds && (
                    <div className="flex items-start gap-2.5 pt-1.5 first:pt-0">
                      <BookMarked className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-slate-900 dark:text-slate-100 text-xs">
                          Custom Compound Dictionary
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {customCompoundCount} custom compound definitions & phrase segmentations
                        </div>
                      </div>
                    </div>
                  )}
                  {selectedClearOptions.translationCache && (
                    <div className="flex items-start gap-2.5 pt-1.5 first:pt-0">
                      <Database className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-slate-900 dark:text-slate-100 text-xs">
                          Translation Cache, Sentences & Text Datasets
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Explicitly wipes all sentences, text datasets, and translation caches (preserves only Cloud Lesson Registry)
                        </div>
                      </div>
                    </div>
                  )}
                  {selectedClearOptions.cloudRegistry && (
                    <div className="flex items-start gap-2.5 pt-1.5 first:pt-0">
                      <CloudDownload className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-slate-900 dark:text-slate-100 text-xs">
                          Cloud Lesson Registry
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {cloudRegistryCount} registered cloud lessons & remote import links
                        </div>
                      </div>
                    </div>
                  )}
                  {selectedClearOptions.historyLogs && (
                    <div className="flex items-start gap-2.5 pt-1.5 first:pt-0">
                      <History className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-slate-900 dark:text-slate-100 text-xs">
                          History & Audit Logs
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {historyCount} study review records & audit log entries
                        </div>
                      </div>
                    </div>
                  )}
                  {selectedClearOptions.audioSync && (
                    <div className="flex items-start gap-2.5 pt-1.5 first:pt-0">
                      <Music className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-slate-900 dark:text-slate-100 text-xs">
                          Audio Synchronize & Timestamps
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {audioTimestampCount > 0
                            ? `${audioTimestampCount} sentence audio timestamps and MP3 audio links`
                            : "Saved audio timing files, MP3 links & sentence timestamp alignments"}
                        </div>
                      </div>
                    </div>
                  )}
                  {selectedClearOptions.activeChanges && (
                    <div className="flex items-start gap-2.5 pt-1.5 first:pt-0">
                      <Layers className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-slate-900 dark:text-slate-100 text-xs">
                          Active Changes & Modification Logs
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {activeChangesCount + permanentLogsCount > 0
                            ? `${activeChangesCount} active modifications & ${permanentLogsCount} permanent change logs`
                            : "Active chapter session modifications & permanent audit logs"}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Action Buttons: [Cancel] vs [Confirm Clear] */}
              <div className="flex items-center gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  id="btn-cancel-clear-selection"
                  data-testid="btn-cancel-clear-selection"
                  type="button"
                  onClick={() => setShowDeleteConfirmationPrompt(false)}
                  className="flex-1 py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all cursor-pointer text-center"
                >
                  Cancel
                </button>
                <button
                  id="btn-confirm-clear-selection"
                  data-testid="btn-confirm-clear-selection"
                  type="button"
                  onClick={handleExecuteClearSelection}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white text-xs font-bold transition-all shadow-md shadow-rose-600/20 active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer text-center"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Confirm Clear</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Immediate Confirmation Warning Modal for Clear Translation Cache Wipe */}
      {showTranslationCacheConfirmPrompt &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            id="modal-confirm-translation-cache-wipe"
            data-testid="modal-confirm-translation-cache-wipe"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-cache-wipe-title"
            aria-describedby="confirm-cache-wipe-desc"
            className="fixed inset-0 z-[130] bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                handleCancelTranslationCachePrompt();
              }
            }}
          >
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-6 max-w-md w-full border-2 border-red-500 dark:border-red-600 shadow-2xl shadow-red-500/20 space-y-4 animate-in zoom-in-95 duration-150">
              <div className="flex items-start gap-3.5">
                <div className="w-11 h-11 rounded-2xl bg-red-600 text-white flex items-center justify-center shrink-0 shadow-md shadow-red-600/30">
                  <AlertTriangle className="w-6 h-6 text-white" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className="text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-red-600 text-white tracking-wide">
                      Immediate Action
                    </span>
                  </div>
                  <h3 id="confirm-cache-wipe-title" className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Confirm Translation Cache & Sentences Wipe
                  </h3>
                  <p id="confirm-cache-wipe-desc" className="text-xs text-red-600 dark:text-red-400 font-semibold mt-1 leading-relaxed">
                    Selecting this option will explicitly wipe out all sentences, active text datasets, and translation caches (preserving only the Cloud Lesson Registry), halt active audio buffers, and reload the application.
                  </p>
                </div>
              </div>

              {/* Action Breakdown */}
              <div className="rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 p-3.5 space-y-2 text-xs">
                <div className="font-bold text-red-900 dark:text-red-200 text-xs flex items-center gap-1.5">
                  <Database className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
                  <span>The following actions will execute immediately upon confirmation:</span>
                </div>
                <ul className="space-y-1.5 text-red-800 dark:text-red-300 text-[11px] list-disc list-inside">
                  <li><strong>Wipe Sentences & Text Datasets</strong>: Explicitly deletes active document, parsed sentence segments, and text data.</li>
                  <li><strong>Clear Translation Memory & Caches</strong>: Flushes translation cache to prevent memory saturation.</li>
                  <li><strong>Halt Active Audio Buffers</strong>: Immediately stops SpeechSynthesis and active audio instances.</li>
                  <li><strong>Purge IndexedDB Caches</strong>: Deletes cached lesson database records.</li>
                  <li><strong>Wipe Storage Preserving Registry</strong>: Clears storage to release browser storage quota while <strong>preserving only the Cloud Lesson Registry</strong>.</li>
                  <li><strong>Reload Application</strong>: Automatically reloads the web page to free all RAM.</li>
                </ul>
              </div>

              {/* Action Buttons: [Cancel] vs [Confirm Wipe & Reload] */}
              <div className="flex items-center gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  id="btn-cancel-translation-cache-wipe"
                  data-testid="btn-cancel-translation-cache-wipe"
                  type="button"
                  onClick={handleCancelTranslationCachePrompt}
                  className="flex-1 py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all cursor-pointer text-center"
                >
                  Cancel
                </button>
                <button
                  id="btn-confirm-translation-cache-wipe"
                  data-testid="btn-confirm-translation-cache-wipe"
                  type="button"
                  onClick={handleConfirmTranslationCachePrompt}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-red-600 hover:bg-red-700 active:bg-red-800 text-white text-xs font-bold transition-all shadow-md shadow-red-600/30 active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer text-center"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Confirm Wipe & Reload</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </header>
  );
};

