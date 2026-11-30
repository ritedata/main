import * as XLSX from "xlsx";
import { Sentence, WordItem, CustomCompoundEntry } from "../types";
import {
  convertToPinyin,
  isChinese,
  applyPinyinToWords,
} from "./pinyinUtils";
import { segmentMandarinText } from "./mandarinSegmentation";
import { translationService } from "./translationService";

export interface ParsedExcelRow {
  rowNumber: number; // 1-based original spreadsheet row number
  hanzi: string;
  english: string;
  pinyin: string;
  notes?: string;
  status: "valid" | "warning" | "error";
  message?: string;
}

export interface ExcelParseResult {
  success: boolean;
  error?: string;
  filename: string;
  sheetNames: string[];
  currentSheet: string;
  totalRows: number;
  validCount: number;
  warningCount: number;
  errorCount: number;
  hasHeaderRow: boolean;
  headerLabels: [string, string, string];
  rows: ParsedExcelRow[];
  sentences: Sentence[];
  compoundEntries?: CustomCompoundEntry[];
  workbookRaw?: XLSX.WorkBook;
}

/**
 * Check whether a string appears to be a header label for Hanzi / Chinese
 */
function isHanziHeader(val: string): boolean {
  const lower = val.trim().toLowerCase();
  return (
    lower === "hanzi" ||
    lower === "chinese" ||
    lower === "text" ||
    lower === "character" ||
    lower === "characters" ||
    lower === "chinese text" ||
    lower === "mandarin" ||
    lower === "sentence" ||
    lower === "中文" ||
    lower === "汉字" ||
    lower === "句子"
  );
}

/**
 * Check whether a string appears to be a header label for English / Translation
 */
function isEnglishHeader(val: string): boolean {
  const lower = val.trim().toLowerCase();
  return (
    lower === "english" ||
    lower === "translation" ||
    lower === "definition" ||
    lower === "meaning" ||
    lower === "english translation" ||
    lower === "english meaning" ||
    lower === "en" ||
    lower === "英文" ||
    lower === "翻译" ||
    lower === "意思"
  );
}

/**
 * Check whether a string appears to be a header label for Pinyin / Pronunciation
 */
function isPinyinHeader(val: string): boolean {
  const lower = val.trim().toLowerCase();
  return (
    lower === "pinyin" ||
    lower === "pin yin" ||
    lower === "pronunciation" ||
    lower === "phonetic" ||
    lower === "reading" ||
    lower === "拼音" ||
    lower === "读音"
  );
}

/**
 * Parses an Excel spreadsheet (ArrayBuffer or binary) with strict 3-column mapping:
 * Column 1: Hanzi (Chinese characters)
 * Column 2: English (Definition / Translation)
 * Column 3: Pinyin (Phonetic pronunciation)
 */
export function parseExcelWorkbook(
  data: ArrayBuffer | Uint8Array | string,
  filename: string = "Spreadsheet.xlsx",
  targetSheetName?: string
): ExcelParseResult {
  try {
    const workbook = XLSX.read(data, {
      type: typeof data === "string" ? "binary" : "array",
      cellDates: false,
      cellNF: false,
      cellText: true,
    });

    if (!workbook || !workbook.SheetNames || workbook.SheetNames.length === 0) {
      return {
        success: false,
        error: "The Excel workbook contains no worksheets.",
        filename,
        sheetNames: [],
        currentSheet: "",
        totalRows: 0,
        validCount: 0,
        warningCount: 0,
        errorCount: 0,
        hasHeaderRow: false,
        headerLabels: ["Column 1 (Hanzi)", "Column 2 (English)", "Column 3 (Pinyin)"],
        rows: [],
        sentences: [],
      };
    }

    const sheetNames = workbook.SheetNames;
    const currentSheet = targetSheetName && sheetNames.includes(targetSheetName)
      ? targetSheetName
      : sheetNames[0];

    const worksheet = workbook.Sheets[currentSheet];
    if (!worksheet) {
      return {
        success: false,
        error: `Worksheet "${currentSheet}" could not be loaded.`,
        filename,
        sheetNames,
        currentSheet,
        totalRows: 0,
        validCount: 0,
        warningCount: 0,
        errorCount: 0,
        hasHeaderRow: false,
        headerLabels: ["Column 1 (Hanzi)", "Column 2 (English)", "Column 3 (Pinyin)"],
        rows: [],
        sentences: [],
      };
    }

    // Convert sheet to 2D array of raw cell strings
    const rawData: any[][] = XLSX.utils.sheet_to_json(worksheet, {
      header: 1,
      defval: "",
      raw: false,
      blankrows: false,
    });

    if (!rawData || rawData.length === 0) {
      return {
        success: false,
        error: `Worksheet "${currentSheet}" is empty. Please verify that data exists in the spreadsheet.`,
        filename,
        sheetNames,
        currentSheet,
        totalRows: 0,
        validCount: 0,
        warningCount: 0,
        errorCount: 0,
        hasHeaderRow: false,
        headerLabels: ["Column 1 (Hanzi)", "Column 2 (English)", "Column 3 (Pinyin)"],
        rows: [],
        sentences: [],
      };
    }

    // Determine if Row 0 is a header row
    const firstRow = rawData[0] || [];
    const firstCol1 = String(firstRow[0] || "").trim();
    const firstCol2 = String(firstRow[1] || "").trim();
    const firstCol3 = String(firstRow[2] || "").trim();

    const isRow0Header =
      isHanziHeader(firstCol1) ||
      isEnglishHeader(firstCol2) ||
      isPinyinHeader(firstCol3) ||
      (!isChinese(firstCol1) && rawData.length > 1 && isChinese(String(rawData[1]?.[0] || "")));

    const headerLabels: [string, string, string] = [
      isRow0Header && firstCol1 ? firstCol1 : "Column 1 (Hanzi)",
      isRow0Header && firstCol2 ? firstCol2 : "Column 2 (English)",
      isRow0Header && firstCol3 ? firstCol3 : "Column 3 (Pinyin)",
    ];

    const dataRows = isRow0Header ? rawData.slice(1) : rawData;
    const startRowIndex = isRow0Header ? 2 : 1; // 1-based index in Excel file

    const parsedRows: ParsedExcelRow[] = [];
    const validSentences: Sentence[] = [];

    let validCount = 0;
    let warningCount = 0;
    let errorCount = 0;

    dataRows.forEach((row, idx) => {
      const rowNum = startRowIndex + idx;
      const rawHanzi = String(row[0] || "").trim();
      const rawEnglish = String(row[1] || "").trim();
      const rawPinyin = String(row[2] || "").trim();
      const rawNotes = row[3] ? String(row[3]).trim() : undefined;

      // Skip completely empty lines
      if (!rawHanzi && !rawEnglish && !rawPinyin) {
        return;
      }

      // Check Column 1: Must contain Chinese characters (Hanzi)
      if (!rawHanzi) {
        errorCount++;
        parsedRows.push({
          rowNumber: rowNum,
          hanzi: "",
          english: rawEnglish,
          pinyin: rawPinyin,
          notes: rawNotes,
          status: "error",
          message: "Missing Hanzi (Chinese characters) in Column 1",
        });
        return;
      }

      if (!isChinese(rawHanzi)) {
        warningCount++;
        parsedRows.push({
          rowNumber: rowNum,
          hanzi: rawHanzi,
          english: rawEnglish,
          pinyin: rawPinyin,
          notes: rawNotes,
          status: "warning",
          message: "Column 1 does not contain recognized Chinese characters",
        });
        return;
      }

      // Valid Hanzi row!
      let resolvedPinyin = rawPinyin;
      if (!resolvedPinyin) {
        // Fall back to auto-generated pinyin from hanzi
        resolvedPinyin = convertToPinyin(rawHanzi);
      }

      const rowStatus: "valid" | "warning" = !rawEnglish
        ? "warning"
        : "valid";

      const rowMessage = !rawEnglish
        ? "No English definition provided in Column 2 (will be auto-translated)"
        : !rawPinyin
        ? "No Pinyin provided in Column 3 (auto-generated)"
        : undefined;

      if (rowStatus === "warning") {
        warningCount++;
      } else {
        validCount++;
      }

      parsedRows.push({
        rowNumber: rowNum,
        hanzi: rawHanzi,
        english: rawEnglish,
        pinyin: resolvedPinyin,
        notes: rawNotes,
        status: rowStatus,
        message: rowMessage,
      });

      // Construct rich Sentence object
      const sentenceIdx = validSentences.length;
      let words: WordItem[] = segmentMandarinText(rawHanzi);
      if (rawPinyin) {
        words = applyPinyinToWords(words, rawPinyin);
      }

      if (rawEnglish) {
        translationService.setCached(rawHanzi, rawEnglish);
      }

      const stableId = `excel-row-${rowNum}-${Date.now()}-${sentenceIdx}`;
      const staticImportIndex = sentenceIdx + 1;

      validSentences.push({
        id: stableId,
        index: sentenceIdx,
        import_index: staticImportIndex,
        importIndex: staticImportIndex,
        text: rawHanzi,
        pinyin: resolvedPinyin,
        words,
        translation: rawEnglish || undefined,
        englishTranslation: rawEnglish || undefined,
        notes: rawNotes || undefined,
        isStarred: false,
        isMuted: false,
        isTagged: false,
        is_tagged: false,
      });
    });

    if (validSentences.length === 0) {
      return {
        success: false,
        error:
          "No valid Mandarin sentences found. Ensure Column 1 contains Chinese characters (Hanzi).",
        filename,
        sheetNames,
        currentSheet,
        totalRows: dataRows.length,
        validCount: 0,
        warningCount,
        errorCount,
        hasHeaderRow: isRow0Header,
        headerLabels,
        rows: parsedRows,
        sentences: [],
        workbookRaw: workbook,
      };
    }

    // Check if any sheet is a dedicated Compound Dictionary sheet
    let parsedCompoundEntries: CustomCompoundEntry[] | undefined;
    const compoundSheetName = workbook.SheetNames.find((s) => {
      const lower = s.trim().toLowerCase();
      return (
        lower.includes("compound") ||
        lower.includes("custom compound") ||
        lower.includes("词典") ||
        (lower.includes("dict") && !lower.includes("sentence"))
      );
    });

    if (compoundSheetName) {
      const wsComp = workbook.Sheets[compoundSheetName];
      if (wsComp) {
        const rawCompData: any[][] = XLSX.utils.sheet_to_json(wsComp, {
          header: 1,
          defval: "",
          raw: false,
          blankrows: false,
        });
        if (rawCompData && rawCompData.length > 0) {
          const firstRow = (rawCompData[0] || []).map((c: any) =>
            String(c).toLowerCase().trim()
          );
          let wordCol = 0;
          let pinyinCol = 1;
          let meaningCol = 2;
          let notesCol = 3;
          let statusCol = 4;
          let hasHeader = false;

          firstRow.forEach((col, idx) => {
            if (
              col.includes("word") ||
              col.includes("compound") ||
              col.includes("hanzi") ||
              col.includes("词")
            ) {
              wordCol = idx;
              hasHeader = true;
            } else if (col.includes("pinyin") || col.includes("拼音")) {
              pinyinCol = idx;
              hasHeader = true;
            } else if (
              col.includes("meaning") ||
              col.includes("translation") ||
              col.includes("definition") ||
              col.includes("english") ||
              col.includes("意")
            ) {
              meaningCol = idx;
              hasHeader = true;
            } else if (col.includes("note") || col.includes("category")) {
              notesCol = idx;
              hasHeader = true;
            } else if (col.includes("status") || col.includes("enable")) {
              statusCol = idx;
              hasHeader = true;
            }
          });

          const dataRows = hasHeader ? rawCompData.slice(1) : rawCompData;
          const extracted: CustomCompoundEntry[] = [];
          dataRows.forEach((r, idx) => {
            const rawWord = String(r[wordCol] || "").trim();
            if (!rawWord || rawWord.length < 2) return;
            const pinyin = String(r[pinyinCol] || "").trim();
            const english = String(r[meaningCol] || "").trim();
            const notes = r[notesCol] ? String(r[notesCol]).trim() : undefined;
            const statusRaw = String(r[statusCol] || "").toLowerCase().trim();
            const enabled =
              statusRaw === "disabled" ||
              statusRaw === "inactive" ||
              statusRaw === "false"
                ? false
                : true;

            extracted.push({
              id: `excel-compound-${idx}-${Date.now()}-${rawWord}`,
              word: rawWord,
              pinyin: pinyin || undefined,
              englishTranslation: english || undefined,
              notes,
              enabled,
              isEnabled: enabled,
              is_enabled: enabled,
              isUserManual: true,
              createdAt: Date.now(),
            });
          });
          if (extracted.length > 0) {
            parsedCompoundEntries = extracted;
          }
        }
      }
    }

    return {
      success: true,
      filename,
      sheetNames,
      currentSheet,
      totalRows: dataRows.length,
      validCount,
      warningCount,
      errorCount,
      hasHeaderRow: isRow0Header,
      headerLabels,
      rows: parsedRows,
      sentences: validSentences,
      compoundEntries: parsedCompoundEntries,
      workbookRaw: workbook,
    };
  } catch (err: any) {
    console.error("Error parsing Excel workbook:", err);
    return {
      success: false,
      error: `Failed to parse Excel file: ${err?.message || "Invalid or corrupted workbook format."}`,
      filename,
      sheetNames: [],
      currentSheet: "",
      totalRows: 0,
      validCount: 0,
      warningCount: 0,
      errorCount: 0,
      hasHeaderRow: false,
      headerLabels: ["Column 1 (Hanzi)", "Column 2 (English)", "Column 3 (Pinyin)"],
      rows: [],
      sentences: [],
    };
  }
}
