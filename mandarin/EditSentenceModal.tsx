import React, { useState, useEffect, useMemo } from "react";
import {
  X,
  Edit3,
  Sparkles,
  Languages,
  Loader2,
  Check,
  RotateCcw,
  Eye,
} from "lucide-react";
import { Sentence, WordItem } from "../types";
import {
  segmentMandarinText,
  convertToPinyin,
  getToneColorClass,
  groupWordsWithPunctuation,
  applyPinyinToWords,
  getSentenceImportIndex,
} from "../utils/pinyinUtils";
import { translationService } from "../utils/translationService";
import { lookupBuiltInDictionary } from "../utils/hskDictionary";
import { getCustomCompoundEntryByWord } from "../utils/mandarinDictionary";

interface EditSentenceModalProps {
  sentence: Sentence | null;
  sentenceIndex?: number;
  isOpen?: boolean;
  onClose: () => void;
  onSave: (
    sentenceId: string,
    newText: string,
    newPinyin?: string,
    newTranslation?: string,
    newNotes?: string,
    chapterNumber?: string,
    classNumber?: string,
    originalText?: string
  ) => void;
}

export const EditSentenceModal: React.FC<EditSentenceModalProps> = ({
  sentence,
  sentenceIndex,
  isOpen = true,
  onClose,
  onSave,
}) => {
  const [chineseText, setChineseText] = useState("");
  const [pinyinText, setPinyinText] = useState("");
  const [englishTranslation, setEnglishTranslation] = useState("");
  const [isTranslating, setIsTranslating] = useState(false);
  const [autoPinyinSynced, setAutoPinyinSynced] = useState(true);

  // Word English translations cache & async loader for live word preview pills
  const [wordTranslations, setWordTranslations] = useState<Record<string, string>>({});
  const [loadingWordsMap, setLoadingWordsMap] = useState<Record<string, boolean>>({});

  const cleanWordMeaning = (text: string): string => {
    if (!text) return "";
    let clean = text.trim();
    clean = clean.replace(/[\u4e00-\u9fa5]/g, "").trim();
    clean = clean.replace(/^[•\-\:\s]+/, "").trim();
    clean = clean
      .replace(/\s*\((?:Role \/ Title|Filtered Word|Saved Vocab|Read-only)\)/gi, "")
      .trim();
    clean = clean.replace(/^[,;\s]+|[,;\s]+$/g, "").trim();
    const firstPart = clean.split(/[;/]/)[0].trim();
    if (firstPart && firstPart.length <= 26) {
      return firstPart;
    }
    if (clean.length > 26) {
      return clean.slice(0, 23) + "…";
    }
    return clean;
  };

  // Initialize state when modal opens
  useEffect(() => {
    if (sentence && isOpen) {
      const origText = sentence.text || (sentence.words ? sentence.words.map((w) => w.char).join("") : "");
      setChineseText(origText);
      setPinyinText(sentence.pinyin || convertToPinyin(origText));
      setEnglishTranslation(
        sentence.englishTranslation ||
        sentence.translation ||
        translationService.getCached(origText) ||
        ""
      );
      setAutoPinyinSynced(true);
      setIsTranslating(false);
    }
  }, [sentence, isOpen]);

  // Real-time preview of resegmented words for Chinese text with live Pinyin tone synchronization
  const previewWords: WordItem[] = useMemo(() => {
    if (!chineseText.trim()) return [];
    const baseWords = segmentMandarinText(chineseText.trim());
    return pinyinText.trim() ? applyPinyinToWords(baseWords, pinyinText.trim()) : baseWords;
  }, [chineseText, pinyinText]);

  // Sync English translations for preview words whenever previewWords or sentence changes
  useEffect(() => {
    if (!previewWords || previewWords.length === 0) {
      setWordTranslations({});
      return;
    }

    const initialMap: Record<string, string> = {};

    previewWords.forEach((w) => {
      const c = w.char;
      if (!c) return;

      // 1. Check custom compound dictionary
      const custom = getCustomCompoundEntryByWord(c);
      if (custom && custom.englishTranslation && custom.englishTranslation.trim()) {
        initialMap[c] = cleanWordMeaning(custom.englishTranslation);
        return;
      }

      // 2. Check instant in-memory & local cache
      const cached = translationService.getCached(c);
      if (cached && cached !== "Mandarin Character" && cached !== "Mandarin Word") {
        initialMap[c] = cleanWordMeaning(cached);
        return;
      }

      // 3. Check built-in HSK dictionary
      const builtIn = lookupBuiltInDictionary(c);
      if (builtIn && builtIn !== "Mandarin Character" && builtIn !== "Mandarin Word") {
        initialMap[c] = cleanWordMeaning(builtIn);
        return;
      }

      // 4. Check existing sentence.words meaning if available
      const origWord = sentence?.words?.find((sw) => sw.char === c);
      if (origWord?.meaning && origWord.meaning !== "Mandarin Character" && origWord.meaning !== "Mandarin Word") {
        initialMap[c] = cleanWordMeaning(origWord.meaning);
        return;
      }

      // 5. Check w.meaning
      if (w.meaning && w.meaning !== "Mandarin Character" && w.meaning !== "Mandarin Word") {
        initialMap[c] = cleanWordMeaning(w.meaning);
        return;
      }
    });

    setWordTranslations(initialMap);

    // 6. Fetch any missing translations asynchronously
    previewWords.forEach((w) => {
      const c = w.char;
      if (!c || initialMap[c]) return;

      setLoadingWordsMap((prev) => ({ ...prev, [c]: true }));
      translationService
        .lookupWord(c)
        .then((res) => {
          if (res?.translation && res.translation !== "Mandarin Character" && res.translation !== "Mandarin Word") {
            const cleaned = cleanWordMeaning(res.translation);
            setWordTranslations((prev) => ({
              ...prev,
              [c]: cleaned,
            }));
          }
        })
        .catch(() => {})
        .finally(() => {
          setLoadingWordsMap((prev) => ({ ...prev, [c]: false }));
        });
    });
  }, [previewWords, sentence]);

  // Handle Chinese text change and optionally update Pinyin automatically
  const handleChineseChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setChineseText(val);
    if (autoPinyinSynced && val.trim()) {
      setPinyinText(convertToPinyin(val));
    }
  };

  // Regenerate Pinyin manually
  const handleRegeneratePinyin = () => {
    if (!chineseText.trim()) return;
    const generated = convertToPinyin(chineseText);
    setPinyinText(generated);
    setAutoPinyinSynced(true);
  };

  // Auto-translate using AI / translation engine
  const handleAutoTranslate = async () => {
    const clean = chineseText.trim();
    if (!clean) return;
    setIsTranslating(true);
    try {
      const result = await translationService.translate(clean);
      if (result && result.trim()) {
        setEnglishTranslation(result.trim());
      }
    } catch (err) {
      console.warn("Auto translation in edit sentence failed:", err);
    } finally {
      setIsTranslating(false);
    }
  };

  // Handle submit / save
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sentence || !chineseText.trim()) return;

    const orig = sentence.text || (sentence.words ? sentence.words.map((w) => w.char).join("") : "");
    onSave(
      sentence.id,
      chineseText.trim(),
      pinyinText.trim() || undefined,
      englishTranslation.trim() || undefined,
      sentence.notes,
      sentence.chapterNumber ? String(sentence.chapterNumber) : undefined,
      sentence.classNumber ? String(sentence.classNumber) : undefined,
      orig
    );
    onClose();
  };

  // Handle keyboard shortcut: Ctrl+Enter or Cmd+Enter to save, Esc to close
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      handleSubmit(e);
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  if (!isOpen || !sentence) return null;

  const displayIndex = getSentenceImportIndex(sentence, sentenceIndex);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/65 backdrop-blur-xs animate-in fade-in duration-200 overflow-y-auto"
      onClick={onClose}
      onKeyDown={handleKeyDown}
    >
      <div
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-xl sm:max-w-2xl w-full shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200 my-auto flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-2xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/80 flex items-center justify-center text-rose-600 dark:text-rose-400">
              <Edit3 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <span>Edit Sentence #{displayIndex}</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Modify Chinese characters, tones, Pinyin, and English translation
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            title="Close (Esc)"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4 sm:space-y-5 overflow-y-auto">
          {/* 1. Mandarin Sentence Text Area */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="edit-chinese-text"
                className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5"
              >
                <span>Mandarin Text (Chinese Characters)</span>
                <span className="text-rose-500">*</span>
              </label>
              <span className="text-[11px] font-mono text-slate-400">
                {chineseText.trim().length} characters
              </span>
            </div>
            <textarea
              id="edit-chinese-text"
              value={chineseText}
              onChange={handleChineseChange}
              placeholder="Enter Chinese characters (e.g. 你好，我是李明。)"
              rows={3}
              required
              className="w-full px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-base sm:text-lg font-medium focus:outline-hidden focus:ring-2 focus:ring-rose-500/50 focus:border-rose-500 resize-none transition-all"
              autoFocus
            />
          </div>

          {/* 2. Live Word Segmentation & Tone Preview */}
          {previewWords.length > 0 && (
            <div className="p-3 sm:p-3.5 rounded-2xl bg-rose-50/40 dark:bg-rose-950/20 border border-rose-200/60 dark:border-rose-800/40 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-bold text-rose-700 dark:text-rose-300 uppercase tracking-wider">
                <div className="flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5" />
                  <span>Live Segmentation & Tone Preview</span>
                </div>
                <span className="text-[10px] font-medium normal-case text-slate-500 dark:text-slate-400">
                  Hanzi • Pinyin • English
                </span>
              </div>
              <div className="flex flex-wrap items-end gap-x-2 gap-y-2.5">
                {groupWordsWithPunctuation(previewWords).map((unit) => {
                  if (unit.isStandalonePunctuation && unit.standaloneText) {
                    return (
                      <span
                        key={unit.id}
                        className="text-base sm:text-lg font-medium text-slate-600 dark:text-slate-400 select-none mb-1.5"
                      >
                        {unit.standaloneText}
                      </span>
                    );
                  }
                  if (!unit.word) return null;
                  const word = unit.word;
                  const translation = wordTranslations[word.char];
                  const isLoadingWord = loadingWordsMap[word.char];

                  return (
                    <div key={unit.id} className="inline-flex items-end shrink-0">
                      {unit.leadingPunctuation && (
                        <span className="text-base sm:text-lg text-slate-600 dark:text-slate-400 select-none mr-0.5 mb-1.5">
                          {unit.leadingPunctuation}
                        </span>
                      )}
                      {/* Three-line vertical stack: Hanzi at top, Pinyin in middle, English Translation at bottom */}
                      <div
                        className="flex flex-col items-center justify-between bg-white dark:bg-slate-800/90 px-2 py-1.5 rounded-xl border border-slate-200/70 dark:border-slate-700/60 shadow-2xs min-w-[56px] sm:min-w-[62px] max-w-[130px] text-center transition-all"
                        title={
                          translation
                            ? `${word.char} (${word.pinyin || ""}): ${translation}`
                            : `${word.char} (${word.pinyin || ""})`
                        }
                      >
                        {/* 1. Hanzi at the top */}
                        <span className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-tight break-words">
                          {word.char}
                        </span>

                        {/* 2. Pinyin in the middle */}
                        <span
                          className={`text-[10px] sm:text-xs font-sans font-bold leading-tight my-0.5 ${getToneColorClass(
                            word.toneNumber
                          )}`}
                        >
                          {word.pinyin || " "}
                        </span>

                        {/* 3. English Translation at the bottom */}
                        <span className="text-[10px] sm:text-[11px] font-medium text-slate-600 dark:text-slate-300 leading-tight truncate max-w-full px-0.5">
                          {translation || (isLoadingWord ? "..." : "—")}
                        </span>
                      </div>
                      {unit.trailingPunctuation && (
                        <span className="text-base sm:text-lg text-slate-600 dark:text-slate-400 select-none ml-0.5 mb-1.5">
                          {unit.trailingPunctuation}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 3. Pinyin Input Field & Regenerate Button */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="edit-pinyin-text"
                className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5"
              >
                <span>Pinyin (Toned Pronunciation)</span>
              </label>
              <button
                type="button"
                onClick={handleRegeneratePinyin}
                className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 flex items-center gap-1 cursor-pointer"
                title="Auto-regenerate Pinyin with tone marks from Chinese text"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Regenerate Pinyin</span>
              </button>
            </div>
            <input
              id="edit-pinyin-text"
              type="text"
              value={pinyinText}
              onChange={(e) => {
                setPinyinText(e.target.value);
                setAutoPinyinSynced(false);
              }}
              placeholder="e.g. Nǐ hǎo, wǒ shì Lǐ Míng."
              className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-sm font-sans focus:outline-hidden focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500 transition-all"
            />
          </div>

          {/* 4. English Translation Field & Auto-Translate Button */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="edit-english-translation"
                className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5"
              >
                <Languages className="w-3.5 h-3.5 text-sky-500" />
                <span>English Translation</span>
              </label>
              <button
                type="button"
                onClick={handleAutoTranslate}
                disabled={isTranslating || !chineseText.trim()}
                className="text-[11px] font-bold text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 disabled:opacity-50 flex items-center gap-1 cursor-pointer"
                title="Auto-translate current Chinese text"
              >
                {isTranslating ? (
                  <>
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>Translating...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3 h-3" />
                    <span>Auto-Translate</span>
                  </>
                )}
              </button>
            </div>
            <input
              id="edit-english-translation"
              type="text"
              value={englishTranslation}
              onChange={(e) => setEnglishTranslation(e.target.value)}
              placeholder="e.g. Hello, I am Li Ming."
              className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-sm focus:outline-hidden focus:ring-2 focus:ring-sky-500/50 focus:border-sky-500 transition-all"
            />
          </div>

          {/* Modal Footer Actions */}
          <div className="flex items-center justify-between pt-4 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!chineseText.trim()}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-rose-600 to-rose-700 hover:from-rose-700 hover:to-rose-800 disabled:opacity-50 text-white text-xs sm:text-sm font-bold shadow-md shadow-rose-600/30 transition-all hover:scale-105 active:scale-95 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>Save Changes</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
