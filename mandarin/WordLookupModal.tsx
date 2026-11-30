import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  X,
  Volume2,
  Bookmark,
  Check,
  Languages,
  Loader2,
  Edit2,
  Pencil,
  RefreshCw,
  Sparkles,
  Filter,
  BookMarked,
  Trash2,
  Mic,
  Copy,
  Ban,
  ExternalLink,
} from "lucide-react";
import { WordItem, SavedWord, Sentence, CharDetail, CompoundDictLaunchContext } from "../types";
import { ttsEngine } from "../utils/speechSynthesis";
import {
  getToneBgClass,
  getToneName,
  getToneColorClass,
  convertToPinyin,
  getToneNumber,
  segmentMandarinText,
  groupWordsWithPunctuation,
  formatCompoundWordPinyin,
} from "../utils/pinyinUtils";
import { translationService } from "../utils/translationService";
import { lookupBuiltInDictionary } from "../utils/hskDictionary";
import {
  getCustomCompoundEntryByWord,
  saveCustomCompoundEntry,
  updateCustomCompoundTranslation,
} from "../utils/mandarinDictionary";
import { getSafeExternalHref } from "../utils/cloudImportUtils";

interface WordLookupModalProps {
  wordItem: WordItem | null;
  sentenceContext?: string;
  onClose: () => void;
  onSaveWord?: (word: SavedWord) => void;
  onUpdateWord?: (word: SavedWord) => void;
  onDeleteSavedWord?: (wordId?: string, wordChar?: string) => void;
  onGlobalTranslationUpdate?: (word: string, newTranslation: string) => void;
  existingSavedWord?: SavedWord | null;
  isSaved?: boolean;
  onFilterByWord?: (word: string) => void;
  onOpenCompoundDict?: (wordOrContext?: string | CompoundDictLaunchContext) => void;
  onRemoveCustomCompound?: (word: string) => void;
  activeLessonSentences?: Sentence[];
  onOpenPronunciationStudio?: (sentence: Sentence) => void;
  suppressAutoPlay?: boolean;
}

export const WordLookupModal: React.FC<WordLookupModalProps> = ({
  wordItem,
  sentenceContext,
  onClose,
  onSaveWord,
  onUpdateWord,
  onDeleteSavedWord,
  onGlobalTranslationUpdate,
  existingSavedWord,
  isSaved = false,
  onFilterByWord,
  onOpenCompoundDict,
  onRemoveCustomCompound,
  activeLessonSentences = [],
  onOpenPronunciationStudio,
  suppressAutoPlay = false,
}) => {
  const [translation, setTranslation] = useState<string>("");
  const [editTranslationValue, setEditTranslationValue] = useState<string>("");
  const [isLoadingTranslation, setIsLoadingTranslation] = useState(false);
  const [isEditingTranslation, setIsEditingTranslation] = useState(false);
  const [isSavedFeedbackTranslation, setIsSavedFeedbackTranslation] = useState(false);
  const [contextTranslation, setContextTranslation] = useState<string>("");
  const [isLoadingContextTrans, setIsLoadingContextTrans] = useState(false);
  const [showSavedFeedback, setShowSavedFeedback] = useState(false);
  const [lookupLatency, setLookupLatency] = useState<number | null>(null);
  const [lookupSource, setLookupSource] = useState<string>("instant");
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [isCopiedWord, setIsCopiedWord] = useState(false);
  const [isCopiedPinyin, setIsCopiedPinyin] = useState(false);
  const [compoundUpdateTick, setCompoundUpdateTick] = useState(0);
  const editInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleCompoundUpdated = () => {
      setCompoundUpdateTick((t) => t + 1);
    };
    window.addEventListener("mandarin_custom_compounds_updated", handleCompoundUpdated);
    window.addEventListener("mandarin_word_translation_updated", handleCompoundUpdated);
    return () => {
      window.removeEventListener("mandarin_custom_compounds_updated", handleCompoundUpdated);
      window.removeEventListener("mandarin_word_translation_updated", handleCompoundUpdated);
    };
  }, []);

  const existingCompoundEntry = useMemo(() => {
    if (!wordItem?.char) return undefined;
    return getCustomCompoundEntryByWord(wordItem.char, true);
  }, [wordItem?.char, compoundUpdateTick]);

  // Compound-separated Hanzi + centered Pinyin word units for Sentence Context
  const sentenceContextWordUnits = useMemo(() => {
    const rawText = (sentenceContext || "").trim();
    if (!rawText) return [];

    const liveWords = segmentMandarinText(rawText);
    let displayWords: WordItem[] = liveWords;

    if (Array.isArray(activeLessonSentences) && activeLessonSentences.length > 0) {
      const matchingSentence = activeLessonSentences.find((s) => {
        const sText = (s.text || "").trim();
        if (sText && sText === rawText) return true;
        if (s.words && s.words.length > 0) {
          return s.words.map((w) => w.char).join("").trim() === rawText;
        }
        return false;
      });

      if (
        matchingSentence &&
        matchingSentence.words &&
        matchingSentence.words.length > 0 &&
        !matchingSentence.words.some((w) => w.detachedFromCompound)
      ) {
        const sentenceJoined = matchingSentence.words.map((w) => w.char).join("");
        const liveJoined = liveWords.map((w) => w.char).join("");
        if (sentenceJoined === liveJoined) {
          const sentenceSig = matchingSentence.words.map((w) => w.char).join("|");
          const liveSig = liveWords.map((w) => w.char).join("|");
          if (sentenceSig === liveSig) {
            displayWords = matchingSentence.words;
          }
        }
      }
    }

    return groupWordsWithPunctuation(displayWords);
  }, [sentenceContext, activeLessonSentences, compoundUpdateTick]);

  const handleCopyWord = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!wordItem?.char) return;
    try {
      navigator.clipboard.writeText(wordItem.char);
      setIsCopiedWord(true);
      setTimeout(() => setIsCopiedWord(false), 2000);
    } catch (err) {
      console.warn("Failed to copy word to clipboard", err);
    }
  };

  const handleCopyPinyin = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!wordItem?.pinyin) return;
    try {
      navigator.clipboard.writeText(wordItem.pinyin);
      setIsCopiedPinyin(true);
      setTimeout(() => setIsCopiedPinyin(false), 2000);
    } catch (err) {
      console.warn("Failed to copy pinyin to clipboard", err);
    }
  };

  // Selected word character breakdown for bucket container
  const displayCharDetails: CharDetail[] = useMemo(() => {
    if (!wordItem) return [];
    if (wordItem.charDetails && wordItem.charDetails.length > 1) {
      return wordItem.charDetails.map((cd) => {
        const py = cd.pinyin || convertToPinyin(cd.char);
        return {
          char: cd.char,
          pinyin: py,
          toneNumber: cd.toneNumber || getToneNumber(py),
        };
      });
    }
    if (wordItem.char && wordItem.char.length > 1) {
      return Array.from(wordItem.char).map((c) => {
        const py = convertToPinyin(c);
        return {
          char: c,
          pinyin: py,
          toneNumber: getToneNumber(py),
        };
      });
    }
    return [];
  }, [wordItem]);

  const [charTranslations, setCharTranslations] = useState<Record<string, string>>({});
  const [loadingCharMap, setLoadingCharMap] = useState<Record<string, boolean>>({});

  const cleanCharMeaning = (text: string): string => {
    if (!text) return "";
    let clean = text.trim();
    clean = clean.replace(/[\u4e00-\u9fa5]/g, "").trim();
    clean = clean.replace(/^[•\-\:\s]+/, "").trim();
    clean = clean
      .replace(/\s*\((?:Role \/ Title|Filtered Word|Saved Vocab|Read-only)\)/gi, "")
      .trim();
    clean = clean.replace(/^[,;\s]+|[,;\s]+$/g, "").trim();
    const firstPart = clean.split(/[;/]/)[0].trim();
    if (firstPart && firstPart.length <= 24) {
      return firstPart;
    }
    if (clean.length > 24) {
      return clean.slice(0, 21) + "…";
    }
    return clean;
  };

  useEffect(() => {
    if (!wordItem || displayCharDetails.length === 0) {
      setCharTranslations({});
      return;
    }

    const initialMap: Record<string, string> = {};

    displayCharDetails.forEach((cd) => {
      const c = cd.char;
      if (!c) return;

      // 1. Check custom compound dictionary
      const custom = getCustomCompoundEntryByWord(c);
      if (custom && custom.englishTranslation && custom.englishTranslation.trim()) {
        initialMap[c] = cleanCharMeaning(custom.englishTranslation);
        return;
      }

      // 2. Check instant in-memory & local cache
      const cached = translationService.getCached(c);
      if (cached && cached !== "Mandarin Character" && cached !== "Mandarin Word") {
        initialMap[c] = cleanCharMeaning(cached);
        return;
      }

      // 3. Check built-in HSK dictionary
      const builtIn = lookupBuiltInDictionary(c);
      if (builtIn && builtIn !== "Mandarin Character" && builtIn !== "Mandarin Word") {
        initialMap[c] = cleanCharMeaning(builtIn);
        return;
      }
    });

    setCharTranslations(initialMap);

    // 4. For any characters not found in instant caches, fetch asynchronously
    displayCharDetails.forEach((cd) => {
      const c = cd.char;
      if (!c || initialMap[c]) return;

      setLoadingCharMap((prev) => ({ ...prev, [c]: true }));
      translationService
        .lookupWord(c)
        .then((res) => {
          if (res?.translation && res.translation !== "Mandarin Character" && res.translation !== "Mandarin Word") {
            const cleaned = cleanCharMeaning(res.translation);
            setCharTranslations((prev) => ({
              ...prev,
              [c]: cleaned,
            }));
          }
        })
        .catch(() => {})
        .finally(() => {
          setLoadingCharMap((prev) => ({ ...prev, [c]: false }));
        });
    });
  }, [wordItem, displayCharDetails]);

  // Dynamically count all instances of the selected word within the active lesson's sentence cards
  const frequencyCount = useMemo(() => {
    if (!wordItem?.char) return 0;
    const target = wordItem.char.trim();
    if (!target) return 0;

    let count = 0;
    if (Array.isArray(activeLessonSentences) && activeLessonSentences.length > 0) {
      for (const s of activeLessonSentences) {
        if (s.words && Array.isArray(s.words) && s.words.length > 0) {
          for (const w of s.words) {
            if (w && typeof w.char === "string" && w.char.trim() === target) {
              count++;
            }
          }
        } else if (s.text) {
          let pos = 0;
          while ((pos = s.text.indexOf(target, pos)) !== -1) {
            count++;
            pos += target.length;
          }
        }
      }

      // Substring fallback across full sentence text if token matching didn't yield matches
      if (count === 0) {
        for (const s of activeLessonSentences) {
          const fullText =
            s.words && Array.isArray(s.words) && s.words.length > 0
              ? s.words.map((w) => (typeof w?.char === "string" ? w.char : "")).join("")
              : (s.text || "");
          let pos = 0;
          while ((pos = fullText.indexOf(target, pos)) !== -1) {
            count++;
            pos += target.length;
          }
        }
      }
    }

    if (count === 0 && sentenceContext && sentenceContext.includes(target)) {
      count = 1;
    }

    return count;
  }, [wordItem?.char, activeLessonSentences, sentenceContext]);

  // Focus and select text in input when entering edit mode (opens device keyboard)
  useEffect(() => {
    if (isEditingTranslation) {
      const timer = setTimeout(() => {
        if (editInputRef.current) {
          editInputRef.current.focus();
          editInputRef.current.select();
        }
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [isEditingTranslation]);

  const handleStartEditingTranslation = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setEditTranslationValue(translation);
    setIsEditingTranslation(true);
    setTimeout(() => {
      if (editInputRef.current) {
        editInputRef.current.focus();
        editInputRef.current.select();
      }
    }, 50);
  };

  // Initialize and load translation when wordItem changes
  useEffect(() => {
    if (!wordItem) {
      setTranslation("");
      setEditTranslationValue("");
      setIsEditingTranslation(false);
      setLookupLatency(null);
      return;
    }

    // Do not overwrite user's actively typed edit
    if (isEditingTranslation) {
      return;
    }

    const startTime = performance.now();

    // 1. Check Custom Compound Dictionary entry
    const customEntry = getCustomCompoundEntryByWord(wordItem.char);
    if (customEntry && customEntry.englishTranslation && customEntry.englishTranslation.trim()) {
      const customTrans = customEntry.englishTranslation.trim();
      setTranslation(customTrans);
      setEditTranslationValue(customTrans);
      translationService.setCached(wordItem.char, customTrans);
      setLookupLatency(Math.round(performance.now() - startTime));
      setLookupSource("Custom Dictionary");
      return;
    }

    // 2. Check existing saved word in vocabulary notebook
    if (existingSavedWord && (existingSavedWord.englishTranslation || existingSavedWord.meaning)) {
      const existing = existingSavedWord.englishTranslation || existingSavedWord.meaning;
      if (existing && existing !== "Mandarin Character" && existing !== "Mandarin Word") {
        setTranslation(existing);
        setEditTranslationValue(existing);
        setLookupLatency(Math.round(performance.now() - startTime));
        setLookupSource("Saved Vocab");
        return;
      }
    }

    // 3. Check instant synchronous cache / built-in dictionary in local database
    const cached = translationService.getCached(wordItem.char);
    if (cached && cached !== "Mandarin Character" && cached !== "Mandarin Word") {
      setTranslation(cached);
      setEditTranslationValue(cached);
      setLookupLatency(Math.max(1, Math.round(performance.now() - startTime)));
      setLookupSource("Local Database");
      return;
    }

    // 4. Check wordItem meaning if already populated
    if (wordItem.meaning && wordItem.meaning !== "Mandarin Character" && wordItem.meaning !== "Mandarin Word") {
      setTranslation(wordItem.meaning);
      setEditTranslationValue(wordItem.meaning);
      setLookupLatency(Math.round(performance.now() - startTime));
      setLookupSource("Dictionary");
      return;
    }

    // 5. Fetch English translation via high-speed multi-tier lookup (sub-300ms)
    let isMounted = true;
    setIsLoadingTranslation(true);

    translationService
      .lookupWord(wordItem.char)
      .then((res) => {
        if (isMounted) {
          if (res.translation && res.translation.trim()) {
            const resolved = res.translation.trim();
            setTranslation(resolved);
            setEditTranslationValue(resolved);
            setLookupLatency(res.latencyMs);
            setLookupSource(
              res.source === "builtin"
                ? "Built-in Dict"
                : res.source === "memory"
                ? "Memory Cache"
                : res.source === "cached_network"
                ? "Prefetched"
                : "Fast Query"
            );
          } else {
            const fallback = wordItem.meaning || "Mandarin Word";
            setTranslation(fallback);
            setEditTranslationValue(fallback);
            setLookupLatency(res.latencyMs);
            setLookupSource("Fast Query");
          }
        }
      })
      .catch(() => {
        if (isMounted) {
          const fallback = wordItem.meaning || "Mandarin Word";
          setTranslation(fallback);
          setEditTranslationValue(fallback);
          setLookupLatency(Math.round(performance.now() - startTime));
          setLookupSource("Fallback");
        }
      })
      .finally(() => {
        if (isMounted) {
          setIsLoadingTranslation(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [wordItem?.char, wordItem?.pinyin, wordItem?.meaning, existingSavedWord, compoundUpdateTick]);

  // Load context sentence translation if present
  useEffect(() => {
    if (!sentenceContext) {
      setContextTranslation("");
      return;
    }

    const cachedContext = translationService.getCached(sentenceContext);
    if (cachedContext) {
      setContextTranslation(cachedContext);
      return;
    }
  }, [sentenceContext]);

  // Automatically play Mandarin word pronunciation immediately upon opening
  useEffect(() => {
    if (!wordItem?.char || suppressAutoPlay) return;

    setIsPlayingAudio(true);
    const timer = setTimeout(() => {
      ttsEngine.speak(wordItem.char, {
        rate: 0.8,
        onStart: () => setIsPlayingAudio(true),
        onEnd: () => setIsPlayingAudio(false),
        onError: () => setIsPlayingAudio(false),
      });
    }, 60);

    return () => {
      clearTimeout(timer);
      if (ttsEngine.isSpeaking()) {
        ttsEngine.stop();
      }
      setIsPlayingAudio(false);
    };
  }, [wordItem?.char]);

  if (!wordItem) return null;

  const handleClose = () => {
    if (
      isEditingTranslation &&
      editTranslationValue.trim() &&
      editTranslationValue.trim() !== translation
    ) {
      handleSaveTranslationEdit(editTranslationValue);
    }
    if (ttsEngine.isSpeaking()) {
      ttsEngine.stop();
    }
    setIsPlayingAudio(false);
    onClose();
  };

  const handleSpeakWord = () => {
    if (!wordItem?.char) return;
    setIsPlayingAudio(true);
    ttsEngine.speak(wordItem.char, {
      rate: 0.8,
      onStart: () => setIsPlayingAudio(true),
      onEnd: () => setIsPlayingAudio(false),
      onError: () => setIsPlayingAudio(false),
    });
  };

  const handlePracticeWord = () => {
    if (!wordItem?.char) return;

    if (ttsEngine.isSpeaking()) {
      ttsEngine.stop();
    }
    setIsPlayingAudio(false);

    const resolvedTranslation =
      translation.trim() ||
      wordItem.meaning?.trim() ||
      translationService.getCached(wordItem.char) ||
      "Mandarin Word";

    const refAudio =
      (existingSavedWord as any)?.audioUrl || (wordItem as any)?.audioUrl;

    const referenceAudioPayload = {
      text: wordItem.char,
      pinyin: wordItem.pinyin,
      translation: resolvedTranslation,
      rate: 0.8,
      audioUrl: refAudio,
      source: "word_detail",
    };

    const studioSentencePayload: Sentence = {
      id: `word-practice-${wordItem.char}-${Date.now()}`,
      index: 0,
      text: wordItem.char,
      pinyin: wordItem.pinyin,
      words:
        wordItem.charDetails && wordItem.charDetails.length > 0
          ? wordItem.charDetails.map((cd, i) => ({
              char: cd.char,
              pinyin: cd.pinyin,
              toneNumber: cd.toneNumber,
              startIndex: i,
              endIndex: i + 1,
            }))
          : [
              {
                char: wordItem.char,
                pinyin: wordItem.pinyin,
                toneNumber: wordItem.toneNumber,
                meaning: resolvedTranslation,
                charDetails: wordItem.charDetails,
              },
            ],
      translation: resolvedTranslation,
      englishTranslation: resolvedTranslation,
      notes: sentenceContext ? `From sentence: "${sentenceContext}"` : undefined,
      referenceAudio: typeof refAudio === "string" ? refAudio : undefined,
      referenceAudioPayload,
    };

    if (onOpenPronunciationStudio) {
      onOpenPronunciationStudio(studioSentencePayload);
    }

    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("mandarin_open_pronunciation_studio", {
          detail: studioSentencePayload,
        })
      );
    }

    onClose();
  };

  const handleSaveTranslationEdit = (newText: string) => {
    if (!wordItem?.char) return;
    const clean = (newText || "").trim() || wordItem.meaning || "Mandarin Word";

    // 1. Update component states
    setTranslation(clean);
    setEditTranslationValue(clean);
    setIsEditingTranslation(false);
    wordItem.meaning = clean;

    // 2. Persist to local database translation cache (localStorage mandarin_translation_cache_v2)
    translationService.setCached(wordItem.char, clean);

    // 3. Reactively sync to backend server translation cache
    fetch("/api/translation/update-cache", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        newText: wordItem.char,
        translation: clean,
      }),
    }).catch(() => {});

    // 4. Update Custom Compound Dictionary entries across the application
    updateCustomCompoundTranslation(wordItem.char, clean);
    const customEntry = getCustomCompoundEntryByWord(wordItem.char, true);
    if (customEntry) {
      saveCustomCompoundEntry({
        ...customEntry,
        englishTranslation: clean,
      });
    }

    // 5. Update saved vocabulary notebook entry if exists
    if (existingSavedWord && onUpdateWord) {
      onUpdateWord({
        ...existingSavedWord,
        word: wordItem.char,
        pinyin: wordItem.pinyin,
        meaning: clean,
        englishTranslation: clean,
        sentenceContext: sentenceContext || existingSavedWord.sentenceContext,
      });
    }

    // 6. GLOBAL CASCADE: Trigger global application-wide database and state update across
    // all sentence cards, compound dictionary entries, and saved vocabulary records
    if (onGlobalTranslationUpdate) {
      onGlobalTranslationUpdate(wordItem.char, clean);
    }

    // Broadcast window events for real-time reactivity across any listening components
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("mandarin_word_translation_updated", {
          detail: { word: wordItem.char, translation: clean },
        })
      );
      window.dispatchEvent(
        new CustomEvent("mandarin_custom_compounds_updated", {
          detail: { word: wordItem.char, translation: clean },
        })
      );
    }

    // 7. Visual feedback
    setIsSavedFeedbackTranslation(true);
    setTimeout(() => setIsSavedFeedbackTranslation(false), 2500);
  };

  const handleRefreshTranslation = async () => {
    if (!wordItem?.char) return;
    setIsLoadingTranslation(true);
    try {
      const res = await translationService.translate(wordItem.char);
      if (res && res.trim()) {
        const clean = res.trim();
        handleSaveTranslationEdit(clean);
      }
    } catch {
      // ignore
    } finally {
      setIsLoadingTranslation(false);
    }
  };

  const handleTranslateContext = async () => {
    if (!sentenceContext || isLoadingContextTrans) return;
    setIsLoadingContextTrans(true);
    try {
      const res = await translationService.translate(sentenceContext);
      if (res) {
        setContextTranslation(res);
      }
    } catch {
      // ignore
    } finally {
      setIsLoadingContextTrans(false);
    }
  };

  const handleSave = () => {
    const finalTranslation =
      (isEditingTranslation ? editTranslationValue : translation).trim() ||
      wordItem.meaning ||
      "Mandarin Word";

    if (isEditingTranslation) {
      setIsEditingTranslation(false);
    }
    setTranslation(finalTranslation);
    setEditTranslationValue(finalTranslation);
    wordItem.meaning = finalTranslation;

    // Trigger global cascade for any translation update
    handleSaveTranslationEdit(finalTranslation);

    if (existingSavedWord && onUpdateWord) {
      onUpdateWord({
        ...existingSavedWord,
        word: wordItem.char,
        pinyin: wordItem.pinyin,
        meaning: finalTranslation,
        englishTranslation: finalTranslation,
        sentenceContext: sentenceContext || existingSavedWord.sentenceContext,
      });
      setShowSavedFeedback(true);
      setTimeout(() => setShowSavedFeedback(false), 2000);
      return;
    }

    if (onSaveWord) {
      onSaveWord({
        id: `vocab-${Date.now()}`,
        word: wordItem.char,
        pinyin: wordItem.pinyin,
        meaning: finalTranslation,
        englishTranslation: finalTranslation,
        sentenceContext,
        dateAdded: Date.now(),
      });
      setShowSavedFeedback(true);
      setTimeout(() => setShowSavedFeedback(false), 2000);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          handleClose();
        }
      }}
    >
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-sm overflow-hidden animate-in fade-in zoom-in-95 duration-150 flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 bg-slate-50 dark:bg-slate-800/50">
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                id="header-word-detail-title"
                className="text-xs font-bold px-2.5 py-1 rounded-full bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 shrink-0"
              >
                {wordItem.isRoleOrTitle ? "Word Detail · Role/Title" : "Word Detail"}
              </span>
              {isSaved && (
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 flex items-center gap-1 shrink-0">
                  <Check className="w-3 h-3" />
                  <span>Saved</span>
                </span>
              )}
              {existingCompoundEntry?.excludeFromQuiz && (
                <span
                  id="badge-word-detail-quiz-excluded"
                  className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 flex items-center gap-1 shrink-0"
                  title="Excluded from all word quizzes and distractor pools"
                >
                  <Ban className="w-3 h-3" />
                  <span>Quiz Excluded</span>
                </span>
              )}
            </div>
            {/* Word frequency indicator directly below 'Word Detail' title header */}
            <p
              id="word-frequency-indicator"
              className="text-[11px] font-medium text-slate-500 dark:text-slate-400 pl-0.5"
            >
              Occurs {frequencyCount} time(s) in this lesson
            </p>
          </div>
          <button
            id="btn-close-word-lookup"
            onClick={handleClose}
            className="p-1.5 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer shrink-0 mt-0.5"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 overflow-y-auto space-y-4 text-center">
          {/* Main Large Character & Pinyin Display */}
          <div className="flex flex-col items-center justify-center">
            {/* Selected Pinyin Word with Adjacent Copy to Clipboard button */}
            <div className="flex items-center justify-center gap-1.5 mb-1 group">
              <span
                id="word-detail-pinyin-text"
                data-testid="word-detail-pinyin-text"
                className={`text-2xl sm:text-3xl font-extrabold font-sans text-rose-600 dark:text-rose-400 tracking-wide select-text ${
                  existingCompoundEntry?.excludeFromQuiz
                    ? "underline decoration-slate-300 dark:decoration-slate-500 decoration-2 underline-offset-4"
                    : ""
                }`}
              >
                {wordItem.pinyin}
              </span>
              <button
                id="btn-copy-pinyin-detail"
                data-testid="btn-copy-pinyin-detail"
                type="button"
                onClick={handleCopyPinyin}
                className={`p-1.5 sm:p-2 rounded-xl border transition-all cursor-pointer shadow-xs active:scale-95 shrink-0 flex items-center justify-center ${
                  isCopiedPinyin
                    ? "bg-emerald-50 dark:bg-emerald-950/80 border-emerald-300 dark:border-emerald-700 text-emerald-600 dark:text-emerald-400"
                    : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50/60 dark:hover:bg-slate-750"
                }`}
                title={isCopiedPinyin ? `Copied Pinyin "${wordItem.pinyin}"!` : `Copy Pinyin "${wordItem.pinyin}" to clipboard`}
                aria-label={`Copy Pinyin "${wordItem.pinyin}" to clipboard`}
              >
                {isCopiedPinyin ? (
                  <Check className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                )}
              </button>
            </div>
            <div className="relative flex items-center justify-center my-1.5 group">
              <div
                onClick={handleSpeakWord}
                title="Click to play Mandarin pronunciation"
                className="px-5 py-2 min-h-24 min-w-24 max-w-full rounded-2xl bg-slate-50 dark:bg-slate-800/80 border-2 border-slate-200 dark:border-slate-700 flex items-center justify-center text-4xl sm:text-5xl font-extrabold text-slate-900 dark:text-white shadow-inner tracking-wider cursor-pointer hover:border-rose-400 dark:hover:border-rose-500 transition-colors"
              >
                {wordItem.char}
              </div>
              <button
                id="btn-copy-word-detail"
                data-testid="btn-copy-word-detail"
                type="button"
                onClick={handleCopyWord}
                className={`ml-2 p-2 sm:p-2.5 rounded-xl border transition-all cursor-pointer shadow-xs active:scale-95 shrink-0 flex items-center justify-center ${
                  isCopiedWord
                    ? "bg-emerald-50 dark:bg-emerald-950/80 border-emerald-300 dark:border-emerald-700 text-emerald-600 dark:text-emerald-400"
                    : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-750"
                }`}
                title={isCopiedWord ? `Copied "${wordItem.char}"!` : `Copy "${wordItem.char}" to clipboard`}
                aria-label={`Copy Mandarin word "${wordItem.char}" to clipboard`}
              >
                {isCopiedWord ? (
                  <Check className="w-4 h-4 sm:w-4.5 sm:h-4.5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Copy className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
                )}
              </button>
            </div>
            <span
              className={`text-[11px] font-semibold px-3 py-1 rounded-full border ${getToneBgClass(
                wordItem.toneNumber
              )} mt-1 shadow-2xs`}
            >
              {wordItem.isRoleOrTitle ? "Unified Role / Title Token" : getToneName(wordItem.toneNumber)}
            </span>

            {/* Selected Word Breakdown Bucket Container */}
            {displayCharDetails.length > 1 && (
              <div
                id="word-detail-bucket-container"
                data-testid="word-detail-bucket-container"
                className="flex items-center justify-center gap-2 pt-2 flex-wrap"
              >
                {displayCharDetails.map((cd, idx) => {
                  const meaning = charTranslations[cd.char];
                  const isLoadingChar = loadingCharMap[cd.char];
                  const charPinyin = cd.pinyin || convertToPinyin(cd.char);
                  const charTone = cd.toneNumber || getToneNumber(charPinyin);
                  return (
                    <div
                      key={idx}
                      id={`selected-word-pill-${idx}`}
                      data-testid={`selected-word-pill-${idx}`}
                      onClick={() => ttsEngine.speak(cd.char)}
                      className="flex flex-col items-center justify-between px-2.5 sm:px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700/80 shadow-2xs min-w-[72px] sm:min-w-[76px] max-w-[130px] transition-all cursor-pointer hover:bg-slate-200/60 dark:hover:bg-slate-700/60 hover:border-slate-300 dark:hover:border-slate-600 active:scale-98"
                      title={
                        meaning
                          ? `${cd.char} (${charPinyin || ""}, Tone ${charTone}): ${meaning} • Click to listen`
                          : `${cd.char} (${charPinyin || ""}, Tone ${charTone}) • Click to listen`
                      }
                    >
                      {/* Line 1 (Top): Hanzi */}
                      <span className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100 leading-tight break-words">
                        {cd.char}
                      </span>

                      {/* Line 2 (Middle): Pinyin */}
                      <span
                        className={`text-[10px] sm:text-xs font-sans font-bold leading-tight my-0.5 ${getToneColorClass(
                          charTone
                        )}`}
                      >
                        {charPinyin || " "}
                      </span>

                      {/* Line 3: Tone # */}
                      <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 leading-tight my-0.5">
                        Tone {charTone}
                      </span>

                      {/* Line 4 (Bottom): English Translation */}
                      <span className="text-[10px] sm:text-[11px] font-medium text-sky-700 dark:text-sky-300 text-center leading-tight truncate max-w-full px-0.5">
                        {meaning || (isLoadingChar ? "..." : "—")}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* English Translation Box */}
          <div className="p-3.5 rounded-2xl bg-sky-50/80 dark:bg-sky-950/40 border border-sky-200/90 dark:border-sky-800/70 text-left space-y-1.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-bold text-sky-700 dark:text-sky-300">
                <Languages className="w-3.5 h-3.5 text-sky-500" />
                <span>English Translation:</span>
              </div>
              {isSavedFeedbackTranslation && (
                <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-950/80 border border-emerald-300 dark:border-emerald-800 px-1.5 py-0.5 rounded-md flex items-center gap-1 animate-in fade-in duration-150">
                  <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                  Saved Globally to DB
                </span>
              )}
            </div>

            {isLoadingTranslation ? (
              <div className="flex items-center gap-2 py-1 text-xs text-slate-500 dark:text-slate-400">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-500" />
                <span>Fetching English translation...</span>
              </div>
            ) : isEditingTranslation ? (
              <div className="space-y-1.5 pt-0.5">
                <div className="flex items-center gap-1.5">
                  <input
                    ref={editInputRef}
                    id="input-edit-word-translation"
                    type="text"
                    value={editTranslationValue}
                    onChange={(e) => setEditTranslationValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleSaveTranslationEdit(editTranslationValue);
                      } else if (e.key === "Escape") {
                        setIsEditingTranslation(false);
                        setEditTranslationValue(translation);
                      }
                    }}
                    placeholder="Enter English definition..."
                    className="flex-1 px-2.5 py-1.5 text-xs sm:text-sm font-medium bg-white dark:bg-slate-900 border border-sky-300 dark:border-sky-700 rounded-lg text-slate-900 dark:text-slate-100 outline-none focus:ring-2 focus:ring-sky-500 shadow-2xs"
                    autoFocus
                  />
                  <button
                    id="btn-save-word-translation"
                    type="button"
                    onClick={() => handleSaveTranslationEdit(editTranslationValue)}
                    className="p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white transition-all shadow-2xs cursor-pointer shrink-0"
                    title="Save definition & cascade to all cards, compounds & vocab (Enter)"
                    aria-label="Save definition"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                  <button
                    id="btn-cancel-word-translation"
                    type="button"
                    onClick={() => {
                      setIsEditingTranslation(false);
                      setEditTranslationValue(translation);
                    }}
                    className="p-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-600 dark:text-slate-300 text-xs transition-colors cursor-pointer shrink-0"
                    title="Cancel (Esc)"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 pl-0.5">
                  Press <kbd className="font-semibold bg-slate-100 dark:bg-slate-800 px-1 py-0.5 rounded border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300">Enter</kbd> to save to local database
                </p>
              </div>
            ) : (
              <div
                onClick={handleStartEditingTranslation}
                className="cursor-pointer group flex items-center justify-between gap-2 p-1.5 -m-1 rounded-lg hover:bg-sky-100/50 dark:hover:bg-sky-900/30 transition-colors"
                title="Click to edit definition"
              >
                <p className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-200 leading-snug flex-1">
                  <span className="font-bold text-sky-600 dark:text-sky-400 mr-1.5 select-none">[EN]</span>
                  {translation || "Mandarin Character / Word"}
                </p>
                <button
                  id="btn-edit-word-translation"
                  type="button"
                  onClick={handleStartEditingTranslation}
                  aria-label="Edit English translation"
                  className="p-1 sm:p-1.5 rounded-lg text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 hover:bg-sky-200/60 dark:hover:bg-sky-900/60 transition-colors cursor-pointer shrink-0"
                  title="Edit English definition"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Action Row */}
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              id="btn-pronounce-word"
              onClick={handleSpeakWord}
              className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold transition-all shadow-sm cursor-pointer active:scale-98 min-w-0 ${
                isPlayingAudio
                  ? "bg-rose-700 text-white ring-2 ring-rose-400"
                  : "bg-rose-600 hover:bg-rose-700 text-white shadow-rose-600/20"
              }`}
              title="Play Mandarin pronunciation"
            >
              <Volume2 className={`w-4 h-4 shrink-0 ${isPlayingAudio ? "animate-pulse text-white" : ""}`} />
              <span className="truncate">{isPlayingAudio ? "Playing..." : "Pronounce"}</span>
            </button>

            {/* Practice Button (positioned between Pronounce and Save Vocab) */}
            <button
              id="btn-practice-word"
              data-testid="btn-practice-word"
              type="button"
              onClick={handlePracticeWord}
              className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold transition-all border shadow-sm cursor-pointer active:scale-98 min-w-0 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white border-violet-600/60 shadow-indigo-600/20 dark:from-violet-700 dark:to-indigo-700 dark:border-violet-500/50"
              title={`Launch Real-Time Pronunciation Studio to practice "${wordItem.char}"`}
            >
              <Mic className="w-4 h-4 shrink-0 text-white" />
              <span className="truncate">Practice</span>
            </button>

            {(onSaveWord || onUpdateWord) && (
              <button
                id="btn-save-vocab-word"
                data-testid="btn-save-vocab-word"
                onClick={handleSave}
                className={`flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-bold transition-all border cursor-pointer active:scale-98 min-w-0 ${
                  isSaved
                    ? "bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-emerald-700 dark:bg-emerald-950/70 dark:border-emerald-800 dark:text-emerald-300"
                    : "bg-amber-500 hover:bg-amber-600 text-white border-amber-600 shadow-sm shadow-amber-500/20"
                }`}
              >
                {showSavedFeedback || isSaved ? (
                  <Check className="w-4 h-4 shrink-0" />
                ) : (
                  <Bookmark className="w-4 h-4 shrink-0" />
                )}
                <span className="truncate">
                  {showSavedFeedback
                    ? "Saved!"
                    : isSaved
                    ? "Update Vocab"
                    : "Save Vocab"}
                </span>
              </button>
            )}
          </div>

          {/* Delete from Saved Vocabulary (positioned directly above Filter Sentences button) */}
          {wordItem && onDeleteSavedWord && (() => {
            const isInSavedVocab = Boolean(isSaved || existingSavedWord);
            return (
              <button
                id="btn-delete-saved-vocab-word"
                data-testid="btn-delete-saved-vocab-word"
                type="button"
                disabled={!isInSavedVocab}
                aria-disabled={!isInSavedVocab}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!isInSavedVocab) return;
                  setShowSavedFeedback(false);
                  onDeleteSavedWord(existingSavedWord?.id, wordItem.char);
                }}
                className={`w-full flex items-center justify-center gap-2 py-2 px-3.5 rounded-xl text-xs font-bold border transition-all ${
                  isInSavedVocab
                    ? "bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/60 dark:hover:bg-rose-900/80 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/80 shadow-2xs cursor-pointer active:scale-98"
                    : "bg-slate-100 dark:bg-slate-800/70 text-slate-400 dark:text-slate-500 border-slate-200 dark:border-slate-700/80 opacity-60 cursor-not-allowed"
                }`}
                title={
                  isInSavedVocab
                    ? `Delete "${wordItem.char}" from Saved Vocabulary`
                    : `"${wordItem.char}" is not in Saved Vocabulary`
                }
              >
                <Trash2
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isInSavedVocab ? "text-rose-500 dark:text-rose-400" : "text-slate-400 dark:text-slate-500"
                  }`}
                />
                <span>Delete from Saved Vocabulary</span>
              </button>
            );
          })()}

          {/* Filter sentences by this word in reader */}
          {onFilterByWord && wordItem && (
            <button
              type="button"
              onClick={() => {
                onFilterByWord(wordItem.char);
                onClose();
              }}
              className="w-full flex items-center justify-center gap-2 py-2 px-3.5 rounded-xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/60 dark:hover:bg-amber-900/80 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700/80 text-xs font-bold transition-all shadow-2xs cursor-pointer active:scale-98"
              title={`Filter reader sentences to show only ones containing "${wordItem.char}"`}
            >
              <Filter className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>Filter Sentences with "{wordItem.char}"</span>
            </button>
          )}

          {/* Reference URL Link (directly below Filter Sentences button) */}
          {wordItem && (() => {
            const safeReferenceHref = getSafeExternalHref(existingCompoundEntry?.referenceUrl);
            if (safeReferenceHref) {
              return (
                <a
                  id="btn-word-detail-reference-url"
                  data-testid="btn-word-detail-reference-url"
                  href={safeReferenceHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full flex items-center justify-center gap-2 py-2 px-3.5 rounded-xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/60 dark:hover:bg-sky-900/80 text-sky-900 dark:text-sky-200 border border-sky-300 dark:border-sky-700/80 text-xs font-bold transition-all shadow-2xs active:scale-98"
                  title={`Open external reference link in new tab: ${safeReferenceHref}`}
                >
                  <ExternalLink className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                  <span>Open Reference Link</span>
                </a>
              );
            }
            return (
              <button
                id="btn-word-detail-reference-url"
                data-testid="btn-word-detail-reference-url"
                type="button"
                disabled
                aria-disabled="true"
                className="w-full flex items-center justify-center gap-2 py-2 px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800/70 text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-slate-700/80 text-xs font-bold opacity-60 cursor-not-allowed"
                title="No Reference URL saved for this word in Compound Dictionary"
              >
                <ExternalLink className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
                <span>Reference Link</span>
              </button>
            );
          })()}

          {/* Custom Compound Dictionary Buttons */}
          {wordItem && wordItem.char.length >= 2 && (
            <div className="space-y-1.5">
              {onOpenCompoundDict && (
                <button
                  id="btn-open-compound-dict-from-detail"
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    const hasCompoundEntry = Boolean(wordItem.isCustomCompound || existingCompoundEntry);
                    const cleanDisplayedTrans =
                      translation &&
                      translation !== "Mandarin Character" &&
                      translation !== "Mandarin Word"
                        ? translation
                        : wordItem.meaning;
                    onOpenCompoundDict({
                      word: wordItem.char,
                      entryId: existingCompoundEntry?.id,
                      pinyin: existingCompoundEntry?.pinyin || wordItem.pinyin,
                      englishTranslation: existingCompoundEntry?.englishTranslation || cleanDisplayedTrans,
                      notes: existingCompoundEntry?.notes,
                      referenceUrl: existingCompoundEntry?.referenceUrl,
                      enabled: existingCompoundEntry ? existingCompoundEntry.enabled !== false : true,
                      excludeFromQuiz: existingCompoundEntry ? Boolean(existingCompoundEntry.excludeFromQuiz) : false,
                      isEditMode: hasCompoundEntry,
                    });
                  }}
                  className="w-full flex items-center justify-center gap-2 py-2 px-3.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/80 text-emerald-900 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-700/80 text-xs font-bold transition-all shadow-2xs cursor-pointer active:scale-98"
                  title={`Open in Custom Compound Dictionary to manage segmentation & pinyin for "${wordItem.char}"`}
                >
                  <BookMarked className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>
                    {wordItem.isCustomCompound || existingCompoundEntry
                      ? `Edit "${wordItem.char}" in Compound Dictionary`
                      : `Add "${wordItem.char}" to Compound Dictionary`}
                  </span>
                </button>
              )}

              {(wordItem.isCustomCompound || existingCompoundEntry) && onRemoveCustomCompound && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onRemoveCustomCompound(wordItem.char);
                  }}
                  className="w-full flex items-center justify-center gap-2 py-1.5 px-3.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/80 text-xs font-bold transition-all cursor-pointer active:scale-98"
                  title={`Remove "${wordItem.char}" from Custom Dictionary and immediately restore default segmentation & pinyin`}
                >
                  <Trash2 className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                  <span>Remove "{wordItem.char}" from Compound Dictionary</span>
                </button>
              )}
            </div>
          )}

          {/* Sentence Context */}
          {sentenceContext && (
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 text-left border border-slate-200/80 dark:border-slate-700/80 space-y-1.5">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  Sentence Context:
                </p>
                {!contextTranslation && (
                  <button
                    type="button"
                    onClick={handleTranslateContext}
                    disabled={isLoadingContextTrans}
                    className="text-[10px] text-sky-600 dark:text-sky-400 hover:underline font-bold flex items-center gap-1 cursor-pointer"
                  >
                    {isLoadingContextTrans ? (
                      <Loader2 className="w-2.5 h-2.5 animate-spin" />
                    ) : (
                      <Languages className="w-2.5 h-2.5" />
                    )}
                    <span>Translate Context</span>
                  </button>
                )}
              </div>
              {sentenceContextWordUnits.length > 0 ? (
                <div
                  data-testid="word-detail-sentence-context-words"
                  className="flex flex-wrap items-start gap-x-2 sm:gap-x-2.5 gap-y-2 pt-0.5 select-text"
                >
                  {sentenceContextWordUnits.map((unit) => {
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
                        data-testid="word-detail-context-word-unit"
                        className="inline-flex items-start flex-nowrap shrink-0 max-w-full"
                      >
                        {unit.leadingPunctuation && (
                          <span className="text-sm sm:text-base font-bold text-slate-700 dark:text-slate-300 leading-snug whitespace-nowrap select-none mr-0.5">
                            {unit.leadingPunctuation}
                          </span>
                        )}
                        <div className="flex flex-col items-center">
                          <span
                            data-testid="word-detail-context-word-hanzi"
                            className={`text-sm sm:text-base font-bold text-slate-800 dark:text-slate-100 leading-snug tracking-wide ${
                              hasChineseChar ? "whitespace-nowrap" : "break-words"
                            }`}
                          >
                            {word.char}
                          </span>
                          {displayWordPinyin && (
                            <span
                              data-testid="word-detail-context-word-pinyin"
                              className="text-[10px] sm:text-[11px] font-medium font-sans leading-tight tracking-wide text-rose-600 dark:text-rose-400 text-center whitespace-nowrap mt-0.5"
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
              ) : (
                <p className="text-xs text-slate-800 dark:text-slate-200 font-medium leading-relaxed">
                  "{sentenceContext}"
                </p>
              )}
              {contextTranslation && (
                <p className="text-xs text-sky-700 dark:text-sky-300 font-medium pt-1 border-t border-slate-200/60 dark:border-slate-700/60 leading-relaxed">
                  <span className="font-bold mr-1">[EN]</span>
                  {contextTranslation}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
