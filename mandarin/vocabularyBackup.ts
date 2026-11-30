import { SavedWord } from "../types";
import { getDeviceSource, logHistoryEvent, logSavedVocabAudit } from "./systemHistory";
import { pinyin as getPinyinPro } from "pinyin-pro";

export interface VocabularyBackupPayload {
  format: "mandarin-flow-saved-vocabulary-backup";
  version: "1.0";
  appName: string;
  exportedAt: string;
  timestamp: number;
  deviceSource: string;
  count: number;
  savedWords: SavedWord[];
}

export const DEFAULT_VOCABULARY_FILE_NAME = "Vocabulary-Master";

/**
 * Sanitize illegal file system characters in input string while preserving editable text
 */
export const sanitizeFileNameField = (rawText: string): string => {
  return rawText
    .replace(/[/\\?%*:|"<>]/g, "-")
    .replace(/[\x00-\x1f\x7f-\x9f]/g, "");
};

/**
 * Sanitize user-provided export file name
 */
export const sanitizeVocabularyFileName = (
  rawName?: string,
  format: "json" | "csv" = "json"
): string => {
  const ext = format === "csv" ? ".csv" : ".json";
  if (!rawName || !rawName.trim()) {
    return `${DEFAULT_VOCABULARY_FILE_NAME}${ext}`;
  }
  let clean = rawName
    .trim()
    .replace(/[/\\?%*:|"<>]/g, "-")
    .replace(/[\x00-\x1f\x7f-\x9f]/g, "")
    .replace(/-+/g, "-");

  // Remove leading/trailing dots, hyphens, and whitespace
  clean = clean.replace(/^[.\-\s]+|[.\-\s]+$/g, "");

  if (!clean) {
    return `${DEFAULT_VOCABULARY_FILE_NAME}${ext}`;
  }

  if (clean.toLowerCase().endsWith(".json") && format === "csv") {
    clean = clean.slice(0, -5).trim() || DEFAULT_VOCABULARY_FILE_NAME;
    clean += ".csv";
  } else if (clean.toLowerCase().endsWith(".csv") && format === "json") {
    clean = clean.slice(0, -4).trim() || DEFAULT_VOCABULARY_FILE_NAME;
    clean += ".json";
  } else if (!clean.toLowerCase().endsWith(ext)) {
    clean += ext;
  }
  return clean;
};

/**
 * Escape a string for RFC 4180 compliant CSV formatting
 */
export const escapeCSVField = (value?: string | number | null): string => {
  if (value === undefined || value === null) return '""';
  const str = String(value);
  if (str.includes('"') || str.includes(",") || str.includes("\n") || str.includes("\r")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return `"${str}"`;
};

/**
 * Export saved vocabulary to a CSV (Comma-Separated Values) spreadsheet file and download it
 */
export const exportVocabularyToCSV = (
  savedWords: SavedWord[],
  customFileName?: string
): { fileName: string; count: number } => {
  const fileName = sanitizeVocabularyFileName(customFileName, "csv");

  const headers = [
    "Hanzi",
    "Pinyin",
    "English Meaning",
    "Sentence Context",
    "Notes",
    "Date Added",
  ];

  const rows = savedWords.map((w) => {
    const dateStr = w.dateAdded
      ? new Date(w.dateAdded).toISOString().replace("T", " ").slice(0, 19)
      : "";
    return [
      escapeCSVField(w.word),
      escapeCSVField(w.pinyin),
      escapeCSVField(w.meaning || w.englishTranslation || ""),
      escapeCSVField(w.sentenceContext || ""),
      escapeCSVField(w.notes || ""),
      escapeCSVField(dateStr),
    ].join(",");
  });

  // Prepend UTF-8 BOM (\uFEFF) so Excel, Numbers, and Google Sheets display Chinese characters and tone-marked pinyin properly
  const csvContent = "\uFEFF" + [headers.join(","), ...rows].join("\r\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  // Log audit metrics and activity event in system history
  logSavedVocabAudit({
    operationType: "Export",
    termCount: savedWords.length,
    fileName,
    importMode: "N/A",
    details: `Exported ${savedWords.length} saved vocabulary words to CSV (CVS) format file`,
  });

  return { fileName, count: savedWords.length };
};

/**
 * Export saved vocabulary to a structured JSON backup file and download it
 */
export const exportVocabularyToFile = (
  savedWords: SavedWord[],
  customFileName?: string
): { fileName: string; count: number } => {
  const fileName = sanitizeVocabularyFileName(customFileName, "json");
  const payload: VocabularyBackupPayload = {
    format: "mandarin-flow-saved-vocabulary-backup",
    version: "1.0",
    appName: "MandarinFlow",
    exportedAt: new Date().toISOString(),
    timestamp: Date.now(),
    deviceSource: getDeviceSource(),
    count: savedWords.length,
    savedWords: savedWords.map((w) => ({
      id: w.id || `vocab-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      word: w.word,
      pinyin: w.pinyin,
      meaning: w.meaning || w.englishTranslation || "Mandarin Word",
      englishTranslation: w.englishTranslation || w.meaning || "Mandarin Word",
      sentenceContext: w.sentenceContext,
      notes: w.notes,
      dateAdded: w.dateAdded || Date.now(),
    })),
  };

  const jsonStr = JSON.stringify(payload, null, 2);
  const blob = new Blob([jsonStr], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  // Log audit metrics and activity event in system history
  logSavedVocabAudit({
    operationType: "Export",
    termCount: savedWords.length,
    fileName,
    importMode: "N/A",
    details: `Exported ${savedWords.length} saved vocabulary words with English translations and pinyin to structured JSON backup file`,
  });

  return { fileName, count: savedWords.length };
};

/**
 * Parse and validate vocabulary from JSON file content
 */
export const parseVocabularyJSON = (
  jsonString: string
): { success: boolean; words: SavedWord[]; error?: string } => {
  try {
    const data = JSON.parse(jsonString);
    let rawList: any[] = [];

    if (Array.isArray(data)) {
      rawList = data;
    } else if (data && typeof data === "object") {
      if (Array.isArray(data.savedWords)) {
        rawList = data.savedWords;
      } else if (Array.isArray(data.vocabulary)) {
        rawList = data.vocabulary;
      } else if (Array.isArray(data.words)) {
        rawList = data.words;
      } else if (Array.isArray(data.items)) {
        rawList = data.items;
      }
    }

    if (!rawList || rawList.length === 0) {
      return {
        success: false,
        words: [],
        error: "No vocabulary entries found in the uploaded JSON file.",
      };
    }

    const validated: SavedWord[] = [];
    const seenWords = new Set<string>();

    for (const item of rawList) {
      if (!item) continue;

      let wordStr = "";
      if (typeof item === "string") {
        wordStr = item.trim();
      } else if (typeof item.word === "string") {
        wordStr = item.word.trim();
      } else if (typeof item.char === "string") {
        wordStr = item.char.trim();
      } else if (typeof item.chinese === "string") {
        wordStr = item.chinese.trim();
      } else if (typeof item.text === "string") {
        wordStr = item.text.trim();
      }

      if (!wordStr || seenWords.has(wordStr)) continue;
      seenWords.add(wordStr);

      // Auto-compute pinyin if missing
      let pinyinStr = typeof item.pinyin === "string" ? item.pinyin.trim() : "";
      if (!pinyinStr) {
        try {
          pinyinStr = getPinyinPro(wordStr, { toneType: "symbol" });
        } catch {
          pinyinStr = wordStr;
        }
      }

      const meaning =
        typeof item.meaning === "string" && item.meaning.trim()
          ? item.meaning.trim()
          : typeof item.englishTranslation === "string" && item.englishTranslation.trim()
          ? item.englishTranslation.trim()
          : typeof item.translation === "string" && item.translation.trim()
          ? item.translation.trim()
          : typeof item.english === "string" && item.english.trim()
          ? item.english.trim()
          : "Mandarin Word";

      const englishTranslation =
        typeof item.englishTranslation === "string" && item.englishTranslation.trim()
          ? item.englishTranslation.trim()
          : meaning;

      const sentenceContext =
        typeof item.sentenceContext === "string"
          ? item.sentenceContext.trim()
          : typeof item.context === "string"
          ? item.context.trim()
          : undefined;

      const notes =
        typeof item.notes === "string"
          ? item.notes.trim()
          : undefined;

      const dateAdded =
        typeof item.dateAdded === "number" && !isNaN(item.dateAdded)
          ? item.dateAdded
          : typeof item.timestamp === "number" && !isNaN(item.timestamp)
          ? item.timestamp
          : Date.now();

      const id =
        typeof item.id === "string" && item.id.trim()
          ? item.id.trim()
          : `vocab-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;

      validated.push({
        id,
        word: wordStr,
        pinyin: pinyinStr,
        meaning,
        englishTranslation,
        sentenceContext,
        notes,
        dateAdded,
      });
    }

    if (validated.length === 0) {
      return {
        success: false,
        words: [],
        error: "No valid Mandarin words could be extracted from the file.",
      };
    }

    return {
      success: true,
      words: validated,
    };
  } catch (err: any) {
    return {
      success: false,
      words: [],
      error: err?.message || "Invalid JSON syntax. Please check your backup file.",
    };
  }
};

/**
 * Merge imported vocabulary into existing vocabulary notebook
 * - Updates existing words with richer definitions/pinyin/translations
 * - Appends newly introduced words
 */
export const mergeVocabularyLists = (
  existingList: SavedWord[],
  incomingList: SavedWord[]
): { result: SavedWord[]; addedCount: number; updatedCount: number } => {
  const existingMap = new Map<string, SavedWord>();
  existingList.forEach((w) => existingMap.set(w.word, { ...w }));

  let addedCount = 0;
  let updatedCount = 0;

  incomingList.forEach((incoming) => {
    if (existingMap.has(incoming.word)) {
      const prev = existingMap.get(incoming.word)!;
      // If incoming has richer or distinct translation/notes, update it
      const meaningToUse =
        incoming.englishTranslation ||
        incoming.meaning ||
        prev.englishTranslation ||
        prev.meaning;
      const contextToUse = incoming.sentenceContext || prev.sentenceContext;
      const notesToUse = incoming.notes || prev.notes;

      existingMap.set(incoming.word, {
        ...prev,
        pinyin: incoming.pinyin || prev.pinyin,
        meaning: meaningToUse,
        englishTranslation: meaningToUse,
        sentenceContext: contextToUse,
        notes: notesToUse,
      });
      updatedCount++;
    } else {
      existingMap.set(incoming.word, { ...incoming });
      addedCount++;
    }
  });

  const result = Array.from(existingMap.values());
  return { result, addedCount, updatedCount };
};

/**
 * Parse standard CSV rows respecting quotes
 */
export const parseCSVLine = (line: string): string[] => {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  result.push(current.trim());
  return result;
};

/**
 * Parse and validate vocabulary from CSV / CVS file content
 */
export const parseVocabularyCSV = (
  csvString: string
): { success: boolean; words: SavedWord[]; error?: string } => {
  try {
    const clean = csvString.charCodeAt(0) === 0xfeff ? csvString.slice(1) : csvString;
    const lines = clean.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

    if (lines.length === 0) {
      return { success: false, words: [], error: "The uploaded CSV file is empty." };
    }

    const firstLineCols = parseCSVLine(lines[0]).map((c) => c.toLowerCase());
    let hasHeader = false;
    let hanziIdx = 0;
    let pinyinIdx = 1;
    let meaningIdx = 2;
    let contextIdx = 3;
    let notesIdx = 4;

    // Check if first line is a header
    if (
      firstLineCols.some((c) =>
        ["hanzi", "word", "chinese", "character", "vocabulary"].some((k) => c.includes(k))
      ) ||
      firstLineCols.some((c) => c.includes("pinyin")) ||
      firstLineCols.some(
        (c) =>
          c.includes("meaning") ||
          c.includes("translation") ||
          c.includes("english") ||
          c.includes("definition")
      )
    ) {
      hasHeader = true;
      firstLineCols.forEach((col, idx) => {
        if (
          col.includes("hanzi") ||
          col.includes("word") ||
          col.includes("chinese") ||
          col.includes("char")
        ) {
          hanziIdx = idx;
        } else if (col.includes("pinyin")) {
          pinyinIdx = idx;
        } else if (
          col.includes("meaning") ||
          col.includes("translation") ||
          col.includes("english") ||
          col.includes("definition")
        ) {
          meaningIdx = idx;
        } else if (col.includes("context") || col.includes("sentence")) {
          contextIdx = idx;
        } else if (col.includes("note")) {
          notesIdx = idx;
        }
      });
    }

    const startIndex = hasHeader ? 1 : 0;
    const validated: SavedWord[] = [];
    const seenWords = new Set<string>();

    for (let i = startIndex; i < lines.length; i++) {
      const cols = parseCSVLine(lines[i]);
      const wordStr = (cols[hanziIdx] || "").trim();
      if (!wordStr || seenWords.has(wordStr)) continue;
      seenWords.add(wordStr);

      let pinyinStr = (cols[pinyinIdx] || "").trim();
      if (!pinyinStr) {
        try {
          pinyinStr = getPinyinPro(wordStr, { toneType: "symbol" });
        } catch {
          pinyinStr = wordStr;
        }
      }

      const meaning = (cols[meaningIdx] || "").trim() || "Mandarin Word";
      const sentenceContext = (cols[contextIdx] || "").trim() || undefined;
      const notes = (cols[notesIdx] || "").trim() || undefined;

      validated.push({
        id: `vocab-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        word: wordStr,
        pinyin: pinyinStr,
        meaning,
        englishTranslation: meaning,
        sentenceContext,
        notes,
        dateAdded: Date.now(),
      });
    }

    if (validated.length === 0) {
      return {
        success: false,
        words: [],
        error: "No valid vocabulary items found in this CSV file.",
      };
    }

    return { success: true, words: validated };
  } catch (err: any) {
    return { success: false, words: [], error: err?.message || "Error reading CSV file." };
  }
};
