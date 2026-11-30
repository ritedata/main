import React, { useState, useRef, useEffect } from "react";
import {
  Upload,
  FileText,
  FileSpreadsheet,
  X,
  Check,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Trash2,
  Type,
  Replace,
  FilePlus,
  Sparkles,
  Volume2,
  Play,
  RotateCcw,
  Sliders,
  Table,
  Layers,
  ArrowRight,
  ChevronDown,
  Info,
  ShieldCheck,
  BookOpen,
} from "lucide-react";
import { AudioSettings, Sentence, CustomCompoundEntry } from "../types";
import { ttsEngine, detectVoiceGender } from "../utils/speechSynthesis";
import { parseExcelWorkbook, ExcelParseResult } from "../utils/excelParser";
import { getCustomCompoundEntries } from "../utils/mandarinDictionary";

interface TxtUploaderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onTextLoaded: (
    title: string,
    content: string,
    filename?: string,
    mode?: "overwrite" | "append",
    clearCompoundDict?: boolean,
    preParsedSentences?: Sentence[],
    importedCompounds?: CustomCompoundEntry[]
  ) => void;
  existingSentenceCount?: number;
  existingCompoundCount?: number;
  audioSettings?: AudioSettings;
  onUpdateAudioSettings?: (settings: AudioSettings) => void;
}

// Clean and cleanly truncate voice names for mobile display without breaking engine lookup values
const cleanVoiceOptionLabel = (
  voice: SpeechSynthesisVoice,
  gender: string,
  maxNameLen = 30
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

export const TxtUploaderModal: React.FC<TxtUploaderModalProps> = ({
  isOpen,
  onClose,
  onTextLoaded,
  existingSentenceCount = 0,
  existingCompoundCount,
  audioSettings,
  onUpdateAudioSettings,
}) => {
  const [activeTab, setActiveTab] = useState<"file" | "paste">("file");
  const [loadMode, setLoadMode] = useState<"overwrite" | "append">("overwrite");
  const [pastedText, setPastedText] = useState("");
  const [pastedTitle, setPastedTitle] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showOverwriteConfirm, setShowOverwriteConfirm] = useState(false);
  const [clearCompoundDictionary, setClearCompoundDictionary] = useState(false);
  const [pendingData, setPendingData] = useState<{
    title: string;
    content: string;
    filename?: string;
    preParsedSentences?: Sentence[];
    incomingCompounds?: CustomCompoundEntry[];
  } | null>(null);

  // Compound Dictionary conflict warning modal state
  const [showCompoundConflictModal, setShowCompoundConflictModal] = useState(false);
  const [pendingConflictData, setPendingConflictData] = useState<{
    title: string;
    content: string;
    filename?: string;
    preParsedSentences?: Sentence[];
    incomingCompounds?: CustomCompoundEntry[];
    mode: "overwrite" | "append";
    existingCount: number;
    incomingCount: number;
  } | null>(null);

  // Excel Spreadsheet parsed preview state
  const [excelPreview, setExcelPreview] = useState<ExcelParseResult | null>(null);
  const [rawExcelBuffer, setRawExcelBuffer] = useState<ArrayBuffer | null>(null);
  const [selectedSheetName, setSelectedSheetName] = useState<string>("");

  // Local audio settings fallback if not provided via props
  const [localSettings, setLocalSettings] = useState<AudioSettings>(() => {
    if (audioSettings) return audioSettings;
    try {
      const stored = localStorage.getItem("mandarin_audio_settings");
      if (stored) {
        return JSON.parse(stored);
      }
    } catch {}
    return {
      voiceName: "",
      mandarinGender: "auto",
      englishVoiceName: "",
      englishGender: "auto",
      rate: 0.5,
      pitch: 1.0,
      preservePitch: true,
      volume: 1.0,
      pinyinDisplay: "below",
      pinyinFontSize: "base",
      compactSentenceFontSize: "base",
      toneColoring: false,
      autoAdvance: true,
      sentencePauseDuration: 2,
      sentenceLoopCount: 1,
      recordingLanguage: "zh-CN",
    };
  });

  const isAutoBypassEnabled = Boolean(
    audioSettings !== undefined
      ? audioSettings.autoBypassCompoundConflict !== false
      : (localSettings?.autoBypassCompoundConflict !== false)
  );

  const [mandarinVoices, setMandarinVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [isPlayingTestZh, setIsPlayingTestZh] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (audioSettings) {
      setLocalSettings(audioSettings);
    }
  }, [audioSettings]);

  useEffect(() => {
    if (!isOpen) {
      ttsEngine.stop();
      setIsPlayingTestZh(false);
      setExcelPreview(null);
      setRawExcelBuffer(null);
      setError(null);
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

  if (!isOpen) return null;

  const currentSettings = audioSettings || localSettings;

  const handleVoiceChange = (voiceName: string) => {
    const updated: AudioSettings = { ...currentSettings, voiceName };
    if (onUpdateAudioSettings) {
      onUpdateAudioSettings(updated);
    } else {
      setLocalSettings(updated);
    }
    try {
      localStorage.setItem("mandarin_audio_settings", JSON.stringify(updated));
    } catch {}
  };

  const handleRateChange = (rate: number) => {
    const updated: AudioSettings = { ...currentSettings, rate };
    if (onUpdateAudioSettings) {
      onUpdateAudioSettings(updated);
    } else {
      setLocalSettings(updated);
    }
    try {
      localStorage.setItem("mandarin_audio_settings", JSON.stringify(updated));
    } catch {}
  };

  const handleTestVoice = () => {
    if (isPlayingTestZh) {
      ttsEngine.stop();
      setIsPlayingTestZh(false);
      return;
    }
    ttsEngine.stop();
    setIsPlayingTestZh(true);
    ttsEngine.speak("你好！欢迎学习中文普通话。", {
      rate: currentSettings.rate,
      pitch: currentSettings.pitch,
      voiceName: currentSettings.voiceName,
      gender: currentSettings.mandarinGender,
      preservePitch: currentSettings.preservePitch ?? true,
      onEnd: () => setIsPlayingTestZh(false),
      onError: () => setIsPlayingTestZh(false),
    });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files[0]) {
      processFile(files[0]);
    }
    if (e.target) {
      e.target.value = "";
    }
  };

  const processFile = (file: File) => {
    setError(null);

    const isExcel = /\.(xlsx|xls)$/i.test(file.name);
    const isTextExtension = /\.(txt|text|md|csv)$/i.test(file.name);
    const isTextMime = !file.type || file.type.startsWith("text/") || file.type === "application/octet-stream";

    if (!isExcel && !isTextExtension && !isTextMime && file.size > 20 * 1024 * 1024) {
      setError("Please upload a valid Excel spreadsheet (.xlsx, .xls) or plain text (.txt) file.");
      return;
    }

    if (isExcel) {
      // Process Excel Spreadsheet via ArrayBuffer & parseExcelWorkbook
      const reader = new FileReader();
      reader.onload = (event) => {
        try {
          const buffer = event.target?.result as ArrayBuffer;
          if (!buffer || buffer.byteLength === 0) {
            setError("The uploaded spreadsheet file is empty.");
            return;
          }

          setRawExcelBuffer(buffer);
          const result = parseExcelWorkbook(buffer, file.name);

          if (!result.success) {
            setError(result.error || "Failed to validate Excel spreadsheet columns.");
            setExcelPreview(null);
            return;
          }

          setSelectedSheetName(result.currentSheet);
          setExcelPreview(result);
        } catch (err: any) {
          console.error("Excel parse exception:", err);
          setError(`Error reading Excel spreadsheet: ${err?.message || "Invalid file format"}`);
          setExcelPreview(null);
        }
      };

      reader.onerror = () => {
        setError("Failed to read the Excel file. Please check file permissions.");
        setExcelPreview(null);
      };

      reader.readAsArrayBuffer(file);
    } else {
      // Process Text / TXT file
      setExcelPreview(null);
      setRawExcelBuffer(null);

      const reader = new FileReader();
      reader.onload = (event) => {
        let content = (event.target?.result as string) || "";
        // Strip UTF-8 BOM if present
        content = content.replace(/^\uFEFF/, "").trim();

        if (!content) {
          setError("The uploaded file appears to be empty.");
          return;
        }

        const cleanTitle = file.name.replace(/\.[^/.]+$/, "");
        let incomingCompounds: CustomCompoundEntry[] | undefined;
        let preParsedSentences: Sentence[] | undefined;
        let effectiveContent = content;

        if (content.trim().startsWith("{") || content.trim().startsWith("[")) {
          try {
            const parsed = JSON.parse(content);
            if (Array.isArray(parsed.customCompoundEntries) && parsed.customCompoundEntries.length > 0) {
              incomingCompounds = parsed.customCompoundEntries;
            } else if (Array.isArray(parsed.customCompoundWords) && parsed.customCompoundWords.length > 0) {
              incomingCompounds = parsed.customCompoundWords.map((w: string, idx: number) => ({
                id: `json-compound-${idx}-${w}`,
                word: w,
                enabled: true,
                createdAt: Date.now(),
              }));
            }
            if (parsed.currentDocument?.sentences && Array.isArray(parsed.currentDocument.sentences)) {
              preParsedSentences = parsed.currentDocument.sentences;
              effectiveContent =
                parsed.currentDocument.rawText ||
                preParsedSentences.map((s: any) => s.text).join("\n");
            }
          } catch {}
        }

        checkCompoundConflictAndProceed(
          {
            title: cleanTitle,
            content: effectiveContent,
            filename: file.name,
            preParsedSentences,
            incomingCompounds,
          },
          loadMode
        );
      };

      reader.onerror = () => {
        setError("Failed to read the file. Please check file permissions.");
      };

      reader.readAsText(file, "UTF-8");
    }
  };

  // Switch sheet inside active workbook
  const handleSheetChange = (sheetName: string) => {
    if (!rawExcelBuffer || !excelPreview) return;
    setSelectedSheetName(sheetName);
    const result = parseExcelWorkbook(rawExcelBuffer, excelPreview.filename, sheetName);
    if (!result.success) {
      setError(result.error || `Worksheet "${sheetName}" contains invalid data.`);
    } else {
      setError(null);
      setExcelPreview(result);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const files = e.dataTransfer.files;
    if (files && files[0]) {
      processFile(files[0]);
    }
  };

  // Check compound conflict against existing dictionary and proceed or prompt
  const checkCompoundConflictAndProceed = (
    dataToCommit: {
      title: string;
      content: string;
      filename?: string;
      preParsedSentences?: Sentence[];
      incomingCompounds?: CustomCompoundEntry[];
    },
    mode: "overwrite" | "append"
  ) => {
    const incomingCompounds = dataToCommit.incomingCompounds || [];
    const currentExistingCount =
      typeof existingCompoundCount === "number"
        ? existingCompoundCount
        : getCustomCompoundEntries().length;
    const hasExisting = currentExistingCount > 0;
    const hasIncoming = incomingCompounds.length > 0;

    // Check if there is an explicit compound dictionary collision
    if (hasExisting && hasIncoming) {
      if (isAutoBypassEnabled) {
        // Automatically bypass conflict warning, always preserving the dictionary with the larger number of records
        const preserveExisting = currentExistingCount >= incomingCompounds.length;
        const compoundsToApply = preserveExisting ? undefined : incomingCompounds;
        if (mode === "overwrite") {
          setPendingData({
            ...dataToCommit,
            incomingCompounds: compoundsToApply,
          });
          setClearCompoundDictionary(false);
          setShowOverwriteConfirm(true);
        } else {
          onTextLoaded(
            dataToCommit.title,
            dataToCommit.content,
            dataToCommit.filename,
            "append",
            false,
            dataToCommit.preParsedSentences,
            compoundsToApply
          );
          onClose();
        }
        return;
      }

      // If auto-bypass is disabled, prompt user with interactive conflict warning modal
      setPendingConflictData({
        ...dataToCommit,
        mode,
        existingCount: currentExistingCount,
        incomingCount: incomingCompounds.length,
      });
      setShowCompoundConflictModal(true);
      return;
    }

    // No collision (e.g. only one exists or neither exists)
    if (mode === "overwrite") {
      setPendingData({
        ...dataToCommit,
        incomingCompounds: hasIncoming ? incomingCompounds : undefined,
      });
      setClearCompoundDictionary(false);
      setShowOverwriteConfirm(true);
    } else {
      onTextLoaded(
        dataToCommit.title,
        dataToCommit.content,
        dataToCommit.filename,
        "append",
        false,
        dataToCommit.preParsedSentences,
        hasIncoming ? incomingCompounds : undefined
      );
      onClose();
    }
  };

  // User resolved compound collision manually from modal prompt
  const handleResolveCompoundConflict = (action: "keep" | "replace") => {
    if (!pendingConflictData) return;
    const { title, content, filename, preParsedSentences, incomingCompounds, mode } =
      pendingConflictData;
    const compoundsToApply = action === "replace" ? incomingCompounds : undefined;

    setShowCompoundConflictModal(false);
    setPendingConflictData(null);

    if (mode === "overwrite") {
      setPendingData({
        title,
        content,
        filename,
        preParsedSentences,
        incomingCompounds: compoundsToApply,
      });
      setClearCompoundDictionary(false);
      setShowOverwriteConfirm(true);
    } else {
      onTextLoaded(
        title,
        content,
        filename,
        "append",
        false,
        preParsedSentences,
        compoundsToApply
      );
      onClose();
    }
  };

  const handlePasteSubmit = () => {
    if (!pastedText.trim()) {
      setError("Please enter or paste some Mandarin text.");
      return;
    }
    const title =
      pastedTitle.trim() ||
      `Custom Text (${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })})`;

    let incomingCompounds: CustomCompoundEntry[] | undefined;
    let preParsedSentences: Sentence[] | undefined;
    let effectiveContent = pastedText;

    if (pastedText.trim().startsWith("{") || pastedText.trim().startsWith("[")) {
      try {
        const parsed = JSON.parse(pastedText);
        if (Array.isArray(parsed.customCompoundEntries) && parsed.customCompoundEntries.length > 0) {
          incomingCompounds = parsed.customCompoundEntries;
        } else if (Array.isArray(parsed.customCompoundWords) && parsed.customCompoundWords.length > 0) {
          incomingCompounds = parsed.customCompoundWords.map((w: string, idx: number) => ({
            id: `pasted-compound-${idx}-${w}`,
            word: w,
            enabled: true,
            createdAt: Date.now(),
          }));
        }
        if (parsed.currentDocument?.sentences && Array.isArray(parsed.currentDocument.sentences)) {
          preParsedSentences = parsed.currentDocument.sentences;
          effectiveContent =
            parsed.currentDocument.rawText ||
            preParsedSentences.map((s: any) => s.text).join("\n");
        }
      } catch {}
    }

    checkCompoundConflictAndProceed(
      {
        title,
        content: effectiveContent,
        filename: undefined,
        preParsedSentences,
        incomingCompounds,
      },
      loadMode
    );
  };

  // Commit Excel import after reviewing the preview
  const handleCommitExcelImport = () => {
    if (!excelPreview || excelPreview.sentences.length === 0) {
      setError("No valid sentences available to import.");
      return;
    }

    const cleanTitle = excelPreview.filename.replace(/\.[^/.]+$/, "");
    const reconstructedContent = excelPreview.sentences.map((s) => s.text).join("\n");

    checkCompoundConflictAndProceed(
      {
        title: cleanTitle,
        content: reconstructedContent,
        filename: excelPreview.filename,
        preParsedSentences: excelPreview.sentences,
        incomingCompounds: excelPreview.compoundEntries,
      },
      loadMode
    );
  };

  const handleConfirmedOverwrite = () => {
    if (!pendingData) return;
    onTextLoaded(
      pendingData.title,
      pendingData.content,
      pendingData.filename,
      "overwrite",
      clearCompoundDictionary,
      pendingData.preParsedSentences,
      pendingData.incomingCompounds
    );
    setShowOverwriteConfirm(false);
    setPendingData(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex flex-col justify-end sm:justify-center items-center p-0 sm:p-4 overflow-hidden safe-area-modal-padding"
      style={{
        paddingTop: "max(0px, env(safe-area-inset-top, 0px))",
        paddingBottom: "max(0px, env(safe-area-inset-bottom, 0px))",
      }}
    >
      <div className={`bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl border-t sm:border border-slate-200 dark:border-slate-800 shadow-2xl w-full ${excelPreview ? "sm:max-w-3xl" : "sm:max-w-lg"} max-h-[92dvh] sm:max-h-[88vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200 transition-all`}>
        {/* Mobile Pull Handle */}
        <div className="w-10 h-1 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto my-2 sm:hidden shrink-0" />

        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3 sm:py-4 border-b border-slate-200 dark:border-slate-800 shrink-0 gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className={`p-2 rounded-xl shrink-0 ${excelPreview ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300" : "bg-rose-100 text-rose-600 dark:bg-rose-950 dark:text-rose-400"}`}>
              {excelPreview ? <FileSpreadsheet className="w-5 h-5" /> : <FileText className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
                {excelPreview ? "Excel Spreadsheet Preview & Column Mapping" : "Upload Mandarin Text & Spreadsheets"}
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                {excelPreview
                  ? `Strict 3-Column mapping: Hanzi, English, Pinyin (${excelPreview.validCount} valid rows)`
                  : "Import Excel (.xlsx, .xls), .TXT files, or paste custom sentences"}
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

        {/* Tab Selection (Hidden when viewing an active Excel preview) */}
        {!excelPreview && (
          <div className="grid grid-cols-2 gap-1 px-4 sm:px-6 pt-3 pb-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 shrink-0">
            <button
              type="button"
              onClick={() => { setActiveTab("file"); setError(null); }}
              className={`py-2.5 sm:py-2 px-2 text-xs font-semibold rounded-xl transition-all flex items-center justify-center gap-2 min-h-[42px] cursor-pointer truncate ${
                activeTab === "file"
                  ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm font-bold border border-slate-200/80 dark:border-slate-700/80"
                  : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              }`}
            >
              <Upload className="w-3.5 h-3.5 shrink-0 text-rose-500" />
              <span className="truncate">Upload File (.xlsx / .txt)</span>
            </button>
            <button
              type="button"
              onClick={() => { setActiveTab("paste"); setError(null); }}
              className={`py-2.5 sm:py-2 px-2 text-xs font-semibold rounded-xl transition-all flex items-center justify-center gap-2 min-h-[42px] cursor-pointer truncate ${
                activeTab === "paste"
                  ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm font-bold border border-slate-200/80 dark:border-slate-700/80"
                  : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              }`}
            >
              <Type className="w-3.5 h-3.5 shrink-0 text-rose-500" />
              <span className="truncate">Paste Text Directly</span>
            </button>
          </div>
        )}

        {/* Body Content */}
        <div className="flex-1 min-h-0 w-full overflow-y-auto overflow-x-hidden p-4 sm:p-6 space-y-4 sm:space-y-5 overscroll-contain">
          {error && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 dark:bg-rose-950/60 dark:border-rose-900 dark:text-rose-300 text-xs flex items-start gap-2.5 w-full min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="min-w-0 break-words flex-1">
                <p className="font-bold">Import Error:</p>
                <p className="text-[11px] mt-0.5 leading-relaxed">{error}</p>
              </div>
            </div>
          )}

          {/* ================= EXCEL SPREADSHEET PREVIEW SCREEN ================= */}
          {excelPreview ? (
            <div className="space-y-4">
              {/* File Info & Sheet Selector Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="p-2 rounded-xl bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 shrink-0">
                    <FileSpreadsheet className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {excelPreview.filename}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Excel Spreadsheet • {excelPreview.totalRows} row{excelPreview.totalRows !== 1 ? "s" : ""} detected
                    </p>
                  </div>
                </div>

                {/* Multi-Sheet Selector if workbook has more than 1 sheet */}
                {excelPreview.sheetNames.length > 1 && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                      Worksheet:
                    </span>
                    <select
                      value={selectedSheetName}
                      onChange={(e) => handleSheetChange(e.target.value)}
                      className="px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer outline-none focus:ring-2 focus:ring-emerald-500"
                    >
                      {excelPreview.sheetNames.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Strict 3-Column Mapping Banner */}
              <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/80 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-bold text-emerald-900 dark:text-emerald-200">
                    <Table className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>Strict 3-Column Spreadsheet Layout</span>
                  </div>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-200/80 dark:bg-emerald-900/80 text-emerald-900 dark:text-emerald-200 font-bold">
                    Fixed Mapping
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-[11px]">
                  <div className="p-2 rounded-xl bg-white/80 dark:bg-slate-900/80 border border-emerald-200 dark:border-emerald-900">
                    <span className="font-extrabold text-emerald-700 dark:text-emerald-300 block">
                      Column 1: Hanzi
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 text-[10px]">
                      Mandarin Chinese characters
                    </span>
                  </div>
                  <div className="p-2 rounded-xl bg-white/80 dark:bg-slate-900/80 border border-emerald-200 dark:border-emerald-900">
                    <span className="font-extrabold text-emerald-700 dark:text-emerald-300 block">
                      Column 2: English
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 text-[10px]">
                      Definition / Translation
                    </span>
                  </div>
                  <div className="p-2 rounded-xl bg-white/80 dark:bg-slate-900/80 border border-emerald-200 dark:border-emerald-900">
                    <span className="font-extrabold text-emerald-700 dark:text-emerald-300 block">
                      Column 3: Pinyin
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 text-[10px]">
                      Phonetic pronunciation
                    </span>
                  </div>
                </div>
              </div>

              {/* Status Summary Pills */}
              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-200 text-xs font-bold border border-emerald-300 dark:border-emerald-800">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>{excelPreview.validCount} Valid Sentences</span>
                </div>
                {excelPreview.warningCount > 0 && (
                  <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-200 text-xs font-bold border border-amber-300 dark:border-amber-800">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                    <span>{excelPreview.warningCount} Warnings (Auto-resolved)</span>
                  </div>
                )}
                {excelPreview.errorCount > 0 && (
                  <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-100 dark:bg-rose-950/80 text-rose-800 dark:text-rose-200 text-xs font-bold border border-rose-300 dark:border-rose-800">
                    <AlertCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                    <span>{excelPreview.errorCount} Invalid / Skipped Rows</span>
                  </div>
                )}
              </div>

              {/* Scrollable Data Preview Table */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 px-1">
                  <span className="font-bold">Spreadsheet Rows Preview:</span>
                  <span className="text-[11px]">
                    Displaying parsed records ({excelPreview.rows.length} rows)
                  </span>
                </div>
                <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden max-h-56 sm:max-h-64 overflow-y-auto bg-white dark:bg-slate-900 shadow-inner">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold border-b border-slate-200 dark:border-slate-700 z-10 shadow-xs">
                      <tr>
                        <th className="py-2 px-3 w-12 text-center text-[10px] font-mono">Row #</th>
                        <th className="py-2 px-3">Column 1 (Hanzi)</th>
                        <th className="py-2 px-3">Column 2 (English)</th>
                        <th className="py-2 px-3">Column 3 (Pinyin)</th>
                        <th className="py-2 px-3 w-24 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {excelPreview.rows.map((row, i) => (
                        <tr
                          key={i}
                          className={`hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors ${
                            row.status === "error"
                              ? "bg-rose-50/40 dark:bg-rose-950/20"
                              : row.status === "warning"
                              ? "bg-amber-50/30 dark:bg-amber-950/20"
                              : ""
                          }`}
                        >
                          <td className="py-2 px-3 text-center text-[10px] font-mono text-slate-400">
                            {row.rowNumber}
                          </td>
                          <td className="py-2 px-3 font-medium text-slate-900 dark:text-white">
                            {row.hanzi ? (
                              <span className="font-bold text-sm tracking-wide">
                                {row.hanzi}
                              </span>
                            ) : (
                              <span className="text-slate-400 italic text-[11px]">(Empty)</span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-slate-600 dark:text-slate-300">
                            {row.english ? (
                              <span className="truncate block max-w-xs">{row.english}</span>
                            ) : (
                              <span className="text-sky-600 dark:text-sky-400 italic text-[11px]">
                                (Auto-translate)
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-600 dark:text-slate-300">
                            {row.pinyin ? (
                              <span className="text-[11px]">{row.pinyin}</span>
                            ) : (
                              <span className="text-slate-400 italic text-[11px]">(Auto)</span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right">
                            {row.status === "valid" ? (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300">
                                Valid
                              </span>
                            ) : row.status === "warning" ? (
                              <span
                                className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 cursor-help"
                                title={row.message}
                              >
                                Warning
                              </span>
                            ) : (
                              <span
                                className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 dark:bg-rose-950/80 text-rose-800 dark:text-rose-300 cursor-help"
                                title={row.message}
                              >
                                Skipped
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Import Action Mode Selector (Overwrite vs Append) */}
              <div className="p-3.5 sm:p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 space-y-2.5">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                  Target Import Mode:
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setLoadMode("overwrite")}
                    className={`p-3 rounded-xl border text-left transition-all flex items-center gap-2.5 cursor-pointer ${
                      loadMode === "overwrite"
                        ? "bg-emerald-50 dark:bg-emerald-950/70 border-emerald-500 text-emerald-700 dark:text-emerald-300 font-bold shadow-2xs ring-1 ring-emerald-500/30"
                        : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700/50"
                    }`}
                  >
                    <Replace className="w-4 h-4 shrink-0 text-emerald-600" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold truncate">Overwrite</p>
                      <p className="text-[10px] opacity-75 truncate">Replace deck & reset Active Changes</p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setLoadMode("append")}
                    className={`p-3 rounded-xl border text-left transition-all flex items-center gap-2.5 cursor-pointer ${
                      loadMode === "append"
                        ? "bg-emerald-50 dark:bg-emerald-950/70 border-emerald-500 text-emerald-700 dark:text-emerald-300 font-bold shadow-2xs ring-1 ring-emerald-500/30"
                        : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700/50"
                    }`}
                  >
                    <FilePlus className="w-4 h-4 shrink-0 text-emerald-600" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold truncate">Append</p>
                      <p className="text-[10px] opacity-75 truncate">
                        {existingSentenceCount ? `Add to ${existingSentenceCount} sentences (preserves changes)` : "Add to existing deck (preserves changes)"}
                      </p>
                    </div>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            /* ================= DEFAULT FILE / PASTE UPLOAD SCREEN ================= */
            <>
              {/* Automatic English Translation Info Badge */}
              <div className="p-3 sm:p-3.5 rounded-xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800/80 flex items-start gap-2.5 w-full min-w-0">
                <div className="p-1 rounded-md bg-sky-100 dark:bg-sky-900 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5">
                  <Sparkles className="w-3.5 h-3.5" />
                </div>
                <div className="text-xs text-sky-800 dark:text-sky-200 leading-relaxed min-w-0">
                  <span className="font-bold">Multi-Format Import Support:</span> Upload Excel spreadsheets (.xlsx, .xls) with strict 3-column format (Hanzi, English, Pinyin), or plain text (.txt) files. Untranslated items are automatically translated into English during upload.
                </div>
              </div>

              {/* Import Mode Options (Overwrite vs Append) */}
              <div className="p-3.5 sm:p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 space-y-2.5 w-full min-w-0">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                  Load Action Mode:
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full min-w-0">
                  <button
                    type="button"
                    onClick={() => setLoadMode("overwrite")}
                    className={`p-3 rounded-xl border text-left transition-all flex items-center gap-2.5 min-h-[50px] cursor-pointer min-w-0 ${
                      loadMode === "overwrite"
                        ? "bg-rose-50 dark:bg-rose-950/70 border-rose-500 text-rose-700 dark:text-rose-300 font-bold shadow-2xs ring-1 ring-rose-500/30"
                        : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700/50"
                    }`}
                  >
                    <Replace className="w-4 h-4 shrink-0 text-rose-500" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold truncate">Overwrite</p>
                      <p className="text-[10px] opacity-75 truncate">Wipes deck, vocab & Active Changes</p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setLoadMode("append")}
                    className={`p-3 rounded-xl border text-left transition-all flex items-center gap-2.5 min-h-[50px] cursor-pointer min-w-0 ${
                      loadMode === "append"
                        ? "bg-rose-50 dark:bg-rose-950/70 border-rose-500 text-rose-700 dark:text-rose-300 font-bold shadow-2xs ring-1 ring-rose-500/30"
                        : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700/50"
                    }`}
                  >
                    <FilePlus className="w-4 h-4 shrink-0 text-rose-500" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold truncate">Append</p>
                      <p className="text-[10px] opacity-75 truncate">
                        {existingSentenceCount ? `Add to ${existingSentenceCount} sentences (preserves changes)` : "Add to existing text (preserves changes)"}
                      </p>
                    </div>
                  </button>
                </div>
              </div>

              {/* Voice & Playback Preferences */}
              <div className="p-3.5 sm:p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 space-y-3.5 w-full min-w-0">
                <div className="flex items-center justify-between min-w-0">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5 min-w-0">
                    <Volume2 className="w-4 h-4 text-rose-500 shrink-0" />
                    <span className="truncate">Mandarin Voice & Reader Speed</span>
                  </label>
                  <span className="text-[10px] text-slate-400 shrink-0">Live Preview</span>
                </div>

                {/* Voice Dropdown Picker */}
                <div className="space-y-1.5 w-full min-w-0">
                  <div className="relative w-full min-w-0">
                    <select
                      value={currentSettings.voiceName}
                      onChange={(e) => handleVoiceChange(e.target.value)}
                      className="w-full min-w-0 max-w-full px-3 py-2.5 text-xs sm:text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-rose-500 outline-none cursor-pointer truncate text-ellipsis block min-h-[42px]"
                      style={{ textOverflow: "ellipsis", maxWidth: "100%" }}
                    >
                      <option value="">
                        ✨ System Auto Voice (
                        {currentSettings.mandarinGender === "female"
                          ? "Female Preference"
                          : currentSettings.mandarinGender === "male"
                          ? "Male Preference"
                          : "Automatic"}
                        )
                      </option>
                      {mandarinVoices.map((voice) => {
                        const gender = detectVoiceGender(voice);
                        return (
                          <option key={voice.name} value={voice.name}>
                            {cleanVoiceOptionLabel(voice, gender, 32)}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  {currentSettings.voiceName && (
                    <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-100/70 dark:bg-rose-950/40 text-[11px] text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-900/60 min-w-0 max-w-full overflow-hidden">
                      <Volume2 className="w-3.5 h-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
                      <span className="font-semibold shrink-0">Active Voice:</span>
                      <span className="truncate min-w-0" title={currentSettings.voiceName}>
                        {currentSettings.voiceName}
                      </span>
                    </div>
                  )}
                </div>

                {/* Playback Speed Slider & Preset Buttons */}
                <div className="space-y-1.5 w-full min-w-0">
                  <div className="flex items-center justify-between min-w-0">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5 min-w-0">
                      <Sliders className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                      <span className="truncate">Default Playback Speed</span>
                    </label>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="px-2 py-0.5 rounded-md text-xs font-bold bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                        {currentSettings.rate.toFixed(2)}x
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRateChange(0.5)}
                        className="text-[10px] text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 p-1 flex items-center gap-0.5 cursor-pointer"
                        title="Reset to recommended 0.5x"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span className="hidden xs:inline">Reset</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-5 gap-1 w-full min-w-0 pt-0.5">
                    {[0.5, 0.75, 1.0, 1.25, 1.5].map((speed) => (
                      <button
                        key={speed}
                        type="button"
                        onClick={() => handleRateChange(speed)}
                        className={`py-1.5 px-1 text-[11px] font-bold rounded-lg border transition-all cursor-pointer truncate ${
                          Math.abs(currentSettings.rate - speed) < 0.04
                            ? "bg-rose-600 text-white border-rose-600 shadow-2xs"
                            : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-600"
                        }`}
                      >
                        {speed}x
                      </button>
                    ))}
                  </div>

                  <input
                    type="range"
                    min={0.5}
                    max={1.5}
                    step={0.05}
                    value={currentSettings.rate}
                    onChange={(e) => handleRateChange(parseFloat(e.target.value))}
                    className="w-full max-w-full min-w-0 accent-rose-600 cursor-pointer h-3 sm:h-2.5 rounded-lg touch-pan-x my-1 block"
                  />
                  <div className="flex justify-between text-[10px] text-slate-400 font-medium px-0.5">
                    <span>0.5x (Slow Learner)</span>
                    <span>1.0x (Standard)</span>
                    <span>1.5x (Fast)</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleTestVoice}
                  className={`w-full py-2 px-3 rounded-xl border text-xs font-semibold transition-all flex items-center justify-center gap-2 cursor-pointer min-h-[38px] ${
                    isPlayingTestZh
                      ? "bg-amber-100 dark:bg-amber-950/60 border-amber-400 text-amber-800 dark:text-amber-300 animate-pulse"
                      : "bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                  }`}
                >
                  <Play className={`w-3.5 h-3.5 ${isPlayingTestZh ? "fill-amber-600 text-amber-600" : ""}`} />
                  <span>{isPlayingTestZh ? "Speaking Sample Chinese..." : "Preview Selected Voice (测试发音)"}</span>
                </button>
              </div>

              {activeTab === "file" ? (
                <div
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-2xl p-6 sm:p-8 text-center cursor-pointer transition-all flex flex-col items-center justify-center gap-3 w-full min-w-0 ${
                    isDragging
                      ? "border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/20"
                      : "border-slate-300 dark:border-slate-700 hover:border-emerald-500 dark:hover:border-emerald-500 bg-slate-50/50 dark:bg-slate-800/30"
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.txt,.csv,.text,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/plain"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-900/50 dark:text-emerald-300 flex items-center justify-center shrink-0">
                    <FileSpreadsheet className="w-6 h-6" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                      Choose an Excel (.xlsx, .xls) or .TXT file
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Drag and drop your spreadsheet or text document here
                    </p>
                    <div className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-850 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                      <span>Strict 3-Column: Col 1 = Hanzi • Col 2 = English • Col 3 = Pinyin</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-3.5 w-full min-w-0">
                  <div className="w-full min-w-0">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Title (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. My HSK Reading Practice"
                      value={pastedTitle}
                      onChange={(e) => setPastedTitle(e.target.value)}
                      className="w-full max-w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-rose-500 outline-none min-h-[42px]"
                    />
                  </div>

                  <div className="w-full min-w-0">
                    <div className="flex items-center justify-between mb-1 min-w-0">
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 truncate">
                        Mandarin / Bilingual Content (中文 / 中英双语)
                      </label>
                      <span className="text-[10px] text-slate-400 shrink-0">
                        Chinese & English lines
                      </span>
                    </div>
                    <textarea
                      rows={5}
                      placeholder="Paste Mandarin text or bilingual lines here, e.g.:
你好，很高兴认识你！
Hello, nice to meet you!
今天天气非常好。
The weather is very nice today."
                      value={pastedText}
                      onChange={(e) => setPastedText(e.target.value)}
                      className="w-full max-w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-rose-500 outline-none resize-none"
                    />
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div
          className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/95 dark:bg-slate-900/95 backdrop-blur-xs flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2.5 shrink-0 safe-area-bottom-padding"
          style={{
            paddingBottom: "max(1rem, calc(1rem + env(safe-area-inset-bottom, 0px)))",
          }}
        >
          {excelPreview ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setExcelPreview(null);
                  setRawExcelBuffer(null);
                  setError(null);
                }}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors min-h-[44px] flex items-center justify-center cursor-pointer order-2 sm:order-1"
              >
                Choose Different File
              </button>
              <button
                type="button"
                onClick={handleCommitExcelImport}
                disabled={excelPreview.validCount === 0}
                className={`w-full sm:w-auto px-5 py-3 sm:py-2.5 rounded-xl text-white text-sm sm:text-xs font-bold shadow-md transition-all active:scale-[0.98] cursor-pointer flex items-center justify-center gap-2 min-h-[44px] order-1 sm:order-2 ${
                  excelPreview.validCount === 0
                    ? "bg-slate-400 cursor-not-allowed opacity-50"
                    : "bg-emerald-600 hover:bg-emerald-700 hover:shadow-lg"
                }`}
              >
                <Check className="w-4 h-4 shrink-0" />
                <span>
                  Commit Import ({excelPreview.validCount} Sentence{excelPreview.validCount !== 1 ? "s" : ""})
                </span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors min-h-[44px] flex items-center justify-center cursor-pointer order-2 sm:order-1"
              >
                Cancel
              </button>
              {activeTab === "file" ? (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full sm:w-auto px-5 py-3 sm:py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm sm:text-xs font-bold shadow-md hover:shadow-lg transition-all active:scale-[0.98] cursor-pointer flex items-center justify-center gap-2 min-h-[44px] order-1 sm:order-2"
                >
                  <Upload className="w-4 h-4 shrink-0" />
                  <span>Choose File (.xlsx / .txt)</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handlePasteSubmit}
                  className="w-full sm:w-auto px-5 py-3 sm:py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm sm:text-xs font-bold shadow-md hover:shadow-lg transition-all active:scale-[0.98] cursor-pointer flex items-center justify-center gap-2 min-h-[44px] order-1 sm:order-2"
                >
                  <Check className="w-4 h-4 shrink-0" />
                  <span>{loadMode === "append" ? "Append Text to Reader" : "Load Text into Reader"}</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Confirmation Modal for Overwrite */}
      {showOverwriteConfirm && (
        <div
          className="fixed inset-0 z-[60] bg-slate-900/70 backdrop-blur-xs flex flex-col justify-end sm:justify-center items-center p-0 sm:p-4 overflow-hidden safe-area-modal-padding"
          style={{
            paddingTop: "max(0px, env(safe-area-inset-top, 0px))",
            paddingBottom: "max(0px, env(safe-area-inset-bottom, 0px))",
          }}
        >
          <div className="bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 max-w-md w-full shadow-2xl border-t sm:border border-slate-200 dark:border-slate-800 space-y-4 animate-in fade-in zoom-in-95 duration-200 max-h-[90dvh] overflow-y-auto">
            <div className="w-10 h-1 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mb-1 sm:hidden shrink-0" />

            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-amber-100 dark:bg-amber-950/80 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                  Confirm Overwrite & Reset
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  Review data to be replaced and deleted
                </p>
              </div>
            </div>

            <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700/60">
              <div className="space-y-1.5">
                <p className="font-semibold text-slate-900 dark:text-white">
                  The following will be automatically deleted:
                </p>
                <ul className="list-disc list-inside space-y-1 text-slate-600 dark:text-slate-300 ml-1">
                  <li>
                    <span className="font-bold text-rose-600 dark:text-rose-400">
                      All existing sentences
                    </span>{" "}
                    {existingSentenceCount > 0 && `(${existingSentenceCount} sentences)`}
                  </li>
                  <li>
                    <span className="font-bold text-rose-600 dark:text-rose-400">
                      All saved vocabulary
                    </span>
                  </li>
                  <li>
                    <span className="font-bold text-rose-600 dark:text-rose-400">
                      Active Changes database & ledger
                    </span>{" "}
                    (all session modifications & prior change logs wiped)
                  </li>
                </ul>
              </div>

              <div className="border-t border-slate-200 dark:border-slate-700/70 pt-2.5">
                <div className="flex items-center justify-between mb-1.5">
                  <p className="font-semibold text-slate-900 dark:text-white">
                    Compound Dictionary:
                  </p>
                  {isAutoBypassEnabled && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-md border border-emerald-200 dark:border-emerald-800">
                      <ShieldCheck className="w-3 h-3" /> Auto-Bypass Active
                    </span>
                  )}
                </div>
                {pendingData?.incomingCompounds && pendingData.incomingCompounds.length > 0 ? (
                  <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs space-y-1">
                    <span className="font-bold text-emerald-800 dark:text-emerald-200 block">
                      Replacing with uploaded Compound Dictionary ({pendingData.incomingCompounds.length} entries)
                    </span>
                    <span className="text-[11px] text-emerald-700 dark:text-emerald-300 block">
                      Uploaded file contains more entries than existing dictionary.
                    </span>
                  </div>
                ) : (
                  <label className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 cursor-pointer hover:border-amber-400 transition-colors">
                    <input
                      type="checkbox"
                      checked={clearCompoundDictionary}
                      onChange={(e) => setClearCompoundDictionary(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded text-rose-600 focus:ring-rose-500 cursor-pointer shrink-0"
                    />
                    <div className="space-y-0.5 min-w-0">
                      <span className="text-xs font-bold text-slate-900 dark:text-white block truncate">
                        Also clear Compound Dictionary
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                        Deletes all custom segmented compound entries and overrides.
                      </span>
                      {isAutoBypassEnabled && !clearCompoundDictionary && (
                        <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium block">
                          Preserving existing dictionary ({typeof existingCompoundCount === "number" ? existingCompoundCount : getCustomCompoundEntries().length} records).
                        </span>
                      )}
                    </div>
                  </label>
                )}
              </div>
            </div>

            <div
              className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2 safe-area-bottom-padding"
              style={{
                paddingBottom: "max(0.25rem, calc(0.25rem + env(safe-area-inset-bottom, 0px)))",
              }}
            >
              <button
                type="button"
                onClick={() => {
                  setShowOverwriteConfirm(false);
                  setPendingData(null);
                }}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer min-h-[44px] flex items-center justify-center order-2 sm:order-1"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmedOverwrite}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white transition-all shadow-md cursor-pointer flex items-center justify-center gap-1.5 min-h-[44px] order-1 sm:order-2"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {clearCompoundDictionary
                    ? "Overwrite & Clear Compound Dict"
                    : pendingData?.incomingCompounds && pendingData.incomingCompounds.length > 0
                    ? `Overwrite & Load ${pendingData.incomingCompounds.length} Compounds`
                    : "Overwrite (Keep Compound Dict)"}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Custom Compound Dictionary Upload Option Modal Prompt */}
      {showCompoundConflictModal && pendingConflictData && (
        <div
          id="modal-confirm-compound-dict-upload"
          data-testid="modal-confirm-compound-dict-upload"
          className="fixed inset-0 z-60 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowCompoundConflictModal(false);
              setPendingConflictData(null);
            }
          }}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-6 max-w-lg w-full border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4 animate-in zoom-in-95 duration-150"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-compound-upload-title"
          >
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-2xl bg-indigo-100 dark:bg-indigo-950/80 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                <BookOpen className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <h3
                  id="confirm-compound-upload-title"
                  className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100"
                >
                  Custom Compound Word Dictionary Conflict
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed break-words">
                  When uploading{" "}
                  <span className="font-bold text-slate-900 dark:text-white">
                    "{pendingConflictData.filename || pendingConflictData.title}"
                  </span>
                  , choose whether to keep your existing Custom Compound Word Dictionary or replace it with the uploaded dictionary data:
                </p>
              </div>
            </div>

            {/* Option Cards */}
            <div className="space-y-2.5 pt-1">
              {/* Option 1: Keep existing */}
              <button
                id="btn-keep-compound-dict-upload"
                data-testid="btn-keep-compound-dict-upload"
                type="button"
                onClick={() => handleResolveCompoundConflict("keep")}
                className="w-full text-left p-3.5 rounded-2xl border border-indigo-200 dark:border-indigo-800/80 bg-indigo-50/50 dark:bg-indigo-950/30 hover:bg-indigo-100/70 dark:hover:bg-indigo-900/40 hover:border-indigo-300 dark:hover:border-indigo-700 transition-all cursor-pointer group flex items-start gap-3 active:scale-[0.99]"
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
                      {pendingConflictData.existingCount}{" "}
                      {pendingConflictData.existingCount === 1 ? "entry" : "entries"}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                    Retain all your existing custom compound words, pinyin overrides, and word boundary rules.
                  </p>
                </div>
              </button>

              {/* Option 2: Replace with uploaded */}
              <button
                id="btn-replace-compound-dict-upload"
                data-testid="btn-replace-compound-dict-upload"
                type="button"
                onClick={() => handleResolveCompoundConflict("replace")}
                className="w-full text-left p-3.5 rounded-2xl border border-amber-200 dark:border-amber-800/80 bg-amber-50/50 dark:bg-amber-950/30 hover:bg-amber-100/70 dark:hover:bg-amber-900/40 hover:border-amber-300 dark:hover:border-amber-700 transition-all cursor-pointer group flex items-start gap-3 active:scale-[0.99]"
              >
                <div className="w-8 h-8 rounded-xl bg-amber-100 dark:bg-amber-900/60 text-amber-600 dark:text-amber-300 flex items-center justify-center shrink-0 mt-0.5 group-hover:scale-105 transition-transform">
                  <RotateCcw className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                      Replace with Uploaded Dictionary
                    </span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300 shrink-0">
                      {pendingConflictData.incomingCount}{" "}
                      {pendingConflictData.incomingCount === 1 ? "entry" : "entries"}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                    Overwrite your custom compound dictionary with the definitions and compound words included in this uploaded file.
                  </p>
                </div>
              </button>
            </div>

            {/* Cancel Button */}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                id="btn-cancel-compound-upload-conflict"
                data-testid="btn-cancel-compound-upload-conflict"
                type="button"
                onClick={() => {
                  setShowCompoundConflictModal(false);
                  setPendingConflictData(null);
                }}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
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
