import React, { useState, useRef, useEffect } from "react";
import {
  X,
  Download,
  Upload,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  FileJson,
  FileArchive,
  Table,
  ArrowRightLeft,
  Languages,
  Bookmark,
  RotateCcw,
  BookOpen,
  ShieldCheck,
  Volume2,
  Sliders,
  Play,
  Square,
  Music,
} from "lucide-react";
import { ttsEngine, detectVoiceGender } from "../utils/speechSynthesis";
import { SavedWord, TextDocument, AudioSettings, WordBoundaryMetadata, CustomCompoundEntry, StarredSentence } from "../types";
import { translationService } from "../utils/translationService";
import * as XLSX from "xlsx";
import JSZip from "jszip";
import { formatSentencePinyinWithCompoundRules } from "../utils/pinyinUtils";
import {
  getActiveLessonMp3Url,
  formatSecondsToMmSsDec,
  parseMmSsToSeconds,
  splitSecondsToMmSs,
} from "../utils/audioSyncUtils";
import {
  segmentMandarinText,
  getCustomCompoundWords,
  getDictionaryOverrides,
  getCustomCompoundEntries,
  getQuizExcludedCompoundWordsSet,
  mergeImportedCompoundQuizExclusions,
  importCustomCompoundEntries,
  clearAllCustomCompoundEntries,
  registerCustomCompoundWords,
  registerDictionaryOverrides,
  extractDocumentWordBoundaryMetadata,
} from "../utils/mandarinSegmentation";
import { logHistoryEvent } from "../utils/systemHistory";
import {
  ChapterModification,
  getChapterModifications,
  getPermanentChapterChangeLogs,
  setChapterModifications,
  setPermanentChapterChangeLogs,
} from "../utils/chapterChangesTracker";
import {
  RuleBasedOverride,
  getRuleBasedOverrides,
  getQuizExcludedSingleCharRuleOverridesSet,
  mergeImportedRuleBasedOverrides,
  isSingleCharacterHanzi,
  exportRuleBasedJson,
} from "../utils/ruleBasedDictionary";
import { getCloudRegistry, exportCloudRegistryToJson } from "../utils/cloudImportUtils";

export interface AppSyncData {
  version: number;
  exportedAt: string;
  savedWords: SavedWord[];
  vocabulary_entries?: SavedWord[];
  vocabularyEntries?: SavedWord[];
  vocabulary?: SavedWord[];
  starredSentenceIds: string[];
  starredSentences?: StarredSentence[];
  taggedSentenceIds?: string[];
  lastPlayedIndex: number;
  currentDocument?: TextDocument | null;
  audioSettings?: AudioSettings;
  translationCache?: Record<string, string>;
  customCompoundWords?: string[];
  customCompoundEntries?: CustomCompoundEntry[];
  quizExcludedWords?: string[];
  excludedCompoundWords?: string[];
  ruleBasedOverrides?: RuleBasedOverride[];
  quizExcludedSingleCharRules?: string[];
  dictionaryOverrides?: Record<string, string>;
  wordBoundaryMetadata?: WordBoundaryMetadata;
  audioSync?: {
    mp3Url?: string;
    timestamps?: Array<{
      sentenceId?: string;
      sentenceIndex?: number;
      text?: string;
      audioStartTime?: number;
      formattedTime?: string;
    }>;
  };
  audioStartTimeMap?: Record<string, number>;
  mp3Url?: string;
  sourceUrl?: string;
  chapterModifications?: ChapterModification[];
  permanentChapterLogs?: ChapterModification[];
}

export interface PendingRestoreData {
  parsed: any;
  sourceInfo: {
    fileName: string;
    actionName: string;
  };
  backupCompoundCount: number;
}

// Clean and cleanly truncate voice names for mobile display without breaking engine lookup values
const cleanVoiceOptionLabel = (
  voice: SpeechSynthesisVoice,
  gender: string,
  maxNameLen = 32
): string => {
  const genderIcon = gender === "female" ? "👩 [Female]" : gender === "male" ? "👨 [Male]" : "✨";
  let displayName = voice.name
    .replace(/\s*Online\s*\(Natural\)\s*-\s*/gi, " ")
    .replace(/\s*\(Natural\)\s*-\s*/gi, " ")
    .replace(/\s*\(Natural\)/gi, "")
    .replace(/\s*Enhanced\s*/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (displayName.length > maxNameLen) {
    displayName = displayName.slice(0, maxNameLen - 1).trim() + "…";
  }
  return `${genderIcon} ${displayName} (${voice.lang})`;
};

interface QuickSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  savedWords: SavedWord[];
  starredSentenceIds: string[];
  starredSentences?: StarredSentence[];
  currentDocument: TextDocument | null;
  audioSettings: AudioSettings;
  onUpdateAudioSettings?: (newSettings: AudioSettings) => void;
  onImportData: (
    data: AppSyncData,
    options?: { compoundAction?: "keep" | "replace" }
  ) => void;
  existingCompoundCount?: number;
}

export const QuickSyncModal: React.FC<QuickSyncModalProps> = ({
  isOpen,
  onClose,
  savedWords,
  starredSentenceIds,
  starredSentences = [],
  currentDocument,
  audioSettings,
  onUpdateAudioSettings,
  onImportData,
  existingCompoundCount,
}) => {
  const [localSettings, setLocalSettings] = useState<AudioSettings>(audioSettings);
  const [mandarinVoices, setMandarinVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [isPlayingTest, setIsPlayingTest] = useState(false);
  const [copied, setCopied] = useState(false);
  const [importStatus, setImportStatus] = useState<{
    type: "idle" | "success" | "error";
    message?: string;
  }>({ type: "idle" });
  const [rawJsonInput, setRawJsonInput] = useState("");
  const [showRawInput, setShowRawInput] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<PendingRestoreData | null>(null);
  const [isExportingMasterZip, setIsExportingMasterZip] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const audioSyncFileInputRef = useRef<HTMLInputElement>(null);

  // Custom File Name state for JSON Backup
  const getDefaultBackupName = () => {
    return "Base44 XXYY";
  };

  const [showFileNamePrompt, setShowFileNamePrompt] = useState(false);
  const [backupFileNameInput, setBackupFileNameInput] = useState(getDefaultBackupName);

  useEffect(() => {
    if (audioSettings) {
      setLocalSettings(audioSettings);
    }
  }, [audioSettings]);

  const isAutoBypassEnabled = Boolean(
    audioSettings !== undefined
      ? audioSettings.autoBypassCompoundConflict !== false
      : true
  );

  useEffect(() => {
    if (!isOpen) {
      ttsEngine.stop();
      setIsPlayingTest(false);
      return;
    }

    const updateVoices = () => {
      const zh = ttsEngine.getMandarinVoices();
      setMandarinVoices(zh);
    };

    updateVoices();

    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.onvoiceschanged = updateVoices;
    }
  }, [isOpen]);

  const handleVoiceChange = (voiceName: string) => {
    const updated: AudioSettings = { ...localSettings, voiceName };
    setLocalSettings(updated);
    if (onUpdateAudioSettings) {
      onUpdateAudioSettings(updated);
    }
    try {
      localStorage.setItem("mandarin_audio_settings", JSON.stringify(updated));
    } catch {}
  };

  const handleRateChange = (rate: number) => {
    const updated: AudioSettings = { ...localSettings, rate };
    setLocalSettings(updated);
    if (onUpdateAudioSettings) {
      onUpdateAudioSettings(updated);
    }
    try {
      localStorage.setItem("mandarin_audio_settings", JSON.stringify(updated));
    } catch {}
  };

  const handlePauseChange = (sentencePauseDuration: number) => {
    const updated: AudioSettings = { ...localSettings, sentencePauseDuration };
    setLocalSettings(updated);
    if (onUpdateAudioSettings) {
      onUpdateAudioSettings(updated);
    }
    try {
      localStorage.setItem("mandarin_audio_settings", JSON.stringify(updated));
    } catch {}
  };

  const handleTestVoice = () => {
    if (isPlayingTest) {
      ttsEngine.stop();
      setIsPlayingTest(false);
      return;
    }
    setIsPlayingTest(true);
    ttsEngine.speak("你好，这是语音合成测试。", {
      rate: localSettings.rate || 1.0,
      pitch: localSettings.pitch || 1.0,
      voiceName: localSettings.voiceName,
      onEnd: () => setIsPlayingTest(false),
      onError: () => setIsPlayingTest(false),
    });
  };

  // Reset transient prompts on open/close
  useEffect(() => {
    if (!isOpen) {
      ttsEngine.stop();
      setIsPlayingTest(false);
      setPendingRestore(null);
      setImportStatus({ type: "idle" });
      setShowFileNamePrompt(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }, [isOpen]);

  // Handle keyboard shortcuts (Escape to cancel prompt or close modal)
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (pendingRestore) {
          setPendingRestore(null);
          if (fileInputRef.current) fileInputRef.current.value = "";
        } else if (showFileNamePrompt) {
          setShowFileNamePrompt(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, pendingRestore, showFileNamePrompt, onClose]);

  // Sanitize filename removing illegal OS characters (\ / : * ? " < > | and control characters)
  const sanitizeFileName = (name: string): string => {
    let cleaned = name.trim();
    // Strip trailing .json if typed by user
    if (cleaned.toLowerCase().endsWith(".json")) {
      cleaned = cleaned.slice(0, -5).trim();
    }
    // Replace illegal filename characters with "-"
    cleaned = cleaned.replace(/[\/\\:*?"<>|\x00-\x1F]/g, "-");
    // Replace multiple consecutive hyphens with a single hyphen
    cleaned = cleaned.replace(/-+/g, "-");
    // Trim leading/trailing hyphens, periods, or whitespace
    cleaned = cleaned.replace(/^[\.\s-]+|[\.\s-]+$/g, "");

    if (!cleaned) {
      cleaned = getDefaultBackupName();
    }
    return `${cleaned}.json`;
  };

  if (!isOpen) return null;

  // Build export payload with English translations for all sentences and words
  const createSyncPayload = (): AppSyncData => {
    // Gather all cached translations
    let translationCache: Record<string, string> = translationService.getAllCached();
    try {
      const storedCache =
        localStorage.getItem("mandarin_translation_cache_v2") ||
        localStorage.getItem("mandarin_translation_cache_v1");
      if (storedCache) {
        translationCache = { ...JSON.parse(storedCache), ...translationCache };
      }
    } catch {
      // ignore
    }

    let lastPlayed = 0;
    try {
      const storedIdx = localStorage.getItem("mandarin_last_played_idx");
      if (storedIdx) lastPlayed = parseInt(storedIdx, 10) || 0;
    } catch {
      // ignore
    }

    let resolvedSourceUrl = currentDocument?.sourceUrl?.trim() || undefined;
    if (!resolvedSourceUrl && currentDocument) {
      try {
        const reg = getCloudRegistry();
        const matched = reg.find(
          (r) =>
            (currentDocument.cloudUrl && r.url?.trim() === currentDocument.cloudUrl.trim()) ||
            (currentDocument.title && r.name?.trim() === currentDocument.title.trim())
        );
        if (matched?.sourceUrl?.trim()) {
          resolvedSourceUrl = matched.sourceUrl.trim();
        }
      } catch {}
    }

    // Enrich document sentences with explicit English translations, notes, isMuted attribute & audio timestamps
    let enrichedDoc: TextDocument | null = null;
    if (currentDocument) {
      const activeMp3 = currentDocument.mp3Url || getActiveLessonMp3Url(currentDocument) || undefined;
      const enrichedSentences = (currentDocument.sentences || []).map((sent) => {
        const trans =
          sent.englishTranslation ||
          sent.translation ||
          translationCache[sent.text] ||
          translationService.getCached(sent.text) ||
          "";
        return {
          ...sent,
          translation: trans || undefined,
          englishTranslation: trans || undefined,
          notes: sent.notes || undefined,
          isMuted: Boolean(sent.isMuted),
          excludeFromQuiz: Boolean(sent.excludeFromQuiz),
          audioStartTime: typeof sent.audioStartTime === "number" ? sent.audioStartTime : undefined,
        };
      });

      enrichedDoc = {
        ...currentDocument,
        mp3Url: activeMp3,
        sourceUrl: resolvedSourceUrl,
        sentences: enrichedSentences,
      };
    }

    // Enrich saved vocabulary with English translations
    const enrichedSavedWords = (savedWords || []).map((w) => {
      const en =
        w.englishTranslation ||
        w.meaning ||
        translationCache[w.word] ||
        translationService.getCached(w.word) ||
        "";
      const validEn = en && en !== "Mandarin Character" && en !== "Mandarin Word" ? en : w.meaning;
      return {
        ...w,
        meaning: validEn || "Mandarin Word",
        englishTranslation: validEn || w.englishTranslation || w.meaning,
      };
    });

    const enrichedStarredSentences = (starredSentences || []).map((s) => ({
      ...s,
      isMuted: Boolean(s.isMuted),
      excludeFromQuiz: Boolean(s.excludeFromQuiz),
    }));

    // Gather custom compounds, dictionary overrides, and calculate complete word boundary metadata
    const activeCustomCompounds = getCustomCompoundWords();
    const activeDictionaryOverrides = getDictionaryOverrides();

    // Also extract any multi-character compounds (length >= 2) from saved vocabulary
    const vocabCompounds = (savedWords || [])
      .filter((w) => w.word && w.word.length >= 2 && /[\u4e00-\u9fa5]/.test(w.word))
      .map((w) => w.word.trim());
    const allExportCompounds = Array.from(
      new Set([...activeCustomCompounds, ...vocabCompounds])
    );

    const boundaryMetadata = extractDocumentWordBoundaryMetadata(
      enrichedDoc?.sentences || [],
      allExportCompounds,
      activeDictionaryOverrides
    );

    const customCompoundEntries = getCustomCompoundEntries().map((entry) => ({
      ...entry,
      excludeFromQuiz: Boolean(entry.excludeFromQuiz),
    }));
    const quizExcludedWords = Array.from(
      getQuizExcludedCompoundWordsSet(customCompoundEntries)
    );
    const ruleBasedOverrides = getRuleBasedOverrides().map((r) => ({
      ...r,
      excludeFromQuiz: isSingleCharacterHanzi(r.hanzi) ? Boolean(r.excludeFromQuiz) : false,
    }));
    const quizExcludedSingleCharRules = Array.from(
      getQuizExcludedSingleCharRuleOverridesSet(ruleBasedOverrides)
    );

    const resolvedMp3 = enrichedDoc?.mp3Url || (currentDocument ? getActiveLessonMp3Url(currentDocument) : undefined);
    const audioTimestamps = (enrichedDoc?.sentences || [])
      .filter((s) => typeof s.audioStartTime === "number")
      .map((s, idx) => ({
        sentenceId: s.id,
        sentenceIndex: idx,
        text: s.text,
        audioStartTime: s.audioStartTime,
        formattedTime: formatSecondsToMmSsDec(s.audioStartTime),
      }));

    const audioStartTimeMap = (enrichedDoc?.sentences || []).reduce(
      (acc: Record<string, number>, s, idx) => {
        if (typeof s.audioStartTime === "number") {
          acc[s.id] = s.audioStartTime;
          acc[String(idx)] = s.audioStartTime;
        }
        return acc;
      },
      {}
    );

    return {
      version: 2,
      exportedAt: new Date().toISOString(),
      savedWords: enrichedSavedWords,
      starredSentenceIds,
      starredSentences: enrichedStarredSentences,
      taggedSentenceIds: enrichedDoc?.sentences?.filter((s) => Boolean(s.isTagged || s.is_tagged)).map((s) => s.id) || [],
      lastPlayedIndex: lastPlayed,
      currentDocument: enrichedDoc,
      audioSettings: localSettings,
      translationCache,
      customCompoundWords: allExportCompounds,
      customCompoundEntries,
      quizExcludedWords,
      excludedCompoundWords: quizExcludedWords,
      ruleBasedOverrides,
      quizExcludedSingleCharRules,
      dictionaryOverrides: activeDictionaryOverrides,
      wordBoundaryMetadata: boundaryMetadata,
      audioSync: {
        mp3Url: resolvedMp3,
        timestamps: audioTimestamps,
      },
      audioStartTimeMap,
      mp3Url: resolvedMp3,
      sourceUrl: resolvedSourceUrl,
      chapterModifications: getChapterModifications(),
      permanentChapterLogs: getPermanentChapterChangeLogs(),
    };
  };

  // Download JSON backup file (including English translations, Audio Synchronize file & timestamps)
  const handleDownloadBackup = (targetFileName?: string) => {
    try {
      const data = createSyncPayload();
      const jsonStr = JSON.stringify(data, null, 2);
      const blob = new Blob([jsonStr], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const finalFileName = targetFileName ? sanitizeFileName(targetFileName) : sanitizeFileName(backupFileNameInput);
      link.href = url;
      link.download = finalFileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setShowFileNamePrompt(false);
      const timestampCount = data.audioSync?.timestamps?.length || 0;
      const audioDetails = data.audioSync?.mp3Url
        ? `, Audio Synchronize file (${data.audioSync.mp3Url}) with ${timestampCount} sentence timestamps`
        : timestampCount > 0
        ? `, ${timestampCount} sentence audio timestamps`
        : "";
      logHistoryEvent({
        type: "backup",
        actionName: "JSON Backup Download",
        fileName: finalFileName,
        details: `Exported ${data.currentDocument?.sentences?.length || 0} sentences, ${data.savedWords.length} vocab words, ${data.customCompoundWords?.length || 0} custom compounds${audioDetails}`,
      });
      setImportStatus({
        type: "success",
        message: `Backup downloaded as "${finalFileName}" (includes Chinese, Pinyin, English translations, Audio Synchronize file & timestamps)! You can transfer it to another device.`,
      });
    } catch (err: any) {
      setImportStatus({
        type: "error",
        message: `Failed to export backup: ${err?.message || "Unknown error"}`,
      });
    }
  };

  // Download Master-Files.zip containing live Compound Dictionary, Rule-Based Overrides, and Cloud Lesson Registry JSON files
  const handleDownloadMasterFilesZip = async () => {
    if (isExportingMasterZip) return;
    setIsExportingMasterZip(true);
    try {
      const compoundEntries = getCustomCompoundEntries();
      const compoundJson = JSON.stringify(compoundEntries, null, 2);

      const ruleBasedEntries = getRuleBasedOverrides();
      const ruleBasedJson = exportRuleBasedJson();

      const cloudRegistryItems = getCloudRegistry();
      const cloudRegistryJson = exportCloudRegistryToJson();

      const zip = new JSZip();
      zip.file("Compound-Master.json", compoundJson);
      zip.file("RuleBased-Master.json", ruleBasedJson);
      zip.file("Lesson-Registry.json", cloudRegistryJson);

      const zipBlob = await zip.generateAsync({
        type: "blob",
        compression: "DEFLATE",
        compressionOptions: { level: 6 },
      });

      const url = URL.createObjectURL(zipBlob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "Master-Files.zip";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      logHistoryEvent({
        type: "backup",
        actionName: "Master Files Archive Export",
        fileName: "Master-Files.zip",
        details: `Exported Compound-Master.json (${compoundEntries.length} entries), RuleBased-Master.json (${ruleBasedEntries.length} rules), and Lesson-Registry.json (${cloudRegistryItems.length} lessons)`,
      });

      setImportStatus({
        type: "success",
        message: `Master-Files.zip downloaded (${compoundEntries.length} compound entries, ${ruleBasedEntries.length} rule overrides, ${cloudRegistryItems.length} cloud lessons)!`,
      });
    } catch (err: any) {
      setImportStatus({
        type: "error",
        message: `Failed to export Master-Files.zip: ${err?.message || "Unknown error"}`,
      });
    } finally {
      setIsExportingMasterZip(false);
    }
  };

  // Download Bilingual Excel file (.xlsx) with compound Pinyin formatting
  const handleDownloadBilingualExcel = () => {
    try {
      if (!currentDocument || !currentDocument.sentences || currentDocument.sentences.length === 0) {
        setImportStatus({
          type: "error",
          message: "No active document to export.",
        });
        return;
      }

      const allCache = translationService.getAllCached();
      const customCompounds = getCustomCompoundEntries();

      const excelRows = currentDocument.sentences.map((sent, idx) => {
        const en =
          sent.englishTranslation ||
          sent.translation ||
          allCache[sent.text] ||
          translationService.getCached(sent.text) ||
          "";

        const timeMmSs =
          typeof sent.audioStartTime === "number"
            ? formatSecondsToMmSsDec(sent.audioStartTime)
            : "";

        const formattedPinyin = formatSentencePinyinWithCompoundRules(
          sent,
          customCompounds,
          savedWords
        );

        return {
          "Index": idx + 1,
          "Chinese Text": sent.text || "",
          "English Translation": en,
          "Pinyin": formattedPinyin,
          "Audio Timestamp (MM:SS)": timeMmSs,
        };
      });

      const ws = XLSX.utils.json_to_sheet(excelRows);

      // Set readable column widths
      ws["!cols"] = [
        { wch: 8 },   // Index
        { wch: 38 },  // Chinese Text
        { wch: 46 },  // English Translation
        { wch: 42 },  // Pinyin
        { wch: 25 },  // Audio Timestamp (MM:SS)
      ];

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Sentences");

      if (customCompounds && customCompounds.length > 0) {
        const compoundRows = customCompounds.map((c) => ({
          "Compound Word": c.word,
          "Pinyin": c.pinyin || "",
          "English Translation": c.englishTranslation || "",
          "Notes": c.notes || "",
          "Reference URL": c.referenceUrl || "",
          "Status": c.enabled !== false ? "Enabled" : "Disabled",
          "Quiz Excluded": c.excludeFromQuiz ? "Excluded" : "Included",
        }));
        const wsCompounds = XLSX.utils.json_to_sheet(compoundRows);
        wsCompounds["!cols"] = [
          { wch: 18 },
          { wch: 24 },
          { wch: 35 },
          { wch: 25 },
          { wch: 36 },
          { wch: 12 },
          { wch: 14 },
        ];
        XLSX.utils.book_append_sheet(wb, wsCompounds, "Compound Dictionary");
      }

      const excelBuffer = XLSX.write(wb, { bookType: "xlsx", type: "array" });
      const blob = new Blob([excelBuffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const cleanTitle = (currentDocument.title || "mandarin-text")
        .replace(/[^a-zA-Z0-9_\u4e00-\u9fa5]/g, "-")
        .toLowerCase();
      link.href = url;
      link.download = `${cleanTitle}-sentences.xlsx`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      logHistoryEvent({
        type: "backup",
        actionName: "Sentences Excel Export",
        fileName: `${cleanTitle}-sentences.xlsx`,
        details: `Exported ${currentDocument.sentences.length} sentences with formatted compound Pinyin to Excel format (.xlsx)`,
      });

      setImportStatus({
        type: "success",
        message: "Sentences EXCEL (.xlsx) with compound Pinyin and audio timestamps downloaded!",
      });
    } catch (err: any) {
      setImportStatus({
        type: "error",
        message: `Failed to export Excel: ${err?.message || "Unknown error"}`,
      });
    }
  };

  // Download dedicated Audio Synchronize JSON file (Audio-Master.json)
  const handleExportAudioSync = () => {
    try {
      if (!currentDocument || !currentDocument.sentences || currentDocument.sentences.length === 0) {
        setImportStatus({
          type: "error",
          message: "No active document loaded to export Audio Synchronize data.",
        });
        return;
      }

      const activeMp3 = currentDocument.mp3Url || getActiveLessonMp3Url(currentDocument) || "";

      const timestampsList: Array<{
        sentenceId: string;
        sentenceIndex: number;
        text: string;
        audioStartTime?: number;
        formattedTime?: string;
        minutes: string;
        seconds: string;
      }> = [];

      const audioStartTimeMap: Record<string, number> = {};

      currentDocument.sentences.forEach((s, idx) => {
        const timeSecs = typeof s.audioStartTime === "number" ? s.audioStartTime : undefined;
        let mins = "";
        let secs = "";
        if (timeSecs !== undefined) {
          const split = splitSecondsToMmSs(timeSecs);
          mins = split.minutes;
          secs = split.seconds;
          audioStartTimeMap[s.id] = timeSecs;
          audioStartTimeMap[String(idx)] = timeSecs;
        }

        timestampsList.push({
          sentenceId: s.id,
          sentenceIndex: idx,
          text: s.text || "",
          audioStartTime: timeSecs,
          formattedTime: timeSecs !== undefined ? formatSecondsToMmSsDec(timeSecs) : "",
          minutes: mins,
          seconds: secs,
        });
      });

      const exportPayload = {
        version: "1.0",
        type: "audio-synchronize",
        exportDate: new Date().toISOString(),
        documentId: currentDocument.id,
        documentTitle: currentDocument.title,
        mp3Url: activeMp3,
        timestamps: timestampsList,
        audioStartTimeMap,
        audioSync: {
          mp3Url: activeMp3,
          timestamps: timestampsList.filter((t) => t.audioStartTime !== undefined),
        },
      };

      const jsonString = JSON.stringify(exportPayload, null, 2);
      const blob = new Blob([jsonString], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "Audio-Master.json";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      const timestampCount = timestampsList.filter((t) => t.audioStartTime !== undefined).length;
      logHistoryEvent({
        type: "backup",
        actionName: "Audio Synchronize Export",
        fileName: "Audio-Master.json",
        details: `Exported Audio Synchronize file with ${timestampCount} sentence timestamps and audio file: ${activeMp3 || "none"}`,
      });

      setImportStatus({
        type: "success",
        message: `Exported "Audio-Master.json" successfully with ${timestampCount} sentence timestamps and audio file!`,
      });
    } catch (err: any) {
      setImportStatus({
        type: "error",
        message: `Failed to export Audio Synchronize data: ${err?.message || "Unknown error"}`,
      });
    }
  };

  // Download Saved Vocabulary CSV file (.csv)
  const handleDownloadVocabCsv = () => {
    try {
      if (!savedWords || savedWords.length === 0) {
        setImportStatus({
          type: "error",
          message: "No saved vocabulary to export.",
        });
        return;
      }

      const allCache = translationService.getAllCached();
      const rows: string[] = [
        `"Index","Chinese Word","Pinyin","English Translation","Context Sentence","Date Added"`,
      ];

      savedWords.forEach((w, idx) => {
        const en =
          w.englishTranslation ||
          w.meaning ||
          allCache[w.word] ||
          translationService.getCached(w.word) ||
          "";
        const dateStr = w.dateAdded ? new Date(w.dateAdded).toLocaleDateString() : "";
        const escapeCsv = (str: string) => `"${(str || "").replace(/"/g, '""')}"`;

        rows.push(
          [
            idx + 1,
            escapeCsv(w.word),
            escapeCsv(w.pinyin),
            escapeCsv(en),
            escapeCsv(w.sentenceContext || ""),
            escapeCsv(dateStr),
          ].join(",")
        );
      });

      const blob = new Blob(["\uFEFF" + rows.join("\n")], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const dateStr = new Date().toISOString().split("T")[0];
      link.href = url;
      link.download = `mandarinflow-vocabulary-${dateStr}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      logHistoryEvent({
        type: "backup",
        actionName: "Vocabulary CSV Export",
        fileName: `mandarinflow-vocabulary-${dateStr}.csv`,
        details: `Exported ${savedWords.length} vocabulary words to CSV format`,
      });

      setImportStatus({
        type: "success",
        message: `Exported ${savedWords.length} vocabulary words with English translations to CSV!`,
      });
    } catch (err: any) {
      setImportStatus({
        type: "error",
        message: `Failed to export vocabulary CSV: ${err?.message || "Unknown error"}`,
      });
    }
  };

  // Copy JSON to clipboard
  const handleCopyJson = async () => {
    try {
      const data = createSyncPayload();
      const jsonStr = JSON.stringify(data);
      await navigator.clipboard.writeText(jsonStr);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);

      logHistoryEvent({
        type: "backup",
        actionName: "JSON Backup Copied",
        fileName: "Clipboard Payload",
        details: `Exported ${data.currentDocument?.sentences?.length || 0} sentences, ${data.savedWords.length} vocab words to clipboard`,
      });

      setImportStatus({
        type: "success",
        message: "Sync code (with English translations) copied to clipboard! Paste it on your other device.",
      });
    } catch {
      setImportStatus({
        type: "error",
        message: "Clipboard access failed. Try downloading the backup file instead.",
      });
    }
  };

  // Detect if a payload is a dedicated Audio Synchronize file or master timestamps export
  const isAudioSyncPayload = (data: any): boolean => {
    if (!data || typeof data !== "object") return false;
    if (data.type === "audio-synchronize") return true;
    const hasTimestamps =
      Array.isArray(data.timestamps) ||
      Array.isArray(data.audioSync?.timestamps) ||
      (data.audioStartTimeMap && typeof data.audioStartTimeMap === "object");
    const hasFullAppBackup =
      (Array.isArray(data.savedWords) && data.savedWords.length > 0) ||
      (data.currentDocument && Array.isArray(data.currentDocument.sentences));
    return Boolean(hasTimestamps && !hasFullAppBackup);
  };

  // Process and apply imported Audio Synchronize JSON data to the active document
  const processAudioSyncImport = (
    parsed: any,
    sourceInfo?: { fileName?: string; actionName?: string }
  ) => {
    if (!parsed || typeof parsed !== "object") {
      throw new Error("Invalid Audio Synchronize format: root must be a JSON object");
    }

    if (!currentDocument || !currentDocument.sentences || currentDocument.sentences.length === 0) {
      setImportStatus({
        type: "error",
        message: "No active document loaded to apply Audio Synchronize timestamps. Please load a study text first.",
      });
      return;
    }

    const rawTimestampsList: any[] =
      Array.isArray(parsed.timestamps)
        ? parsed.timestamps
        : Array.isArray(parsed.audioSync?.timestamps)
        ? parsed.audioSync.timestamps
        : Array.isArray(parsed.currentDocument?.sentences)
        ? parsed.currentDocument.sentences
        : Array.isArray(parsed)
        ? parsed
        : [];

    const rawMap: Record<string, any> =
      parsed.audioStartTimeMap && typeof parsed.audioStartTimeMap === "object"
        ? parsed.audioStartTimeMap
        : {};

    const resolvedMp3 =
      parsed.mp3Url ||
      parsed.audioSync?.mp3Url ||
      parsed.currentDocument?.mp3Url ||
      currentDocument.mp3Url ||
      undefined;

    let matchedCount = 0;
    const updatedSentences = currentDocument.sentences.map((sent, idx) => {
      let foundTime: number | undefined = undefined;

      // 1. Check rawMap by sentenceId or string index
      if (typeof rawMap[sent.id] === "number") {
        foundTime = rawMap[sent.id];
      } else if (typeof rawMap[String(idx)] === "number") {
        foundTime = rawMap[String(idx)];
      }

      // 2. Check raw timestamps list
      if (foundTime === undefined && rawTimestampsList.length > 0) {
        let match = rawTimestampsList.find((t: any) => t && t.sentenceId === sent.id);
        if (!match && sent.text) {
          match = rawTimestampsList.find(
            (t: any) =>
              t &&
              (t.text === sent.text ||
                (t.words && Array.isArray(t.words) && t.words.map((w: any) => w.char).join("") === sent.text))
          );
        }
        if (!match) {
          match = rawTimestampsList.find((t: any) => t && (t.sentenceIndex === idx || t.index === idx));
        }
        if (!match && rawTimestampsList[idx]) {
          match = rawTimestampsList[idx];
        }

        if (match) {
          if (typeof match.audioStartTime === "number") {
            foundTime = match.audioStartTime;
          } else if (match.minutes !== undefined && match.seconds !== undefined) {
            foundTime = parseMmSsToSeconds(String(match.minutes), String(match.seconds));
          } else if (typeof match.formattedTime === "string") {
            const parts = match.formattedTime.split(":");
            if (parts.length === 2) {
              foundTime = parseMmSsToSeconds(parts[0], parts[1]);
            }
          }
        }
      }

      if (foundTime !== undefined && !isNaN(foundTime) && foundTime >= 0) {
        matchedCount++;
        return {
          ...sent,
          audioStartTime: foundTime,
        };
      }
      return sent;
    });

    const updatedDoc: TextDocument = {
      ...currentDocument,
      mp3Url: resolvedMp3,
      sentences: updatedSentences,
    };

    // Save updated document to localStorage
    try {
      localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(updatedDoc));
      localStorage.setItem("mandarin_sentences", JSON.stringify(updatedSentences));
      const docsJson = localStorage.getItem("mandarin_docs");
      if (docsJson) {
        const docs = JSON.parse(docsJson);
        if (Array.isArray(docs)) {
          const dIdx = docs.findIndex((d: TextDocument) => d.id === updatedDoc.id);
          if (dIdx !== -1) {
            docs[dIdx] = updatedDoc;
            localStorage.setItem("mandarin_docs", JSON.stringify(docs));
          }
        }
      }
    } catch (e) {
      console.error("Failed to persist updated audio sync document:", e);
    }

    const audioTimestamps = updatedSentences
      .filter((s) => typeof s.audioStartTime === "number")
      .map((s, idx) => ({
        sentenceId: s.id,
        sentenceIndex: idx,
        text: s.text,
        audioStartTime: s.audioStartTime,
        formattedTime: formatSecondsToMmSsDec(s.audioStartTime!),
      }));

    const audioStartTimeMap = updatedSentences.reduce(
      (acc: Record<string, number>, s, idx) => {
        if (typeof s.audioStartTime === "number") {
          acc[s.id] = s.audioStartTime;
          acc[String(idx)] = s.audioStartTime;
        }
        return acc;
      },
      {}
    );

    const syncData: AppSyncData = {
      version: 2,
      exportedAt: new Date().toISOString(),
      savedWords: savedWords || [],
      starredSentenceIds: starredSentenceIds || [],
      starredSentences: starredSentences || [],
      lastPlayedIndex: 0,
      currentDocument: updatedDoc,
      audioSettings: localSettings,
      customCompoundWords: getCustomCompoundWords(),
      customCompoundEntries: getCustomCompoundEntries(),
      dictionaryOverrides: getDictionaryOverrides(),
      audioSync: {
        mp3Url: resolvedMp3,
        timestamps: audioTimestamps,
      },
      audioStartTimeMap,
      mp3Url: resolvedMp3,
    };

    onImportData(syncData, { compoundAction: "keep" });

    logHistoryEvent({
      type: "restore",
      actionName: sourceInfo?.actionName || "Audio Synchronize Import",
      fileName: sourceInfo?.fileName || "Audio-Master.json",
      details: `Applied ${matchedCount} timestamps and audio file: ${resolvedMp3 || "none"}`,
    });

    setImportStatus({
      type: "success",
      message: `Audio Synchronize file imported successfully! Applied ${matchedCount} sentence timestamps and audio file (${resolvedMp3 ? resolvedMp3 : "active audio"}) to "${currentDocument.title}".`,
    });
    setRawJsonInput("");
  };

  // Process imported JSON object
  const processImportObject = (
    parsed: any,
    sourceInfo?: { fileName?: string; actionName?: string },
    compoundAction: "keep" | "replace" = "replace"
  ) => {
    if (!parsed || typeof parsed !== "object") {
      throw new Error("Invalid backup format: root must be a JSON object");
    }

    // Direct routing for Audio Synchronize files without prompting compound dictionary replacement
    if (isAudioSyncPayload(parsed)) {
      processAudioSyncImport(parsed, sourceInfo);
      return;
    }

    const keepExistingCompounds = compoundAction === "keep";

    // 0. Full Database Wipe prior to loading backup data (conditionally wipe custom compound dictionary)
    if (!keepExistingCompounds) {
      clearAllCustomCompoundEntries();
    }
    translationService.clearCache();

    // Extract all translation entries from cache, sentences, and saved words
    const translationMap: Record<string, string> = {
      ...(parsed.translationCache || {}),
    };

    if (Array.isArray(parsed.savedWords)) {
      parsed.savedWords.forEach((w: any) => {
        const en = w.englishTranslation || w.meaning;
        if (w.word && en && en !== "Mandarin Character" && en !== "Mandarin Word") {
          translationMap[w.word] = String(en).trim();
        }
      });
    }

    if (parsed.currentDocument?.sentences && Array.isArray(parsed.currentDocument.sentences)) {
      parsed.currentDocument.sentences.forEach((sent: any) => {
        const en = sent.englishTranslation || sent.translation;
        if (sent.text && en) {
          translationMap[sent.text] = String(en).trim();
        }
      });
    }

    // Preload all translations into translationService
    if (Object.keys(translationMap).length > 0) {
      translationService.setCacheBatch(translationMap);
    }

    // 1. Restore Custom Compound Words & rich entries (or keep existing entries + merge quiz exclusions)
    let restoredCompoundEntries: CustomCompoundEntry[] = [];
    const restoredCompounds: string[] = [];

    const excludedWordsSet = new Set<string>();
    const rawExclusionSources = [
      parsed.quizExcludedWords,
      parsed.quiz_excluded_words,
      parsed.excludedCompoundWords,
      parsed.excluded_compound_words,
      parsed.excludedWords,
      parsed.excluded_words,
      parsed.wordBoundaryMetadata?.quizExcludedWords,
      parsed.wordBoundaryMetadata?.excludedCompoundWords,
    ];
    for (const src of rawExclusionSources) {
      if (Array.isArray(src)) {
        for (const w of src) {
          if (typeof w === "string" && w.trim()) {
            excludedWordsSet.add(w.trim());
          }
        }
      }
    }

    const rawCompoundEntries = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed.customCompoundEntries)
      ? parsed.customCompoundEntries
      : null;

    if (!keepExistingCompounds) {
      if (rawCompoundEntries && rawCompoundEntries.length > 0) {
        const sanitizedEntries: Partial<CustomCompoundEntry>[] = rawCompoundEntries
          .filter((item: any) => item && typeof item.word === "string" && item.word.trim().length >= 2)
          .map((item: any) => {
            const word = item.word.trim();
            const isEnabled =
              item.is_enabled !== undefined
                ? Boolean(item.is_enabled) && String(item.is_enabled) !== "false"
                : item.isEnabled !== undefined
                ? Boolean(item.isEnabled) && String(item.isEnabled) !== "false"
                : item.enabled !== undefined
                ? Boolean(item.enabled) && String(item.enabled) !== "false"
                : true;
            const isQuizExcluded = Boolean(
              item.excludeFromQuiz === true ||
              item.excludeFromQuiz === "true" ||
              item.exclude_from_quiz === true ||
              item.exclude_from_quiz === "true" ||
              item.isQuizExcluded === true ||
              item.isQuizExcluded === "true" ||
              item.quizExcluded === true ||
              item.quizExcluded === "true" ||
              excludedWordsSet.has(word)
            );
            const rawRefUrl =
              typeof item.referenceUrl === "string"
                ? item.referenceUrl.trim()
                : typeof item.reference_url === "string"
                ? item.reference_url.trim()
                : "";
            return {
              id: item.id || `cc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              word,
              pinyin: item.pinyin ? String(item.pinyin).trim() : undefined,
              englishTranslation: item.englishTranslation ? String(item.englishTranslation).trim() : undefined,
              notes: item.notes ? String(item.notes).trim() : undefined,
              referenceUrl: rawRefUrl || undefined,
              enabled: isEnabled,
              isEnabled: isEnabled,
              is_enabled: isEnabled,
              excludeFromQuiz: isQuizExcluded,
              isUserManual: true,
              createdAt: typeof item.createdAt === "number" ? item.createdAt : Date.now(),
              updatedAt: typeof item.updatedAt === "number" ? item.updatedAt : undefined,
            };
          });

        importCustomCompoundEntries(sanitizedEntries, true);
        if (excludedWordsSet.size > 0) {
          mergeImportedCompoundQuizExclusions(sanitizedEntries, Array.from(excludedWordsSet));
        }
        restoredCompoundEntries = getCustomCompoundEntries();
        restoredCompoundEntries.forEach((entry: any) => {
          if (entry && typeof entry.word === "string" && entry.word.trim()) {
            restoredCompounds.push(entry.word.trim());
          }
        });
      } else {
        if (Array.isArray(parsed.customCompoundWords)) {
          restoredCompounds.push(...parsed.customCompoundWords);
        }
        if (Array.isArray(parsed.wordBoundaryMetadata?.customCompoundList)) {
          restoredCompounds.push(...parsed.wordBoundaryMetadata.customCompoundList);
        }
        if (restoredCompounds.length > 0) {
          registerCustomCompoundWords(restoredCompounds, true);
        }
        if (excludedWordsSet.size > 0) {
          mergeImportedCompoundQuizExclusions(undefined, Array.from(excludedWordsSet));
        }
        restoredCompoundEntries = getCustomCompoundEntries();
      }

      // 2. Restore Dictionary Overrides (custom pinyin pronunciations & definitions) into runtime engine & storage
      if (parsed.dictionaryOverrides && typeof parsed.dictionaryOverrides === "object") {
        registerDictionaryOverrides(parsed.dictionaryOverrides, true);
      }
    } else {
      // Kept existing custom compound entries and dictionary overrides, while merging incoming quiz-exclusion flags
      restoredCompoundEntries = mergeImportedCompoundQuizExclusions(
        rawCompoundEntries || undefined,
        Array.from(excludedWordsSet)
      );
      restoredCompounds.push(...getCustomCompoundWords());
    }

    // 2.5 Merge or Restore Rule-Based Dictionary Overrides & standalone single-character word-quiz exclusions
    const rawRuleBasedOverrides: RuleBasedOverride[] | undefined = Array.isArray(parsed.ruleBasedOverrides)
      ? parsed.ruleBasedOverrides
      : Array.isArray(parsed.rule_based_overrides)
      ? parsed.rule_based_overrides
      : undefined;
    const incomingSingleCharRulesSet = new Set<string>();
    const rawSingleCharSources = [
      parsed.quizExcludedSingleCharRules,
      parsed.quiz_excluded_single_char_rules,
    ];
    for (const src of rawSingleCharSources) {
      if (Array.isArray(src)) {
        for (const ch of src) {
          if (typeof ch === "string" && isSingleCharacterHanzi(ch)) {
            incomingSingleCharRulesSet.add(ch.trim());
          }
        }
      }
    }
    for (const w of excludedWordsSet) {
      if (isSingleCharacterHanzi(w)) {
        incomingSingleCharRulesSet.add(w.trim());
      }
    }
    const restoredRuleBasedOverrides = mergeImportedRuleBasedOverrides(
      rawRuleBasedOverrides,
      Array.from(incomingSingleCharRulesSet),
      keepExistingCompounds ? "keep" : "replace"
    );

    // Sanitize savedWords and ensure English translations are retained
    const sanitizedSavedWords = Array.isArray(parsed.savedWords)
      ? parsed.savedWords.map((w: any) => {
          const en =
            w.englishTranslation ||
            w.meaning ||
            translationMap[w.word] ||
            "";
          return {
            id: w.id || `vocab-${Date.now()}-${Math.random()}`,
            word: String(w.word || ""),
            pinyin: String(w.pinyin || ""),
            meaning: en || w.meaning || "Mandarin Word",
            englishTranslation: en || w.englishTranslation || w.meaning || "Mandarin Word",
            sentenceContext: w.sentenceContext ? String(w.sentenceContext) : undefined,
            notes: w.notes ? String(w.notes) : undefined,
            dateAdded: typeof w.dateAdded === "number" ? w.dateAdded : Date.now(),
          };
        })
      : [];

    // Sanitize currentDocument and retain English translations, isMuted & audio timestamps while refreshing segmentation with appropriate custom compounds
    let sanitizedDoc: TextDocument | null = null;
    const resolvedMp3 =
      parsed.currentDocument?.mp3Url ||
      parsed.audioSync?.mp3Url ||
      parsed.mp3Url ||
      undefined;
    const resolvedSourceUrl =
      (typeof parsed.currentDocument?.sourceUrl === "string" && parsed.currentDocument.sourceUrl.trim()) ||
      (typeof parsed.sourceUrl === "string" && parsed.sourceUrl.trim()) ||
      (typeof parsed.lessonSourceUrl === "string" && parsed.lessonSourceUrl.trim()) ||
      (typeof parsed.source_url === "string" && parsed.source_url.trim()) ||
      (typeof parsed.referenceUrl === "string" && parsed.referenceUrl.trim()) ||
      (typeof parsed.reference_url === "string" && parsed.reference_url.trim()) ||
      undefined;

    if (parsed.currentDocument) {
      const sanitizedSentences = Array.isArray(parsed.currentDocument.sentences)
        ? parsed.currentDocument.sentences.map((sent: any, idx: number) => {
            const trans =
              sent.englishTranslation ||
              sent.translation ||
              translationMap[sent.text] ||
              "";
            const resegmentedWords = sent.text
              ? segmentMandarinText(sent.text)
              : (sent.words || []);
            const isTagged = Boolean(
              sent.isTagged ||
              sent.is_tagged ||
              (Array.isArray(parsed.taggedSentenceIds) && parsed.taggedSentenceIds.includes(sent.id))
            );

            // Restore audioStartTime from sentence, audioStartTimeMap, audioSync.timestamps, or timestamps
            let audioStartTime: number | undefined =
              typeof sent.audioStartTime === "number" ? sent.audioStartTime : undefined;
            if (audioStartTime === undefined && parsed.audioStartTimeMap) {
              if (typeof parsed.audioStartTimeMap[sent.id] === "number") {
                audioStartTime = parsed.audioStartTimeMap[sent.id];
              } else if (typeof parsed.audioStartTimeMap[String(idx)] === "number") {
                audioStartTime = parsed.audioStartTimeMap[String(idx)];
              }
            }
            if (audioStartTime === undefined) {
              const tsList = Array.isArray(parsed.audioSync?.timestamps)
                ? parsed.audioSync.timestamps
                : Array.isArray(parsed.timestamps)
                ? parsed.timestamps
                : [];
              if (tsList.length > 0) {
                const matchedTs = tsList.find(
                  (t: any) =>
                    t &&
                    (t.sentenceId === sent.id ||
                      t.sentenceIndex === idx ||
                      t.index === idx ||
                      (sent.text && t.text === sent.text))
                );
                if (matchedTs) {
                  if (typeof matchedTs.audioStartTime === "number") {
                    audioStartTime = matchedTs.audioStartTime;
                  } else if (matchedTs.minutes !== undefined && matchedTs.seconds !== undefined) {
                    audioStartTime = parseMmSsToSeconds(String(matchedTs.minutes), String(matchedTs.seconds));
                  } else if (typeof matchedTs.formattedTime === "string") {
                    const parts = matchedTs.formattedTime.split(":");
                    if (parts.length === 2) {
                      audioStartTime = parseMmSsToSeconds(parts[0], parts[1]);
                    }
                  }
                }
              }
            }

            return {
              ...sent,
              id: sent.id || `sent-${idx}-${Date.now()}`,
              words: resegmentedWords,
              translation: trans || undefined,
              englishTranslation: trans || undefined,
              notes: sent.notes || undefined,
              isMuted: Boolean(sent.isMuted),
              excludeFromQuiz: Boolean(sent.excludeFromQuiz || sent.exclude_from_quiz),
              isTagged,
              is_tagged: isTagged,
              audioStartTime: typeof audioStartTime === "number" ? audioStartTime : undefined,
            };
          })
        : [];

      sanitizedDoc = {
        ...parsed.currentDocument,
        mp3Url: resolvedMp3,
        sourceUrl: resolvedSourceUrl,
        sentences: sanitizedSentences,
      };

      try {
        localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(sanitizedDoc));
        localStorage.setItem("mandarin_sentences", JSON.stringify(sanitizedSentences));
      } catch (e) {
        console.error("Failed to store sanitized doc in localStorage", e);
      }
    }

    const docTimestamps = (sanitizedDoc?.sentences || [])
      .filter((s: any) => typeof s.audioStartTime === "number")
      .map((s: any, sIdx: number) => ({
        sentenceId: s.id,
        sentenceIndex: sIdx,
        text: s.text,
        audioStartTime: s.audioStartTime,
        formattedTime: formatSecondsToMmSsDec(s.audioStartTime),
      }));

    const docTimeMap = (sanitizedDoc?.sentences || []).reduce(
      (acc: Record<string, number>, s: any, sIdx: number) => {
        if (typeof s.audioStartTime === "number") {
          acc[s.id] = s.audioStartTime;
          acc[String(sIdx)] = s.audioStartTime;
        }
        return acc;
      },
      {}
    );

    // 3. Restore Chapter Modifications (Active Changes) & Permanent Change Logs
    if (Array.isArray(parsed.chapterModifications)) {
      setChapterModifications(parsed.chapterModifications);
    }
    if (Array.isArray(parsed.permanentChapterLogs)) {
      setPermanentChapterChangeLogs(parsed.permanentChapterLogs);
    }

    // Verify key fields or provide fallbacks
    const sanitizedData: AppSyncData = {
      version: parsed.version || 2,
      exportedAt: parsed.exportedAt || new Date().toISOString(),
      savedWords: sanitizedSavedWords,
      starredSentenceIds: Array.isArray(parsed.starredSentenceIds)
        ? parsed.starredSentenceIds
        : [],
      starredSentences: Array.isArray(parsed.starredSentences)
        ? parsed.starredSentences.map((s: any) => ({
            ...s,
            isMuted: Boolean(s.isMuted),
            excludeFromQuiz: Boolean(s.excludeFromQuiz || s.exclude_from_quiz),
            isTagged: Boolean(s.isTagged || s.is_tagged),
            is_tagged: Boolean(s.isTagged || s.is_tagged),
          }))
        : undefined,
      taggedSentenceIds: Array.isArray(parsed.taggedSentenceIds)
        ? parsed.taggedSentenceIds
        : undefined,
      lastPlayedIndex:
        typeof parsed.lastPlayedIndex === "number" ? parsed.lastPlayedIndex : 0,
      currentDocument: sanitizedDoc,
      audioSettings: parsed.audioSettings,
      translationCache: translationMap,
      customCompoundWords: Array.from(new Set(restoredCompounds)),
      customCompoundEntries: restoredCompoundEntries,
      quizExcludedWords: Array.from(getQuizExcludedCompoundWordsSet(restoredCompoundEntries)),
      excludedCompoundWords: Array.from(getQuizExcludedCompoundWordsSet(restoredCompoundEntries)),
      ruleBasedOverrides: restoredRuleBasedOverrides,
      quizExcludedSingleCharRules: Array.from(
        getQuizExcludedSingleCharRuleOverridesSet(restoredRuleBasedOverrides)
      ),
      dictionaryOverrides: keepExistingCompounds
        ? getDictionaryOverrides()
        : parsed.dictionaryOverrides || {},
      wordBoundaryMetadata: parsed.wordBoundaryMetadata,
      audioSync: parsed.audioSync || (resolvedMp3 || docTimestamps.length > 0 ? { mp3Url: resolvedMp3, timestamps: docTimestamps } : undefined),
      audioStartTimeMap: parsed.audioStartTimeMap || docTimeMap,
      mp3Url: resolvedMp3,
      sourceUrl: resolvedSourceUrl,
      chapterModifications: Array.isArray(parsed.chapterModifications)
        ? parsed.chapterModifications
        : undefined,
      permanentChapterLogs: Array.isArray(parsed.permanentChapterLogs)
        ? parsed.permanentChapterLogs
        : undefined,
    };

    onImportData(sanitizedData, { compoundAction });
    const totalCompounds = restoredCompoundEntries.length;
    const activeCompounds = restoredCompoundEntries.filter(
      (e) => e.isEnabled !== false && e.enabled !== false
    ).length;
    const disabledCompounds = totalCompounds - activeCompounds;
    const overrideCount = keepExistingCompounds
      ? Object.keys(getDictionaryOverrides()).length
      : Object.keys(parsed.dictionaryOverrides || {}).length;
    let extraSyncDetails = "";
    if (totalCompounds > 0 || overrideCount > 0) {
      const compoundDetailStr =
        disabledCompounds > 0
          ? `${totalCompounds} custom compound entries (${activeCompounds} active, ${disabledCompounds} disabled)`
          : `${totalCompounds} custom compound words`;
      const actionLabel = keepExistingCompounds
        ? "Kept existing custom dictionary"
        : "Replaced custom dictionary";
      extraSyncDetails = ` ${actionLabel} with ${compoundDetailStr}, ${overrideCount} dictionary overrides, and word boundary metadata.`;
    }

    const restoredTimestampCount = (sanitizedDoc?.sentences || []).filter(
      (s) => typeof s.audioStartTime === "number"
    ).length;
    const restoredAudioDetails = resolvedMp3
      ? `, Audio Synchronize file (${resolvedMp3}) with ${restoredTimestampCount} timestamps`
      : restoredTimestampCount > 0
      ? `, ${restoredTimestampCount} audio timestamps`
      : "";

    logHistoryEvent({
      type: "restore",
      actionName: sourceInfo?.actionName || "Database Wipe & JSON Restore",
      fileName: sourceInfo?.fileName || "JSON Backup Payload",
      details: `Wiped previous database and restored ${sanitizedData.savedWords.length} saved words, ${sanitizedData.currentDocument?.sentences?.length || 0} sentences, ${sanitizedData.starredSentenceIds.length} starred items${restoredAudioDetails} (${keepExistingCompounds ? "kept existing custom compound dictionary" : "replaced custom compound dictionary with backup data"})`,
    });

    const statusActionBadge = keepExistingCompounds
      ? "Kept existing custom dictionary"
      : "Replaced custom dictionary";
    setImportStatus({
      type: "success",
      message: `Database wiped & restore successful! Restored ${sanitizedData.savedWords.length} saved words (with English translations), ${sanitizedData.starredSentenceIds.length} starred sentences, sentence notes, Audio Synchronize file & timestamps, and document progress (${statusActionBadge}).${extraSyncDetails}`,
    });
    setRawJsonInput("");
  };

  // Confirm restore with selected compoundAction
  const handleConfirmRestore = (
    pending: PendingRestoreData,
    compoundAction: "keep" | "replace"
  ) => {
    setPendingRestore(null);
    try {
      if (isAudioSyncPayload(pending.parsed)) {
        processAudioSyncImport(pending.parsed, pending.sourceInfo);
        return;
      }
      processImportObject(pending.parsed, pending.sourceInfo, compoundAction);
    } catch (err: any) {
      setImportStatus({
        type: "error",
        message: `Restore failed: ${err?.message || "Unknown error"}`,
      });
    }
  };

  // Import from Audio Synchronize File upload (Audio-Master.json)
  const handleAudioSyncFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        let text = (event.target?.result as string) || "";
        text = text.replace(/^\uFEFF/, "").trim();
        if (!text) {
          throw new Error("Selected Audio Synchronize file is empty.");
        }
        const parsed = JSON.parse(text);
        processAudioSyncImport(parsed, {
          fileName: file.name,
          actionName: "Audio Synchronize File Import",
        });
      } catch (err: any) {
        setImportStatus({
          type: "error",
          message: `Failed to read Audio Synchronize file: ${err?.message || "Invalid JSON"}`,
        });
      }
    };
    reader.onerror = () => {
      setImportStatus({
        type: "error",
        message: "Error reading selected Audio Synchronize file.",
      });
    };
    reader.readAsText(file, "UTF-8");
    if (e.target) {
      e.target.value = "";
    }
  };

  // Import from File upload
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        let text = (event.target?.result as string) || "";
        text = text.replace(/^\uFEFF/, "").trim();
        if (!text) {
          throw new Error("Selected backup file is empty.");
        }
        const parsed = JSON.parse(text);

        // If user loaded an Audio Synchronize JSON, route directly without compound prompt
        if (isAudioSyncPayload(parsed)) {
          processAudioSyncImport(parsed, {
            fileName: file.name,
            actionName: "Audio Synchronize File Restore",
          });
          return;
        }

        // Count compound entries in parsed backup
        let backupCompoundCount = 0;
        if (Array.isArray(parsed.customCompoundEntries)) {
          backupCompoundCount = parsed.customCompoundEntries.length;
        } else if (Array.isArray(parsed.customCompoundWords)) {
          backupCompoundCount = parsed.customCompoundWords.length;
        } else if (Array.isArray(parsed.wordBoundaryMetadata?.customCompoundList)) {
          backupCompoundCount = parsed.wordBoundaryMetadata.customCompoundList.length;
        } else if (Array.isArray(parsed)) {
          backupCompoundCount = parsed.length;
        }

        // Intercept with prompt asking user whether to Keep or Replace compound dictionary
        const hasExistingCompounds = (existingCompoundCount ?? 0) > 0;
        if (hasExistingCompounds && backupCompoundCount > 0 && isAutoBypassEnabled) {
          const currentCount =
            typeof existingCompoundCount === "number"
              ? existingCompoundCount
              : getCustomCompoundEntries().length;
          const chosenAction =
            currentCount >= backupCompoundCount ? "keep" : "replace";
          handleConfirmRestore(
            {
              parsed,
              sourceInfo: {
                fileName: file.name,
                actionName: "JSON Backup File Restore",
              },
              backupCompoundCount,
            },
            chosenAction
          );
          return;
        }

        setPendingRestore({
          parsed,
          sourceInfo: {
            fileName: file.name,
            actionName: "JSON Backup File Restore",
          },
          backupCompoundCount,
        });
      } catch (err: any) {
        setImportStatus({
          type: "error",
          message: `Failed to read backup file: ${err?.message || "Invalid JSON"}`,
        });
      }
    };
    reader.onerror = () => {
      setImportStatus({
        type: "error",
        message: "Error reading selected file.",
      });
    };
    reader.readAsText(file, "UTF-8");
    // reset file input
    if (e.target) {
      e.target.value = "";
    }
  };

  // Import from Raw Text / Paste
  const handlePasteImport = () => {
    if (!rawJsonInput.trim()) {
      setImportStatus({
        type: "error",
        message: "Please paste your sync data first.",
      });
      return;
    }
    try {
      const parsed = JSON.parse(rawJsonInput.trim());

      // If pasted JSON is Audio Synchronize data, route directly
      if (isAudioSyncPayload(parsed)) {
        processAudioSyncImport(parsed, {
          fileName: "Pasted Audio Synchronize Code",
          actionName: "Raw Audio Sync Restore",
        });
        return;
      }

      let backupCompoundCount = 0;
      if (Array.isArray(parsed.customCompoundEntries)) {
        backupCompoundCount = parsed.customCompoundEntries.length;
      } else if (Array.isArray(parsed.customCompoundWords)) {
        backupCompoundCount = parsed.customCompoundWords.length;
      } else if (Array.isArray(parsed.wordBoundaryMetadata?.customCompoundList)) {
        backupCompoundCount = parsed.wordBoundaryMetadata.customCompoundList.length;
      } else if (Array.isArray(parsed)) {
        backupCompoundCount = parsed.length;
      }

      const hasExistingCompounds = (existingCompoundCount ?? 0) > 0;
      if (hasExistingCompounds && backupCompoundCount > 0 && isAutoBypassEnabled) {
        const currentCount =
          typeof existingCompoundCount === "number"
            ? existingCompoundCount
            : getCustomCompoundEntries().length;
        const chosenAction =
          currentCount >= backupCompoundCount ? "keep" : "replace";
        handleConfirmRestore(
          {
            parsed,
            sourceInfo: {
              fileName: "Pasted JSON Sync Code",
              actionName: "Raw JSON Text Restore",
            },
            backupCompoundCount,
          },
          chosenAction
        );
        return;
      }

      setPendingRestore({
        parsed,
        sourceInfo: {
          fileName: "Pasted JSON Sync Code",
          actionName: "Raw JSON Text Restore",
        },
        backupCompoundCount,
      });
    } catch (err: any) {
      setImportStatus({
        type: "error",
        message: `Failed to parse pasted data: ${err?.message || "Invalid JSON syntax"}`,
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex flex-col justify-end sm:justify-center items-center p-0 sm:p-4 overflow-hidden safe-area-modal-padding"
      style={{
        paddingTop: "max(0px, env(safe-area-inset-top, 0px))",
        paddingBottom: "max(0px, env(safe-area-inset-bottom, 0px))",
      }}
    >
      <div className="bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl border-t sm:border border-slate-200 dark:border-slate-800 shadow-2xl w-full sm:max-w-xl max-h-[92dvh] sm:max-h-[85vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Mobile Pull Handle */}
        <div className="w-10 h-1 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto my-2 sm:hidden shrink-0" />

        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3 sm:py-4 border-b border-slate-200 dark:border-slate-800 shrink-0 gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-indigo-100 text-indigo-600 dark:bg-indigo-950/80 dark:text-indigo-400 shrink-0">
              <ArrowRightLeft className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
                Sync, Import & Export
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                Backup, restore, and transfer your Mandarin learning data
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer shrink-0 min-w-[40px] min-h-[40px] flex items-center justify-center"
            title="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body (Single-Column Responsive Scrollable Content) */}
        <div className="flex-1 min-h-0 w-full overflow-y-auto overflow-x-hidden p-4 sm:p-6 space-y-5 sm:space-y-6 overscroll-contain">
          {/* Status Message Notification */}
          {importStatus.type !== "idle" && (
            <div
              className={`p-3.5 rounded-xl border flex items-start gap-2.5 text-xs min-w-0 ${
                importStatus.type === "success"
                  ? "bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/50 dark:border-emerald-800/80 dark:text-emerald-300"
                  : "bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/50 dark:border-rose-800/80 dark:text-rose-300"
              }`}
            >
              {importStatus.type === "success" ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              )}
              <p className="leading-relaxed font-medium break-words min-w-0">{importStatus.message}</p>
            </div>
          )}

          {/* Export Section */}
          <div className="space-y-3 w-full min-w-0">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5 min-w-0 truncate">
                <Download className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                <span className="truncate">Step 1: Export (Includes English Translations)</span>
              </h3>
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-sky-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/60 px-2 py-0.5 rounded-md border border-sky-200 dark:border-sky-800 shrink-0">
                <Languages className="w-3 h-3" />
                EN Included
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full">
              <button
                type="button"
                onClick={() => {
                  setBackupFileNameInput(getDefaultBackupName());
                  setShowFileNamePrompt(true);
                }}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white text-xs font-bold shadow-md shadow-indigo-600/20 transition-all hover:scale-[1.02] cursor-pointer min-h-[44px]"
                title="Download full backup with English translations"
              >
                <FileJson className="w-4 h-4 shrink-0" />
                <span>Full Backup (.json)</span>
              </button>

              <button
                type="button"
                onClick={handleCopyJson}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold shadow-xs transition-all hover:scale-[1.02] cursor-pointer min-h-[44px]"
                title="Copy sync payload with English translations"
              >
                {copied ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span className="text-emerald-600 dark:text-emerald-400">Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 text-slate-500 shrink-0" />
                    <span>Copy Sync Code</span>
                  </>
                )}
              </button>
            </div>

            {/* Additional Master Archive, Bilingual & Audio Sync Export Formats */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 w-full">
              <button
                type="button"
                id="btn-export-master-files-zip"
                data-testid="btn-export-master-files-zip"
                disabled={isExportingMasterZip}
                onClick={handleDownloadMasterFilesZip}
                className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-all cursor-pointer disabled:opacity-60 min-h-[44px]"
                title="Download Master-Files.zip containing Compound Dictionary, Rule-Based Overrides, and Cloud Lesson Import (.json)"
              >
                <FileArchive className="w-4 h-4 text-sky-500 shrink-0" />
                <span>{isExportingMasterZip ? "Packaging ZIP..." : "Master Files (.zip)"}</span>
              </button>

              {currentDocument && currentDocument.sentences && currentDocument.sentences.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={handleDownloadBilingualExcel}
                    className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-all cursor-pointer min-h-[44px]"
                    title="Export sentences with Pinyin & English translations as Excel spreadsheet (.xlsx)"
                  >
                    <Table className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span>Sentences EXCEL (.xlsx)</span>
                  </button>

                  <button
                    type="button"
                    id="btn-export-audio-sync"
                    onClick={handleExportAudioSync}
                    className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-indigo-50/80 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 text-xs font-semibold transition-all cursor-pointer min-h-[44px]"
                    title="Export Audio Synchronize file (Audio-Master.json) with MP3 file and sentence timestamps"
                  >
                    <Music className="w-4 h-4 text-indigo-500 shrink-0" />
                    <span className="truncate">Audio Sync (.json)</span>
                  </button>
                </>
              )}

              {savedWords && savedWords.length > 0 && (
                <button
                  type="button"
                  onClick={handleDownloadVocabCsv}
                  className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/60 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs font-semibold transition-all cursor-pointer min-h-[44px]"
                  title="Export saved vocabulary with Pinyin & English translations as CSV spreadsheet"
                >
                  <Bookmark className="w-4 h-4 text-amber-500 shrink-0" />
                  <span className="truncate">Saved Vocab CSV ({savedWords.length})</span>
                </button>
              )}
            </div>

            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Exports <strong>{savedWords.length}</strong> saved vocabulary words (with English definitions), <strong>{starredSentenceIds.length}</strong> starred sentences, sentence notes, document progress, custom compound words, dictionary overrides, word boundary metadata, and Audio Synchronize file & timestamps for complete lockstep synchronization.
            </p>
          </div>

          {/* Audio & Voice Backup Preferences (Single-Column Fluid Scaling, Cleanly Truncated) */}
          <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80 space-y-3.5 w-full min-w-0">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5 min-w-0 truncate">
                <Volume2 className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                <span className="truncate">Voice & Playback Backup Settings</span>
              </h3>
              <button
                type="button"
                onClick={handleTestVoice}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 px-2.5 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800 transition-colors cursor-pointer shrink-0 min-h-[32px]"
                title="Test TTS Voice"
              >
                {isPlayingTest ? (
                  <>
                    <Square className="w-3 h-3 fill-indigo-600 dark:fill-indigo-400" />
                    <span>Stop</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3 h-3 fill-indigo-600 dark:fill-indigo-400" />
                    <span>Test Voice</span>
                  </>
                )}
              </button>
            </div>

            {/* Voice Picker Control (Scales Fluidly, Cleanly Truncates Long Voice Names) */}
            <div className="space-y-1.5 w-full min-w-0">
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 flex items-center justify-between">
                <span>Mandarin TTS Voice Picker</span>
                {mandarinVoices.length > 0 && (
                  <span className="text-[10px] text-slate-400 dark:text-slate-500">
                    {mandarinVoices.length} voices available
                  </span>
                )}
              </label>
              <div className="relative w-full min-w-0">
                <select
                  value={localSettings.voiceName || ""}
                  onChange={(e) => handleVoiceChange(e.target.value)}
                  className="w-full text-xs font-semibold py-2.5 px-3 rounded-xl border appearance-none truncate bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer pr-8"
                >
                  <option value="">✨ Auto-Select Best System Voice</option>
                  {mandarinVoices.map((voice) => {
                    const gender = detectVoiceGender(voice);
                    return (
                      <option key={voice.name} value={voice.name}>
                        {cleanVoiceOptionLabel(voice, gender, 32)}
                      </option>
                    );
                  })}
                </select>
                <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-slate-400 text-xs">
                  ▼
                </div>
              </div>

              {/* Cleanly Truncated Active Voice Display */}
              {localSettings.voiceName && (
                <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 min-w-0 pt-0.5">
                  <span className="shrink-0">Configured Voice:</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200 truncate min-w-0" title={localSettings.voiceName}>
                    {localSettings.voiceName}
                  </span>
                </div>
              )}
            </div>

            {/* Fluid Slider Controls (Scale Fluidly Across Mobile Widths) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full min-w-0 pt-1">
              {/* Playback Speed Slider */}
              <div className="space-y-1.5 w-full min-w-0">
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  <span className="flex items-center gap-1">
                    <Sliders className="w-3 h-3 text-indigo-500" />
                    Speech Rate
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 font-mono text-[11px]">
                    {(localSettings.rate || 1.0).toFixed(2)}x
                  </span>
                </div>
                <input
                  type="range"
                  min="0.5"
                  max="1.5"
                  step="0.05"
                  value={localSettings.rate || 1.0}
                  onChange={(e) => handleRateChange(parseFloat(e.target.value))}
                  className="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600 dark:accent-indigo-400 touch-none"
                />
                <div className="flex justify-between text-[10px] text-slate-400 dark:text-slate-500 font-mono">
                  <span>0.5x Slow</span>
                  <span>1.0x Normal</span>
                  <span>1.5x Fast</span>
                </div>
              </div>

              {/* Sentence Pause Slider */}
              <div className="space-y-1.5 w-full min-w-0">
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  <span>Pause Duration</span>
                  <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 font-mono text-[11px]">
                    {localSettings.sentencePauseDuration !== undefined ? localSettings.sentencePauseDuration : 2}s
                  </span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="5"
                  step="0.5"
                  value={localSettings.sentencePauseDuration !== undefined ? localSettings.sentencePauseDuration : 2}
                  onChange={(e) => handlePauseChange(parseFloat(e.target.value))}
                  className="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600 dark:accent-indigo-400 touch-none"
                />
                <div className="flex justify-between text-[10px] text-slate-400 dark:text-slate-500 font-mono">
                  <span>0s Instant</span>
                  <span>2s Default</span>
                  <span>5s Extended</span>
                </div>
              </div>
            </div>
          </div>

          {/* Import Section */}
          <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-3 w-full min-w-0">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5 min-w-0 truncate">
                <Upload className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span className="truncate">Step 2: Import Backup & Audio Sync</span>
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                Restore full learning data (sentences, vocabulary, compounds, Audio Synchronize file & timestamps) from backup, or load an Audio Synchronize file (Audio-Master.json) directly.
              </p>
            </div>

            {/* Hidden file inputs */}
            <input
              type="file"
              ref={fileInputRef}
              accept=".json"
              onChange={handleFileChange}
              className="hidden"
            />
            <input
              type="file"
              ref={audioSyncFileInputRef}
              accept=".json"
              onChange={handleAudioSyncFileChange}
              className="hidden"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full">
              <button
                type="button"
                id="btn-load-backup-file"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white text-xs font-bold shadow-md shadow-emerald-600/20 transition-all hover:scale-[1.02] cursor-pointer min-h-[44px]"
                title="Load full backup file (.json) including Audio Synchronize file & timestamps"
              >
                <Upload className="w-4 h-4 shrink-0" />
                <span>Load Backup File (.json)</span>
              </button>

              <button
                type="button"
                id="btn-load-audio-sync-file"
                onClick={() => audioSyncFileInputRef.current?.click()}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 text-xs font-bold shadow-xs transition-all hover:scale-[1.02] cursor-pointer min-h-[44px]"
                title="Import Audio Synchronize file (Audio-Master.json) to apply MP3 audio file & sentence timestamps"
              >
                <Music className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span>Load Audio Sync (.json)</span>
              </button>
            </div>

            <button
              type="button"
              id="btn-toggle-raw-code-paste"
              onClick={() => setShowRawInput(!showRawInput)}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold shadow-xs transition-all cursor-pointer min-h-[40px]"
            >
              <RefreshCw className="w-4 h-4 text-slate-500 shrink-0" />
              <span>{showRawInput ? "Hide Code Paste" : "Paste Sync Code / Audio Sync JSON"}</span>
            </button>

            {/* Collapsible raw json paste area */}
            {showRawInput && (
              <div className="space-y-2 pt-2 animate-in fade-in slide-in-from-top-2 duration-200 w-full min-w-0">
                <textarea
                  value={rawJsonInput}
                  onChange={(e) => setRawJsonInput(e.target.value)}
                  placeholder='Paste the copied JSON sync code or Audio Synchronize JSON here (e.g. {"version": 2, ...} or {"type": "audio-synchronize", ...})'
                  rows={4}
                  className="w-full text-xs p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono text-slate-800 dark:text-slate-200 placeholder:text-slate-400 min-w-0"
                />
                <button
                  type="button"
                  onClick={handlePasteImport}
                  disabled={!rawJsonInput.trim()}
                  className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold shadow-sm transition-all cursor-pointer min-h-[44px]"
                >
                  Apply Pasted Data (With English Translations & Audio Sync)
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Footer with Mobile Safe Area Inset Support */}
        <div
          className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/95 dark:bg-slate-900/95 backdrop-blur-xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shrink-0 safe-area-bottom-padding"
          style={{
            paddingBottom: "max(1rem, calc(1rem + env(safe-area-inset-bottom, 0px)))",
          }}
        >
          <span className="text-[11px] text-slate-500 dark:text-slate-400 text-center sm:text-left">
            Data is stored safely in your browser
          </span>
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto px-5 py-3 sm:py-2.5 rounded-xl bg-slate-900 dark:bg-white hover:bg-slate-800 dark:hover:bg-slate-100 text-white dark:text-slate-900 text-sm sm:text-xs font-bold shadow-md transition-all active:scale-[0.98] cursor-pointer min-h-[44px] flex items-center justify-center gap-2"
          >
            <Check className="w-4 h-4" />
            <span>Done</span>
          </button>
        </div>
      </div>

      {/* Custom File Name Dialog for JSON Backup (Single-Column Responsive with Safe-Area Support) */}
      {showFileNamePrompt && (
        <div
          className="fixed inset-0 z-60 bg-slate-900/60 backdrop-blur-xs flex flex-col justify-end sm:justify-center items-center p-0 sm:p-4 overflow-hidden safe-area-modal-padding animate-in fade-in"
          style={{
            paddingTop: "max(0px, env(safe-area-inset-top, 0px))",
            paddingBottom: "max(0px, env(safe-area-inset-bottom, 0px))",
          }}
        >
          <div className="bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl p-5 sm:p-6 max-w-md w-full border-t sm:border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4 max-h-[90dvh] overflow-y-auto flex flex-col">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-indigo-100 dark:bg-indigo-950/80 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                  <FileJson className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                    Save Full Backup (.json)
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    Customize backup file name before downloading
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowFileNamePrompt(false)}
                className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer shrink-0 min-w-[36px] min-h-[36px] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleDownloadBackup(backupFileNameInput);
              }}
              className="space-y-3.5 w-full min-w-0"
            >
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  File Name
                </label>
                <div className="flex items-center rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus-within:ring-2 focus-within:ring-indigo-500 overflow-hidden">
                  <input
                    id="input-backup-file-name"
                    type="text"
                    autoFocus
                    value={backupFileNameInput}
                    onChange={(e) => setBackupFileNameInput(e.target.value)}
                    placeholder="e.g. Base44 XXYY"
                    className="flex-1 px-3 py-2.5 text-xs text-slate-900 dark:text-slate-100 bg-transparent focus:outline-none font-mono min-w-0"
                  />
                  <span className="px-3 py-2.5 text-xs font-bold text-slate-400 dark:text-slate-500 bg-slate-100 dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 select-none shrink-0">
                    .json
                  </span>
                </div>
              </div>

              {/* Quick Reset to Default Button & Sanitized Preview */}
              <div className="space-y-1.5 w-full min-w-0">
                <div className="flex items-center justify-between text-[11px] gap-2">
                  <span className="text-slate-500 dark:text-slate-400 truncate">Preview saved file:</span>
                  <button
                    type="button"
                    onClick={() => setBackupFileNameInput(getDefaultBackupName())}
                    className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 hover:underline font-medium cursor-pointer shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset to Default
                  </button>
                </div>
                <div className="px-3 py-2 rounded-lg bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-900/60 font-mono text-xs text-indigo-800 dark:text-indigo-300 break-all flex items-center gap-1.5 min-w-0">
                  <FileJson className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                  <span className="font-semibold truncate">{sanitizeFileName(backupFileNameInput)}</span>
                </div>
                <p className="text-[10px] text-slate-400 dark:text-slate-500 leading-tight">
                  Illegal characters (<code className="font-mono text-[10px]">/\:*?&quot;&lt;&gt;|</code>) are automatically sanitized.
                </p>
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowFileNamePrompt(false)}
                  className="flex-1 py-3 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all cursor-pointer min-h-[44px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-all shadow-md shadow-indigo-600/20 active:scale-95 flex items-center justify-center gap-1.5 cursor-pointer min-h-[44px]"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>Download Backup</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Custom Compound Dictionary Backup Restore Intercept Option Modal Prompt (Single-Column Responsive with Safe-Area Support) */}
      {pendingRestore && (
        <div
          id="modal-confirm-compound-dict-backup"
          data-testid="modal-confirm-compound-dict-backup"
          className="fixed inset-0 z-60 bg-slate-950/80 backdrop-blur-xs flex flex-col justify-end sm:justify-center items-center p-0 sm:p-4 overflow-hidden safe-area-modal-padding animate-in fade-in duration-150"
          style={{
            paddingTop: "max(0px, env(safe-area-inset-top, 0px))",
            paddingBottom: "max(0px, env(safe-area-inset-bottom, 0px))",
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setPendingRestore(null);
              if (fileInputRef.current) fileInputRef.current.value = "";
            }
          }}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 max-w-lg w-full border-t sm:border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4 max-h-[90dvh] overflow-y-auto flex flex-col animate-in zoom-in-95 duration-150"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-compound-dict-backup-title"
          >
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-2xl bg-indigo-100 dark:bg-indigo-950/80 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                <BookOpen className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <h3
                  id="confirm-compound-dict-backup-title"
                  className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate"
                >
                  Custom Compound Word Dictionary
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed break-words">
                  When restoring the backup{" "}
                  <span className="font-bold text-slate-900 dark:text-white">
                    "{pendingRestore.sourceInfo.fileName}"
                  </span>
                  , choose whether to keep your existing Custom Compound Word Dictionary or replace it with the loaded backup data:
                </p>
              </div>
            </div>

            {/* Option Cards */}
            <div className="space-y-2.5 pt-1 w-full min-w-0">
              {/* Option 1: Keep existing */}
              <button
                id="btn-keep-compound-dict-backup"
                data-testid="btn-keep-compound-dict-backup"
                type="button"
                onClick={() => handleConfirmRestore(pendingRestore, "keep")}
                className="w-full text-left p-3.5 rounded-2xl border border-indigo-200 dark:border-indigo-800/80 bg-indigo-50/50 dark:bg-indigo-950/30 hover:bg-indigo-100/70 dark:hover:bg-indigo-900/40 hover:border-indigo-300 dark:hover:border-indigo-700 transition-all cursor-pointer group flex items-start gap-3 active:scale-[0.99] min-h-[44px]"
              >
                <div className="w-8 h-8 rounded-xl bg-indigo-100 dark:bg-indigo-900/60 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0 mt-0.5 group-hover:scale-105 transition-transform">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                      Keep Existing Dictionary
                    </span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 shrink-0">
                      {typeof existingCompoundCount === "number"
                        ? existingCompoundCount
                        : getCustomCompoundEntries().length}{" "}
                      {(typeof existingCompoundCount === "number"
                        ? existingCompoundCount
                        : getCustomCompoundEntries().length) === 1
                        ? "entry"
                        : "entries"}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                    Retain all your existing custom compound words, pinyin overrides, and word boundary rules. The loaded backup sentences will be segmented using your existing dictionary.
                  </p>
                </div>
              </button>

              {/* Option 2: Replace with backup */}
              <button
                id="btn-replace-compound-dict-backup"
                data-testid="btn-replace-compound-dict-backup"
                type="button"
                onClick={() => handleConfirmRestore(pendingRestore, "replace")}
                className="w-full text-left p-3.5 rounded-2xl border border-amber-200 dark:border-amber-800/80 bg-amber-50/50 dark:bg-amber-950/30 hover:bg-amber-100/70 dark:hover:bg-amber-900/40 hover:border-amber-300 dark:hover:border-amber-700 transition-all cursor-pointer group flex items-start gap-3 active:scale-[0.99] min-h-[44px]"
              >
                <div className="w-8 h-8 rounded-xl bg-amber-100 dark:bg-amber-900/60 text-amber-600 dark:text-amber-300 flex items-center justify-center shrink-0 mt-0.5 group-hover:scale-105 transition-transform">
                  <RefreshCw className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                      Replace with Backup Dictionary
                    </span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300 shrink-0">
                      {pendingRestore.backupCompoundCount} backup{" "}
                      {pendingRestore.backupCompoundCount === 1 ? "entry" : "entries"}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                    Overwrite your custom compound dictionary with the definitions, pronunciations, and compound words stored in this backup file.
                  </p>
                </div>
              </button>
            </div>

            {/* Cancel Button */}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                id="btn-cancel-compound-backup"
                data-testid="btn-cancel-compound-backup"
                type="button"
                onClick={() => {
                  setPendingRestore(null);
                  if (fileInputRef.current) fileInputRef.current.value = "";
                }}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer min-h-[44px]"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
