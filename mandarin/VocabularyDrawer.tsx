import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import {
  X,
  Plus,
  Bookmark,
  Trash2,
  Volume2,
  Copy,
  Search,
  ArrowUpDown,
  Languages,
  Loader2,
  Edit2,
  Check,
  Sparkles,
  AlertTriangle,
  Download,
  Upload,
  MoreVertical,
} from "lucide-react";
import { SavedWord, Sentence } from "../types";
import { ttsEngine } from "../utils/speechSynthesis";
import { translationService } from "../utils/translationService";
import { VocabularyImportModal } from "./VocabularyImportModal";
import { VocabularyExportModal } from "./VocabularyExportModal";
import { AddVocabularyModal } from "./AddVocabularyModal";

type SortOrder =
  | "pinyin-asc"
  | "word-asc"
  | "meaning-asc"
  | "date-asc"
  | "date-desc";

interface VocabularyDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  savedWords?: SavedWord[];
  onRemoveWord: (id: string) => void;
  onUpdateWord?: (word: SavedWord) => void;
  onAddWord?: (word: SavedWord) => void;
  onClearAllVocab?: () => void;
  onOpenSync?: () => void;
  documentSentences?: Sentence[];
  onFilterSentencesByVocab?: (vocabWord: string) => void;
  onImportVocabulary?: (
    words: SavedWord[],
    mode: "merge" | "overwrite",
    summary: { count: number; addedCount: number; updatedCount: number; fileName: string }
  ) => void;
  onExportVocabulary?: () => void;
}

export const VocabularyDrawer: React.FC<VocabularyDrawerProps> = ({
  isOpen,
  onClose,
  savedWords = [],
  onRemoveWord,
  onUpdateWord,
  onAddWord,
  onClearAllVocab,
  onImportVocabulary,
  onExportVocabulary,
}) => {
  const [searchTerm, setSearchTerm] = useState("");
  const [sortOrder, setSortOrder] = useState<SortOrder>("pinyin-asc");
  const [editingWordId, setEditingWordId] = useState<string | null>(null);
  const [editMeaningText, setEditMeaningText] = useState<string>("");
  const [deletingWordId, setDeletingWordId] = useState<string | null>(null);
  const [showClearAllConfirm, setShowClearAllConfirm] = useState(false);
  const [translatingMap, setTranslatingMap] = useState<Record<string, boolean>>({});
  const [isTranslatingAll, setIsTranslatingAll] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isAddWordModalOpen, setIsAddWordModalOpen] = useState(false);
  const [isOptionsMenuOpen, setIsOptionsMenuOpen] = useState(false);
  const [menuCoords, setMenuCoords] = useState<{ top: number; right: number }>({ top: 0, right: 0 });
  const [feedbackToast, setFeedbackToast] = useState<string | null>(null);
  const [speakingWordId, setSpeakingWordId] = useState<string | null>(null);
  const [copiedWordId, setCopiedWordId] = useState<string | null>(null);

  const handleCopySavedWord = (item: SavedWord, e: React.MouseEvent) => {
    e.stopPropagation();
    const wordText = item.word || (item as any).text || "";
    if (!wordText) return;
    try {
      navigator.clipboard.writeText(wordText);
      const key = item.id || wordText;
      setCopiedWordId(key);
      setTimeout(() => {
        setCopiedWordId((prev) => (prev === key ? null : prev));
      }, 2000);
    } catch (err) {
      console.warn("Failed to copy saved word to clipboard", err);
    }
  };
  const optionsMenuRef = useRef<HTMLDivElement>(null);
  const optionsPopoverRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Safely normalize savedWords input
  const safeSavedWords = useMemo<SavedWord[]>(() => {
    if (!Array.isArray(savedWords)) return [];
    return savedWords.filter((w): w is SavedWord => Boolean(w && typeof w === "object"));
  }, [savedWords]);

  // Compute portal coordinates anchored directly to options toggle button
  const updateMenuCoords = useCallback(() => {
    if (optionsMenuRef.current) {
      const rect = optionsMenuRef.current.getBoundingClientRect();
      setMenuCoords({
        top: rect.bottom + 8,
        right: Math.max(16, window.innerWidth - rect.right),
      });
    }
  }, []);

  // Sync menu coordinates on resize or drawer/window scroll while open
  useEffect(() => {
    if (!isOptionsMenuOpen) return;
    updateMenuCoords();

    const handleReposition = () => {
      updateMenuCoords();
    };

    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, true);
    return () => {
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
    };
  }, [isOptionsMenuOpen, updateMenuCoords]);

  // Close options menu on outside click (supporting DOM Portal mounting)
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        optionsMenuRef.current &&
        !optionsMenuRef.current.contains(target) &&
        (!optionsPopoverRef.current || !optionsPopoverRef.current.contains(target))
      ) {
        setIsOptionsMenuOpen(false);
      }
    };
    if (isOptionsMenuOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOptionsMenuOpen]);

  // Handle global Escape key safely
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (isOptionsMenuOpen) {
          setIsOptionsMenuOpen(false);
        } else if (showClearAllConfirm) {
          setShowClearAllConfirm(false);
        } else if (deletingWordId !== null) {
          setDeletingWordId(null);
        } else if (editingWordId !== null) {
          setEditingWordId(null);
        } else {
          onClose();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isOptionsMenuOpen, showClearAllConfirm, deletingWordId, editingWordId, onClose]);

  // Check if a word's translation is missing or generic placeholder
  const isMeaningGenericOrMissing = (word: SavedWord | null | undefined) => {
    if (!word) return true;
    const rawMeaning = word.englishTranslation || word.meaning;
    const meaning = typeof rawMeaning === "string" ? rawMeaning.trim() : String(rawMeaning || "").trim();
    return (
      !meaning ||
      meaning.toLowerCase() === "mandarin character" ||
      meaning.toLowerCase() === "mandarin word"
    );
  };

  // Quick translate a single word
  const handleTranslateSingleWord = async (item: SavedWord) => {
    if (!item?.id || translatingMap[item.id]) return;
    setTranslatingMap((prev) => ({ ...prev, [item.id]: true }));

    const targetWord = typeof item.word === "string" ? item.word : String(item.word || "");
    try {
      const res = await translationService.translate(targetWord);
      if (res && res.trim() && onUpdateWord) {
        onUpdateWord({
          ...item,
          englishTranslation: res.trim(),
        });
        translationService.setCached(targetWord, res.trim());
      }
    } catch (e) {
      console.warn("Failed to translate vocabulary word:", e);
    } finally {
      setTranslatingMap((prev) => ({ ...prev, [item.id]: false }));
    }
  };

  // Translate all words with generic or missing translations
  const handleTranslateAllMissing = async () => {
    if (isTranslatingAll) return;
    const missing = safeSavedWords.filter(isMeaningGenericOrMissing);
    if (missing.length === 0) return;

    setIsTranslatingAll(true);
    let successCount = 0;
    for (const item of missing) {
      if (!item?.word) continue;
      const targetWord = typeof item.word === "string" ? item.word : String(item.word || "");
      try {
        const res = await translationService.translate(targetWord);
        if (res && res.trim() && onUpdateWord) {
          onUpdateWord({
            ...item,
            englishTranslation: res.trim(),
          });
          translationService.setCached(targetWord, res.trim());
          successCount++;
        }
      } catch (e) {
        console.warn("Failed to batch-translate vocabulary word:", item.word, e);
      }
    }
    setIsTranslatingAll(false);
    if (successCount > 0) {
      setFeedbackToast(`Translated ${successCount} words`);
      setTimeout(() => setFeedbackToast(null), 3000);
    }
  };

  // Start editing a word's English translation
  const handleStartEdit = (item: SavedWord) => {
    if (!item?.id) return;
    setEditingWordId(item.id);
    const meaning = typeof item.englishTranslation === "string"
      ? item.englishTranslation
      : (typeof item.meaning === "string" ? item.meaning : String(item.englishTranslation || item.meaning || ""));
    setEditMeaningText(meaning);
  };

  // Save edited translation
  const handleSaveEdit = (item: SavedWord) => {
    if (onUpdateWord && item) {
      const updated = editMeaningText.trim() || (typeof item.meaning === "string" ? item.meaning : "Mandarin Word");
      onUpdateWord({
        ...item,
        englishTranslation: updated,
      });
      const targetWord = typeof item.word === "string" ? item.word : String(item.word || "");
      if (targetWord) {
        translationService.setCached(targetWord, updated);
      }
    }
    setEditingWordId(null);
  };

  // Handle newly added word from Add Word modal (dynamically refreshes list view)
  const handleWordAdded = (newWord: SavedWord) => {
    if (onAddWord) {
      onAddWord(newWord);
    } else if (onUpdateWord) {
      onUpdateWord(newWord);
    }
    setSearchTerm("");
    setFeedbackToast(`Added "${newWord.word}" to Saved Vocabulary`);
    setTimeout(() => setFeedbackToast(null), 3500);
  };

  // Pronounce word with visual pulse feedback
  const handleSpeakWord = (item: SavedWord) => {
    const wordText = typeof item.word === "string" ? item.word : String(item.word || "");
    if (!wordText) return;
    if (item.id) {
      setSpeakingWordId(item.id);
      setTimeout(() => setSpeakingWordId(null), 1200);
    }
    ttsEngine.speak(wordText, { rate: 0.85 });
  };

  // Filter words strictly by search term (Active & Disabled filters removed)
  const filtered = useMemo(() => {
    if (!searchTerm || !searchTerm.trim()) {
      return safeSavedWords;
    }
    const term = searchTerm.toLowerCase().trim();
    return safeSavedWords.filter((w) => {
      if (!w) return false;
      const meaning = String(w.englishTranslation || w.meaning || "").toLowerCase();
      const pinyinStr = String(w.pinyin || "").toLowerCase();
      const notes = String(w.notes || "").toLowerCase();
      const context = String(w.sentenceContext || "").toLowerCase();
      const wordStr = String(w.word || "").toLowerCase();

      return (
        wordStr.includes(term) ||
        pinyinStr.includes(term) ||
        meaning.includes(term) ||
        notes.includes(term) ||
        context.includes(term)
      );
    });
  }, [safeSavedWords, searchTerm]);

  // Sort
  const sortedAndFiltered = useMemo(() => {
    return [...filtered].sort((a, b) => {
      const aPinyin = String(a?.pinyin || "");
      const bPinyin = String(b?.pinyin || "");
      const aWord = String(a?.word || "");
      const bWord = String(b?.word || "");
      const aMeaning = String(a?.englishTranslation || a?.meaning || "");
      const bMeaning = String(b?.englishTranslation || b?.meaning || "");

      if (sortOrder === "pinyin-asc") {
        return (
          aPinyin.localeCompare(bPinyin, "en", { sensitivity: "base" }) ||
          aWord.localeCompare(bWord, "zh-Hans-CN")
        );
      }
      if (sortOrder === "word-asc") {
        return aWord.localeCompare(bWord, "zh-Hans-CN");
      }
      if (sortOrder === "meaning-asc") {
        return aMeaning.localeCompare(bMeaning, "en", { sensitivity: "base" });
      }
      if (sortOrder === "date-asc") {
        return (Number(a?.dateAdded) || 0) - (Number(b?.dateAdded) || 0);
      }
      if (sortOrder === "date-desc") {
        return (Number(b?.dateAdded) || 0) - (Number(a?.dateAdded) || 0);
      }
      return 0;
    });
  }, [filtered, sortOrder]);

  const countMissing = useMemo(
    () => safeSavedWords.filter(isMeaningGenericOrMissing).length,
    [safeSavedWords]
  );

  if (!isOpen) return null;
  if (typeof document === "undefined" || !document.body) return null;

  return createPortal(
    <>
      <div
        id="vocabulary-drawer-backdrop"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            onClose();
          }
        }}
        className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex justify-end animate-in fade-in duration-150 cursor-pointer"
      >
        <div
          id="vocabulary-drawer-container"
          onClick={(e) => e.stopPropagation()}
          className="bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-lg h-full flex flex-col overflow-hidden animate-in slide-in-from-right duration-200 cursor-default"
        >
        {/* Header */}
        <header className={`relative ${isOptionsMenuOpen ? "z-50" : "z-30"} px-5 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/90 backdrop-blur-md`}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-amber-400 to-amber-600 dark:from-amber-500 dark:to-amber-700 text-white flex items-center justify-center shadow-md shadow-amber-500/20 shrink-0">
                <Bookmark className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">
                    Saved Vocabulary
                  </h2>
                  <span className="px-2 py-0.5 rounded-full text-xs font-bold font-mono bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border border-amber-300/60 dark:border-amber-700/60">
                    {safeSavedWords.length}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Personal dictionary with pinyin and English meanings
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {/* Options Dropdown */}
              <div
                className="relative shrink-0 p-0.5"
                style={{ flexShrink: 0 }}
                ref={optionsMenuRef}
              >
                <button
                  type="button"
                  id="btn-vocab-drawer-options"
                  onClick={() => {
                    updateMenuCoords();
                    setIsOptionsMenuOpen((prev) => !prev);
                  }}
                  aria-expanded={isOptionsMenuOpen}
                  aria-haspopup="true"
                  className={`p-2 rounded-xl border transition-all cursor-pointer flex items-center justify-center ${
                    isOptionsMenuOpen
                      ? "border-amber-400 dark:border-amber-600 bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 shadow-xs"
                      : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white"
                  }`}
                  title="Vocabulary Options: Export, Import, & Clear"
                  aria-label="Vocabulary Options"
                >
                  <MoreVertical className="w-4 h-4" />
                </button>

                {/* Popover mounted via DOM Portal to eliminate parent overflow:hidden clipping & stacking context bugs */}
                {isOptionsMenuOpen &&
                  typeof document !== "undefined" &&
                  createPortal(
                    <>
                      {/* Transparent backdrop overlay for click-outside dismissal */}
                      <div
                        id="vocab-options-backdrop"
                        onClick={() => setIsOptionsMenuOpen(false)}
                        onTouchStart={() => setIsOptionsMenuOpen(false)}
                        className="fixed inset-0 z-[9998] bg-transparent cursor-default"
                        aria-hidden="true"
                      />

                      {/* Floating Popover Menu */}
                      <div
                        ref={optionsPopoverRef}
                        id="vocab-drawer-options-popover"
                        style={{
                          top: `${menuCoords.top}px`,
                          right: `${menuCoords.right}px`,
                        }}
                        className="fixed w-60 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl p-1.5 z-[9999] space-y-1 animate-in fade-in zoom-in-95 duration-150 max-h-[calc(100vh-100px)] overflow-y-auto"
                      >
                        <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-100 dark:border-slate-800">
                          Notebook Options
                        </div>

                        {/* Add Word Action in Options Menu */}
                        <button
                          type="button"
                          id="btn-vocab-option-add-word"
                          onClick={() => {
                            setIsOptionsMenuOpen(false);
                            setIsAddWordModalOpen(true);
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-amber-50 dark:hover:bg-amber-950/50 hover:text-amber-700 dark:hover:text-amber-300 transition-colors cursor-pointer"
                        >
                          <Plus className="w-4 h-4 text-amber-500 shrink-0" />
                          <div>
                            <div className="font-bold">Add Word</div>
                            <div className="text-[10px] text-slate-400 font-normal">
                              Insert new word with Hanzi, Pinyin & Definition
                            </div>
                          </div>
                        </button>

                        {/* Export Action */}
                        <button
                          type="button"
                          id="btn-vocab-option-export"
                          onClick={() => {
                            setIsOptionsMenuOpen(false);
                            if (onExportVocabulary) {
                              onExportVocabulary();
                            } else {
                              setIsExportModalOpen(true);
                            }
                          }}
                          disabled={safeSavedWords.length === 0}
                          className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-semibold transition-colors ${
                            safeSavedWords.length === 0
                              ? "opacity-50 cursor-not-allowed text-slate-400"
                              : "text-slate-700 dark:text-slate-200 hover:bg-amber-50 dark:hover:bg-amber-950/50 hover:text-amber-700 dark:hover:text-amber-300 cursor-pointer"
                          }`}
                        >
                          <Download className="w-4 h-4 text-amber-500 shrink-0" />
                          <div>
                            <div className="font-bold">Export Vocabulary</div>
                            <div className="text-[10px] text-slate-400 font-normal">
                              Download structured JSON backup
                            </div>
                          </div>
                        </button>

                        {/* Import Action */}
                        <button
                          type="button"
                          id="btn-vocab-option-import"
                          onClick={() => {
                            setIsOptionsMenuOpen(false);
                            setIsImportModalOpen(true);
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-sky-50 dark:hover:bg-sky-950/50 hover:text-sky-700 dark:hover:text-sky-300 transition-colors cursor-pointer"
                        >
                          <Upload className="w-4 h-4 text-sky-500 shrink-0" />
                          <div>
                            <div className="font-bold">Import Vocabulary</div>
                            <div className="text-[10px] text-slate-400 font-normal">
                              Upload file (merge or overwrite)
                            </div>
                          </div>
                        </button>

                        {/* Clear All */}
                        {safeSavedWords.length > 0 && onClearAllVocab && (
                          <button
                            type="button"
                            id="btn-vocab-option-clear-all"
                            onClick={() => {
                              setIsOptionsMenuOpen(false);
                              setShowClearAllConfirm(true);
                            }}
                            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors cursor-pointer border-t border-slate-100 dark:border-slate-800/80 mt-1 pt-2"
                          >
                            <Trash2 className="w-4 h-4 text-rose-500 shrink-0" />
                            <div>
                              <div className="font-bold">Clear All Words</div>
                              <div className="text-[10px] text-slate-400 font-normal">
                                Wipe all saved vocabulary
                              </div>
                            </div>
                          </button>
                        )}
                      </div>
                    </>,
                    document.body
                  )}
              </div>

              {/* Close Drawer Button */}
              <button
                type="button"
                id="btn-vocab-drawer-close"
                onClick={onClose}
                className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
                aria-label="Close saved vocabulary drawer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
        </header>

        {/* Toolbar: Search, Sort, & AI Auto-Translate */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 space-y-2.5">
          {/* Search bar with clear action */}
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3.5 top-2.5 text-slate-400 pointer-events-none" />
            <input
              ref={searchInputRef}
              id="input-vocab-search"
              type="text"
              placeholder="Search words, pinyin, or English translations..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-9 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder-slate-400 shadow-2xs outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500 transition-all"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm("");
                  searchInputRef.current?.focus();
                }}
                className="absolute right-2.5 top-2.5 p-0.5 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                title="Clear search"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Controls row: Sorting and AI batch translate */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5">
              <label
                htmlFor="select-vocab-sort-order"
                className="flex items-center gap-1 text-slate-500 dark:text-slate-400 font-medium text-[11px]"
              >
                <ArrowUpDown className="w-3 h-3 text-amber-500" />
                <span>Sort:</span>
              </label>
              <select
                id="select-vocab-sort-order"
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value as SortOrder)}
                className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none focus:ring-1 focus:ring-amber-500 cursor-pointer shadow-2xs"
              >
                <option value="pinyin-asc">Pinyin (A → Z) ↑</option>
                <option value="word-asc">Chinese Word (A → Z) ↑</option>
                <option value="meaning-asc">English Meaning (A → Z) ↑</option>
                <option value="date-desc">Recently Added First ↓</option>
                <option value="date-asc">Oldest Added First ↑</option>
              </select>
            </div>

            {countMissing > 0 && (
              <button
                type="button"
                id="btn-vocab-translate-all-missing"
                onClick={handleTranslateAllMissing}
                disabled={isTranslatingAll}
                className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/70 hover:bg-sky-100 dark:hover:bg-sky-900 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800/80 text-[11px] font-bold transition-all shadow-2xs cursor-pointer disabled:opacity-50 active:scale-95"
                title="Translate all words without English meanings using AI"
              >
                {isTranslatingAll ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-500" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-sky-500" />
                )}
                <span>
                  {isTranslatingAll
                    ? "Translating..."
                    : `Translate Missing (${countMissing})`}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Feedback Toast */}
        {feedbackToast && (
          <div className="mx-5 mt-2.5 p-2.5 rounded-xl bg-amber-500 text-white text-xs font-bold shadow-md flex items-center justify-between animate-in fade-in slide-in-from-top-1 duration-150">
            <span>{feedbackToast}</span>
            <button
              type="button"
              onClick={() => setFeedbackToast(null)}
              className="p-0.5 hover:bg-amber-600 rounded-md transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Word Count Status Line */}
        {safeSavedWords.length > 0 && (
          <div className="px-5 pt-3 pb-1 flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            <span>
              Showing {sortedAndFiltered.length} of {safeSavedWords.length} {safeSavedWords.length === 1 ? "word" : "words"}
            </span>
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm("")}
                className="text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
              >
                Reset search
              </button>
            )}
          </div>
        )}

        {/* Content List */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-3">
          {safeSavedWords.length === 0 ? (
            <div className="py-20 text-center text-slate-400 space-y-3">
              <div className="w-14 h-14 rounded-3xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 flex items-center justify-center mx-auto text-amber-500 shadow-sm">
                <Bookmark className="w-7 h-7" />
              </div>
              <div className="space-y-1">
                <p className="text-base font-bold text-slate-700 dark:text-slate-300">
                  No Saved Vocabulary Yet
                </p>
                <p className="text-xs text-slate-500 max-w-xs mx-auto leading-relaxed">
                  Click on any Chinese character or word in the text reader to view its details, pinyin, and save it to your personal notebook.
                </p>
              </div>
              <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  id="btn-vocab-empty-add-word"
                  onClick={() => setIsAddWordModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold transition-all shadow-sm cursor-pointer active:scale-95"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Word</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsImportModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all border border-slate-200 dark:border-slate-700 cursor-pointer active:scale-95"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Import Existing List</span>
                </button>
              </div>
            </div>
          ) : sortedAndFiltered.length === 0 ? (
            <div className="py-16 text-center text-slate-400 space-y-2">
              <Search className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600" />
              <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                No words match "{searchTerm}"
              </p>
              <button
                type="button"
                onClick={() => setSearchTerm("")}
                className="text-xs font-bold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
              >
                Clear search filter
              </button>
            </div>
          ) : (
            /* Word Cards List */
            <div className="space-y-3">
              {sortedAndFiltered.map((item, index) => {
                const wordText = typeof item.word === "string" ? item.word : String(item.word || "");
                const pinyinText = typeof item.pinyin === "string" ? item.pinyin : String(item.pinyin || "");
                const meaning = typeof item.englishTranslation === "string"
                  ? item.englishTranslation
                  : (typeof item.meaning === "string" ? item.meaning : String(item.englishTranslation || item.meaning || ""));
                const isGeneric = isMeaningGenericOrMissing(item);
                const isEditing = editingWordId === item.id;
                const isTranslating = Boolean(item.id && translatingMap[item.id]);
                const isSpeaking = speakingWordId === item.id;
                const indexNumber = index + 1;
                const entryId = item.id || `vocab-item-${index}`;

                return (
                  <div
                    key={entryId}
                    id={`vocab-entry-card-${entryId}`}
                    data-index={indexNumber}
                    className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800/80 hover:border-amber-400 dark:hover:border-amber-600 shadow-xs hover:shadow-md transition-all group"
                  >
                    <div className="flex items-start gap-3 sm:gap-3.5">
                      {/* Sequential 1-based index badge */}
                      <div
                        id={`vocab-entry-index-${indexNumber}`}
                        className="flex items-center justify-center min-w-[34px] sm:min-w-[38px] h-8 px-1.5 rounded-xl font-mono text-xs sm:text-sm font-extrabold tabular-nums select-none shrink-0 bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-800/80 group-hover:bg-amber-100 group-hover:border-amber-400 shadow-2xs transition-all"
                        title={`Entry #${indexNumber}`}
                      >
                        {indexNumber}.
                      </div>

                      {/* Main Word Details */}
                      <div className="flex-1 min-w-0 space-y-2">
                        {/* Word + Pinyin + Badges */}
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-wide">
                            {wordText}
                          </span>
                          {pinyinText && (
                            <span className="text-xs sm:text-sm font-sans text-rose-600 dark:text-rose-400 font-bold bg-rose-50 dark:bg-rose-950/60 px-2.5 py-0.5 rounded-lg border border-rose-200/70 dark:border-rose-900/60">
                              {pinyinText}
                            </span>
                          )}
                          {item.masteryScore !== undefined && item.masteryScore > 0 && (
                            <span
                              className="text-[11px] font-extrabold bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 px-2 py-0.5 rounded-lg flex items-center gap-1 shadow-2xs"
                              title={`Practice Mastery: ${item.masteryScore} correct recall${item.masteryScore > 1 ? "s" : ""}`}
                            >
                              <Sparkles className="w-3 h-3 text-amber-500" />
                              <span>Mastery: {item.masteryScore}</span>
                            </span>
                          )}
                        </div>

                        {/* English Translation Field (Editable) */}
                        <div className="pt-0.5">
                          {isEditing ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                id={`input-edit-meaning-${entryId}`}
                                type="text"
                                value={editMeaningText}
                                onChange={(e) => setEditMeaningText(e.target.value)}
                                className="flex-1 px-3 py-1.5 text-xs rounded-xl border border-amber-400 dark:border-amber-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 outline-none focus:ring-2 focus:ring-amber-500/30"
                                placeholder="Enter English translation..."
                                autoFocus
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") handleSaveEdit(item);
                                  if (e.key === "Escape") setEditingWordId(null);
                                }}
                              />
                              <button
                                type="button"
                                onClick={() => handleSaveEdit(item)}
                                className="p-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer active:scale-95 shadow-2xs"
                                title="Save translation"
                                aria-label="Save translation"
                              >
                                <Check className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingWordId(null)}
                                className="p-1.5 rounded-xl bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 text-slate-600 dark:text-slate-300 text-xs transition-colors cursor-pointer"
                                title="Cancel edit"
                                aria-label="Cancel edit"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-start justify-between gap-2 group/meaning">
                              <div className="flex items-start gap-1.5 text-xs leading-relaxed flex-1">
                                <span className="font-bold text-sky-600 dark:text-sky-400 shrink-0 text-[11px] uppercase tracking-wider">
                                  EN:
                                </span>
                                <span
                                  className={`font-medium ${
                                    isGeneric
                                      ? "text-slate-400 dark:text-slate-500 italic"
                                      : "text-slate-800 dark:text-slate-200"
                                  }`}
                                >
                                  {isTranslating ? (
                                    <span className="inline-flex items-center gap-1.5 text-sky-500">
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                      Translating...
                                    </span>
                                  ) : (
                                    meaning || "Untranslated Word"
                                  )}
                                </span>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleStartEdit(item)}
                                  className="p-1 rounded-lg text-slate-400 hover:text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-950/50 transition-colors cursor-pointer"
                                  title="Edit English translation"
                                  aria-label="Edit English translation"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                {isGeneric && (
                                  <button
                                    type="button"
                                    onClick={() => handleTranslateSingleWord(item)}
                                    disabled={isTranslating}
                                    className="p-1 rounded-lg text-sky-500 hover:bg-sky-50 dark:hover:bg-sky-950/50 transition-colors cursor-pointer"
                                    title="Translate with AI"
                                    aria-label="Translate with AI"
                                  >
                                    <Languages className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Card Action Controls: Pronounce & Delete */}
                      {deletingWordId === item.id ? (
                        <div className="flex items-center gap-1 bg-rose-50 dark:bg-rose-950/80 border border-rose-200 dark:border-rose-900/80 px-2 py-1 rounded-xl animate-in fade-in zoom-in-95 duration-150 shrink-0">
                          <span className="text-[11px] font-bold text-rose-700 dark:text-rose-300 mr-0.5">
                            Delete?
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              if (item.id) onRemoveWord(item.id);
                              setDeletingWordId(null);
                            }}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold transition-all shadow-xs cursor-pointer active:scale-95"
                            title="Confirm delete word"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Delete</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingWordId(null)}
                            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 text-[11px] font-medium transition-all cursor-pointer"
                            title="Cancel delete"
                          >
                            <X className="w-3 h-3" />
                            <span>Cancel</span>
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1 shrink-0">
                          {/* Audio pronunciation button */}
                          <button
                            type="button"
                            id={`btn-pronounce-${entryId}`}
                            onClick={() => handleSpeakWord(item)}
                            className={`p-2 rounded-xl transition-all cursor-pointer ${
                              isSpeaking
                                ? "bg-amber-100 dark:bg-amber-950/70 text-amber-600 dark:text-amber-400 scale-105"
                                : "text-slate-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40"
                            }`}
                            title="Pronounce word"
                            aria-label={`Pronounce ${wordText}`}
                          >
                            <Volume2 className={`w-4 h-4 ${isSpeaking ? "animate-pulse" : ""}`} />
                          </button>

                          {/* Copy to Clipboard button */}
                          <button
                            type="button"
                            id={`btn-copy-${entryId}`}
                            data-testid={`btn-copy-${entryId}`}
                            onClick={(e) => handleCopySavedWord(item, e)}
                            className={`p-2 rounded-xl transition-all cursor-pointer ${
                              copiedWordId === (item.id || wordText)
                                ? "bg-emerald-100 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 scale-105"
                                : "text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                            }`}
                            title={copiedWordId === (item.id || wordText) ? `Copied "${wordText}"!` : `Copy "${wordText}" to clipboard`}
                            aria-label={`Copy ${wordText} to clipboard`}
                          >
                            {copiedWordId === (item.id || wordText) ? (
                              <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <Copy className="w-4 h-4" />
                            )}
                          </button>

                          {/* Delete word button */}
                          <button
                            type="button"
                            id={`btn-delete-${entryId}`}
                            onClick={() => setDeletingWordId(item.id || null)}
                            className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                            title="Delete word from saved vocabulary"
                            aria-label={`Delete ${wordText}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>

      {/* Confirmation Modal before Clearing All Vocabulary from Drawer */}
      {showClearAllConfirm && (
        <div
          onClick={() => setShowClearAllConfirm(false)}
          className="fixed inset-0 z-60 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in cursor-pointer"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-slate-900 rounded-3xl p-6 max-w-sm w-full border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4 text-center animate-in zoom-in-95 duration-150 cursor-default"
          >
            <div className="w-12 h-12 rounded-2xl bg-rose-100 dark:bg-rose-950/80 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900/60 flex items-center justify-center mx-auto shadow-xs">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Clear All Saved Vocabulary?
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 leading-relaxed">
                Are you sure you want to delete all{" "}
                <strong className="text-rose-600 dark:text-rose-400 font-bold">
                  {safeSavedWords.length}
                </strong>{" "}
                saved words from your vocabulary notebook?
              </p>
              <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">
                Sentences and uploaded texts in the reader will{" "}
                <strong className="text-slate-700 dark:text-slate-300">not</strong> be erased.
              </p>
            </div>
            <div className="flex items-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowClearAllConfirm(false)}
                className="flex-1 py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                id="btn-confirm-clear-all-vocab"
                onClick={() => {
                  if (onClearAllVocab) {
                    onClearAllVocab();
                  }
                  setShowClearAllConfirm(false);
                }}
                className="flex-1 py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-all shadow-md shadow-rose-600/20 active:scale-95 cursor-pointer"
              >
                Yes, Clear All ({safeSavedWords.length})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Structured Backup Export Modal */}
      <VocabularyExportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        savedWords={safeSavedWords}
        onExportSuccess={(fileName, count) => {
          setFeedbackToast(`Exported ${count} saved vocabulary words as "${fileName}"`);
          setTimeout(() => setFeedbackToast(null), 4000);
        }}
      />

      {/* Structured Backup Import Modal (Merge or Overwrite) */}
      <VocabularyImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        currentSavedWords={safeSavedWords}
        onImportComplete={(newWords, mode, summary) => {
          if (onImportVocabulary) {
            onImportVocabulary(newWords, mode, summary);
          }
          const msg =
            mode === "merge"
              ? `Successfully merged ${summary.count} words (+${summary.addedCount} new, ${summary.updatedCount} updated)`
              : `Successfully restored ${summary.count} vocabulary words from "${summary.fileName}"`;
          setFeedbackToast(msg);
          setTimeout(() => setFeedbackToast(null), 4000);
        }}
      />

      {/* Add Word Modal */}
      {isAddWordModalOpen && (
        <AddVocabularyModal
          isOpen={isAddWordModalOpen}
          onClose={() => setIsAddWordModalOpen(false)}
          existingWords={safeSavedWords}
          onWordAdded={handleWordAdded}
        />
      )}
    </>,
    document.body
  );
};
