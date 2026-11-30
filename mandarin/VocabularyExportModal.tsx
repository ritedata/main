import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import {
  X,
  Download,
  FileJson,
  FileSpreadsheet,
  Bookmark,
  Check,
  ShieldCheck,
  Table,
} from "lucide-react";
import { SavedWord } from "../types";
import {
  exportVocabularyToFile,
  exportVocabularyToCSV,
  sanitizeVocabularyFileName,
  sanitizeFileNameField,
  DEFAULT_VOCABULARY_FILE_NAME,
} from "../utils/vocabularyBackup";

interface VocabularyExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  savedWords: SavedWord[];
  onExportSuccess?: (fileName: string, count: number) => void;
}

export type ExportFormat = "csv" | "json";

export const VocabularyExportModal: React.FC<VocabularyExportModalProps> = ({
  isOpen,
  onClose,
  savedWords,
  onExportSuccess,
}) => {
  const [exportFormat, setExportFormat] = useState<ExportFormat>("csv");
  const [fileNameInput, setFileNameInput] = useState<string>(DEFAULT_VOCABULARY_FILE_NAME);

  useEffect(() => {
    if (isOpen) {
      setFileNameInput(DEFAULT_VOCABULARY_FILE_NAME);
    }
  }, [isOpen]);

  const handleFormatChange = (newFormat: ExportFormat) => {
    setExportFormat(newFormat);
    setFileNameInput((prev) => {
      const trimmed = prev.trim();
      if (!trimmed || trimmed === DEFAULT_VOCABULARY_FILE_NAME) {
        return DEFAULT_VOCABULARY_FILE_NAME;
      }
      if (trimmed.toLowerCase().endsWith(".csv") && newFormat === "json") {
        return trimmed.slice(0, -4) + ".json";
      }
      if (trimmed.toLowerCase().endsWith(".json") && newFormat === "csv") {
        return trimmed.slice(0, -5) + ".csv";
      }
      return trimmed;
    });
  };

  const handleFileNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    // Sanitize illegal file system characters: / \ ? % * : | " < > and control characters
    const sanitized = sanitizeFileNameField(e.target.value);
    setFileNameInput(sanitized);
  };

  const handleFileNameBlur = () => {
    const trimmed = fileNameInput.trim();
    if (!trimmed) {
      setFileNameInput(DEFAULT_VOCABULARY_FILE_NAME);
    } else {
      const cleaned = trimmed.replace(/^[.\-\s]+|[.\-\s]+$/g, "");
      setFileNameInput(cleaned || DEFAULT_VOCABULARY_FILE_NAME);
    }
  };

  if (!isOpen) return null;
  if (typeof document === "undefined" || !document.body) return null;

  const handleDownload = () => {
    if (savedWords.length === 0) return;
    const effectiveName = fileNameInput.trim() || DEFAULT_VOCABULARY_FILE_NAME;
    const finalName = sanitizeVocabularyFileName(effectiveName, exportFormat);

    let result: { fileName: string; count: number };
    if (exportFormat === "csv") {
      result = exportVocabularyToCSV(savedWords, finalName);
    } else {
      result = exportVocabularyToFile(savedWords, finalName);
    }

    if (onExportSuccess) {
      onExportSuccess(result.fileName, result.count);
    }
    onClose();
  };

  return createPortal(
    <div
      id="modal-export-vocabulary-backdrop"
      className="fixed inset-0 z-[100] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-150 cursor-pointer"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        id="modal-export-vocabulary"
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-6 max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4 my-auto animate-in zoom-in-95 duration-150 cursor-default"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-100 text-amber-600 dark:bg-amber-950/80 dark:text-amber-400 border border-amber-200/60 dark:border-amber-800/60">
              <Download className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Export Saved Vocabulary
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Download spreadsheet or backup file
              </p>
            </div>
          </div>
          <button
            type="button"
            id="btn-close-export-modal"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="space-y-3.5 text-xs">
          {/* Summary Box */}
          <div className="p-3.5 rounded-2xl bg-amber-50/70 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/80 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Bookmark className="w-4 h-4 text-amber-500 shrink-0" />
              <div>
                <span className="font-bold text-amber-900 dark:text-amber-200 text-xs">
                  {savedWords.length} Saved Words
                </span>
                <p className="text-[11px] text-amber-700/90 dark:text-amber-300/80">
                  Includes Hanzi, Pinyin, English definitions & notes
                </p>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-amber-200 dark:bg-amber-900 text-amber-800 dark:text-amber-200 text-[10px] font-extrabold shrink-0 border border-amber-300 dark:border-amber-700">
              {exportFormat === "csv" ? "CVS / CSV Format" : "JSON Backup"}
            </span>
          </div>

          {/* Format Selection Cards */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              Export Format:
            </label>
            <div className="grid grid-cols-2 gap-2">
              {/* CSV / CVS Option */}
              <button
                type="button"
                id="btn-export-format-csv"
                onClick={() => handleFormatChange("csv")}
                className={`p-3 rounded-2xl border text-left transition-all flex flex-col justify-between cursor-pointer ${
                  exportFormat === "csv"
                    ? "bg-amber-50 dark:bg-amber-950/50 border-amber-500 text-amber-900 dark:text-amber-100 ring-2 ring-amber-500/20"
                    : "bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600"
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <div className="flex items-center gap-1.5 font-bold text-xs">
                    <FileSpreadsheet
                      className={`w-4 h-4 ${
                        exportFormat === "csv" ? "text-amber-600 dark:text-amber-400" : "text-slate-400"
                      }`}
                    />
                    <span>CSV / CVS Format</span>
                  </div>
                  {exportFormat === "csv" && (
                    <div className="w-4 h-4 rounded-full bg-amber-500 text-white flex items-center justify-center">
                      <Check className="w-2.5 h-2.5 stroke-[3]" />
                    </div>
                  )}
                </div>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
                  Excel, Google Sheets & Anki flashcards (.csv)
                </p>
              </button>

              {/* JSON Option */}
              <button
                type="button"
                id="btn-export-format-json"
                onClick={() => handleFormatChange("json")}
                className={`p-3 rounded-2xl border text-left transition-all flex flex-col justify-between cursor-pointer ${
                  exportFormat === "json"
                    ? "bg-amber-50 dark:bg-amber-950/50 border-amber-500 text-amber-900 dark:text-amber-100 ring-2 ring-amber-500/20"
                    : "bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600"
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <div className="flex items-center gap-1.5 font-bold text-xs">
                    <FileJson
                      className={`w-4 h-4 ${
                        exportFormat === "json" ? "text-amber-600 dark:text-amber-400" : "text-slate-400"
                      }`}
                    />
                    <span>JSON Backup</span>
                  </div>
                  {exportFormat === "json" && (
                    <div className="w-4 h-4 rounded-full bg-amber-500 text-white flex items-center justify-center">
                      <Check className="w-2.5 h-2.5 stroke-[3]" />
                    </div>
                  )}
                </div>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
                  Full structured backup with metadata (.json)
                </p>
              </button>
            </div>
          </div>

          {/* File Name Input */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="input-export-filename" className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                Export File Name:
              </label>
              <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono font-medium">
                Format: .{exportFormat}
              </span>
            </div>
            <div className="relative flex items-center">
              <input
                type="text"
                id="input-export-filename"
                data-testid="input-export-filename"
                value={fileNameInput}
                onChange={handleFileNameChange}
                onBlur={handleFileNameBlur}
                placeholder={DEFAULT_VOCABULARY_FILE_NAME}
                className="w-full pl-8 pr-16 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-amber-500/40"
              />
              {exportFormat === "csv" ? (
                <FileSpreadsheet className="w-4 h-4 text-emerald-500 dark:text-emerald-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              ) : (
                <FileJson className="w-4 h-4 text-amber-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              )}
              <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center">
                <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300 pointer-events-none">
                  .{exportFormat}
                </span>
              </div>
            </div>
            <p className="text-[10px] text-slate-400">
              {exportFormat === "csv"
                ? "Comma-separated values with UTF-8 BOM encoding for Excel, Numbers & Sheets."
                : "Formatted as standard JSON with cross-device restoration metadata."}
            </p>
          </div>

          {/* Format Detail / Schema Information */}
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/80 flex items-start gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            {exportFormat === "csv" ? (
              <>
                <Table className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                <span>
                  <strong>Columns:</strong> Hanzi, Pinyin, English Meaning, Sentence Context, Notes, Date Added.
                </span>
              </>
            ) : (
              <>
                <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                <span>Structured backup format compatible with Import & QuickSync.</span>
              </>
            )}
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            id="btn-cancel-export"
            onClick={onClose}
            className="flex-1 py-2.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            id="btn-confirm-download-export"
            disabled={savedWords.length === 0}
            onClick={handleDownload}
            className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 shadow-md ${
              savedWords.length === 0
                ? "bg-slate-300 dark:bg-slate-700 text-slate-500 cursor-not-allowed"
                : "bg-amber-500 hover:bg-amber-600 text-slate-950 shadow-amber-500/20 cursor-pointer active:scale-98"
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            <span>
              {exportFormat === "csv" ? "Download CSV (.csv)" : "Download JSON (.json)"}
            </span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
