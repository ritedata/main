import { SavedWord, TextDocument, Sentence, StarredSentence } from "../types";

export type HistoryEventType = "backup" | "upload" | "restore" | "compound_export" | "compound_import" | "vocab_export" | "vocab_import";

export interface SystemHistoryEvent {
  id: string;
  type: HistoryEventType;
  actionName: string;
  timestamp: number;
  fileName: string;
  deviceSource: string;
  entryCount?: number;
  operationType?: "Export" | "Import";
  importMode?: "merge" | "overwrite" | "N/A";
  details?: string;
}

export interface SavedVocabAuditLog {
  id: string;
  operationType: "Export" | "Import";
  timestamp: number;
  termCount: number;
  importMode?: "merge" | "overwrite" | "N/A";
  fileName: string;
  deviceSource: string;
  addedCount?: number;
  updatedCount?: number;
  details?: string;
}

export interface CompoundDictActivityLog {
  id: string;
  operationType: "Export" | "Import";
  timestamp: number;
  entryCount: number;
  fileName: string;
  deviceSource: string;
  details?: string;
}

export interface LastSentenceUpdateInfo {
  timestamp: number;
  deviceSource: string;
  sentenceId: string;
  sentenceText: string;
  editType: "text" | "pinyin" | "translation" | "notes";
  fieldLabel: string;
}

const HISTORY_STORAGE_KEY = "mandarin_system_activity_history";
const LAST_SENTENCE_UPDATE_KEY = "mandarin_last_sentence_update";
const COMPOUND_ACTIVITY_STORAGE_KEY = "mandarin_compound_dict_activity_history";
const SAVED_VOCAB_AUDIT_STORAGE_KEY = "mandarin_saved_vocab_audit_history";

/**
 * Accurately detects whether the current environment is PC/Desktop or Mobile/Tablet
 * with platform details (Mac, Windows, iOS, Android, etc.)
 */
export const getDeviceSource = (): string => {
  if (typeof window === "undefined" || !window.navigator) {
    return "Unknown Device";
  }

  const ua = navigator.userAgent || "";
  const isTouch =
    "ontouchstart" in window ||
    navigator.maxTouchPoints > 0;
  const width = window.innerWidth || 1024;

  // iOS / iPadOS
  if (/iPhone/i.test(ua)) {
    return "Mobile (iPhone / iOS)";
  }
  if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && isTouch && navigator.maxTouchPoints > 1)) {
    return "Tablet (iPadOS)";
  }

  // Android
  if (/Android/i.test(ua)) {
    if (/Mobile/i.test(ua) || width < 768) {
      return "Mobile (Android Phone)";
    }
    return "Tablet (Android)";
  }

  // Generic Mobile
  if (/Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(ua)) {
    return "Mobile Device";
  }

  // Desktop / PC Platforms
  if (/Macintosh|Mac OS X/i.test(ua)) {
    return "PC / Mac (macOS)";
  }
  if (/Windows NT/i.test(ua)) {
    return "PC / Windows";
  }
  if (/Linux/i.test(ua)) {
    return "PC / Linux";
  }
  if (/CrOS/i.test(ua)) {
    return "PC / ChromeOS";
  }

  return width < 768 && isTouch ? "Mobile Device" : "PC / Desktop";
};

/**
 * Retrieve the full activity history of backups, uploads, and restores
 */
export const getHistoryEvents = (): SystemHistoryEvent[] => {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed;
      }
    }
  } catch (err) {
    console.error("Failed to read system history from localStorage", err);
  }

  return [];
};

/**
 * Append a new history event to localStorage (keeps the latest 100 events)
 */
export const logHistoryEvent = (
  event: Omit<SystemHistoryEvent, "id" | "timestamp" | "deviceSource"> & {
    timestamp?: number;
    deviceSource?: string;
    entryCount?: number;
    operationType?: "Export" | "Import";
  }
): SystemHistoryEvent => {
  const newEvent: SystemHistoryEvent = {
    id: `evt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    timestamp: event.timestamp || Date.now(),
    deviceSource: event.deviceSource || getDeviceSource(),
    type: event.type,
    actionName: event.actionName,
    fileName: event.fileName || "Unknown File",
    entryCount: event.entryCount,
    operationType: event.operationType,
    details: event.details,
  };

  try {
    const current = getHistoryEvents().filter((e) => e.id !== "init-session-event");
    const updated = [newEvent, ...current].slice(0, 100);
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(updated));
  } catch (err) {
    console.error("Failed to append history event", err);
  }

  return newEvent;
};

/**
 * Clear all history events
 */
export const clearHistoryEvents = (): void => {
  try {
    localStorage.removeItem(HISTORY_STORAGE_KEY);
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify([]));
  } catch {}
};

/**
 * Accurately and completely purges all study review history database tables & audit streams
 */
export const clearAllStudyReviewHistory = (): void => {
  clearHistoryEvents();
  clearCompoundDictActivityLogs();
  clearSavedVocabAuditLogs();
  try {
    localStorage.removeItem(LAST_SENTENCE_UPDATE_KEY);
    localStorage.removeItem("study_review_history");
    localStorage.removeItem("mandarin_study_review_history");
    localStorage.removeItem("mandarin_sentence_test_history");
    localStorage.removeItem("mandarin_practice_unpracticed_queue");
    localStorage.removeItem("mandarin_practice_practiced_sentence_keys");
  } catch {}
};

/**
 * Log and persist Custom Compound Word Dictionary Export or Import activity metrics
 * (operation type, timestamp, entry count, file name, device source, and details)
 */
export const logCompoundDictActivity = (info: {
  operationType: "Export" | "Import";
  entryCount: number;
  fileName: string;
  details?: string;
  timestamp?: number;
  deviceSource?: string;
}): CompoundDictActivityLog => {
  const activityRecord: CompoundDictActivityLog = {
    id: `compound-act-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    operationType: info.operationType,
    timestamp: info.timestamp || Date.now(),
    entryCount: info.entryCount,
    fileName: info.fileName || (info.operationType === "Export" ? "custom-compound-words.json" : "imported-compounds.json"),
    deviceSource: info.deviceSource || getDeviceSource(),
    details:
      info.details ||
      (info.operationType === "Export"
        ? `Exported ${info.entryCount} custom compound entries to file`
        : `Wiped previous dictionary and restored ${info.entryCount} compound entries from file`),
  };

  try {
    const current = getCompoundDictActivityLogs();
    const updated = [activityRecord, ...current].slice(0, 50);
    localStorage.setItem(COMPOUND_ACTIVITY_STORAGE_KEY, JSON.stringify(updated));
  } catch (err) {
    console.error("Failed to save compound dictionary activity log", err);
  }

  // Also log into global system history stream
  logHistoryEvent({
    type: info.operationType === "Export" ? "backup" : "restore",
    actionName:
      info.operationType === "Export"
        ? `Compound Dictionary Export (${info.entryCount} words)`
        : `Compound Dictionary Import (${info.entryCount} words)`,
    fileName: activityRecord.fileName,
    entryCount: info.entryCount,
    operationType: info.operationType,
    details: activityRecord.details,
    timestamp: activityRecord.timestamp,
    deviceSource: activityRecord.deviceSource,
  });

  return activityRecord;
};

/**
 * Retrieve all Custom Compound Word Dictionary tracking metric logs
 */
export const getCompoundDictActivityLogs = (): CompoundDictActivityLog[] => {
  try {
    const raw = localStorage.getItem(COMPOUND_ACTIVITY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed;
      }
    }
  } catch (err) {
    console.error("Failed to read compound dictionary activity logs", err);
  }
  return [];
};

/**
 * Get the latest Custom Compound Word Dictionary activity log (or null if none)
 */
export const getLastCompoundDictActivity = (): CompoundDictActivityLog | null => {
  const logs = getCompoundDictActivityLogs();
  return logs.length > 0 ? logs[0] : null;
};

/**
 * Clear Custom Compound Word Dictionary activity tracking logs
 */
export const clearCompoundDictActivityLogs = (): void => {
  try {
    localStorage.removeItem(COMPOUND_ACTIVITY_STORAGE_KEY);
  } catch {}
};

/**
 * Log and persist Saved Vocabulary Export or Import audit metrics
 * (operation type, timestamp, term count, import mode, file name, device source, details)
 */
export const logSavedVocabAudit = (info: {
  operationType: "Export" | "Import";
  termCount: number;
  fileName: string;
  importMode?: "merge" | "overwrite" | "N/A";
  addedCount?: number;
  updatedCount?: number;
  details?: string;
  timestamp?: number;
  deviceSource?: string;
}): SavedVocabAuditLog => {
  const auditRecord: SavedVocabAuditLog = {
    id: `vocab-audit-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    operationType: info.operationType,
    timestamp: info.timestamp || Date.now(),
    termCount: info.termCount,
    importMode: info.importMode || (info.operationType === "Export" ? "N/A" : "merge"),
    fileName: info.fileName || (info.operationType === "Export" ? "mandarin-saved-vocabulary.json" : "imported-vocab.json"),
    deviceSource: info.deviceSource || getDeviceSource(),
    addedCount: info.addedCount,
    updatedCount: info.updatedCount,
    details:
      info.details ||
      (info.operationType === "Export"
        ? `Exported ${info.termCount} saved vocabulary terms to structured JSON backup file`
        : info.importMode === "overwrite"
        ? `Overwrote notebook with ${info.termCount} imported terms from file`
        : `Merged ${info.termCount} imported terms (+${info.addedCount ?? 0} new, ${info.updatedCount ?? 0} updated)`),
  };

  try {
    const current = getSavedVocabAuditLogs();
    const updated = [auditRecord, ...current].slice(0, 50);
    localStorage.setItem(SAVED_VOCAB_AUDIT_STORAGE_KEY, JSON.stringify(updated));
  } catch (err) {
    console.error("Failed to save vocabulary audit log", err);
  }

  // Also log into global system history stream
  logHistoryEvent({
    type: info.operationType === "Export" ? "vocab_export" : "vocab_import",
    actionName:
      info.operationType === "Export"
        ? `Vocabulary Export (${info.termCount} terms)`
        : `Vocabulary Import (${info.importMode === "overwrite" ? "Overwrite" : "Merge"}: ${info.termCount} terms)`,
    fileName: auditRecord.fileName,
    entryCount: info.termCount,
    operationType: info.operationType,
    importMode: auditRecord.importMode,
    details: auditRecord.details,
    timestamp: auditRecord.timestamp,
    deviceSource: auditRecord.deviceSource,
  });

  return auditRecord;
};

/**
 * Retrieve all Saved Vocabulary audit logs
 */
export const getSavedVocabAuditLogs = (): SavedVocabAuditLog[] => {
  try {
    const raw = localStorage.getItem(SAVED_VOCAB_AUDIT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed;
      }
    }
  } catch (err) {
    console.error("Failed to read vocabulary audit logs", err);
  }
  return [];
};

/**
 * Get the latest Saved Vocabulary audit log (or null if none)
 */
export const getLastSavedVocabAudit = (): SavedVocabAuditLog | null => {
  const logs = getSavedVocabAuditLogs();
  return logs.length > 0 ? logs[0] : null;
};

/**
 * Clear Saved Vocabulary audit logs
 */
export const clearSavedVocabAuditLogs = (): void => {
  try {
    localStorage.removeItem(SAVED_VOCAB_AUDIT_STORAGE_KEY);
  } catch {}
};

/**
 * Log the last manually updated sentence (text, pinyin, translation, or notes)
 */
export const logLastSentenceUpdate = (info: {
  sentenceId: string;
  sentenceText: string;
  editType: "text" | "pinyin" | "translation" | "notes";
  customTimestamp?: number;
}): void => {
  const labelMap: Record<string, string> = {
    text: "Sentence Mandarin Text & Words",
    pinyin: "Pinyin Pronunciation",
    translation: "English Translation",
    notes: "Custom Notes",
  };

  const updateRecord: LastSentenceUpdateInfo = {
    timestamp: info.customTimestamp || Date.now(),
    deviceSource: getDeviceSource(),
    sentenceId: info.sentenceId,
    sentenceText: info.sentenceText,
    editType: info.editType,
    fieldLabel: labelMap[info.editType] || "Sentence Field",
  };

  try {
    localStorage.setItem(LAST_SENTENCE_UPDATE_KEY, JSON.stringify(updateRecord));
  } catch (err) {
    console.error("Failed to save last sentence update record", err);
  }
};

/**
 * Get the last manually updated sentence record
 */
export const getLastSentenceUpdate = (): LastSentenceUpdateInfo | null => {
  try {
    const raw = localStorage.getItem(LAST_SENTENCE_UPDATE_KEY);
    if (raw) {
      return JSON.parse(raw);
    }
  } catch (err) {
    console.error("Failed to read last sentence update record", err);
  }
  return null;
};

/**
 * App publication and system specifications
 */
export interface AppPublishInfo {
  appName: string;
  version: string;
  buildId: string;
  publishDate: string;
  runtimeStack: string;
  speechEngine: string;
  pinyinEngine: string;
  aiEngine: string;
  storageEngine: string;
  license: string;
}

export const getAppPublishInfo = (): AppPublishInfo => {
  return {
    appName: "Mandarin Reader & AI Coach",
    version: "v2.5.0",
    buildId: "Build 2026.08.27-PROD",
    publishDate: "August 2026",
    runtimeStack: "React 18 • TypeScript • Vite • Tailwind CSS",
    speechEngine: "Web Speech API (W3C Standard Synthesis & SpeechRecognition)",
    pinyinEngine: "Pinyin-Pro Engine with Custom Compound Segmenter & Tone Rules",
    aiEngine: "Google Gemini 2.5 AI Studio",
    storageEngine: "Browser LocalStorage & Cross-Device JSON Sync Engine",
    license: "AI Studio Build • MIT / Educational",
  };
};
