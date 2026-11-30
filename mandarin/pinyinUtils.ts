import { pinyin } from "pinyin-pro";
import { Sentence, WordItem, CharDetail, SavedWord, CustomCompoundEntry } from "../types";
import { translationService } from "./translationService";
import { getRuleBasedPinyin, getRuleBasedEnglish } from "./ruleBasedDictionary";
import {
  segmentMandarinText,
  isMandarinRoleOrTitle,
  containsChinese,
  isCustomCompoundWord,
  getCustomCompoundEntryByWord,
  getCustomCompoundEntries,
} from "./mandarinSegmentation";

export { segmentMandarinText, isMandarinRoleOrTitle };

/**
 * Checks if a given sentence contains one or more words from the user's Saved Vocabulary list.
 * Evaluates both direct segmented WordItem tokens and Chinese substring matches.
 */
export function sentenceContainsSavedWord(
  sentence: { text: string; words?: WordItem[] } | null | undefined,
  savedWordsList: SavedWord[] | null | undefined
): boolean {
  if (!sentence || !Array.isArray(savedWordsList) || savedWordsList.length === 0) return false;

  const mandarinText =
    sentence.words && Array.isArray(sentence.words) && sentence.words.length > 0
      ? sentence.words.map((w) => (typeof w?.char === "string" ? w.char : "")).join("")
      : (typeof sentence.text === "string" ? sentence.text : "");

  if (!mandarinText || !mandarinText.trim()) return false;

  return savedWordsList.some((sw) => {
    if (!sw) return false;
    if (sw.enabled === false || sw.isEnabled === false) return false;
    const rawWord = sw.word || (sw as any).char;
    const swWord = typeof rawWord === "string" ? rawWord.trim() : String(rawWord || "").trim();
    if (!swWord) return false;
    // 1. Direct match on segmented word tokens
    if (
      sentence.words &&
      Array.isArray(sentence.words) &&
      sentence.words.some((w) => typeof w?.char === "string" && w.char.trim() === swWord)
    ) {
      return true;
    }
    // 2. Substring match on full Mandarin sentence text
    return mandarinText.includes(swWord);
  });
}

// Determine tone number (1-5) from pinyin string with tone symbol or number
export function getToneNumber(pinyinStr: string): number {
  if (!pinyinStr) return 5;
  // Tone marks mapping
  if (/[āēīōūǖĀĒĪŌŪǕ]/.test(pinyinStr)) return 1;
  if (/[áéíóúǘÁÉÍÓÚǗ]/.test(pinyinStr)) return 2;
  if (/[ǎěǐǒǔǚǍĚǏǑǓǙ]/.test(pinyinStr)) return 3;
  if (/[àèìòùǜÀÈÌÒÙǛ]/.test(pinyinStr)) return 4;
  
  // Check numbers if present
  const numMatch = pinyinStr.match(/[1-5]/);
  if (numMatch) {
    return parseInt(numMatch[0], 10);
  }

  return 5; // neutral tone
}

export function getToneColorClass(toneNumber: number): string {
  switch (toneNumber) {
    case 1:
      return "text-red-500 dark:text-red-400 font-medium"; // 1st Tone (Flat / High)
    case 2:
      return "text-emerald-600 dark:text-emerald-400 font-medium"; // 2nd Tone (Rising)
    case 3:
      return "text-sky-600 dark:text-sky-400 font-medium"; // 3rd Tone (Dipping)
    case 4:
      return "text-purple-600 dark:text-purple-400 font-medium"; // 4th Tone (Falling)
    default:
      return "text-slate-500 dark:text-slate-400 font-normal"; // Neutral Tone
  }
}

export function getToneBgClass(toneNumber: number): string {
  switch (toneNumber) {
    case 1:
      return "bg-red-50 border-red-200 text-red-700 dark:bg-red-950/40 dark:border-red-800 dark:text-red-300";
    case 2:
      return "bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300";
    case 3:
      return "bg-sky-50 border-sky-200 text-sky-700 dark:bg-sky-950/40 dark:border-sky-800 dark:text-sky-300";
    case 4:
      return "bg-purple-50 border-purple-200 text-purple-700 dark:bg-purple-950/40 dark:border-purple-800 dark:text-purple-300";
    default:
      return "bg-slate-100 border-slate-200 text-slate-700 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300";
  }
}

export function getToneName(toneNumber: number): string {
  switch (toneNumber) {
    case 1:
      return "第一声 (1st Tone - High Level ¯)";
    case 2:
      return "第二声 (2nd Tone - Rising ˊ)";
    case 3:
      return "第三声 (3rd Tone - Dipping ˇ)";
    case 4:
      return "第四声 (4th Tone - Falling ˋ)";
    default:
      return "轻声 (Neutral Tone)";
  }
}

// Convert Chinese text string into full Pinyin string with tone marks
export function convertToPinyin(text: string): string {
  if (!text) return "";
  const rulePinyin = getRuleBasedPinyin(text);
  if (rulePinyin) return rulePinyin;
  try {
    return pinyin(text, { toneType: "symbol", type: "string" });
  } catch (e) {
    return "";
  }
}

// Check if string contains Chinese characters
export function isChinese(char: string): boolean {
  return /[\u4e00-\u9fa5]/.test(char);
}

/**
 * Aligns and updates a WordItem array with custom or updated Pinyin syllables.
 * Ensures word.pinyin, word.toneNumber, and word.charDetails reflect the updated Pinyin
 * across individual characters and compound tokens, preserving tone coloring.
 */
export function applyPinyinToWords(words: WordItem[], pinyinStr?: string): WordItem[] {
  if (!words || words.length === 0) return [];
  if (!pinyinStr || !pinyinStr.trim()) return words;

  const cleanPinyin = pinyinStr.trim();
  // Extract syllables (matching Latin letters with tone diacritics or numbered tones 1-5)
  const syllables = cleanPinyin.match(/[a-zA-ZāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüÜĀÁǍÀĒÉĚÈĪÍǏÌŌÓǑÒŪÚǓÙǕǗǙǛ]+[1-5]?/g) || [];

  if (syllables.length === 0) {
    return words;
  }

  let sylIdx = 0;

  return words.map((w) => {
    const chars = Array.from(w.char || "");
    const chineseChars = chars.filter((c) => isChinese(c));

    // If word contains no Chinese characters (e.g. punctuation, symbols, whitespace), keep as is
    if (chineseChars.length === 0) {
      return { ...w };
    }

    // Map each character in w.char to its corresponding syllable from syllables
    const newCharDetails: CharDetail[] = chars.map((c) => {
      if (!isChinese(c)) {
        return { char: c, pinyin: "", toneNumber: 5 };
      }
      if (sylIdx < syllables.length) {
        const syl = syllables[sylIdx++];
        return {
          char: c,
          pinyin: syl,
          toneNumber: getToneNumber(syl),
        };
      }
      // If we ran out of syllables, keep existing charDetail or fallback
      const existing = w.charDetails?.find((cd) => cd.char === c);
      if (existing && existing.pinyin) {
        return { ...existing };
      }
      const fallbackPinyin = convertToPinyin(c);
      return {
        char: c,
        pinyin: fallbackPinyin,
        toneNumber: getToneNumber(fallbackPinyin),
      };
    });

    const activeCharDetails = newCharDetails.filter((cd) => isChinese(cd.char) && cd.pinyin);
    const combinedPinyin = activeCharDetails.map((cd) => cd.pinyin).join(" ");
    const primaryTone = activeCharDetails.length > 0 ? activeCharDetails[0].toneNumber : (w.toneNumber || 5);

    return {
      ...w,
      pinyin: combinedPinyin || w.pinyin,
      toneNumber: primaryTone,
      charDetails: newCharDetails,
    };
  });
}

interface ParsedSentenceItem {
  chineseText: string;
  englishTranslation?: string;
  chapterNumber?: string;
  classNumber?: string;
  notes?: string;
  id?: string;
  isStarred?: boolean;
  importIndex?: number;
}

// Helper function to extract static 1-based import index from sentence record
export function getSentenceImportIndex(sentence: Sentence, fallbackIndex?: number): number {
  if (sentence.import_index !== undefined && sentence.import_index !== null) {
    const num = Number(sentence.import_index);
    if (!isNaN(num)) {
      return num <= 0 ? num + 1 : num;
    }
  }
  if ((sentence as any).importIndex !== undefined && (sentence as any).importIndex !== null) {
    const num = Number((sentence as any).importIndex);
    if (!isNaN(num)) {
      return num <= 0 ? num + 1 : num;
    }
  }
  if (typeof sentence.index === "number" && !isNaN(sentence.index)) {
    return sentence.index + 1;
  }
  if (typeof fallbackIndex === "number" && !isNaN(fallbackIndex)) {
    return fallbackIndex + 1;
  }
  return 1;
}

// Generate stable deterministic hash for a string
function getDeterministicHash(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash).toString(36);
}

// Helper to build a Sentence object from Chinese text and optional English translation
export function createSentenceObject(
  chineseText: string,
  index: number,
  englishTranslation?: string,
  chapterNumber?: string,
  classNumber?: string,
  notes?: string,
  existingId?: string,
  isStarred?: boolean,
  isMuted?: boolean,
  isTagged?: boolean,
  importIndex?: number,
  excludeFromQuiz?: boolean
): Sentence {
  const fullPinyin = getRuleBasedPinyin(chineseText) || convertToPinyin(chineseText);
  // Unified word token segmentation (ensuring compound role words and titles are kept as whole tokens)
  const words: WordItem[] = segmentMandarinText(chineseText);

  // Pre-load / cache translation if provided or cached
  const effectiveTranslation =
    getRuleBasedEnglish(chineseText) ||
    englishTranslation?.trim() ||
    translationService.getCached(chineseText) ||
    undefined;

  if (effectiveTranslation) {
    translationService.setCached(chineseText, effectiveTranslation);
  }

  const stableId = existingId || `sent-${index}-${getDeterministicHash(chineseText)}`;
  const staticImportIndex =
    importIndex !== undefined && importIndex !== null && !isNaN(Number(importIndex))
      ? Number(importIndex) <= 0
        ? Number(importIndex) + 1
        : Number(importIndex)
      : index + 1;

  return {
    id: stableId,
    index,
    import_index: staticImportIndex,
    importIndex: staticImportIndex,
    text: chineseText,
    pinyin: fullPinyin,
    words,
    translation: effectiveTranslation,
    englishTranslation: effectiveTranslation,
    chapterNumber,
    classNumber,
    notes: notes?.trim() || undefined,
    isStarred: Boolean(isStarred),
    isMuted: Boolean(isMuted),
    excludeFromQuiz: Boolean(excludeFromQuiz),
    isTagged: Boolean(isTagged),
    is_tagged: Boolean(isTagged),
  };
}

// Segment full Chinese raw text into structured sentences & word items with bilingual support
export function parseMandarinText(rawText: string): Sentence[] {
  if (!rawText || !rawText.trim()) return [];

  const trimmed = rawText.trim();

  // 1. Check if input is a JSON payload (e.g. exported backup or structured JSON list)
  if (
    (trimmed.startsWith("[") && trimmed.endsWith("]")) ||
    (trimmed.startsWith("{") && trimmed.endsWith("}"))
  ) {
    try {
      const parsed = JSON.parse(trimmed);
      let sentenceArray: any[] = [];
      if (Array.isArray(parsed)) {
        sentenceArray = parsed;
      } else if (parsed.sentences && Array.isArray(parsed.sentences)) {
        sentenceArray = parsed.sentences;
      } else if (
        parsed.currentDocument &&
        Array.isArray(parsed.currentDocument.sentences)
      ) {
        sentenceArray = parsed.currentDocument.sentences;
      }

      if (sentenceArray.length > 0) {
        return sentenceArray
          .map((item, idx) => {
            const chinese =
              item.text || item.chinese || item.mandarin || item.char || "";
            const english =
              item.englishTranslation ||
              item.translation ||
              item.english ||
              item.meaning ||
              "";
            if (!chinese || !isChinese(chinese)) return null;
            const rawImportIndex =
              item.import_index !== undefined && item.import_index !== null
                ? Number(item.import_index)
                : item.importIndex !== undefined && item.importIndex !== null
                ? Number(item.importIndex)
                : typeof item.index === "number"
                ? item.index + 1
                : idx + 1;

            return createSentenceObject(
              chinese.trim(),
              idx,
              english ? String(english).trim() : undefined,
              item.chapterNumber,
              item.classNumber,
              item.notes,
              item.id,
              item.isStarred,
              item.isMuted,
              Boolean(item.isTagged ?? item.is_tagged),
              rawImportIndex,
              Boolean(item.excludeFromQuiz ?? item.exclude_from_quiz)
            );
          })
          .filter((s): s is Sentence => s !== null);
      }
    } catch {
      // Continue to plain text parsing
    }
  }

  const rawLines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0);
  const parsedItems: ParsedSentenceItem[] = [];

  // Check for formatted document block format:
  // [#1] 汉字
  //      Pinyin: ...
  //      English: ...
  //      Notes: ...
  const hasBlockHeaders = rawLines.some((l) => /^\[#\d+\]\s*.+/.test(l));
  if (hasBlockHeaders) {
    let currentItem: ParsedSentenceItem | null = null;
    for (const line of rawLines) {
      const blockHeaderMatch = line.match(/^\[#(\d+)\]\s*(.+)/);
      if (blockHeaderMatch) {
        if (currentItem && currentItem.chineseText) {
          parsedItems.push(currentItem);
        }
        const parsedHeaderNum = parseInt(blockHeaderMatch[1], 10);
        currentItem = {
          chineseText: blockHeaderMatch[2].trim(),
          importIndex: !isNaN(parsedHeaderNum) ? parsedHeaderNum : undefined,
        };
      } else if (currentItem) {
        if (line.toLowerCase().startsWith("english:")) {
          currentItem.englishTranslation = line.substring(8).trim();
        } else if (line.toLowerCase().startsWith("notes:") || line.toLowerCase().startsWith("note:")) {
          const colonIdx = line.indexOf(":");
          currentItem.notes = line.substring(colonIdx + 1).trim();
        }
      }
    }
    if (currentItem && currentItem.chineseText) {
      parsedItems.push(currentItem);
    }
  } else {
    // 2. Check for alternating lines format: Line 1 Chinese, Line 2 English
    let isAlternating = false;
    if (rawLines.length >= 2) {
      let evenChineseCount = 0;
      let oddEnglishCount = 0;
      const testCount = Math.min(rawLines.length, 10);
      for (let i = 0; i < testCount; i++) {
        if (i % 2 === 0 && isChinese(rawLines[i])) {
          evenChineseCount++;
        } else if (i % 2 === 1 && !isChinese(rawLines[i])) {
          oddEnglishCount++;
        }
      }
      if (evenChineseCount >= 2 && oddEnglishCount >= 2) {
        isAlternating = true;
      }
    }

    if (isAlternating) {
      for (let i = 0; i < rawLines.length; i += 2) {
        const chineseLine = rawLines[i];
        const englishLine = i + 1 < rawLines.length ? rawLines[i + 1] : "";
        if (chineseLine && isChinese(chineseLine)) {
          parsedItems.push({
            chineseText: chineseLine,
            englishTranslation: englishLine && !isChinese(englishLine) ? englishLine : undefined,
            importIndex: parsedItems.length + 1,
          });
        }
      }
    } else {
      // 3. Process line-by-line checking for inline separators (Tab, Pipe, Slash, Brackets)
      for (const line of rawLines) {
        // Skip comment lines starting with #
        if (line.startsWith("#")) continue;

        // Delimiter formats:
        // "你好 \t Hello" or "你好 | Hello" or "你好 // Hello" or "你好 --- Hello"
        const delimiterMatch = line.match(/^(.+?)(?:\t|\s*\|\s*|\s*\/\/\s*|\s*---\s*)([A-Za-z0-9\s.,!?'"()\-–—]+)$/);
        // Bracket format: "你好 (Hello)" or "你好 [Hello]"
        const bracketMatch = !delimiterMatch
          ? line.match(/^(.+?)\s*[([（【]([A-Za-z0-9\s.,!?'"\-]+)[)\]）】]$/)
          : null;

        if (delimiterMatch && isChinese(delimiterMatch[1])) {
          parsedItems.push({
            chineseText: delimiterMatch[1].trim(),
            englishTranslation: delimiterMatch[2].trim(),
            importIndex: parsedItems.length + 1,
          });
        } else if (bracketMatch && isChinese(bracketMatch[1])) {
          parsedItems.push({
            chineseText: bracketMatch[1].trim(),
            englishTranslation: bracketMatch[2].trim(),
            importIndex: parsedItems.length + 1,
          });
        } else {
          // Standard Chinese punctuation splitting
          const matches = line.match(/[^。！？!?;\r\n]+[。！？!?;]?/g) || [line];
          for (const match of matches) {
            if (match.trim()) {
              parsedItems.push({
                chineseText: match.trim(),
                importIndex: parsedItems.length + 1,
              });
            }
          }
        }
      }
    }
  }

  return parsedItems.map((item, index) =>
    createSentenceObject(
      item.chineseText,
      index,
      item.englishTranslation,
      item.chapterNumber,
      item.classNumber,
      item.notes,
      undefined,
      undefined,
      undefined,
      undefined,
      item.importIndex !== undefined ? item.importIndex : index + 1
    )
  );
}

export interface RenderWordUnit {
  id: string;
  word?: WordItem;
  leadingPunctuation?: string;
  trailingPunctuation?: string;
  isStandalonePunctuation?: boolean;
  standaloneText?: string;
}

/**
 * Group sentence word items so punctuation (commas, periods, question marks, quotation marks, etc.)
 * attaches directly to its preceding word unit, eliminating detached alignments, awkward wrapping,
 * or artificial leading spaces.
 */
export function groupWordsWithPunctuation(words: WordItem[]): RenderWordUnit[] {
  if (!words || words.length === 0) return [];

  const units: RenderWordUnit[] = [];
  let pendingLeadingPunct = "";

  for (let i = 0; i < words.length; i++) {
    const item = words[i];
    const rawChar = item.char || "";
    const trimmed = rawChar.trim();

    // Check if this token is a word (contains Chinese character or alphanumeric word)
    const isWord = /[\u4e00-\u9fa5a-zA-Z0-9]/.test(rawChar);

    if (!isWord) {
      if (!trimmed) {
        continue;
      }

      // Check if this is leading punctuation (e.g. “ ‘ 「 『 （ 【 《 〈 ( [ { <)
      if (/^[“‘「『（【《〈(\[{<]+$/.test(trimmed)) {
        pendingLeadingPunct += trimmed;
      } else {
        // Trailing punctuation (e.g. ， 、 。 ！ ？ ； ： ” ’ 」 』 ） 】 》 〉 …… —— ～ , . ! ? ; : " ' ) ] } > ~)
        if (units.length > 0 && units[units.length - 1].word) {
          units[units.length - 1].trailingPunctuation =
            (units[units.length - 1].trailingPunctuation || "") + trimmed;
        } else {
          // Standalone punctuation when no preceding word exists
          units.push({
            id: `standalone-punct-${i}`,
            isStandalonePunctuation: true,
            standaloneText: trimmed,
          });
        }
      }
    } else {
      // Valid vocabulary / word token
      units.push({
        id: `word-unit-${i}-${item.char}`,
        word: item,
        leadingPunctuation: pendingLeadingPunct || undefined,
        trailingPunctuation: undefined,
      });
      pendingLeadingPunct = "";
    }
  }

  // If there's unattached leading punctuation remaining at end of sentence
  if (pendingLeadingPunct) {
    if (units.length > 0 && units[units.length - 1].word) {
      units[units.length - 1].trailingPunctuation =
        (units[units.length - 1].trailingPunctuation || "") + pendingLeadingPunct;
    } else {
      units.push({
        id: `standalone-punct-end`,
        isStandalonePunctuation: true,
        standaloneText: pendingLeadingPunct,
      });
    }
  }

  return units;
}

/**
 * Re-evaluates and refreshes the compound words and segmentation for a sentence
 * using the enhanced dictionary and segmentation engine while preserving all
 * annotations, translations, IDs, notes, and tags.
 */
export function refreshSentenceCompounds(sentence: Sentence): Sentence {
  if (!sentence) return sentence;
  const rawText = sentence.text || (sentence.words ? sentence.words.map((w) => w.char).join("") : "");
  if (!rawText) return sentence;
  const resegmentedWords = segmentMandarinText(rawText);
  const updatedPinyin = convertToPinyin(rawText);
  return {
    ...sentence,
    text: rawText,
    words: resegmentedWords,
    pinyin: updatedPinyin || sentence.pinyin,
  };
}

/**
 * Refreshes an array of sentences to ensure multi-character compound words
 * are recognized as unified terms.
 */
export function refreshAllSentencesCompounds(sentences: Sentence[]): Sentence[] {
  if (!Array.isArray(sentences)) return [];
  return sentences.map((sent) => refreshSentenceCompounds(sent));
}

/**
 * Breaks down multi-character compound words into single individual characters in memory.
 * Preserves Pinyin annotations, tone numbers, and punctuation for each character.
 */
export function detachCompoundWords(words: WordItem[]): WordItem[] {
  if (!words || words.length === 0) return [];
  const detached: WordItem[] = [];

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    if (!word || !word.char) continue;

    // Check if word has multiple characters and contains Chinese
    if (word.charDetails && word.charDetails.length > 1) {
      for (let j = 0; j < word.charDetails.length; j++) {
        const cd = word.charDetails[j];
        const charPinyin = getRuleBasedPinyin(cd.char) || cd.pinyin;
        const charMeaning = getRuleBasedEnglish(cd.char);
        detached.push({
          char: cd.char,
          pinyin: charPinyin,
          toneNumber: charPinyin ? getToneNumber(charPinyin) : cd.toneNumber,
          meaning: charMeaning || undefined,
          isRoleOrTitle: false,
          isCustomCompound: false,
          detachedFromCompound: true,
          startIndex: word.startIndex !== undefined ? word.startIndex + j : undefined,
          endIndex: word.startIndex !== undefined ? word.startIndex + j + 1 : undefined,
        });
      }
    } else {
      const chars = Array.from(word.char);
      if (chars.length > 1 && chars.some((c) => /[\u4e00-\u9fa5]/.test(c))) {
        let syllables: string[] = [];
        try {
          syllables = pinyin(word.char, { toneType: "symbol", type: "array" });
        } catch {
          syllables = [];
        }
        chars.forEach((c, idx) => {
          if (/[\u4e00-\u9fa5]/.test(c)) {
            const charRulePinyin = getRuleBasedPinyin(c);
            const cPinyin = charRulePinyin || syllables[idx] || pinyin(c, { toneType: "symbol", type: "string" }) || "";
            const charMeaning = getRuleBasedEnglish(c);
            detached.push({
              char: c,
              pinyin: cPinyin,
              toneNumber: getToneNumber(cPinyin),
              meaning: charMeaning || undefined,
              isRoleOrTitle: false,
              isCustomCompound: false,
              detachedFromCompound: true,
            });
          } else {
            detached.push({
              char: c,
              pinyin: "",
              toneNumber: 5,
              isRoleOrTitle: false,
              isCustomCompound: false,
              detachedFromCompound: true,
            });
          }
        });
      } else {
        const singleRulePinyin = getRuleBasedPinyin(word.char);
        const singleRuleMeaning = getRuleBasedEnglish(word.char);
        if (singleRulePinyin || singleRuleMeaning) {
          detached.push({
            ...word,
            pinyin: singleRulePinyin || word.pinyin,
            toneNumber: singleRulePinyin ? getToneNumber(singleRulePinyin) : word.toneNumber,
            meaning: singleRuleMeaning || word.meaning,
          });
        } else {
          detached.push(word);
        }
      }
    }
  }

  return detached;
}

/**
 * Formats pinyin for compound words so that multi-character words display their pinyin words together
 * (e.g. "běijīng", "kāfēiguǎn", "péngyou", "xī'ān", "réngōngzhìnéng").
 * In standard Hanyu Pinyin orthography, syllables within the same compound word are written together,
 * with an apostrophe used before a, o, e to prevent syllable boundary ambiguity.
 */
export function formatCompoundWordPinyin(pinyinStr: string, isCompound: boolean = true): string {
  if (!pinyinStr) return "";
  const trimmed = pinyinStr.trim();
  if (!isCompound) return trimmed;
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return trimmed;

  let result = parts[0];
  for (let i = 1; i < parts.length; i++) {
    const next = parts[i];
    // In Hanyu Pinyin orthography, an apostrophe separates syllables when a syllable beginning with a, o, or e
    // follows another syllable (e.g. xī + ān = xī'ān, tiān + ān + mén = tiān'ānmén)
    const startsWithVowel = /^[aāáǎàoōóǒòeēéěè]/i.test(next);
    if (startsWithVowel && !result.endsWith("'")) {
      result += "'" + next;
    } else {
      result += next;
    }
  }
  return result;
}

/**
 * Formats a full sentence's Pinyin adhering to Compound Dictionary rules:
 * - Multi-character compound words (from active custom compound entries, saved vocabulary,
 *   and segmented dictionary compounds) have their Pinyin syllables joined together as compound units.
 * - Words are separated by single spaces.
 * - Standard punctuation marks attach cleanly to preceding words without extraneous spaces.
 */
export function formatSentencePinyinWithCompoundRules(
  sentence: { text?: string; pinyin?: string; words?: WordItem[] },
  customCompounds?: CustomCompoundEntry[],
  savedWords?: SavedWord[]
): string {
  if (!sentence) return "";
  const rawText = (sentence.text || "").trim();
  if (!rawText) return "";

  // Segment words using segmentation engine (incorporates compound dictionary rules)
  const words: WordItem[] =
    sentence.words && sentence.words.length > 0
      ? sentence.words
      : segmentMandarinText(rawText);

  const activeCompoundEntries = customCompounds || getCustomCompoundEntries();
  const compoundMap = new Map<string, CustomCompoundEntry>();
  activeCompoundEntries.forEach((c) => {
    if (c.isActive !== false && c.enabled !== false && c.isEnabled !== false) {
      const w = (c.word || (c as any).char || "").trim();
      if (w) compoundMap.set(w, c);
    }
  });

  const vocabMap = new Map<string, SavedWord>();
  if (Array.isArray(savedWords)) {
    savedWords.forEach((sw) => {
      if (sw.enabled !== false && sw.isEnabled !== false && (sw as any).isActive !== false) {
        const w = (sw.word || (sw as any).char || (sw as any).hanzi || "").trim();
        if (w) vocabMap.set(w, sw);
      }
    });
  }

  const punctuationMap: Record<string, string> = {
    "，": ",",
    "。": ".",
    "！": "!",
    "？": "?",
    "；": ";",
    "：": ":",
    "、": ",",
    "“": '"',
    "”": '"',
    "‘": "'",
    "’": "'",
    "（": "(",
    "）": ")",
    "《": "<",
    "》": ">",
    "【": "[",
    "】": "]",
    "……": "...",
    "—": "-",
    "——": "--",
    "～": "~",
    "·": "·",
  };

  const tokens: string[] = [];

  for (let i = 0; i < words.length; i++) {
    const item = words[i];
    const char = (item.char || "").trim();
    if (!char) continue;

    if (!containsChinese(char)) {
      const mapped = punctuationMap[char] || char;
      tokens.push(mapped);
      continue;
    }

    const customEntry = compoundMap.get(char);
    const vocabEntry = vocabMap.get(char);

    const isCompound =
      char.length >= 2 ||
      Boolean(item.isCustomCompound) ||
      Boolean(customEntry) ||
      Boolean(vocabEntry) ||
      isCustomCompoundWord(char) ||
      Boolean(getCustomCompoundEntryByWord(char));

    let rawPinyin = "";
    if (customEntry?.pinyin?.trim()) {
      rawPinyin = customEntry.pinyin.trim();
    } else if (vocabEntry?.pinyin?.trim()) {
      rawPinyin = vocabEntry.pinyin.trim();
    } else if (item.pinyin?.trim()) {
      rawPinyin = item.pinyin.trim();
    } else if (item.charDetails && item.charDetails.length > 0) {
      rawPinyin = item.charDetails.map((cd) => cd.pinyin).filter(Boolean).join(" ");
    } else {
      rawPinyin = convertToPinyin(char);
    }

    const formatted = formatCompoundWordPinyin(rawPinyin, isCompound);
    tokens.push(formatted);
  }

  // Combine tokens into a readable sentence Pinyin string:
  let combined = "";
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!tok) continue;

    const isClosingPunct = /^[.,!?;:)"'\]>~·\-]+$/.test(tok);
    const isOpeningPunct = /^[(["'<]+$/.test(tok);

    if (combined === "") {
      combined = tok;
    } else if (isClosingPunct) {
      combined += tok;
    } else if (isOpeningPunct) {
      combined += (combined.endsWith(" ") ? "" : " ") + tok;
    } else {
      if (
        combined.endsWith(" ") ||
        combined.endsWith("(") ||
        combined.endsWith("[") ||
        combined.endsWith('"') ||
        combined.endsWith("'") ||
        combined.endsWith("<")
      ) {
        combined += tok;
      } else {
        combined += " " + tok;
      }
    }
  }

  return combined.trim();
}


