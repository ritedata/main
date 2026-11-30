import React, { useState, useRef, useEffect } from "react";
import {
  X,
  Upload,
  FileJson,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  RotateCcw,
  GitMerge,
  Bookmark,
  Layers,
  ArrowRight,
  FileText,
  Sparkles,
} from "lucide-react";
import { SavedWord } from "../types";
import {
  parseVocabularyJSON,
  parseVocabularyCSV,
  mergeVocabularyLists,
} from "../utils/vocabularyBackup";
import { logSavedVocabAudit } from "../utils/systemHistory";

interface VocabularyImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentSavedWords: SavedWord[];
  onImportComplete: (
    newWords: SavedWord[],
    mode: "merge" | "overwrite",
    summary: { count: number; addedCount: number; updatedCount: number; fileName: string }
  ) => void;
}

export const VocabularyImportModal: React.FC<VocabularyImportModalProps> = ({
  isOpen,
  onClose,
  currentSavedWords,
  onImportComplete,
}) => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [parsedWords, setParsedWords] = useState<SavedWord[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setSelectedFile(null);
      setParsedWords([]);
      setErrorMessage(null);
      setIsDragging(false);
      setIsProcessing(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleFileProcess = (file: File) => {
    setSelectedFile(file);
    setErrorMessage(null);
    setIsProcessing(true);

    const isCSV =
      file.name.toLowerCase().endsWith(".csv") ||
      file.type === "text/csv" ||
      file.type === "application/vnd.ms-excel";

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const text = (e.target?.result as string) || "";
        let result: { success: boolean; words: SavedWord[]; error?: string };

        if (isCSV) {
          result = parseVocabularyCSV(text);
        } else {
          result = parseVocabularyJSON(text);
          // Fallback to CSV parser if JSON fails and text has comma structure
          if (!result.success && text.includes(",")) {
            const csvFallback = parseVocabularyCSV(text);
            if (csvFallback.success && csvFallback.words.length > 0) {
              result = csvFallback;
            }
          }
        }

        if (!result.success || result.words.length === 0) {
          setErrorMessage(
            result.error || "Could not find valid vocabulary items in this file."
          );
          setParsedWords([]);
        } else {
          setParsedWords(result.words);
          setErrorMessage(null);
        }
      } catch (err: any) {
        setErrorMessage("Failed to read file: " + (err?.message || "Invalid format"));
        setParsedWords([]);
      } finally {
        setIsProcessing(false);
      }
    };

    reader.onerror = () => {
      setErrorMessage("Error reading file from disk.");
      setIsProcessing(false);
    };

    reader.readAsText(file);
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleFileProcess(file);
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
    const file = e.dataTransfer.files?.[0];
    if (file) {
      handleFileProcess(file);
    }
  };

  const handleApplyMerge = () => {
    if (parsedWords.length === 0 || !selectedFile) return;

    const { result, addedCount, updatedCount } = mergeVocabularyLists(
      currentSavedWords,
      parsedWords
    );

    logSavedVocabAudit({
      operationType: "Import",
      importMode: "merge",
      fileName: selectedFile.name,
      termCount: parsedWords.length,
      addedCount,
      updatedCount,
      details: `Merged ${parsedWords.length} imported vocabulary words with existing vocabulary (${addedCount} added, ${updatedCount} updated). Total now: ${result.length} words.`,
    });

    onImportComplete(result, "merge", {
      count: parsedWords.length,
      addedCount,
      updatedCount,
      fileName: selectedFile.name,
    });
    onClose();
  };

  const handleApplyOverwrite = () => {
    if (parsedWords.length === 0 || !selectedFile) return;

    logSavedVocabAudit({
      operationType: "Import",
      importMode: "overwrite",
      fileName: selectedFile.name,
      termCount: parsedWords.length,
      addedCount: parsedWords.length,
      updatedCount: 0,
      details: `Overwrote existing vocabulary notebook with ${parsedWords.length} imported words from backup file ${selectedFile.name}`,
    });

    onImportComplete(parsedWords, "overwrite", {
      count: parsedWords.length,
      addedCount: parsedWords.length,
      updatedCount: 0,
      fileName: selectedFile.name,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[80] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-6 max-w-lg w-full border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4 my-auto max-h-[94vh] flex flex-col min-h-0 animate-in zoom-in-95 duration-150">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-100 text-amber-600 dark:bg-amber-950/80 dark:text-amber-400 border border-amber-200/60 dark:border-amber-800/60">
              <Bookmark className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Import Saved Vocabulary
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Upload a structured backup file (.json) to restore or merge words
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="space-y-3.5 overflow-y-auto min-h-0 pr-0.5 flex-1">
          {/* File Upload Drop Area */}
          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-2xl p-5 text-center transition-all cursor-pointer select-none ${
              isDragging
                ? "border-amber-500 bg-amber-50/50 dark:bg-amber-950/20 scale-[0.99]"
                : selectedFile && parsedWords.length > 0
                ? "border-emerald-400 dark:border-emerald-600 bg-emerald-50/30 dark:bg-emerald-950/20"
                : errorMessage
                ? "border-rose-300 dark:border-rose-800 bg-rose-50/30 dark:bg-rose-950/20"
                : "border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/30 hover:border-amber-400 dark:hover:border-amber-600"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json,.csv,text/csv"
              onChange={handleFileInputChange}
              className="hidden"
            />

            <div className="w-11 h-11 rounded-2xl bg-amber-100 dark:bg-amber-950/70 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto mb-2 shadow-2xs">
              <Upload className="w-5 h-5" />
            </div>

            {selectedFile ? (
              <div className="space-y-1">
                <div className="flex items-center justify-center gap-1.5 font-mono text-xs font-bold text-slate-800 dark:text-slate-200 truncate max-w-xs mx-auto">
                  {selectedFile.name.toLowerCase().endsWith(".csv") ? (
                    <FileSpreadsheet className="w-4 h-4 text-emerald-500 shrink-0" />
                  ) : (
                    <FileJson className="w-4 h-4 text-amber-500 shrink-0" />
                  )}
                  <span className="truncate">{selectedFile.name}</span>
                </div>
                <p className="text-[11px] text-slate-400">
                  {(selectedFile.size / 1024).toFixed(1)} KB • Click or drag to replace file
                </p>
              </div>
            ) : (
              <div className="space-y-1">
                <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  Click to select file or drag & drop backup here
                </p>
                <p className="text-[11px] text-slate-400 dark:text-slate-500">
                  Accepts JSON backup or CSV / CVS spreadsheet files
                </p>
              </div>
            )}
          </div>

          {/* Error Banner */}
          {errorMessage && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/70 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2 animate-in fade-in">
              <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Import Warning</p>
                <p className="text-[11px] opacity-90 leading-relaxed mt-0.5">{errorMessage}</p>
              </div>
            </div>
          )}

          {/* Success / Parsed Summary */}
          {parsedWords.length > 0 && !errorMessage && (
            <div className="space-y-3 animate-in fade-in">
              <div className="p-3 rounded-2xl bg-emerald-50/90 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 text-xs flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span className="font-bold">
                    Found {parsedWords.length} vocabulary words in file
                  </span>
                </div>
                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-200 dark:bg-emerald-900 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 shrink-0">
                  Ready to Apply
                </span>
              </div>

              {/* Word Preview Snippet */}
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 space-y-2">
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  <span>Preview (first {Math.min(parsedWords.length, 4)} words):</span>
                  <span>Total in file: {parsedWords.length}</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {parsedWords.slice(0, 4).map((w, idx) => (
                    <div
                      key={w.id || idx}
                      className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs space-y-0.5"
                    >
                      <div className="flex items-center gap-1.5 font-bold">
                        <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                          {idx + 1}.
                        </span>
                        <span className="text-slate-900 dark:text-white text-sm">{w.word}</span>
                        <span className="text-rose-600 dark:text-rose-400 text-[11px] font-sans font-semibold">
                          {w.pinyin}
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate pl-4">
                        {w.englishTranslation || w.meaning || "Mandarin Word"}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Import Mode Explanation Box */}
              <div className="p-3 rounded-2xl bg-amber-50/70 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 space-y-1.5 text-xs">
                <p className="font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                  <span>Choose Import Mode:</span>
                </p>
                <div className="text-[11px] text-slate-600 dark:text-slate-300 space-y-1 pl-5 list-disc">
                  <p>
                    <strong>Merge (Recommended):</strong> Combines the {parsedWords.length} imported words with your current {currentSavedWords.length} saved words. Existing items are preserved, and matching words update with newer translations.
                  </p>
                  <p>
                    <strong>Overwrite:</strong> Completely replaces your current vocabulary notebook ({currentSavedWords.length} words) with only the {parsedWords.length} words from this backup file.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Modal Action Buttons */}
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all cursor-pointer"
          >
            Cancel
          </button>

          {parsedWords.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleApplyOverwrite}
                className="flex-1 py-2.5 px-3 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/70 hover:bg-rose-100 dark:hover:bg-rose-900/80 text-rose-700 dark:text-rose-200 text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-xs active:scale-98"
                title="Wipe existing notebook and restore only imported words"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Overwrite All ({parsedWords.length})</span>
              </button>

              <button
                type="button"
                onClick={handleApplyMerge}
                className="flex-1 py-2.5 px-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold transition-all shadow-md shadow-amber-500/20 flex items-center justify-center gap-1.5 cursor-pointer active:scale-98"
                title="Merge with existing saved vocabulary"
              >
                <GitMerge className="w-3.5 h-3.5" />
                <span>Merge ({parsedWords.length})</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
