import React, { useState, useEffect, useRef } from "react";
import {
  X,
  Pencil,
  AlertCircle,
  Loader2,
  CloudDownload,
  Link,
  FileText,
  Sparkles,
  Info,
  CheckCircle2,
  Music,
  Globe,
  ExternalLink,
} from "lucide-react";
import { AppSyncData } from "./QuickSyncModal";
import {
  CloudLessonRegistryItem,
  fetchCloudBackupFile,
  validateAndHydrateBackup,
  transformCloudUrl,
  getCachedSyncDataFromIDB,
  getCachedSyncDataSync,
  saveCachedSyncDataToIDB,
  recalculatePayloadMetrics,
  PayloadContentMetrics,
  executeSqlUpdateCloudLessonRegistry,
  normalizeExternalReferenceUrl,
  getSafeExternalHref,
} from "../utils/cloudImportUtils";
import { TextDocument, Sentence, SavedWord, CustomCompoundEntry } from "../types";

export interface CloudLessonEditModalProps {
  isOpen: boolean;
  item: CloudLessonRegistryItem | null;
  stagingPayload?: AppSyncData | null;
  onClose: () => void;
  onExecuteImport: (
    item: CloudLessonRegistryItem,
    editedData: AppSyncData,
    compoundAction: "keep" | "replace"
  ) => Promise<void>;
  onSaveToRegistry?: (
    item: CloudLessonRegistryItem,
    editedData: AppSyncData
  ) => void | Promise<void>;
  onSuccessNotification?: (message: string) => void;
  existingCompoundCount?: number;
}

export const CloudLessonEditModal: React.FC<CloudLessonEditModalProps> = ({
  isOpen,
  item,
  stagingPayload,
  onClose,
  onExecuteImport,
  onSaveToRegistry,
  onSuccessNotification,
  existingCompoundCount = 0,
}) => {
  // Synchronous active staging payload resolution
  const immediateActivePayload =
    stagingPayload ||
    item?.cachedSyncData ||
    (item?.id ? getCachedSyncDataSync(item.id) : undefined) ||
    (item?.url ? getCachedSyncDataSync(item.url) : undefined);

  // Dynamic recalculation of Payload Content Status metrics (# of sentences, # of vocabulary words, and # of compounds)
  const [metrics, setMetrics] = useState<PayloadContentMetrics>(() =>
    recalculatePayloadMetrics(immediateActivePayload, item)
  );

  const [isLoading, setIsLoading] = useState<boolean>(() => {
    return !immediateActivePayload && (!item || (Boolean(item.url) && item.sentenceCount === undefined));
  });
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isExecuting, setIsExecuting] = useState<boolean>(false);
  const [isSavingToRegistry, setIsSavingToRegistry] = useState<boolean>(false);

  // Strict Metadata Form State initialized immediately from item / staging payload
  const [lessonName, setLessonName] = useState<string>(
    item?.title || item?.name || immediateActivePayload?.currentDocument?.title || "Cloud Lesson"
  );
  const [lessonDescription, setLessonDescription] = useState<string>(
    item?.description || immediateActivePayload?.currentDocument?.description || ""
  );
  const [cloudUrl, setCloudUrl] = useState<string>(item?.url || "");
  const [mp3Url, setMp3Url] = useState<string>(
    item?.mp3Url || immediateActivePayload?.currentDocument?.mp3Url || ""
  );
  const [sourceUrl, setSourceUrl] = useState<string>(
    item?.sourceUrl ||
    immediateActivePayload?.sourceUrl ||
    immediateActivePayload?.currentDocument?.sourceUrl ||
    ""
  );
  const [sourceUrlError, setSourceUrlError] = useState<string | null>(null);

  // Preserved underlying payload data (kept in state for atomic assembly without exposing entry lists)
  const [sentences, setSentences] = useState<Sentence[]>(() => {
    const doc = immediateActivePayload?.currentDocument;
    return doc?.sentences || (immediateActivePayload as any)?.sentences || [];
  });
  const [savedWords, setSavedWords] = useState<SavedWord[]>(() => {
    return (
      immediateActivePayload?.savedWords ||
      (immediateActivePayload as any)?.vocabulary_entries ||
      (immediateActivePayload as any)?.vocabularyEntries ||
      []
    );
  });
  const [customCompounds, setCustomCompounds] = useState<CustomCompoundEntry[]>(() => {
    return immediateActivePayload?.customCompoundEntries || [];
  });
  const [baseDocument, setBaseDocument] = useState<TextDocument | null>(() => {
    return immediateActivePayload?.currentDocument || null;
  });
  const [baseSyncData, setBaseSyncData] = useState<AppSyncData | null>(() => {
    return immediateActivePayload || null;
  });

  // Reference for default auto-focus on Lesson Title text input
  const lessonTitleInputRef = useRef<HTMLInputElement | null>(null);

  // Set default auto-focus to the Lesson Title text input upon screen load
  useEffect(() => {
    if (!isOpen || isLoading || loadError) return;

    const timer = setTimeout(() => {
      if (lessonTitleInputRef.current) {
        lessonTitleInputRef.current.focus();
        try {
          const len = lessonTitleInputRef.current.value.length;
          lessonTitleInputRef.current.setSelectionRange(len, len);
        } catch {}
      }
    }, 50);

    return () => clearTimeout(timer);
  }, [isOpen, isLoading, loadError]);

  // Automatically trigger dynamic recalculation of Payload Content Status metrics upon screen mount
  useEffect(() => {
    if (!isOpen || !item) return;

    let isMounted = true;

    const performMountDynamicRecalculation = async () => {
      // 1. Resolve active staging payload from props, item, or in-memory cache
      let activePayload =
        stagingPayload ||
        item.cachedSyncData ||
        (item.id ? getCachedSyncDataSync(item.id) : undefined) ||
        (item.url ? getCachedSyncDataSync(item.url) : undefined);

      // 2. Query IndexedDB if not found synchronously
      if (!activePayload && item.id) {
        activePayload = await getCachedSyncDataFromIDB(item.id);
      }

      // 3. Immediately trigger dynamic recalculation from active staging payload
      const initialComputed = recalculatePayloadMetrics(activePayload, item);
      if (isMounted) {
        setMetrics(initialComputed);
      }

      // 4. Hydrate underlying document and payload state
      if (activePayload && isMounted) {
        const doc = activePayload.currentDocument;
        setLessonName(item.name || doc?.title || "Cloud Lesson");
        setLessonDescription(item.description || doc?.description || "");
        setCloudUrl(item.url || "");
        setMp3Url(item.mp3Url || doc?.mp3Url || "");
        setSourceUrl(item.sourceUrl || activePayload.sourceUrl || doc?.sourceUrl || "");
        setSourceUrlError(null);
        setSentences(doc?.sentences || (activePayload as any).sentences || []);
        setSavedWords(
          activePayload.savedWords ||
          (activePayload as any).vocabulary_entries ||
          (activePayload as any).vocabularyEntries ||
          []
        );
        const payloadExcludedSet = new Set<string>([
          ...(Array.isArray(activePayload.quizExcludedWords) ? activePayload.quizExcludedWords : []),
          ...(Array.isArray(activePayload.excludedCompoundWords) ? activePayload.excludedCompoundWords : []),
          ...(Array.isArray(activePayload.wordBoundaryMetadata?.quizExcludedWords)
            ? activePayload.wordBoundaryMetadata.quizExcludedWords
            : []),
        ]);
        setCustomCompounds(
          activePayload.customCompoundEntries ||
          (activePayload.customCompoundWords || []).map((w: string) => ({
            id: `cc-${w}`,
            word: w,
            enabled: true,
            isEnabled: true,
            excludeFromQuiz: payloadExcludedSet.has((w || "").trim()),
            isUserManual: true,
            createdAt: Date.now(),
          }))
        );
        setBaseDocument(doc || null);
        setBaseSyncData(activePayload);
        setIsLoading(false);
        return;
      }

      // 5. If no cached staging payload is available yet, fetch and hydrate from item.url
      const targetUrl = (item.url || "").trim();
      if (!targetUrl) {
        if (isMounted) setIsLoading(false);
        return;
      }

      try {
        const { data: rawJson } = await fetchCloudBackupFile(targetUrl);
        const report = validateAndHydrateBackup(rawJson, item.name.trim(), item.description?.trim());

        if (!report.isValid || !report.hydratedSyncData) {
          throw new Error(report.error || "Failed to validate cloud lesson file structure.");
        }

        if (isMounted) {
          const freshPayload = report.hydratedSyncData;
          const freshMetrics = recalculatePayloadMetrics(freshPayload, item);
          setMetrics(freshMetrics);
          const doc = freshPayload.currentDocument;
          setLessonName(report.lessonName || item.name || "Cloud Lesson");
          setLessonDescription(report.description || item.description || "");
          setMp3Url(item.mp3Url || doc?.mp3Url || "");
          setSourceUrl(item.sourceUrl || freshPayload.sourceUrl || doc?.sourceUrl || "");
          setSourceUrlError(null);
          setSentences(doc?.sentences || []);
          setSavedWords(freshPayload.savedWords || []);
          setCustomCompounds(freshPayload.customCompoundEntries || []);
          setBaseDocument(doc || null);
          setBaseSyncData(freshPayload);
          setIsLoading(false);

          if (item.id) {
            saveCachedSyncDataToIDB(item.id, freshPayload);
          }
        }
      } catch (err: any) {
        if (isMounted) {
          if (!activePayload && item.sentenceCount === undefined) {
            setLoadError(err?.message || "Failed to load cloud lesson data.");
          }
          setIsLoading(false);
        }
      }
    };

    performMountDynamicRecalculation();

    return () => {
      isMounted = false;
    };
  }, [isOpen, item, stagingPayload]);

  // Handle ESC key to close
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isExecuting && !isSavingToRegistry) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isExecuting, isSavingToRegistry, onClose]);

  // Assemble full sync payload with updated metadata
  const assembleSyncData = (overrideSourceUrl?: string | undefined): AppSyncData => {
    const resolvedTitle = lessonName.trim() || "Cloud Lesson";
    const resolvedDescription = lessonDescription.trim() || undefined;
    const normalizedSource =
      overrideSourceUrl !== undefined
        ? overrideSourceUrl
        : normalizeExternalReferenceUrl(sourceUrl).url;

    const fullDocument: TextDocument = {
      id: baseDocument?.id || `doc-${Date.now()}`,
      title: resolvedTitle,
      description: resolvedDescription,
      cloudUrl: cloudUrl.trim() || undefined,
      mp3Url: mp3Url.trim() || undefined,
      sourceUrl: normalizedSource,
      rawText: baseDocument?.rawText || sentences.map((s) => s.text).join("\n"),
      sentences: sentences.map((s, idx) => ({ ...s, index: idx })),
      createdAt: baseDocument?.createdAt || Date.now(),
      hskLevel: baseDocument?.hskLevel,
      isUserUploaded: true,
      isCloudImported: true,
    };

    const translationCache: Record<string, string> = {
      ...(baseSyncData?.translationCache || {}),
    };

    sentences.forEach((s) => {
      const en = s.englishTranslation || s.translation;
      if (s.text && en) {
        translationCache[s.text] = en;
      }
    });

    savedWords.forEach((w) => {
      const en = w.meaning || w.englishTranslation;
      if (w.word && en) {
        translationCache[w.word] = en;
      }
    });

    const excludedSet = new Set<string>([
      ...(Array.isArray(baseSyncData?.quizExcludedWords) ? baseSyncData.quizExcludedWords : []),
      ...(Array.isArray(baseSyncData?.excludedCompoundWords) ? baseSyncData.excludedCompoundWords : []),
      ...(Array.isArray(baseSyncData?.wordBoundaryMetadata?.quizExcludedWords)
        ? baseSyncData.wordBoundaryMetadata.quizExcludedWords
        : []),
    ]);
    const normalizedCompounds = customCompounds.map((c) => {
      const clean = (c.word || "").trim();
      const isExcluded = Boolean(c.excludeFromQuiz || (clean && excludedSet.has(clean)));
      if (isExcluded && clean) excludedSet.add(clean);
      return {
        ...c,
        excludeFromQuiz: isExcluded,
      };
    });
    const quizExcludedWords = Array.from(excludedSet);

    return {
      version: 2,
      exportedAt: new Date().toISOString(),
      savedWords,
      starredSentenceIds: sentences.filter((s) => s.isStarred).map((s) => s.id),
      starredSentences: sentences.filter((s) => s.isStarred),
      lastPlayedIndex: 0,
      currentDocument: fullDocument,
      audioSettings: baseSyncData?.audioSettings,
      translationCache,
      customCompoundEntries: normalizedCompounds,
      customCompoundWords: normalizedCompounds.map((c) => c.word),
      quizExcludedWords,
      excludedCompoundWords: quizExcludedWords,
      ruleBasedOverrides: baseSyncData?.ruleBasedOverrides,
      quizExcludedSingleCharRules: baseSyncData?.quizExcludedSingleCharRules,
      dictionaryOverrides: baseSyncData?.dictionaryOverrides || {},
      wordBoundaryMetadata: baseSyncData?.wordBoundaryMetadata
        ? { ...baseSyncData.wordBoundaryMetadata, quizExcludedWords }
        : undefined,
      mp3Url: mp3Url.trim() || undefined,
      sourceUrl: normalizedSource,
      chapterModifications: baseSyncData?.chapterModifications,
      permanentChapterLogs: baseSyncData?.permanentChapterLogs,
    };
  };

  // Execute Import
  const handleExecuteImport = async () => {
    if (!item || isExecuting) return;

    const cleanTitle = lessonName.trim();
    if (!cleanTitle) {
      alert("Please provide a Lesson Title.");
      return;
    }

    const cleanUrl = cloudUrl.trim();
    if (!cleanUrl) {
      alert("Please provide a valid Cloud Location URL.");
      return;
    }

    const sourceCheck = normalizeExternalReferenceUrl(sourceUrl);
    if (sourceCheck.error) {
      setSourceUrlError(sourceCheck.error);
      return;
    }

    setIsExecuting(true);
    try {
      const editedData = assembleSyncData(sourceCheck.url);
      const updatedItem: CloudLessonRegistryItem = {
        ...item,
        name: cleanTitle,
        description: lessonDescription.trim() || undefined,
        url: cleanUrl,
        mp3Url: mp3Url.trim() || undefined,
        sourceUrl: sourceCheck.url,
      };
      await onExecuteImport(updatedItem, editedData, "keep");
      onClose();
    } catch (err: any) {
      alert(`Import failed: ${err?.message || "Unknown error"}`);
    } finally {
      setIsExecuting(false);
    }
  };

  // Save changes to registry queue without importing to DB
  const handleSaveToRegistryOnly = async () => {
    if (!item || isExecuting || isSavingToRegistry) return;

    const cleanTitle = lessonName.trim();
    if (!cleanTitle) {
      alert("Please provide a Lesson Title.");
      return;
    }

    const cleanUrl = cloudUrl.trim();
    if (!cleanUrl) {
      alert("Please provide a valid Cloud Location URL.");
      return;
    }

    const sourceCheck = normalizeExternalReferenceUrl(sourceUrl);
    if (sourceCheck.error) {
      setSourceUrlError(sourceCheck.error);
      return;
    }

    const cleanDescription = lessonDescription.trim();

    setIsSavingToRegistry(true);
    try {
      // 1. Assemble sync data with current form inputs for Title and Description
      const editedData = assembleSyncData(sourceCheck.url);

      // 2. Prepare updated item representation
      const updatedItem: CloudLessonRegistryItem = {
        ...item,
        name: cleanTitle,
        title: cleanTitle,
        description: cleanDescription || undefined,
        url: cleanUrl,
        mp3Url: mp3Url.trim() || undefined,
        sourceUrl: sourceCheck.url,
        cachedSyncData: editedData,
      };

      // 3. Execute atomic SQL UPDATE against the cloud_lesson_registry table
      await executeSqlUpdateCloudLessonRegistry(item.id, {
        title: cleanTitle,
        name: cleanTitle,
        description: cleanDescription || undefined,
        url: cleanUrl,
        mp3Url: mp3Url.trim(),
        sourceUrl: sourceCheck.url ?? "",
        cachedSyncData: editedData,
        sentenceCount: metrics.sentenceCount,
        vocabCount: metrics.vocabCount,
        compoundCount: metrics.compoundCount,
      });

      // 4. Update in-memory app state in real time
      if (onSaveToRegistry) {
        await onSaveToRegistry(updatedItem, editedData);
      }

      // 5. Trigger a success toast notification
      const successMessage = `Metadata saved: "${cleanTitle}" updated in registry`;
      if (onSuccessNotification) {
        onSuccessNotification(successMessage);
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("app_toast_notification", {
            detail: { message: successMessage },
          })
        );
      }

      onClose();
    } catch (err: any) {
      console.error("Failed to save metadata to registry:", err);
      alert(`Failed to save metadata: ${err?.message || "Unknown error"}`);
    } finally {
      setIsSavingToRegistry(false);
    }
  };

  if (!isOpen || !item) return null;

  const urlProviderInfo = cloudUrl.trim() ? transformCloudUrl(cloudUrl.trim()) : null;

  return (
    <div
      id="modal-cloud-lesson-edit"
      data-testid="modal-cloud-lesson-edit"
      className="fixed inset-0 z-60 flex items-center justify-center p-2 sm:p-4 bg-slate-950/80 backdrop-blur-xs animate-in fade-in duration-200"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isExecuting) {
          onClose();
        }
      }}
    >
      <div className="relative w-full max-w-xl bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[96vh] sm:max-h-[92vh] h-full sm:h-auto">
        {/* Modal Header */}
        <div className="px-3.5 py-3 sm:px-5 sm:py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/80 dark:bg-slate-800/50 shrink-0 gap-2">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shadow-xs shrink-0">
              <Pencil className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-sm sm:text-base md:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-1.5 sm:gap-2 flex-wrap">
                <span className="break-words">Edit Lesson Details</span>
                <span className="text-[9px] sm:text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 shrink-0">
                  Metadata Only
                </span>
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 break-words leading-tight sm:leading-normal mt-0.5">
                Update the lesson title, description, and cloud location URL before importing
              </p>
            </div>
          </div>
          <button
            id="btn-close-edit-modal"
            data-testid="btn-close-edit-modal"
            type="button"
            disabled={isExecuting}
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
            title="Close editor"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        {isLoading ? (
          <div className="p-12 flex flex-col items-center justify-center text-center space-y-3">
            <Loader2 className="w-8 h-8 text-sky-500 animate-spin" />
            <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
              Loading Lesson Metadata...
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm">
              Retrieving lesson information and preparing metadata form.
            </p>
          </div>
        ) : loadError ? (
          <div className="p-8 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 mx-auto flex items-center justify-center">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Unable to Retrieve Remote Lesson Metadata
              </h3>
              <p className="text-xs text-rose-600 dark:text-rose-400 mt-1 max-w-md mx-auto font-medium">
                {loadError}
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setLessonName(item.name || "Untitled Lesson");
                  setLessonDescription(item.description || "");
                  setCloudUrl(item.url || "");
                  setLoadError(null);
                  setIsLoading(false);
                }}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
              >
                Continue with Stored Values
              </button>
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-3.5 sm:p-6 space-y-4 sm:space-y-5">
            {/* Field 1: Lesson Title */}
            <div>
              <label
                htmlFor="input-edit-lesson-name"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1.5"
              >
                Lesson Title <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <FileText className="w-4 h-4" />
                </div>
                <input
                  ref={lessonTitleInputRef}
                  autoFocus
                  id="input-edit-lesson-name"
                  data-testid="input-edit-lesson-name"
                  type="text"
                  value={lessonName}
                  onChange={(e) => setLessonName(e.target.value)}
                  placeholder="e.g. HSK 3 - Chapter 4 Meeting New Friends"
                  className="w-full min-h-[42px] pl-10 pr-3.5 py-2 text-xs sm:text-sm font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-amber-500 focus:outline-none transition-shadow"
                />
              </div>
              <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">
                Display name shown in the lesson drawer and study session headers.
              </p>
            </div>

            {/* Field 2: Description / Notes */}
            <div>
              <label
                htmlFor="input-edit-lesson-description"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1.5"
              >
                Description / Notes
              </label>
              <textarea
                id="input-edit-lesson-description"
                data-testid="input-edit-lesson-description"
                rows={3}
                value={lessonDescription}
                onChange={(e) => setLessonDescription(e.target.value)}
                placeholder="Optional lesson summary, grammar objectives, or source context..."
                className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-amber-500 focus:outline-none transition-shadow resize-none"
              />
              <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">
                Contextual notes and guidelines associated with this lesson.
              </p>
            </div>

            {/* Field 3: Cloud Location URL */}
            <div>
              <label
                htmlFor="input-edit-lesson-url"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1.5"
              >
                Cloud Location URL <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Link className="w-4 h-4" />
                </div>
                <input
                  id="input-edit-lesson-url"
                  data-testid="input-edit-lesson-url"
                  type="url"
                  value={cloudUrl}
                  onChange={(e) => setCloudUrl(e.target.value)}
                  placeholder="https://drive.google.com/... or raw JSON URL"
                  className="w-full min-h-[42px] pl-10 pr-3.5 py-2 text-xs sm:text-sm font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-amber-500 focus:outline-none transition-shadow"
                />
              </div>

              {/* Provider Information Pill */}
              {urlProviderInfo && (
                <div className="mt-2 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                    Provider: {urlProviderInfo.providerLabel}
                  </span>
                  {urlProviderInfo.isTransformed && (
                    <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                      Direct raw download endpoint enabled
                    </span>
                  )}
                </div>
              )}
              <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">
                Google Drive, Dropbox, GitHub Gist, or direct raw JSON endpoint.
              </p>
            </div>

            {/* Field 4: MP3 Audio File URL (Optional) */}
            <div>
              <label
                htmlFor="input-edit-lesson-mp3-url"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1.5"
              >
                MP3 Audio File URL <span className="text-slate-400 font-normal lowercase">(optional)</span>
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Music className="w-4 h-4" />
                </div>
                <input
                  id="input-edit-lesson-mp3-url"
                  data-testid="input-edit-lesson-mp3-url"
                  type="url"
                  value={mp3Url}
                  onChange={(e) => setMp3Url(e.target.value)}
                  placeholder="https://.../audio.mp3 (Google Drive, Dropbox, or direct URL)"
                  className="w-full min-h-[42px] pl-10 pr-3.5 py-2 text-xs sm:text-sm font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:ring-2 focus:ring-amber-500 focus:outline-none transition-shadow"
                />
              </div>
              <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">
                Optional audio recording for this lesson. Enables the dedicated MP3 player controls on the main screen.
              </p>
            </div>

            {/* Field 5: Lesson Source / Reference Link (Optional) */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label
                  htmlFor="input-edit-lesson-source-url"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider"
                >
                  Lesson Source / Reference Link{" "}
                  <span className="text-slate-400 font-normal lowercase">(optional)</span>
                </label>
                {getSafeExternalHref(sourceUrl) && (
                  <a
                    id="btn-open-edit-lesson-source-url"
                    data-testid="btn-open-edit-lesson-source-url"
                    href={getSafeExternalHref(sourceUrl)!}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 dark:hover:bg-sky-900/70 border border-sky-200 dark:border-sky-800 transition-colors"
                    title="Open lesson source URL in a new tab"
                  >
                    <ExternalLink className="w-3 h-3 shrink-0" />
                    <span>Open</span>
                  </a>
                )}
              </div>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Globe className="w-4 h-4" />
                </div>
                <input
                  id="input-edit-lesson-source-url"
                  data-testid="input-edit-lesson-source-url"
                  type="url"
                  value={sourceUrl}
                  onChange={(e) => {
                    setSourceUrl(e.target.value);
                    if (sourceUrlError) setSourceUrlError(null);
                  }}
                  placeholder="https://... (original lesson webpage, article, or reference URL)"
                  className={`w-full min-h-[42px] pl-10 pr-3.5 py-2 text-xs sm:text-sm font-mono rounded-xl border bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:ring-2 focus:outline-none transition-shadow ${
                    sourceUrlError
                      ? "border-rose-500 focus:ring-rose-500/50"
                      : "border-slate-200 dark:border-slate-700 focus:ring-amber-500"
                  }`}
                />
              </div>
              {sourceUrlError && (
                <p className="text-xs text-rose-600 dark:text-rose-400 mt-1 font-medium flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{sourceUrlError}</span>
                </p>
              )}
              <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">
                Optional URL pointing to the lesson's original source or reference material. Exported and imported with the lesson.
              </p>
            </div>

            {/* Payload Content Status Card (Dynamic recalculation on mount from active staging payload) */}
            <div
              id="payload-content-status-card"
              data-testid="payload-content-status-card"
              className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/90 dark:border-slate-700/80 space-y-3"
            >
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-200">
                  <Info className="w-4 h-4 text-sky-500 shrink-0" />
                  <span>Payload Content Status</span>
                </div>
                <div
                  id="indicator-recalculation-badge"
                  data-testid="indicator-recalculation-badge"
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200/60 dark:border-emerald-800/60"
                >
                  <Sparkles className="w-3 h-3 text-emerald-500" />
                  <span>Staging Payload Verified</span>
                </div>
              </div>

              {/* Read-Only Count Indicators */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {/* # of sentences */}
                <div
                  id="card-indicator-sentences"
                  data-testid="card-indicator-sentences"
                  className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/70 shadow-xs"
                >
                  <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    # of sentences
                  </span>
                  <div className="mt-1 flex items-baseline gap-1">
                    <span
                      id="indicator-sentences-count"
                      data-testid="indicator-sentences-count"
                      className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 font-mono"
                      aria-readonly="true"
                    >
                      {metrics.sentenceCount}
                    </span>
                    <span className="text-[10px] text-slate-400">lines</span>
                  </div>
                </div>

                {/* # of vocabulary words */}
                <div
                  id="card-indicator-vocab"
                  data-testid="card-indicator-vocab"
                  className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/70 shadow-xs"
                >
                  <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    # of vocabulary words
                  </span>
                  <div className="mt-1 flex items-baseline gap-1">
                    <span
                      id="indicator-vocab-count"
                      data-testid="indicator-vocab-count"
                      className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 font-mono"
                      aria-readonly="true"
                    >
                      {metrics.vocabCount}
                    </span>
                    <span className="text-[10px] text-slate-400">words</span>
                  </div>
                </div>

                {/* # of compounds */}
                <div
                  id="card-indicator-compounds"
                  data-testid="card-indicator-compounds"
                  className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/70 shadow-xs"
                >
                  <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    # of compounds
                  </span>
                  <div className="mt-1 flex items-baseline gap-1">
                    <span
                      id="indicator-compounds-count"
                      data-testid="indicator-compounds-count"
                      className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 font-mono"
                      aria-readonly="true"
                    >
                      {metrics.compoundCount}
                    </span>
                    <span className="text-[10px] text-slate-400">terms</span>
                  </div>
                </div>
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                This lesson package contains{" "}
                <strong className="text-slate-700 dark:text-slate-200">
                  {metrics.sentenceCount} {metrics.sentenceCount === 1 ? "sentence" : "sentences"}
                </strong>
                ,{" "}
                <strong className="text-slate-700 dark:text-slate-200">
                  {metrics.vocabCount} vocabulary words
                </strong>
                , and{" "}
                <strong className="text-slate-700 dark:text-slate-200">
                  {metrics.compoundCount} compound terms
                </strong>
                . Sentence lines, vocabulary tables, and individual entry controls are locked from inline editing.
              </p>
            </div>
          </div>
        )}

        {/* Modal Footer Actions */}
        {!isLoading && !loadError && (
          <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/50 flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
            <div className="text-[11px] text-slate-400 hidden sm:block">
              Changes update registry metadata and import configurations.
            </div>

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2.5 w-full sm:w-auto justify-end">
              <button
                id="btn-cancel-edit-modal"
                data-testid="btn-cancel-edit-modal"
                type="button"
                disabled={isExecuting || isSavingToRegistry}
                onClick={onClose}
                className="w-full sm:w-auto min-h-[42px] sm:min-h-[38px] px-4 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>

              {onSaveToRegistry && (
                <button
                  id="btn-save-to-registry"
                  data-testid="btn-save-to-registry"
                  type="button"
                  disabled={isExecuting || isSavingToRegistry || !lessonName.trim() || !cloudUrl.trim()}
                  onClick={handleSaveToRegistryOnly}
                  className="w-full sm:w-auto min-h-[42px] sm:min-h-[38px] flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-sky-600 to-blue-600 hover:from-sky-500 hover:to-blue-500 shadow-sm shadow-sky-600/25 transition-all cursor-pointer active:scale-95 disabled:opacity-50 whitespace-nowrap"
                  title="Save metadata changes back to the registry item"
                >
                  {isSavingToRegistry ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                      <span>Saving to Registry...</span>
                    </>
                  ) : (
                    <span>Save Metadata to Registry</span>
                  )}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
