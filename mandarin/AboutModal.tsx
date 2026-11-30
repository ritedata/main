import React, { useState, useEffect, useMemo } from "react";
import {
  X,
  Info,
  Layers,
  History,
  Download,
  Upload,
  RotateCcw,
  Monitor,
  Smartphone,
  Tablet,
  CheckCircle2,
  Calendar,
  Clock,
  FileText,
  BookOpen,
  BookMarked,
  Sparkles,
  Cpu,
  Trash2,
  RefreshCw,
  ExternalLink,
  ShieldCheck,
  Edit3,
  Bookmark,
  FileJson,
  FileSpreadsheet,
  Hash,
  ArrowRight,
  Database,
  GitMerge,
} from "lucide-react";
import {
  SystemHistoryEvent,
  LastSentenceUpdateInfo,
  CompoundDictActivityLog,
  SavedVocabAuditLog,
  getHistoryEvents,
  clearHistoryEvents,
  getLastSentenceUpdate,
  getAppPublishInfo,
  getDeviceSource,
  HistoryEventType,
  getCompoundDictActivityLogs,
  getLastCompoundDictActivity,
  clearCompoundDictActivityLogs,
  getSavedVocabAuditLogs,
  getLastSavedVocabAudit,
  clearSavedVocabAuditLogs,
} from "../utils/systemHistory";

interface AboutModalProps {
  isOpen: boolean;
  onClose: () => void;
  sentenceCount: number;
  starredSentenceCount: number;
  savedVocabCount: number;
  compoundDictCount: number;
  activeDocTitle?: string;
}

export const AboutModal: React.FC<AboutModalProps> = ({
  isOpen,
  onClose,
  sentenceCount,
  starredSentenceCount,
  savedVocabCount,
  compoundDictCount,
  activeDocTitle = "Active Document",
}) => {
  const [activeTab, setActiveTab] = useState<"overview" | "history" | "system">("overview");
  const [historyEvents, setHistoryEvents] = useState<SystemHistoryEvent[]>([]);
  const [historyFilter, setHistoryFilter] = useState<"all" | HistoryEventType | "compound" | "vocab">("all");
  const [lastSentenceUpdate, setLastSentenceUpdate] = useState<LastSentenceUpdateInfo | null>(null);
  const [compoundLogs, setCompoundLogs] = useState<CompoundDictActivityLog[]>([]);
  const [lastCompoundActivity, setLastCompoundActivity] = useState<CompoundDictActivityLog | null>(null);
  const [savedVocabLogs, setSavedVocabLogs] = useState<SavedVocabAuditLog[]>([]);
  const [lastSavedVocabActivity, setLastSavedVocabActivity] = useState<SavedVocabAuditLog | null>(null);
  const [copiedHistory, setCopiedHistory] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);

  const publishInfo = useMemo(() => getAppPublishInfo(), []);
  const currentDevice = useMemo(() => getDeviceSource(), []);

  // Reload history, vocabulary audit logs, compound tracking metrics, and last sentence update whenever modal opens
  useEffect(() => {
    if (isOpen) {
      setHistoryEvents(getHistoryEvents());
      setLastSentenceUpdate(getLastSentenceUpdate());
      setCompoundLogs(getCompoundDictActivityLogs());
      setLastCompoundActivity(getLastCompoundDictActivity());
      setSavedVocabLogs(getSavedVocabAuditLogs());
      setLastSavedVocabActivity(getLastSavedVocabAudit());
      setShowClearConfirm(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleRefresh = () => {
    setHistoryEvents(getHistoryEvents());
    setLastSentenceUpdate(getLastSentenceUpdate());
    setCompoundLogs(getCompoundDictActivityLogs());
    setLastCompoundActivity(getLastCompoundDictActivity());
    setSavedVocabLogs(getSavedVocabAuditLogs());
    setLastSavedVocabActivity(getLastSavedVocabAudit());
  };

  const handleConfirmClearHistory = () => {
    clearHistoryEvents();
    clearCompoundDictActivityLogs();
    clearSavedVocabAuditLogs();
    setHistoryEvents([]);
    setCompoundLogs([]);
    setLastCompoundActivity(null);
    setSavedVocabLogs([]);
    setLastSavedVocabActivity(null);
    setShowClearConfirm(false);
  };

  const escapeCsvField = (val: unknown): string => {
    if (val === null || val === undefined) return '""';
    const str = String(val);
    return `"${str.replace(/"/g, '""')}"`;
  };

  const handleExportHistory = () => {
    try {
      const eventsToExport = historyEvents.length > 0 ? historyEvents : getHistoryEvents();

      const headers = [
        "Timestamp (ISO)",
        "Local Date & Time",
        "Action Name",
        "Event Type",
        "Operation",
        "File Name",
        "Entry Count",
        "Import Mode",
        "Device Source",
        "Details",
        "Event ID",
      ];

      const rows = eventsToExport.map((evt) => [
        escapeCsvField(new Date(evt.timestamp).toISOString()),
        escapeCsvField(new Date(evt.timestamp).toLocaleString()),
        escapeCsvField(evt.actionName || ""),
        escapeCsvField(evt.type || ""),
        escapeCsvField(evt.operationType || (evt.type.includes("export") ? "Export" : evt.type.includes("import") ? "Import" : "")),
        escapeCsvField(evt.fileName || ""),
        escapeCsvField(evt.entryCount !== undefined ? evt.entryCount : ""),
        escapeCsvField(evt.importMode || ""),
        escapeCsvField(evt.deviceSource || ""),
        escapeCsvField(evt.details || ""),
        escapeCsvField(evt.id || ""),
      ]);

      const csvContent = [
        headers.map((h) => `"${h}"`).join(","),
        ...rows.map((row) => row.join(",")),
      ].join("\r\n");

      // Prepend UTF-8 BOM (\uFEFF) to guarantee proper character rendering in Excel & spreadsheets
      const blob = new Blob(["\uFEFF" + csvContent], {
        type: "text/csv;charset=utf-8;",
      });
      const url = URL.createObjectURL(blob);
      const downloadAnchor = document.createElement("a");
      const dateStr = new Date().toISOString().split("T")[0];
      downloadAnchor.setAttribute("href", url);
      downloadAnchor.setAttribute("download", `system-history-log-${dateStr}.csv`);
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();
      URL.revokeObjectURL(url);

      setCopiedHistory(true);
      setTimeout(() => setCopiedHistory(false), 2000);
    } catch (e) {
      console.error("Failed to export history log as CSV", e);
    }
  };

  const filteredHistory = historyEvents.filter((evt) => {
    if (historyFilter === "all") return true;
    if (historyFilter === "compound") {
      return (
        evt.type === "compound_export" ||
        evt.type === "compound_import" ||
        (evt.actionName.toLowerCase().includes("compound") && !evt.actionName.toLowerCase().includes("saved vocab"))
      );
    }
    if (historyFilter === "vocab") {
      return (
        evt.type === "vocab_export" ||
        evt.type === "vocab_import" ||
        evt.actionName.toLowerCase().includes("vocab") ||
        evt.actionName.toLowerCase().includes("vocabulary")
      );
    }
    return evt.type === historyFilter;
  });

  const getDeviceIcon = (deviceStr: string) => {
    const lower = deviceStr.toLowerCase();
    if (lower.includes("mobile") || lower.includes("phone")) {
      return <Smartphone className="w-3.5 h-3.5 text-blue-500 shrink-0" />;
    }
    if (lower.includes("tablet") || lower.includes("ipad")) {
      return <Tablet className="w-3.5 h-3.5 text-purple-500 shrink-0" />;
    }
    return <Monitor className="w-3.5 h-3.5 text-emerald-500 shrink-0" />;
  };

  const getEventBadge = (evt: SystemHistoryEvent) => {
    const isVocab =
      evt.type === "vocab_export" ||
      evt.type === "vocab_import" ||
      evt.actionName.toLowerCase().includes("saved vocab") ||
      evt.actionName.toLowerCase().includes("vocabulary");

    if (isVocab) {
      const isExport =
        evt.type === "vocab_export" ||
        evt.operationType === "Export" ||
        evt.actionName.toLowerCase().includes("export");

      return {
        icon: isExport ? (
          <Download className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
        ) : (
          <Upload className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
        ),
        label: isExport
          ? "Vocab Export"
          : evt.importMode === "overwrite"
          ? "Vocab Import (Overwrite)"
          : evt.importMode === "merge"
          ? "Vocab Import (Merge)"
          : "Vocab Import",
        bg: isExport
          ? "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800"
          : "bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800",
      };
    }

    const isCompound =
      evt.type === "compound_export" ||
      evt.type === "compound_import" ||
      evt.operationType !== undefined ||
      evt.actionName.toLowerCase().includes("compound");

    if (isCompound) {
      const isExport =
        evt.type === "compound_export" ||
        evt.operationType === "Export" ||
        evt.actionName.toLowerCase().includes("export");

      return {
        icon: isExport ? (
          <Download className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
        ) : (
          <RotateCcw className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
        ),
        label: isExport ? "Compound Export" : "Compound Import",
        bg: isExport
          ? "bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800"
          : "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800",
      };
    }

    switch (evt.type) {
      case "backup":
        return {
          icon: <Download className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />,
          label: "Backup",
          bg: "bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800",
        };
      case "upload":
        return {
          icon: <Upload className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />,
          label: "Upload",
          bg: "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800",
        };
      case "restore":
        return {
          icon: <RotateCcw className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />,
          label: "Restore",
          bg: "bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800",
        };
      default:
        return {
          icon: <FileText className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />,
          label: "Activity",
          bg: "bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700",
        };
    }
  };

  const formatTimestamp = (ts: number) => {
    const date = new Date(ts);
    const now = Date.now();
    const diffSec = Math.floor((now - ts) / 1000);

    let relative = "";
    if (diffSec < 60) relative = "just now";
    else if (diffSec < 3600) relative = `${Math.floor(diffSec / 60)}m ago`;
    else if (diffSec < 86400) relative = `${Math.floor(diffSec / 3600)}h ago`;
    else relative = `${Math.floor(diffSec / 86400)}d ago`;

    const fullStr = date.toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });

    return { fullStr, relative };
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl max-w-2xl w-full border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden my-auto flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-rose-600 dark:bg-rose-500 text-white flex items-center justify-center shadow-md shadow-rose-600/20">
              <Info className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                  About & System Metadata
                </h2>
                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                  {publishInfo.version}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                System telemetry, corpus metrics & activity history
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Tab Navigation */}
        <div className="flex items-center px-4 sm:px-6 pt-3 border-b border-slate-200 dark:border-slate-800 gap-2 shrink-0 bg-white dark:bg-slate-900">
          <button
            onClick={() => setActiveTab("overview")}
            className={`pb-2.5 px-3 text-xs font-bold transition-all border-b-2 flex items-center gap-1.5 cursor-pointer ${
              activeTab === "overview"
                ? "border-rose-600 text-rose-600 dark:text-rose-400"
                : "border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Corpus & Metrics</span>
          </button>
          <button
            onClick={() => setActiveTab("history")}
            className={`pb-2.5 px-3 text-xs font-bold transition-all border-b-2 flex items-center gap-1.5 cursor-pointer ${
              activeTab === "history"
                ? "border-rose-600 text-rose-600 dark:text-rose-400"
                : "border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>History Log</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-100 dark:bg-slate-800 font-extrabold">
              {historyEvents.length}
            </span>
          </button>
          <button
            onClick={() => setActiveTab("system")}
            className={`pb-2.5 px-3 text-xs font-bold transition-all border-b-2 flex items-center gap-1.5 cursor-pointer ${
              activeTab === "system"
                ? "border-rose-600 text-rose-600 dark:text-rose-400"
                : "border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
            }`}
          >
            <Cpu className="w-3.5 h-3.5" />
            <span>Publish & System Info</span>
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-6 text-slate-800 dark:text-slate-200 flex-1">
          {/* TAB 1: CORPUS & METRICS OVERVIEW */}
          {activeTab === "overview" && (
            <div className="space-y-5">
              {/* App Summary Card */}
              <div className="p-4 rounded-2xl bg-gradient-to-br from-rose-50/70 to-amber-50/40 dark:from-rose-950/20 dark:to-slate-900 border border-rose-200/70 dark:border-rose-900/40 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      {publishInfo.appName}
                    </h3>
                  </div>
                  <span className="text-xs font-mono font-bold text-rose-700 dark:text-rose-300">
                    {publishInfo.version}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Interactive Mandarin text reader, Pinyin tone segmenter, AI pronunciation coach & cross-device vocabulary sync system.
                </p>
                <div className="pt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <div className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white/80 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 font-medium">
                    {getDeviceIcon(currentDevice)}
                    <span>Current Device: <strong>{currentDevice}</strong></span>
                  </div>
                  <div className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white/80 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 font-medium">
                    <Clock className="w-3 h-3 text-slate-400" />
                    <span>Build: <strong>{publishInfo.buildId}</strong></span>
                  </div>
                </div>
              </div>

              {/* 3 Core System Metrics Cards */}
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-2.5">
                  Live Corpus Statistics
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {/* Sentences Metric */}
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
                    <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-semibold mb-1">
                      <span className="flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-blue-500" />
                        Sentences
                      </span>
                      <span className="text-[10px] text-amber-600 dark:text-amber-400 font-bold">
                        ★ {starredSentenceCount}
                      </span>
                    </div>
                    <div className="text-2xl font-black text-slate-900 dark:text-white">
                      {sentenceCount}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      {activeDocTitle}
                    </div>
                  </div>

                  {/* Saved Vocab Metric */}
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
                    <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-semibold mb-1">
                      <span className="flex items-center gap-1.5">
                        <History className="w-3.5 h-3.5 text-amber-500" />
                        Saved Vocab
                      </span>
                      <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold">
                        Notebook
                      </span>
                    </div>
                    <div className="text-2xl font-black text-amber-600 dark:text-amber-400">
                      {savedVocabCount}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Words saved across texts
                    </div>
                  </div>

                  {/* Compound Dictionary Metric */}
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
                    <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-semibold mb-1">
                      <span className="flex items-center gap-1.5">
                        <BookOpen className="w-3.5 h-3.5 text-emerald-500" />
                        Compound Dict
                      </span>
                      <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-bold">
                        Custom
                      </span>
                    </div>
                    <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
                      {compoundDictCount}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Custom segmentation rules
                    </div>
                  </div>
                </div>
              </div>

              {/* Saved Vocabulary Audit & Tracking Metrics Panel */}
              <div className="p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/80 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Bookmark className="w-4 h-4 text-amber-500" />
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                      Saved Vocabulary Audit & Tracking Metrics
                    </h4>
                  </div>
                  {lastSavedVocabActivity && (
                    <span
                      className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md border ${
                        lastSavedVocabActivity.operationType === "Export"
                          ? "bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800"
                          : "bg-sky-100 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800"
                      }`}
                    >
                      {lastSavedVocabActivity.operationType} • {lastSavedVocabActivity.termCount} Terms • Mode: {lastSavedVocabActivity.importMode ?? "N/A"}
                    </span>
                  )}
                </div>

                {lastSavedVocabActivity ? (
                  <div className="space-y-3">
                    {/* Latest Vocabulary Operation Highlight Card */}
                    <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 space-y-2.5 shadow-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`flex items-center gap-1 text-[11px] font-extrabold px-2.5 py-0.5 rounded-md border ${
                              lastSavedVocabActivity.operationType === "Export"
                                ? "bg-amber-50 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800"
                                : "bg-sky-50 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800"
                            }`}
                          >
                            {lastSavedVocabActivity.operationType === "Export" ? (
                              <Download className="w-3.5 h-3.5" />
                            ) : (
                              <Upload className="w-3.5 h-3.5" />
                            )}
                            <span>Operation: {lastSavedVocabActivity.operationType}</span>
                          </span>

                          <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 flex items-center gap-1">
                            <Hash className="w-3 h-3 text-slate-400" />
                            <span>Term Count: {lastSavedVocabActivity.termCount} terms</span>
                          </span>

                          <span
                            className={`flex items-center gap-1 text-[11px] font-extrabold px-2.5 py-0.5 rounded-md border ${
                              lastSavedVocabActivity.importMode === "merge"
                                ? "bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                                : lastSavedVocabActivity.importMode === "overwrite"
                                ? "bg-rose-50 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800"
                                : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                            }`}
                          >
                            {lastSavedVocabActivity.importMode === "merge" ? (
                              <GitMerge className="w-3.5 h-3.5" />
                            ) : lastSavedVocabActivity.importMode === "overwrite" ? (
                              <RotateCcw className="w-3.5 h-3.5" />
                            ) : (
                              <Download className="w-3.5 h-3.5" />
                            )}
                            <span>
                              Mode:{" "}
                              {lastSavedVocabActivity.importMode === "merge"
                                ? `Merge (+${lastSavedVocabActivity.addedCount ?? 0} new, ${lastSavedVocabActivity.updatedCount ?? 0} updated)`
                                : lastSavedVocabActivity.importMode === "overwrite"
                                ? "Overwrite"
                                : "N/A (Export)"}
                            </span>
                          </span>
                        </div>

                        <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500 whitespace-nowrap">
                          {formatTimestamp(lastSavedVocabActivity.timestamp).relative}
                        </span>
                      </div>

                      {/* File Name & Details */}
                      <div className="space-y-1 text-xs">
                        <div className="flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                          <FileJson className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                          <span className="text-slate-500 dark:text-slate-400 font-semibold">File Name:</span>
                          <span
                            className="font-mono font-bold text-slate-900 dark:text-white px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-700 truncate max-w-full"
                            title={lastSavedVocabActivity.fileName}
                          >
                            {lastSavedVocabActivity.fileName}
                          </span>
                        </div>
                        {lastSavedVocabActivity.details && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 pl-5 leading-relaxed">
                            {lastSavedVocabActivity.details}
                          </p>
                        )}
                      </div>

                      {/* Footer: Exact Timestamp and Device Source */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                        <div className="flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-slate-400" />
                          <span>
                            Timestamp: <strong>{formatTimestamp(lastSavedVocabActivity.timestamp).fullStr}</strong>
                          </span>
                        </div>
                        <div className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-medium">
                          {getDeviceIcon(lastSavedVocabActivity.deviceSource)}
                          <span>Device Source: <strong>{lastSavedVocabActivity.deviceSource}</strong></span>
                        </div>
                      </div>
                    </div>

                    {/* Compact Operations History Table if multiple logged */}
                    {savedVocabLogs.length > 1 && (
                      <div className="space-y-1.5 pt-1">
                        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block">
                          Recorded Saved Vocabulary Export / Import Log ({savedVocabLogs.length} events):
                        </span>
                        <div className="overflow-x-auto rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-xs">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400">
                                <th className="py-2 px-3">Operation</th>
                                <th className="py-2 px-3">Timestamp</th>
                                <th className="py-2 px-3">Term Count</th>
                                <th className="py-2 px-3">Import Mode</th>
                                <th className="py-2 px-3">File Name</th>
                                <th className="py-2 px-3">Device</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono text-[11px]">
                              {savedVocabLogs.slice(0, 10).map((log) => (
                                <tr key={log.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/50">
                                  <td className="py-2 px-3 font-sans">
                                    <span
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold ${
                                        log.operationType === "Export"
                                          ? "bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300"
                                          : "bg-sky-100 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300"
                                      }`}
                                    >
                                      {log.operationType === "Export" ? (
                                        <Download className="w-2.5 h-2.5" />
                                      ) : (
                                        <Upload className="w-2.5 h-2.5" />
                                      )}
                                      {log.operationType}
                                    </span>
                                  </td>
                                  <td className="py-2 px-3 text-slate-600 dark:text-slate-400 font-sans text-[10px]">
                                    {formatTimestamp(log.timestamp).fullStr}
                                  </td>
                                  <td className="py-2 px-3 font-bold text-slate-900 dark:text-slate-100">
                                    {log.termCount} terms
                                  </td>
                                  <td className="py-2 px-3 font-sans">
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                        log.importMode === "merge"
                                          ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                                          : log.importMode === "overwrite"
                                          ? "bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300"
                                          : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400"
                                      }`}
                                    >
                                      {log.importMode ?? "N/A"}
                                    </span>
                                  </td>
                                  <td className="py-2 px-3 font-mono text-[10px] text-slate-700 dark:text-slate-300 max-w-[150px] truncate" title={log.fileName}>
                                    {log.fileName}
                                  </td>
                                  <td className="py-2 px-3 text-[10px] text-slate-500 font-sans">
                                    {log.deviceSource}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-1">
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      No Saved Vocabulary export or import operations recorded yet
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      When you export or import saved words in the vocabulary drawer, audit metrics (operation type, timestamp, term count, import mode, and file name) will be tracked and displayed here.
                    </p>
                  </div>
                )}
              </div>

              {/* Custom Compound Word Dictionary Tracking Metrics Panel */}
              <div className="p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/80 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <BookMarked className="w-4 h-4 text-emerald-500" />
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                      Custom Compound Dictionary Tracking & Metrics
                    </h4>
                  </div>
                  {lastCompoundActivity && (
                    <span
                      className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md border ${
                        lastCompoundActivity.operationType === "Export"
                          ? "bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800"
                          : "bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                      }`}
                    >
                      {lastCompoundActivity.operationType} • {lastCompoundActivity.entryCount} Words
                    </span>
                  )}
                </div>

                {lastCompoundActivity ? (
                  <div className="space-y-3">
                    {/* Latest Operation Highlight Card */}
                    <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 space-y-2.5 shadow-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`flex items-center gap-1 text-[11px] font-extrabold px-2.5 py-0.5 rounded-md border ${
                              lastCompoundActivity.operationType === "Export"
                                ? "bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800"
                                : "bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                            }`}
                          >
                            {lastCompoundActivity.operationType === "Export" ? (
                              <Download className="w-3.5 h-3.5" />
                            ) : (
                              <RotateCcw className="w-3.5 h-3.5" />
                            )}
                            <span>Operation: {lastCompoundActivity.operationType}</span>
                          </span>

                          <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 flex items-center gap-1">
                            <Hash className="w-3 h-3 text-slate-400" />
                            <span>Entry Count: {lastCompoundActivity.entryCount} words</span>
                          </span>
                        </div>

                        <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500 whitespace-nowrap">
                          {formatTimestamp(lastCompoundActivity.timestamp).relative}
                        </span>
                      </div>

                      {/* File Name & Details */}
                      <div className="space-y-1 text-xs">
                        <div className="flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                          <FileJson className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                          <span className="text-slate-500 dark:text-slate-400 font-semibold">File Name:</span>
                          <span
                            className="font-mono font-bold text-slate-900 dark:text-white px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-700 truncate max-w-full"
                            title={lastCompoundActivity.fileName}
                          >
                            {lastCompoundActivity.fileName}
                          </span>
                        </div>
                        {lastCompoundActivity.details && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 pl-5 leading-relaxed">
                            {lastCompoundActivity.details}
                          </p>
                        )}
                      </div>

                      {/* Footer: Exact Timestamp and Device Source */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                        <div className="flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-slate-400" />
                          <span>
                            Timestamp: <strong>{formatTimestamp(lastCompoundActivity.timestamp).fullStr}</strong>
                          </span>
                        </div>
                        <div className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-medium">
                          {getDeviceIcon(lastCompoundActivity.deviceSource)}
                          <span>Device Source: <strong>{lastCompoundActivity.deviceSource}</strong></span>
                        </div>
                      </div>
                    </div>

                    {/* Compact Operations History Table if multiple logged */}
                    {compoundLogs.length > 1 && (
                      <div className="space-y-1.5 pt-1">
                        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block">
                          Recorded Dictionary Export / Import Log ({compoundLogs.length} events):
                        </span>
                        <div className="overflow-x-auto rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-xs">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400">
                                <th className="py-2 px-3">Operation Type</th>
                                <th className="py-2 px-3">Entry Count</th>
                                <th className="py-2 px-3">File Name</th>
                                <th className="py-2 px-3">Timestamp</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium">
                              {compoundLogs.map((log) => (
                                <tr key={log.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                                  <td className="py-2 px-3 whitespace-nowrap">
                                    <span
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold ${
                                        log.operationType === "Export"
                                          ? "bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300"
                                          : "bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300"
                                      }`}
                                    >
                                      {log.operationType === "Export" ? (
                                        <Download className="w-3 h-3" />
                                      ) : (
                                        <RotateCcw className="w-3 h-3" />
                                      )}
                                      {log.operationType}
                                    </span>
                                  </td>
                                  <td className="py-2 px-3 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                                    {log.entryCount} entries
                                  </td>
                                  <td
                                    className="py-2 px-3 font-mono text-[11px] text-slate-700 dark:text-slate-300 truncate max-w-[170px]"
                                    title={log.fileName}
                                  >
                                    {log.fileName}
                                  </td>
                                  <td className="py-2 px-3 text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                    {formatTimestamp(log.timestamp).fullStr}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-xs text-slate-500 dark:text-slate-400 py-1 leading-relaxed">
                    No Custom Compound Word Dictionary export or import operations recorded yet. When you export or import compound entries in the dictionary modal, metrics (operation type, timestamp, entry count, and file name) will be logged and displayed here.
                  </div>
                )}
              </div>

              {/* Last Manually Updated Sentence Section */}
              <div className="p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/80 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Edit3 className="w-4 h-4 text-rose-500" />
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                      Last Manually Updated Sentence
                    </h4>
                  </div>
                  {lastSentenceUpdate && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                      {lastSentenceUpdate.fieldLabel}
                    </span>
                  )}
                </div>

                {lastSentenceUpdate ? (
                  <div className="space-y-2 text-xs">
                    <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 font-serif text-sm font-medium text-slate-900 dark:text-slate-100">
                      "{lastSentenceUpdate.sentenceText}"
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
                      <div className="flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" />
                        <span>
                          {formatTimestamp(lastSentenceUpdate.timestamp).fullStr} (
                          <strong>{formatTimestamp(lastSentenceUpdate.timestamp).relative}</strong>)
                        </span>
                      </div>
                      <div className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-medium">
                        {getDeviceIcon(lastSentenceUpdate.deviceSource)}
                        <span>Device Source: <strong>{lastSentenceUpdate.deviceSource}</strong></span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="text-xs text-slate-500 dark:text-slate-400 py-1">
                    No manual sentence modifications (pinyin, translation, notes, or text edits) recorded yet in this session. Edits made in the reader will be tracked here with timestamps and device source.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: BACKUP / UPLOAD / RESTORE / COMPOUND DICT HISTORY LOG */}
          {activeTab === "history" && (
            <div className="space-y-4">
              {/* History Filter Bar & Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700 text-xs">
                  <button
                    onClick={() => setHistoryFilter("all")}
                    className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                      historyFilter === "all"
                        ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs"
                        : "text-slate-500 hover:text-slate-900 dark:text-slate-400"
                    }`}
                  >
                    All ({historyEvents.length})
                  </button>
                  <button
                    onClick={() => setHistoryFilter("backup")}
                    className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                      historyFilter === "backup"
                        ? "bg-indigo-600 text-white shadow-xs"
                        : "text-slate-500 hover:text-slate-900 dark:text-slate-400"
                    }`}
                  >
                    Backups ({historyEvents.filter((e) => e.type === "backup").length})
                  </button>
                  <button
                    onClick={() => setHistoryFilter("upload")}
                    className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                      historyFilter === "upload"
                        ? "bg-emerald-600 text-white shadow-xs"
                        : "text-slate-500 hover:text-slate-900 dark:text-slate-400"
                    }`}
                  >
                    Uploads ({historyEvents.filter((e) => e.type === "upload").length})
                  </button>
                  <button
                    onClick={() => setHistoryFilter("restore")}
                    className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                      historyFilter === "restore"
                        ? "bg-amber-600 text-white shadow-xs"
                        : "text-slate-500 hover:text-slate-900 dark:text-slate-400"
                    }`}
                  >
                    Restores ({historyEvents.filter((e) => e.type === "restore").length})
                  </button>
                  <button
                    onClick={() => setHistoryFilter("vocab")}
                    className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                      historyFilter === "vocab"
                        ? "bg-amber-600 text-white shadow-xs"
                        : "text-slate-500 hover:text-slate-900 dark:text-slate-400"
                    }`}
                  >
                    Vocabulary (
                    {
                      historyEvents.filter(
                        (e) =>
                          e.type === "vocab_export" ||
                          e.type === "vocab_import" ||
                          e.actionName.toLowerCase().includes("saved vocab") ||
                          e.actionName.toLowerCase().includes("vocabulary")
                      ).length
                    }
                    )
                  </button>
                  <button
                    onClick={() => setHistoryFilter("compound")}
                    className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                      historyFilter === "compound"
                        ? "bg-rose-600 text-white shadow-xs"
                        : "text-slate-500 hover:text-slate-900 dark:text-slate-400"
                    }`}
                  >
                    Compound Dict (
                    {
                      historyEvents.filter(
                        (e) =>
                          e.type === "compound_export" ||
                          e.type === "compound_import" ||
                          (e.actionName.toLowerCase().includes("compound") &&
                            !e.actionName.toLowerCase().includes("saved vocab"))
                      ).length
                    }
                    )
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    onClick={handleRefresh}
                    className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                    title="Refresh History"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={handleExportHistory}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                    title="Export history log as CSV (.csv)"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>{copiedHistory ? "Downloaded!" : "Export Log"}</span>
                  </button>
                  {historyEvents.length > 0 && (
                    <>
                      {showClearConfirm ? (
                        <div className="flex items-center gap-1.5 bg-rose-50 dark:bg-rose-950/70 p-1 rounded-lg border border-rose-200 dark:border-rose-800 animate-in fade-in">
                          <span className="text-[10px] font-bold text-rose-700 dark:text-rose-300 px-1">
                            Clear log?
                          </span>
                          <button
                            id="btn-confirm-clear-history"
                            onClick={handleConfirmClearHistory}
                            className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold transition-colors cursor-pointer"
                          >
                            Yes
                          </button>
                          <button
                            id="btn-cancel-clear-history"
                            onClick={() => setShowClearConfirm(false)}
                            className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 text-[10px] font-semibold transition-colors cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          id="btn-trigger-clear-history"
                          onClick={() => setShowClearConfirm(true)}
                          className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-xs font-semibold transition-colors cursor-pointer"
                          title="Clear History Log"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* History Event List */}
              {filteredHistory.length === 0 ? (
                <div className="p-8 text-center rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-2">
                  <History className="w-8 h-8 text-slate-400 mx-auto opacity-60" />
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No activity logs recorded for this category yet.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredHistory.map((evt) => {
                    const badge = getEventBadge(evt);
                    const timeInfo = formatTimestamp(evt.timestamp);

                    return (
                      <div
                        key={evt.id}
                        className="p-3 sm:p-3.5 rounded-xl bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 space-y-2 transition-all hover:border-slate-300 dark:hover:border-slate-600"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-md border ${badge.bg}`}
                            >
                              {badge.icon}
                              <span>{badge.label}</span>
                            </span>
                            <span className="font-bold text-xs text-slate-900 dark:text-white">
                              {evt.actionName}
                            </span>
                            {evt.entryCount !== undefined && (
                              <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 flex items-center gap-1">
                                <Hash className="w-2.5 h-2.5 text-slate-500" />
                                <span>{evt.entryCount} entries</span>
                              </span>
                            )}
                            {evt.importMode && (
                              <span
                                className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded flex items-center gap-1 ${
                                  evt.importMode === "merge"
                                    ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                                    : evt.importMode === "overwrite"
                                    ? "bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300"
                                    : "bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300"
                                }`}
                              >
                                {evt.importMode === "merge" ? (
                                  <GitMerge className="w-2.5 h-2.5" />
                                ) : evt.importMode === "overwrite" ? (
                                  <RotateCcw className="w-2.5 h-2.5" />
                                ) : (
                                  <Download className="w-2.5 h-2.5" />
                                )}
                                <span>Mode: {evt.importMode}</span>
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500 whitespace-nowrap">
                            {timeInfo.relative}
                          </span>
                        </div>

                        {/* File Name & Details */}
                        <div className="space-y-1">
                          <div className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
                            <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="font-semibold text-slate-500 dark:text-slate-400">File:</span>
                            <span className="font-mono font-semibold truncate" title={evt.fileName}>
                              {evt.fileName}
                            </span>
                          </div>
                          {evt.details && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 pl-5 leading-relaxed">
                              {evt.details}
                            </p>
                          )}
                        </div>

                        {/* Metadata Footer: Timestamp & PC/Mobile Source */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/60 dark:border-slate-700/60 text-[10px] text-slate-400 dark:text-slate-500">
                          <div className="flex items-center gap-1">
                            <Clock className="w-3 h-3 text-slate-400" />
                            <span>{timeInfo.fullStr}</span>
                          </div>
                          <div className="flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-medium text-slate-600 dark:text-slate-300">
                            {getDeviceIcon(evt.deviceSource)}
                            <span>Source: <strong>{evt.deviceSource}</strong></span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: APP VERSION & SYSTEM SPECS */}
          {activeTab === "system" && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-500" />
                  Application & Publish Specifications
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                    <span className="text-[10px] text-slate-400 block font-semibold">Application Name</span>
                    <span className="font-bold text-slate-900 dark:text-white">{publishInfo.appName}</span>
                  </div>

                  <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                    <span className="text-[10px] text-slate-400 block font-semibold">Version & Release</span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {publishInfo.version} ({publishInfo.publishDate})
                    </span>
                  </div>

                  <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                    <span className="text-[10px] text-slate-400 block font-semibold">Build Tag</span>
                    <span className="font-mono text-xs text-rose-600 dark:text-rose-400 font-bold">{publishInfo.buildId}</span>
                  </div>

                  <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                    <span className="text-[10px] text-slate-400 block font-semibold">Runtime Stack</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200">{publishInfo.runtimeStack}</span>
                  </div>

                  <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 sm:col-span-2">
                    <span className="text-[10px] text-slate-400 block font-semibold">Speech Engine & TTS</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200">{publishInfo.speechEngine}</span>
                  </div>

                  <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 sm:col-span-2">
                    <span className="text-[10px] text-slate-400 block font-semibold">Pinyin Segmentation & Rules Engine</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200">{publishInfo.pinyinEngine}</span>
                  </div>

                  <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 sm:col-span-2">
                    <span className="text-[10px] text-slate-400 block font-semibold">AI Coaching Engine</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200">{publishInfo.aiEngine}</span>
                  </div>
                </div>
              </div>

              {/* Client Hardware & Environment Diagnostics */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <Monitor className="w-4 h-4 text-blue-500" />
                  Client Environment Diagnostics
                </h4>
                <div className="space-y-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                  <div className="flex justify-between py-1 border-b border-slate-200/60 dark:border-slate-700/60">
                    <span className="text-slate-400">Detected Device Source:</span>
                    <strong className="text-slate-800 dark:text-slate-100">{currentDevice}</strong>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-200/60 dark:border-slate-700/60">
                    <span className="text-slate-400">Screen Viewport:</span>
                    <span className="font-mono">
                      {typeof window !== "undefined" ? `${window.innerWidth} x ${window.innerHeight} px` : "N/A"}
                    </span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-200/60 dark:border-slate-700/60">
                    <span className="text-slate-400">Touch Capability:</span>
                    <span>
                      {typeof window !== "undefined" && ("ontouchstart" in window || navigator.maxTouchPoints > 0)
                        ? "Supported (Touch Device)"
                        : "Pointer / Mouse (Desktop)"}
                    </span>
                  </div>
                  <div className="flex justify-between py-1">
                    <span className="text-slate-400">User Agent:</span>
                    <span className="font-mono text-[10px] text-slate-500 truncate max-w-[280px] sm:max-w-md" title={typeof navigator !== "undefined" ? navigator.userAgent : ""}>
                      {typeof navigator !== "undefined" ? navigator.userAgent : "N/A"}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="p-4 sm:p-5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 flex items-center justify-between shrink-0">
          <div className="text-[11px] text-slate-400 font-medium flex items-center gap-1">
            <span>Mandarin Reader • Built with AI Studio</span>
          </div>
          <button
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 text-xs font-bold transition-all shadow-sm cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
