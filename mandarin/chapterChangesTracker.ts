/**
 * Utility for tracking active edits, additions, and updates made within chapters.
 * 
 * Supports two tiers:
 * 1. Active Session Modifications (sessionStorage):
 *    Temporary active queue reflected in the top notification banner until committed or session ends.
 * 2. Permanent Change Logs (localStorage):
 *    Permanently recorded historical log of all additions, edits, and removals across all chapters
 *    persisted indefinitely in storage for future reference and audit.
 */

export interface ChapterModification {
  id: string;
  chapter: string; // e.g. "1", "2", "HSK 3 - Chapter 4"
  type: "edit" | "addition" | "update" | "removal";
  description: string;
  sentenceId?: string;
  sentenceText?: string;
  sentenceCardNumber?: number | string; // 1-based Sentence Card number e.g. 5, "Card #5"
  timestamp: number;
  savedStatus?: "pending" | "saved";
  savedAt?: number;
}

export const CHAPTER_MODS_STORAGE_KEY = "mandarin_chapter_session_modifications";
export const PERMANENT_CHAPTER_LOGS_STORAGE_KEY = "mandarin_chapter_permanent_change_logs";

export const CHAPTER_MODS_EVENT = "mandarin_chapter_modifications_changed";
export const CHAPTER_MODS_SAVED_EVENT = "mandarin_chapter_modifications_saved";
export const PERMANENT_CHAPTER_LOGS_EVENT = "mandarin_chapter_permanent_logs_changed";
export const OPEN_CHAPTER_MODS_DETAIL_EVENT = "open_chapter_modifications_detail";

/**
 * Strips 'in Chapter #' or 'in Chapter <name>' from all record descriptions
 */
export const stripChapterFromDescription = (desc?: string): string => {
  if (!desc) return "";
  return desc
    .replace(/\s+in Chapter\s*#?\s*[^\s,;()"]+/gi, "")
    .replace(/\s+in Chapter\s*#?\d*/gi, "")
    .replace(/\s+in Chapter$/gi, "")
    .trim();
};

/**
 * Retrieve all active chapter modifications from current session storage
 */
export const getChapterModifications = (): ChapterModification[] => {
  if (typeof window === "undefined" || !window.sessionStorage) return [];
  try {
    const raw = sessionStorage.getItem(CHAPTER_MODS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.map((item) => ({
          ...item,
          description: stripChapterFromDescription(item.description),
        }))
      : [];
  } catch (err) {
    console.warn("Failed to retrieve chapter modifications from sessionStorage:", err);
    return [];
  }
};

/**
 * Retrieve all permanently stored chapter change logs from localStorage for future reference
 */
export const getPermanentChapterChangeLogs = (): ChapterModification[] => {
  if (typeof window === "undefined" || !window.localStorage) return [];
  try {
    const raw = localStorage.getItem(PERMANENT_CHAPTER_LOGS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.map((item) => ({
          ...item,
          description: stripChapterFromDescription(item.description),
        }))
      : [];
  } catch (err) {
    console.warn("Failed to retrieve permanent chapter change logs from localStorage:", err);
    return [];
  }
};

/**
 * Permanently persist a chapter modification to localStorage
 */
export const persistPermanentChapterLog = (mod: ChapterModification): void => {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    const cleanMod: ChapterModification = {
      ...mod,
      description: stripChapterFromDescription(mod.description),
    };
    const logs = getPermanentChapterChangeLogs();
    // Maintain newest first and preserve up to 2,500 historical audit records
    const updated = [cleanMod, ...logs.filter((l) => l.id !== mod.id)].slice(0, 2500);
    localStorage.setItem(PERMANENT_CHAPTER_LOGS_STORAGE_KEY, JSON.stringify(updated));

    window.dispatchEvent(
      new CustomEvent(PERMANENT_CHAPTER_LOGS_EVENT, {
        detail: { logs: updated, latest: cleanMod },
      })
    );
  } catch (err) {
    console.warn("Failed to write to permanent chapter change logs in localStorage:", err);
  }
};

/**
 * Restore or overwrite active chapter modifications in sessionStorage
 */
export const setChapterModifications = (mods: ChapterModification[]): void => {
  if (typeof window === "undefined" || !window.sessionStorage) return;
  try {
    const sanitized = Array.isArray(mods)
      ? mods.map((m) => ({
          ...m,
          description: stripChapterFromDescription(m.description),
        }))
      : [];
    sessionStorage.setItem(CHAPTER_MODS_STORAGE_KEY, JSON.stringify(sanitized));
    window.dispatchEvent(
      new CustomEvent(CHAPTER_MODS_EVENT, {
        detail: { modifications: sanitized },
      })
    );
  } catch (err) {
    console.warn("Failed to set chapter modifications in sessionStorage:", err);
  }
};

/**
 * Restore or overwrite permanent chapter logs in localStorage
 */
export const setPermanentChapterChangeLogs = (logs: ChapterModification[]): void => {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    const sanitized = Array.isArray(logs)
      ? logs.slice(0, 2500).map((l) => ({
          ...l,
          description: stripChapterFromDescription(l.description),
        }))
      : [];
    localStorage.setItem(PERMANENT_CHAPTER_LOGS_STORAGE_KEY, JSON.stringify(sanitized));
    window.dispatchEvent(
      new CustomEvent(PERMANENT_CHAPTER_LOGS_EVENT, {
        detail: { logs: sanitized },
      })
    );
  } catch (err) {
    console.warn("Failed to set permanent chapter change logs in localStorage:", err);
  }
};


/**
 * Helper to resolve sentence card number from localStorage active document if not explicitly passed
 */
const resolveSentenceCardNumber = (
  explicitCardNum?: number | string,
  sentenceId?: string,
  sentenceText?: string
): number | string | undefined => {
  if (explicitCardNum !== undefined && explicitCardNum !== null && explicitCardNum !== "") {
    return explicitCardNum;
  }
  if (!sentenceId && !sentenceText) return undefined;

  try {
    const stored = localStorage.getItem("mandarin_last_uploaded_doc");
    if (stored) {
      const doc = JSON.parse(stored);
      if (Array.isArray(doc?.sentences)) {
        let idx = -1;
        if (sentenceId) {
          idx = doc.sentences.findIndex((s: any) => s.id === sentenceId);
        }
        if (idx === -1 && sentenceText) {
          const cleanText = sentenceText.trim();
          idx = doc.sentences.findIndex((s: any) => s.text && s.text.trim() === cleanText);
        }
        if (idx !== -1) {
          const sent = doc.sentences[idx];
          return typeof sent.index === "number" ? sent.index + 1 : idx + 1;
        }
      }
    }
  } catch {}

  return undefined;
};

/**
 * Record a new modification (edit, addition, update, or removal) within a chapter.
 * 1. Adds to active session modifications (for the banner queue).
 * 2. Permanently persists to localStorage (retained indefinitely across saves/sessions).
 */
export const trackChapterModification = (
  entry: Omit<ChapterModification, "id" | "timestamp">
): ChapterModification => {
  const cardNum = resolveSentenceCardNumber(
    entry.sentenceCardNumber,
    entry.sentenceId,
    entry.sentenceText
  );

  const mod: ChapterModification = {
    id: `mod-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    timestamp: Date.now(),
    chapter: entry.chapter && entry.chapter.trim() ? entry.chapter.trim() : "General",
    type: entry.type,
    description: stripChapterFromDescription(entry.description),
    sentenceId: entry.sentenceId,
    sentenceText: entry.sentenceText,
    sentenceCardNumber: cardNum,
    savedStatus: "pending",
  };

  try {
    // 1. Session storage for the active modifications banner
    const current = getChapterModifications();
    const updated = [mod, ...current];
    sessionStorage.setItem(CHAPTER_MODS_STORAGE_KEY, JSON.stringify(updated));

    // 2. Permanent storage in localStorage for permanent audit & future reference
    persistPermanentChapterLog(mod);

    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent(CHAPTER_MODS_EVENT, {
          detail: { modifications: updated, latest: mod },
        })
      );
    }
  } catch (err) {
    console.warn("Failed to persist chapter modification:", err);
  }

  return mod;
};

/**
 * Clear all tracked active chapter modifications from current session
 */
export const clearChapterModifications = (): void => {
  if (typeof window === "undefined" || !window.sessionStorage) return;
  try {
    sessionStorage.removeItem(CHAPTER_MODS_STORAGE_KEY);
    window.dispatchEvent(
      new CustomEvent(CHAPTER_MODS_EVENT, {
        detail: { modifications: [] },
      })
    );
  } catch (err) {
    console.warn("Failed to clear chapter modifications from sessionStorage:", err);
  }
};

/**
 * Delete multiple chapter modification records by IDs from both active session storage
 * and permanent history logs.
 */
export const deleteChapterModificationsByIds = (ids: string[]): void => {
  if (!ids || ids.length === 0) return;
  const idSet = new Set(ids);

  // 1. Remove from active session modifications (if present)
  try {
    const active = getChapterModifications();
    const updatedActive = active.filter((item) => !idSet.has(item.id));
    if (updatedActive.length !== active.length) {
      if (typeof window !== "undefined" && window.sessionStorage) {
        sessionStorage.setItem(CHAPTER_MODS_STORAGE_KEY, JSON.stringify(updatedActive));
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent(CHAPTER_MODS_EVENT, {
            detail: { modifications: updatedActive },
          })
        );
      }
    }
  } catch (err) {
    console.warn("Failed to remove modifications from session storage:", err);
  }

  // 2. Remove from permanent change logs (if present)
  try {
    const permanent = getPermanentChapterChangeLogs();
    const updatedPermanent = permanent.filter((item) => !idSet.has(item.id));
    if (updatedPermanent.length !== permanent.length) {
      if (typeof window !== "undefined" && window.localStorage) {
        localStorage.setItem(PERMANENT_CHAPTER_LOGS_STORAGE_KEY, JSON.stringify(updatedPermanent));
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent(PERMANENT_CHAPTER_LOGS_EVENT, {
            detail: { logs: updatedPermanent },
          })
        );
      }
    }
  } catch (err) {
    console.warn("Failed to remove modifications from permanent storage:", err);
  }
};

/**
 * Delete an individual chapter modification record by ID from both active session storage
 * and permanent history logs.
 */
export const deleteChapterModificationById = (id: string): void => {
  if (!id) return;
  deleteChapterModificationsByIds([id]);
};

/**
 * Save and commit changes:
 * 1. Executes optional persistence commit function.
 * 2. Updates permanent logs in localStorage marking pending records as saved.
 * 3. Clears active session modifications banner queue.
 */
export const saveChapterModifications = (onCommit?: () => void): void => {
  if (onCommit) {
    try {
      onCommit();
    } catch (e) {
      console.error("Error committing chapter modifications on save:", e);
    }
  }

  // Update permanent logs in localStorage: mark active/pending logs as saved
  try {
    const permanentLogs = getPermanentChapterChangeLogs();
    const activeMods = getChapterModifications();
    const activeIds = new Set(activeMods.map((m) => m.id));
    const now = Date.now();

    const updatedLogs = permanentLogs.map((log) => {
      if (activeIds.has(log.id) || log.savedStatus === "pending") {
        return {
          ...log,
          savedStatus: "saved" as const,
          savedAt: now,
        };
      }
      return log;
    });

    localStorage.setItem(PERMANENT_CHAPTER_LOGS_STORAGE_KEY, JSON.stringify(updatedLogs));
  } catch (err) {
    console.warn("Failed to update permanent logs status on save:", err);
  }

  clearChapterModifications();

  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(CHAPTER_MODS_SAVED_EVENT, {
        detail: { timestamp: Date.now() },
      })
    );
  }
};

/**
 * Formatted summary helper for display in the notification banner
 */
export interface ChapterModificationsSummary {
  chapters: string[];
  totalCount: number;
  editCount: number;
  additionCount: number;
  updateCount: number;
  removalCount: number;
  chapterLabel: string;
  typesLabel: string;
}

export const getChapterModificationsSummary = (
  mods: ChapterModification[]
): ChapterModificationsSummary => {
  const totalCount = mods.length;
  let editCount = 0;
  let additionCount = 0;
  let updateCount = 0;
  let removalCount = 0;
  const chapterSet = new Set<string>();

  mods.forEach((m) => {
    if (m.chapter) chapterSet.add(m.chapter);
    if (m.type === "edit") editCount++;
    else if (m.type === "addition") additionCount++;
    else if (m.type === "update") updateCount++;
    else if (m.type === "removal") removalCount++;
  });

  const chapters = Array.from(chapterSet);
  let chapterLabel = "Chapter";
  if (chapters.length === 1) {
    chapterLabel =
      chapters[0].toLowerCase().startsWith("chapter") ||
      chapters[0].toLowerCase().startsWith("ch")
        ? chapters[0]
        : `Chapter ${chapters[0]}`;
  } else if (chapters.length > 1) {
    chapterLabel = `${chapters.length} Chapters (${chapters
      .map((c) => (c.toLowerCase().startsWith("chapter") ? c : `Ch.${c}`))
      .join(", ")})`;
  }

  const typeParts: string[] = [];
  if (editCount > 0) typeParts.push(`${editCount} edit${editCount > 1 ? "s" : ""}`);
  if (additionCount > 0) typeParts.push(`${additionCount} addition${additionCount > 1 ? "s" : ""}`);
  if (removalCount > 0) typeParts.push(`${removalCount} removal${removalCount > 1 ? "s" : ""}`);
  if (updateCount > 0) typeParts.push(`${updateCount} update${updateCount > 1 ? "s" : ""}`);

  const typesLabel = typeParts.length > 0 ? typeParts.join(", ") : `${totalCount} changes`;

  return {
    chapters,
    totalCount,
    editCount,
    additionCount,
    updateCount,
    removalCount,
    chapterLabel,
    typesLabel,
  };
};

/**
 * Export chapter modifications to a UTF-8 encoded CSV file named 'Chapter-Updates.csv'.
 * Features:
 * - Sentence Card Number column included
 * - Prepends UTF-8 BOM (\uFEFF) for immediate compatibility in Excel, Numbers, and Google Sheets.
 */
export const exportChapterModificationsToCSV = (
  mods: ChapterModification[],
  filename: string = "Chapter-Updates.csv"
): void => {
  if (!mods || mods.length === 0) return;

  const headers = [
    "ID",
    "Chapter",
    "Sentence Card Number",
    "Type",
    "Description",
    "Sentence ID",
    "Sentence Text",
    "Status",
    "Date Time",
    "Timestamp",
  ];

  const escapeCell = (val: string | number | undefined | null): string => {
    if (val === undefined || val === null) return "";
    const str = String(val).trim();
    if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = mods.map((m) => {
    let cardNumDisplay = "";
    if (m.sentenceCardNumber !== undefined && m.sentenceCardNumber !== null && m.sentenceCardNumber !== "") {
      cardNumDisplay = typeof m.sentenceCardNumber === "number" ? `Card #${m.sentenceCardNumber}` : String(m.sentenceCardNumber);
    } else if (m.sentenceId || m.sentenceText) {
      const resolved = resolveSentenceCardNumber(undefined, m.sentenceId, m.sentenceText);
      if (resolved !== undefined && resolved !== null) {
        cardNumDisplay = typeof resolved === "number" ? `Card #${resolved}` : String(resolved);
      }
    }

    return [
      m.id,
      m.chapter,
      cardNumDisplay,
      m.type,
      stripChapterFromDescription(m.description),
      m.sentenceId || "",
      m.sentenceText || "",
      m.savedStatus || "pending",
      new Date(m.timestamp).toISOString(),
      m.timestamp,
    ];
  });

  const csvContent =
    "\uFEFF" +
    [headers, ...rows]
      .map((row) => row.map(escapeCell).join(","))
      .join("\r\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, 100);
};

/**
 * Clear all permanently stored chapter change logs from localStorage
 */
export const clearPermanentChapterChangeLogs = (): void => {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    localStorage.removeItem(PERMANENT_CHAPTER_LOGS_STORAGE_KEY);
    window.dispatchEvent(
      new CustomEvent(PERMANENT_CHAPTER_LOGS_EVENT, {
        detail: { logs: [] },
      })
    );
  } catch (err) {
    console.warn("Failed to clear permanent chapter change logs from localStorage:", err);
  }
};

/**
 * Completely wipe out and reset the Active Changes database/ledger,
 * clearing both active session modifications queue and permanent change logs.
 */
export const clearAllActiveChangesDatabase = (): void => {
  clearChapterModifications();
  clearPermanentChapterChangeLogs();
};

