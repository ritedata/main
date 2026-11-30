import React, { useState, useEffect, useRef } from "react";
import {
  X,
  FileCode,
  Upload,
  Download,
  Trash2,
  Plus,
  Check,
  Search,
  AlertTriangle,
  Edit2,
  Power,
  Sparkles,
  BookOpen,
  Ban,
} from "lucide-react";
import {
  RuleBasedOverride,
  getRuleBasedOverrides,
  saveRuleBasedOverride,
  toggleRuleBasedOverride,
  toggleRuleBasedExcludeFromQuiz,
  isSingleCharacterHanzi,
  deleteRuleBasedOverride,
  clearRuleBasedOverrides,
  parseRuleBasedFileContent,
  importRuleBasedOverrides,
  exportRuleBasedJson,
  RULE_BASED_UPDATED_EVENT,
} from "../utils/ruleBasedDictionary";

interface RuleBasedOverridesModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRulesChanged?: () => void;
}

export const RuleBasedOverridesModal: React.FC<RuleBasedOverridesModalProps> = ({
  isOpen,
  onClose,
  onRulesChanged,
}) => {
  const [rules, setRules] = useState<RuleBasedOverride[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterType, setFilterType] = useState<"all" | "both" | "pinyin" | "english" | "quiz_excluded" | "disabled">("all");
  const [importMode, setImportMode] = useState<"merge" | "replace">("merge");
  const [statusMessage, setStatusMessage] = useState<{ text: string; type: "success" | "error" | "info" } | null>(null);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [ruleToDelete, setRuleToDelete] = useState<RuleBasedOverride | null>(null);

  // Form State for Adding / Editing a Rule
  const [isEditing, setIsEditing] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formHanzi, setFormHanzi] = useState("");
  const [formPinyin, setFormPinyin] = useState("");
  const [formEnglish, setFormEnglish] = useState("");
  const [formNotes, setFormNotes] = useState("");
  const [formExcludeFromQuiz, setFormExcludeFromQuiz] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadRules = () => {
    const list = getRuleBasedOverrides();
    setRules(list);
  };

  useEffect(() => {
    if (isOpen) {
      loadRules();
    } else {
      setRuleToDelete(null);
      setShowClearConfirm(false);
    }
  }, [isOpen]);

  useEffect(() => {
    const handleUpdate = () => {
      loadRules();
      onRulesChanged?.();
    };
    window.addEventListener(RULE_BASED_UPDATED_EVENT, handleUpdate);
    return () => {
      window.removeEventListener(RULE_BASED_UPDATED_EVENT, handleUpdate);
    };
  }, [onRulesChanged]);

  const showStatus = (text: string, type: "success" | "error" | "info" = "success") => {
    setStatusMessage({ text, type });
    setTimeout(() => {
      setStatusMessage(null);
    }, 4000);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const content = event.target?.result as string;
        if (!content) {
          showStatus("Uploaded file is empty.", "error");
          return;
        }

        const parsedRules = parseRuleBasedFileContent(content, file.name);
        if (parsedRules.length === 0) {
          showStatus("No valid rules found in file. Ensure format has Hanzi with Pinyin or English.", "error");
          return;
        }

        const result = importRuleBasedOverrides(parsedRules, importMode);
        loadRules();
        onRulesChanged?.();
        showStatus(
          `Successfully loaded "${file.name}": +${result.added} added, ${result.updated} updated (${result.count} total active rules).`,
          "success"
        );
      } catch (err: any) {
        console.error("Failed to parse RuleBased file:", err);
        showStatus(`Failed to parse file: ${err.message || "Unknown error"}`, "error");
      } finally {
        if (fileInputRef.current) {
          fileInputRef.current.value = "";
        }
      }
    };

    reader.onerror = () => {
      showStatus("Error reading file from disk.", "error");
    };

    reader.readAsText(file);
  };

  const handleSaveForm = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanHanzi = formHanzi.trim();
    if (!cleanHanzi) {
      showStatus("Hanzi Chinese word or character is required.", "error");
      return;
    }

    const isSingleChar = isSingleCharacterHanzi(cleanHanzi);

    if (!formPinyin.trim() && !formEnglish.trim() && !(isSingleChar && formExcludeFromQuiz)) {
      showStatus("Please provide at least a Custom Pinyin or Custom English override.", "error");
      return;
    }

    try {
      saveRuleBasedOverride({
        id: editingId || undefined,
        hanzi: cleanHanzi,
        pinyin: formPinyin.trim() || undefined,
        english: formEnglish.trim() || undefined,
        notes: formNotes.trim() || undefined,
        enabled: true,
        excludeFromQuiz: isSingleChar ? formExcludeFromQuiz : false,
      });

      resetForm();
      loadRules();
      onRulesChanged?.();
      showStatus(`Saved rule for "${cleanHanzi}".`, "success");
    } catch (err: any) {
      showStatus(err.message || "Failed to save rule.", "error");
    }
  };

  const resetForm = () => {
    setIsEditing(false);
    setEditingId(null);
    setFormHanzi("");
    setFormPinyin("");
    setFormEnglish("");
    setFormNotes("");
    setFormExcludeFromQuiz(false);
  };

  const handleStartEdit = (rule: RuleBasedOverride) => {
    setIsEditing(true);
    setEditingId(rule.id);
    setFormHanzi(rule.hanzi);
    setFormPinyin(rule.pinyin || "");
    setFormEnglish(rule.english || rule.translation || "");
    setFormNotes(rule.notes || "");
    setFormExcludeFromQuiz(isSingleCharacterHanzi(rule.hanzi) && Boolean(rule.excludeFromQuiz));
  };

  const handleToggle = (idOrHanzi: string) => {
    toggleRuleBasedOverride(idOrHanzi);
    loadRules();
    onRulesChanged?.();
  };

  const handleToggleExcludeFromQuiz = (rule: RuleBasedOverride) => {
    if (!isSingleCharacterHanzi(rule.hanzi)) return;
    const updated = toggleRuleBasedExcludeFromQuiz(rule.id);
    loadRules();
    onRulesChanged?.();
    if (updated) {
      showStatus(
        updated.excludeFromQuiz
          ? `"${updated.hanzi}" will be excluded from word quizzes & distractors when standing alone.`
          : `"${updated.hanzi}" is now included in word quizzes.`,
        "info"
      );
    }
  };

  const handleConfirmDelete = () => {
    if (!ruleToDelete) return;
    const deletedHanzi = ruleToDelete.hanzi;
    const deletedId = ruleToDelete.id;
    deleteRuleBasedOverride(deletedId);
    if (editingId === deletedId) {
      resetForm();
    }
    setRuleToDelete(null);
    loadRules();
    onRulesChanged?.();
    showStatus(`Rule for "${deletedHanzi}" deleted.`, "info");
  };

  const handleClearAll = () => {
    clearRuleBasedOverrides();
    setShowClearConfirm(false);
    loadRules();
    onRulesChanged?.();
    showStatus("All rule-based overrides have been cleared.", "info");
  };

  // Requirement 6: Default export 'RuleBased.json' to 'RuleBased-Master.json'
  const handleExportJson = () => {
    const jsonStr = exportRuleBasedJson();
    const blob = new Blob([jsonStr], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "RuleBased-Master.json";
    a.click();
    URL.revokeObjectURL(url);
    showStatus(`Exported ${rules.length} rules to "RuleBased-Master.json".`, "success");
  };

  const handleLoadPresets = () => {
    const presets: RuleBasedOverride[] = [
      {
        id: "preset-1",
        hanzi: "银行",
        pinyin: "yín háng",
        english: "bank",
        notes: "Polyphone 行 (háng)",
        enabled: true,
      },
      {
        id: "preset-2",
        hanzi: "便宜",
        pinyin: "pián yi",
        english: "cheap; inexpensive",
        notes: "Polyphone 便 (pián)",
        enabled: true,
      },
      {
        id: "preset-3",
        hanzi: "重新",
        pinyin: "chóng xīn",
        english: "again; afresh",
        notes: "Polyphone 重 (chóng)",
        enabled: true,
      },
      {
        id: "preset-4",
        hanzi: "重量",
        pinyin: "zhòng liàng",
        english: "weight",
        notes: "Polyphone 重 (zhòng)",
        enabled: true,
      },
      {
        id: "preset-5",
        hanzi: "行业",
        pinyin: "háng yè",
        english: "industry; profession",
        notes: "Polyphone 行 (háng)",
        enabled: true,
      },
      {
        id: "preset-6",
        hanzi: "音乐",
        pinyin: "yīn yuè",
        english: "music",
        notes: "Polyphone 乐 (yuè)",
        enabled: true,
      },
      {
        id: "preset-7",
        hanzi: "快乐",
        pinyin: "kuài lè",
        english: "happy; joyful",
        notes: "Polyphone 乐 (lè)",
        enabled: true,
      },
    ];

    importRuleBasedOverrides(presets, "merge");
    loadRules();
    onRulesChanged?.();
    showStatus("Loaded 7 common polyphonic presets.", "success");
  };

  if (!isOpen) return null;

  const isFormSingleChar = isSingleCharacterHanzi(formHanzi);

  // Filtered Rules (Category filter completely removed)
  const filteredRules = rules.filter((r) => {
    if (filterType === "pinyin" && !r.pinyin) return false;
    if (filterType === "english" && !r.english && !r.translation) return false;
    if (filterType === "both" && (!r.pinyin || (!r.english && !r.translation))) return false;
    if (filterType === "quiz_excluded" && !(isSingleCharacterHanzi(r.hanzi) && r.excludeFromQuiz)) return false;
    if (filterType === "disabled" && r.enabled !== false) return false;

    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase().trim();
    return (
      r.hanzi.toLowerCase().includes(q) ||
      (r.pinyin && r.pinyin.toLowerCase().includes(q)) ||
      (r.english && r.english.toLowerCase().includes(q)) ||
      (r.translation && r.translation.toLowerCase().includes(q)) ||
      (r.notes && r.notes.toLowerCase().includes(q))
    );
  });

  const pinyinCount = rules.filter((r) => r.pinyin && r.enabled !== false).length;
  const englishCount = rules.filter((r) => (r.english || r.translation) && r.enabled !== false).length;

  return (
    <div
      className="fixed inset-0 z-[120] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto animate-in fade-in duration-150"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-150 relative">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0 gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-amber-100 dark:bg-amber-950/80 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
              <FileCode className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
                  Rule-Based Dictionary Overrides
                </h2>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-700 shrink-0">
                  RuleBased File
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Global Hanzi → Custom Pinyin & English mappings across all views & quizzes
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title="Close Dialog"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Status Notification Banner */}
        {statusMessage && (
          <div
            className={`px-5 py-2.5 text-xs font-semibold flex items-center justify-between gap-2 border-b shrink-0 ${
              statusMessage.type === "success"
                ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800"
                : statusMessage.type === "error"
                ? "bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-200 border-rose-200 dark:border-rose-800"
                : "bg-sky-50 dark:bg-sky-950/60 text-sky-800 dark:text-sky-200 border-sky-200 dark:border-sky-800"
            }`}
          >
            <div className="flex items-center gap-2 truncate">
              {statusMessage.type === "success" ? (
                <Check className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              ) : statusMessage.type === "error" ? (
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
              ) : (
                <Sparkles className="w-4 h-4 shrink-0 text-sky-600 dark:text-sky-400" />
              )}
              <span className="truncate">{statusMessage.text}</span>
            </div>
            <button
              onClick={() => setStatusMessage(null)}
              className="text-[11px] underline opacity-75 hover:opacity-100 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Content Body: Scrollable */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 min-h-0">
          {/* File Ingestion & Management Panel */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Upload className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  <span>RuleBased File Ingestion & Export</span>
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Accepts JSON, CSV, TSV, or TXT mapping files (named <code>RuleBased-Master.json</code>, <code>RuleBased.json</code>, etc.).
                </p>
              </div>

              {/* Ingestion Mode Radio */}
              <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-700 text-[11px]">
                <button
                  type="button"
                  onClick={() => setImportMode("merge")}
                  className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                    importMode === "merge"
                      ? "bg-amber-500 text-white shadow-xs"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900"
                  }`}
                >
                  Merge Rules
                </button>
                <button
                  type="button"
                  onClick={() => setImportMode("replace")}
                  className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                    importMode === "replace"
                      ? "bg-amber-500 text-white shadow-xs"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900"
                  }`}
                >
                  Replace All
                </button>
              </div>
            </div>

            {/* Action Buttons: Requirements 7 & 8 */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,.csv,.tsv,.txt"
                onChange={handleFileUpload}
                className="hidden"
                id="file-upload-rule-based"
              />

              {/* Requirement 8: Rename 'Upload RuleBased' to 'Import RuleBase File' */}
              <label
                htmlFor="file-upload-rule-based"
                className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-2 cursor-pointer shadow-xs active:scale-98 transition-all"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Import RuleBase File</span>
              </label>

              {/* Requirement 7: Relocate 'Export RuleBased' button next to 'Import RuleBase File' */}
              {/* Requirement 6: Default export 'RuleBased.json' to 'RuleBased-Master.json' */}
              <button
                type="button"
                disabled={rules.length === 0}
                onClick={handleExportJson}
                className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-2 cursor-pointer shadow-xs active:scale-98 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                title="Export all active rules to RuleBased-Master.json"
              >
                <Download className="w-3.5 h-3.5 text-amber-500" />
                <span>Export RuleBased</span>
              </button>

              {rules.length === 0 && (
                <button
                  type="button"
                  onClick={handleLoadPresets}
                  className="px-3 py-2 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer hover:bg-amber-100 transition-colors ml-auto"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                  <span>Load Polyphonic Presets</span>
                </button>
              )}
            </div>
          </div>

          {/* Inline Add / Edit Rule Form */}
          <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                {isEditing ? (
                  <>
                    <Edit2 className="w-4 h-4 text-indigo-500" />
                    <span>Edit Rule Override</span>
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4 text-emerald-500" />
                    <span>Add New Dictionary Rule Override</span>
                  </>
                )}
              </h3>

              {isEditing && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <form onSubmit={handleSaveForm} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {/* Hanzi */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    Chinese Word / Hanzi <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 银行, 便宜, 重"
                    value={formHanzi}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setFormHanzi(nextVal);
                      if (!isSingleCharacterHanzi(nextVal)) {
                        setFormExcludeFromQuiz(false);
                      }
                    }}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-bold focus:ring-2 focus:ring-amber-500 outline-none"
                  />
                </div>

                {/* Custom Pinyin */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    Custom Pinyin (Pronunciation)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. yín háng, chóng"
                    value={formPinyin}
                    onChange={(e) => setFormPinyin(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-amber-500 outline-none"
                  />
                </div>

                {/* Custom English */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    Custom English Definition
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. bank, cheap, again"
                    value={formEnglish}
                    onChange={(e) => setFormEnglish(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-amber-500 outline-none"
                  />
                </div>
              </div>

              {/* Opt-in Exclude from Word Quiz toggle (single-character entries only) */}
              {isFormSingleChar && (
                <div className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-slate-800/40">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                      <Ban className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                      <span>Exclude from Word Quiz (standalone 1-character only)</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                      Excludes "{formHanzi.trim()}" from word quizzes & distractors only when appearing alone—never inside multi-character compound words.
                    </p>
                  </div>
                  <button
                    type="button"
                    id="btn-form-exclude-word-quiz"
                    role="switch"
                    aria-checked={formExcludeFromQuiz}
                    onClick={() => setFormExcludeFromQuiz((prev) => !prev)}
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-amber-500 ${
                      formExcludeFromQuiz
                        ? "bg-slate-700 dark:bg-slate-200"
                        : "bg-slate-300 dark:bg-slate-600"
                    }`}
                    title="Opt-in: exclude standalone 1-character token from word quizzes and distractors"
                  >
                    <span className="sr-only">Exclude from Word Quiz</span>
                    <span
                      className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white dark:bg-slate-900 shadow ring-0 transition duration-200 ease-in-out ${
                        formExcludeFromQuiz ? "translate-x-4" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>
              )}

              {/* Requirement 2: Delete fields 'Category' */}
              {/* Requirement 3: Expand field 'Notes' */}
              <div className="w-full">
                <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                  Notes / Context (Optional)
                </label>
                <textarea
                  rows={2}
                  placeholder="e.g. Polyphone disambiguation rule, grammatical context, or custom pronunciation notes"
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-amber-500 outline-none resize-none leading-relaxed"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                {isEditing && (
                  <button
                    type="button"
                    onClick={resetForm}
                    className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-slate-900 dark:bg-white hover:bg-slate-800 dark:hover:bg-slate-100 text-white dark:text-slate-900 text-xs font-bold cursor-pointer transition-all shadow-xs active:scale-98 flex items-center gap-1.5"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{isEditing ? "Update Rule" : "Add Override Rule"}</span>
                </button>
              </div>
            </form>
          </div>

          {/* Rules List Header & Filters */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  Registered Override Rules
                </span>
                <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                  {rules.length} {rules.length === 1 ? "rule" : "rules"}
                </span>
                {rules.length > 0 && (
                  <span className="text-[10px] text-slate-400">
                    ({pinyinCount} Pinyin, {englishCount} English)
                  </span>
                )}
              </div>

              {/* Search Bar */}
              <div className="relative min-w-[200px] sm:min-w-[240px]">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search Hanzi, pinyin, or English..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-amber-500 outline-none"
                />
              </div>
            </div>

            {/* Filter Buttons */}
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {[
                { id: "all", label: "All Rules" },
                { id: "both", label: "Pinyin + English" },
                { id: "pinyin", label: "Pinyin Only" },
                { id: "english", label: "English Only" },
                { id: "quiz_excluded", label: "Quiz Excluded" },
                { id: "disabled", label: "Disabled" },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilterType(f.id as any)}
                  className={`px-3 py-1 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    filterType === f.id
                      ? "bg-amber-500 text-white shadow-xs font-bold"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {/* Table / List View */}
            {filteredRules.length === 0 ? (
              <div className="text-center py-10 px-4 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/20">
                <BookOpen className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600 mb-2" />
                <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {rules.length === 0
                    ? "No Rule-Based Overrides Configured Yet"
                    : "No matching rules found."}
                </p>
                <p className="text-[11px] text-slate-400 max-w-sm mx-auto mt-1">
                  {rules.length === 0
                    ? 'Import a RuleBased file or add manual mappings to force consistent Pinyin and English translations.'
                    : "Try adjusting your search query or filter."}
                </p>
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden divide-y divide-slate-100 dark:divide-slate-800/60 bg-white dark:bg-slate-900">
                {filteredRules.map((r) => {
                  const isEnabled = r.enabled !== false;
                  const isSingleChar = isSingleCharacterHanzi(r.hanzi);
                  const isQuizExcluded = isSingleChar && Boolean(r.excludeFromQuiz);
                  return (
                    <div
                      key={r.id}
                      className={`p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                        !isEnabled ? "opacity-50 bg-slate-50/60 dark:bg-slate-800/20" : ""
                      }`}
                    >
                      <div className="flex items-start sm:items-center gap-3 min-w-0">
                        {/* Status Toggle Switch */}
                        <button
                          type="button"
                          onClick={() => handleToggle(r.id)}
                          className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                            isEnabled
                              ? "bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300"
                              : "bg-slate-200 dark:bg-slate-800 text-slate-400"
                          }`}
                          title={isEnabled ? "Rule Active (Click to disable)" : "Rule Disabled (Click to enable)"}
                        >
                          <Power className="w-3.5 h-3.5" />
                        </button>

                        {/* Hanzi */}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-lg font-bold text-slate-900 dark:text-slate-100 font-sans tracking-wide">
                              {r.hanzi}
                            </span>

                            {r.pinyin && (
                              <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-lg bg-rose-50 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900/60">
                                {r.pinyin}
                              </span>
                            )}

                            {isQuizExcluded && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-200/80 dark:bg-slate-700/80 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600">
                                <Ban className="w-2.5 h-2.5" />
                                <span>Excluded from Word Quiz (standalone 1-char)</span>
                              </span>
                            )}
                          </div>

                          {/* English Definition & Expanded Notes */}
                          <div className="mt-1 flex items-center gap-2 text-xs flex-wrap">
                            {(r.english || r.translation) && (
                              <span className="text-slate-700 dark:text-slate-300 font-medium">
                                "{r.english || r.translation}"
                              </span>
                            )}
                            {r.notes && (
                              <span className="text-[11px] text-slate-500 dark:text-slate-400 italic bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
                                {r.notes}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="flex items-center gap-1.5 shrink-0 ml-auto sm:ml-0">
                        {isSingleChar && (
                          <button
                            type="button"
                            id={`btn-exclude-quiz-rule-${r.id}`}
                            data-testid={`btn-exclude-quiz-rule-${r.id}`}
                            aria-pressed={isQuizExcluded}
                            onClick={() => handleToggleExcludeFromQuiz(r)}
                            className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold border transition-all cursor-pointer select-none ${
                              isQuizExcluded
                                ? "bg-slate-700 dark:bg-slate-200 text-white dark:text-slate-900 border-slate-700 dark:border-slate-300 shadow-2xs"
                                : "bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                            }`}
                            title={
                              isQuizExcluded
                                ? "Excluded from word quizzes & distractors when appearing as a standalone 1-character token (Click to include in quizzes)"
                                : "Exclude from Word Quiz when appearing as a standalone 1-character token"
                            }
                          >
                            <Ban className="w-3 h-3 shrink-0" />
                            <span>{isQuizExcluded ? "Quiz Off" : "Quiz On"}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleStartEdit(r)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                          title="Edit this rule"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          id={`btn-delete-rule-${r.id}`}
                          onClick={() => setRuleToDelete(r)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                          title="Delete this rule"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Modal Footer */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/95 dark:bg-slate-900/95 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2">
            {/* Requirement 5: Request confirmation on 'Clear All' */}
            {rules.length > 0 && (
              <button
                type="button"
                id="btn-rule-based-clear-all"
                onClick={() => setShowClearConfirm(true)}
                className="px-3.5 py-2 rounded-xl text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-bold flex items-center gap-1.5 cursor-pointer border border-rose-200 dark:border-rose-900/60 transition-colors"
                title="Clear all active rule overrides"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear All</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold hover:bg-slate-800 dark:hover:bg-slate-100 cursor-pointer shadow-xs transition-all active:scale-98"
          >
            Done
          </button>
        </div>

        {/* Requirement 5: Explicit Confirmation Modal Dialog for 'Clear All' */}
        {showClearConfirm && (
          <div
            className="fixed inset-0 z-[130] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-clear-rules-title"
          >
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-6 max-w-sm w-full border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4 animate-in zoom-in-95 duration-150">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-100 dark:bg-rose-950/80 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 id="confirm-clear-rules-title" className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Confirm Clear All Rules
                  </h3>
                  <p className="text-xs text-rose-600 dark:text-rose-400 font-semibold mt-1 leading-relaxed">
                    Are you sure you want to permanently clear all {rules.length} rule-based overrides? This action cannot be undone.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  id="btn-cancel-clear-rules"
                  onClick={() => setShowClearConfirm(false)}
                  className="flex-1 py-2 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all cursor-pointer text-center"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  id="btn-confirm-clear-rules"
                  onClick={handleClearAll}
                  className="flex-1 py-2 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-all shadow-md shadow-rose-600/20 active:scale-95 cursor-pointer text-center flex items-center justify-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Yes, Clear All</span>
                </button>
              </div>
            </div>
          </div>
        )}
        {/* Explicit Confirmation Modal Dialog for deleting a single rule */}
        {ruleToDelete && (
          <div
            className="fixed inset-0 z-[130] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-delete-rule-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) setRuleToDelete(null);
            }}
          >
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-6 max-w-sm w-full border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4 animate-in zoom-in-95 duration-150">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-100 dark:bg-rose-950/80 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 id="confirm-delete-rule-title" className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Delete Override Rule?
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                    Are you sure you want to delete the rule for{" "}
                    <span className="font-bold text-slate-900 dark:text-white">“{ruleToDelete.hanzi}”</span>
                    {ruleToDelete.pinyin ? (
                      <span className="text-slate-500 dark:text-slate-400"> ({ruleToDelete.pinyin})</span>
                    ) : null}
                    ? This action cannot be undone.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  id="btn-cancel-delete-rule"
                  onClick={() => setRuleToDelete(null)}
                  className="flex-1 py-2 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all cursor-pointer text-center"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  id="btn-confirm-delete-rule"
                  onClick={handleConfirmDelete}
                  className="flex-1 py-2 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-all shadow-md shadow-rose-600/20 active:scale-95 cursor-pointer text-center flex items-center justify-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Rule</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
