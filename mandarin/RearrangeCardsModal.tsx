import React, { useState, useEffect, useRef } from "react";
import {
  X,
  GripVertical,
  ArrowUpDown,
  ChevronUp,
  ChevronDown,
  Check,
  RotateCcw,
  Search,
  Clock,
  Layers,
  Hash,
  AlertCircle,
  Plus,
  Copy,
  Trash2,
} from "lucide-react";
import { Sentence, TextDocument, WordItem } from "../types";
import { formatSecondsToMmSs } from "../utils/audioSyncUtils";
import {
  segmentMandarinText,
  convertToPinyin,
  applyPinyinToWords,
  groupWordsWithPunctuation,
  formatCompoundWordPinyin,
} from "../utils/pinyinUtils";
import { applyRuleBasedOverridesToSentences, getRuleBasedPinyin } from "../utils/ruleBasedDictionary";
import { translationService } from "../utils/translationService";

interface RearrangeCardsModalProps {
  isOpen: boolean;
  onClose: () => void;
  document: TextDocument | null;
  onSaveOrder: (reorderedSentences: Sentence[]) => void;
}

function deepCloneSentence(source: Sentence, overrideId?: string): Sentence {
  let cloned: Sentence;
  if (typeof structuredClone === "function") {
    try {
      cloned = structuredClone(source);
    } catch {
      cloned = JSON.parse(JSON.stringify(source));
    }
  } else {
    cloned = JSON.parse(JSON.stringify(source));
  }
  return {
    ...cloned,
    id: overrideId ?? cloned.id,
  };
}

export const RearrangeCardsModal: React.FC<RearrangeCardsModalProps> = ({
  isOpen,
  onClose,
  document,
  onSaveOrder,
}) => {
  const [items, setItems] = useState<Sentence[]>([]);
  const [initialOrderIds, setInitialOrderIds] = useState<string[]>([]);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>("");

  // Add Card inline form state
  const [isAddCardOpen, setIsAddCardOpen] = useState(false);
  const [newCardText, setNewCardText] = useState("");
  const [newCardPinyin, setNewCardPinyin] = useState("");
  const [newCardEnglish, setNewCardEnglish] = useState("");
  const [newCardPosition, setNewCardPosition] = useState<"end" | "start">("end");
  const [addCardError, setAddCardError] = useState<string | null>(null);

  // Track original position of each sentence by its ID
  const originalIndexMap = useRef<Map<string, number>>(new Map());
  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const addTextInputRef = useRef<HTMLInputElement | null>(null);

  // Initialize sentences list whenever modal opens or document changes
  useEffect(() => {
    if (!isOpen || !document?.sentences) {
      setDraggedIndex(null);
      setDragOverIndex(null);
      setSearchQuery("");
      setIsAddCardOpen(false);
      setNewCardText("");
      setNewCardPinyin("");
      setNewCardEnglish("");
      setNewCardPosition("end");
      setAddCardError(null);
      return;
    }

    const sentencesCopy = document.sentences.map((s) => deepCloneSentence(s));
    setItems(sentencesCopy);
    const orderIds = sentencesCopy.map((s) => s.id);
    setInitialOrderIds(orderIds);

    const map = new Map<string, number>();
    sentencesCopy.forEach((s, idx) => {
      map.set(s.id, idx);
    });
    originalIndexMap.current = map;
  }, [isOpen, document]);

  // Focus Mandarin text input when Add Card panel opens
  useEffect(() => {
    if (isAddCardOpen) {
      setTimeout(() => addTextInputRef.current?.focus(), 40);
    }
  }, [isAddCardOpen]);

  // Check if current list differs from initial deck (order, additions, deletions, or duplicates)
  const isModified = React.useMemo(() => {
    if (items.length !== initialOrderIds.length) return true;
    for (let i = 0; i < items.length; i++) {
      if (items[i].id !== initialOrderIds[i]) return true;
    }
    return false;
  }, [items, initialOrderIds]);

  // Filtered view if search query is typed
  const displayedItems = React.useMemo(() => {
    if (!searchQuery.trim()) return items;
    const q = searchQuery.toLowerCase().trim();
    return items.filter((item) => {
      const text = (item.text || "").toLowerCase();
      const pinyin = (item.pinyin || "").toLowerCase();
      const trans = (item.englishTranslation || item.translation || "").toLowerCase();
      return text.includes(q) || pinyin.includes(q) || trans.includes(q);
    });
  }, [items, searchQuery]);

  // Precompute live compound-separated Hanzi + Pinyin word units for each card (fast 60fps drag/reorder)
  const wordUnitsById = React.useMemo(() => {
    const map = new Map<string, ReturnType<typeof groupWordsWithPunctuation>>();
    if (!isOpen) return map;

    for (const sentence of items) {
      const rawText = (
        sentence.text ||
        (sentence.words && sentence.words.length > 0 ? sentence.words.map((w) => w.char).join("") : "")
      ).trim();
      if (!rawText) {
        map.set(sentence.id, []);
        continue;
      }

      const liveWords = segmentMandarinText(rawText);
      let displayWords: WordItem[] = liveWords;

      if (
        sentence.words &&
        sentence.words.length > 0 &&
        !sentence.words.some((w) => w.detachedFromCompound)
      ) {
        const sentenceJoined = sentence.words.map((w) => w.char).join("");
        const liveJoined = liveWords.map((w) => w.char).join("");
        if (sentenceJoined === liveJoined) {
          const sentenceSig = sentence.words.map((w) => w.char).join("|");
          const liveSig = liveWords.map((w) => w.char).join("|");
          if (sentenceSig === liveSig) {
            displayWords = sentence.words;
          }
        }
      }

      map.set(sentence.id, groupWordsWithPunctuation(displayWords));
    }
    return map;
  }, [items, isOpen]);

  // Move item up by 1 position
  const handleMoveUp = (index: number) => {
    if (index <= 0) return;
    setItems((prev) => {
      const next = [...prev];
      const temp = next[index];
      next[index] = next[index - 1];
      next[index - 1] = temp;
      return next;
    });
  };

  // Move item down by 1 position
  const handleMoveDown = (index: number) => {
    if (index >= items.length - 1) return;
    setItems((prev) => {
      const next = [...prev];
      const temp = next[index];
      next[index] = next[index + 1];
      next[index + 1] = temp;
      return next;
    });
  };

  // Duplicate a card directly below its current position (strict deep copy)
  const handleDuplicateCard = (index: number) => {
    const source = items[index];
    if (!source) return;

    const duplicatedId = `sent-dup-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const duplicatedCard: Sentence = {
      ...deepCloneSentence(source, duplicatedId),
      isTagged: false,
      is_tagged: false,
    };

    setItems((prev) => {
      const next = [...prev];
      next.splice(index + 1, 0, duplicatedCard);
      return next;
    });
  };

  // Delete a card from the staged sequence
  const handleDeleteCard = (sentenceId: string) => {
    setItems((prev) => prev.filter((item) => item.id !== sentenceId));
  };

  // Add a new card into the staged sequence
  const handleCreateCard = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanText = newCardText.trim();
    if (!cleanText) {
      setAddCardError("Please enter Mandarin text for the new card.");
      addTextInputRef.current?.focus();
      return;
    }

    const fallbackChapter =
      items.find((s) => s.chapterNumber?.trim())?.chapterNumber?.trim() ||
      document?.title?.match(/Chapter\s*(\d+)/i)?.[1];
    const fallbackClass = items.find((s) => s.classNumber?.trim())?.classNumber?.trim();

    const resolvedPinyin =
      newCardPinyin.trim() || getRuleBasedPinyin(cleanText) || convertToPinyin(cleanText);
    const resegmentedWords = segmentMandarinText(cleanText);
    const finalWords = applyPinyinToWords(resegmentedWords, resolvedPinyin);
    const cleanEnglish = newCardEnglish.trim() || undefined;

    if (cleanEnglish) {
      translationService.setCached(cleanText, cleanEnglish);
    }

    const insertIdx = newCardPosition === "start" ? 0 : items.length;
    const rawNewCard: Sentence = {
      id: `sent-custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      index: insertIdx,
      import_index: insertIdx + 1,
      importIndex: insertIdx + 1,
      text: cleanText,
      pinyin: resolvedPinyin,
      words: finalWords,
      translation: cleanEnglish,
      englishTranslation: cleanEnglish,
      chapterNumber: fallbackChapter,
      classNumber: fallbackClass,
      isStarred: false,
      isMuted: false,
      excludeFromQuiz: false,
      isTagged: false,
      is_tagged: false,
    };

    const [enforcedCard] = applyRuleBasedOverridesToSentences([rawNewCard]);
    const finalCard = enforcedCard || rawNewCard;

    setItems((prev) => (newCardPosition === "start" ? [finalCard, ...prev] : [...prev, finalCard]));
    setSearchQuery("");
    setNewCardText("");
    setNewCardPinyin("");
    setNewCardEnglish("");
    setAddCardError(null);
    setIsAddCardOpen(false);

    setTimeout(() => {
      if (listContainerRef.current) {
        listContainerRef.current.scrollTo({
          top: newCardPosition === "start" ? 0 : listContainerRef.current.scrollHeight,
          behavior: "smooth",
        });
      }
    }, 50);
  };

  // Reset to original sequence and cards
  const handleResetOrder = () => {
    if (!document?.sentences) return;
    setItems(document.sentences.map((s) => deepCloneSentence(s)));
  };

  // Drag and drop event handlers
  const handleDragStart = (e: React.DragEvent<HTMLDivElement>, index: number) => {
    setDraggedIndex(index);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", String(index));
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>, index: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dragOverIndex !== index) {
      setDragOverIndex(index);
    }
  };

  const handleDragLeave = () => {
    // Keep drag over index stable
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>, targetIndex: number) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === targetIndex) {
      setDraggedIndex(null);
      setDragOverIndex(null);
      return;
    }

    setItems((prev) => {
      const next = [...prev];
      const [draggedItem] = next.splice(draggedIndex, 1);
      next.splice(targetIndex, 0, draggedItem);
      return next;
    });

    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  const handleDragEnd = () => {
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  // Commit changes to parent document state
  const handleSave = () => {
    onSaveOrder(items);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div
      id="rearrange-cards-modal-overlay"
      data-testid="rearrange-cards-modal"
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto animate-in fade-in duration-200"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-3xl bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col max-h-[90vh] overflow-hidden relative"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 flex items-start sm:items-center justify-between gap-3 shrink-0">
          <div className="flex items-start sm:items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
            <div className="p-2 sm:p-2.5 rounded-xl bg-rose-100 dark:bg-rose-950/80 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5 sm:mt-0">
              <ArrowUpDown className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 leading-tight">
                  Rearrange Cards
                </h2>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                  {items.length} cards
                </span>
                {isModified && (
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 animate-pulse">
                    Modified
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                Drag and drop, add, duplicate, delete, or use arrows to manage your card deck
              </p>
            </div>
          </div>

          <button
            id="btn-close-rearrange-modal"
            type="button"
            onClick={onClose}
            className="p-1.5 sm:p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
            title="Close without saving"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Action Controls & Quick Filter Toolbar */}
        <div className="px-4 sm:px-6 py-2.5 bg-slate-100/60 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 flex-wrap shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-1 max-w-xs">
            <div className="flex items-center bg-white dark:bg-slate-900 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs w-full shadow-2xs">
              <Search className="w-3.5 h-3.5 text-slate-400 shrink-0 mr-1.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Find card..."
                className="bg-transparent text-slate-800 dark:text-slate-200 text-xs outline-none w-full placeholder-slate-400 font-medium"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="text-slate-400 hover:text-slate-600 text-xs ml-1 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              id="btn-rearrange-add-card"
              data-testid="btn-rearrange-add-card"
              type="button"
              onClick={() => {
                setAddCardError(null);
                setIsAddCardOpen((prev) => !prev);
              }}
              className={`px-2.5 sm:px-3 py-1.5 rounded-lg border text-xs font-bold transition-colors flex items-center gap-1 shadow-2xs cursor-pointer ${
                isAddCardOpen
                  ? "bg-rose-600 text-white border-rose-600 hover:bg-rose-700"
                  : "bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600"
              }`}
              title="Add a new sentence card"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Card</span>
            </button>

            <button
              id="btn-rearrange-reset"
              type="button"
              onClick={handleResetOrder}
              disabled={!isModified}
              className={`px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-colors flex items-center gap-1 shadow-2xs ${
                isModified
                  ? "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer"
                  : "opacity-40 border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed"
              }`}
              title="Restore initial deck cards and sequence"
            >
              <RotateCcw className="w-3.5 h-3.5 text-slate-400" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        {/* Inline Add New Card Form */}
        {isAddCardOpen && (
          <form
            id="rearrange-add-card-form"
            onSubmit={handleCreateCard}
            className="px-4 sm:px-6 py-3.5 bg-emerald-50/70 dark:bg-emerald-950/25 border-b border-emerald-200/80 dark:border-emerald-900/60 space-y-2.5 shrink-0 animate-in fade-in duration-150"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5" />
                New Sentence Card
              </span>
              <div className="flex items-center gap-1.5 text-[11px]">
                <span className="text-slate-500 dark:text-slate-400 font-medium">Insert at:</span>
                <button
                  type="button"
                  onClick={() => setNewCardPosition("end")}
                  className={`px-2 py-0.5 rounded-md font-semibold transition-colors cursor-pointer ${
                    newCardPosition === "end"
                      ? "bg-emerald-600 text-white"
                      : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
                  }`}
                >
                  End
                </button>
                <button
                  type="button"
                  onClick={() => setNewCardPosition("start")}
                  className={`px-2 py-0.5 rounded-md font-semibold transition-colors cursor-pointer ${
                    newCardPosition === "start"
                      ? "bg-emerald-600 text-white"
                      : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
                  }`}
                >
                  Top
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                  Mandarin Text *
                </label>
                <input
                  ref={addTextInputRef}
                  id="input-rearrange-new-text"
                  data-testid="input-rearrange-new-text"
                  type="text"
                  value={newCardText}
                  onChange={(e) => {
                    setNewCardText(e.target.value);
                    if (addCardError) setAddCardError(null);
                  }}
                  placeholder="e.g. 今天天气真好。"
                  className="w-full px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-slate-100 placeholder-slate-400 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                  Pinyin (Optional)
                </label>
                <input
                  id="input-rearrange-new-pinyin"
                  data-testid="input-rearrange-new-pinyin"
                  type="text"
                  value={newCardPinyin}
                  onChange={(e) => setNewCardPinyin(e.target.value)}
                  placeholder="Auto-generated if blank"
                  className="w-full px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-slate-100 placeholder-slate-400 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                  English (Optional)
                </label>
                <input
                  id="input-rearrange-new-english"
                  data-testid="input-rearrange-new-english"
                  type="text"
                  value={newCardEnglish}
                  onChange={(e) => setNewCardEnglish(e.target.value)}
                  placeholder="e.g. The weather is great today."
                  className="w-full px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-slate-100 placeholder-slate-400 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>
            </div>

            {addCardError && (
              <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                {addCardError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => {
                  setIsAddCardOpen(false);
                  setAddCardError(null);
                }}
                className="px-3 py-1 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                id="btn-rearrange-confirm-add-card"
                data-testid="btn-rearrange-confirm-add-card"
                type="submit"
                className="flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 transition-colors shadow-xs cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add to List</span>
              </button>
            </div>
          </form>
        )}

        {/* Scrollable Compact Cards List for Sequence Management */}
        <div
          ref={listContainerRef}
          className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-2 custom-scrollbar"
        >
          {displayedItems.length === 0 ? (
            <div className="text-center py-12 text-slate-400 space-y-3">
              <AlertCircle className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600" />
              {searchQuery.trim() ? (
                <p className="text-sm font-semibold">
                  No sentences found matching &quot;{searchQuery}&quot;
                </p>
              ) : (
                <>
                  <p className="text-sm font-semibold">
                    No cards in this list. Add a new card or click Reset to restore.
                  </p>
                  <div className="flex items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsAddCardOpen(true)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Card</span>
                    </button>
                    {isModified && (
                      <button
                        type="button"
                        onClick={handleResetOrder}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reset</span>
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          ) : (
            displayedItems.map((sentence) => {
              // Find real index in items array (in case search is active)
              const realIndex = items.findIndex((it) => it.id === sentence.id);
              const originalIndex = originalIndexMap.current.get(sentence.id);
              const isNewCard = originalIndex === undefined;
              const hasMoved = !isNewCard && realIndex !== originalIndex;
              const isBeingDragged = draggedIndex === realIndex;
              const isDragOver = dragOverIndex === realIndex && draggedIndex !== realIndex;

              return (
                <div
                  key={sentence.id}
                  id={`rearrange-card-${sentence.id}`}
                  data-testid={`rearrange-card-${realIndex}`}
                  draggable={!searchQuery.trim()}
                  onDragStart={(e) => handleDragStart(e, realIndex)}
                  onDragOver={(e) => handleDragOver(e, realIndex)}
                  onDragLeave={handleDragLeave}
                  onDrop={(e) => handleDrop(e, realIndex)}
                  onDragEnd={handleDragEnd}
                  className={`group relative flex items-center gap-2 sm:gap-3.5 p-2.5 sm:p-3 rounded-2xl border transition-all select-none ${
                    isBeingDragged
                      ? "opacity-30 scale-[0.98] border-dashed border-rose-500 bg-rose-50/40 dark:bg-rose-950/20"
                      : isDragOver
                      ? "border-rose-500 ring-2 ring-rose-400/50 bg-rose-50/60 dark:bg-rose-950/40 shadow-md"
                      : isNewCard
                      ? "bg-emerald-50/40 dark:bg-emerald-950/15 border-emerald-200 dark:border-emerald-900/60 hover:border-emerald-300"
                      : hasMoved
                      ? "bg-rose-50/30 dark:bg-rose-950/10 border-rose-200 dark:border-rose-900/60 hover:border-rose-300"
                      : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
                  }`}
                >
                  {/* Drag Handle */}
                  <div
                    className="p-0.5 sm:p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-grab active:cursor-grabbing shrink-0"
                    title="Drag to rearrange card position"
                  >
                    <GripVertical className="w-4 h-4 sm:w-5 sm:h-5" />
                  </div>

                  {/* Sequential Position Number Badge */}
                  <div className="flex flex-col items-center justify-center shrink-0 min-w-[36px] sm:min-w-[42px]">
                    <span
                      className={`text-xs font-mono font-extrabold px-1.5 py-0.5 rounded-lg border text-center leading-none ${
                        isNewCard
                          ? "bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800 font-black"
                          : hasMoved
                          ? "bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-800 font-black"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                      }`}
                    >
                      #{realIndex + 1}
                    </span>
                    {isNewCard ? (
                      <span className="text-[9px] font-bold uppercase tracking-wide text-emerald-600 dark:text-emerald-400 mt-0.5 leading-none">
                        new
                      </span>
                    ) : (
                      hasMoved && (
                        <span className="text-[9px] font-mono text-slate-400 dark:text-slate-500 mt-0.5 leading-none">
                          was #{originalIndex + 1}
                        </span>
                      )
                    )}
                  </div>

                  {/* Sentence Compact Content Preview */}
                  <div className="min-w-0 flex-1 space-y-1">
                    {/* Compound-Separated Hanzi & Centered Pinyin Units */}
                    {(() => {
                      const cardUnits = wordUnitsById.get(sentence.id) || [];
                      if (cardUnits.length === 0) {
                        return (
                          <>
                            <div className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 leading-snug break-words">
                              {sentence.text}
                            </div>
                            {sentence.pinyin && (
                              <div className="text-xs text-rose-600 dark:text-rose-400 font-medium font-sans leading-tight truncate">
                                {sentence.pinyin}
                              </div>
                            )}
                          </>
                        );
                      }

                      return (
                        <div
                          data-testid={`rearrange-card-words-${realIndex}`}
                          className="flex flex-wrap items-start gap-x-2 sm:gap-x-2.5 gap-y-1.5"
                        >
                          {cardUnits.map((unit) => {
                            if (unit.isStandalonePunctuation && unit.standaloneText) {
                              return (
                                <span
                                  key={unit.id}
                                  className="inline-block text-sm sm:text-base font-bold text-slate-700 dark:text-slate-300 leading-snug whitespace-nowrap shrink-0 select-none"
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
                                data-testid="rearrange-word-unit"
                                className="inline-flex items-start flex-nowrap shrink-0 max-w-full"
                              >
                                {unit.leadingPunctuation && (
                                  <span className="text-sm sm:text-base font-bold text-slate-700 dark:text-slate-300 leading-snug whitespace-nowrap select-none mr-0.5">
                                    {unit.leadingPunctuation}
                                  </span>
                                )}
                                <div className="flex flex-col items-center">
                                  <span
                                    data-testid="rearrange-word-hanzi"
                                    className={`text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 leading-snug tracking-wide ${
                                      hasChineseChar ? "whitespace-nowrap" : "break-words"
                                    }`}
                                  >
                                    {word.char}
                                  </span>
                                  {displayWordPinyin && (
                                    <span
                                      data-testid="rearrange-word-pinyin"
                                      className="text-[10px] sm:text-[11px] text-rose-600 dark:text-rose-400 font-medium font-sans leading-tight tracking-wide text-center whitespace-nowrap mt-0.5"
                                    >
                                      {displayWordPinyin}
                                    </span>
                                  )}
                                </div>
                                {unit.trailingPunctuation && (
                                  <span className="text-sm sm:text-base font-bold text-slate-700 dark:text-slate-300 leading-snug whitespace-nowrap select-none ml-0.5">
                                    {unit.trailingPunctuation}
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()}

                    {/* English Translation */}
                    {(sentence.englishTranslation || sentence.translation) && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 italic leading-tight truncate">
                        {sentence.englishTranslation || sentence.translation}
                      </div>
                    )}
                  </div>

                  {/* Metadata Badges (Audio timestamp, Chapter, Class) */}
                  <div className="hidden sm:flex items-center gap-1.5 shrink-0">
                    {sentence.audioStartTime !== undefined && (
                      <span
                        className="flex items-center gap-1 text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800"
                        title={`Audio timestamp: ${formatSecondsToMmSs(sentence.audioStartTime)}`}
                      >
                        <Clock className="w-3 h-3 text-indigo-500" />
                        <span>{formatSecondsToMmSs(sentence.audioStartTime)}</span>
                      </span>
                    )}
                    {sentence.chapterNumber && (
                      <span className="flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                        <Layers className="w-2.5 h-2.5 text-slate-400" />
                        <span>Ch {sentence.chapterNumber}</span>
                      </span>
                    )}
                    {sentence.classNumber && (
                      <span className="flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                        <Hash className="w-2.5 h-2.5 text-slate-400" />
                        <span>{sentence.classNumber}</span>
                      </span>
                    )}
                  </div>

                  {/* Card Actions: Duplicate, Delete & Up/Down Reorder */}
                  <div className="flex items-center gap-1 shrink-0 pl-1.5 border-l border-slate-100 dark:border-slate-800">
                    <div className="flex flex-col gap-0.5">
                      <button
                        type="button"
                        id={`btn-duplicate-card-${sentence.id}`}
                        data-testid={`btn-duplicate-card-${realIndex}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDuplicateCard(realIndex);
                        }}
                        className="p-1 rounded-md text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 transition-colors cursor-pointer"
                        title="Duplicate card"
                        aria-label={`Duplicate sentence ${realIndex + 1}`}
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        id={`btn-delete-card-${sentence.id}`}
                        data-testid={`btn-delete-card-${realIndex}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteCard(sentence.id);
                        }}
                        className="p-1 rounded-md text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 transition-colors cursor-pointer"
                        title="Delete card"
                        aria-label={`Delete sentence ${realIndex + 1}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex flex-col gap-0.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleMoveUp(realIndex);
                        }}
                        disabled={realIndex === 0}
                        className={`p-1 rounded-md transition-colors ${
                          realIndex === 0
                            ? "opacity-20 cursor-not-allowed text-slate-400"
                            : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        }`}
                        title="Move card up"
                        aria-label={`Move sentence ${realIndex + 1} up`}
                      >
                        <ChevronUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleMoveDown(realIndex);
                        }}
                        disabled={realIndex === items.length - 1}
                        className={`p-1 rounded-md transition-colors ${
                          realIndex === items.length - 1
                            ? "opacity-20 cursor-not-allowed text-slate-400"
                            : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        }`}
                        title="Move card down"
                        aria-label={`Move sentence ${realIndex + 1} down`}
                      >
                        <ChevronDown className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 flex items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">
            {isModified ? (
              <span className="text-rose-600 dark:text-rose-400 font-bold">
                Deck modified. Click &quot;Apply Changes&quot; to commit.
              </span>
            ) : (
              <span>Original deck unchanged</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              id="btn-cancel-rearrange"
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
            >
              Cancel
            </button>

            <button
              id="btn-save-rearrange"
              data-testid="btn-save-rearrange"
              type="button"
              onClick={handleSave}
              className="flex items-center gap-1.5 px-4 sm:px-5 py-2 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 transition-all shadow-md active:scale-95 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>Apply Changes</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
