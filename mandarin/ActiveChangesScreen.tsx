import React, { useState, useEffect, useMemo } from "react";
import {
  Save,
  Check,
  Layers,
  Tag,
  Clock,
  Trash2,
  Search,
  Filter,
  ExternalLink,
  FileSpreadsheet,
  Calendar,
  BookOpen,
  RotateCcw,
  CheckCircle2,
  PlusCircle,
  Edit3,
  MinusCircle,
  X,
} from "lucide-react";
import {
  ChapterModification,
  getChapterModifications,
  getPermanentChapterChangeLogs,
  saveChapterModifications,
  clearPermanentChapterChangeLogs,
  deleteChapterModificationById,
  deleteChapterModificationsByIds,
  exportChapterModificationsToCSV,
  stripChapterFromDescription,
  CHAPTER_MODS_EVENT,
  CHAPTER_MODS_SAVED_EVENT,
  PERMANENT_CHAPTER_LOGS_EVENT,
} from "../utils/chapterChangesTracker";
import { pinyin as getPinyinPro } from "pinyin-pro";

export interface ActiveChangesScreenProps {
  isOpen?: boolean;
  onClose?: () => void;
  onExit?: () => void;
  onCommitSave?: () => void;
  onNavigateToSentence?: (sentenceId: string) => void;
  documentTitle?: string;
  isDarkMode?: boolean;
}

/**
 * Active Changes Modal Overlay.
 * Matches presentation pattern used by Audio Synchronize and Custom Compound Dictionary modals.
 * Displays real-time chapter modifications, permanent audit history, filtering, CSV export, and sentence navigation.
 */
export const ActiveChangesScreen: React.FC<ActiveChangesScreenProps> = ({
  isOpen = true,
  onClose,
  onExit,
  onCommitSave,
  onNavigateToSentence,
  documentTitle = "Mandarin Reader",
  isDarkMode = false,
}) => {
  const [activeMods, setActiveMods] = useState<ChapterModification[]>(() =>
    getChapterModifications()
  );
  const [permanentLogs, setPermanentLogs] = useState<ChapterModification[]>(() =>
    getPermanentChapterChangeLogs()
  );
  const [activeTab, setActiveTab] = useState<"all" | "active" | "permanent">("all");
  const [filterType, setFilterType] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [sortBy, setSortBy] = useState<"newest" | "oldest">("newest");
  const [isSavedRecently, setIsSavedRecently] = useState<boolean>(false);
  const [showClearConfirmModal, setShowClearConfirmModal] = useState<boolean>(false);
  const [showBatchDeleteConfirmModal, setShowBatchDeleteConfirmModal] = useState<boolean>(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [notificationMessage, setNotificationMessage] = useState<string | null>(null);

  const handleClose = () => {
    if (onClose) onClose();
    if (onExit) onExit();
  };

  // Close modal on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        handleClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  // Synchronize logs from events & storage
  useEffect(() => {
    const handleModsChanged = (e: any) => {
      const updated = e.detail?.modifications ?? getChapterModifications();
      setActiveMods(updated);
    };

    const handleSaved = () => {
      setIsSavedRecently(true);
      setActiveMods([]);
      setPermanentLogs(getPermanentChapterChangeLogs());
      setNotificationMessage("All chapter modifications successfully committed and saved.");
      setTimeout(() => {
        setIsSavedRecently(false);
        setNotificationMessage(null);
      }, 3500);
    };

    const handlePermLogsChanged = (e: any) => {
      const logs = e.detail?.logs ?? getPermanentChapterChangeLogs();
      setPermanentLogs(logs);
    };

    window.addEventListener(CHAPTER_MODS_EVENT, handleModsChanged);
    window.addEventListener(CHAPTER_MODS_SAVED_EVENT, handleSaved);
    window.addEventListener(PERMANENT_CHAPTER_LOGS_EVENT, handlePermLogsChanged);

    return () => {
      window.removeEventListener(CHAPTER_MODS_EVENT, handleModsChanged);
      window.removeEventListener(CHAPTER_MODS_SAVED_EVENT, handleSaved);
      window.removeEventListener(PERMANENT_CHAPTER_LOGS_EVENT, handlePermLogsChanged);
    };
  }, []);

  // Merge items based on selected tab
  const baseItems = useMemo(() => {
    if (activeTab === "active") {
      return activeMods;
    }
    if (activeTab === "permanent") {
      return permanentLogs;
    }
    // "all": Deduplicate by ID, prioritizing active item state
    const map = new Map<string, ChapterModification>();
    permanentLogs.forEach((item) => map.set(item.id, item));
    activeMods.forEach((item) => map.set(item.id, item));
    return Array.from(map.values());
  }, [activeTab, activeMods, permanentLogs]);

  // Statistics
  const stats = useMemo(() => {
    const allUniqueMap = new Map<string, ChapterModification>();
    permanentLogs.forEach((item) => allUniqueMap.set(item.id, item));
    activeMods.forEach((item) => allUniqueMap.set(item.id, item));
    const all = Array.from(allUniqueMap.values());

    const pendingCount = activeMods.length;
    const additionsCount = all.filter((i) => i.type === "addition").length;
    const editsCount = all.filter((i) => i.type === "edit").length;
    const removalsCount = all.filter((i) => i.type === "removal").length;
    const updatesCount = all.filter((i) => i.type === "update").length;

    const chaptersSet = new Set<string>();
    all.forEach((i) => {
      if (i.chapter) chaptersSet.add(i.chapter);
    });

    return {
      totalAll: all.length,
      pendingCount,
      permanentCount: permanentLogs.length,
      additionsCount,
      editsCount,
      removalsCount,
      updatesCount,
      chaptersCount: chaptersSet.size,
    };
  }, [activeMods, permanentLogs]);

  // Filtered and sorted items
  const filteredItems = useMemo(() => {
    let result = [...baseItems];

    if (filterType !== "all") {
      result = result.filter((item) => item.type === filterType);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter((item) => {
        const cleanDesc = stripChapterFromDescription(item.description).toLowerCase();
        const descMatch =
          item.description.toLowerCase().includes(q) || cleanDesc.includes(q);
        const chapterMatch = item.chapter.toLowerCase().includes(q);
        const textMatch = item.sentenceText?.toLowerCase().includes(q) ?? false;
        const cardMatch =
          item.sentenceCardNumber !== undefined &&
          String(item.sentenceCardNumber).toLowerCase().includes(q);
        return descMatch || chapterMatch || textMatch || cardMatch;
      });
    }

    result.sort((a, b) => {
      if (sortBy === "newest") {
        return b.timestamp - a.timestamp;
      }
      return a.timestamp - b.timestamp;
    });

    return result;
  }, [baseItems, filterType, searchQuery, sortBy]);

  // Selection calculations & helpers
  const selectedItems = useMemo(
    () => baseItems.filter((item) => selectedIds.has(item.id)),
    [baseItems, selectedIds]
  );
  const selectedCount = selectedItems.length;

  const isAllSelected =
    filteredItems.length > 0 && filteredItems.every((item) => selectedIds.has(item.id));
  const isSomeSelected =
    filteredItems.some((item) => selectedIds.has(item.id));

  const toggleSelectItem = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        filteredItems.forEach((item) => next.delete(item.id));
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        filteredItems.forEach((item) => next.add(item.id));
        return next;
      });
    }
  };

  const deselectAll = () => {
    setSelectedIds(new Set());
  };

  // Save changes handler
  const handleSaveAll = () => {
    saveChapterModifications(() => {
      if (onCommitSave) onCommitSave();
    });
    setIsSavedRecently(true);
    setPermanentLogs(getPermanentChapterChangeLogs());
    setNotificationMessage("All chapter modifications successfully saved and permanently committed.");
    setTimeout(() => {
      setIsSavedRecently(false);
      setNotificationMessage(null);
    }, 3500);
  };

  // Export CSV handler
  const handleExportCSV = () => {
    const recordsToExport =
      filteredItems.length > 0 ? filteredItems : baseItems.length > 0 ? baseItems : activeMods;
    if (recordsToExport.length === 0) return;

    exportChapterModificationsToCSV(recordsToExport, "Chapter-Updates.csv");
    setNotificationMessage(
      `Exported ${recordsToExport.length} chapter update${
        recordsToExport.length === 1 ? "" : "s"
      } with Sentence Card Numbers to Chapter-Updates.csv`
    );
    setTimeout(() => setNotificationMessage(null), 3500);
  };

  const [itemToDelete, setItemToDelete] = useState<ChapterModification | null>(null);

  // Helper to render Hanzi with prominent visual spacing between Hanzi and Pinyin text on modification cards
  const renderHanziWithPinyin = (text?: string, isItalic = false): React.ReactNode => {
    if (!text) return "";
    const cleanText = stripChapterFromDescription(text);
    const parts = cleanText.split(/([\u4e00-\u9fa5]+)/g);
    if (parts.length === 1 && !/[\u4e00-\u9fa5]/.test(cleanText)) {
      return cleanText;
    }

    return (
      <span className="inline">
        {parts.map((part, index) => {
          if (!part) return null;
          if (/[\u4e00-\u9fa5]+/.test(part)) {
            let py = "";
            try {
              py = getPinyinPro(part, { toneType: "symbol", type: "string" }).trim();
            } catch {
              py = "";
            }
            if (py) {
              return (
                <span
                  key={index}
                  className="inline-flex items-baseline flex-wrap align-middle mx-1.5 first:ml-0 last:mr-0"
                >
                  <span className={`font-semibold ${isItalic ? "italic" : ""} tracking-normal`}>
                    {part}
                  </span>
                  {/* Distinct visual spacing and styling between Hanzi and Pinyin */}
                  <span className="ml-2.5 mr-2 inline-flex items-center px-1.5 py-0.5 rounded-md bg-amber-100/80 dark:bg-amber-950/60 border border-amber-300/60 dark:border-amber-700/60 text-amber-900 dark:text-amber-200 font-sans not-italic text-[0.85em] font-medium tracking-wide shadow-2xs select-text">
                    ({py})
                  </span>
                </span>
              );
            }
            return (
              <span key={index} className={`font-semibold ${isItalic ? "italic" : ""}`}>
                {part}
              </span>
            );
          }
          return (
            <span key={index} className={isItalic ? "italic" : ""}>
              {part}
            </span>
          );
        })}
      </span>
    );
  };

  // Helper string formatter with visual spacing and chapter stripped
  const formatHanziWithPinyin = (text?: string): string => {
    if (!text) return "";
    const cleanText = stripChapterFromDescription(text);
    return cleanText.replace(/[\u4e00-\u9fa5]+/g, (match) => {
      try {
        const py = getPinyinPro(match, { toneType: "symbol", type: "string" }).trim();
        return py ? `${match}   (${py})  ` : match;
      } catch {
        return match;
      }
    });
  };

  // Delete individual entry handler
  const handleDeleteEntry = (item: ChapterModification) => {
    deleteChapterModificationById(item.id);
    setActiveMods((prev) => prev.filter((m) => m.id !== item.id));
    setPermanentLogs((prev) => prev.filter((m) => m.id !== item.id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(item.id);
      return next;
    });
    setItemToDelete(null);
    const cleanDesc = stripChapterFromDescription(item.description);
    setNotificationMessage(
      `Deleted modification entry "${cleanDesc.slice(0, 35)}${cleanDesc.length > 35 ? "..." : ""}"`
    );
    setTimeout(() => setNotificationMessage(null), 3000);
  };

  // Batch delete selected entries handler
  const handleBatchDelete = () => {
    const idsToDelete = Array.from(selectedIds);
    if (idsToDelete.length === 0) return;

    deleteChapterModificationsByIds(idsToDelete);
    const idSet = new Set(idsToDelete);
    setActiveMods((prev) => prev.filter((m) => !idSet.has(m.id)));
    setPermanentLogs((prev) => prev.filter((m) => !idSet.has(m.id)));
    const count = idsToDelete.length;
    setSelectedIds(new Set());
    setShowBatchDeleteConfirmModal(false);

    setNotificationMessage(
      `Successfully deleted ${count} modification ${count === 1 ? "entry" : "entries"}.`
    );
    setTimeout(() => setNotificationMessage(null), 3500);
  };

  // Clear permanent history handler
  const handleClearHistory = () => {
    clearPermanentChapterChangeLogs();
    setPermanentLogs([]);
    setSelectedIds((prev) => {
      const activeIds = new Set(activeMods.map((m) => m.id));
      const next = new Set<string>();
      prev.forEach((id) => {
        if (activeIds.has(id)) next.add(id);
      });
      return next;
    });
    setShowClearConfirmModal(false);
    setNotificationMessage("Permanent chapter update history cleared.");
    setTimeout(() => setNotificationMessage(null), 3500);
  };

  if (!isOpen) return null;

  return (
    <div
      id="active-changes-modal"
      data-testid="active-changes-modal"
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 md:p-6 overflow-y-auto animate-in fade-in duration-200"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        id="active-changes-modal-card"
        data-testid="active-changes-modal-card"
        className="w-full max-w-5xl bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col max-h-[92vh] sm:max-h-[90vh] overflow-hidden relative text-slate-900 dark:text-slate-100 my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/90 flex items-center justify-between gap-3 shrink-0">
          {/* Left: Screen Title & Icon */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 border border-amber-500/20">
              <Layers className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base md:text-lg font-bold text-slate-900 dark:text-slate-100 leading-tight">
                Active Changes
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                Detailed breakdown and audit for chapter edits, additions, and sentence card modifications
              </p>
            </div>
          </div>

          {/* Right: Actions (Save #, Close X) */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Save # button */}
            {activeMods.length > 0 && (
              <button
                type="button"
                id="btn-active-changes-save"
                data-testid="btn-active-changes-save"
                onClick={handleSaveAll}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 active:scale-95 text-white font-bold text-xs shadow-sm transition-all cursor-pointer"
                title="Save and commit pending chapter modifications"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save</span>
                <span className="px-1.5 py-0.2 rounded-full bg-amber-700/80 text-[10px]">
                  {activeMods.length}
                </span>
              </button>
            )}

            {/* Close X button */}
            <button
              type="button"
              id="btn-active-changes-close"
              data-testid="btn-active-changes-close"
              onClick={handleClose}
              className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              aria-label="Close Active Changes modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Live Notification Bar */}
        {(notificationMessage || isSavedRecently) && (
          <div className="bg-emerald-500/15 border-b border-emerald-400 dark:border-emerald-600/50 px-4 py-2 text-xs font-semibold text-emerald-900 dark:text-emerald-200 flex items-center justify-between">
            <div className="flex items-center gap-2 w-full">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>{notificationMessage || "All modifications saved successfully!"}</span>
            </div>
          </div>
        )}

        {/* Scrollable Modal Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* Metric Cards Overview */}
          <section aria-label="Chapter Update Statistics" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {/* Card: Total Tracked */}
            <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs">
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-medium mb-1">
                <span>Total Updates</span>
                <Layers className="w-3.5 h-3.5 text-slate-400" />
              </div>
              <div className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">
                {stats.totalAll}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">Across all chapters</div>
            </div>

            {/* Card: Active Pending */}
            <div
              className={`p-3.5 rounded-2xl border shadow-2xs transition-all ${
                stats.pendingCount > 0
                  ? "bg-amber-500/10 border-amber-300 dark:border-amber-700/60"
                  : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800"
              }`}
            >
              <div className="flex items-center justify-between text-amber-700 dark:text-amber-400 text-xs font-medium mb-1">
                <span>Unsaved Pending</span>
                <Clock className="w-3.5 h-3.5" />
              </div>
              <div className="text-xl sm:text-2xl font-black text-amber-600 dark:text-amber-400">
                {stats.pendingCount}
              </div>
              <div className="text-[10px] text-amber-700/80 dark:text-amber-400/80 mt-0.5">
                {stats.pendingCount > 0 ? "Requires Save" : "All saved"}
              </div>
            </div>

            {/* Card: Additions */}
            <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs">
              <div className="flex items-center justify-between text-emerald-600 dark:text-emerald-400 text-xs font-medium mb-1">
                <span>Additions</span>
                <PlusCircle className="w-3.5 h-3.5" />
              </div>
              <div className="text-xl sm:text-2xl font-black text-emerald-600 dark:text-emerald-400">
                {stats.additionsCount}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">New cards created</div>
            </div>

            {/* Card: Edits */}
            <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs">
              <div className="flex items-center justify-between text-blue-600 dark:text-blue-400 text-xs font-medium mb-1">
                <span>Edits</span>
                <Edit3 className="w-3.5 h-3.5" />
              </div>
              <div className="text-xl sm:text-2xl font-black text-blue-600 dark:text-blue-400">
                {stats.editsCount}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">Text & pinyin fixes</div>
            </div>

            {/* Card: Removals */}
            <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs">
              <div className="flex items-center justify-between text-rose-600 dark:text-rose-400 text-xs font-medium mb-1">
                <span>Removals</span>
                <MinusCircle className="w-3.5 h-3.5" />
              </div>
              <div className="text-xl sm:text-2xl font-black text-rose-600 dark:text-rose-400">
                {stats.removalsCount}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">Sentences removed</div>
            </div>

            {/* Card: Chapters */}
            <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs">
              <div className="flex items-center justify-between text-purple-600 dark:text-purple-400 text-xs font-medium mb-1">
                <span>Chapters</span>
                <BookOpen className="w-3.5 h-3.5" />
              </div>
              <div className="text-xl sm:text-2xl font-black text-purple-600 dark:text-purple-400">
                {stats.chaptersCount}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">Chapters modified</div>
            </div>
          </section>

          {/* Tab & Controls Bar */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-2xs space-y-3.5">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              {/* View Tabs */}
              <div className="flex items-center gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 self-start">
                <button
                  type="button"
                  id="tab-active-changes-all"
                  data-testid="tab-active-changes-all"
                  onClick={() => setActiveTab("all")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    activeTab === "all"
                      ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  All Updates ({stats.totalAll})
                </button>
                <button
                  type="button"
                  id="tab-active-changes-active"
                  data-testid="tab-active-changes-active"
                  onClick={() => setActiveTab("active")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                    activeTab === "active"
                      ? "bg-amber-500 text-white shadow-2xs"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  <span>Active Unsaved</span>
                  {stats.pendingCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-white/20 font-extrabold">
                      {stats.pendingCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  id="tab-active-changes-permanent"
                  data-testid="tab-active-changes-permanent"
                  onClick={() => setActiveTab("permanent")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    activeTab === "permanent"
                      ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  Permanent History ({stats.permanentCount})
                </button>
              </div>

              {/* Quick Actions (Export CSV, Clear History) */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  id="btn-active-changes-export-csv"
                  data-testid="btn-active-changes-export-csv"
                  onClick={handleExportCSV}
                  disabled={filteredItems.length === 0}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 text-xs font-bold border border-emerald-300/80 dark:border-emerald-700 transition-all cursor-pointer disabled:opacity-50"
                  title="Export current view to Chapter-Updates.csv"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Export CSV ({filteredItems.length})</span>
                </button>

                {permanentLogs.length > 0 && (
                  <button
                    type="button"
                    id="btn-active-changes-clear-history"
                    data-testid="btn-active-changes-clear-history"
                    onClick={() => setShowClearConfirmModal(true)}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-rose-700 dark:text-rose-300 text-xs font-bold border border-rose-200 dark:border-rose-800 transition-all cursor-pointer"
                    title="Clear permanent historical change logs"
                  >
                    <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                    <span>Clear History</span>
                  </button>
                )}
              </div>
            </div>

            {/* Search & Type Filter Row */}
            <div className="flex flex-col sm:flex-row items-center gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              {/* Search Input */}
              <div className="relative flex-1 w-full">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search description, Chinese text, chapter, or Card #..."
                  className="w-full pl-9 pr-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs focus:outline-hidden focus:ring-2 focus:ring-amber-500 text-slate-900 dark:text-white"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                )}
              </div>

              {/* Type Filter Pills */}
              <div className="flex items-center gap-1.5 overflow-x-auto w-full sm:w-auto pb-1 sm:pb-0">
                <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider pl-1 shrink-0">
                  Type:
                </span>
                {(["all", "addition", "edit", "removal", "update"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setFilterType(t)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold capitalize transition-all cursor-pointer shrink-0 ${
                      filterType === t
                        ? "bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-2xs"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    }`}
                  >
                    {t}
                  </button>
                ))}

                {/* Sort Newest/Oldest */}
                <button
                  type="button"
                  onClick={() => setSortBy((prev) => (prev === "newest" ? "oldest" : "newest"))}
                  className="px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer ml-auto shrink-0 flex items-center gap-1"
                  title={`Sorted by ${sortBy}. Click to reverse order.`}
                >
                  <Calendar className="w-3 h-3" />
                  <span className="capitalize">{sortBy}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Change Logs List Table */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xs overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5 bg-slate-50/50 dark:bg-slate-800/30">
              <div className="flex items-center gap-3 min-w-0">
                {filteredItems.length > 0 && (
                  <label
                    htmlFor="toggle-select-all"
                    className="inline-flex items-center gap-2 cursor-pointer select-none group py-0.5"
                    title={isAllSelected ? "Deselect all entries" : "Select all entries"}
                  >
                    <input
                      type="checkbox"
                      id="toggle-select-all"
                      data-testid="toggle-select-all"
                      checked={isAllSelected}
                      ref={(el) => {
                        if (el) {
                          el.indeterminate = !isAllSelected && isSomeSelected;
                        }
                      }}
                      onChange={toggleSelectAll}
                      className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-amber-600 focus:ring-amber-500 dark:bg-slate-800 cursor-pointer accent-amber-600"
                    />
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200 group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors">
                      Select All
                    </span>
                  </label>
                )}
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-2">
                  <span className="hidden sm:inline">Modifications</span>
                  <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-[11px]">
                    {filteredItems.length} records
                  </span>
                </h2>
                {selectedCount > 0 && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 font-bold text-[11px] animate-in fade-in">
                    <Check className="w-3 h-3" />
                    <span>{selectedCount} selected</span>
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {selectedCount > 0 && (
                  <>
                    <button
                      type="button"
                      id="btn-active-changes-delete-selected"
                      data-testid="btn-active-changes-delete-selected"
                      onClick={() => setShowBatchDeleteConfirmModal(true)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 active:scale-95 text-white font-bold text-xs shadow-xs transition-all cursor-pointer animate-in fade-in"
                      title={`Delete ${selectedCount} selected modification ${selectedCount === 1 ? "entry" : "entries"}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete Selected ({selectedCount})</span>
                    </button>
                    <button
                      type="button"
                      id="btn-active-changes-deselect-all"
                      data-testid="btn-active-changes-deselect-all"
                      onClick={deselectAll}
                      className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer underline text-[11px]"
                    >
                      Deselect
                    </button>
                  </>
                )}
                {selectedCount === 0 && (
                  <span className="text-[11px] text-slate-400 hidden sm:inline">
                    CSV includes Sentence Card Number column
                  </span>
                )}
              </div>
            </div>

            {filteredItems.length === 0 ? (
              <div className="py-16 px-4 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-amber-500/10 text-amber-500 flex items-center justify-center mx-auto">
                  <Layers className="w-6 h-6" />
                </div>
                <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                  {searchQuery || filterType !== "all"
                    ? "No matching chapter updates found"
                    : "No chapter modifications recorded yet"}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                  {searchQuery || filterType !== "all"
                    ? "Try clearing your search query or choosing a different modification type filter."
                    : "When you edit sentences, add new cards, adjust pinyin, or delete sentences in a chapter, all changes will be tracked and displayed here."}
                </p>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={handleClose}
                    className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-all cursor-pointer shadow-sm"
                  >
                    Return to Text Reader
                  </button>
                </div>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredItems.map((item) => {
                  const isSelected = selectedIds.has(item.id);
                  return (
                    <div
                      key={item.id}
                      className={`p-3.5 sm:p-4 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        isSelected
                          ? "bg-amber-50/80 dark:bg-amber-950/25 border-l-4 border-l-amber-500"
                          : "hover:bg-slate-50/70 dark:hover:bg-slate-800/40 border-l-4 border-l-transparent"
                      }`}
                    >
                      {/* Left Column: Row Checkbox, Type Badge, Card #, Description & Text snippet */}
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        {/* Multi-choice selection row checkbox */}
                        <div className="shrink-0 mt-1 flex items-center">
                          <input
                            type="checkbox"
                            id={`checkbox-mod-${item.id}`}
                            data-testid={`checkbox-mod-${item.id}`}
                            aria-label={`Select modification for ${item.sentenceCardNumber ? `Sentence Card #${item.sentenceCardNumber}` : item.chapter || item.id}`}
                            checked={isSelected}
                            onChange={() => toggleSelectItem(item.id)}
                            className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-amber-600 focus:ring-amber-500 dark:bg-slate-800 cursor-pointer accent-amber-600"
                          />
                        </div>

                        {/* Action Icon / Type Badge */}
                        <div className="shrink-0 mt-0.5">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-extrabold uppercase ${
                            item.type === "edit"
                              ? "bg-blue-100 dark:bg-blue-950/80 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800"
                              : item.type === "addition"
                              ? "bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                              : item.type === "removal"
                              ? "bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800"
                              : "bg-purple-100 dark:bg-purple-950/80 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800"
                          }`}
                        >
                          {item.type}
                        </span>
                      </div>

                      <div className="min-w-0 space-y-1">
                        {/* Meta badges: Sentence Card # and Chapter */}
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          {item.sentenceCardNumber !== undefined &&
                            item.sentenceCardNumber !== null && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-mono font-bold text-[11px] border border-slate-200 dark:border-slate-700">
                                <Tag className="w-3 h-3 text-amber-500" />
                                <span>
                                  {typeof item.sentenceCardNumber === "number"
                                    ? `Sentence Card #${item.sentenceCardNumber}`
                                    : item.sentenceCardNumber}
                                </span>
                              </span>
                            )}

                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 text-[11px] font-semibold border border-amber-200/80 dark:border-amber-800/80">
                            <Layers className="w-2.5 h-2.5 text-amber-600 dark:text-amber-400" />
                            <span>{item.chapter || "General"}</span>
                          </span>

                          {item.savedStatus === "saved" ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 font-bold border border-emerald-200 dark:border-emerald-800">
                              <Check className="w-2.5 h-2.5" />
                              <span>Saved</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 font-bold border border-amber-200 dark:border-amber-800">
                              <Clock className="w-2.5 h-2.5" />
                              <span>Pending Save</span>
                            </span>
                          )}
                        </div>

                        {/* Description with visual spacing between Hanzi and Pinyin */}
                        <div className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                          {renderHanziWithPinyin(item.description)}
                        </div>

                        {/* Sentence text preview with visual spacing between Hanzi and Pinyin */}
                        {item.sentenceText && (
                          <div className="text-xs text-slate-600 dark:text-slate-300 font-serif italic bg-slate-50 dark:bg-slate-800/50 px-2.5 py-1.5 rounded-lg border border-slate-200/60 dark:border-slate-700/60 inline-block max-w-full truncate">
                            "{renderHanziWithPinyin(item.sentenceText, true)}"
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Right Column: Timestamp, View Card, & Delete button */}
                    <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-2 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 dark:border-slate-800">
                      <div className="flex items-center gap-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        <Clock className="w-3 h-3 text-slate-400" />
                        <span>{new Date(item.timestamp).toLocaleString()}</span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {item.sentenceId && onNavigateToSentence && (
                          <button
                            type="button"
                            onClick={() => {
                              if (item.sentenceId) {
                                onNavigateToSentence(item.sentenceId);
                              }
                            }}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-amber-100 dark:bg-slate-800 dark:hover:bg-amber-950/40 text-slate-700 dark:text-slate-300 hover:text-amber-800 dark:hover:text-amber-300 text-xs font-semibold transition-colors cursor-pointer"
                            title="View sentence card in Text Reader"
                          >
                            <span>View Card</span>
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        )}

                        {/* Delete single modification record button */}
                        <button
                          type="button"
                          onClick={() => setItemToDelete(item)}
                          className="flex items-center justify-center p-1.5 rounded-lg bg-slate-100 hover:bg-rose-100 dark:bg-slate-800 dark:hover:bg-rose-950/50 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
                          title="Delete this modification entry"
                          aria-label="Delete modification entry"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
              </div>
            )}
          </div>
        </div>

        {/* Confirmation Sub-Modal for Clear History */}
        {showClearConfirmModal && (
          <div className="fixed inset-0 z-60 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
            <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4">
              <div className="flex items-center gap-3 text-rose-600 dark:text-rose-400">
                <div className="w-10 h-10 rounded-xl bg-rose-500/10 flex items-center justify-center">
                  <Trash2 className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Clear Permanent History?
                </h3>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Are you sure you want to clear all {permanentLogs.length} historical chapter change logs
                stored in permanent memory? This action cannot be undone. Active pending modifications will remain.
              </p>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowClearConfirmModal(false)}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleClearHistory}
                  className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-all cursor-pointer shadow-sm"
                >
                  Yes, Clear History
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Confirmation Sub-Modal for Deleting Individual Item */}
        {itemToDelete && (
          <div className="fixed inset-0 z-60 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
            <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4">
              <div className="flex items-center gap-3 text-rose-600 dark:text-rose-400">
                <div className="w-10 h-10 rounded-xl bg-rose-500/10 flex items-center justify-center">
                  <Trash2 className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Delete Modification Entry?
                </h3>
              </div>

              <div className="space-y-2">
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Are you sure you want to remove this modification record from active and permanent logs?
                </p>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 text-xs text-slate-800 dark:text-slate-200 space-y-1.5">
                  <div className="font-semibold">{renderHanziWithPinyin(itemToDelete.description)}</div>
                  {itemToDelete.sentenceText && (
                    <div className="font-serif italic text-slate-500 dark:text-slate-400 text-[11px] truncate">
                      "{renderHanziWithPinyin(itemToDelete.sentenceText, true)}"
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setItemToDelete(null)}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteEntry(itemToDelete)}
                  className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-all cursor-pointer shadow-sm"
                >
                  Delete Entry
                </button>
              </div>
            </div>
          </div>
        )}
        {/* Confirmation Sub-Modal for Batch Deletion */}
        {showBatchDeleteConfirmModal && (
          <div className="fixed inset-0 z-60 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
            <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4">
              <div className="flex items-center gap-3 text-rose-600 dark:text-rose-400">
                <div className="w-10 h-10 rounded-xl bg-rose-500/10 flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Delete {selectedCount} Selected {selectedCount === 1 ? "Entry" : "Entries"}?
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Batch delete multiple modification records
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Are you sure you want to permanently remove {selectedCount} selected modification {selectedCount === 1 ? "record" : "records"} from active and permanent logs? This action cannot be undone.
                </p>

                {/* Preview of selected items */}
                <div className="max-h-36 overflow-y-auto rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 p-2.5 divide-y divide-slate-200/50 dark:divide-slate-700/50 text-xs">
                  {selectedItems.slice(0, 5).map((item) => (
                    <div key={item.id} className="py-1 first:pt-0 last:pb-0 flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                        {stripChapterFromDescription(item.description)}
                      </span>
                      <span className="text-[10px] uppercase font-bold px-1.5 py-0.2 rounded bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 shrink-0">
                        {item.type}
                      </span>
                    </div>
                  ))}
                  {selectedItems.length > 5 && (
                    <div className="pt-1 text-[11px] text-slate-400 italic text-center">
                      + {selectedItems.length - 5} more entries selected
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  id="btn-cancel-batch-delete"
                  data-testid="btn-cancel-batch-delete"
                  onClick={() => setShowBatchDeleteConfirmModal(false)}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  id="btn-confirm-batch-delete"
                  data-testid="btn-confirm-batch-delete"
                  onClick={handleBatchDelete}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-all cursor-pointer shadow-sm"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete {selectedCount} {selectedCount === 1 ? "Entry" : "Entries"}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
