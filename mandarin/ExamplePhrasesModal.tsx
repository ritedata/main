import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  X,
  Sparkles,
  Volume2,
  Copy,
  Check,
  RotateCcw,
  Loader2,
  BookOpen,
  ArrowRight,
  Lightbulb,
  MessageSquareQuote,
  Layers,
  AlertCircle,
  Clock,
  Plus,
} from "lucide-react";
import { Sentence, AudioSettings, ExamplePhrasesResult, WordItem } from "../types";
import { ttsEngine } from "../utils/speechSynthesis";
import {
  segmentMandarinText,
  getToneColorClass,
  groupWordsWithPunctuation,
  formatCompoundWordPinyin,
  convertToPinyin,
} from "../utils/pinyinUtils";
import { translationService } from "../utils/translationService";
import { lookupBuiltInDictionary } from "../utils/hskDictionary";
import { getCustomCompoundEntryByWord } from "../utils/mandarinDictionary";
import {
  getOfflineExamplePhrases,
  saveOfflineExamplePhrases,
} from "../utils/offlineCacheService";

interface ExamplePhrasesModalProps {
  sentence: Sentence | null;
  sentenceIndex?: number;
  englishTranslation?: string;
  initialTargetWord?: string;
  settings: AudioSettings;
  onClose: () => void;
  onAddToActiveDeck?: (phrase: {
    chinese: string;
    pinyin?: string;
    english?: string;
  }) => void;
  existingSentenceTexts?: string[];
}

export const ExamplePhrasesModal: React.FC<ExamplePhrasesModalProps> = ({
  sentence,
  sentenceIndex,
  englishTranslation,
  initialTargetWord,
  settings,
  onClose,
  onAddToActiveDeck,
  existingSentenceTexts = [],
}) => {
  // Extract all distinct Chinese word tokens from the sentence for the selection prompt
  const sentenceWordTokens = useMemo(() => {
    if (!sentence) return [];
    const words: WordItem[] =
      sentence.words && sentence.words.length > 0
        ? sentence.words
        : segmentMandarinText(sentence.text);

    // Filter only tokens containing Chinese characters (omit lone punctuation symbols)
    const chineseTokens = words.filter((w) => /[\u4e00-\u9fa5]/.test(w.char));

    // Deduplicate by character text
    const seen = new Set<string>();
    const uniqueList: WordItem[] = [];
    for (const token of chineseTokens) {
      if (!seen.has(token.char)) {
        seen.add(token.char);
        uniqueList.push(token);
      }
    }
    return uniqueList;
  }, [sentence]);

  // Selected target word: empty string initially if not explicitly passed
  // NO auto-selection, require explicit user choice
  const [targetWord, setTargetWord] = useState<string>(() => {
    return initialTargetWord || "";
  });

  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isTimedOut, setIsTimedOut] = useState<boolean>(false);
  const [showToast, setShowToast] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string>("Fetching taking longer than usual. Tap to retry.");
  const [result, setResult] = useState<ExamplePhrasesResult | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [playingIdx, setPlayingIdx] = useState<number | null>(null);
  const [addedPhraseTexts, setAddedPhraseTexts] = useState<Set<string>>(() => new Set());

  const existingDeckTextSet = useMemo(() => {
    const set = new Set<string>();
    existingSentenceTexts.forEach((t) => {
      if (t && t.trim()) set.add(t.trim());
    });
    return set;
  }, [existingSentenceTexts]);

  // Compound-separated Hanzi + Pinyin word units for Target Sentence Summary Box
  const targetSentenceWordUnits = useMemo(() => {
    if (!sentence) return [];
    const rawText = (
      sentence.text ||
      (sentence.words && sentence.words.length > 0 ? sentence.words.map((w) => w.char).join("") : "")
    ).trim();
    if (!rawText) return [];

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

    return groupWordsWithPunctuation(displayWords);
  }, [sentence]);

  // Compound-separated Hanzi + Pinyin word units for each generated Example Phrase
  const examplePhraseWordUnits = useMemo(() => {
    if (!result?.phrases || result.phrases.length === 0) return [];
    return result.phrases.map((phrase) => {
      const rawChinese = (phrase.chinese || "").trim();
      if (!rawChinese) return [];
      const words = segmentMandarinText(rawChinese);
      return groupWordsWithPunctuation(words);
    });
  }, [result?.phrases]);

  // Fast Client-Side Cache for instant 0ms retrieval on repeated selections
  const clientCacheRef = useRef<Map<string, ExamplePhrasesResult>>(new Map());
  const abortControllerRef = useRef<AbortController | null>(null);
  const timeoutTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Word English translations cache & async loader for bucket container pills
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

  useEffect(() => {
    if (!sentenceWordTokens || sentenceWordTokens.length === 0) {
      setWordTranslations({});
      return;
    }

    const initialMap: Record<string, string> = {};

    sentenceWordTokens.forEach((w) => {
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

      // 4. Check existing wordItem.meaning
      if (w.meaning && w.meaning !== "Mandarin Character" && w.meaning !== "Mandarin Word") {
        initialMap[c] = cleanWordMeaning(w.meaning);
        return;
      }
    });

    setWordTranslations(initialMap);

    // 5. Fetch any missing translations asynchronously
    sentenceWordTokens.forEach((w) => {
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
  }, [sentenceWordTokens]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (timeoutTimerRef.current) {
        clearTimeout(timeoutTimerRef.current);
      }
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, []);

  const fetchExamplePhrases = async (wordToFetch: string) => {
    if (!sentence) return;
    if (!wordToFetch) return; // Do not fetch without an explicit word choice

    const cleanWord = wordToFetch === "all" ? "" : wordToFetch.trim();
    const cacheKey = `${sentence.text.trim()}:::${cleanWord}`;

    // 1. Instant Cache Check (requiring at least 6 phrases)
    if (clientCacheRef.current.has(cacheKey)) {
      const cachedData = clientCacheRef.current.get(cacheKey)!;
      if (cachedData && Array.isArray(cachedData.phrases) && cachedData.phrases.length >= 6) {
        setResult(cachedData);
        setLoading(false);
        setError(null);
        setIsTimedOut(false);
        setShowToast(false);
        return;
      }
    }

    // 1.5 Check IndexedDB Offline Pre-Cache before starting any network fetch
    try {
      const offlineCached = await getOfflineExamplePhrases(sentence.text, cleanWord);
      if (
        offlineCached &&
        Array.isArray(offlineCached.phrases) &&
        offlineCached.phrases.length > 0
      ) {
        clientCacheRef.current.set(cacheKey, offlineCached);
        setResult(offlineCached);
        setLoading(false);
        setError(null);
        setIsTimedOut(false);
        setShowToast(false);
        return;
      }
    } catch {}

    // 2. Clear any pending timer and abort active in-flight request
    if (timeoutTimerRef.current) {
      clearTimeout(timeoutTimerRef.current);
      timeoutTimerRef.current = null;
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }

    // 3. Setup new 15-Second Request Timeout & AbortController
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLoading(true);
    setError(null);
    setIsTimedOut(false);
    setShowToast(false);

    timeoutTimerRef.current = setTimeout(() => {
      // 15-second timeout reached!
      controller.abort("TIMEOUT");
      setIsTimedOut(true);
      setLoading(false);
      const msg = "Fetching taking longer than usual. Tap to retry.";
      setError(msg);
      setToastMessage(msg);
      setShowToast(true);
    }, 15000);

    try {
      const res = await fetch("/api/gemini/generate-example-phrases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          sentenceText: sentence.text,
          pinyin: sentence.pinyin,
          targetWord: cleanWord,
        }),
      });

      // Clear the 15s timeout immediately on successful HTTP response
      if (timeoutTimerRef.current) {
        clearTimeout(timeoutTimerRef.current);
        timeoutTimerRef.current = null;
      }

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to generate example phrases");
      }

      // Save to fast client cache and durable IndexedDB cache
      clientCacheRef.current.set(cacheKey, data.data);
      saveOfflineExamplePhrases(sentence.text, cleanWord, data.data).catch(() => {});

      setResult(data.data);
      setError(null);
      setIsTimedOut(false);
      setShowToast(false);
    } catch (err: any) {
      if (err.name === "AbortError" || controller.signal.aborted) {
        // Handled by 15-second timeout
        setIsTimedOut(true);
        const msg = "Fetching taking longer than usual. Tap to retry.";
        setError(msg);
        setToastMessage(msg);
        setShowToast(true);
      } else {
        console.error("Error generating example phrases:", err);
        setError(err.message || "Failed to generate example phrases. Please try again.");
      }
    } finally {
      if (timeoutTimerRef.current) {
        clearTimeout(timeoutTimerRef.current);
        timeoutTimerRef.current = null;
      }
      setLoading(false);
    }
  };

  // Only fetch on mount IF an explicit initialTargetWord was provided
  useEffect(() => {
    if (initialTargetWord && initialTargetWord.trim()) {
      setTargetWord(initialTargetWord.trim());
      fetchExamplePhrases(initialTargetWord.trim());
    } else {
      // Clear targetWord and result to prompt user to pick from the list
      setTargetWord("");
      setResult(null);
      setLoading(false);
      setError(null);
      setIsTimedOut(false);
      setShowToast(false);
    }
  }, [sentence?.id, initialTargetWord]);

  if (!sentence) return null;

  const handleSelectWord = (wordChar: string) => {
    setTargetWord(wordChar);
    fetchExamplePhrases(wordChar);
  };

  const handleResetSelection = () => {
    if (timeoutTimerRef.current) {
      clearTimeout(timeoutTimerRef.current);
      timeoutTimerRef.current = null;
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setTargetWord("");
    setResult(null);
    setError(null);
    setIsTimedOut(false);
    setShowToast(false);
  };

  const handleRetry = () => {
    setShowToast(false);
    if (targetWord) {
      fetchExamplePhrases(targetWord);
    }
  };

  const handleSpeak = (text: string, idx: number) => {
    setPlayingIdx(idx);
    ttsEngine.speak(text, {
      rate: settings.rate || 0.5,
      pitch: settings.pitch || 1.0,
      preservePitch: settings.preservePitch ?? true,
      onEnd: () => setPlayingIdx(null),
    });
  };

  const handleCopy = (text: string, pinyin: string, english: string, idx: number) => {
    const formatted = `${text}\n${pinyin}\n${english}`;
    navigator.clipboard.writeText(formatted);
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx(null), 2000);
  };

  const handleSendToActiveDeck = (phrase: {
    chinese: string;
    pinyin?: string;
    english?: string;
  }) => {
    if (!onAddToActiveDeck) return;
    const cleanText = phrase.chinese?.trim();
    if (!cleanText) return;
    if (addedPhraseTexts.has(cleanText) || existingDeckTextSet.has(cleanText)) {
      return;
    }
    onAddToActiveDeck({
      chinese: cleanText,
      pinyin: phrase.pinyin,
      english: phrase.english,
    });
    setAddedPhraseTexts((prev) => {
      const next = new Set(prev);
      next.add(cleanText);
      return next;
    });
  };

  // Helper to highlight the target word inside Chinese sentences
  const highlightWord = (chineseSentence: string, word: string) => {
    if (!word || word === "all" || !chineseSentence.includes(word)) {
      return <span>{chineseSentence}</span>;
    }
    const parts = chineseSentence.split(word);
    return (
      <span>
        {parts.map((part, i) => (
          <React.Fragment key={i}>
            <span>{part}</span>
            {i < parts.length - 1 && (
              <span className="inline-block bg-indigo-100 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300 font-black px-1.5 py-0.5 rounded-md border border-indigo-200 dark:border-indigo-800 mx-0.5 shadow-2xs">
                {word}
              </span>
            )}
          </React.Fragment>
        ))}
      </span>
    );
  };

  const currentDisplayWord =
    targetWord === "all"
      ? "All Sentence Vocabulary"
      : targetWord || "None Selected";

  return (
    <div
      id="example-phrases-modal"
      className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 md:p-6 overflow-hidden animate-in fade-in duration-200"
    >
      <div className="relative bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-2xl h-[94dvh] sm:h-auto sm:max-h-[88vh] flex flex-col min-h-0 overflow-hidden">
        {/* Modal Top Header */}
        <div className="p-3 sm:p-4 border-b border-slate-200 dark:border-slate-800/80 bg-slate-50 dark:bg-slate-800/50 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl sm:rounded-2xl bg-indigo-500/10 dark:bg-indigo-400/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center font-bold shrink-0">
              <Sparkles className="w-4 h-4 sm:w-5 sm:h-5 text-indigo-500" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 truncate">
                <span className="truncate">Example Phrases</span>
                <span className="text-[10px] sm:text-xs px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-semibold shrink-0">
                  Sentence #{(sentenceIndex ?? sentence.index) + 1}
                </span>
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate hidden xs:block">
                Choose a word from this sentence to generate 6 practical example phrases
              </p>
            </div>
          </div>

          <button
            id="close-example-modal-btn"
            onClick={onClose}
            className="p-1.5 sm:p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 transition-colors shrink-0 cursor-pointer"
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Target Sentence Summary Box (Always displaying full sentence details) */}
        {(() => {
          const effectiveEnglish =
            englishTranslation ||
            sentence.englishTranslation ||
            sentence.translation;

          return (
            <div className="px-3.5 py-3 sm:p-4 bg-gradient-to-r from-indigo-50/70 to-slate-50 dark:from-slate-800/90 dark:to-slate-900 border-b border-slate-200 dark:border-slate-800/80 shrink-0">
              <div className="flex items-center gap-1.5 text-[10px] sm:text-xs font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider">
                <BookOpen className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                <span>Sentence #{(sentenceIndex ?? sentence.index) + 1}</span>
              </div>

              {/* Compound-Separated Hanzi & Centered Pinyin Units */}
              {targetSentenceWordUnits.length > 0 ? (
                <div
                  data-testid="example-target-sentence-words"
                  className="flex flex-wrap items-start gap-x-2.5 sm:gap-x-3 gap-y-2 mt-1.5 select-text"
                >
                  {targetSentenceWordUnits.map((unit) => {
                    if (unit.isStandalonePunctuation && unit.standaloneText) {
                      return (
                        <span
                          key={unit.id}
                          className="inline-block text-base sm:text-lg font-bold text-slate-700 dark:text-slate-300 leading-snug whitespace-nowrap shrink-0 select-none"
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
                        data-testid="example-target-word-unit"
                        className="inline-flex items-start flex-nowrap shrink-0 max-w-full"
                      >
                        {unit.leadingPunctuation && (
                          <span className="text-base sm:text-lg font-bold text-slate-700 dark:text-slate-300 leading-snug whitespace-nowrap select-none mr-0.5">
                            {unit.leadingPunctuation}
                          </span>
                        )}
                        <div className="flex flex-col items-center">
                          <span
                            data-testid="example-target-word-hanzi"
                            className={`text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 leading-snug tracking-wide ${
                              hasChineseChar ? "whitespace-nowrap" : "break-words"
                            }`}
                          >
                            {word.char}
                          </span>
                          {displayWordPinyin && (
                            <span
                              data-testid="example-target-word-pinyin"
                              className="text-[11px] sm:text-xs font-bold text-rose-600 dark:text-rose-400 font-sans leading-tight tracking-wide text-center whitespace-nowrap mt-0.5"
                            >
                              {displayWordPinyin}
                            </span>
                          )}
                        </div>
                        {unit.trailingPunctuation && (
                          <span className="text-base sm:text-lg font-bold text-slate-700 dark:text-slate-300 leading-snug whitespace-nowrap select-none ml-0.5">
                            {unit.trailingPunctuation}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <>
                  <p className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 font-mono tracking-wide mt-1 leading-snug break-words">
                    {sentence.text}
                  </p>
                  {sentence.pinyin && (
                    <p className="text-xs sm:text-sm font-bold text-rose-600 dark:text-rose-400 font-sans tracking-wide break-words mt-1">
                      {sentence.pinyin}
                    </p>
                  )}
                </>
              )}

              {/* English Translation (Always Visible) */}
              {effectiveEnglish && (
                <div className="mt-2 pt-2 border-t border-slate-200/60 dark:border-slate-700/60">
                  <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-300 italic leading-relaxed">
                    "{effectiveEnglish}"
                  </p>
                </div>
              )}
            </div>
          );
        })()}

        {/* Scrollable Body Content (Fluid Height & Mobile Scroll) */}
        <div
          className="p-3 sm:p-5 overflow-y-auto overscroll-contain space-y-3.5 sm:space-y-4 flex-1 min-h-0"
          style={{ WebkitOverflowScrolling: "touch" }}
        >
          {loading ? (
            <div className="py-10 sm:py-14 text-center space-y-3 sm:space-y-4">
              <div className="relative w-14 h-14 sm:w-16 sm:h-16 mx-auto flex items-center justify-center">
                <div className="absolute inset-0 rounded-full border-4 border-indigo-200 dark:border-indigo-900/50 animate-ping opacity-25"></div>
                <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-indigo-50 dark:bg-indigo-950/80 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shadow-lg border border-indigo-200 dark:border-indigo-800">
                  <Loader2 className="w-6 h-6 sm:w-7 sm:h-7 animate-spin text-indigo-600 dark:text-indigo-400" />
                </div>
              </div>
              <div className="space-y-1">
                <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                  Generating Examples for{" "}
                  <span className="text-indigo-600 dark:text-indigo-400 font-mono">
                    「{currentDisplayWord}」
                  </span>
                  ...
                </h3>
                <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto leading-relaxed">
                  Fast AI sentence generation in progress (15s timeout safeguard enabled).
                </p>
              </div>
            </div>
          ) : error || isTimedOut ? (
            <div className="py-8 px-4 sm:px-6 text-center space-y-4 bg-amber-50/70 dark:bg-amber-950/30 rounded-2xl sm:rounded-3xl border border-amber-200 dark:border-amber-900/60 max-w-md mx-auto my-4">
              <div className="w-12 h-12 rounded-2xl bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300 flex items-center justify-center mx-auto shadow-xs">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {isTimedOut ? "Request Timeout (15s)" : "Generation Notice"}
                </h4>
                <p className="text-xs font-medium text-amber-800 dark:text-amber-300 leading-relaxed">
                  {error || "Fetching taking longer than usual. Tap to retry."}
                </p>
              </div>
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  id="example-phrases-retry-btn"
                  onClick={handleRetry}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-bold shadow-md hover:shadow-lg transition-all active:scale-95 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Tap to Retry</span>
                </button>
                <button
                  onClick={handleResetSelection}
                  className="px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold border border-slate-200 dark:border-slate-700 transition-all cursor-pointer"
                >
                  Pick Other Word
                </button>
              </div>
            </div>
          ) : !targetWord || !result ? (
            /* Explicit Selection Prompt Grid (When no word is yet selected) */
            <div className="py-4 sm:py-6 px-2 space-y-4">
              <div className="text-center space-y-1.5 max-w-md mx-auto">
                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                  Select a Word from the List
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Which specific word from Sentence #{(sentenceIndex ?? sentence.index) + 1} would you like example sentences for?
                </p>
              </div>

              {/* Word List Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-2">
                {sentenceWordTokens.map((w, idx) => {
                  const translation = wordTranslations[w.char];
                  const isLoadingWord = loadingWordsMap[w.char];
                  const isSelected = targetWord === w.char;
                  return (
                    <button
                      key={idx}
                      id={`prompt-select-word-${idx}`}
                      data-testid={`prompt-select-word-${idx}`}
                      onClick={() => handleSelectWord(w.char)}
                      className={`p-3 rounded-2xl border transition-all text-center shadow-xs hover:shadow-md cursor-pointer group flex flex-col items-center justify-between min-h-[96px] ${
                        isSelected
                          ? "bg-indigo-50 dark:bg-indigo-950/80 border-indigo-400 dark:border-indigo-600 ring-2 ring-indigo-500/40"
                          : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 hover:border-indigo-400 dark:hover:border-indigo-600 hover:bg-indigo-50/40 dark:hover:bg-indigo-950/40"
                      }`}
                    >
                      {/* Line 1 (Top): Hanzi */}
                      <span className="text-lg sm:text-xl font-mono font-bold text-slate-900 dark:text-slate-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors leading-tight">
                        {w.char}
                      </span>

                      {/* Line 2 (Middle): Pinyin */}
                      <span
                        className={`text-xs font-sans font-bold leading-tight my-1 ${getToneColorClass(
                          w.toneNumber
                        )}`}
                      >
                        {w.pinyin || "—"}
                      </span>

                      {/* Line 3 (Bottom): English Translation directly below Pinyin */}
                      <span className="text-xs font-medium text-slate-600 dark:text-slate-300 text-center leading-tight truncate max-w-full px-1">
                        {translation || (isLoadingWord ? "..." : "—")}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : result && result.phrases && result.phrases.length > 0 ? (
            <>
              {/* Active Target Word Info Banner */}
              <div className="p-2.5 sm:p-3 rounded-xl sm:rounded-2xl bg-indigo-50/70 dark:bg-slate-800/80 border border-indigo-100 dark:border-slate-700/80 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <div className="w-5 h-5 sm:w-6 sm:h-6 rounded-lg bg-indigo-600 text-white flex items-center justify-center text-xs font-bold shrink-0">
                    <MessageSquareQuote className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                  </div>
                  <div>
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      Focus:{" "}
                      <span className="text-indigo-600 dark:text-indigo-400 font-mono text-xs sm:text-sm font-extrabold">
                        {currentDisplayWord}
                      </span>
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {result.keyWordsUsed && result.keyWordsUsed.length > 0 && (
                    <div className="flex items-center gap-1 flex-wrap">
                      <span className="text-[10px] sm:text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-0.5">
                        <Lightbulb className="w-3 h-3 text-amber-500" />
                        Reused:
                      </span>
                      {result.keyWordsUsed.map((kw, i) => (
                        <span
                          key={i}
                          className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-300 border border-slate-200 dark:border-slate-600 text-[10px] sm:text-[11px] font-bold font-mono"
                        >
                          {kw}
                        </span>
                      ))}
                    </div>
                  )}

                  <button
                    onClick={handleResetSelection}
                    className="text-[11px] px-2 py-0.5 rounded-lg bg-white dark:bg-slate-700 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 border border-slate-200 dark:border-slate-600 font-semibold cursor-pointer"
                  >
                    Change Word
                  </button>
                </div>
              </div>

              {/* 6 Example Phrase Cards */}
              <div className="space-y-3 sm:space-y-4">
                {result.phrases.map((phrase, idx) => (
                  <div
                    key={idx}
                    id={`example-phrase-card-${idx}`}
                    className="p-3.5 sm:p-4 rounded-xl sm:rounded-2xl bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 hover:border-indigo-300 dark:hover:border-indigo-700/60 shadow-xs hover:shadow-md transition-all"
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="space-y-1 flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="w-5 h-5 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 text-[11px] font-black flex items-center justify-center shrink-0">
                            #{idx + 1}
                          </span>
                          <span className="text-[10px] sm:text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                            Example {idx + 1}
                          </span>
                        </div>

                        {/* Compound-Separated Hanzi & Centered Pinyin Units */}
                        {(() => {
                          const phraseUnits = examplePhraseWordUnits[idx] || [];
                          if (phraseUnits.length === 0) {
                            return (
                              <>
                                <p className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 font-mono tracking-wide pt-0.5 leading-relaxed break-words">
                                  {highlightWord(phrase.chinese, targetWord)}
                                </p>
                                <p className="text-xs sm:text-sm font-bold text-rose-600 dark:text-rose-400 font-sans tracking-wide break-words">
                                  {phrase.pinyin}
                                </p>
                              </>
                            );
                          }

                          return (
                            <div
                              data-testid={`example-phrase-words-${idx}`}
                              className="flex flex-wrap items-start gap-x-2.5 sm:gap-x-3 gap-y-2 pt-1 select-text"
                            >
                              {phraseUnits.map((unit) => {
                                if (unit.isStandalonePunctuation && unit.standaloneText) {
                                  return (
                                    <span
                                      key={unit.id}
                                      className="inline-block text-base sm:text-lg font-bold text-slate-700 dark:text-slate-300 leading-snug whitespace-nowrap shrink-0 select-none"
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

                                const cleanTarget = targetWord && targetWord !== "all" ? targetWord.trim() : "";
                                const isExactTargetMatch = Boolean(cleanTarget && cleanChar === cleanTarget);

                                return (
                                  <div
                                    key={unit.id}
                                    data-testid="example-phrase-word-unit"
                                    className="inline-flex items-start flex-nowrap shrink-0 max-w-full"
                                  >
                                    {unit.leadingPunctuation && (
                                      <span className="text-base sm:text-lg font-bold text-slate-700 dark:text-slate-300 leading-snug whitespace-nowrap select-none mr-0.5">
                                        {unit.leadingPunctuation}
                                      </span>
                                    )}
                                    <div className="flex flex-col items-center">
                                      <span
                                        data-testid="example-phrase-word-hanzi"
                                        className={`text-base sm:text-lg leading-snug tracking-wide ${
                                          hasChineseChar ? "whitespace-nowrap" : "break-words"
                                        } ${
                                          isExactTargetMatch
                                            ? "bg-indigo-100 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300 font-black px-1.5 py-0.5 rounded-md border border-indigo-200 dark:border-indigo-800 shadow-2xs"
                                            : "font-bold text-slate-900 dark:text-slate-100"
                                        }`}
                                      >
                                        {cleanTarget && !isExactTargetMatch && word.char.includes(cleanTarget)
                                          ? highlightWord(word.char, cleanTarget)
                                          : word.char}
                                      </span>
                                      {displayWordPinyin && (
                                        <span
                                          data-testid="example-phrase-word-pinyin"
                                          className="text-[11px] sm:text-xs font-bold text-rose-600 dark:text-rose-400 font-sans leading-tight tracking-wide text-center whitespace-nowrap mt-0.5"
                                        >
                                          {displayWordPinyin}
                                        </span>
                                      )}
                                    </div>
                                    {unit.trailingPunctuation && (
                                      <span className="text-base sm:text-lg font-bold text-slate-700 dark:text-slate-300 leading-snug whitespace-nowrap select-none ml-0.5">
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
                        <div className="mt-2 p-2 sm:p-2.5 rounded-lg sm:rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800 text-[11px] sm:text-xs font-medium text-slate-700 dark:text-slate-200">
                          <span className="font-bold text-indigo-600 dark:text-indigo-400 mr-1.5">
                            [EN]
                          </span>
                          {phrase.english}
                        </div>

                        {/* Breakdown Note */}
                        {phrase.breakdown && (
                          <p className="text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed flex items-start gap-1">
                            <ArrowRight className="w-3 h-3 text-indigo-500 shrink-0 mt-0.5" />
                            <span>{phrase.breakdown}</span>
                          </p>
                        )}
                      </div>

                      {/* Phrase Card Action Buttons (Send to Active Deck +, Listen & Copy) */}
                      <div className="flex flex-col gap-1 shrink-0">
                        {onAddToActiveDeck && (() => {
                          const normalizedText = phrase.chinese?.trim() || "";
                          const isAddedToDeck =
                            addedPhraseTexts.has(normalizedText) ||
                            existingDeckTextSet.has(normalizedText);

                          return (
                            <button
                              id={`add-example-to-deck-btn-${idx}`}
                              type="button"
                              disabled={isAddedToDeck}
                              onClick={() => handleSendToActiveDeck(phrase)}
                              className={`p-2 rounded-xl transition-all border ${
                                isAddedToDeck
                                  ? "bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700 cursor-default"
                                  : "bg-indigo-50 dark:bg-indigo-950/70 hover:bg-indigo-600 text-indigo-600 dark:text-indigo-300 hover:text-white border-indigo-200 dark:border-indigo-800 cursor-pointer active:scale-95 shadow-2xs"
                              }`}
                              title={
                                isAddedToDeck
                                  ? "Added to active deck"
                                  : 'Send to Active Deck (append to current lesson with note "Added by the Example Phrases")'
                              }
                              aria-label={
                                isAddedToDeck
                                  ? "Added to active deck"
                                  : "Send to Active Deck"
                              }
                            >
                              {isAddedToDeck ? (
                                <Check className="w-4 h-4 stroke-[2.5]" />
                              ) : (
                                <Plus className="w-4 h-4 stroke-[2.5]" />
                              )}
                            </button>
                          );
                        })()}

                        <button
                          id={`listen-example-btn-${idx}`}
                          onClick={() => handleSpeak(phrase.chinese, idx)}
                          className={`p-2 rounded-xl transition-all cursor-pointer ${
                            playingIdx === idx
                              ? "bg-rose-500 text-white shadow-md scale-105"
                              : "bg-slate-100 dark:bg-slate-700/80 hover:bg-rose-50 dark:hover:bg-rose-950/60 text-slate-700 dark:text-slate-200 hover:text-rose-600 dark:hover:text-rose-400"
                          }`}
                          title="Listen to native voice"
                        >
                          <Volume2 className="w-4 h-4" />
                        </button>

                        <button
                          id={`copy-example-btn-${idx}`}
                          onClick={() =>
                            handleCopy(
                              phrase.chinese,
                              phrase.pinyin,
                              phrase.english,
                              idx
                            )
                          }
                          className={`p-2 rounded-xl transition-all cursor-pointer ${
                            copiedIdx === idx
                              ? "bg-emerald-500 text-white shadow-md"
                              : "bg-slate-100 dark:bg-slate-700/80 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-600 dark:text-slate-300"
                          }`}
                          title="Copy phrase details"
                        >
                          {copiedIdx === idx ? (
                            <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-300" />
                          ) : (
                            <Copy className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="py-8 text-center space-y-3">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Please pick a word above to generate example sentences.
              </p>
            </div>
          )}
        </div>

        {/* Modal Bottom Toolbar (Mobile responsive flex) */}
        <div className="p-3 sm:p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 sm:gap-3 shrink-0">
          {targetWord && result ? (
            <button
              id="generate-more-examples-btn"
              onClick={() => {
                // Bust cache on explicit "More Examples" click
                if (sentence) {
                  const cleanWord = targetWord === "all" ? "" : targetWord.trim();
                  clientCacheRef.current.delete(`${sentence.text.trim()}:::${cleanWord}`);
                }
                fetchExamplePhrases(targetWord);
              }}
              disabled={loading}
              className="flex items-center justify-center gap-1.5 sm:gap-2 px-3.5 py-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-600 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-bold text-xs transition-all active:scale-95 disabled:opacity-50 cursor-pointer w-full sm:w-auto"
            >
              {loading ? (
                <Loader2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 animate-spin text-indigo-500 shrink-0" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-indigo-500 shrink-0" />
              )}
              <span className="truncate">
                More Examples for 「{currentDisplayWord}」
              </span>
            </button>
          ) : (
            <div className="text-xs text-slate-500 dark:text-slate-400 hidden sm:flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-indigo-500" />
              <span>Select any word card above to generate 6 phrases</span>
            </div>
          )}

          <button
            id="back-to-reader-btn"
            onClick={onClose}
            className="px-4 sm:px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 font-bold text-xs transition-all shadow-md active:scale-95 cursor-pointer w-full sm:w-auto text-center"
          >
            Back to Reader
          </button>
        </div>
      </div>
    </div>
  );
};
