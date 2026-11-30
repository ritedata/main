import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  X,
  Volume2,
  GitBranch,
  Copy,
  Check,
  Loader2,
  RefreshCw,
  AlertCircle,
  Plus,
} from "lucide-react";
import {
  Sentence,
  AudioSettings,
  SentenceVariantsResult,
  SentenceVariantItem,
  SentenceVariantRegister,
  WordItem,
} from "../types";
import { ttsEngine } from "../utils/speechSynthesis";
import {
  segmentMandarinText,
  groupWordsWithPunctuation,
  formatCompoundWordPinyin,
  convertToPinyin,
} from "../utils/pinyinUtils";

interface SentenceVariantsModalProps {
  sentence: Sentence;
  sentenceIndex?: number;
  englishTranslation?: string;
  settings: AudioSettings;
  cachedResult?: SentenceVariantsResult | null;
  existingSentenceTexts?: string[];
  onSaveCache: (sentenceId: string, result: SentenceVariantsResult) => void;
  onAddToActiveDeck?: (variant: {
    chinese: string;
    pinyin?: string;
    english?: string;
    notes?: string;
  }) => void;
  onClose: () => void;
}

const REGISTER_STYLES: Record<
  SentenceVariantRegister,
  { badge: string; border: string }
> = {
  "Everyday Casual": {
    badge:
      "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70",
    border: "border-l-emerald-500",
  },
  "Concise/Idiomatic": {
    badge:
      "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/70",
    border: "border-l-amber-500",
  },
  "Polite/Formal": {
    badge:
      "bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800/70",
    border: "border-l-indigo-500",
  },
};

export const SentenceVariantsModal: React.FC<SentenceVariantsModalProps> = ({
  sentence,
  sentenceIndex,
  englishTranslation,
  settings,
  cachedResult,
  existingSentenceTexts = [],
  onSaveCache,
  onAddToActiveDeck,
  onClose,
}) => {
  const [result, setResult] = useState<SentenceVariantsResult | null>(() => {
    if (
      cachedResult &&
      cachedResult.sentenceId === sentence.id &&
      cachedResult.sentenceText === sentence.text.trim() &&
      Array.isArray(cachedResult.variants) &&
      cachedResult.variants.length > 0
    ) {
      return cachedResult;
    }
    return null;
  });
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [playingIdx, setPlayingIdx] = useState<number | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [addedKeys, setAddedKeys] = useState<Record<string, boolean>>({});
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef<number>(0);

  const resolvedTranslation =
    englishTranslation ||
    sentence.englishTranslation ||
    sentence.translation ||
    "";

  // Compound-separated Hanzi + Pinyin word units for Original Sentence
  const originalSentenceWordUnits = useMemo(() => {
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

  const fetchVariants = useCallback(
    async (forceRefresh = false) => {
      const cleanText = sentence.text.trim();
      if (!cleanText) return;

      if (
        !forceRefresh &&
        cachedResult &&
        cachedResult.sentenceId === sentence.id &&
        cachedResult.sentenceText === cleanText &&
        Array.isArray(cachedResult.variants) &&
        cachedResult.variants.length > 0
      ) {
        setResult(cachedResult);
        setError(null);
        setIsLoading(false);
        return;
      }

      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const reqId = ++requestIdRef.current;
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setIsLoading(true);
      setError(null);

      let timedOut = false;
      const timeoutId = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, 45000);

      try {
        const res = await fetch("/api/gemini/sentence-variants", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sentenceId: sentence.id,
            sentenceText: cleanText,
            pinyin: sentence.pinyin,
            englishTranslation: resolvedTranslation,
            forceRefresh,
          }),
          signal: controller.signal,
        });

        clearTimeout(timeoutId);
        if (requestIdRef.current !== reqId) return;

        const json = await res.json();

        if (!res.ok || !json?.success || !json?.data) {
          throw new Error(json?.error || `Request failed (${res.status})`);
        }

        const nextResult: SentenceVariantsResult = {
          sentenceId: sentence.id,
          sentenceText: cleanText,
          variants: Array.isArray(json.data.variants) ? json.data.variants : [],
          generatedAt: json.data.generatedAt || Date.now(),
        };

        if (requestIdRef.current !== reqId) return;
        setResult(nextResult);
        onSaveCache(sentence.id, nextResult);
      } catch (err: any) {
        clearTimeout(timeoutId);
        if (requestIdRef.current !== reqId) return;
        if (err?.name === "AbortError") {
          if (timedOut) {
            setError("Request timed out. Please try again.");
          }
          return;
        }
        setError(err?.message || "Failed to generate natural variants.");
      } finally {
        clearTimeout(timeoutId);
        if (requestIdRef.current === reqId) {
          setIsLoading(false);
        }
      }
    },
    [
      sentence.id,
      sentence.text,
      sentence.pinyin,
      resolvedTranslation,
      cachedResult,
      onSaveCache,
    ]
  );

  // Sync local view strictly to this card ID when opening or switching cards
  useEffect(() => {
    const cleanText = sentence.text.trim();
    if (
      cachedResult &&
      cachedResult.sentenceId === sentence.id &&
      cachedResult.sentenceText === cleanText &&
      Array.isArray(cachedResult.variants) &&
      cachedResult.variants.length > 0
    ) {
      setResult(cachedResult);
      setError(null);
      setIsLoading(false);
    } else {
      setResult(null);
      fetchVariants(false);
    }
    return () => {
      requestIdRef.current += 1;
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      ttsEngine.stop();
    };
  }, [sentence.id, sentence.text]);

  const handlePlayAudio = (text: string, idx: number) => {
    if (playingIdx === idx) {
      ttsEngine.stop();
      setPlayingIdx(null);
      return;
    }
    ttsEngine.stop();
    setPlayingIdx(idx);
    ttsEngine.speak(text, {
      ...settings,
      onEnd: () => {
        setPlayingIdx((prev) => (prev === idx ? null : prev));
      },
    });
  };

  const handleCopy = async (variant: SentenceVariantItem, idx: number) => {
    const payload = [variant.chinese, variant.pinyin, variant.english]
      .filter(Boolean)
      .join("\n");
    try {
      await navigator.clipboard.writeText(payload);
      setCopiedIdx(idx);
      setTimeout(() => {
        setCopiedIdx((prev) => (prev === idx ? null : prev));
      }, 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleAddCard = (variant: SentenceVariantItem, idx: number) => {
    if (!onAddToActiveDeck) return;
    const key = `${sentence.id}:${idx}:${variant.chinese.trim()}`;
    onAddToActiveDeck({
      chinese: variant.chinese.trim(),
      pinyin: variant.pinyin?.trim() || undefined,
      english: variant.english?.trim() || undefined,
      notes: `Added from Variants (${variant.register})`,
    });
    setAddedKeys((prev) => ({ ...prev, [key]: true }));
  };

  const cardDisplayNum =
    sentence.import_index ??
    sentence.importIndex ??
    (sentenceIndex !== undefined ? sentenceIndex + 1 : sentence.index + 1);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/90 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-indigo-100 dark:bg-indigo-950/80 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <GitBranch className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
                  Natural Variants
                </h2>
                <span className="text-[11px] font-mono font-semibold px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  Card #{cardDisplayNum}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Everyday Casual, Concise/Idiomatic &amp; Polite/Formal alternatives
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => fetchVariants(true)}
              disabled={isLoading}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 hover:text-indigo-600 dark:hover:text-indigo-400 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer disabled:opacity-50"
              title="Regenerate variants for this card only"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">Regenerate</span>
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              aria-label="Close Variants Modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {/* Source Sentence Context */}
          <div className="p-3.5 sm:p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80">
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Original Sentence
              </span>
              <button
                onClick={() => handlePlayAudio(sentence.text, -1)}
                className={`flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  playingIdx === -1
                    ? "bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400"
                    : "text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700"
                }`}
                title="Listen to original sentence"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>{playingIdx === -1 ? "Stop" : "Listen"}</span>
              </button>
            </div>
            {/* Compound-Separated Hanzi & Centered Pinyin Units */}
            {originalSentenceWordUnits.length > 0 ? (
              <div
                data-testid="variants-original-sentence-words"
                className="flex flex-wrap items-start gap-x-2.5 sm:gap-x-3 gap-y-2 mt-1 select-text"
              >
                {originalSentenceWordUnits.map((unit) => {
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
                      data-testid="variants-original-word-unit"
                      className="inline-flex items-start flex-nowrap shrink-0 max-w-full"
                    >
                      {unit.leadingPunctuation && (
                        <span className="text-base sm:text-lg font-bold text-slate-700 dark:text-slate-300 leading-snug whitespace-nowrap select-none mr-0.5">
                          {unit.leadingPunctuation}
                        </span>
                      )}
                      <div className="flex flex-col items-center">
                        <span
                          data-testid="variants-original-word-hanzi"
                          className={`text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 leading-snug tracking-wide ${
                            hasChineseChar ? "whitespace-nowrap" : "break-words"
                          }`}
                        >
                          {word.char}
                        </span>
                        {displayWordPinyin && (
                          <span
                            data-testid="variants-original-word-pinyin"
                            className="text-[11px] sm:text-xs font-medium font-sans leading-tight tracking-wide text-rose-600 dark:text-rose-400 text-center whitespace-nowrap mt-0.5"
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
                <p className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 leading-snug">
                  {sentence.text}
                </p>
                {sentence.pinyin && (
                  <p className="text-xs sm:text-sm text-rose-600 dark:text-rose-400 font-medium mt-0.5">
                    {sentence.pinyin}
                  </p>
                )}
              </>
            )}
            {resolvedTranslation && (
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-2">
                {resolvedTranslation}
              </p>
            )}
          </div>

          {/* Loading State */}
          {isLoading && (
            <div className="py-12 flex flex-col items-center justify-center text-center gap-3">
              <Loader2 className="w-8 h-8 text-indigo-500 animate-spin" />
              <div>
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  Analyzing sentence &amp; crafting natural variants...
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Comparing Everyday Casual, Concise/Idiomatic, and Polite/Formal registers
                </p>
              </div>
            </div>
          )}

          {/* Error State */}
          {!isLoading && error && (
            <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold text-rose-800 dark:text-rose-200">
                  Could not load variants
                </p>
                <p className="text-xs text-rose-700 dark:text-rose-300 mt-1 break-words">
                  {error}
                </p>
                <button
                  onClick={() => fetchVariants(true)}
                  className="mt-2.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  Try Again
                </button>
              </div>
            </div>
          )}

          {/* Variant Cards */}
          {!isLoading && !error && result && result.variants.length > 0 && (
            <div className="space-y-3">
              {result.variants.map((variant, idx) => {
                const style =
                  REGISTER_STYLES[variant.register] ||
                  REGISTER_STYLES["Everyday Casual"];
                const addKey = `${sentence.id}:${idx}:${variant.chinese.trim()}`;
                const alreadyInDeck =
                  Boolean(addedKeys[addKey]) ||
                  existingSentenceTexts.includes(variant.chinese.trim());

                return (
                  <div
                    key={`${sentence.id}-variant-${idx}`}
                    data-testid={`variant-card-${idx}`}
                    className={`p-4 rounded-xl bg-white dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 border-l-4 ${style.border} shadow-xs space-y-2.5`}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-bold border ${style.badge}`}
                      >
                        {variant.register}
                      </span>

                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => handlePlayAudio(variant.chinese, idx)}
                          className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                            playingIdx === idx
                              ? "bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400"
                              : "bg-slate-100 dark:bg-slate-700/70 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
                          }`}
                          title="Listen to Mandarin pronunciation"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>{playingIdx === idx ? "Stop" : "Listen"}</span>
                        </button>

                        <button
                          onClick={() => handleCopy(variant, idx)}
                          className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-700/70 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                          title="Copy Mandarin, Pinyin & English"
                        >
                          {copiedIdx === idx ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                              <span className="text-emerald-600 dark:text-emerald-400">
                                Copied
                              </span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">Copy</span>
                            </>
                          )}
                        </button>

                        {onAddToActiveDeck && (
                          <button
                            onClick={() => handleAddCard(variant, idx)}
                            disabled={alreadyInDeck}
                            data-testid={`btn-add-variant-card-${idx}`}
                            className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold transition-colors ${
                              alreadyInDeck
                                ? "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 cursor-default"
                                : "bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer active:scale-95"
                            }`}
                            title={
                              alreadyInDeck
                                ? "Already in Active Deck"
                                : "Add this variant to the Active Deck as a new card"
                            }
                          >
                            {alreadyInDeck ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>Added</span>
                              </>
                            ) : (
                              <>
                                <Plus className="w-3.5 h-3.5" />
                                <span>Add as Card</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    <div>
                      <p className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 leading-snug">
                        {variant.chinese}
                      </p>
                      {variant.pinyin && (
                        <p className="text-sm font-medium text-rose-600 dark:text-rose-400 mt-0.5">
                          {variant.pinyin}
                        </p>
                      )}
                      {variant.english && (
                        <p className="text-sm text-slate-700 dark:text-slate-200 mt-1">
                          {variant.english}
                        </p>
                      )}
                    </div>

                    {variant.nuance && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 pt-1.5 border-t border-slate-100 dark:border-slate-700/60 leading-relaxed">
                        {variant.nuance}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
