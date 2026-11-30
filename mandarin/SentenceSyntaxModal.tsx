import React, { useState, useEffect, useMemo } from "react";
import {
  X,
  Volume2,
  Copy,
  Check,
  RotateCcw,
  Loader2,
  BookOpen,
  Sparkles,
  Info,
  CheckCircle2,
  Network,
  Clock,
  MapPin,
  Activity,
  Package,
  User,
  HelpCircle,
  Zap,
  Layers,
} from "lucide-react";
import {
  Sentence,
  WordItem,
  AudioSettings,
  SentenceSyntaxAnalysis,
  SyntaxSegment,
  SyntaxConstituentCode,
} from "../types";
import { ttsEngine } from "../utils/speechSynthesis";
import {
  getCachedSyntaxAnalysis,
  saveCachedSyntaxAnalysis,
  generateInstantClientSyntaxAnalysis,
  getOrComputeSentenceConstituentSequence,
  alignSyntaxSegmentsToWordTokens,
} from "../utils/syntaxCache";
import {
  getSentenceImportIndex,
  convertToPinyin,
  segmentMandarinText,
  groupWordsWithPunctuation,
  formatCompoundWordPinyin,
} from "../utils/pinyinUtils";
import { lookupBuiltInDictionary, BUILT_IN_DICTIONARY } from "../utils/hskDictionary";
import { getCustomCompoundEntryByWord } from "../utils/mandarinDictionary";
import { translationService } from "../utils/translationService";

interface SentenceSyntaxModalProps {
  sentence: Sentence | null;
  sentenceIndex?: number;
  englishTranslation?: string;
  settings: AudioSettings;
  allSentences?: Sentence[];
  onUpdateSentenceNotes?: (sentenceId: string, notes: string) => void;
  onBatchConstituentSequences?: (sequences: Record<string, string>) => void;
  onClose: () => void;
}

// Constituent color definitions
export const CONSTITUENT_THEMES: Record<
  string,
  {
    name: string;
    code: string;
    zhName: string;
    bg: string;
    border: string;
    badgeBg: string;
    text: string;
    pillBg: string;
    subtleBg: string;
    darkSubtleBg: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  subject: {
    name: "Subject",
    code: "S",
    zhName: "主语",
    bg: "bg-blue-50 dark:bg-blue-950/40",
    border: "border-blue-200 dark:border-blue-800",
    badgeBg: "bg-blue-600 text-white",
    text: "text-blue-700 dark:text-blue-300",
    pillBg: "bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-200",
    subtleBg: "bg-blue-50/60",
    darkSubtleBg: "dark:bg-blue-950/20",
    icon: User,
  },
  time: {
    name: "Time",
    code: "T",
    zhName: "时间状语",
    bg: "bg-amber-50 dark:bg-amber-950/40",
    border: "border-amber-200 dark:border-amber-800",
    badgeBg: "bg-amber-600 text-white",
    text: "text-amber-700 dark:text-amber-300",
    pillBg: "bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200",
    subtleBg: "bg-amber-50/60",
    darkSubtleBg: "dark:bg-amber-950/20",
    icon: Clock,
  },
  place: {
    name: "Place",
    code: "P",
    zhName: "地点状语",
    bg: "bg-emerald-50 dark:bg-emerald-950/40",
    border: "border-emerald-200 dark:border-emerald-800",
    badgeBg: "bg-emerald-600 text-white",
    text: "text-emerald-700 dark:text-emerald-300",
    pillBg: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200",
    subtleBg: "bg-emerald-50/60",
    darkSubtleBg: "dark:bg-emerald-950/20",
    icon: MapPin,
  },
  verb: {
    name: "Action/Verb",
    code: "V",
    zhName: "谓语动词",
    bg: "bg-rose-50 dark:bg-rose-950/40",
    border: "border-rose-200 dark:border-rose-800",
    badgeBg: "bg-rose-600 text-white",
    text: "text-rose-700 dark:text-rose-300",
    pillBg: "bg-rose-100 text-rose-800 dark:bg-rose-900/60 dark:text-rose-200",
    subtleBg: "bg-rose-50/60",
    darkSubtleBg: "dark:bg-rose-950/20",
    icon: Activity,
  },
  object: {
    name: "Object",
    code: "O",
    zhName: "宾语",
    bg: "bg-purple-50 dark:bg-purple-950/40",
    border: "border-purple-200 dark:border-purple-800",
    badgeBg: "bg-purple-600 text-white",
    text: "text-purple-700 dark:text-purple-300",
    pillBg: "bg-purple-100 text-purple-800 dark:bg-purple-900/60 dark:text-purple-200",
    subtleBg: "bg-purple-50/60",
    darkSubtleBg: "dark:bg-purple-950/20",
    icon: Package,
  },
  adverbial: {
    name: "Adverbial",
    code: "Adv",
    zhName: "状语",
    bg: "bg-cyan-50 dark:bg-cyan-950/40",
    border: "border-cyan-200 dark:border-cyan-800",
    badgeBg: "bg-cyan-600 text-white",
    text: "text-cyan-700 dark:text-cyan-300",
    pillBg: "bg-cyan-100 text-cyan-800 dark:bg-cyan-900/60 dark:text-cyan-200",
    subtleBg: "bg-cyan-50/60",
    darkSubtleBg: "dark:bg-cyan-950/20",
    icon: Sparkles,
  },
  complement: {
    name: "Complement",
    code: "C",
    zhName: "补语",
    bg: "bg-teal-50 dark:bg-teal-950/40",
    border: "border-teal-200 dark:border-teal-800",
    badgeBg: "bg-teal-600 text-white",
    text: "text-teal-700 dark:text-teal-300",
    pillBg: "bg-teal-100 text-teal-800 dark:bg-teal-900/60 dark:text-teal-200",
    subtleBg: "bg-teal-50/60",
    darkSubtleBg: "dark:bg-teal-950/20",
    icon: Layers,
  },
  particle: {
    name: "Particle",
    code: "Part",
    zhName: "助词",
    bg: "bg-slate-100 dark:bg-slate-800/60",
    border: "border-slate-300 dark:border-slate-700",
    badgeBg: "bg-slate-600 text-white",
    text: "text-slate-700 dark:text-slate-300",
    pillBg: "bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-200",
    subtleBg: "bg-slate-50",
    darkSubtleBg: "dark:bg-slate-800/30",
    icon: Info,
  },
  other: {
    name: "Other",
    code: "Other",
    zhName: "其他",
    bg: "bg-slate-50 dark:bg-slate-800/40",
    border: "border-slate-200 dark:border-slate-800",
    badgeBg: "bg-slate-500 text-white",
    text: "text-slate-600 dark:text-slate-400",
    pillBg: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
    subtleBg: "bg-slate-50",
    darkSubtleBg: "dark:bg-slate-800/20",
    icon: HelpCircle,
  },
};

export interface IndividualSyntaxToken {
  id: string;
  text: string;
  pinyin: string;
  english: string;
  constituent: string;
  roleCode: string;
  roleLabel: string;
  zhName: string;
  explanation?: string;
  theme: (typeof CONSTITUENT_THEMES)[keyof typeof CONSTITUENT_THEMES];
}

export const SentenceSyntaxModal: React.FC<SentenceSyntaxModalProps> = ({
  sentence,
  sentenceIndex,
  englishTranslation,
  settings,
  allSentences = [],
  onUpdateSentenceNotes,
  onBatchConstituentSequences,
  onClose,
}) => {
  const sentenceChinese = sentence
    ? sentence.words && sentence.words.length > 0
      ? sentence.words.map((w) => w.char).join("")
      : sentence.text
    : "";

  const effectiveTranslation =
    englishTranslation ||
    sentence?.englishTranslation ||
    sentence?.translation ||
    "";

  // Compound-separated Hanzi + Pinyin word units for Target Mandarin Sentence
  const targetWordUnits = useMemo(() => {
    if (!sentenceChinese) return [];
    const liveWords = segmentMandarinText(sentenceChinese);
    let displayWords: WordItem[] = liveWords;

    if (
      sentence?.words &&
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
  }, [sentence, sentenceChinese]);

  // Check persistent cache immediately on initial render for instant zero-latency display
  const cachedInitial = sentenceChinese ? getCachedSyntaxAnalysis(sentenceChinese) : null;
  const instantInitial = !cachedInitial && sentenceChinese
    ? generateInstantClientSyntaxAnalysis(sentenceChinese, sentence?.pinyin, effectiveTranslation)
    : null;

  const [loading, setLoading] = useState<boolean>(!cachedInitial);
  const [isCachedHit, setIsCachedHit] = useState<boolean>(!!cachedInitial);
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<SentenceSyntaxAnalysis | null>(cachedInitial || instantInitial);
  const [copied, setCopied] = useState<boolean>(false);
  const [isPlayingAudio, setIsPlayingAudio] = useState<boolean>(false);
  const [hoveredRole, setHoveredRole] = useState<string | null>(null);
  const [isAnalyzingAll, setIsAnalyzingAll] = useState<boolean>(false);
  const [analyzeAllProgress, setAnalyzeAllProgress] = useState<{ current: number; total: number } | null>(null);
  const [analyzeAllDoneMsg, setAnalyzeAllDoneMsg] = useState<string | null>(null);

  // Dynamic translations cache for segments lacking English gloss
  const [segmentTranslations, setSegmentTranslations] = useState<Record<string, string>>({});

  // Robust resolver for segment Pinyin: guarantees Pinyin is never empty/hidden
  const resolveSegmentPinyin = (seg: SyntaxSegment): string => {
    if (seg.pinyin && seg.pinyin.trim()) return seg.pinyin.trim();

    // 1. Check if sentence words contain this exact segment text
    if (sentence?.words && sentence.words.length > 0) {
      const exactMatch = sentence.words.find((w) => w.char === seg.text);
      if (exactMatch?.pinyin?.trim()) return exactMatch.pinyin.trim();

      // Check if contiguous words form this segment
      const matchingWords: string[] = [];
      let accum = "";
      for (const w of sentence.words) {
        if (seg.text.includes(w.char)) {
          accum += w.char;
          if (w.pinyin) matchingWords.push(w.pinyin);
          if (accum === seg.text) break;
        }
      }
      if (accum === seg.text && matchingWords.length > 0) {
        return matchingWords.join(" ");
      }
    }

    // 2. Direct conversion via convertToPinyin
    const directPinyin = convertToPinyin(seg.text);
    if (directPinyin && directPinyin.trim()) return directPinyin.trim();

    return "—";
  };

  // Robust resolver for segment English: guarantees English is never empty/hidden
  const resolveSegmentEnglish = (seg: SyntaxSegment): string => {
    if (seg.english && seg.english.trim()) return seg.english.trim();
    if (segmentTranslations[seg.text]) return segmentTranslations[seg.text];

    // 1. Check constituent entry in analysis
    if (analysis?.constituents) {
      const constituentKey = seg.constituent as keyof typeof analysis.constituents;
      const constituentData = analysis.constituents[constituentKey];
      if (constituentData?.english && constituentData.english.trim()) {
        return constituentData.english.trim();
      }
    }

    // 2. Check sentence.words matching token
    if (sentence?.words && sentence.words.length > 0) {
      const exactWord = sentence.words.find((w) => w.char === seg.text);
      if (
        exactWord?.meaning &&
        exactWord.meaning.trim() &&
        exactWord.meaning !== "Mandarin Character" &&
        exactWord.meaning !== "Mandarin Word"
      ) {
        return exactWord.meaning.trim();
      }

      // Check subwords
      const subMeanings: string[] = [];
      let accum = "";
      for (const w of sentence.words) {
        if (seg.text.includes(w.char)) {
          accum += w.char;
          if (
            w.meaning &&
            w.meaning !== "Mandarin Character" &&
            w.meaning !== "Mandarin Word"
          ) {
            subMeanings.push(w.meaning);
          }
          if (accum === seg.text) break;
        }
      }
      if (accum === seg.text && subMeanings.length > 0) {
        return subMeanings.join(" ");
      }
    }

    // 3. Custom compounds dictionary
    const custom = getCustomCompoundEntryByWord(seg.text);
    if (custom?.englishTranslation && custom.englishTranslation.trim()) {
      return custom.englishTranslation.trim();
    }

    // 4. Built-in HSK dictionary
    const builtIn = lookupBuiltInDictionary(seg.text);
    if (builtIn && builtIn !== "Mandarin Character" && builtIn !== "Mandarin Word") {
      return builtIn;
    }

    // 5. Translation service persistent cache
    const cached = translationService.getCached(seg.text);
    if (cached && cached !== "Mandarin Character" && cached !== "Mandarin Word") {
      return cached;
    }

    // 6. Common built-in vocabulary map
    if (BUILT_IN_DICTIONARY[seg.text]) {
      return BUILT_IN_DICTIONARY[seg.text];
    }

    return seg.roleLabel || "—";
  };

  // Segmented Sentence Syntax Flow: Decompound word pills and render each segmented token as an individual, separate pill
  const individualTokens = useMemo<IndividualSyntaxToken[]>(() => {
    if (!analysis) return [];

    const rawTokens: WordItem[] =
      sentence?.words && sentence.words.length > 0
        ? sentence.words
        : segmentMandarinText(sentenceChinese);

    // Filter to valid tokens that contain Chinese characters or words (excluding standalone punctuation / whitespace)
    const validTokens = rawTokens.filter(
      (t) => t.char && /[\u4e00-\u9fa5a-zA-Z0-9]/.test(t.char)
    );

    // Align SyntaxSegments onto tokenized words using strict forward non-overlapping character spans
    const alignedSegments = alignSyntaxSegmentsToWordTokens(
      analysis.segments || [],
      validTokens
    );

    const tokensToRender: IndividualSyntaxToken[] = [];

    for (let idx = 0; idx < validTokens.length; idx++) {
      const token = validTokens[idx];
      const tokenText = token.char.trim();
      if (!tokenText) continue;

      const matchedSeg = alignedSegments[idx] || null;

      let constituent: SyntaxSegment["constituent"] = matchedSeg?.constituent || "other";
      let roleCode: SyntaxConstituentCode = matchedSeg?.roleCode || "Other";
      let roleLabel = matchedSeg?.roleLabel || "Clause";
      let explanation = matchedSeg?.explanation || undefined;

      // Exact constituent match fallback (only when span alignment yielded nothing, never loose single-char substring match)
      if (!matchedSeg && analysis.constituents) {
        for (const [cKey, cVal] of Object.entries(analysis.constituents)) {
          const cText = ((cVal as any)?.text || "").trim();
          if (cText && (cText === tokenText || (tokenText.length >= 2 && cText.includes(tokenText)))) {
            constituent = cKey as SyntaxSegment["constituent"];
            const th = CONSTITUENT_THEMES[cKey] || CONSTITUENT_THEMES.other;
            roleCode = th.code as SyntaxConstituentCode;
            roleLabel = th.name + ` (${th.code})`;
            explanation = (cVal as any).explanation;
            break;
          }
        }
      }

      const theme = CONSTITUENT_THEMES[constituent] || CONSTITUENT_THEMES.other;

      // Resolve individual token Pinyin
      let tokenPinyin = token.pinyin ? token.pinyin.trim() : "";
      if (!tokenPinyin) {
        tokenPinyin = resolveSegmentPinyin({
          text: tokenText,
          constituent: constituent as any,
          roleCode: roleCode as any,
          roleLabel,
        });
      }
      if (!tokenPinyin || tokenPinyin === "—") {
        tokenPinyin = convertToPinyin(tokenText);
      }

      // Resolve individual token English meaning
      let tokenEnglish = "";
      if (
        token.meaning &&
        token.meaning.trim() &&
        token.meaning !== "Mandarin Character" &&
        token.meaning !== "Mandarin Word"
      ) {
        tokenEnglish = token.meaning.trim();
      }
      if (!tokenEnglish && segmentTranslations[tokenText]) {
        tokenEnglish = segmentTranslations[tokenText];
      }
      if (!tokenEnglish) {
        const custom = getCustomCompoundEntryByWord(tokenText);
        if (custom?.englishTranslation && custom.englishTranslation.trim()) {
          tokenEnglish = custom.englishTranslation.trim();
        }
      }
      if (!tokenEnglish) {
        const builtIn = lookupBuiltInDictionary(tokenText);
        if (builtIn && builtIn !== "Mandarin Character" && builtIn !== "Mandarin Word") {
          tokenEnglish = builtIn;
        }
      }
      if (!tokenEnglish) {
        const cached = translationService.getCached(tokenText);
        if (cached && cached !== "Mandarin Character" && cached !== "Mandarin Word") {
          tokenEnglish = cached;
        }
      }
      if (!tokenEnglish && BUILT_IN_DICTIONARY[tokenText]) {
        tokenEnglish = BUILT_IN_DICTIONARY[tokenText];
      }
      if (!tokenEnglish && matchedSeg?.english && matchedSeg.text === tokenText) {
        tokenEnglish = matchedSeg.english.trim();
      }
      if (!tokenEnglish) {
        tokenEnglish = roleLabel || "—";
      }

      tokensToRender.push({
        id: `token-${idx}-${tokenText}`,
        text: tokenText,
        pinyin: tokenPinyin || "—",
        english: tokenEnglish,
        constituent,
        roleCode,
        roleLabel,
        zhName: theme.zhName,
        theme,
        explanation,
      });
    }

    // Safety fallback: if validTokens was empty but analysis.segments has text, de-compound each segment directly
    if (tokensToRender.length === 0 && analysis.segments && analysis.segments.length > 0) {
      analysis.segments.forEach((seg, sIdx) => {
        const subWords = segmentMandarinText(seg.text);
        const validSub = subWords.filter(
          (w) => w.char && /[\u4e00-\u9fa5a-zA-Z0-9]/.test(w.char)
        );
        const theme = CONSTITUENT_THEMES[seg.constituent] || CONSTITUENT_THEMES.other;

        if (validSub.length > 0) {
          validSub.forEach((sub, subIdx) => {
            tokensToRender.push({
              id: `seg-${sIdx}-sub-${subIdx}-${sub.char}`,
              text: sub.char,
              pinyin: sub.pinyin || convertToPinyin(sub.char) || "—",
              english: sub.meaning || resolveSegmentEnglish({ ...seg, text: sub.char }),
              constituent: seg.constituent,
              roleCode: seg.roleCode,
              roleLabel: seg.roleLabel,
              zhName: theme.zhName,
              theme,
              explanation: seg.explanation,
            });
          });
        } else if (seg.text && seg.text.trim()) {
          tokensToRender.push({
            id: `seg-${sIdx}-${seg.text}`,
            text: seg.text.trim(),
            pinyin: resolveSegmentPinyin(seg),
            english: resolveSegmentEnglish(seg),
            constituent: seg.constituent,
            roleCode: seg.roleCode,
            roleLabel: seg.roleLabel,
            zhName: theme.zhName,
            theme,
            explanation: seg.explanation,
          });
        }
      });
    }

    return tokensToRender;
  }, [analysis, sentence, sentenceChinese, segmentTranslations]);

  // Background hydration for any segment or individual token lacking English
  useEffect(() => {
    let isMounted = true;

    // 1. Hydrate analysis segments
    if (analysis?.segments && analysis.segments.length > 0) {
      for (const seg of analysis.segments) {
        if (!seg.english || !seg.english.trim()) {
          const text = seg.text?.trim();
          if (text && !segmentTranslations[text]) {
            translationService
              .lookupWord(text)
              .then((res) => {
                if (
                  isMounted &&
                  res?.translation &&
                  res.translation !== "Mandarin Character" &&
                  res.translation !== "Mandarin Word"
                ) {
                  setSegmentTranslations((prev) => ({
                    ...prev,
                    [text]: res.translation,
                  }));
                }
              })
              .catch(() => {});
          }
        }
      }
    }

    // 2. Hydrate individual segmented tokens
    if (individualTokens && individualTokens.length > 0) {
      for (const token of individualTokens) {
        const text = token.text?.trim();
        if (
          text &&
          (!token.english ||
            token.english === "—" ||
            token.english === token.roleLabel ||
            token.english === "Clause")
        ) {
          if (!segmentTranslations[text]) {
            translationService
              .lookupWord(text)
              .then((res) => {
                if (
                  isMounted &&
                  res?.translation &&
                  res.translation !== "Mandarin Character" &&
                  res.translation !== "Mandarin Word"
                ) {
                  setSegmentTranslations((prev) => ({
                    ...prev,
                    [text]: res.translation,
                  }));
                }
              })
              .catch(() => {});
          }
        }
      }
    }

    return () => {
      isMounted = false;
    };
  }, [analysis?.segments, individualTokens]);

  const handleAnalyzeAll = async () => {
    const targetSentences = allSentences.length > 0 ? allSentences : (sentence ? [sentence] : []);
    if (targetSentences.length === 0) return;

    setIsAnalyzingAll(true);
    setAnalyzeAllProgress({ current: 0, total: targetSentences.length });
    setAnalyzeAllDoneMsg(null);

    const newSequences: Record<string, string> = {};

    try {
      for (let i = 0; i < targetSentences.length; i++) {
        const s = targetSentences[i];
        const sText = s.words && s.words.length > 0 ? s.words.map((w) => w.char).join("") : s.text;
        const seq = getOrComputeSentenceConstituentSequence(
          sText,
          s.pinyin,
          s.englishTranslation || s.translation
        );
        newSequences[s.id] = seq;
        newSequences[sText.trim()] = seq;

        // If this is the current sentence in the modal, update analysis state if not already set
        if (s.id === sentence?.id || sText.trim() === sentenceChinese.trim()) {
          const updatedAnalysis = getCachedSyntaxAnalysis(sText.trim());
          if (updatedAnalysis) {
            setAnalysis(updatedAnalysis);
          }
        }

        setAnalyzeAllProgress({ current: i + 1, total: targetSentences.length });

        // Yield slightly every 10 sentences for UI fluidity
        if (i % 10 === 0 && i > 0) {
          await new Promise((r) => setTimeout(r, 10));
        }
      }

      onBatchConstituentSequences?.(newSequences);
      setAnalyzeAllDoneMsg(`Processed all ${targetSentences.length} sentence cards! Constituent sequences are now displayed at the top of each card.`);
      setTimeout(() => {
        setAnalyzeAllDoneMsg(null);
      }, 5000);
    } catch (e) {
      console.error("Error analyzing all sentences:", e);
    } finally {
      setIsAnalyzingAll(false);
      setAnalyzeAllProgress(null);
    }
  };

  // Fetch or retrieve cached syntactic analysis
  useEffect(() => {
    if (!sentenceChinese) return;

    // Check local persistent cache
    const cached = getCachedSyntaxAnalysis(sentenceChinese);
    if (cached) {
      setAnalysis(cached);
      setIsCachedHit(true);
      setLoading(false);
      return;
    }

    // Set immediate instant heuristic analysis so modal is never blank
    const instant = generateInstantClientSyntaxAnalysis(sentenceChinese, sentence?.pinyin, effectiveTranslation);
    setAnalysis(instant);
    setLoading(true);
    setIsCachedHit(false);

    let isMounted = true;
    const fetchSyntaxAnalysis = async () => {
      setError(null);

      try {
        const response = await fetch("/api/gemini/analyze-syntax", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sentenceText: sentenceChinese,
            pinyin: sentence?.pinyin || "",
            englishTranslation: effectiveTranslation,
          }),
        });

        if (!response.ok) {
          throw new Error(`Server returned error (${response.status})`);
        }

        const resData = await response.json();
        if (isMounted) {
          if (resData.success && resData.data) {
            setAnalysis(resData.data);
            saveCachedSyntaxAnalysis(sentenceChinese, resData.data);
            setIsCachedHit(true);
          } else {
            throw new Error(resData.error || "Failed to analyze syntax");
          }
        }
      } catch (err: any) {
        if (isMounted) {
          console.error("Syntax analysis fetch failed:", err);
          // If we already have instant heuristic analysis, keep it gracefully without blocking
          if (!analysis) {
            setError(err.message || "Failed to perform syntactic analysis");
          }
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    fetchSyntaxAnalysis();

    return () => {
      isMounted = false;
    };
  }, [sentenceChinese, sentence?.pinyin, effectiveTranslation]);

  // Audio playback handler
  const handlePlaySentence = () => {
    if (!sentenceChinese) return;
    setIsPlayingAudio(true);
    ttsEngine.speak(sentenceChinese, {
      rate: settings.rate,
      pitch: settings.pitch,
      preservePitch: settings.preservePitch ?? true,
      volume: settings.volume,
      lang: "zh-CN",
      onEnd: () => setIsPlayingAudio(false),
      onError: () => setIsPlayingAudio(false),
    });
  };

  // Copy syntactic breakdown to clipboard
  const handleCopyBreakdown = () => {
    if (!analysis) return;
    const lines = [
      `Mandarin Sentence: ${sentenceChinese}`,
      `Pinyin: ${sentence?.pinyin || analysis.pinyin}`,
      `English: ${effectiveTranslation || analysis.englishTranslation}`,
      `Syntax Pattern: ${analysis.structurePattern}`,
      ``,
      `--- Segmented Sentence Syntax Flow ---`,
      ...(individualTokens.length > 0 ? individualTokens : analysis.segments || []).map(
        (t: any) =>
          `${t.roleLabel || t.constituent} [${t.roleCode}]: ${t.text} (${t.pinyin || ""}) - ${t.english || ""}`
      ),
      ``,
      `Summary: ${analysis.summary}`,
    ];

    navigator.clipboard.writeText(lines.join("\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (!sentence) return null;

  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 md:p-6 overflow-hidden animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        id="sentence-syntax-modal"
        className="relative bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-3xl shadow-2xl w-full max-w-3xl h-[95dvh] sm:h-auto sm:max-h-[90vh] max-h-[96dvh] flex flex-col min-h-0 overflow-hidden my-auto animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-3 sm:px-5 sm:py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 sm:gap-3 bg-slate-50/80 dark:bg-slate-900/80 shrink-0">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <div className="p-2 sm:p-2.5 rounded-xl bg-indigo-100 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-400 shrink-0">
              <Network className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                <h3 className="text-sm sm:text-base md:text-lg font-bold text-slate-900 dark:text-white truncate">
                  Mandarin Syntactic Analysis
                </h3>
                {sentenceIndex !== undefined && (
                  <span className="text-[10px] sm:text-xs font-semibold px-1.5 sm:px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 shrink-0">
                    #{getSentenceImportIndex(sentence, sentenceIndex)}
                  </span>
                )}
                {isCachedHit && !loading && (
                  <span className="hidden xs:inline-flex items-center gap-1 text-[10px] font-bold px-1.5 sm:px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/60 dark:border-emerald-800/60 shrink-0" title="Retrieved instantly from local cache (<10ms)">
                    <Zap className="w-2.5 h-2.5 sm:w-3 sm:h-3 text-emerald-600" />
                    Instant Cache
                  </span>
                )}
              </div>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate hidden xs:block">
                Segmented Chinese sentence structure: Subject (S), Time (T), Place (P), Action/Verb (V), Object (O)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 flex-wrap sm:flex-nowrap">
            <button
              onClick={handlePlaySentence}
              disabled={isPlayingAudio}
              className="p-1.5 sm:p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer"
              title="Listen to sentence"
            >
              <Volume2 className={`w-4 h-4 ${isPlayingAudio ? "text-indigo-600 animate-pulse" : ""}`} />
            </button>
            <button
              onClick={handleCopyBreakdown}
              disabled={!analysis}
              className="p-1.5 sm:p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors cursor-pointer"
              title="Copy syntactic breakdown"
            >
              {copied ? (
                <Check className="w-4 h-4 text-emerald-600" />
              ) : (
                <Copy className="w-4 h-4" />
              )}
            </button>

            {/* 'Analyze All' Button in Top Action Bar */}
            <button
              id="btn-syntax-analyze-all"
              type="button"
              onClick={handleAnalyzeAll}
              disabled={isAnalyzingAll || (allSentences.length === 0 && !sentence)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white transition-all shadow-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
              title="Process all sentence cards and display their Constituent Sequence ($S + T + P + V + O$, including Adverbials and Complements, excluding particles) at the top of each card"
            >
              {isAnalyzingAll ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Analyzing All ({analyzeAllProgress?.current || 0}/{analyzeAllProgress?.total || 0})...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Analyze All</span>
                </>
              )}
            </button>

            <button
              onClick={onClose}
              className="p-1.5 sm:p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title="Close modal"
            >
              <X className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-3.5 sm:p-5 overflow-y-auto space-y-3.5 sm:space-y-5 flex-1 min-h-0 text-slate-900 dark:text-slate-100">
          {/* Target Sentence Banner */}
          <div className="p-3.5 sm:p-5 rounded-xl sm:rounded-2xl bg-gradient-to-br from-indigo-50/70 via-slate-50 to-blue-50/50 dark:from-indigo-950/30 dark:via-slate-900 dark:to-blue-950/20 border border-indigo-100/80 dark:border-indigo-900/60 shadow-xs space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap sm:flex-nowrap">
              <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 uppercase tracking-wider flex items-center gap-1.5 shrink-0">
                <BookOpen className="w-3.5 h-3.5" />
                Target Mandarin Sentence
              </span>
              {analysis?.structurePattern && (
                <span className="text-[11px] sm:text-xs font-mono font-bold px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-md sm:rounded-lg bg-indigo-600 text-white shadow-xs shrink-0">
                  {analysis.structurePattern}
                </span>
              )}
            </div>

            {/* Compound-Separated Hanzi & Centered Pinyin Units */}
            {targetWordUnits.length > 0 ? (
              <div
                data-testid="syntax-target-sentence-words"
                className="flex flex-wrap items-start gap-x-2.5 sm:gap-x-3.5 gap-y-2.5 pt-0.5 select-text"
              >
                {targetWordUnits.map((unit) => {
                  if (unit.isStandalonePunctuation && unit.standaloneText) {
                    return (
                      <span
                        key={unit.id}
                        className="inline-block text-lg sm:text-2xl font-serif font-medium leading-snug text-slate-700 dark:text-slate-300 select-none whitespace-nowrap shrink-0"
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
                      data-testid="syntax-target-word-unit"
                      className="inline-flex items-start flex-nowrap shrink-0 max-w-full"
                    >
                      {unit.leadingPunctuation && (
                        <span className="text-lg sm:text-2xl font-serif font-medium leading-snug text-slate-700 dark:text-slate-300 select-none whitespace-nowrap mr-0.5">
                          {unit.leadingPunctuation}
                        </span>
                      )}
                      <div className="flex flex-col items-center">
                        <span
                          data-testid="syntax-target-word-hanzi"
                          className={`text-lg sm:text-2xl font-serif font-medium leading-snug tracking-wide text-slate-900 dark:text-white ${
                            hasChineseChar ? "whitespace-nowrap" : "break-words"
                          }`}
                        >
                          {word.char}
                        </span>
                        {displayWordPinyin && (
                          <span
                            data-testid="syntax-target-word-pinyin"
                            className="text-[11px] sm:text-xs font-sans font-medium leading-tight tracking-wide text-indigo-600 dark:text-indigo-400 text-center whitespace-nowrap mt-0.5"
                          >
                            {displayWordPinyin}
                          </span>
                        )}
                      </div>
                      {unit.trailingPunctuation && (
                        <span className="text-lg sm:text-2xl font-serif font-medium leading-snug text-slate-700 dark:text-slate-300 select-none whitespace-nowrap ml-0.5">
                          {unit.trailingPunctuation}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <>
                <div className="text-base sm:text-2xl font-serif text-slate-900 dark:text-white font-medium tracking-wide break-words">
                  {sentenceChinese}
                </div>
                {sentence.pinyin && (
                  <div className="text-xs sm:text-sm font-sans text-indigo-600 dark:text-indigo-400 font-medium tracking-wide break-words">
                    {sentence.pinyin}
                  </div>
                )}
              </>
            )}

            {/* English Translation */}
            {effectiveTranslation && (
              <div className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 pt-1 border-t border-indigo-100/60 dark:border-indigo-900/40 break-words">
                "{effectiveTranslation}"
              </div>
            )}
          </div>

          {/* Success Notification Banner after Analyze All */}
          {analyzeAllDoneMsg && (
            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs animate-in fade-in duration-200">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{analyzeAllDoneMsg}</span>
            </div>
          )}

          {/* Non-blocking Skeleton Loading Progress Bar when refining in background */}
          {loading && (
            <div className="p-3.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-900/60 flex items-center justify-between gap-3 animate-pulse">
              <div className="flex items-center gap-2.5">
                <Loader2 className="w-4 h-4 text-indigo-600 animate-spin shrink-0" />
                <span className="text-xs font-semibold text-indigo-900 dark:text-indigo-200">
                  Parsing precise constituent syntax with Gemini Fast AI...
                </span>
              </div>
              <span className="text-[10px] font-mono font-medium px-2 py-0.5 rounded bg-indigo-200/60 dark:bg-indigo-900 text-indigo-800 dark:text-indigo-300">
                &lt; 300ms
              </span>
            </div>
          )}

          {/* Error State if completely empty */}
          {error && !analysis && (
            <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-center space-y-2">
              <p className="text-xs sm:text-sm text-rose-700 dark:text-rose-300 font-medium">
                {error}
              </p>
              <button
                onClick={() => {
                  setLoading(true);
                  setError(null);
                  fetch("/api/gemini/analyze-syntax", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      sentenceText: sentenceChinese,
                      pinyin: sentence?.pinyin || "",
                      englishTranslation: effectiveTranslation,
                    }),
                  })
                    .then((res) => res.json())
                    .then((d) => {
                      if (d.success && d.data) {
                        setAnalysis(d.data);
                        saveCachedSyntaxAnalysis(sentenceChinese, d.data);
                        setIsCachedHit(true);
                      } else {
                        setError(d.error || "Analysis failed");
                      }
                    })
                    .catch((e) => setError(e.message))
                    .finally(() => setLoading(false));
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 text-white hover:bg-rose-700 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Retry Analysis
              </button>
            </div>
          )}

          {/* Analysis Content & S-T-P-V-O Breakdown */}
          {analysis && (
            <div className="space-y-4 sm:space-y-5">
              {/* Constituent Legend Bar */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                    Mandarin Constituent Sequence (S-T-P-V-O)
                  </h4>
                  <span className="text-[11px] text-slate-500">
                    Hover/Tap to highlight
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                  {[
                    { key: "subject", label: "Subject (S)", zh: "主语", code: "S" },
                    { key: "time", label: "Time (T)", zh: "时间", code: "T" },
                    { key: "place", label: "Place (P)", zh: "地点", code: "P" },
                    { key: "verb", label: "Action/Verb (V)", zh: "动词", code: "V" },
                    { key: "object", label: "Object (O)", zh: "宾语", code: "O" },
                    { key: "adverbial", label: "Adverbial (Adv)", zh: "状语", code: "Adv" },
                    { key: "complement", label: "Complement (C)", zh: "补语", code: "C" },
                    { key: "particle", label: "Particle", zh: "助词", code: "Part" },
                  ].map((item) => {
                    const theme = CONSTITUENT_THEMES[item.key] || CONSTITUENT_THEMES.other;
                    const isHovered = hoveredRole === item.key;
                    return (
                      <button
                        key={item.key}
                        onMouseEnter={() => setHoveredRole(item.key)}
                        onMouseLeave={() => setHoveredRole(null)}
                        onClick={() => setHoveredRole(hoveredRole === item.key ? null : item.key)}
                        className={`flex items-center px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                          isHovered
                            ? `${theme.badgeBg} ring-2 ring-indigo-500 shadow-xs`
                            : `${theme.pillBg} ${theme.border}`
                        }`}
                      >
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Explicit Highlighted Segmented Sentence View */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Network className="w-3.5 h-3.5 text-indigo-500" />
                  Segmented Sentence Syntax Flow
                </h4>

                <div className="p-3 sm:p-5 rounded-xl sm:rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex flex-wrap items-stretch gap-2 sm:gap-3">
                  {individualTokens.map((token) => {
                    const theme = token.theme;
                    const isHighlighted = !hoveredRole || hoveredRole === token.constituent;
                    const isDirectlyHovered = hoveredRole === token.constituent;

                    return (
                      <div
                        key={token.id}
                        onMouseEnter={() => setHoveredRole(token.constituent)}
                        onMouseLeave={() => setHoveredRole(null)}
                        className={`flex flex-col justify-between p-2.5 sm:p-3 rounded-xl border transition-all duration-200 flex-1 min-w-[85px] sm:min-w-[100px] ${
                          theme.bg
                        } ${theme.border} ${
                          isHighlighted ? "opacity-100 scale-100" : "opacity-40 scale-95"
                        } ${isDirectlyHovered ? "ring-2 ring-indigo-500 shadow-md" : "shadow-2xs"}`}
                      >
                        {/* Top Role Badge */}
                        <div className="flex items-center justify-between gap-1.5 mb-1.5">
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${theme.badgeBg}`}
                          >
                            {token.roleCode}
                          </span>
                          <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 truncate">
                            {token.zhName}
                          </span>
                        </div>

                        {/* Segment Text: 1. Hanzi, 2. Pinyin, 3. English Translation */}
                        <div className="text-center my-auto py-1">
                          <div className="text-base sm:text-xl font-serif font-bold text-slate-900 dark:text-white tracking-wide break-words">
                            {token.text}
                          </div>
                          <div className="text-[11px] font-sans text-indigo-600 dark:text-indigo-400 font-medium leading-none mt-1 mb-0.5 break-words">
                            {token.pinyin}
                          </div>
                          <div className="text-[11px] sm:text-xs font-medium text-slate-600 dark:text-slate-300 text-center leading-tight mt-1 break-words max-w-[130px] mx-auto">
                            {token.english}
                          </div>
                        </div>

                        {/* Bottom Role Label */}
                        <div className="mt-1.5 pt-1.5 border-t border-slate-200/60 dark:border-slate-700/60 text-center">
                          <div className={`text-[10px] font-bold ${theme.text} truncate`}>
                            {token.roleLabel}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Syntactic Structure Summary & Pedagogical Notes */}
              <div className="p-4 sm:p-5 rounded-2xl bg-indigo-50/50 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900/60 space-y-3">
                <div className="flex items-center gap-2">
                  <Info className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <h4 className="text-xs font-bold text-indigo-900 dark:text-indigo-200 uppercase tracking-wider">
                    Syntactic Rule & Pedagogical Summary
                  </h4>
                </div>

                <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  {analysis.summary}
                </p>

                {analysis.grammarNotes && analysis.grammarNotes.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-indigo-100 dark:border-indigo-900/60">
                    <span className="text-[11px] font-bold text-indigo-800 dark:text-indigo-300 uppercase tracking-wider block">
                      Key Grammar Principles:
                    </span>
                    <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-400 list-disc list-inside">
                      {analysis.grammarNotes.map((note, nIdx) => (
                        <li key={nIdx} className="leading-relaxed">
                          {note}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-3.5 sm:px-5 py-2.5 sm:py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex items-center justify-between gap-2 shrink-0">
          <div className="text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 min-w-0 truncate">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span className="truncate">Word Order Formula: <b>S + T + P + V + O</b></span>
          </div>

          <button
            onClick={onClose}
            className="px-3.5 sm:px-4 py-1.5 rounded-xl text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-700 transition-colors cursor-pointer shadow-xs shrink-0"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
