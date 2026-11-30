import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X, Plus, Bookmark, AlertCircle, Sparkles, Check, Loader2 } from "lucide-react";
import { SavedWord } from "../types";
import { convertToPinyin } from "../utils/pinyinUtils";
import { translationService } from "../utils/translationService";

interface AddVocabularyModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingWords: SavedWord[];
  onWordAdded: (newWord: SavedWord) => void;
}

export const AddVocabularyModal: React.FC<AddVocabularyModalProps> = ({
  isOpen,
  onClose,
  existingWords = [],
  onWordAdded,
}) => {
  const [hanzi, setHanzi] = useState("");
  const [pinyin, setPinyin] = useState("");
  const [definition, setDefinition] = useState("");
  const [notes, setNotes] = useState("");
  const [sentenceContext, setSentenceContext] = useState("");
  
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isTranslating, setIsTranslating] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasManuallyEditedPinyin, setHasManuallyEditedPinyin] = useState(false);

  const hanziInputRef = useRef<HTMLInputElement>(null);

  // Reset form state on open
  useEffect(() => {
    if (isOpen) {
      setHanzi("");
      setPinyin("");
      setDefinition("");
      setNotes("");
      setSentenceContext("");
      setValidationError(null);
      setIsTranslating(false);
      setIsSubmitting(false);
      setHasManuallyEditedPinyin(false);
      setTimeout(() => {
        hanziInputRef.current?.focus();
      }, 80);
    }
  }, [isOpen]);

  // Handle Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  // Auto-generate pinyin when Hanzi changes unless user manually edited pinyin
  const handleHanziChange = (value: string) => {
    setHanzi(value);
    setValidationError(null);

    const clean = value.trim();
    if (clean && !hasManuallyEditedPinyin) {
      const generated = convertToPinyin(clean);
      if (generated) {
        setPinyin(generated);
      }
    }
  };

  // Quick AI / Built-in auto-translate lookup for English definition
  const handleAutoTranslate = async () => {
    const cleanWord = hanzi.trim();
    if (!cleanWord) {
      setValidationError("Please enter Hanzi characters first before translating.");
      return;
    }
    setIsTranslating(true);
    setValidationError(null);
    try {
      const trans = await translationService.translate(cleanWord);
      if (trans && trans.trim()) {
        setDefinition(trans.trim());
      } else {
        setValidationError("Could not automatically retrieve translation. Please type a definition.");
      }
    } catch (e: any) {
      setValidationError("Translation service unavailable. Please enter the English definition manually.");
    } finally {
      setIsTranslating(false);
    }
  };

  // Validate inputs
  const validateForm = (): string | null => {
    const cleanHanzi = hanzi.trim();
    const cleanPinyin = pinyin.trim();
    const cleanDefinition = definition.trim();

    // 1. Non-whitespace validation
    if (!cleanHanzi) {
      return "Hanzi (Chinese Characters) is required and cannot be empty or only whitespace.";
    }
    if (!cleanPinyin) {
      return "Pinyin is required and cannot be empty or only whitespace.";
    }
    if (!cleanDefinition) {
      return "English Definition is required and cannot be empty or only whitespace.";
    }

    // 2. Duplicate Hanzi validation
    const duplicate = existingWords.find(
      (w) => w && typeof w.word === "string" && w.word.trim().toLowerCase() === cleanHanzi.toLowerCase()
    );
    if (duplicate) {
      return `Duplicate Hanzi: A vocabulary entry for '${cleanHanzi}' already exists in your Saved Vocabulary.`;
    }

    return null;
  };

  // Submit and execute atomic SQLite insert into saved_vocabulary
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errorMsg = validateForm();
    if (errorMsg) {
      setValidationError(errorMsg);
      return;
    }

    setValidationError(null);
    setIsSubmitting(true);

    const cleanHanzi = hanzi.trim();
    const cleanPinyin = pinyin.trim();
    const cleanDefinition = definition.trim();
    const cleanNotes = notes.trim();
    const cleanContext = sentenceContext.trim();

    try {
      // Execute atomic SQLite insert against server-side saved_vocabulary table
      const res = await fetch("/api/vocabulary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          word: cleanHanzi,
          pinyin: cleanPinyin,
          meaning: cleanDefinition,
          englishTranslation: cleanDefinition,
          notes: cleanNotes || undefined,
          sentenceContext: cleanContext || undefined,
        }),
      });

      const responseData = await res.json().catch(() => ({}));

      if (!res.ok || responseData.success === false) {
        throw new Error(
          responseData.error ||
          responseData.message ||
          `Failed to insert word into database (HTTP ${res.status})`
        );
      }

      // Construct fresh SavedWord object
      const newWord: SavedWord = {
        id: responseData.word?.id || `vocab_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        word: cleanHanzi,
        pinyin: cleanPinyin,
        meaning: cleanDefinition,
        englishTranslation: cleanDefinition,
        notes: cleanNotes || undefined,
        sentenceContext: cleanContext || undefined,
        dateAdded: responseData.word?.dateAdded || Date.now(),
        enabled: true,
        isEnabled: true,
      };

      // Cache translation into translationService
      translationService.setCached(cleanHanzi, cleanDefinition);

      // Trigger dynamic refresh of list view
      onWordAdded(newWord);
      onClose();
    } catch (err: any) {
      console.error("[AddVocabularyModal] Atomic insert error:", err);
      setValidationError(err.message || "Failed to execute atomic insert into saved_vocabulary.");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Tone vowels insertion shortcuts
  const toneShortcuts = ["ā", "á", "ǎ", "à", "ē", "é", "ě", "è", "ī", "í", "ǐ", "ì", "ō", "ó", "ǒ", "ò", "ū", "ú", "ǔ", "ù", "ǖ", "ǘ", "ǚ", "ǜ"];

  const insertToneChar = (char: string) => {
    setHasManuallyEditedPinyin(true);
    setPinyin((prev) => prev + char);
  };

  if (!isOpen) return null;
  if (typeof document === "undefined" || !document.body) return null;

  return createPortal(
    <div
      id="modal-add-vocabulary-backdrop"
      className="fixed inset-0 z-[100] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-150 cursor-pointer"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose();
      }}
    >
      <div
        id="modal-add-vocabulary"
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-6 max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4 my-auto animate-in zoom-in-95 duration-150 cursor-default"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-100 text-amber-600 dark:bg-amber-950/80 dark:text-amber-400 border border-amber-200/60 dark:border-amber-800/60">
              <Bookmark className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Add Vocabulary Word
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Insert a word atomically into saved_vocabulary
              </p>
            </div>
          </div>
          <button
            type="button"
            id="btn-close-add-vocab-modal"
            onClick={onClose}
            disabled={isSubmitting}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="Close add word modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Validation Error Alert */}
        {validationError && (
          <div
            id="alert-add-vocab-error"
            className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/80 text-rose-800 dark:text-rose-300 text-xs flex items-start gap-2 animate-in fade-in"
          >
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <span className="font-medium leading-relaxed">{validationError}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {/* Hanzi Input */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="input-vocab-hanzi"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300"
              >
                Hanzi (Chinese Characters) <span className="text-rose-500">*</span>
              </label>
              <span className="text-[10px] text-slate-400">Required • Non-whitespace</span>
            </div>
            <input
              ref={hanziInputRef}
              id="input-vocab-hanzi"
              type="text"
              required
              value={hanzi}
              onChange={(e) => handleHanziChange(e.target.value)}
              placeholder="e.g. 朋友, 学习, 喜欢"
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white placeholder-slate-400 outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500 font-medium transition-all"
            />
          </div>

          {/* Pinyin Input */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="input-vocab-pinyin"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300"
              >
                Pinyin <span className="text-rose-500">*</span>
              </label>
              <span className="text-[10px] text-slate-400 font-mono">e.g. péng you</span>
            </div>
            <input
              id="input-vocab-pinyin"
              type="text"
              required
              value={pinyin}
              onChange={(e) => {
                setHasManuallyEditedPinyin(true);
                setPinyin(e.target.value);
                setValidationError(null);
              }}
              placeholder="e.g. péng you"
              className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white placeholder-slate-400 outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500 font-mono transition-all"
            />
            {/* Quick Tone Helper Pills */}
            <div className="flex items-center gap-1 mt-1.5 overflow-x-auto py-1 scrollbar-none">
              <span className="text-[10px] text-slate-400 font-semibold shrink-0 mr-1">Tones:</span>
              {toneShortcuts.slice(0, 12).map((char) => (
                <button
                  key={char}
                  type="button"
                  onClick={() => insertToneChar(char)}
                  className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-slate-700 dark:text-slate-300 hover:text-amber-800 text-[11px] font-mono transition-colors shrink-0 cursor-pointer"
                >
                  {char}
                </button>
              ))}
            </div>
          </div>

          {/* English Definition Input */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="input-vocab-definition"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300"
              >
                English Definition <span className="text-rose-500">*</span>
              </label>
              <button
                type="button"
                id="btn-vocab-auto-translate"
                onClick={handleAutoTranslate}
                disabled={isTranslating || !hanzi.trim()}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-600 dark:text-amber-400 hover:underline disabled:opacity-50 cursor-pointer"
              >
                {isTranslating ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Sparkles className="w-3 h-3" />
                )}
                <span>Auto-Lookup</span>
              </button>
            </div>
            <textarea
              id="input-vocab-definition"
              rows={2}
              required
              value={definition}
              onChange={(e) => {
                setDefinition(e.target.value);
                setValidationError(null);
              }}
              placeholder="e.g. friend / pal / companion"
              className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white placeholder-slate-400 outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500 transition-all resize-none"
            />
          </div>

          {/* Optional Sentence Context & Notes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <div>
              <label
                htmlFor="input-vocab-context"
                className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1"
              >
                Example Sentence (Optional)
              </label>
              <input
                id="input-vocab-context"
                type="text"
                value={sentenceContext}
                onChange={(e) => setSentenceContext(e.target.value)}
                placeholder="e.g. 他是我的好朋友。"
                className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white placeholder-slate-400 outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500 transition-all"
              />
            </div>
            <div>
              <label
                htmlFor="input-vocab-notes"
                className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1"
              >
                Notes / Grammar (Optional)
              </label>
              <input
                id="input-vocab-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Noun, HSK 1"
                className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white placeholder-slate-400 outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500 transition-all"
              />
            </div>
          </div>

          {/* Modal Actions */}
          <div className="flex items-center gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              id="btn-cancel-add-vocab"
              onClick={onClose}
              disabled={isSubmitting}
              className="flex-1 py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              id="btn-submit-add-vocab"
              disabled={isSubmitting}
              className="flex-1 py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-600 active:bg-amber-700 text-white text-xs font-bold transition-all shadow-md shadow-amber-500/20 active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Inserting...</span>
                </>
              ) : (
                <>
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Word</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
