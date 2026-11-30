import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  X,
  Mic,
  Square,
  Volume2,
  Sparkles,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  RotateCcw,
  Award,
  ChevronRight,
  Info,
  HelpCircle,
  Play,
  Languages,
  Loader2,
  Repeat,
} from "lucide-react";
import { Sentence, PronunciationResult, CharacterAnalysis, AudioSettings, WordItem } from "../types";
import { speechRecognizer } from "../utils/speechRecognition";
import { ttsEngine } from "../utils/speechSynthesis";
import {
  getToneColorClass,
  getToneNumber,
  segmentMandarinText,
  groupWordsWithPunctuation,
  formatCompoundWordPinyin,
  applyPinyinToWords,
  convertToPinyin,
  isChinese,
  RenderWordUnit,
} from "../utils/pinyinUtils";
import { translationService } from "../utils/translationService";

interface PronunciationStudioProps {
  sentence: Sentence | null;
  onClose?: () => void;
  settings: AudioSettings;
  embedded?: boolean;
  autoPlayCompareAfterShadowing?: boolean;
  compareDelayMs?: number;
}

export const PronunciationStudio: React.FC<PronunciationStudioProps> = ({
  sentence,
  onClose,
  settings,
  embedded = false,
  autoPlayCompareAfterShadowing = true,
  compareDelayMs = 1000,
}) => {
  const compareDelayLabel = `${Number((compareDelayMs / 1000).toFixed(2))}s`;
  const [isRecording, setIsRecording] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [finalTranscript, setFinalTranscript] = useState("");
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisResult, setAnalysisResult] = useState<PronunciationResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedCharTip, setSelectedCharTip] = useState<CharacterAnalysis | null>(null);
  const [nativePlaying, setNativePlaying] = useState(false);
  const [playbackCharIndex, setPlaybackCharIndex] = useState<number | null>(null);
  const [activePlayingUnitId, setActivePlayingUnitId] = useState<string | null>(null);
  const [englishTranslation, setEnglishTranslation] = useState<string>(() => {
    return (
      sentence?.englishTranslation ||
      sentence?.translation ||
      (sentence?.text ? translationService.getCached(sentence.text) : "") ||
      ""
    );
  });
  const [isLoadingTranslation, setIsLoadingTranslation] = useState<boolean>(false);

  // Audio recording playback blob (Analyse Tone & Fluency pipeline)
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const [recordingMimeType, setRecordingMimeType] = useState<string>("audio/webm");
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const timerRef = useRef<any>(null);

  // Independent Record & Compare pipeline (strictly decoupled from Analyse Tone & Fluency)
  const [isCompareRecording, setIsCompareRecording] = useState(false);
  const [compareRecordingSeconds, setCompareRecordingSeconds] = useState(0);
  const [compareAudioUrl, setCompareAudioUrl] = useState<string | null>(null);
  const [comparePlaybackPhase, setComparePlaybackPhase] = useState<
    "idle" | "playing_reference" | "waiting_gap" | "playing_user"
  >("idle");
  const [compareErrorMsg, setCompareErrorMsg] = useState<string | null>(null);
  const compareMediaRecorderRef = useRef<MediaRecorder | null>(null);
  const compareAudioChunksRef = useRef<Blob[]>([]);
  const compareMediaStreamRef = useRef<MediaStream | null>(null);
  const compareMimeTypeRef = useRef<string>("audio/webm");
  const compareTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const compareGapTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const compareAudioElRef = useRef<HTMLAudioElement | null>(null);
  const compareAudioUrlRef = useRef<string | null>(null);
  const compareSequenceTokenRef = useRef<number>(0);

  const cancelCompareSequence = () => {
    compareSequenceTokenRef.current += 1;
    if (compareGapTimeoutRef.current) {
      clearTimeout(compareGapTimeoutRef.current);
      compareGapTimeoutRef.current = null;
    }
    if (compareAudioElRef.current) {
      try {
        compareAudioElRef.current.onended = null;
        compareAudioElRef.current.onerror = null;
        compareAudioElRef.current.pause();
        compareAudioElRef.current.src = "";
      } catch {}
      compareAudioElRef.current = null;
    }
    ttsEngine.stop();
    setNativePlaying(false);
    setPlaybackCharIndex(null);
    setComparePlaybackPhase("idle");
  };

  const stopCompareCaptureResources = () => {
    if (compareTimerRef.current) {
      clearInterval(compareTimerRef.current);
      compareTimerRef.current = null;
    }
    if (compareMediaRecorderRef.current && compareMediaRecorderRef.current.state !== "inactive") {
      try {
        compareMediaRecorderRef.current.onstop = null;
        compareMediaRecorderRef.current.stop();
      } catch {}
    }
    compareMediaRecorderRef.current = null;
    if (compareMediaStreamRef.current) {
      compareMediaStreamRef.current.getTracks().forEach((track) => track.stop());
      compareMediaStreamRef.current = null;
    }
  };

  const stopAnalyzeCaptureResources = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      try {
        mediaRecorderRef.current.onstop = null;
        mediaRecorderRef.current.stop();
      } catch {}
    }
    mediaRecorderRef.current = null;
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    try {
      speechRecognizer.stop();
    } catch {}
  };

  useEffect(() => {
    return () => {
      stopAnalyzeCaptureResources();
      cancelCompareSequence();
      stopCompareCaptureResources();
      if (compareAudioUrlRef.current) {
        URL.revokeObjectURL(compareAudioUrlRef.current);
        compareAudioUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    // Reset state on sentence change
    stopAnalyzeCaptureResources();
    setIsRecording(false);
    setLiveTranscript("");
    setFinalTranscript("");
    setIsAnalyzing(false);
    setAnalysisResult(null);
    setErrorMsg(null);
    setSelectedCharTip(null);
    setAudioUrl(null);
    setRecordingSeconds(0);
    setPlaybackCharIndex(null);
    setActivePlayingUnitId(null);
    setNativePlaying(false);

    // Reset independent Record & Compare state on sentence change
    cancelCompareSequence();
    stopCompareCaptureResources();
    setIsCompareRecording(false);
    setCompareRecordingSeconds(0);
    setCompareErrorMsg(null);
    if (compareAudioUrlRef.current) {
      URL.revokeObjectURL(compareAudioUrlRef.current);
      compareAudioUrlRef.current = null;
    }
    setCompareAudioUrl(null);

    if (!sentence) {
      setEnglishTranslation("");
      setIsLoadingTranslation(false);
      return;
    }

    const cachedOrProvided =
      sentence.englishTranslation ||
      sentence.translation ||
      translationService.getCached(sentence.text);

    if (cachedOrProvided) {
      setEnglishTranslation(cachedOrProvided);
      setIsLoadingTranslation(false);
    } else {
      setEnglishTranslation("");
      setIsLoadingTranslation(true);
      let isCurrent = true;
      translationService
        .translate(sentence.text)
        .then((res) => {
          if (isCurrent && res) {
            setEnglishTranslation(res);
          }
        })
        .catch((err) => {
          console.warn("Failed to fetch translation in PronunciationStudio:", err);
        })
        .finally(() => {
          if (isCurrent) {
            setIsLoadingTranslation(false);
          }
        });

      return () => {
        isCurrent = false;
      };
    }
  }, [sentence?.id, sentence?.text, sentence?.englishTranslation, sentence?.translation]);

  // Resolve raw sentence text & compound-segmented WordItem[] (always honoring live compound word boundaries)
  const rawSentenceText = useMemo(() => {
    if (!sentence) return "";
    return (
      sentence.text ||
      (sentence.words && sentence.words.length > 0 ? sentence.words.map((w) => w.char).join("") : "")
    ).trim();
  }, [sentence]);

  const segmentedWords: WordItem[] = useMemo(() => {
    if (!sentence || !rawSentenceText) return [];

    const liveSegmented = segmentMandarinText(rawSentenceText);
    const hasUsableSentenceWords =
      Array.isArray(sentence.words) &&
      sentence.words.length > 0 &&
      !sentence.words.some((w) => w.detachedFromCompound) &&
      !sentence.id?.startsWith("lookup-");

    if (hasUsableSentenceWords) {
      const sentenceJoined = sentence.words.map((w) => w.char).join("");
      if (sentenceJoined === rawSentenceText) {
        const sentenceSignatures = sentence.words.map((w) => w.char).join("|");
        const liveSignatures = liveSegmented.map((w) => w.char).join("|");
        if (sentenceSignatures === liveSignatures) {
          return sentence.words;
        }

        // Preserve any custom character-level pinyin overrides while keeping live compound boundaries
        const charPinyinOverride: Array<{ char: string; pinyin: string; toneNumber: number }> = [];
        for (const sw of sentence.words) {
          const chars = Array.from(sw.char || "");
          if (sw.charDetails && sw.charDetails.length === chars.length) {
            sw.charDetails.forEach((cd) => {
              charPinyinOverride.push({
                char: cd.char,
                pinyin: cd.pinyin,
                toneNumber: cd.toneNumber,
              });
            });
          } else {
            const syls = (sw.pinyin || "").trim().split(/\s+/).filter(Boolean);
            chars.forEach((c, idx) => {
              const p = syls.length === chars.length ? syls[idx] : "";
              charPinyinOverride.push({
                char: c,
                pinyin: p,
                toneNumber: p ? getToneNumber(p) : sw.toneNumber || 5,
              });
            });
          }
        }

        if (charPinyinOverride.length === Array.from(rawSentenceText).length) {
          let cursor = 0;
          return liveSegmented.map((lw) => {
            const len = Array.from(lw.char || "").length;
            const slice = charPinyinOverride.slice(cursor, cursor + len);
            cursor += len;
            const hasChineseChars = slice.some((item) => isChinese(item.char));
            if (!hasChineseChars || slice.some((item) => isChinese(item.char) && !item.pinyin)) {
              return lw;
            }
            const nextDetails = slice.map((item) => ({
              char: item.char,
              pinyin: item.pinyin,
              toneNumber: item.toneNumber,
            }));
            const chineseDetails = nextDetails.filter((cd) => isChinese(cd.char) && cd.pinyin);
            return {
              ...lw,
              pinyin: chineseDetails.map((cd) => cd.pinyin).join(" ") || lw.pinyin,
              toneNumber: chineseDetails[0]?.toneNumber ?? lw.toneNumber,
              charDetails: nextDetails,
            };
          });
        }
      }
    }

    if (sentence.pinyin && sentence.pinyin.trim()) {
      const targetChineseLen = Array.from(rawSentenceText).filter((c) => isChinese(c)).length;
      const sylCount = sentence.pinyin.trim().split(/\s+/).filter(Boolean).length;
      if (targetChineseLen > 0 && sylCount === targetChineseLen) {
        return applyPinyinToWords(liveSegmented, sentence.pinyin);
      }
    }

    return liveSegmented;
  }, [sentence, rawSentenceText]);

  const wordUnits: RenderWordUnit[] = useMemo(() => {
    return groupWordsWithPunctuation(segmentedWords);
  }, [segmentedWords]);

  interface UnitTrackingMeta {
    unit: RenderWordUnit;
    textStart: number;
    textEnd: number;
    zhChars: string[];
    zhStart: number;
    zhEnd: number;
    compoundPinyin: string;
    syllableParts: Array<{ text: string; toneNumber: number; needsApostropheBefore: boolean }>;
  }

  const unitTrackingList: UnitTrackingMeta[] = useMemo(() => {
    let textCursor = 0;
    let zhCursor = 0;

    return wordUnits.map((unit) => {
      if (unit.isStandalonePunctuation || !unit.word) {
        const len = (unit.standaloneText || "").length;
        const start = textCursor;
        textCursor += len;
        return {
          unit,
          textStart: start,
          textEnd: textCursor,
          zhChars: [],
          zhStart: zhCursor,
          zhEnd: zhCursor,
          compoundPinyin: "",
          syllableParts: [],
        };
      }

      const w = unit.word;
      const leadLen = (unit.leadingPunctuation || "").length;
      const trailLen = (unit.trailingPunctuation || "").length;
      const wordText = w.char || "";

      // Align textCursor to actual position of wordText in rawSentenceText when possible
      let wordStart = textCursor + leadLen;
      if (rawSentenceText && wordText) {
        const foundIdx = rawSentenceText.indexOf(wordText, textCursor);
        if (foundIdx !== -1 && foundIdx <= textCursor + leadLen + 4) {
          wordStart = foundIdx;
        }
      }
      const wordEnd = wordStart + wordText.length;
      textCursor = wordEnd + trailLen;

      const chars = Array.from(wordText);
      const zhChars = chars.filter((c) => /[\u4e00-\u9fa5a-zA-Z0-9]/.test(c));
      const zhStart = zhCursor;
      zhCursor += zhChars.length;

      const chineseCount = chars.filter((c) => isChinese(c)).length;
      const isCompound = chineseCount >= 2 || Boolean(w.isCustomCompound);

      let syllableParts: Array<{ text: string; toneNumber: number; needsApostropheBefore: boolean }> = [];
      const chineseDetails = (w.charDetails || []).filter((cd) => isChinese(cd.char) && cd.pinyin);

      if (chineseCount > 0 && chineseDetails.length === chineseCount) {
        syllableParts = chineseDetails.map((cd, idx) => {
          const cleanSyl = cd.pinyin.trim();
          const needsApostropheBefore =
            isCompound && idx > 0 && /^[aāáǎàoōóǒòeēéěè]/i.test(cleanSyl);
          return {
            text: cleanSyl,
            toneNumber: cd.toneNumber || getToneNumber(cleanSyl),
            needsApostropheBefore,
          };
        });
      } else {
        const rawPinyin =
          (w.pinyin || "").trim() ||
          (chineseCount > 0 ? convertToPinyin(wordText) : "");
        const formatted = formatCompoundWordPinyin(rawPinyin, isCompound);
        if (formatted) {
          syllableParts = [
            {
              text: formatted,
              toneNumber: w.toneNumber || getToneNumber(formatted),
              needsApostropheBefore: false,
            },
          ];
        }
      }

      const compoundPinyin = syllableParts
        .map((part) => (part.needsApostropheBefore ? "'" : "") + part.text)
        .join("");

      return {
        unit,
        textStart: wordStart,
        textEnd: wordEnd,
        zhChars,
        zhStart,
        zhEnd: zhCursor,
        compoundPinyin,
        syllableParts,
      };
    });
  }, [wordUnits, rawSentenceText]);

  const targetZhSequence = useMemo(() => {
    const seq: Array<{ unitIdx: number; char: string }> = [];
    unitTrackingList.forEach((meta, unitIdx) => {
      meta.zhChars.forEach((c) => seq.push({ unitIdx, char: c }));
    });
    return seq;
  }, [unitTrackingList]);

  // Real-time speech recognition progress tracking across target compound units
  const liveSpeechProgress = useMemo(() => {
    const combinedSpoken = `${finalTranscript}${liveTranscript}`.replace(
      /[^\u4e00-\u9fa5a-zA-Z0-9]/g,
      ""
    );
    if (!combinedSpoken || targetZhSequence.length === 0) {
      return { matchedCount: 0 };
    }

    const spokenChars = Array.from(combinedSpoken);
    let targetCursor = 0;

    for (let i = 0; i < spokenChars.length && targetCursor < targetZhSequence.length; i++) {
      const sc = spokenChars[i];
      let matchedAt = -1;
      const maxLookahead = Math.min(targetZhSequence.length - 1, targetCursor + 3);
      for (let k = targetCursor; k <= maxLookahead; k++) {
        if (targetZhSequence[k].char === sc) {
          matchedAt = k;
          break;
        }
      }
      if (matchedAt !== -1) {
        targetCursor = matchedAt + 1;
      } else if (spokenChars.length > targetCursor) {
        targetCursor += 1;
      }
    }

    return { matchedCount: targetCursor };
  }, [finalTranscript, liveTranscript, targetZhSequence]);

  // Map AI analysisResult.characterBreakdown onto compound word units
  const unitAnalysisMap = useMemo(() => {
    const map = new Map<
      number,
      {
        charItems: Array<CharacterAnalysis | null>;
        aggregateStatus: "correct" | "wrong_tone" | "error";
        primaryTip: CharacterAnalysis | null;
      }
    >();
    if (!analysisResult?.characterBreakdown || analysisResult.characterBreakdown.length === 0) {
      return map;
    }

    const breakdown = analysisResult.characterBreakdown.filter((item) => item.status !== "extra");
    let bdIdx = 0;

    unitTrackingList.forEach((meta, unitIdx) => {
      if (meta.zhChars.length === 0) return;
      const charItems: Array<CharacterAnalysis | null> = [];
      for (let cIdx = 0; cIdx < meta.zhChars.length; cIdx++) {
        const expectedChar = meta.zhChars[cIdx];
        let matched: CharacterAnalysis | null = null;
        if (bdIdx < breakdown.length) {
          if (breakdown[bdIdx].char === expectedChar) {
            matched = breakdown[bdIdx++];
          } else {
            const look = breakdown
              .slice(bdIdx, bdIdx + 3)
              .findIndex((b) => b.char === expectedChar);
            if (look !== -1) {
              bdIdx += look;
              matched = breakdown[bdIdx++];
            } else {
              matched = breakdown[bdIdx++];
            }
          }
        }
        charItems.push(matched);
      }

      const validItems = charItems.filter((x): x is CharacterAnalysis => Boolean(x));
      if (validItems.length > 0) {
        const hasSevere = validItems.some(
          (it) => it.status === "wrong_sound" || it.status === "missing"
        );
        const hasTone = validItems.some((it) => it.status === "wrong_tone");
        const aggregateStatus = hasSevere ? "error" : hasTone ? "wrong_tone" : "correct";
        const primaryTip =
          validItems.find((it) => it.status !== "correct") || validItems[0] || null;
        map.set(unitIdx, { charItems, aggregateStatus, primaryTip });
      }
    });

    return map;
  }, [analysisResult, unitTrackingList]);

  const compoundFormattedSentencePinyin = useMemo(() => {
    const parts: string[] = [];
    unitTrackingList.forEach((meta) => {
      if (meta.unit.isStandalonePunctuation) {
        if (parts.length > 0) {
          parts[parts.length - 1] += meta.unit.standaloneText || "";
        }
        return;
      }
      if (meta.compoundPinyin) {
        parts.push(
          `${meta.unit.leadingPunctuation || ""}${meta.compoundPinyin}${meta.unit.trailingPunctuation || ""}`
        );
      }
    });
    return parts.join(" ").trim();
  }, [unitTrackingList]);

  if (!sentence) return null;

  const getSupportedAudioMimeType = (): string => {
    if (typeof window === "undefined" || typeof MediaRecorder === "undefined") return "audio/webm";
    const candidateTypes = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/mp4;codecs=mp4a.40.2",
      "audio/mp4",
      "audio/aac",
      "audio/ogg;codecs=opus",
      "audio/3gpp",
    ];
    for (const t of candidateTypes) {
      if (MediaRecorder.isTypeSupported(t)) return t;
    }
    return "audio/webm";
  };

  // Play Native Audio reference (with real-time word-unit boundary tracking)
  const handlePlayNative = (speed: number = 0.5) => {
    cancelCompareSequence();
    setNativePlaying(true);
    setPlaybackCharIndex(null);
    setActivePlayingUnitId(null);

    const speakText = rawSentenceText || sentence.text;

    const triggerTts = () => {
      ttsEngine.speak(speakText, {
        rate: speed,
        pitch: settings.pitch || 1.0,
        preservePitch: settings.preservePitch ?? true,
        gender: settings.mandarinGender ?? "auto",
        voiceName: settings.voiceName,
        onBoundary: (charIndex) => {
          setPlaybackCharIndex(charIndex);
        },
        onEnd: () => {
          setNativePlaying(false);
          setPlaybackCharIndex(null);
        },
        onError: () => {
          setNativePlaying(false);
          setPlaybackCharIndex(null);
        },
      });
    };

    const refPayload: any =
      (sentence as any)?.referenceAudioPayload ||
      (sentence as any)?.referenceAudio;
    const directAudioUrl =
      typeof refPayload === "string"
        ? refPayload
        : refPayload?.audioUrl || refPayload?.audioBase64;

    if (
      directAudioUrl &&
      (directAudioUrl.startsWith("http") ||
        directAudioUrl.startsWith("data:") ||
        directAudioUrl.startsWith("blob:"))
    ) {
      try {
        const audio = new Audio(directAudioUrl);
        audio.playbackRate = speed;
        audio.onended = () => {
          setNativePlaying(false);
          setPlaybackCharIndex(null);
        };
        audio.onerror = () => {
          triggerTts();
        };
        audio.play().catch(() => {
          triggerTts();
        });
        return;
      } catch {
        // Fallback to TTS engine below
      }
    }

    triggerTts();
  };

  // Pronounce a single compound word unit on tap
  const handlePlayWordUnit = (unitId: string, wordText: string) => {
    if (isRecording || isCompareRecording || !wordText.trim()) return;
    cancelCompareSequence();
    ttsEngine.stop();
    setPlaybackCharIndex(null);
    setNativePlaying(false);
    setActivePlayingUnitId(unitId);

    ttsEngine.speak(wordText, {
      rate: settings.rate || 0.85,
      pitch: settings.pitch || 1.0,
      preservePitch: settings.preservePitch ?? true,
      gender: settings.mandarinGender ?? "auto",
      voiceName: settings.voiceName,
      onEnd: () => setActivePlayingUnitId((curr) => (curr === unitId ? null : curr)),
      onError: () => setActivePlayingUnitId((curr) => (curr === unitId ? null : curr)),
    });
  };

  // Run isolated Reference Mandarin (at app default speed) -> 1s pause -> User Recording replay
  const runCompareSequence = (targetAudioUrl: string) => {
    if (!targetAudioUrl) return;

    cancelCompareSequence();
    const token = compareSequenceTokenRef.current;
    const defaultSpeed =
      typeof settings.rate === "number" && !isNaN(settings.rate) && settings.rate > 0
        ? settings.rate
        : 0.75;
    const speakText = rawSentenceText || sentence.text;

    setCompareErrorMsg(null);
    setComparePlaybackPhase("playing_reference");
    setNativePlaying(true);
    setPlaybackCharIndex(null);
    setActivePlayingUnitId(null);

    const proceedToGapAndUserReplay = () => {
      if (compareSequenceTokenRef.current !== token) return;
      compareAudioElRef.current = null;
      setNativePlaying(false);
      setPlaybackCharIndex(null);
      setComparePlaybackPhase("waiting_gap");

      compareGapTimeoutRef.current = setTimeout(() => {
        if (compareSequenceTokenRef.current !== token) return;
        compareGapTimeoutRef.current = null;
        setComparePlaybackPhase("playing_user");

        try {
          const userAudio = new Audio(targetAudioUrl);
          userAudio.preservesPitch = true;
          (userAudio as any).webkitPreservesPitch = true;
          (userAudio as any).mozPreservesPitch = true;
          compareAudioElRef.current = userAudio;

          userAudio.onended = () => {
            if (compareSequenceTokenRef.current !== token) return;
            compareAudioElRef.current = null;
            setComparePlaybackPhase("idle");
          };
          userAudio.onerror = () => {
            if (compareSequenceTokenRef.current !== token) return;
            compareAudioElRef.current = null;
            setComparePlaybackPhase("idle");
            setCompareErrorMsg("Unable to replay your recorded audio.");
          };
          userAudio.play().catch(() => {
            if (compareSequenceTokenRef.current !== token) return;
            compareAudioElRef.current = null;
            setComparePlaybackPhase("idle");
            setCompareErrorMsg("Audio playback was blocked. Tap Compare to replay.");
          });
        } catch {
          if (compareSequenceTokenRef.current !== token) return;
          setComparePlaybackPhase("idle");
          setCompareErrorMsg("Unable to replay your recorded audio.");
        }
      }, compareDelayMs);
    };

    const triggerCompareTts = () => {
      if (compareSequenceTokenRef.current !== token) return;
      ttsEngine.speak(speakText, {
        rate: defaultSpeed,
        pitch: settings.pitch || 1.0,
        preservePitch: settings.preservePitch ?? true,
        gender: settings.mandarinGender ?? "auto",
        voiceName: settings.voiceName,
        onBoundary: (charIndex) => {
          if (compareSequenceTokenRef.current === token) {
            setPlaybackCharIndex(charIndex);
          }
        },
        onEnd: proceedToGapAndUserReplay,
        onError: proceedToGapAndUserReplay,
      });
    };

    const refPayload: any =
      (sentence as any)?.referenceAudioPayload ||
      (sentence as any)?.referenceAudio;
    const directAudioUrl =
      typeof refPayload === "string"
        ? refPayload
        : refPayload?.audioUrl || refPayload?.audioBase64;

    if (
      directAudioUrl &&
      (directAudioUrl.startsWith("http") ||
        directAudioUrl.startsWith("data:") ||
        directAudioUrl.startsWith("blob:"))
    ) {
      try {
        const refAudio = new Audio(directAudioUrl);
        refAudio.preservesPitch = true;
        (refAudio as any).webkitPreservesPitch = true;
        (refAudio as any).mozPreservesPitch = true;
        refAudio.playbackRate = defaultSpeed;
        compareAudioElRef.current = refAudio;
        refAudio.onended = proceedToGapAndUserReplay;
        refAudio.onerror = () => {
          if (compareSequenceTokenRef.current !== token) return;
          compareAudioElRef.current = null;
          triggerCompareTts();
        };
        refAudio.play().catch(() => {
          if (compareSequenceTokenRef.current !== token) return;
          compareAudioElRef.current = null;
          triggerCompareTts();
        });
        return;
      } catch {
        // Fallback to TTS engine below
      }
    }

    triggerCompareTts();
  };

  // Start independent Record capture (does not invoke SpeechRecognition or AI analysis)
  const handleStartCompareRecording = async () => {
    if (isRecording || isAnalyzing) return;

    cancelCompareSequence();
    stopCompareCaptureResources();
    setCompareErrorMsg(null);
    setCompareRecordingSeconds(0);
    compareAudioChunksRef.current = [];

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCompareErrorMsg(
        "Microphone API is not supported in this browser context. Please use Chrome or Safari."
      );
      return;
    }

    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      compareMediaStreamRef.current = stream;
    } catch (err: any) {
      console.error("Compare microphone getUserMedia error:", err);
      let msg =
        "Microphone access denied. Please allow microphone permissions in your browser settings.";
      if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
        msg =
          "Microphone access blocked. Allow microphone permission in your browser settings and try again.";
      } else if (err.name === "NotFoundError" || err.name === "DevicesNotFoundError") {
        msg = "No microphone device found on this device.";
      }
      setCompareErrorMsg(msg);
      return;
    }

    try {
      const mime = getSupportedAudioMimeType();
      compareMimeTypeRef.current = mime;
      const mediaRecorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);

      mediaRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          compareAudioChunksRef.current.push(e.data);
        }
      };

      mediaRecorder.onstop = () => {
        if (compareMediaStreamRef.current) {
          compareMediaStreamRef.current.getTracks().forEach((track) => track.stop());
          compareMediaStreamRef.current = null;
        }
        const totalBytes = compareAudioChunksRef.current.reduce(
          (sum, chunk) => sum + chunk.size,
          0
        );
        if (totalBytes < 300) {
          setCompareErrorMsg(
            "Recording was too short or silent. Tap Shadowing, speak clearly, then tap Stop."
          );
          return;
        }

        const actualMime = mediaRecorder.mimeType || compareMimeTypeRef.current || "audio/webm";
        const audioBlob = new Blob(compareAudioChunksRef.current, { type: actualMime });
        const nextUrl = URL.createObjectURL(audioBlob);

        if (compareAudioUrlRef.current) {
          URL.revokeObjectURL(compareAudioUrlRef.current);
        }
        compareAudioUrlRef.current = nextUrl;
        setCompareAudioUrl(nextUrl);

        if (autoPlayCompareAfterShadowing) {
          runCompareSequence(nextUrl);
        }
      };

      mediaRecorder.start(250);
      compareMediaRecorderRef.current = mediaRecorder;
      setIsCompareRecording(true);

      if (compareTimerRef.current) clearInterval(compareTimerRef.current);
      compareTimerRef.current = setInterval(() => {
        setCompareRecordingSeconds((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      console.warn("Compare MediaRecorder failed to start:", err);
      stopCompareCaptureResources();
      setCompareErrorMsg("Unable to start audio recording on this device.");
    }
  };

  // Stop independent Record capture and trigger Reference -> 1s -> User replay
  const handleStopCompareRecording = () => {
    setIsCompareRecording(false);
    if (compareTimerRef.current) {
      clearInterval(compareTimerRef.current);
      compareTimerRef.current = null;
    }
    if (compareMediaRecorderRef.current && compareMediaRecorderRef.current.state !== "inactive") {
      compareMediaRecorderRef.current.stop();
    } else if (compareMediaStreamRef.current) {
      compareMediaStreamRef.current.getTracks().forEach((track) => track.stop());
      compareMediaStreamRef.current = null;
    }
  };

  const handleCompareButtonClick = () => {
    if (comparePlaybackPhase !== "idle") {
      cancelCompareSequence();
      return;
    }
    if (compareAudioUrl) {
      runCompareSequence(compareAudioUrl);
    }
  };

  // Start Speech Recording session (Analyse Tone & Fluency pipeline)
  const handleStartRecording = async () => {
    if (isCompareRecording) return;
    cancelCompareSequence();
    ttsEngine.stop();
    setNativePlaying(false);
    setPlaybackCharIndex(null);
    setActivePlayingUnitId(null);
    setErrorMsg(null);
    setLiveTranscript("");
    setFinalTranscript("");
    setAnalysisResult(null);
    setSelectedCharTip(null);
    setAudioUrl(null);
    setRecordingSeconds(0);
    audioChunksRef.current = [];

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMsg(
        "Microphone API is not supported in this browser context. Please use Chrome or Safari."
      );
      return;
    }

    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      mediaStreamRef.current = stream;
    } catch (err: any) {
      console.error("Microphone getUserMedia error:", err);
      let msg = "Microphone access denied. Please allow microphone permissions in your Android browser settings.";
      if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
        msg = "Microphone access blocked. On Android Chrome, tap the lock/tune icon next to the address bar, go to 'Permissions' and set Microphone to 'Allow'.";
      } else if (err.name === "NotFoundError" || err.name === "DevicesNotFoundError") {
        msg = "No microphone device found on this device.";
      }
      setErrorMsg(msg);
      return;
    }

    // Start MediaRecorder audio capture
    try {
      const mime = getSupportedAudioMimeType();
      setRecordingMimeType(mime);
      const mediaRecorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);

      mediaRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          audioChunksRef.current.push(e.data);
        }
      };

      mediaRecorder.onstop = () => {
        if (audioChunksRef.current.length > 0) {
          const actualMime = mediaRecorder.mimeType || mime || "audio/webm";
          setRecordingMimeType(actualMime);
          const audioBlob = new Blob(audioChunksRef.current, { type: actualMime });
          const url = URL.createObjectURL(audioBlob);
          setAudioUrl(url);
        }
      };

      mediaRecorder.start(250); // Slice data every 250ms for smooth buffering
      mediaRecorderRef.current = mediaRecorder;
      setIsRecording(true);

      // Start duration timer
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = setInterval(() => {
        setRecordingSeconds((prev) => prev + 1);
      }, 1000);
    } catch (recorderErr) {
      console.warn("MediaRecorder failed to start:", recorderErr);
    }

    // Optionally attempt Web Speech API for real-time live transcript stream
    if (speechRecognizer.isSupported()) {
      speechRecognizer.setLanguage(settings.recordingLanguage || "zh-CN");
      speechRecognizer.start({
        onStart: () => {},
        onResult: (finalT, interimT) => {
          setLiveTranscript(interimT);
          if (finalT) {
            setFinalTranscript(finalT);
          }
        },
        onError: (err) => {
          console.warn("Web Speech API recognition warning:", err);
        },
        onEnd: () => {},
      });
    }
  };

  // Stop Recording & Analyze
  const handleStopRecording = () => {
    setIsRecording(false);
    setIsAnalyzing(true);
    setErrorMsg(null);
    if (timerRef.current) clearInterval(timerRef.current);

    // Stop Web Speech API
    speechRecognizer.stop();

    // Stop MediaRecorder and release media tracks
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
    }

    // Allow MediaRecorder onstop to finalize audio chunks buffer
    setTimeout(() => {
      // PREFER actual audio recording buffer if present (works 100% on Android, iOS, Desktop)
      if (audioChunksRef.current.length > 0) {
        analyzeRecordedAudioBlobWithAI();
      } else {
        const spokenText = (finalTranscript + " " + liveTranscript).trim();
        if (spokenText.length > 0) {
          analyzeSpeechWithAI(spokenText);
        } else {
          setIsAnalyzing(false);
          setErrorMsg(
            "No audio recorded. Please ensure microphone permissions are granted in your Android browser settings and try again."
          );
        }
      }
    }, 500);
  };

  // Directly analyze audio Blob with Gemini 2.5 Flash multimodal
  const analyzeRecordedAudioBlobWithAI = async () => {
    const totalBytes = audioChunksRef.current.reduce((sum, chunk) => sum + chunk.size, 0);
    if (totalBytes < 300) {
      setIsAnalyzing(false);
      setErrorMsg(
        "Audio recording was too short or silent. Please hold the button and speak clearly into your phone microphone for at least 1-2 seconds."
      );
      return;
    }

    setIsAnalyzing(true);
    setErrorMsg(null);

    try {
      const mime = recordingMimeType || "audio/webm";
      const audioBlob = new Blob(audioChunksRef.current, { type: mime });

      const reader = new FileReader();
      reader.onerror = () => {
        setIsAnalyzing(false);
        setErrorMsg("Failed to read audio recording from device memory.");
      };

      reader.onloadend = async () => {
        try {
          const resultStr = reader.result as string;
          if (!resultStr || !resultStr.includes(",")) {
            throw new Error("Invalid audio data generated by device recorder");
          }
          const base64Data = resultStr.split(",")[1];

          const res = await fetch("/api/gemini/analyze-audio-pronunciation", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              targetText: rawSentenceText || sentence.text,
              targetPinyin: compoundFormattedSentencePinyin || sentence.pinyin,
              audioBase64: base64Data,
              mimeType: mime,
            }),
          });

          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData.error || `Server audio analysis failed (Status ${res.status})`);
          }

          const data = await res.json();
          if (data.success && data.data) {
            setAnalysisResult({
              ...data.data,
              timestamp: Date.now(),
            });
            if (data.data.recognizedText) {
              setFinalTranscript(data.data.recognizedText);
            }
          } else {
            setErrorMsg(data.error || "Failed to analyze audio recording");
          }
        } catch (e: any) {
          setErrorMsg(e.message || "Failed to process audio analysis request");
        } finally {
          setIsAnalyzing(false);
        }
      };

      reader.readAsDataURL(audioBlob);
    } catch (err: any) {
      setErrorMsg(err.message || "Error processing recorded audio");
      setIsAnalyzing(false);
    }
  };

  // Trigger Gemini API Text Pronunciation Analysis
  const analyzeSpeechWithAI = async (spokenText: string) => {
    setIsAnalyzing(true);
    setErrorMsg(null);

    try {
      const res = await fetch("/api/gemini/analyze-pronunciation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetText: rawSentenceText || sentence.text,
          targetPinyin: compoundFormattedSentencePinyin || sentence.pinyin,
          recognizedText: spokenText,
        }),
      });

      const data = await res.json();
      if (data.success && data.data) {
        setAnalysisResult({
          ...data.data,
          timestamp: Date.now(),
        });
      } else {
        setErrorMsg(data.error || "Failed to analyze pronunciation");
      }
    } catch (e: any) {
      setErrorMsg(e.message || "Network error occurred during pronunciation analysis");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const getScoreColor = (score: number) => {
    if (score >= 85) return "text-emerald-500 border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40";
    if (score >= 60) return "text-amber-500 border-amber-500 bg-amber-50 dark:bg-amber-950/40";
    return "text-rose-500 border-rose-500 bg-rose-50 dark:bg-rose-950/40";
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "correct":
        return <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">✓ Correct</span>;
      case "wrong_tone":
        return <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">⚡ Tone Mistake</span>;
      case "wrong_sound":
        return <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300">✕ Sound Error</span>;
      case "missing":
        return <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-400">? Omitted</span>;
      default:
        return null;
    }
  };

  const studioBody = (
    <div className={embedded ? "space-y-5" : "p-4 sm:p-6 overflow-y-auto space-y-6 flex-1"}>
          {/* Target Sentence Display Banner */}
          <div className="p-4 sm:p-6 rounded-2xl bg-gradient-to-br from-rose-50 to-amber-50/50 dark:from-slate-800 dark:to-slate-800/80 border border-rose-100 dark:border-slate-700 space-y-3 text-center">
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
              Target {sentence.text && sentence.text.trim().length <= 4 ? "Word" : "Sentence"} to Speak:
            </p>

            {/* 3-Tier Vertical Stack: 1-to-1 Aligned Compound Word Units (Hanzi + Pinyin) and English Translation */}
            <div className="space-y-3">
              {/* Tiers 1 & 2: Clearly Spaced, One-to-One Aligned Compound Word Units */}
              <div
                id="studio-segmented-word-units"
                data-testid="studio-segmented-word-units"
                className="flex flex-wrap items-start justify-center gap-x-1 sm:gap-x-1.5 gap-y-2.5 py-1"
              >
                {unitTrackingList.length > 0 ? (
                  unitTrackingList.map((meta, unitIdx) => {
                    const { unit, textStart, textEnd, zhStart, zhEnd, syllableParts, compoundPinyin } = meta;

                    if (unit.isStandalonePunctuation || !unit.word) {
                      return (
                        <span
                          key={unit.id}
                          className="text-2xl sm:text-3xl font-bold text-slate-600 dark:text-slate-300 leading-tight pt-1 select-none"
                        >
                          {unit.standaloneText}
                        </span>
                      );
                    }

                    const word = unit.word;
                    const unitAnalysis = unitAnalysisMap.get(unitIdx);

                    // Real-time tracking states:
                    const isPlaybackActive =
                      (nativePlaying &&
                        playbackCharIndex !== null &&
                        playbackCharIndex >= textStart &&
                        playbackCharIndex < textEnd) ||
                      activePlayingUnitId === unit.id;

                    const hasLiveMatchProgress =
                      isRecording || Boolean(finalTranscript || liveTranscript);
                    const matchedCount = liveSpeechProgress.matchedCount;

                    const isFullySpoken =
                      !analysisResult &&
                      hasLiveMatchProgress &&
                      zhEnd > zhStart &&
                      matchedCount >= zhEnd;

                    const isCurrentSpeakingTarget =
                      !analysisResult &&
                      isRecording &&
                      zhEnd > zhStart &&
                      matchedCount >= zhStart &&
                      matchedCount < zhEnd;

                    // Determine unit card highlight style
                    let unitBoxStyle =
                      "border-transparent bg-white/55 dark:bg-slate-900/35 hover:bg-white dark:hover:bg-slate-800/80 hover:border-rose-200 dark:hover:border-slate-600";

                    if (isPlaybackActive) {
                      unitBoxStyle =
                        "bg-amber-100/90 dark:bg-amber-950/55 border-amber-400 dark:border-amber-500 ring-2 ring-amber-400/40 shadow-sm scale-[1.03]";
                    } else if (unitAnalysis) {
                      if (unitAnalysis.aggregateStatus === "correct") {
                        unitBoxStyle =
                          "bg-emerald-50/90 dark:bg-emerald-950/35 border-emerald-300 dark:border-emerald-700 shadow-2xs";
                      } else if (unitAnalysis.aggregateStatus === "wrong_tone") {
                        unitBoxStyle =
                          "bg-amber-50/90 dark:bg-amber-950/35 border-amber-300 dark:border-amber-700 shadow-2xs";
                      } else {
                        unitBoxStyle =
                          "bg-rose-50/90 dark:bg-rose-950/35 border-rose-300 dark:border-rose-700 shadow-2xs";
                      }
                    } else if (isCurrentSpeakingTarget) {
                      unitBoxStyle =
                        "bg-rose-100/85 dark:bg-rose-950/55 border-rose-400 dark:border-rose-500 ring-2 ring-rose-400/40 shadow-sm scale-[1.03]";
                    } else if (isFullySpoken) {
                      unitBoxStyle =
                        "bg-emerald-50/90 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 shadow-2xs";
                    }

                    const chars = Array.from(word.char || "");
                    let zhCharPointer = 0;

                    return (
                      <div key={unit.id} className="inline-flex items-start">
                        {unit.leadingPunctuation && (
                          <span className="text-2xl sm:text-3xl font-bold text-slate-600 dark:text-slate-300 leading-tight pt-1 select-none">
                            {unit.leadingPunctuation}
                          </span>
                        )}

                        <button
                          type="button"
                          data-testid="studio-word-unit"
                          data-word={word.char}
                          data-pinyin={compoundPinyin}
                          onClick={() => {
                            if (unitAnalysis?.primaryTip) {
                              setSelectedCharTip(unitAnalysis.primaryTip);
                            }
                            handlePlayWordUnit(unit.id, word.char);
                          }}
                          title={
                            unitAnalysis?.primaryTip
                              ? `${word.char} (${compoundPinyin}) — ${unitAnalysis.primaryTip.tip}`
                              : `Tap to hear "${word.char}" (${compoundPinyin})`
                          }
                          className={`flex flex-col items-center px-1.5 py-1 rounded-xl border transition-all duration-150 cursor-pointer select-none ${unitBoxStyle}`}
                        >
                          {/* Tier 1: Grouped Compound Hanzi */}
                          <span className="text-2xl sm:text-3xl font-bold leading-tight tracking-normal flex items-center justify-center">
                            {chars.map((ch, cIdx) => {
                              const isTrackedChar = /[\u4e00-\u9fa5a-zA-Z0-9]/.test(ch);
                              const localZhIdx = isTrackedChar ? zhCharPointer++ : -1;
                              const globalZhIdx = localZhIdx >= 0 ? zhStart + localZhIdx : -1;
                              const charAnalysis =
                                localZhIdx >= 0 && unitAnalysis
                                  ? unitAnalysis.charItems[localZhIdx]
                                  : null;
                              const isCharSpokenLive =
                                !analysisResult &&
                                hasLiveMatchProgress &&
                                globalZhIdx >= 0 &&
                                matchedCount > globalZhIdx;

                              let charColorClass = "text-slate-900 dark:text-white";
                              if (isPlaybackActive) {
                                charColorClass = "text-amber-900 dark:text-amber-200";
                              } else if (charAnalysis) {
                                charColorClass =
                                  charAnalysis.status === "correct"
                                    ? "text-emerald-700 dark:text-emerald-300"
                                    : charAnalysis.status === "wrong_tone"
                                    ? "text-amber-700 dark:text-amber-300"
                                    : "text-rose-700 dark:text-rose-300";
                              } else if (isCharSpokenLive) {
                                charColorClass = "text-emerald-700 dark:text-emerald-300";
                              } else if (
                                settings.toneColoring &&
                                word.charDetails &&
                                word.charDetails[cIdx]
                              ) {
                                charColorClass = getToneColorClass(word.charDetails[cIdx].toneNumber);
                              } else if (settings.toneColoring) {
                                charColorClass = getToneColorClass(word.toneNumber);
                              }

                              return (
                                <span key={cIdx} className={charColorClass}>
                                  {ch}
                                </span>
                              );
                            })}
                          </span>

                          {/* Tier 2: One-to-One Aligned Compound Pinyin (joined compound syllables, never isolated) */}
                          {compoundPinyin && (
                            <span className="mt-1 text-sm sm:text-base font-sans font-bold leading-tight tracking-normal inline-flex items-baseline justify-center">
                              {syllableParts.map((part, pIdx) => {
                                const charAnalysis =
                                  unitAnalysis && pIdx < unitAnalysis.charItems.length
                                    ? unitAnalysis.charItems[pIdx]
                                    : null;
                                const globalZhIdx = zhStart + pIdx;
                                const isSylSpokenLive =
                                  !analysisResult &&
                                  hasLiveMatchProgress &&
                                  (syllableParts.length === meta.zhChars.length
                                    ? matchedCount > globalZhIdx
                                    : isFullySpoken);

                                let sylColorClass = "text-rose-600 dark:text-rose-400";
                                if (isPlaybackActive) {
                                  sylColorClass = "text-amber-700 dark:text-amber-300";
                                } else if (charAnalysis) {
                                  sylColorClass =
                                    charAnalysis.status === "correct"
                                      ? "text-emerald-600 dark:text-emerald-400"
                                      : charAnalysis.status === "wrong_tone"
                                      ? "text-amber-600 dark:text-amber-400"
                                      : "text-rose-600 dark:text-rose-400";
                                } else if (isSylSpokenLive) {
                                  sylColorClass = "text-emerald-600 dark:text-emerald-400";
                                } else if (settings.toneColoring) {
                                  sylColorClass = getToneColorClass(part.toneNumber);
                                }

                                return (
                                  <span key={pIdx} className={sylColorClass}>
                                    {part.needsApostropheBefore ? `'${part.text}` : part.text}
                                  </span>
                                );
                              })}
                            </span>
                          )}
                        </button>

                        {unit.trailingPunctuation && (
                          <span className="text-2xl sm:text-3xl font-bold text-slate-600 dark:text-slate-300 leading-tight pt-1 select-none">
                            {unit.trailingPunctuation}
                          </span>
                        )}
                      </div>
                    );
                  })
                ) : (
                  <div className="space-y-1">
                    <p className="text-3xl sm:text-4xl font-bold text-slate-900 dark:text-white leading-relaxed tracking-wider">
                      {sentence.text}
                    </p>
                    <p className="text-base sm:text-lg font-sans font-bold text-rose-600 dark:text-rose-400 tracking-wide">
                      {sentence.pinyin}
                    </p>
                  </div>
                )}
              </div>

              {/* Tier 3 (Bottom): Dedicated English Translation Display */}
              <div
                id="studio-english-translation-container"
                data-testid="studio-english-translation"
                className="pt-2.5 pb-0.5 border-t border-rose-200/60 dark:border-slate-700/80 max-w-lg mx-auto"
              >
                <div className="flex items-center justify-center gap-1.5 text-[11px] font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1">
                  <Languages className="w-3.5 h-3.5 text-rose-500/80 dark:text-rose-400/80" />
                  <span>English Translation</span>
                </div>
                {englishTranslation ? (
                  <p
                    id="studio-english-translation-text"
                    className="text-sm sm:text-base font-medium font-sans text-slate-700 dark:text-slate-200 leading-relaxed select-text"
                  >
                    {englishTranslation}
                  </p>
                ) : isLoadingTranslation ? (
                  <div className="flex items-center justify-center gap-1.5 text-xs text-slate-400 italic py-0.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-500" />
                    <span>Loading English translation...</span>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 dark:text-slate-500 italic">
                    Translation not available
                  </p>
                )}
              </div>
            </div>

            {/* Native Reference Player Buttons (Single horizontal line on all viewports, including mobile) */}
            <div className="grid grid-cols-3 gap-1.5 sm:gap-2.5 pt-2 max-w-xs sm:max-w-sm mx-auto w-full">
              <button
                type="button"
                onClick={() => handlePlayNative(0.5)}
                disabled={nativePlaying}
                className="flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-slate-700/60 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold border border-slate-200 dark:border-slate-700 transition-colors shadow-2xs cursor-pointer disabled:cursor-not-allowed whitespace-nowrap min-w-0"
                title="Play native audio at 0.5x speed"
              >
                <Volume2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-rose-500 shrink-0" />
                <span>0.5x</span>
              </button>
              <button
                type="button"
                onClick={() => handlePlayNative(0.75)}
                disabled={nativePlaying}
                className="flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-slate-700/60 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold border border-slate-200 dark:border-slate-700 transition-colors shadow-2xs cursor-pointer disabled:cursor-not-allowed whitespace-nowrap min-w-0"
                title="Play native audio at .75x speed"
              >
                <Volume2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-500 shrink-0" />
                <span>.75x</span>
              </button>
              <button
                type="button"
                onClick={() => handlePlayNative(1.0)}
                disabled={nativePlaying}
                className="flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-slate-700/60 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold border border-slate-200 dark:border-slate-700 transition-colors shadow-2xs cursor-pointer disabled:cursor-not-allowed whitespace-nowrap min-w-0"
                title="Play native audio at 1.0x speed"
              >
                <Volume2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-500 shrink-0" />
                <span>1.0x</span>
              </button>
            </div>
          </div>

          {/* Error Banner */}
          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 dark:bg-rose-950/60 dark:border-rose-900 dark:text-rose-300 text-xs flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-500" />
                <span>{errorMsg}</span>
              </div>
              <button
                onClick={() => setErrorMsg(null)}
                className="text-rose-500 font-bold hover:underline"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Compare Error Banner (isolated from Analyse Tone & Fluency errors) */}
          {compareErrorMsg && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 dark:bg-amber-950/60 dark:border-amber-900 dark:text-amber-300 text-xs flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-500" />
                <span>{compareErrorMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => setCompareErrorMsg(null)}
                className="text-amber-600 dark:text-amber-400 font-bold hover:underline cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Recording Action Bar */}
          <div className="flex flex-col items-center justify-center gap-3 py-2">
            <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-3">
              {!isCompareRecording ? (
                <button
                  type="button"
                  id="btn-compare-record"
                  data-testid="btn-compare-record"
                  onClick={handleStartCompareRecording}
                  disabled={isRecording || isAnalyzing}
                  className="flex items-center gap-2 px-5 py-3 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm transition-all shadow-md shadow-emerald-600/20 hover:scale-105 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
                  title={
                    autoPlayCompareAfterShadowing
                      ? `Record your voice for shadowing, then automatically hear the Mandarin reference, wait ${compareDelayLabel}, and hear your recording`
                      : "Record your voice until you tap Stop Recording"
                  }
                >
                  <Mic className="w-4 h-4 shrink-0" />
                  <span>Shadowing</span>
                </button>
              ) : (
                <button
                  type="button"
                  id="btn-compare-stop-record"
                  data-testid="btn-compare-stop-record"
                  onClick={handleStopCompareRecording}
                  className="flex items-center gap-2 px-5 py-3 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold text-sm transition-all shadow-xl hover:scale-105 active:scale-95 animate-pulse cursor-pointer whitespace-nowrap shrink-0 tabular-nums"
                  title={
                    autoPlayCompareAfterShadowing
                      ? "Tap again to stop shadowing recording and start comparison playback"
                      : "Tap to stop recording your voice"
                  }
                >
                  <Square className="w-4 h-4 fill-current text-emerald-500 shrink-0" />
                  <span>Stop Recording ({compareRecordingSeconds}s)</span>
                </button>
              )}

              {!isRecording ? (
                <button
                  type="button"
                  id="btn-analyse-tone-fluency"
                  data-testid="btn-analyse-tone-fluency"
                  onClick={handleStartRecording}
                  disabled={isAnalyzing || isCompareRecording}
                  className="relative group flex items-center gap-2 px-5 py-3 rounded-full bg-rose-600 hover:bg-rose-700 text-white font-bold text-sm transition-all shadow-lg shadow-rose-600/30 hover:scale-105 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Mic className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                  <span>Analyse Tone &amp; Fluency</span>
                </button>
              ) : (
                <button
                  type="button"
                  id="btn-stop-analyse-tone-fluency"
                  data-testid="btn-stop-analyse-tone-fluency"
                  onClick={handleStopRecording}
                  className="relative flex items-center gap-2 px-5 py-3 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold text-sm transition-all shadow-xl hover:scale-105 active:scale-95 animate-pulse cursor-pointer whitespace-nowrap shrink-0 tabular-nums"
                >
                  <Square className="w-4 h-4 fill-current text-rose-500 shrink-0" />
                  <span>Stop &amp; Analyze ({recordingSeconds}s)</span>
                </button>
              )}

              {compareAudioUrl && !isCompareRecording && !isRecording && (
                <button
                  type="button"
                  id="btn-compare-playback"
                  data-testid="btn-compare-playback"
                  onClick={handleCompareButtonClick}
                  disabled={isAnalyzing}
                  className={`flex items-center gap-2 px-5 py-3 rounded-full font-bold text-sm transition-all border cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed ${
                    comparePlaybackPhase !== "idle"
                      ? "bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border-amber-300 dark:border-amber-700 shadow-sm"
                      : "bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/80 text-slate-800 dark:text-slate-100 border-slate-300 dark:border-slate-600 shadow-sm hover:scale-105 active:scale-95"
                  }`}
                  title={
                    comparePlaybackPhase !== "idle"
                      ? "Stop comparison playback"
                      : `Play reference Mandarin audio, wait ${compareDelayLabel}, then replay your recording`
                  }
                >
                  {comparePlaybackPhase !== "idle" ? (
                    <>
                      <Square className="w-3.5 h-3.5 fill-current text-amber-600 dark:text-amber-400 shrink-0" />
                      <span>
                        {comparePlaybackPhase === "playing_reference"
                          ? "Playing Reference..."
                          : comparePlaybackPhase === "waiting_gap"
                          ? `Wait ${compareDelayLabel}...`
                          : "Playing You..."}
                      </span>
                    </>
                  ) : (
                    <>
                      <Repeat className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>Compare</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {isRecording && (
              <div className="flex items-center gap-2 text-xs font-semibold text-rose-600 dark:text-rose-400">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-ping inline-block"></span>
                <span>Microphone Active — Speak Chinese Now...</span>
              </div>
            )}

            {isCompareRecording && (
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping inline-block"></span>
                <span>Shadowing Active — Tap Stop Recording when finished...</span>
              </div>
            )}

            <p className="text-xs text-slate-500 dark:text-slate-400 text-center max-w-lg">
              {isRecording
                ? "Recording your voice for AI tone & fluency analysis. Tap Stop & Analyze when done."
                : isCompareRecording
                ? autoPlayCompareAfterShadowing
                  ? `Recording your voice. When you stop, the reference Mandarin plays at default speed, pauses ${compareDelayLabel}, then replays your voice.`
                  : "Recording your voice. Tap Stop Recording when finished, then tap Compare to play Reference + Your Voice."
                : comparePlaybackPhase === "playing_reference"
                ? "Step 1 of 3: Playing reference Mandarin audio at default speed..."
                : comparePlaybackPhase === "waiting_gap"
                ? `Step 2 of 3: Waiting ${compareDelayLabel} before replaying your voice...`
                : comparePlaybackPhase === "playing_user"
                ? "Step 3 of 3: Replaying your recorded voice..."
                : autoPlayCompareAfterShadowing
                ? `Use Shadowing to hear Reference (${compareDelayLabel} pause) + Your Voice, or Analyse Tone & Fluency for AI scoring.`
                : compareAudioUrl
                ? `Tap Compare to hear Reference (${compareDelayLabel} pause) + Your Voice, Shadowing to re-record, or Analyse Tone & Fluency.`
                : `Use Shadowing to record your voice (then Compare with ${compareDelayLabel} pause), or Analyse Tone & Fluency for AI scoring.`}
            </p>

            {/* Live Transcript Stream */}
            {(liveTranscript || finalTranscript) && (
              <div className="w-full p-4 rounded-xl bg-slate-100 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs">
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                  Live Speech Recognition Stream:
                </p>
                <p className="text-sm font-semibold text-slate-900 dark:text-white font-mono">
                  {finalTranscript}
                  <span className="text-rose-500 font-normal italic">
                    {liveTranscript}
                  </span>
                </p>
              </div>
            )}
          </div>

          {/* AI Analysis Loading State */}
          {isAnalyzing && (
            <div className="py-12 text-center space-y-3">
              <div className="w-12 h-12 border-4 border-rose-600 border-t-transparent rounded-full animate-spin mx-auto"></div>
              <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                AI Speech Coach is analyzing your pronunciation...
              </p>
              <p className="text-xs text-slate-500">
                Checking tone pitch contours, phoneme accuracy, and fluency metrics
              </p>
            </div>
          )}

          {/* AI Analysis Feedback Results Dashboard */}
          {analysisResult && !isAnalyzing && (
            <div className="space-y-6 pt-2 border-t border-slate-200 dark:border-slate-800 animate-in fade-in duration-300">
              {/* Score Header Ring */}
              <div className="flex flex-col sm:flex-row items-center justify-between p-6 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 gap-4">
                <div className="flex items-center gap-4">
                  <div
                    className={`w-20 h-20 rounded-full border-4 flex flex-col items-center justify-center font-extrabold ${getScoreColor(
                      analysisResult.overallScore
                    )} shrink-0 shadow-inner`}
                  >
                    <span className="text-2xl leading-none">
                      {analysisResult.overallScore}
                    </span>
                    <span className="text-[9px] font-medium opacity-80 uppercase tracking-widest mt-0.5">
                      / 100
                    </span>
                  </div>

                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                        {analysisResult.overallScore >= 85
                          ? "太棒了! (Excellent)"
                          : analysisResult.overallScore >= 60
                          ? "还不错! (Good Effort)"
                          : "继续加油! (Needs Practice)"}
                      </h3>
                      <Award className="w-5 h-5 text-amber-500" />
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                      {analysisResult.coachingSummary}
                    </p>
                  </div>
                </div>

                {/* User Audio Playback */}
                {audioUrl && (
                  <div className="shrink-0 flex items-center gap-2 bg-white dark:bg-slate-800 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700">
                    <button
                      onClick={() => {
                        const audio = new Audio(audioUrl);
                        audio.preservesPitch = true;
                        (audio as any).webkitPreservesPitch = true;
                        (audio as any).mozPreservesPitch = true;
                        audio.play();
                      }}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Replay My Recording</span>
                    </button>
                  </div>
                )}
              </div>

              {/* 3 Core Metric Breakdown Bars */}
              <div className="grid grid-cols-3 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-center">
                  <p className="text-[10px] font-bold text-slate-400 uppercase">
                    Word Accuracy
                  </p>
                  <p className="text-xl font-extrabold text-slate-900 dark:text-white mt-0.5">
                    {analysisResult.accuracyScore}%
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-center">
                  <p className="text-[10px] font-bold text-slate-400 uppercase">
                    Tone Precision
                  </p>
                  <p className="text-xl font-extrabold text-slate-900 dark:text-white mt-0.5">
                    {analysisResult.toneScore}%
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-center">
                  <p className="text-[10px] font-bold text-slate-400 uppercase">
                    Speech Flow
                  </p>
                  <p className="text-xl font-extrabold text-slate-900 dark:text-white mt-0.5">
                    {analysisResult.fluencyScore}%
                  </p>
                </div>
              </div>

              {/* Character-by-Character Pronunciation Breakdown Grid */}
              <div className="space-y-3">
                <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-rose-500" />
                  <span>Character-by-Character Analysis</span>
                </h4>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {analysisResult.characterBreakdown.map((item, idx) => (
                    <div
                      key={idx}
                      onClick={() => setSelectedCharTip(item)}
                      className={`p-3 rounded-xl border transition-all cursor-pointer flex flex-col items-center text-center gap-1 ${
                        item.status === "correct"
                          ? "bg-emerald-50/40 border-emerald-200 dark:bg-emerald-950/20 dark:border-emerald-900 hover:scale-105"
                          : item.status === "wrong_tone"
                          ? "bg-amber-50/40 border-amber-200 dark:bg-amber-950/20 dark:border-amber-900 hover:scale-105"
                          : "bg-rose-50/40 border-rose-200 dark:bg-rose-950/20 dark:border-rose-900 hover:scale-105"
                      }`}
                    >
                      <p className="text-sm font-sans font-bold text-rose-600 dark:text-rose-400">
                        {item.targetPinyin}
                      </p>
                      <p className="text-2xl font-bold text-slate-900 dark:text-white my-0.5">
                        {item.char}
                      </p>
                      {getStatusBadge(item.status)}
                    </div>
                  ))}
                </div>
              </div>

              {/* Character Tip Modal Popover */}
              {selectedCharTip && (
                <div className="p-4 rounded-xl bg-slate-900 text-white text-xs space-y-1 relative animate-in fade-in">
                  <button
                    onClick={() => setSelectedCharTip(null)}
                    className="absolute top-2 right-2 text-slate-400 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                  <p className="font-bold text-rose-400 text-sm">
                    {selectedCharTip.char} ({selectedCharTip.targetPinyin})
                  </p>
                  <p className="text-slate-300">{selectedCharTip.tip}</p>
                </div>
              )}

              {/* Tone Errors & Sandhi Reminders */}
              {analysisResult.toneErrors && analysisResult.toneErrors.length > 0 && (
                <div className="p-4 rounded-xl bg-amber-50/60 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 space-y-2">
                  <h5 className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                    <span>Specific Tone Errors Detected:</span>
                  </h5>
                  <ul className="space-y-1 text-xs text-amber-900/90 dark:text-amber-300">
                    {analysisResult.toneErrors.map((err, i) => (
                      <li key={i}>• {err}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Physical Mouth & Tongue Positioning Guide */}
              {analysisResult.mouthTongueGuide && analysisResult.mouthTongueGuide.length > 0 && (
                <div className="p-4 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900/60 space-y-2">
                  <h5 className="text-xs font-bold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
                    <Info className="w-4 h-4 text-indigo-600" />
                    <span>Mouth & Tongue Positioning Advice:</span>
                  </h5>
                  <ul className="space-y-1 text-xs text-indigo-900/90 dark:text-indigo-300">
                    {analysisResult.mouthTongueGuide.map((guide, i) => (
                      <li key={i}>👄 {guide}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Tone Sandhi Note */}
              {analysisResult.toneSandhiNotes && (
                <div className="p-3 rounded-xl bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-900 text-xs text-purple-900 dark:text-purple-300">
                  <span className="font-bold">Tone Rule Note: </span>
                  {analysisResult.toneSandhiNotes}
                </div>
              )}
            </div>
          )}
    </div>
  );

  if (embedded) {
    return (
      <div id="pronunciation-studio-embedded" data-testid="pronunciation-studio-embedded">
        {studioBody}
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-rose-100 text-rose-600 dark:bg-rose-950 dark:text-rose-400">
              <Mic className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Real-Time Mandarin Pronunciation Studio
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Read out loud to test pinyin accuracy, tones & fluency
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              stopAnalyzeCaptureResources();
              cancelCompareSequence();
              stopCompareCaptureResources();
              ttsEngine.stop();
              speechRecognizer.stop();
              onClose?.();
            }}
            className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        {studioBody}
      </div>
    </div>
  );
};
