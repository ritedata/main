import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  X,
  CloudDownload,
  Link,
  FileText,
  AlertCircle,
  CheckCircle2,
  Loader2,
  ArrowRight,
  Sparkles,
  Info,
  Check,
  BookOpen,
  Languages,
  RotateCcw,
  ExternalLink,
  Plus,
  ListOrdered,
  Trash2,
  Copy,
  Play,
  RefreshCw,
  Search,
  ArrowUpDown,
  Upload,
  Download,
  ChevronDown,
  AlertTriangle,
  ShieldCheck,
  Pencil,
  MoreVertical,
  Music,
  Pin,
  PinOff,
  Bookmark,
  Layers,
  Globe,
} from "lucide-react";
import { AppSyncData } from "./QuickSyncModal";
import { CloudLessonEditModal } from "./CloudLessonEditModal";
import {
  transformCloudUrl,
  validateAndHydrateBackup,
  fetchCloudBackupFile,
  ValidationReport,
  CloudLessonRegistryItem,
  CloudRegistryStatus,
  getCloudRegistry,
  saveCloudRegistry,
  addToCloudRegistry,
  updateCloudRegistryItem,
  deleteFromCloudRegistry,
  exportCloudRegistryToJson,
  importCloudRegistryFromJson,
  getCachedSyncDataFromIDB,
  getCachedSyncDataSync,
  executeSqlUpdateCloudLessonRegistry,
  togglePinCloudLesson,
  normalizeExternalReferenceUrl,
  getSafeExternalHref,
} from "../utils/cloudImportUtils";
import { logHistoryEvent } from "../utils/systemHistory";
import { getCustomCompoundEntries } from "../utils/mandarinDictionary";
import { IMPORT_TIMEOUT_MS } from "../utils/importBackgroundWorker";
import { AudioSettings } from "../types";
import {
  OfflineLessonManifest,
  OfflineDownloadProgress,
  getAllOfflineManifests,
  preCacheLessonForOffline,
  removeLessonOfflineCache,
} from "../utils/offlineCacheService";

interface CloudLessonImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImportData: (
    data: AppSyncData,
    options?: {
      compoundAction?: "keep" | "replace";
      onProgress?: (update: any) => void;
      signal?: AbortSignal;
      timeoutMs?: number;
    }
  ) => Promise<any> | void;
  onSuccessNotification?: (message: string) => void;
  existingCompoundCount?: number;
  audioSettings?: AudioSettings;
}

type ModalTab = "registry" | "add";
type ImportPhase = "idle" | "transforming" | "downloading" | "validating" | "hydrating" | "success" | "error";

/**
 * Helper to extract unique chapter numbers or identifiers for a cloud lesson item
 */
export const getItemChapters = (item: CloudLessonRegistryItem): string[] => {
  const chapters = new Set<string>();

  // 1. From cachedSyncData sentences (explicit chapterNumber)
  if (item.cachedSyncData?.currentDocument?.sentences) {
    item.cachedSyncData.currentDocument.sentences.forEach((s) => {
      if (s.chapterNumber && s.chapterNumber.trim()) {
        const raw = s.chapterNumber.trim();
        const clean = raw.replace(/^Chapter\s*/i, "").replace(/^Ch\.?\s*/i, "").trim();
        chapters.add(clean || raw);
      }
    });
  }

  // 2. From cachedSyncData chapter modifications
  if (Array.isArray(item.cachedSyncData?.chapterModifications)) {
    item.cachedSyncData.chapterModifications.forEach((m) => {
      if (m.chapter && m.chapter.trim()) {
        const raw = m.chapter.trim();
        const clean = raw.replace(/^Chapter\s*/i, "").replace(/^Ch\.?\s*/i, "").trim();
        chapters.add(clean || raw);
      }
    });
  }

  // 3. From item.name, item.title, doc.title, and item.description
  const textsToScan = [
    item.name,
    item.title,
    item.cachedSyncData?.currentDocument?.title,
    item.description,
  ].filter(Boolean) as string[];

  for (const text of textsToScan) {
    // Matches "Chapter 1", "Chapter 2A", "Chapter 10"
    const chMatch = text.match(/\bChapter\s*([0-9]+[a-zA-Z]?)\b/i);
    if (chMatch && chMatch[1]) {
      chapters.add(chMatch[1]);
    }
    // Matches "Ch. 1", "Ch 2", "Ch.03"
    const chShortMatch = text.match(/\bCh\.?\s*([0-9]+[a-zA-Z]?)\b/i);
    if (chShortMatch && chShortMatch[1]) {
      chapters.add(chShortMatch[1]);
    }
    // Matches Chinese chapter notation e.g. "第一章", "第2章"
    const cnMatch = text.match(/第\s*([0-9]+|[一二三四五六七八九十]+)\s*章/i);
    if (cnMatch && cnMatch[1]) {
      chapters.add(cnMatch[1]);
    }
  }

  return Array.from(chapters);
};

export const CloudLessonImportModal: React.FC<CloudLessonImportModalProps> = ({
  isOpen,
  onClose,
  onImportData,
  onSuccessNotification,
  existingCompoundCount,
  audioSettings,
}) => {
  const isAutoBypassEnabled = Boolean(
    audioSettings !== undefined
      ? audioSettings.autoBypassCompoundConflict !== false
      : true
  );

  const [activeTab, setActiveTab] = useState<ModalTab>("registry");
  const [registryItems, setRegistryItems] = useState<CloudLessonRegistryItem[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedChapter, setSelectedChapter] = useState<string>("all");
  const [isChapterMenuOpen, setIsChapterMenuOpen] = useState(false);
  const chapterMenuRef = useRef<HTMLDivElement>(null);
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");
  const [sortBy, setSortBy] = useState<"date" | "name">("name");
  const [isSortMenuOpen, setIsSortMenuOpen] = useState(false);
  const sortMenuRef = useRef<HTMLDivElement>(null);
  const [isHeaderMenuOpen, setIsHeaderMenuOpen] = useState(false);
  const headerMenuRef = useRef<HTMLDivElement>(null);

  // Compute available chapters and item counts across all registry items unconditionally
  const { availableChapters, chapterCounts, uncategorizedCount } = useMemo(() => {
    const counts: Record<string, number> = {};
    let uncategorized = 0;

    registryItems.forEach((item) => {
      const chs = getItemChapters(item);
      if (chs.length === 0) {
        uncategorized++;
      } else {
        chs.forEach((ch) => {
          counts[ch] = (counts[ch] || 0) + 1;
        });
      }
    });

    const sortedChapters = Object.keys(counts).sort((a, b) => {
      const numA = parseFloat(a);
      const numB = parseFloat(b);
      if (!isNaN(numA) && !isNaN(numB)) return numA - numB;
      return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
    });

    return {
      availableChapters: sortedChapters,
      chapterCounts: counts,
      uncategorizedCount: uncategorized,
    };
  }, [registryItems]);

  // Direct Add / Import form states
  const [lessonName, setLessonName] = useState("");
  const [lessonNameError, setLessonNameError] = useState<string | null>(null);
  const [lessonNameTouched, setLessonNameTouched] = useState(false);
  const [description, setDescription] = useState("");
  const [cloudUrl, setCloudUrl] = useState("");
  const [addMp3Url, setAddMp3Url] = useState("");
  const [addSourceUrl, setAddSourceUrl] = useState("");
  const [addSourceUrlError, setAddSourceUrlError] = useState<string | null>(null);
  const [editingSourceItemId, setEditingSourceItemId] = useState<string | null>(null);
  const [editingSourceValue, setEditingSourceValue] = useState("");
  const [editingSourceError, setEditingSourceError] = useState<string | null>(null);
  const [isSavingSourceUrl, setIsSavingSourceUrl] = useState(false);
  const [phase, setPhase] = useState<ImportPhase>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [validationReport, setValidationReport] = useState<ValidationReport | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [lessonToDelete, setLessonToDelete] = useState<CloudLessonRegistryItem | null>(null);
  const [pendingImportItem, setPendingImportItem] = useState<CloudLessonRegistryItem | null>(null);
  const [editingLessonItem, setEditingLessonItem] = useState<CloudLessonRegistryItem | null>(null);

  // Submission lockout states: disable button on initial tap & prevent duplicate submissions
  const [submittingItemIds, setSubmittingItemIds] = useState<Set<string>>(new Set());
  const [isImportInProgress, setIsImportInProgress] = useState(false);
  const [importingItemId, setImportingItemId] = useState<string | null>(null);
  const [isConfirmingImport, setIsConfirmingImport] = useState(false);
  const [confirmingAction, setConfirmingAction] = useState<"keep" | "replace" | null>(null);
  const [importProgressText, setImportProgressText] = useState<string | null>(null);

  // Success state tracking: briefly display '✓ Success' for 3 seconds after successful import before auto-resetting
  const [recentlySucceededItemIds, setRecentlySucceededItemIds] = useState<Set<string>>(new Set());
  const successTimersRef = useRef<Record<string, NodeJS.Timeout>>({});

  // Overwrite confirmation prompt state for already-imported lessons
  const [pendingOverwriteItem, setPendingOverwriteItem] = useState<CloudLessonRegistryItem | null>(null);
  const [isConfirmingOverwrite, setIsConfirmingOverwrite] = useState(false);

  // Offline pre-cache manifests, active downloads, and error state per lesson
  const [offlineManifests, setOfflineManifests] = useState<Record<string, OfflineLessonManifest>>({});
  const [offlineDownloadingIds, setOfflineDownloadingIds] = useState<Record<string, OfflineDownloadProgress>>({});
  const [offlineErrors, setOfflineErrors] = useState<Record<string, string>>({});
  const offlineAbortControllersRef = useRef<Record<string, AbortController>>({});

  // Clean up any lingering success timers and active offline abort controllers on unmount
  useEffect(() => {
    return () => {
      Object.values(successTimersRef.current).forEach((t) => clearTimeout(t));
      Object.values(offlineAbortControllersRef.current).forEach((controller) => {
        try {
          controller.abort();
        } catch {}
      });
    };
  }, []);

  const urlInputRef = useRef<HTMLInputElement>(null);
  const registryFileInputRef = useRef<HTMLInputElement>(null);
  const stagedItemIdsRef = useRef<Set<string>>(new Set());

  // Pre-import staging background calculator for unstaged registry items
  useEffect(() => {
    if (!isOpen) return;

    const unstaged = registryItems.filter(
      (it) =>
        it.status === "not_imported" &&
        (it.sentenceCount === undefined ||
          it.compoundCount === undefined ||
          it.vocabCount === undefined) &&
        !it.lastError &&
        it.url &&
        it.url.trim().length > 0 &&
        !stagedItemIdsRef.current.has(it.id)
    );

    if (unstaged.length === 0) return;

    let isCancelled = false;

    const stageUnstagedItems = async () => {
      for (const item of unstaged) {
        if (isCancelled) break;
        stagedItemIdsRef.current.add(item.id);
        try {
          const { data: rawJson } = await fetchCloudBackupFile(item.url.trim());
          if (isCancelled) break;
          const report = validateAndHydrateBackup(rawJson, item.name, item.description);
          if (report.isValid && report.hydratedSyncData) {
            const resolvedSourceUrl =
              item.sourceUrl ||
              report.hydratedSyncData.sourceUrl ||
              report.hydratedSyncData.currentDocument?.sourceUrl ||
              undefined;
            if (resolvedSourceUrl) {
              report.hydratedSyncData.sourceUrl = resolvedSourceUrl;
              if (report.hydratedSyncData.currentDocument) {
                report.hydratedSyncData.currentDocument.sourceUrl = resolvedSourceUrl;
              }
            }
            updateCloudRegistryItem(item.id, {
              name: report.lessonName || item.name,
              description: report.description || item.description,
              ...(resolvedSourceUrl ? { sourceUrl: resolvedSourceUrl } : {}),
              sentenceCount: report.sentenceCount,
              vocabCount: report.vocabCount,
              compoundCount: report.compoundCount,
              cachedSyncData: report.hydratedSyncData,
            });
            if (!isCancelled) {
              setRegistryItems(getCloudRegistry());
            }
          }
        } catch {
          // Non-blocking fallback for offline/unreachable cloud URLs
        }
      }
    };

    stageUnstagedItems();

    return () => {
      isCancelled = true;
    };
  }, [isOpen, registryItems]);

  // Load registry from storage on open
  useEffect(() => {
    if (isOpen) {
      setSortOrder("desc");
      setSortBy("name");
      setIsSortMenuOpen(false);
      setSelectedChapter("all");
      setIsChapterMenuOpen(false);
      const items = getCloudRegistry();
      setRegistryItems(items);
      setLessonToDelete(null);
      setPendingImportItem(null);
      setEditingLessonItem(null);
      setSaveFeedback(null);
      setPhase("idle");
      setErrorMessage(null);
      setLessonNameError(null);
      setLessonNameTouched(false);
      setAddSourceUrlError(null);
      setEditingSourceItemId(null);
      setEditingSourceValue("");
      setEditingSourceError(null);
      setIsSavingSourceUrl(false);
      setValidationReport(null);
      getAllOfflineManifests()
        .then((manifests) => setOfflineManifests(manifests))
        .catch(() => {});
    }
  }, [isOpen]);

  // Real-time synchronization for cloud registry and offline cache updates
  useEffect(() => {
    const handleSync = () => {
      setRegistryItems(getCloudRegistry());
    };
    const handleOfflineSync = () => {
      getAllOfflineManifests()
        .then((manifests) => setOfflineManifests(manifests))
        .catch(() => {});
    };
    window.addEventListener("cloud_registry_updated", handleSync);
    window.addEventListener("cloud_lesson_metadata_updated", handleSync);
    window.addEventListener("offline_lesson_cache_updated", handleOfflineSync);
    return () => {
      window.removeEventListener("cloud_registry_updated", handleSync);
      window.removeEventListener("cloud_lesson_metadata_updated", handleSync);
      window.removeEventListener("offline_lesson_cache_updated", handleOfflineSync);
    };
  }, []);

  // Close chapter filter menu on outside click or Escape
  useEffect(() => {
    if (!isChapterMenuOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (chapterMenuRef.current && !chapterMenuRef.current.contains(e.target as Node)) {
        setIsChapterMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsChapterMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isChapterMenuOpen]);

  // Close sort menu on outside click or Escape
  useEffect(() => {
    if (!isSortMenuOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) {
        setIsSortMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsSortMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isSortMenuOpen]);

  // Close header 3-dots menu on outside click or Escape
  useEffect(() => {
    if (!isHeaderMenuOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (headerMenuRef.current && !headerMenuRef.current.contains(e.target as Node)) {
        setIsHeaderMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsHeaderMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isHeaderMenuOpen]);

  // Handle keyboard shortcuts (Escape to cancel prompt or close modal)
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (editingLessonItem) {
          setEditingLessonItem(null);
        } else if (editingSourceItemId) {
          setEditingSourceItemId(null);
          setEditingSourceValue("");
          setEditingSourceError(null);
        } else if (pendingImportItem) {
          setPendingImportItem(null);
        } else if (lessonToDelete) {
          setLessonToDelete(null);
        } else if (phase !== "downloading" && phase !== "hydrating") {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, editingLessonItem, editingSourceItemId, pendingImportItem, lessonToDelete, phase, onClose]);

  // Focus on URL input when switching to 'add' tab
  useEffect(() => {
    if (activeTab === "add") {
      setTimeout(() => {
        urlInputRef.current?.focus();
      }, 100);
    }
  }, [activeTab]);

  const urlInfo = transformCloudUrl(cloudUrl);

  // Delete an item from registry
  const handleDeleteItem = (id: string, name?: string) => {
    offlineAbortControllersRef.current[id]?.abort();
    const updated = deleteFromCloudRegistry(id);
    setRegistryItems(updated);
    removeLessonOfflineCache(id)
      .then(() => getAllOfflineManifests().then(setOfflineManifests))
      .catch(() => {});
    if (name) {
      setSaveFeedback(`Removed "${name}" from Cloud Registry.`);
    }
  };

  // Pre-cache all MP3s, missing translations, and Example Phrases into IndexedDB for offline travel
  const handleDownloadForOffline = async (item: CloudLessonRegistryItem, refresh: boolean = false) => {
    if (!item?.id || offlineDownloadingIds[item.id]) return;

    const controller = new AbortController();
    offlineAbortControllersRef.current[item.id] = controller;

    setOfflineErrors((prev) => {
      const next = { ...prev };
      delete next[item.id];
      return next;
    });
    setOfflineDownloadingIds((prev) => ({
      ...prev,
      [item.id]: {
        lessonId: item.id,
        stage: "resolving_lesson",
        stageLabel: refresh ? "Refreshing offline cache..." : "Preparing offline download...",
        completedSteps: 0,
        totalSteps: 1,
        percent: 2,
      },
    }));

    try {
      const manifest = await preCacheLessonForOffline(item, {
        refresh,
        signal: controller.signal,
        onProgress: (progress) => {
          setOfflineDownloadingIds((prev) => ({
            ...prev,
            [item.id]: progress,
          }));
        },
      });

      setOfflineManifests((prev) => ({
        ...prev,
        [item.id]: manifest,
      }));
      setRegistryItems(getCloudRegistry());

      const summaryParts = [
        manifest.mp3Count > 0 ? `${manifest.mp3Count} MP3` : null,
        `${manifest.translationCount} translations`,
        `${manifest.examplePhraseCount} phrase sets`,
      ].filter(Boolean);

      const feedbackMsg =
        manifest.status === "partial"
          ? `Partially cached "${item.name}" for offline (${summaryParts.join(", ")}). ${manifest.failedItemsCount} item(s) could not be fetched.`
          : `Offline Ready: "${item.name}" (${summaryParts.join(", ")})`;
      setSaveFeedback(feedbackMsg);
      setTimeout(() => {
        setSaveFeedback((prev) => (prev === feedbackMsg ? null : prev));
      }, 4500);
      if (onSuccessNotification) {
        onSuccessNotification(feedbackMsg);
      }
    } catch (err: any) {
      if (err?.name === "AbortError" || controller.signal.aborted) {
        const cancelMsg = `Offline download canceled for "${item.name}".`;
        setSaveFeedback(cancelMsg);
        setTimeout(() => {
          setSaveFeedback((prev) => (prev === cancelMsg ? null : prev));
        }, 2500);
      } else {
        const msg = err?.message || "Failed to download lesson for offline use.";
        setOfflineErrors((prev) => ({ ...prev, [item.id]: msg }));
      }
    } finally {
      delete offlineAbortControllersRef.current[item.id];
      setOfflineDownloadingIds((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }
  };

  const handleCancelOfflineDownload = (lessonId: string) => {
    offlineAbortControllersRef.current[lessonId]?.abort();
  };

  const handleRemoveOfflineCache = async (item: CloudLessonRegistryItem) => {
    if (!item?.id) return;
    await removeLessonOfflineCache(item.id);
    const updated = await getAllOfflineManifests();
    setOfflineManifests(updated);
    setOfflineErrors((prev) => {
      const next = { ...prev };
      delete next[item.id];
      return next;
    });
    const msg = `Removed offline data for "${item.name}".`;
    setSaveFeedback(msg);
    setTimeout(() => {
      setSaveFeedback((prev) => (prev === msg ? null : prev));
    }, 3000);
  };

  // Export exclusively the Cloud Lessons URL/Name registry list (Lesson-Registry.json)
  const handleExportRegistry = () => {
    try {
      const jsonStr = exportCloudRegistryToJson();
      const blob = new Blob([jsonStr], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const filename = "Lesson-Registry.json";

      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      setSaveFeedback(`Exported registry list (${registryItems.length} lessons) to ${filename}`);
      setErrorMessage(null);
    } catch (err: any) {
      console.error("Failed to export cloud registry:", err);
      setErrorMessage("Failed to export cloud lessons registry list.");
    }
  };

  // Trigger file picker exclusively for .cloud-registry.json
  const handleTriggerRegistryImport = () => {
    if (registryFileInputRef.current) {
      registryFileInputRef.current.value = "";
      registryFileInputRef.current.click();
    }
  };

  // Process imported .cloud-registry.json file
  const handleImportRegistryFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result;
      if (typeof content === "string") {
        const result = importCloudRegistryFromJson(content);
        if (result.success && result.updatedItems) {
          setRegistryItems(result.updatedItems);
          setSaveFeedback(`Imported ${result.count} cloud lesson(s) into registry`);
          setErrorMessage(null);
        } else {
          setErrorMessage(result.error || "Failed to import cloud lessons registry file.");
        }
      }
      if (registryFileInputRef.current) {
        registryFileInputRef.current.value = "";
      }
    };

    reader.onerror = () => {
      setErrorMessage("Error reading the selected registry file.");
      if (registryFileInputRef.current) {
        registryFileInputRef.current.value = "";
      }
    };

    reader.readAsText(file);
  };

  // Copy URL to clipboard
  const handleCopyUrl = async (id: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch (e) {
      console.error("Clipboard write failed", e);
    }
  };

  // Inline card Lesson Source / Reference Link editor handlers
  const startInlineSourceEdit = (item: CloudLessonRegistryItem) => {
    const currentUrl =
      item.sourceUrl ||
      item.cachedSyncData?.sourceUrl ||
      item.cachedSyncData?.currentDocument?.sourceUrl ||
      "";
    setEditingSourceItemId(item.id);
    setEditingSourceValue(currentUrl);
    setEditingSourceError(null);
  };

  const cancelInlineSourceEdit = () => {
    setEditingSourceItemId(null);
    setEditingSourceValue("");
    setEditingSourceError(null);
  };

  const handleSaveCardSourceUrl = async (item: CloudLessonRegistryItem) => {
    if (isSavingSourceUrl) return;
    const check = normalizeExternalReferenceUrl(editingSourceValue);
    if (check.error) {
      setEditingSourceError(check.error);
      return;
    }

    setIsSavingSourceUrl(true);
    setEditingSourceError(null);
    try {
      const normalizedSource = check.url;
      const existingCached = item.cachedSyncData || getCachedSyncDataSync(item.id);
      const updatedCachedSyncData = existingCached
        ? {
            ...existingCached,
            sourceUrl: normalizedSource,
            currentDocument: existingCached.currentDocument
              ? {
                  ...existingCached.currentDocument,
                  sourceUrl: normalizedSource,
                }
              : existingCached.currentDocument,
          }
        : undefined;

      await executeSqlUpdateCloudLessonRegistry(item.id, {
        title: item.title || item.name,
        name: item.name,
        description: item.description,
        url: item.url,
        mp3Url: item.mp3Url ?? "",
        sourceUrl: normalizedSource ?? "",
        cachedSyncData: updatedCachedSyncData,
      });

      const updated = updateCloudRegistryItem(item.id, {
        sourceUrl: normalizedSource,
        ...(updatedCachedSyncData ? { cachedSyncData: updatedCachedSyncData } : {}),
      });
      setRegistryItems(updated);
      setEditingSourceItemId(null);
      setEditingSourceValue("");

      const msg = normalizedSource
        ? `Saved source link for "${item.name}"`
        : `Removed source link for "${item.name}"`;
      setSaveFeedback(msg);
      setTimeout(() => {
        setSaveFeedback((prev) => (prev === msg ? null : prev));
      }, 2500);
    } catch (err: any) {
      setEditingSourceError(err?.message || "Failed to save source link.");
    } finally {
      setIsSavingSourceUrl(false);
    }
  };

  // Add new entry to persistent registry strictly with status "not_imported" without fetching or hydrating
  const handleAddNewRegistryEntry = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setLessonNameTouched(true);

    const cleanLessonName = lessonName.trim();
    if (!cleanLessonName) {
      setLessonNameError("Lesson Name is required");
      return;
    }

    const cleanUrl = cloudUrl.trim();
    if (!cleanUrl) {
      setErrorMessage("Please enter a valid Cloud Location URL.");
      return;
    }

    const sourceCheck = normalizeExternalReferenceUrl(addSourceUrl);
    if (sourceCheck.error) {
      setAddSourceUrlError(sourceCheck.error);
      return;
    }

    // Auto-normalize protocol if omitted
    const normalizedUrl =
      !/^https?:\/\//i.test(cleanUrl) && !cleanUrl.startsWith("/")
        ? `https://${cleanUrl}`
        : cleanUrl;

    const { item } = addToCloudRegistry(
      {
        name: cleanLessonName,
        url: normalizedUrl,
        mp3Url: addMp3Url.trim() || undefined,
        sourceUrl: sourceCheck.url,
        description: description.trim() || undefined,
        status: "not_imported",
      },
      true
    );

    const updated = getCloudRegistry();
    setRegistryItems(updated);
    setSaveFeedback(`Added "${item.name}" to Cloud Registry. Click [Import] on the card to load it.`);

    // Reset inputs and immediately switch to registry tab
    setLessonName("");
    setLessonNameError(null);
    setLessonNameTouched(false);
    setDescription("");
    setCloudUrl("");
    setAddMp3Url("");
    setAddSourceUrl("");
    setAddSourceUrlError(null);
    setPhase("idle");
    setErrorMessage(null);
    setActiveTab("registry");

    // Pre-import staging: asynchronously calculate metrics in background
    try {
      const { data: rawJson } = await fetchCloudBackupFile(normalizedUrl);
      const report = validateAndHydrateBackup(rawJson, item.name, item.description);
      if (report.isValid && report.hydratedSyncData) {
        const resolvedSourceUrl =
          sourceCheck.url ||
          report.hydratedSyncData.sourceUrl ||
          report.hydratedSyncData.currentDocument?.sourceUrl ||
          undefined;
        if (resolvedSourceUrl) {
          report.hydratedSyncData.sourceUrl = resolvedSourceUrl;
          if (report.hydratedSyncData.currentDocument) {
            report.hydratedSyncData.currentDocument.sourceUrl = resolvedSourceUrl;
          }
        }
        updateCloudRegistryItem(item.id, {
          name: report.lessonName || item.name,
          description: report.description || item.description,
          ...(resolvedSourceUrl ? { sourceUrl: resolvedSourceUrl } : {}),
          sentenceCount: report.sentenceCount,
          vocabCount: report.vocabCount,
          compoundCount: report.compoundCount,
          cachedSyncData: report.hydratedSyncData,
        });
        setRegistryItems(getCloudRegistry());
      }
    } catch {
      // Non-blocking fallback
    }
  };

  // Perform single lesson import pipeline with 10-second timeout and rollback safety
  const executeImportForItem = async (
    item: { id?: string; name: string; url: string; mp3Url?: string; sourceUrl?: string; description?: string; compoundCount?: number; cachedSyncData?: AppSyncData },
    compoundAction: "keep" | "replace" = "replace"
  ): Promise<ValidationReport> => {
    if (item.id) {
      updateCloudRegistryItem(item.id, { status: "importing", lastError: undefined });
      setRegistryItems(getCloudRegistry());
      setImportingItemId(item.id);
    }
    setIsImportInProgress(true);
    setImportProgressText("Starting import...");

    // Enforce strict 10-second request & transaction timeout
    const abortController = new AbortController();
    let isTimedOut = false;
    const timeoutId = setTimeout(() => {
      isTimedOut = true;
      abortController.abort();
    }, IMPORT_TIMEOUT_MS);

    try {
      const registryItem = item.id ? getCloudRegistry().find((r) => r.id === item.id) : null;
      let report: ValidationReport;

      const buildReportFromStaged = (stagedSyncData: AppSyncData): ValidationReport => {
        const stagedDoc = stagedSyncData.currentDocument!;
        const stagedSentences = stagedDoc.sentences || [];
        const stagedVocab = stagedSyncData.savedWords || [];
        const stagedCompounds = stagedSyncData.customCompoundEntries || [];
        return {
          isValid: true,
          lessonName: stagedDoc.title || registryItem?.name || item.name,
          description: stagedDoc.description || registryItem?.description || item.description || "",
          sentenceCount: stagedSentences.length,
          wordCount: stagedSentences.reduce((acc, s) => acc + (s.words ? s.words.length : 0), 0),
          vocabCount: stagedVocab.length,
          compoundCount: stagedCompounds.length,
          hasAudioSettings: !!stagedSyncData.audioSettings,
          hydratedSyncData: stagedSyncData,
        };
      };

      const isBrowserOffline = typeof navigator !== "undefined" && navigator.onLine === false;

      // Always fetch fresh remote file if item.url is available and browser is online,
      // with automatic offline fallback to IndexedDB pre-cached sync data when offline or unreachable.
      if (item.url && item.url.trim().length > 0 && !isBrowserOffline) {
        try {
          setImportProgressText("Downloading latest cloud lesson...");
          const { data: rawJson } = await fetchCloudBackupFile(item.url.trim(), {
            signal: abortController.signal,
            timeoutMs: 9500,
          });
          report = validateAndHydrateBackup(rawJson, item.name.trim(), item.description?.trim());
        } catch (networkErr: any) {
          let offlineSyncData = registryItem?.cachedSyncData || item.cachedSyncData;
          if (!offlineSyncData && item.id) {
            offlineSyncData = await getCachedSyncDataFromIDB(item.id);
          }
          if (offlineSyncData?.currentDocument) {
            setImportProgressText("Using offline cached lesson...");
            report = buildReportFromStaged(offlineSyncData);
          } else {
            throw networkErr;
          }
        }
      } else {
        // Offline mode or local registry entry without URL: load directly from IndexedDB/cachedSyncData
        let stagedSyncData = registryItem?.cachedSyncData || item.cachedSyncData;
        if (!stagedSyncData && item.id) {
          stagedSyncData = await getCachedSyncDataFromIDB(item.id);
        }

        if (stagedSyncData?.currentDocument) {
          setImportProgressText(isBrowserOffline ? "Importing from offline cache..." : "Loading cached lesson...");
          report = buildReportFromStaged(stagedSyncData);
        } else {
          throw new Error(
            isBrowserOffline
              ? "You are offline and this lesson has not been downloaded for offline use yet."
              : "No valid Cloud Location URL or lesson content available for import."
          );
        }
      }

      if (!report.isValid || !report.hydratedSyncData) {
        const errorMsg = report.error || "The cloud file failed schema validation.";
        throw new Error(errorMsg);
      }

      if (abortController.signal.aborted) {
        throw new Error("Import transaction timed out after 10 seconds.");
      }

      // Offload database write operations to the asynchronous background worker
      // using chunked bulk insertions with rollback safety
      const resolvedMp3Url =
        item.mp3Url ||
        registryItem?.mp3Url ||
        report.hydratedSyncData.mp3Url ||
        report.hydratedSyncData.currentDocument?.mp3Url;
      const resolvedSourceUrl =
        item.sourceUrl ||
        registryItem?.sourceUrl ||
        report.hydratedSyncData.sourceUrl ||
        report.hydratedSyncData.currentDocument?.sourceUrl;

      if (report.hydratedSyncData?.currentDocument) {
        report.hydratedSyncData.currentDocument.mp3Url = resolvedMp3Url;
        report.hydratedSyncData.currentDocument.sourceUrl = resolvedSourceUrl;
        if (item.url && item.url.trim()) {
          report.hydratedSyncData.currentDocument.cloudUrl = item.url.trim();
        }
      }
      // Ensure importing a lesson does not add or carry over entries into the Active Changes log
      if (report.hydratedSyncData) {
        report.hydratedSyncData.mp3Url = resolvedMp3Url;
        report.hydratedSyncData.sourceUrl = resolvedSourceUrl;
        delete report.hydratedSyncData.chapterModifications;
      }
      setImportProgressText("Inserting records...");
      await onImportData(report.hydratedSyncData, {
        compoundAction,
        signal: abortController.signal,
        timeoutMs: IMPORT_TIMEOUT_MS,
        onProgress: (update: any) => {
          if (update?.message) {
            setImportProgressText(update.message);
          }
        },
      });

      clearTimeout(timeoutId);

      // Update item status in persistent registry
      if (item.id) {
        updateCloudRegistryItem(item.id, {
          name: report.lessonName,
          ...(resolvedMp3Url ? { mp3Url: resolvedMp3Url } : {}),
          ...(resolvedSourceUrl ? { sourceUrl: resolvedSourceUrl } : {}),
          status: "imported",
          importedAt: Date.now(),
          sentenceCount: report.sentenceCount,
          vocabCount: report.vocabCount,
          compoundCount: report.compoundCount,
          cachedSyncData: report.hydratedSyncData,
          lastError: undefined,
        });
        setRegistryItems(getCloudRegistry());
      } else {
        // Also register in registry if imported directly from Add form
        addToCloudRegistry({
          name: report.lessonName,
          url: item.url.trim(),
          mp3Url: resolvedMp3Url,
          sourceUrl: resolvedSourceUrl,
          description: report.description,
          status: "imported",
          sentenceCount: report.sentenceCount,
          vocabCount: report.vocabCount,
          compoundCount: report.compoundCount,
          cachedSyncData: report.hydratedSyncData,
        });
        setRegistryItems(getCloudRegistry());
      }

      logHistoryEvent({
        type: "restore",
        actionName: "Cloud Lesson Import",
        fileName: report.lessonName,
        details: `Imported lesson "${report.lessonName}" from cloud registry (${report.sentenceCount} sentences, ${report.vocabCount} vocabulary words, ${report.compoundCount} compounds, ${compoundAction === "keep" ? "kept existing custom compound dictionary" : "replaced custom compound dictionary with imported data"})`,
      });

      return report;
    } catch (err: any) {
      clearTimeout(timeoutId);
      const isTimeoutError = isTimedOut || err?.name === "AbortError" || /timed?\s*out/i.test(err?.message || "");
      const finalErrorMsg = isTimeoutError
        ? "Import timed out after 10 seconds. All changes were rolled back safely to eliminate infinite loading loops."
        : (err?.message || "Import failed due to an unexpected error.");

      if (item.id) {
        updateCloudRegistryItem(item.id, { status: "failed", lastError: finalErrorMsg });
        setRegistryItems(getCloudRegistry());
      }

      throw new Error(finalErrorMsg);
    } finally {
      setIsImportInProgress(false);
      setImportingItemId(null);
      setImportProgressText(null);
    }
  };

  // Execute single item import with complete state resolution (loading, success, error)
  const executeSingleItemImport = async (
    item: CloudLessonRegistryItem,
    compoundAction: "keep" | "replace" = "replace"
  ) => {
    // Immediately disable and enter loading state
    setSubmittingItemIds((prev) => new Set(prev).add(item.id));
    setImportingItemId(item.id);
    setIsImportInProgress(true);
    setImportProgressText("Starting import...");
    updateCloudRegistryItem(item.id, { status: "importing", lastError: undefined });
    setRegistryItems(getCloudRegistry());

    try {
      const report = await executeImportForItem(item, compoundAction);

      const resolvedMp3Url =
        item.mp3Url ||
        report.hydratedSyncData?.currentDocument?.mp3Url ||
        report.hydratedSyncData?.mp3Url;
      const resolvedSourceUrl =
        item.sourceUrl ||
        report.hydratedSyncData?.sourceUrl ||
        report.hydratedSyncData?.currentDocument?.sourceUrl;

      // Successfully imported: update persistent registry in IDB & memory
      updateCloudRegistryItem(item.id, {
        name: report.lessonName,
        ...(resolvedMp3Url ? { mp3Url: resolvedMp3Url } : {}),
        ...(resolvedSourceUrl ? { sourceUrl: resolvedSourceUrl } : {}),
        status: "imported",
        importedAt: Date.now(),
        sentenceCount: report.sentenceCount,
        vocabCount: report.vocabCount,
        compoundCount: report.compoundCount,
        cachedSyncData: report.hydratedSyncData,
        lastError: undefined,
      });

      // Execute atomic database update against the persistent server table
      if (item.id) {
        try {
          await executeSqlUpdateCloudLessonRegistry(item.id, {
            name: report.lessonName,
            title: report.lessonName,
            description: report.description,
            url: item.url,
            ...(resolvedMp3Url ? { mp3Url: resolvedMp3Url } : {}),
            ...(resolvedSourceUrl ? { sourceUrl: resolvedSourceUrl } : {}),
            status: "imported",
            sentenceCount: report.sentenceCount,
            vocabCount: report.vocabCount,
            compoundCount: report.compoundCount,
            cachedSyncData: report.hydratedSyncData,
          });
        } catch (sqlErr) {
          console.warn("[CloudLessonImport] Non-critical error during SQL UPDATE:", sqlErr);
        }
      }

      setRegistryItems(getCloudRegistry());

      // Briefly display a success state ('✓ Success') for 3 seconds before automatically resetting back to actionable 'Import' state
      setRecentlySucceededItemIds((prev) => new Set(prev).add(item.id));
      if (successTimersRef.current[item.id]) {
        clearTimeout(successTimersRef.current[item.id]);
      }
      successTimersRef.current[item.id] = setTimeout(() => {
        setRecentlySucceededItemIds((prev) => {
          const next = new Set(prev);
          next.delete(item.id);
          return next;
        });
        delete successTimersRef.current[item.id];
      }, 3000);

      if (onSuccessNotification) {
        const actionLabel =
          compoundAction === "keep"
            ? "Kept existing custom dictionary"
            : "Replaced custom dictionary";
        onSuccessNotification(`Lesson Imported: "${report.lessonName}" (${actionLabel})`);
      }
    } catch (err: any) {
      const finalMsg = err?.message || "Import failed due to an unexpected error.";
      console.error(`[CloudLessonImport] Error importing lesson "${item.name}":`, err);
      updateCloudRegistryItem(item.id, { status: "failed", lastError: finalMsg });
      setRegistryItems(getCloudRegistry());
      alert(`Import failed for "${item.name}": ${finalMsg}`);
    } finally {
      // Always resolve IS_LOADING state upon database write resolution or error
      setSubmittingItemIds((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
      setImportingItemId(null);
      setIsImportInProgress(false);
      setImportProgressText(null);
    }
  };

  // Trigger individual import from registry table
  const handleTriggerIndividualImport = async (item: CloudLessonRegistryItem) => {
    if (
      isImportInProgress ||
      submittingItemIds.has(item.id) ||
      importingItemId !== null ||
      item.status === "importing"
    ) {
      return;
    }

    // Tapping 'Import' on an already-imported card must prompt for overwrite confirmation
    const isAlreadyImported = item.status === "imported" || Boolean(item.importedAt);
    if (isAlreadyImported) {
      setPendingOverwriteItem(item);
      return;
    }

    // Check if there is an explicit compound dictionary collision
    const hasExistingCompounds = (existingCompoundCount ?? 0) > 0;
    const incomingCompounds =
      item.compoundCount ??
      item.cachedSyncData?.customCompoundEntries?.length ??
      0;

    if (hasExistingCompounds && incomingCompounds > 0) {
      if (isAutoBypassEnabled) {
        const currentCount =
          typeof existingCompoundCount === "number"
            ? existingCompoundCount
            : getCustomCompoundEntries().length;
        const chosenAction =
          currentCount >= incomingCompounds ? "keep" : "replace";
        await executeSingleItemImport(item, chosenAction);
        return;
      }
      setPendingImportItem(item);
      return;
    }

    // Direct execution when no dictionary collision
    await executeSingleItemImport(item, "replace");
  };

  // User confirmed overwrite of an already-imported lesson
  const handleConfirmOverwrite = async (item: CloudLessonRegistryItem) => {
    if (isConfirmingOverwrite || isImportInProgress) return;
    setIsConfirmingOverwrite(true);
    setPendingOverwriteItem(null);

    try {
      // Check if there is also an explicit compound dictionary collision
      const hasExistingCompounds = (existingCompoundCount ?? 0) > 0;
      const incomingCompounds =
        item.compoundCount ??
        item.cachedSyncData?.customCompoundEntries?.length ??
        0;

      if (hasExistingCompounds && incomingCompounds > 0) {
        if (isAutoBypassEnabled) {
          const currentCount =
            typeof existingCompoundCount === "number"
              ? existingCompoundCount
              : getCustomCompoundEntries().length;
          const chosenAction =
            currentCount >= incomingCompounds ? "keep" : "replace";
          await executeSingleItemImport(item, chosenAction);
          return;
        }
        setPendingImportItem(item);
        return;
      }

      await executeSingleItemImport(item, "replace");
    } finally {
      setIsConfirmingOverwrite(false);
    }
  };

  // Cancel overwrite confirmation dialog
  const handleCancelOverwrite = () => {
    setPendingOverwriteItem(null);
    setIsConfirmingOverwrite(false);
  };

  // User confirmed action on compound dictionary: proceeds with import
  // Immediately disables confirmation buttons to prevent duplicate submissions
  const handleConfirmImport = async (
    item: CloudLessonRegistryItem,
    compoundAction: "keep" | "replace"
  ) => {
    if (isConfirmingImport || isImportInProgress) return;

    setIsConfirmingImport(true);
    setConfirmingAction(compoundAction);
    setPendingImportItem(null);

    try {
      await executeSingleItemImport(item, compoundAction);
    } finally {
      setIsConfirmingImport(false);
      setConfirmingAction(null);
    }
  };

  // Cancel compound confirmation dialog and re-enable button
  const handleCancelConfirmation = () => {
    setPendingImportItem(null);
    setIsConfirmingImport(false);
    setConfirmingAction(null);
  };

  // Open edit modal for customizing lesson metadata, sentences, and vocabulary
  const handleOpenEditModal = (item: CloudLessonRegistryItem) => {
    setEditingLessonItem(item);
  };

  // Execute import directly from the edit modal with modified metadata
  // Uses 10-second timeout with rollback safety and asynchronous chunked insertion
  const handleExecuteImportFromEdit = async (
    item: CloudLessonRegistryItem,
    editedData: AppSyncData,
    compoundAction: "keep" | "replace"
  ) => {
    if (item.id) {
      updateCloudRegistryItem(item.id, { status: "importing", lastError: undefined });
      setRegistryItems(getCloudRegistry());
      setImportingItemId(item.id);
      setSubmittingItemIds((prev) => new Set(prev).add(item.id));
    }
    setIsImportInProgress(true);

    const abortController = new AbortController();
    let isTimedOut = false;
    const timeoutId = setTimeout(() => {
      isTimedOut = true;
      abortController.abort();
    }, IMPORT_TIMEOUT_MS);

    try {
      const resolvedSourceUrl =
        item.sourceUrl !== undefined
          ? item.sourceUrl
          : editedData.sourceUrl ?? editedData.currentDocument?.sourceUrl;

      // 1. Hydrate into application with chosen compoundAction via chunked background worker
      if (editedData.currentDocument) {
        editedData.currentDocument.mp3Url = item.mp3Url || editedData.currentDocument.mp3Url;
        editedData.currentDocument.sourceUrl = resolvedSourceUrl;
        if (item.url && item.url.trim()) {
          editedData.currentDocument.cloudUrl = item.url.trim();
        }
      }
      editedData.sourceUrl = resolvedSourceUrl;
      // Ensure importing a lesson does not add or carry over entries into the Active Changes log
      delete editedData.chapterModifications;
      await onImportData(editedData, {
        compoundAction,
        signal: abortController.signal,
        timeoutMs: IMPORT_TIMEOUT_MS,
      });

      clearTimeout(timeoutId);

      const doc = editedData.currentDocument;
      const resolvedLessonName = doc?.title || item.name;
      const sentenceCount = doc?.sentences?.length || 0;
      const vocabCount = editedData.savedWords?.length || 0;
      const compoundCount = editedData.customCompoundEntries?.length || 0;

      // 2. Update persistent registry item (including updated url, name, description)
      updateCloudRegistryItem(item.id, {
        name: resolvedLessonName,
        description: doc?.description || item.description,
        url: item.url,
        mp3Url: item.mp3Url,
        sourceUrl: resolvedSourceUrl,
        status: "imported",
        importedAt: Date.now(),
        sentenceCount,
        vocabCount,
        compoundCount,
        cachedSyncData: editedData,
        lastError: undefined,
      });

      // Synchronize with server database table via atomic SQL UPDATE
      try {
        await executeSqlUpdateCloudLessonRegistry(item.id, {
          name: resolvedLessonName,
          title: resolvedLessonName,
          description: doc?.description || item.description,
          url: item.url,
          mp3Url: item.mp3Url ?? "",
          sourceUrl: resolvedSourceUrl ?? "",
          status: "imported",
          sentenceCount,
          vocabCount,
          compoundCount,
          cachedSyncData: editedData,
        });
      } catch (sqlErr) {
        console.warn("[CloudLessonImport] Non-critical error during SQL UPDATE:", sqlErr);
      }

      setRegistryItems(getCloudRegistry());

      // Briefly display a success state ('✓ Success') for 3 seconds before automatically resetting back to actionable 'Import' state
      setRecentlySucceededItemIds((prev) => new Set(prev).add(item.id));
      if (successTimersRef.current[item.id]) {
        clearTimeout(successTimersRef.current[item.id]);
      }
      successTimersRef.current[item.id] = setTimeout(() => {
        setRecentlySucceededItemIds((prev) => {
          const next = new Set(prev);
          next.delete(item.id);
          return next;
        });
        delete successTimersRef.current[item.id];
      }, 3000);

      // 3. Log history event
      logHistoryEvent({
        type: "restore",
        actionName: "Cloud Lesson Import (Customized)",
        fileName: resolvedLessonName,
        details: `Imported edited lesson "${resolvedLessonName}" from cloud registry (${sentenceCount} sentences, ${vocabCount} vocabulary words, ${compoundCount} compounds, ${
          compoundAction === "keep"
            ? "kept existing custom compound dictionary"
            : "replaced custom compound dictionary with imported data"
        })`,
      });

      if (onSuccessNotification) {
        const actionLabel =
          compoundAction === "keep"
            ? "Kept existing custom dictionary"
            : "Replaced custom dictionary";
        onSuccessNotification(`Lesson Imported: "${resolvedLessonName}" (${actionLabel})`);
      }

      setEditingLessonItem(null);
    } catch (err: any) {
      clearTimeout(timeoutId);
      const isTimeoutError = isTimedOut || err?.name === "AbortError" || /timed?\s*out/i.test(err?.message || "");
      const finalErrorMsg = isTimeoutError
        ? "Import timed out after 10 seconds. All changes were rolled back safely to eliminate infinite loading loops."
        : (err?.message || "Import failed.");

      if (item.id) {
        updateCloudRegistryItem(item.id, { status: "failed", lastError: finalErrorMsg });
        setRegistryItems(getCloudRegistry());
      }
      throw new Error(finalErrorMsg);
    } finally {
      setIsImportInProgress(false);
      setImportingItemId(null);
      if (item.id) {
        setSubmittingItemIds((prev) => {
          const next = new Set(prev);
          next.delete(item.id);
          return next;
        });
      }
    }
  };

  // Save metadata changes to registry item without importing to local DB immediately
  const handleSaveToRegistryOnly = async (
    item: CloudLessonRegistryItem,
    editedData: AppSyncData
  ) => {
    const doc = editedData.currentDocument;
    const resolvedLessonName = doc?.title || item.name || item.title || "Cloud Lesson";
    const resolvedDesc = doc?.description !== undefined ? doc.description : item.description;
    const resolvedUrl = item.url;
    const sentenceCount = doc?.sentences?.length || 0;
    const vocabCount = editedData.savedWords?.length || 0;
    const compoundCount = editedData.customCompoundEntries?.length || 0;

    const resolvedSourceUrl =
      item.sourceUrl !== undefined
        ? item.sourceUrl
        : editedData.sourceUrl ?? doc?.sourceUrl;

    await executeSqlUpdateCloudLessonRegistry(item.id, {
      title: resolvedLessonName,
      name: resolvedLessonName,
      description: resolvedDesc,
      url: resolvedUrl,
      mp3Url: item.mp3Url ?? "",
      sourceUrl: resolvedSourceUrl ?? "",
      sentenceCount,
      vocabCount,
      compoundCount,
      cachedSyncData: editedData,
      lastError: undefined,
    });
    updateCloudRegistryItem(item.id, {
      name: resolvedLessonName,
      description: resolvedDesc,
      url: resolvedUrl,
      mp3Url: item.mp3Url,
      sourceUrl: resolvedSourceUrl,
      sentenceCount,
      vocabCount,
      compoundCount,
      cachedSyncData: editedData,
      lastError: undefined,
    });

    setRegistryItems(getCloudRegistry());
    if (onSuccessNotification) {
      onSuccessNotification(`Saved lesson metadata "${resolvedLessonName}" to registry`);
    }
  };

  // Toggle pinned status of a cloud lesson item so it stays at the top of the list
  const handleTogglePin = (id: string) => {
    const isNowPinned = togglePinCloudLesson(id);
    const updated = getCloudRegistry();
    setRegistryItems(updated);
    const item = updated.find((i) => i.id === id);
    const lessonTitle = item?.name || "Lesson";
    const msg = isNowPinned ? `Pinned "${lessonTitle}" to top` : `Unpinned "${lessonTitle}"`;
    setSaveFeedback(msg);
    setTimeout(() => {
      setSaveFeedback((prev) => (prev === msg ? null : prev));
    }, 2500);
  };

  // Filter items based on chapter selection and search query
  const filteredItems = registryItems.filter((item) => {
    // 1. Chapter filter
    if (selectedChapter !== "all") {
      const itemChapters = getItemChapters(item);
      if (selectedChapter === "uncategorized") {
        if (itemChapters.length > 0) return false;
      } else {
        if (!itemChapters.includes(selectedChapter)) return false;
      }
    }

    // 2. Search query filter
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase().trim();
      const itemChapters = getItemChapters(item);
      const matchesChapter = itemChapters.some(
        (ch) =>
          ch.toLowerCase().includes(query) ||
          `chapter ${ch.toLowerCase()}`.includes(query) ||
          `ch ${ch.toLowerCase()}`.includes(query)
      );
      return (
        item.name.toLowerCase().includes(query) ||
        item.url.toLowerCase().includes(query) ||
        (item.sourceUrl && item.sourceUrl.toLowerCase().includes(query)) ||
        (item.description && item.description.toLowerCase().includes(query)) ||
        matchesChapter
      );
    }

    return true;
  });

  // Helper to extract file name or lesson name from item
  const getItemFileName = (item: CloudLessonRegistryItem): string => {
    if (item.name && item.name.trim()) return item.name.trim();
    if (item.url) {
      try {
        const parsed = new URL(item.url);
        const parts = parsed.pathname.split("/").filter(Boolean);
        if (parts.length > 0) return parts[parts.length - 1];
      } catch {
        const parts = item.url.split("/").filter(Boolean);
        if (parts.length > 0) return parts[parts.length - 1];
      }
    }
    return "";
  };

  // Sort items (pinned lessons ALWAYS stay at the top of the list)
  const sortedItems = [...filteredItems].sort((a, b) => {
    const isPinnedA = Boolean(a.isPinned);
    const isPinnedB = Boolean(b.isPinned);
    if (isPinnedA !== isPinnedB) {
      return isPinnedA ? -1 : 1;
    }

    // If both items are pinned and user is sorting by date, prefer most recently pinned
    if (isPinnedA && isPinnedB && sortBy === "date") {
      const pinTimeA = a.pinnedAt || a.createdAt || 0;
      const pinTimeB = b.pinnedAt || b.createdAt || 0;
      if (pinTimeA !== pinTimeB) {
        return sortOrder === "desc" ? pinTimeB - pinTimeA : pinTimeA - pinTimeB;
      }
    }

    if (sortBy === "name") {
      const nameA = getItemFileName(a);
      const nameB = getItemFileName(b);
      const cmp = nameA.localeCompare(nameB, undefined, { numeric: true, sensitivity: "base" });
      return sortOrder === "desc" ? -cmp : cmp;
    }
    // Sort by Date Added (createdAt)
    const timeA = a.createdAt || 0;
    const timeB = b.createdAt || 0;
    return sortOrder === "desc" ? timeB - timeA : timeA - timeB;
  });

  if (!isOpen) return null;

  return (
    <div
      id="modal-cloud-lesson-import"
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-200"
      onClick={(e) => {
        if (
          e.target === e.currentTarget &&
          phase !== "downloading" &&
          phase !== "hydrating"
        ) {
          onClose();
        }
      }}
    >
      <div className="relative w-full max-w-3xl bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[96vh] sm:max-h-[92vh] h-full sm:h-auto">
        {/* Header */}
        <div className="px-4 py-3.5 sm:px-6 sm:py-4 border-b border-slate-100 dark:border-slate-800 flex items-start sm:items-center justify-between bg-slate-50/80 dark:bg-slate-800/50 shrink-0 gap-3">
          <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
            <div className="w-10 h-10 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center shadow-xs shrink-0">
              <CloudDownload className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white break-words leading-snug">
                  Cloud Lesson Import
                </h2>
                <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-md bg-sky-100 text-sky-700 dark:bg-sky-950/70 dark:text-sky-300 shrink-0">
                  Registry & Queue
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 break-words leading-relaxed mt-0.5">
                Manage cloud lessons, prepare offline downloads, and import with one click
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {/* 3-dots (⋮) header dropdown menu */}
            <div className="relative" ref={headerMenuRef}>
              <button
                type="button"
                id="btn-cloud-header-menu"
                data-testid="btn-cloud-header-menu"
                onClick={() => setIsHeaderMenuOpen((prev) => !prev)}
                className={`min-w-[40px] min-h-[40px] p-2 rounded-xl border transition-all cursor-pointer flex items-center justify-center ${
                  isHeaderMenuOpen
                    ? "bg-sky-100 dark:bg-sky-950/80 text-sky-700 dark:text-sky-300 border-sky-300 dark:border-sky-700 shadow-xs"
                    : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 border-transparent"
                }`}
                title="Options menu"
                aria-label="Options menu"
                aria-haspopup="true"
                aria-expanded={isHeaderMenuOpen}
              >
                <MoreVertical className="w-5 h-5" />
              </button>

              {/* Dropdown Menu */}
              {isHeaderMenuOpen && (
                <div
                  id="cloud-header-dropdown-menu"
                  data-testid="cloud-header-dropdown-menu"
                  className="absolute right-0 top-full mt-1.5 w-60 bg-white dark:bg-slate-800 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-700 py-1.5 z-50 animate-in fade-in zoom-in-95 duration-150 text-xs"
                  role="menu"
                >
                  <div className="px-3.5 py-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-100 dark:border-slate-700/60">
                    Registry Actions
                  </div>

                  {/* Add to Registry */}
                  <button
                    type="button"
                    id="btn-menu-add-to-registry"
                    data-testid="btn-menu-add-to-registry"
                    role="menuitem"
                    onClick={() => {
                      setIsHeaderMenuOpen(false);
                      setPhase("idle");
                      setErrorMessage(null);
                      setLessonNameError(null);
                      setLessonNameTouched(false);
                      setActiveTab("add");
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-slate-800 dark:text-slate-100 hover:bg-sky-50 dark:hover:bg-sky-950/60 hover:text-sky-700 dark:hover:text-sky-300 transition-colors font-medium cursor-pointer"
                  >
                    <div className="w-7 h-7 rounded-lg bg-sky-100 dark:bg-sky-900/60 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0">
                      <Plus className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-slate-900 dark:text-slate-100">Add to Registry</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">Add new cloud lesson</div>
                    </div>
                  </button>

                  <div className="my-1 border-t border-slate-100 dark:border-slate-700/60" />

                  {/* Export */}
                  <button
                    type="button"
                    id="btn-export-cloud-registry"
                    data-testid="btn-export-cloud-registry"
                    role="menuitem"
                    onClick={() => {
                      setIsHeaderMenuOpen(false);
                      handleExportRegistry();
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700/70 transition-colors font-medium cursor-pointer"
                    title="Export Cloud Lessons URL/Name list (Lesson-Registry.json)"
                  >
                    <div className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                      <Download className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-slate-900 dark:text-slate-100">Export</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">Save registry as JSON file</div>
                    </div>
                  </button>

                  {/* Import */}
                  <button
                    type="button"
                    id="btn-import-cloud-registry"
                    data-testid="btn-import-cloud-registry"
                    role="menuitem"
                    onClick={() => {
                      setIsHeaderMenuOpen(false);
                      handleTriggerRegistryImport();
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700/70 transition-colors font-medium cursor-pointer"
                    title="Import Cloud Lessons URL/Name list (.cloud-registry.json)"
                  >
                    <div className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                      <Upload className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-slate-900 dark:text-slate-100">Import</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">Load registry from JSON file</div>
                    </div>
                  </button>
                </div>
              )}
            </div>

            <button
              id="btn-close-cloud-import-modal"
              type="button"
              onClick={onClose}
              disabled={phase === "downloading" || phase === "hydrating"}
              className="min-w-[40px] min-h-[40px] p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors disabled:opacity-50 cursor-pointer flex items-center justify-center"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="px-4 sm:px-6 pt-3 pb-0 bg-slate-50/50 dark:bg-slate-900/50 border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0 overflow-x-auto">
          <div className="flex items-center gap-2 min-w-0">
            <button
              id="tab-cloud-registry"
              type="button"
              onClick={() => setActiveTab("registry")}
              className={`flex items-center gap-2 px-3.5 py-2.5 rounded-t-xl text-xs font-bold transition-all border-b-2 cursor-pointer whitespace-nowrap ${
                activeTab === "registry"
                  ? "border-sky-600 text-sky-600 dark:text-sky-400 bg-white dark:bg-slate-800/80 shadow-2xs"
                  : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100/60 dark:hover:bg-slate-800/40"
              }`}
            >
              <ListOrdered className="w-4 h-4 shrink-0" />
              <span>Cloud Lesson Registry</span>
              <span className="ml-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                {registryItems.length}
              </span>
            </button>

            {activeTab === "add" && (
              <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-t-xl text-xs font-bold border-b-2 border-sky-600 text-sky-600 dark:text-sky-400 bg-white dark:bg-slate-800/80 shadow-2xs whitespace-nowrap">
                <Plus className="w-4 h-4 shrink-0" />
                <span>Add to Registry</span>
              </div>
            )}
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-5 flex-1">
          {/* Hidden file input for .cloud-registry.json */}
          <input
            ref={registryFileInputRef}
            type="file"
            accept=".cloud-registry.json,.json"
            onChange={handleImportRegistryFile}
            className="hidden"
            id="input-cloud-registry-file"
          />

          {/* Global Save/Import feedback banner */}
          {saveFeedback && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs flex items-center justify-between gap-2 animate-in fade-in slide-in-from-top-1">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="font-semibold">{saveFeedback}</span>
              </div>
              <button
                type="button"
                onClick={() => setSaveFeedback(null)}
                className="text-emerald-700 dark:text-emerald-300 hover:opacity-75 cursor-pointer px-1.5 py-0.5 rounded text-xs font-bold"
              >
                ✕
              </button>
            </div>
          )}

          {/* Registry tab error banner */}
          {errorMessage && activeTab === "registry" && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200 text-xs flex items-center justify-between gap-2 animate-in fade-in slide-in-from-top-1">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                <span className="font-semibold">{errorMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => setErrorMessage(null)}
                className="text-rose-700 dark:text-rose-300 hover:opacity-75 cursor-pointer px-1.5 py-0.5 rounded text-xs font-bold"
              >
                ✕
              </button>
            </div>
          )}

          {/* TAB 1: CLOUD LESSON REGISTRY */}
          {activeTab === "registry" && (
            <div className="space-y-4">
              {/* Controls bar: Search, Chapter Filter & Sort */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 w-full">
                {/* Search input */}
                <div className="relative w-full sm:flex-1 min-w-0">
                  <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    id="input-registry-search"
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search by lesson name or URL..."
                    className="w-full min-h-[40px] pl-10 pr-3.5 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/70 text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto shrink-0">
                  {/* Chapter Filter Dropdown Button */}
                  <div className="relative min-w-0" ref={chapterMenuRef}>
                    <button
                      id="btn-filter-chapter"
                      data-testid="btn-filter-chapter"
                      type="button"
                      onClick={() => setIsChapterMenuOpen((prev) => !prev)}
                      className={`w-full sm:w-auto min-h-[40px] flex items-center justify-between sm:justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer min-w-0 ${
                        selectedChapter !== "all"
                          ? "bg-sky-50 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 border-sky-300 dark:border-sky-700 shadow-2xs font-bold"
                          : "text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border-slate-200 dark:border-slate-700"
                      }`}
                      title={`Filter lessons by chapter (Currently: ${
                        selectedChapter === "all"
                          ? "All Chapters"
                          : selectedChapter === "uncategorized"
                          ? "No Chapter"
                          : /^\d+$/.test(selectedChapter)
                          ? `Chapter ${selectedChapter}`
                          : selectedChapter
                      })`}
                      aria-haspopup="true"
                      aria-expanded={isChapterMenuOpen}
                    >
                      <div className="flex items-center gap-1.5 min-w-0 flex-1 sm:flex-initial">
                        <Bookmark className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                        <span className="truncate max-w-[110px] xs:max-w-[140px] sm:max-w-[160px] text-left sm:text-center leading-tight">
                          {selectedChapter === "all"
                            ? "Chapter"
                            : selectedChapter === "uncategorized"
                            ? "No Chapter"
                            : /^\d+$/.test(selectedChapter)
                            ? `Ch. ${selectedChapter}`
                            : selectedChapter}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0 ml-1">
                        {selectedChapter !== "all" && (
                          <span className="w-1.5 h-1.5 rounded-full bg-sky-500 shrink-0" />
                        )}
                        <ChevronDown
                          className={`w-3 h-3 text-slate-400 shrink-0 transition-transform ${
                            isChapterMenuOpen ? "rotate-180" : ""
                          }`}
                        />
                      </div>
                    </button>

                    {/* Chapter Filter Menu Dropdown */}
                    {isChapterMenuOpen && (
                      <div
                        id="chapter-filter-dropdown-menu"
                        data-testid="chapter-filter-dropdown-menu"
                        className="absolute left-0 sm:left-auto sm:right-0 top-full mt-1 w-64 max-w-[calc(100vw-2.5rem)] sm:max-w-xs max-h-72 overflow-y-auto bg-white dark:bg-slate-800 rounded-xl shadow-xl border border-slate-200 dark:border-slate-700 py-1 z-50 animate-in fade-in zoom-in-95 duration-100"
                      >
                        <div className="px-3 py-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-100 dark:border-slate-700/60 flex items-center justify-between">
                          <span>Filter by Chapter</span>
                          {selectedChapter !== "all" && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedChapter("all");
                                setIsChapterMenuOpen(false);
                              }}
                              className="text-[10px] text-sky-600 dark:text-sky-400 hover:underline font-bold cursor-pointer"
                            >
                              Reset
                            </button>
                          )}
                        </div>

                        {/* All Chapters option */}
                        <button
                          type="button"
                          id="btn-chapter-filter-all"
                          data-testid="btn-chapter-filter-all"
                          onClick={() => {
                            setSelectedChapter("all");
                            setIsChapterMenuOpen(false);
                          }}
                          className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-700/60 cursor-pointer ${
                            selectedChapter === "all"
                              ? "text-sky-600 dark:text-sky-400 font-bold bg-sky-50/50 dark:bg-sky-950/30"
                              : "text-slate-700 dark:text-slate-300 font-medium"
                          }`}
                        >
                          <span className="flex items-center gap-1.5">
                            <Layers className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>All Chapters</span>
                          </span>
                          <div className="flex items-center gap-1 shrink-0 ml-1">
                            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400 font-semibold">
                              {registryItems.length}
                            </span>
                            {selectedChapter === "all" && <Check className="w-3.5 h-3.5 text-sky-500" />}
                          </div>
                        </button>

                        {/* Specific Chapters */}
                        {availableChapters.map((ch) => {
                          const count = chapterCounts[ch] || 0;
                          const isSelected = selectedChapter === ch;
                          return (
                            <button
                              key={ch}
                              type="button"
                              id={`btn-chapter-filter-${ch}`}
                              data-testid={`btn-chapter-filter-${ch}`}
                              onClick={() => {
                                setSelectedChapter(ch);
                                setIsChapterMenuOpen(false);
                              }}
                              className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-700/60 cursor-pointer gap-2 ${
                                isSelected
                                  ? "text-sky-600 dark:text-sky-400 font-bold bg-sky-50/50 dark:bg-sky-950/30"
                                  : "text-slate-700 dark:text-slate-300 font-medium"
                              }`}
                            >
                              <span className="flex items-start gap-1.5 flex-1 min-w-0 pr-1">
                                <Bookmark className="w-3.5 h-3.5 text-indigo-500 shrink-0 mt-0.5" />
                                <span className="break-words break-all whitespace-normal leading-snug">
                                  {/^\d+$/.test(ch) ? `Chapter ${ch}` : ch}
                                </span>
                              </span>
                              <div className="flex items-center gap-1 shrink-0">
                                <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400 font-semibold">
                                  {count}
                                </span>
                                {isSelected && <Check className="w-3.5 h-3.5 text-sky-500 shrink-0" />}
                              </div>
                            </button>
                          );
                        })}

                        {/* Uncategorized / No chapter */}
                        {uncategorizedCount > 0 && (
                          <>
                            <div className="my-1 border-t border-slate-100 dark:border-slate-700/60" />
                            <button
                              type="button"
                              id="btn-chapter-filter-uncategorized"
                              data-testid="btn-chapter-filter-uncategorized"
                              onClick={() => {
                                setSelectedChapter("uncategorized");
                                setIsChapterMenuOpen(false);
                              }}
                              className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-700/60 cursor-pointer ${
                                selectedChapter === "uncategorized"
                                  ? "text-sky-600 dark:text-sky-400 font-bold bg-sky-50/50 dark:bg-sky-950/30"
                                  : "text-slate-700 dark:text-slate-300 font-medium"
                              }`}
                            >
                              <span className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                                <span>No Chapter</span>
                              </span>
                              <div className="flex items-center gap-1 shrink-0">
                                <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400 font-semibold">
                                  {uncategorizedCount}
                                </span>
                                {selectedChapter === "uncategorized" && (
                                  <Check className="w-3.5 h-3.5 text-sky-500" />
                                )}
                              </div>
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Sort Dropdown Button */}
                  <div className="relative min-w-0" ref={sortMenuRef}>
                    <button
                      id="btn-toggle-sort-order"
                      type="button"
                      onClick={() => setIsSortMenuOpen((prev) => !prev)}
                      className="w-full sm:w-auto min-h-[40px] flex items-center justify-between sm:justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer min-w-0"
                      title={`Sort options (Currently: ${
                        sortBy === "name"
                          ? sortOrder === "asc"
                            ? "File Name: A → Z"
                            : "File Name: Z → A"
                          : sortOrder === "desc"
                          ? "Date: Newest"
                          : "Date: Oldest"
                      })`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <ArrowUpDown className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                        <span className="break-words">Sort</span>
                      </div>
                      <ChevronDown className={`w-3 h-3 text-slate-400 shrink-0 transition-transform ml-1 ${isSortMenuOpen ? "rotate-180" : ""}`} />
                    </button>

                    {/* Sort Menu Dropdown */}
                    {isSortMenuOpen && (
                      <div className="absolute right-0 top-full mt-1 w-52 max-w-[calc(100vw-2.5rem)] sm:max-w-xs bg-white dark:bg-slate-800 rounded-xl shadow-lg border border-slate-200 dark:border-slate-700 py-1 z-50 animate-in fade-in zoom-in-95 duration-100">
                        <div className="px-3 py-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-100 dark:border-slate-700/60">
                          Sort Lessons By
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSortBy("name");
                            setSortOrder("asc");
                            setIsSortMenuOpen(false);
                          }}
                          className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-700/60 cursor-pointer ${
                            sortBy === "name" && sortOrder === "asc"
                              ? "text-sky-600 dark:text-sky-400 font-bold bg-sky-50/50 dark:bg-sky-950/30"
                              : "text-slate-700 dark:text-slate-300 font-medium"
                          }`}
                        >
                          <span>File Name (A → Z)</span>
                          {sortBy === "name" && sortOrder === "asc" && <Check className="w-3.5 h-3.5 text-sky-500" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSortBy("name");
                            setSortOrder("desc");
                            setIsSortMenuOpen(false);
                          }}
                          className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-700/60 cursor-pointer ${
                            sortBy === "name" && sortOrder === "desc"
                              ? "text-sky-600 dark:text-sky-400 font-bold bg-sky-50/50 dark:bg-sky-950/30"
                              : "text-slate-700 dark:text-slate-300 font-medium"
                          }`}
                        >
                          <span>File Name (Z → A)</span>
                          {sortBy === "name" && sortOrder === "desc" && <Check className="w-3.5 h-3.5 text-sky-500" />}
                        </button>
                        <div className="my-1 border-t border-slate-100 dark:border-slate-700/60" />
                        <button
                          type="button"
                          onClick={() => {
                            setSortBy("date");
                            setSortOrder("desc");
                            setIsSortMenuOpen(false);
                          }}
                          className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-700/60 cursor-pointer ${
                            sortBy === "date" && sortOrder === "desc"
                              ? "text-sky-600 dark:text-sky-400 font-bold bg-sky-50/50 dark:bg-sky-950/30"
                              : "text-slate-700 dark:text-slate-300 font-medium"
                          }`}
                        >
                          <span>Date: Newest First</span>
                          {sortBy === "date" && sortOrder === "desc" && <Check className="w-3.5 h-3.5 text-sky-500" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSortBy("date");
                            setSortOrder("asc");
                            setIsSortMenuOpen(false);
                          }}
                          className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-700/60 cursor-pointer ${
                            sortBy === "date" && sortOrder === "asc"
                              ? "text-sky-600 dark:text-sky-400 font-bold bg-sky-50/50 dark:bg-sky-950/30"
                              : "text-slate-700 dark:text-slate-300 font-medium"
                          }`}
                        >
                          <span>Date: Oldest First</span>
                          {sortBy === "date" && sortOrder === "asc" && <Check className="w-3.5 h-3.5 text-sky-500" />}
                        </button>
                        <div className="mt-1 px-3 py-1.5 text-[10px] text-amber-600 dark:text-amber-400 bg-amber-50/60 dark:bg-amber-950/40 border-t border-slate-100 dark:border-slate-700/60 flex items-center gap-1.5 font-medium">
                          <Pin className="w-2.5 h-2.5 fill-amber-500 shrink-0 -rotate-45" />
                          <span>Pinned lessons always stay at top</span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Active Chapter Filter Indicator Banner */}
              {selectedChapter !== "all" && (
                <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-sky-50/90 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/80 text-xs animate-in fade-in flex-wrap sm:flex-nowrap gap-2 min-w-0">
                  <div className="flex items-center gap-2 text-sky-900 dark:text-sky-200 min-w-0 flex-1">
                    <Bookmark className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                    <span className="min-w-0 leading-snug break-words">
                      Filtered by:{" "}
                      <strong className="text-sky-700 dark:text-sky-300 font-bold inline-block max-w-[160px] xs:max-w-[220px] sm:max-w-[340px] truncate align-bottom">
                        {selectedChapter === "uncategorized"
                          ? "No Chapter / Uncategorized"
                          : /^\d+$/.test(selectedChapter)
                          ? `Chapter ${selectedChapter}`
                          : selectedChapter}
                      </strong>{" "}
                      ({filteredItems.length} {filteredItems.length === 1 ? "lesson" : "lessons"})
                    </span>
                  </div>
                  <button
                    type="button"
                    id="btn-clear-chapter-filter"
                    onClick={() => setSelectedChapter("all")}
                    className="text-[11px] font-bold text-sky-700 hover:text-sky-900 dark:text-sky-400 dark:hover:text-sky-200 underline cursor-pointer shrink-0 ml-auto whitespace-nowrap"
                  >
                    Clear Filter
                  </button>
                </div>
              )}

              {/* Registry Items List */}
              {sortedItems.length === 0 ? (
                <div className="p-8 text-center rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 mx-auto flex items-center justify-center">
                    <ListOrdered className="w-6 h-6" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                      {selectedChapter !== "all"
                        ? `No lessons found for Chapter ${selectedChapter}`
                        : searchQuery
                        ? "No matching lessons found in registry"
                        : "Cloud Lesson Registry is empty"}
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto">
                      {selectedChapter !== "all"
                        ? "Try selecting another chapter or clear the filter to view all lessons."
                        : "Save lessons and remote JSON links to your queue for future download and practice."}
                    </p>
                  </div>
                  <div className="flex items-center justify-center gap-2 pt-2 flex-wrap">
                    {selectedChapter !== "all" ? (
                      <button
                        type="button"
                        onClick={() => setSelectedChapter("all")}
                        className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-sky-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 transition-colors cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Show All Chapters</span>
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setPhase("idle");
                            setErrorMessage(null);
                            setActiveTab("add");
                          }}
                          className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 transition-colors cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add Lesson URL</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleTriggerRegistryImport}
                          className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 transition-colors cursor-pointer"
                          title="Import Cloud Lessons URL/Name list (.cloud-registry.json)"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>Import Registry</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {/* Table header */}
                  <div className="flex items-center justify-between px-3 py-1.5 text-[11px] font-semibold text-slate-400 uppercase tracking-wider flex-wrap gap-2">
                    <span>
                      Lessons ({sortedItems.length})
                      {registryItems.some((i) => i.isPinned) && (
                        <span className="text-amber-600 dark:text-amber-400 font-bold ml-1">
                          • {registryItems.filter((i) => i.isPinned).length} pinned to top
                        </span>
                      )}
                      {" — "}
                      Sorted by {sortBy === "name" ? "File Name" : "Date"} ({sortOrder === "desc" ? "Descending" : "Ascending"})
                    </span>
                  </div>

                  {/* Item Cards — Compact Two-Tier Vertical Layout */}
                  {sortedItems.map((item) => {
                    const isPinned = Boolean(item.isPinned);
                    const itemChapters = getItemChapters(item);
                    const resolvedVocabCount =
                      item.vocabCount ??
                      (Array.isArray(item.cachedSyncData?.savedWords)
                        ? item.cachedSyncData.savedWords.length
                        : Array.isArray((item.cachedSyncData as any)?.vocabulary_entries)
                        ? (item.cachedSyncData as any).vocabulary_entries.length
                        : undefined);
                    const hasMetrics =
                      item.sentenceCount !== undefined ||
                      resolvedVocabCount !== undefined ||
                      item.compoundCount !== undefined ||
                      item.cachedSyncData?.customCompoundEntries !== undefined;
                    const effectiveSourceUrl =
                      item.sourceUrl ||
                      item.cachedSyncData?.sourceUrl ||
                      item.cachedSyncData?.currentDocument?.sourceUrl ||
                      "";
                    const safeSourceHref = getSafeExternalHref(effectiveSourceUrl);
                    const isEditingSource = editingSourceItemId === item.id;
                    const dlProgress = offlineDownloadingIds[item.id];
                    const manifest = offlineManifests[item.id];
                    const offlineErr = offlineErrors[item.id];

                    return (
                      <div
                        key={item.id}
                        id={`registry-item-${item.id}`}
                        data-testid={`registry-item-${item.id}`}
                        data-is-pinned={isPinned ? "true" : "false"}
                        className={`p-3.5 sm:p-4 rounded-2xl border transition-all w-full min-w-0 flex flex-col gap-3 ${
                          isPinned
                            ? "border-amber-300 dark:border-amber-700/80 bg-gradient-to-br from-amber-50/50 via-white to-amber-50/20 dark:from-amber-950/25 dark:via-slate-800/85 dark:to-slate-800/70 shadow-xs"
                            : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800/70 hover:border-slate-300 dark:hover:border-slate-700"
                        }`}
                      >
                        {/* Tier 1: Lesson Title, Description, Metrics, Compact Link Icons & Offline Status */}
                        <div className="min-w-0 w-full space-y-2">
                          <div
                            id={`lesson-title-container-${item.id}`}
                            data-testid={`lesson-title-container-${item.id}`}
                            className="flex items-start justify-between gap-2.5 min-w-0 w-full"
                          >
                            <div className="flex items-start gap-2 min-w-0 flex-1">
                              <button
                                id={`btn-pin-toggle-icon-${item.id}`}
                                data-testid={`btn-pin-toggle-icon-${item.id}`}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleTogglePin(item.id);
                                }}
                                className={`p-1.5 -ml-1 rounded-lg transition-all cursor-pointer shrink-0 ${
                                  isPinned
                                    ? "text-amber-600 dark:text-amber-400 hover:text-amber-700 bg-amber-100/70 dark:bg-amber-950/80"
                                    : "text-slate-300 dark:text-slate-600 hover:text-amber-500 hover:bg-slate-100 dark:hover:bg-slate-700/60"
                                }`}
                                title={isPinned ? `Unpin "${item.name}" from top` : `Pin "${item.name}" to top`}
                                aria-label={isPinned ? `Unpin "${item.name}"` : `Pin "${item.name}" to top`}
                              >
                                <Pin
                                  className={`w-4 h-4 transition-transform ${
                                    isPinned ? "fill-amber-500 text-amber-500 -rotate-45" : ""
                                  }`}
                                />
                              </button>

                              <div className="min-w-0 flex-1 space-y-1">
                                <h4
                                  className="text-sm sm:text-base font-bold text-slate-900 dark:text-white break-words whitespace-normal leading-snug"
                                  title={item.name}
                                >
                                  {item.name}
                                </h4>

                                {(itemChapters.length > 0 || isPinned) && (
                                  <div className="flex items-center flex-wrap gap-1.5">
                                    {itemChapters.length > 0 && (
                                      <button
                                        type="button"
                                        id={`badge-chapter-${item.id}`}
                                        data-testid={`badge-chapter-${item.id}`}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setSelectedChapter(itemChapters[0]);
                                        }}
                                        className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/70 dark:hover:bg-indigo-900/80 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/80 shrink-0 select-none cursor-pointer transition-colors"
                                        title={`Filter by Chapter ${itemChapters.join(", ")}`}
                                      >
                                        <Bookmark className="w-3 h-3 text-indigo-500 shrink-0" />
                                        <span className="break-words">
                                          {itemChapters.map((ch) => (/^\d+$/.test(ch) ? `Ch. ${ch}` : ch)).join(", ")}
                                        </span>
                                      </button>
                                    )}

                                    {isPinned && (
                                      <span
                                        id={`badge-pinned-${item.id}`}
                                        data-testid={`badge-pinned-${item.id}`}
                                        className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/80 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/80 shrink-0 select-none uppercase tracking-wider"
                                        title="Pinned lesson always stays at top"
                                      >
                                        <Pin className="w-2.5 h-2.5 fill-amber-500 -rotate-45" />
                                        <span>Pinned</span>
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>

                            {item.status === "failed" && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-md bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 shrink-0">
                                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                <span>Failed</span>
                              </span>
                            )}
                          </div>

                          {item.description && (
                            <p className="text-xs text-slate-600 dark:text-slate-300 break-words leading-relaxed">
                              {item.description}
                            </p>
                          )}

                          {/* Compact Metadata + Link Icons Strip (URLs hidden) */}
                          <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5 min-w-0">
                            {hasMetrics ? (
                              <div
                                id={`registry-item-summary-bar-${item.id}`}
                                data-testid={`registry-item-summary-bar-${item.id}`}
                                className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400 flex-wrap tabular-nums min-w-0"
                              >
                                {item.sentenceCount !== undefined && (
                                  <span
                                    id={`card-metric-sentences-${item.id}`}
                                    data-testid={`card-metric-sentences-${item.id}`}
                                  >
                                    {item.sentenceCount} sentences
                                  </span>
                                )}

                                {resolvedVocabCount !== undefined && (
                                  <>
                                    {item.sentenceCount !== undefined && (
                                      <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                                    )}
                                    <span
                                      id={`card-metric-vocab-${item.id}`}
                                      data-testid={`card-metric-vocab-${item.id}`}
                                    >
                                      {resolvedVocabCount} vocab
                                    </span>
                                  </>
                                )}

                                {(item.compoundCount !== undefined ||
                                  item.cachedSyncData?.customCompoundEntries !== undefined) && (
                                  <>
                                    {(item.sentenceCount !== undefined || resolvedVocabCount !== undefined) && (
                                      <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                                    )}
                                    <span
                                      id={`card-metric-compounds-${item.id}`}
                                      data-testid={`card-metric-compounds-${item.id}`}
                                      className="text-amber-600 dark:text-amber-400 font-semibold"
                                    >
                                      {item.compoundCount ?? item.cachedSyncData?.customCompoundEntries?.length ?? 0}{" "}
                                      {(item.compoundCount ?? item.cachedSyncData?.customCompoundEntries?.length ?? 0) === 1
                                        ? "compound"
                                        : "compounds"}
                                    </span>
                                  </>
                                )}
                              </div>
                            ) : (
                              <div />
                            )}

                            {/* Compact Link Icons (Cloud Copy, MP3 Indicator, Lesson Source Open/Edit) without displaying URL strings */}
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleCopyUrl(item.id, item.url)}
                                className="w-8 h-8 rounded-lg text-slate-500 dark:text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-slate-700/60 transition-colors cursor-pointer shrink-0 inline-flex items-center justify-center"
                                title="Copy Cloud Location URL"
                                aria-label={`Copy cloud location URL for "${item.name}"`}
                              >
                                {copiedId === item.id ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5 shrink-0" />
                                )}
                              </button>

                              <span
                                id={`card-mp3-field-container-${item.id}`}
                                data-testid={`card-mp3-field-container-${item.id}`}
                                className={`w-8 h-8 rounded-lg inline-flex items-center justify-center shrink-0 ${
                                  item.mp3Url
                                    ? "text-indigo-600 dark:text-indigo-400 bg-indigo-50/70 dark:bg-indigo-950/50"
                                    : "text-slate-300 dark:text-slate-600"
                                }`}
                                title={item.mp3Url ? "MP3 Audio attached" : "No MP3 audio attached"}
                                aria-label={item.mp3Url ? "MP3 Audio attached" : "No MP3 audio attached"}
                              >
                                <Music className="w-3.5 h-3.5 shrink-0" />
                              </span>

                              <div
                                id={`card-source-url-field-container-${item.id}`}
                                data-testid={`card-source-url-field-container-${item.id}`}
                                className="inline-flex items-center gap-1 shrink-0"
                              >
                                {safeSourceHref && (
                                  <a
                                    id={`btn-open-source-url-${item.id}`}
                                    data-testid={`btn-open-source-url-${item.id}`}
                                    href={safeSourceHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="w-8 h-8 rounded-lg text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/60 transition-colors shrink-0 inline-flex items-center justify-center"
                                    title="Open Lesson Source link in new tab"
                                    aria-label={`Open lesson source link for "${item.name}"`}
                                  >
                                    <Globe className="w-3.5 h-3.5 shrink-0" />
                                  </a>
                                )}
                                {!isEditingSource && (
                                  <button
                                    id={`btn-edit-source-url-${item.id}`}
                                    data-testid={`btn-edit-source-url-${item.id}`}
                                    type="button"
                                    onClick={() => startInlineSourceEdit(item)}
                                    className="w-8 h-8 rounded-lg text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/60 transition-colors cursor-pointer shrink-0 inline-flex items-center justify-center"
                                    title={effectiveSourceUrl ? "Edit Lesson Source link" : "Add Lesson Source link"}
                                    aria-label={effectiveSourceUrl ? `Edit lesson source link for "${item.name}"` : `Add lesson source link for "${item.name}"`}
                                  >
                                    <Pencil className="w-3.5 h-3.5 shrink-0" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* On-Demand Inline Source Link Editor (collapsed by default) */}
                          {isEditingSource && (
                            <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 space-y-2">
                              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                                <input
                                  id={`input-card-source-url-${item.id}`}
                                  data-testid={`input-card-source-url-${item.id}`}
                                  type="url"
                                  value={editingSourceValue}
                                  onChange={(e) => {
                                    setEditingSourceValue(e.target.value);
                                    setEditingSourceError(null);
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      e.preventDefault();
                                      handleSaveCardSourceUrl(item);
                                    } else if (e.key === "Escape") {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      cancelInlineSourceEdit();
                                    }
                                  }}
                                  placeholder="https://example.com/lesson-source"
                                  autoFocus
                                  className="w-full sm:flex-1 min-w-0 min-h-[40px] px-3 py-2 rounded-xl text-xs font-mono border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
                                />
                                <div className="flex items-center justify-end gap-2 shrink-0">
                                  <button
                                    id={`btn-cancel-source-url-${item.id}`}
                                    data-testid={`btn-cancel-source-url-${item.id}`}
                                    type="button"
                                    disabled={isSavingSourceUrl}
                                    onClick={cancelInlineSourceEdit}
                                    className="min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer disabled:opacity-50"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    id={`btn-save-source-url-${item.id}`}
                                    data-testid={`btn-save-source-url-${item.id}`}
                                    type="button"
                                    disabled={isSavingSourceUrl}
                                    onClick={() => handleSaveCardSourceUrl(item)}
                                    className="min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
                                  >
                                    {isSavingSourceUrl ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <Check className="w-3.5 h-3.5" />
                                    )}
                                    <span>Save</span>
                                  </button>
                                </div>
                              </div>
                              {editingSourceError && (
                                <p
                                  role="alert"
                                  className="text-xs text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1.5"
                                >
                                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                  <span className="break-words">{editingSourceError}</span>
                                </p>
                              )}
                            </div>
                          )}

                          {/* Failure Details */}
                          {item.status === "failed" && item.lastError && (
                            <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-start gap-2 text-xs text-rose-600 dark:text-rose-400 font-medium">
                              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                              <span className="break-words leading-relaxed">Error: {item.lastError}</span>
                            </div>
                          )}

                          {/* Offline Pre-Cache Progress, Ready Summary & Error Feedback */}
                          {dlProgress ? (
                            <div
                              id={`offline-progress-container-${item.id}`}
                              data-testid={`offline-progress-container-${item.id}`}
                              className="pt-2 border-t border-slate-100 dark:border-slate-800/80 space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-teal-700 dark:text-teal-300">
                                <span className="break-words">{dlProgress.stageLabel}</span>
                                <span className="font-mono tabular-nums shrink-0">{dlProgress.percent}%</span>
                              </div>
                              <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                                <div
                                  className="h-full bg-teal-600 dark:bg-teal-500 transition-all duration-200"
                                  style={{ width: `${dlProgress.percent}%` }}
                                />
                              </div>
                            </div>
                          ) : offlineErr ? (
                            <div
                              id={`offline-error-container-${item.id}`}
                              data-testid={`offline-error-container-${item.id}`}
                              className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-start gap-2 text-xs font-medium text-rose-600 dark:text-rose-400"
                            >
                              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                              <span className="break-words leading-relaxed">Offline download error: {offlineErr}</span>
                            </div>
                          ) : manifest ? (
                            (() => {
                              const sizeMb =
                                manifest.mp3TotalBytes > 0
                                  ? `${(manifest.mp3TotalBytes / (1024 * 1024)).toFixed(1)} MB`
                                  : null;
                              return (
                                <div
                                  id={`offline-summary-container-${item.id}`}
                                  data-testid={`offline-summary-container-${item.id}`}
                                  className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center flex-wrap gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400"
                                >
                                  <span
                                    className={`font-semibold inline-flex items-center gap-1.5 ${
                                      manifest.status === "partial"
                                        ? "text-amber-600 dark:text-amber-400"
                                        : "text-emerald-600 dark:text-emerald-400"
                                    }`}
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                    <span>
                                      {manifest.status === "partial" ? "Partial Offline Cache" : "Offline Ready"}
                                    </span>
                                  </span>
                                  {manifest.mp3Count > 0 && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="tabular-nums">
                                        {manifest.mp3Count} MP3{sizeMb ? ` (${sizeMb})` : ""}
                                      </span>
                                    </>
                                  )}
                                  <span aria-hidden="true">·</span>
                                  <span className="tabular-nums">{manifest.translationCount} translations</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="tabular-nums">{manifest.examplePhraseCount} phrase sets</span>
                                </div>
                              );
                            })()
                          ) : null}
                        </div>

                        {/* Tier 2: Full-Width Responsive Action Footer */}
                        <div
                          id={`card-actions-container-${item.id}`}
                          data-testid={`card-actions-container-${item.id}`}
                          className="pt-2.5 border-t border-slate-200/80 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 w-full min-w-0"
                        >
                          {/* Secondary Management Controls */}
                          <div className="flex flex-wrap items-center gap-2">
                            {/* Pin Toggle Action Button */}
                            <button
                              id={`btn-pin-registry-${item.id}`}
                              data-testid={`btn-pin-registry-${item.id}`}
                              type="button"
                              onClick={() => handleTogglePin(item.id)}
                              className={`inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer active:scale-95 shrink-0 touch-manipulation ${
                                isPinned
                                  ? "text-amber-700 dark:text-amber-300 bg-amber-100/70 dark:bg-amber-950/70 hover:bg-amber-200/80 dark:hover:bg-amber-900/70 border-amber-300 dark:border-amber-700 shadow-2xs font-bold"
                                  : "text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border-slate-200 dark:border-slate-700"
                              }`}
                              title={isPinned ? `Unpin "${item.name}" from top` : `Pin "${item.name}" to top`}
                              aria-label={isPinned ? `Unpin "${item.name}"` : `Pin "${item.name}" to top`}
                              aria-pressed={isPinned}
                            >
                              <Pin
                                className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                                  isPinned
                                    ? "fill-amber-500 text-amber-600 dark:text-amber-400 -rotate-45"
                                    : "text-slate-400"
                                }`}
                              />
                              <span>{isPinned ? "Pinned" : "Pin"}</span>
                            </button>

                            {/* Edit Action Button */}
                            <button
                              id={`btn-edit-registry-${item.id}`}
                              data-testid={`btn-edit-registry-${item.id}`}
                              type="button"
                              disabled={item.status === "importing"}
                              onClick={() => handleOpenEditModal(item)}
                              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer active:scale-95 disabled:opacity-50 shrink-0 touch-manipulation"
                              title={`Edit metadata (title, description, and cloud URL) for "${item.name}" before import`}
                              aria-label={`Edit lesson metadata for "${item.name}"`}
                            >
                              <Pencil className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                              <span>Edit</span>
                            </button>

                            {/* Delete Action Button */}
                            <button
                              id={`btn-delete-registry-${item.id}`}
                              data-testid={`btn-delete-registry-${item.id}`}
                              type="button"
                              onClick={() => setLessonToDelete(item)}
                              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-slate-200 dark:border-slate-700 hover:border-rose-200 dark:hover:border-rose-800 transition-colors cursor-pointer shrink-0 touch-manipulation"
                              title={`Delete "${item.name}" from registry`}
                              aria-label={`Delete "${item.name}" from registry`}
                            >
                              <Trash2 className="w-3.5 h-3.5 shrink-0" />
                              <span>Delete</span>
                            </button>
                          </div>

                          {/* Primary Actions: Offline Pre-Cache beside Import */}
                          <div className="flex flex-wrap items-center sm:justify-end gap-2">
                            {dlProgress ? (
                              <div className="inline-flex items-center gap-1.5 shrink-0">
                                <button
                                  id={`btn-downloading-offline-${item.id}`}
                                  data-testid={`btn-downloading-offline-${item.id}`}
                                  type="button"
                                  disabled
                                  className="inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800 cursor-wait whitespace-nowrap shrink-0 tabular-nums"
                                  title={dlProgress.stageLabel}
                                >
                                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                                  <span>{dlProgress.percent}%</span>
                                </button>
                                <button
                                  id={`btn-cancel-offline-${item.id}`}
                                  data-testid={`btn-cancel-offline-${item.id}`}
                                  type="button"
                                  onClick={() => handleCancelOfflineDownload(item.id)}
                                  className="inline-flex items-center justify-center gap-1 min-h-[40px] sm:min-h-[36px] px-2.5 py-1.5 rounded-xl text-xs font-semibold text-slate-600 hover:text-rose-600 dark:text-slate-300 dark:hover:text-rose-400 bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                                  title="Cancel offline download"
                                  aria-label={`Cancel offline download for "${item.name}"`}
                                >
                                  <X className="w-3.5 h-3.5 shrink-0" />
                                  <span>Cancel</span>
                                </button>
                              </div>
                            ) : manifest ? (
                              <div className="inline-flex flex-wrap items-center gap-1.5 shrink-0">
                                <span
                                  id={`badge-offline-ready-${item.id}`}
                                  data-testid={`badge-offline-ready-${item.id}`}
                                  className={`inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold border whitespace-nowrap shrink-0 ${
                                    manifest.status === "partial"
                                      ? "bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800"
                                      : "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                                  }`}
                                  title={`Offline cache ready (${manifest.mp3Count} MP3, ${manifest.translationCount} translations, ${manifest.examplePhraseCount} phrase sets)`}
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                  <span>{manifest.status === "partial" ? "Partial Cache" : "Offline Ready"}</span>
                                </span>
                                <button
                                  id={`btn-refresh-offline-${item.id}`}
                                  data-testid={`btn-refresh-offline-${item.id}`}
                                  type="button"
                                  disabled={item.status === "importing"}
                                  onClick={() => handleDownloadForOffline(item, true)}
                                  className="inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/50 hover:text-teal-700 dark:hover:text-teal-300 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer active:scale-95 disabled:opacity-50 whitespace-nowrap shrink-0"
                                  title={`Refresh offline cache for "${item.name}"`}
                                  aria-label={`Refresh offline cache for "${item.name}"`}
                                >
                                  <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                                  <span>Refresh</span>
                                </button>
                                <button
                                  id={`btn-remove-offline-${item.id}`}
                                  data-testid={`btn-remove-offline-${item.id}`}
                                  type="button"
                                  onClick={() => handleRemoveOfflineCache(item)}
                                  className="inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/50 hover:text-rose-600 dark:hover:text-rose-400 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer active:scale-95 whitespace-nowrap shrink-0"
                                  title={`Remove offline data for "${item.name}"`}
                                  aria-label={`Remove offline data for "${item.name}"`}
                                >
                                  <X className="w-3.5 h-3.5 shrink-0" />
                                  <span>Remove</span>
                                </button>
                              </div>
                            ) : (
                              <button
                                id={`btn-download-offline-${item.id}`}
                                data-testid={`btn-download-offline-${item.id}`}
                                type="button"
                                disabled={item.status === "importing"}
                                onClick={() => handleDownloadForOffline(item, false)}
                                className="inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-semibold text-teal-700 dark:text-teal-300 bg-teal-50/90 dark:bg-teal-950/40 hover:bg-teal-100 dark:hover:bg-teal-900/60 border border-teal-200 dark:border-teal-800 transition-colors cursor-pointer active:scale-95 disabled:opacity-50 whitespace-nowrap shrink-0 touch-manipulation"
                                title="Pre-fetch MP3 files, missing translations, and Example Phrases for offline use"
                                aria-label={`Download "${item.name}" for offline use`}
                              >
                                <Download className="w-3.5 h-3.5 shrink-0" />
                                <span>Download for Offline</span>
                              </button>
                            )}

                            {(() => {
                              const isItemLoading =
                                item.status === "importing" ||
                                importingItemId === item.id ||
                                submittingItemIds.has(item.id);

                              if (isItemLoading) {
                                return (
                                  <button
                                    id={`btn-import-single-${item.id}`}
                                    data-testid={`btn-import-single-${item.id}`}
                                    type="button"
                                    disabled
                                    className="group/import-btn relative inline-flex items-center justify-center gap-2 min-h-[40px] sm:min-h-[36px] px-4 py-1.5 rounded-xl text-xs font-bold transition-all duration-200 cursor-wait shrink-0 touch-manipulation bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-300 dark:border-sky-800 shadow-2xs opacity-90 whitespace-nowrap"
                                    title={`Importing lesson "${item.name}"...`}
                                    aria-label={`Importing lesson "${item.name}"`}
                                  >
                                    <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-600 dark:text-sky-400 shrink-0" />
                                    <span>Importing...</span>
                                  </button>
                                );
                              }

                              const isRecentlySucceeded = recentlySucceededItemIds.has(item.id);
                              if (isRecentlySucceeded) {
                                return (
                                  <button
                                    id={`btn-import-single-${item.id}`}
                                    data-testid={`btn-import-single-${item.id}`}
                                    type="button"
                                    disabled
                                    className="group/import-btn relative inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[36px] px-4 py-1.5 rounded-xl text-xs font-bold transition-all duration-200 shrink-0 touch-manipulation bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 shadow-2xs whitespace-nowrap"
                                    title={`Lesson "${item.name}" imported successfully`}
                                    aria-label={`Lesson "${item.name}" imported successfully`}
                                  >
                                    <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                    <span>✓ Success</span>
                                  </button>
                                );
                              }

                              if (item.status === "failed") {
                                return (
                                  <button
                                    id={`btn-import-single-${item.id}`}
                                    data-testid={`btn-import-single-${item.id}`}
                                    type="button"
                                    disabled={isImportInProgress}
                                    onClick={() => handleTriggerIndividualImport(item)}
                                    className="group/import-btn relative inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[36px] px-4 py-1.5 rounded-xl text-xs font-bold transition-all duration-200 cursor-pointer shrink-0 touch-manipulation bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500 text-white shadow-sm shadow-amber-600/25 active:scale-95 disabled:opacity-50 whitespace-nowrap"
                                    title={`Retry importing lesson "${item.name}"`}
                                    aria-label={`Retry importing lesson "${item.name}"`}
                                  >
                                    <RotateCcw className="w-3.5 h-3.5 text-amber-100 transition-transform duration-200 group-hover/import-btn:-rotate-45 shrink-0" />
                                    <span>Retry</span>
                                  </button>
                                );
                              }

                              const isAlreadyImported = item.status === "imported" || Boolean(item.importedAt);
                              return (
                                <button
                                  id={`btn-import-single-${item.id}`}
                                  data-testid={`btn-import-single-${item.id}`}
                                  type="button"
                                  disabled={isImportInProgress}
                                  onClick={() => handleTriggerIndividualImport(item)}
                                  className="group/import-btn relative inline-flex items-center justify-center gap-2 min-h-[40px] sm:min-h-[36px] px-4 py-1.5 rounded-xl text-xs font-bold transition-all duration-200 cursor-pointer shrink-0 touch-manipulation bg-gradient-to-r from-sky-600 to-blue-600 hover:from-sky-500 hover:to-blue-500 text-white shadow-sm shadow-sky-600/25 hover:shadow-md hover:shadow-sky-600/30 active:scale-95 disabled:opacity-50 whitespace-nowrap"
                                  title={isAlreadyImported ? `Re-import lesson "${item.name}" (prompts for overwrite)` : `Import lesson "${item.name}" now`}
                                  aria-label={`Import lesson "${item.name}"`}
                                >
                                  <CloudDownload className="w-4 h-4 text-sky-100 transition-transform duration-200 group-hover/import-btn:scale-110 group-hover/import-btn:-translate-y-0.5 shrink-0" />
                                  <span>Import</span>
                                </button>
                              );
                            })()}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Registry bottom info */}
              {registryItems.length > 0 && (
                <div className="pt-2 flex items-center justify-between text-xs text-slate-400">
                  <span>{registryItems.length} lessons in registry</span>
                  <span>Auto-saved to browser storage</span>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: ADD TO REGISTRY */}
          {activeTab === "add" && (
            <form onSubmit={handleAddNewRegistryEntry} noValidate className="space-y-5">
              {/* Guidance Info Banner */}
              <div className="p-3.5 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/60 text-xs text-sky-800 dark:text-sky-300 flex items-start gap-2.5 leading-relaxed">
                <Info className="w-4 h-4 shrink-0 text-sky-600 dark:text-sky-400 mt-0.5" />
                <div className="min-w-0 flex-1 break-words">
                  <span className="font-bold">Add to Persistent Registry:</span> Saves the lesson to your persistent registry. File import is an explicit, user-triggered action via the <span className="font-bold">Import</span> button.
                </div>
              </div>

              {/* Field 1: Lesson Name */}
              <div className="space-y-1.5">
                <label
                  htmlFor="input-cloud-lesson-name"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider"
                >
                  Lesson Name <span className="text-rose-500 font-bold" aria-hidden="true">*</span>
                </label>
                <div className="relative">
                  <input
                    id="input-cloud-lesson-name"
                    data-testid="input-cloud-lesson-name"
                    type="text"
                    required
                    aria-required="true"
                    aria-invalid={Boolean(lessonNameError || (lessonNameTouched && !lessonName.trim()))}
                    aria-describedby={lessonNameError || (lessonNameTouched && !lessonName.trim()) ? "lesson-name-error" : undefined}
                    value={lessonName}
                    onChange={(e) => {
                      setLessonName(e.target.value);
                      if (e.target.value.trim()) {
                        setLessonNameError(null);
                      }
                    }}
                    onBlur={() => {
                      setLessonNameTouched(true);
                      if (!lessonName.trim()) {
                        setLessonNameError("Lesson Name is required");
                      }
                    }}
                    placeholder="e.g. HSK 3: At the Chinese Tea House (茶馆品茗)"
                    className={`w-full min-h-[42px] px-3.5 py-2.5 rounded-xl text-sm border bg-white dark:bg-slate-800/90 text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 transition-all ${
                      lessonNameError || (lessonNameTouched && !lessonName.trim())
                        ? "border-rose-500 focus:ring-rose-500/50 dark:border-rose-500"
                        : "border-slate-300 dark:border-slate-700 focus:ring-sky-500 dark:focus:ring-sky-400"
                    }`}
                  />
                </div>
                {(lessonNameError || (lessonNameTouched && !lessonName.trim())) && (
                  <p
                    id="lesson-name-error"
                    data-testid="lesson-name-error"
                    role="alert"
                    className="text-xs text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1.5 animate-in fade-in duration-150"
                  >
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>Lesson Name is required</span>
                  </p>
                )}
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  This title appears in your Cloud Registry queue and at the{" "}
                  <strong className="text-sky-600 dark:text-sky-400">very top of the app</strong> when imported.
                </p>
              </div>

              {/* Field 2: Description */}
              <div className="space-y-1.5">
                <label
                  htmlFor="input-cloud-lesson-desc"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider"
                >
                  Description <span className="text-slate-400 font-normal normal-case">(Optional overview or study notes)</span>
                </label>
                <textarea
                  id="input-cloud-lesson-desc"
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="e.g. Traditional dialogues, practicing measure words, and tone inflection in formal tea settings."
                  className="w-full px-3.5 py-2.5 rounded-xl text-sm border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800/90 text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500 dark:focus:ring-sky-400 transition-all resize-none leading-relaxed"
                />
              </div>

              {/* Field 3: Cloud Location URL */}
              <div className="space-y-1.5">
                <label
                  htmlFor="input-cloud-lesson-url"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider"
                >
                  Cloud Location URL <span className="text-rose-500 font-bold">*</span>
                </label>

                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <Link className="w-4 h-4" />
                  </div>
                  <input
                    ref={urlInputRef}
                    id="input-cloud-lesson-url"
                    type="text"
                    required
                    value={cloudUrl}
                    onChange={(e) => {
                      setCloudUrl(e.target.value);
                      setErrorMessage(null);
                    }}
                    placeholder="https://drive.google.com/file/d/... or https://www.dropbox.com/s/..."
                    className="w-full min-h-[42px] pl-10 pr-3.5 py-2.5 rounded-xl text-sm font-mono border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800/90 text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500 dark:focus:ring-sky-400 transition-all"
                  />
                </div>

                {/* Provider Detection Badge */}
                {cloudUrl.trim() && (
                  <div className="mt-2 p-3 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs flex items-start gap-2.5 animate-in fade-in duration-150">
                    <Info className="w-4 h-4 text-sky-500 shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="font-semibold text-slate-800 dark:text-slate-200 flex items-center flex-wrap gap-1.5">
                        <span>Provider Detected:</span>
                        <span className="font-bold text-sky-600 dark:text-sky-400">
                          {urlInfo.providerLabel}
                        </span>
                      </div>
                      {urlInfo.isTransformed && (
                        <div className="text-xs text-slate-500 dark:text-slate-400 break-all leading-relaxed">
                          Direct endpoint: <code className="font-mono text-[11px] break-all">{urlInfo.transformedUrl}</code>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Field 4: MP3 Audio Link (Optional) */}
              <div className="space-y-1.5">
                <label
                  htmlFor="input-cloud-lesson-mp3"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider"
                >
                  MP3 Audio Link <span className="text-slate-400 font-normal normal-case">(optional)</span>
                </label>

                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <Music className="w-4 h-4" />
                  </div>
                  <input
                    id="input-cloud-lesson-mp3"
                    data-testid="input-cloud-lesson-mp3"
                    type="url"
                    value={addMp3Url}
                    onChange={(e) => setAddMp3Url(e.target.value)}
                    placeholder="https://.../lesson.mp3 (Google Drive, Dropbox, or direct URL)"
                    className="w-full min-h-[42px] pl-10 pr-3.5 py-2.5 rounded-xl text-sm font-mono border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800/90 text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500 dark:focus:ring-sky-400 transition-all"
                  />
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Optional audio recording link. When provided, an MP3 player button will appear on the main screen.
                </p>
              </div>

              {/* Field 5: Lesson Source / Reference Link (Optional) */}
              <div className="space-y-1.5">
                <label
                  htmlFor="input-cloud-lesson-source-url"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider"
                >
                  Lesson Source / Reference Link <span className="text-slate-400 font-normal normal-case">(optional)</span>
                </label>

                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <Globe className="w-4 h-4" />
                  </div>
                  <input
                    id="input-cloud-lesson-source-url"
                    data-testid="input-cloud-lesson-source-url"
                    type="url"
                    value={addSourceUrl}
                    onChange={(e) => {
                      setAddSourceUrl(e.target.value);
                      setAddSourceUrlError(null);
                    }}
                    placeholder="https://example.com/original-lesson-page"
                    className={`w-full min-h-[42px] pl-10 pr-3.5 py-2.5 rounded-xl text-sm font-mono border bg-white dark:bg-slate-800/90 text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 transition-all ${
                      addSourceUrlError
                        ? "border-rose-500 focus:ring-rose-500/50 dark:border-rose-500"
                        : "border-slate-300 dark:border-slate-700 focus:ring-sky-500 dark:focus:ring-sky-400"
                    }`}
                  />
                </div>
                {addSourceUrlError && (
                  <p
                    role="alert"
                    className="text-xs text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1.5"
                  >
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span className="break-words">{addSourceUrlError}</span>
                  </p>
                )}
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Optional link to the original article, video, podcast, or textbook source for quick reference.
                </p>
              </div>

              {/* Error Alert */}
              {errorMessage && (
                <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200 text-xs flex items-start gap-2.5 animate-in fade-in duration-200">
                  <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">Invalid Entry</p>
                    <p className="mt-0.5 text-slate-700 dark:text-slate-300 break-words">{errorMessage}</p>
                  </div>
                </div>
              )}

              {/* Action Buttons */}
              <div className="pt-4 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setActiveTab("registry")}
                  className="w-full sm:w-auto min-h-[42px] sm:min-h-[40px] px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer text-center"
                >
                  Cancel
                </button>

                <button
                  id="btn-save-to-registry"
                  data-testid="btn-save-to-registry"
                  type="submit"
                  disabled={!lessonName.trim() || !cloudUrl.trim()}
                  className="w-full sm:w-auto min-h-[42px] sm:min-h-[40px] flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 active:scale-95 shadow-sm shadow-sky-600/20 transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  title={
                    !lessonName.trim()
                      ? "Lesson Name is required"
                      : !cloudUrl.trim()
                      ? "Cloud Location URL is required"
                      : "Create entry in persistent Cloud Lesson Registry"
                  }
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>Add to Registry</span>
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Footer info */}
        <div className="px-4 sm:px-6 py-2.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 text-[11px] text-slate-400 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 shrink-0">
          <span className="break-words">Supported: Google Drive, Dropbox, OneDrive, GitHub, raw JSON</span>
          <span className="font-semibold text-slate-500 shrink-0">Persistent Queue v2.1</span>
        </div>
      </div>

      {/* Overwrite Imported Lesson Confirmation Modal Prompt */}
      {pendingOverwriteItem && (
        <div
          id="modal-confirm-overwrite-lesson"
          data-testid="modal-confirm-overwrite-lesson"
          className="fixed inset-0 z-60 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isConfirmingOverwrite) {
              handleCancelOverwrite();
            }
          }}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4 animate-in zoom-in-95 duration-150"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-overwrite-lesson-title"
          >
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-2xl bg-amber-100 dark:bg-amber-950/80 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <RefreshCw className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <h3
                  id="confirm-overwrite-lesson-title"
                  className="text-sm font-bold text-slate-900 dark:text-slate-100"
                >
                  Overwrite Imported Lesson?
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed break-words">
                  Lesson{" "}
                  <span className="font-bold text-slate-900 dark:text-white">
                    "{pendingOverwriteItem.name}"
                  </span>{" "}
                  has already been imported into your study workspace.
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                  Re-importing will overwrite the existing document, updating its sentence structures, vocabulary records, and cloud registry state via an atomic database transaction.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                id="btn-cancel-overwrite-lesson"
                data-testid="btn-cancel-overwrite-lesson"
                type="button"
                disabled={isConfirmingOverwrite}
                onClick={handleCancelOverwrite}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                id="btn-confirm-overwrite-lesson"
                data-testid="btn-confirm-overwrite-lesson"
                type="button"
                disabled={isConfirmingOverwrite}
                onClick={() => handleConfirmOverwrite(pendingOverwriteItem)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500 active:scale-95 transition-all cursor-pointer flex items-center gap-1.5 shadow-sm shadow-amber-600/25 disabled:opacity-50"
              >
                {isConfirmingOverwrite ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Overwriting...</span>
                  </>
                ) : (
                  <>
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Overwrite &amp; Import</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Lesson Confirmation Modal Prompt */}
      {lessonToDelete && (
        <div
          id="modal-confirm-delete-cloud-lesson"
          data-testid="modal-confirm-delete-cloud-lesson"
          className="fixed inset-0 z-60 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setLessonToDelete(null);
            }
          }}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4 animate-in zoom-in-95 duration-150"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-delete-lesson-title"
          >
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-2xl bg-rose-100 dark:bg-rose-950/80 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <h3
                  id="confirm-delete-lesson-title"
                  className="text-sm font-bold text-slate-900 dark:text-slate-100"
                >
                  Delete Cloud Lesson
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed break-words">
                  Are you sure you want to remove{" "}
                  <span className="font-bold text-slate-900 dark:text-white">
                    "{lessonToDelete.name}"
                  </span>{" "}
                  from your Cloud Lessons registry?
                </p>
                <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">
                  This removes the saved cloud entry from this device.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                id="btn-cancel-delete-lesson"
                data-testid="btn-cancel-delete-lesson"
                type="button"
                onClick={() => setLessonToDelete(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                id="btn-confirm-delete-lesson"
                data-testid="btn-confirm-delete-lesson"
                type="button"
                onClick={() => {
                  const toDelete = lessonToDelete;
                  setLessonToDelete(null);
                  handleDeleteItem(toDelete.id, toDelete.name);
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 active:scale-95 transition-all cursor-pointer flex items-center gap-1.5 shadow-sm shadow-rose-600/25"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Lesson</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Custom Compound Dictionary Import Option Modal Prompt */}
      {pendingImportItem && (
        <div
          id="modal-confirm-compound-dict-import"
          data-testid="modal-confirm-compound-dict-import"
          className="fixed inset-0 z-60 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isConfirmingImport) {
              handleCancelConfirmation();
            }
          }}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-6 max-w-lg w-full border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4 animate-in zoom-in-95 duration-150"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-compound-dict-title"
          >
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-2xl bg-indigo-100 dark:bg-indigo-950/80 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                <BookOpen className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <h3
                  id="confirm-compound-dict-title"
                  className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100"
                >
                  Custom Compound Word Dictionary
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed break-words">
                  When importing{" "}
                  <span className="font-bold text-slate-900 dark:text-white">
                    "{pendingImportItem.name}"
                  </span>
                  , choose whether to keep your existing Custom Compound Word Dictionary or replace it with the imported dictionary data:
                </p>
              </div>
            </div>

            {/* Option Cards */}
            <div className="space-y-2.5 pt-1">
              {/* Option 1: Keep existing */}
              <button
                id="btn-keep-compound-dict"
                data-testid="btn-keep-compound-dict"
                type="button"
                disabled={isConfirmingImport || isImportInProgress}
                onClick={() => handleConfirmImport(pendingImportItem, "keep")}
                className="w-full text-left p-3.5 rounded-2xl border border-indigo-200 dark:border-indigo-800/80 bg-indigo-50/50 dark:bg-indigo-950/30 hover:bg-indigo-100/70 dark:hover:bg-indigo-900/40 hover:border-indigo-300 dark:hover:border-indigo-700 transition-all cursor-pointer group flex items-start gap-3 active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <div className="w-8 h-8 rounded-xl bg-indigo-100 dark:bg-indigo-900/60 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0 mt-0.5 group-hover:scale-105 transition-transform">
                  {isConfirmingImport && confirmingAction === "keep" ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-4 h-4" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <span>Keep Existing Dictionary</span>
                      {isConfirmingImport && confirmingAction === "keep" && (
                        <span className="text-xs font-normal text-indigo-600 dark:text-indigo-400">
                          (Importing...)
                        </span>
                      )}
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
                    Retain all your existing custom compound words, pinyin overrides, and word boundary rules. The imported lesson will be segmented using your existing dictionary.
                  </p>
                </div>
              </button>

              {/* Option 2: Replace with imported */}
              <button
                id="btn-replace-compound-dict"
                data-testid="btn-replace-compound-dict"
                type="button"
                disabled={isConfirmingImport || isImportInProgress}
                onClick={() => handleConfirmImport(pendingImportItem, "replace")}
                className="w-full text-left p-3.5 rounded-2xl border border-amber-200 dark:border-amber-800/80 bg-amber-50/50 dark:bg-amber-950/30 hover:bg-amber-100/70 dark:hover:bg-amber-900/40 hover:border-amber-300 dark:hover:border-amber-700 transition-all cursor-pointer group flex items-start gap-3 active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <div className="w-8 h-8 rounded-xl bg-amber-100 dark:bg-amber-900/60 text-amber-600 dark:text-amber-300 flex items-center justify-center shrink-0 mt-0.5 group-hover:scale-105 transition-transform">
                  {isConfirmingImport && confirmingAction === "replace" ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <RefreshCw className="w-4 h-4" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <span>Replace with Imported Dictionary</span>
                      {isConfirmingImport && confirmingAction === "replace" && (
                        <span className="text-xs font-normal text-amber-600 dark:text-amber-400">
                          (Importing...)
                        </span>
                      )}
                    </span>
                    {(pendingImportItem.compoundCount !== undefined ||
                      pendingImportItem.cachedSyncData?.customCompoundEntries !== undefined) && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300 shrink-0">
                        {pendingImportItem.compoundCount ??
                          pendingImportItem.cachedSyncData?.customCompoundEntries?.length ??
                          0}{" "}
                        lesson{" "}
                        {(pendingImportItem.compoundCount ??
                          pendingImportItem.cachedSyncData?.customCompoundEntries?.length ??
                          0) === 1
                          ? "entry"
                          : "entries"}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                    Overwrite your custom compound dictionary with the definitions and compound words included in this lesson backup.
                  </p>
                </div>
              </button>
            </div>

            {/* Cancel Button */}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                id="btn-cancel-compound-import"
                data-testid="btn-cancel-compound-import"
                type="button"
                disabled={isConfirmingImport}
                onClick={handleCancelConfirmation}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Lesson Modal: Customize metadata, sentences, and vocab before importing */}
      {editingLessonItem && (
        <CloudLessonEditModal
          isOpen={Boolean(editingLessonItem)}
          item={editingLessonItem}
          stagingPayload={
            editingLessonItem.cachedSyncData ||
            getCachedSyncDataSync(editingLessonItem.id) ||
            getCachedSyncDataSync(editingLessonItem.url)
          }
          onClose={() => setEditingLessonItem(null)}
          onExecuteImport={handleExecuteImportFromEdit}
          onSaveToRegistry={handleSaveToRegistryOnly}
          onSuccessNotification={onSuccessNotification}
          existingCompoundCount={existingCompoundCount}
        />
      )}
    </div>
  );
};
