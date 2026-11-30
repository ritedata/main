/**
 * Global Rule-Based Dictionary Overrides ("RuleBased")
 * 
 * Provides a centralized, custom rule-mapping utility that forces the application
 * to globally override standard Pinyin pronunciations and English translations for specific
 * Hanzi words across all screens, quiz modes, audio synchronization, and data import pipelines.
 */

import { WordItem, Sentence, CharDetail } from "../types";

export interface RuleBasedOverride {
  id: string;
  hanzi: string;
  pinyin?: string;
  english?: string;
  translation?: string; // Backward compatibility / alias for english
  enabled?: boolean;
  excludeFromQuiz?: boolean; // Single-character opt-in: excludes character from word quizzes/distractors only as a standalone 1-char token
  category?: string;
  notes?: string;
  createdAt?: number;
  updatedAt?: number;
}

export const RULE_BASED_STORAGE_KEY = "mandarin_rule_based_overrides";
export const RULE_BASED_UPDATED_EVENT = "mandarin_rule_based_overrides_updated";

/**
 * Returns true if the trimmed Hanzi string contains strictly 1 Unicode character.
 * Rule-based word quiz exclusions are strictly limited to single-character override entries.
 */
export function isSingleCharacterHanzi(hanzi: string | undefined | null): boolean {
  const clean = (hanzi || "").trim();
  return clean.length > 0 && Array.from(clean).length === 1;
}

// In-memory cache for ultra-fast O(1) synchronous lookups
const ruleEntriesMap = new Map<string, RuleBasedOverride>();
const pinyinRuleMap = new Map<string, string>();
const englishRuleMap = new Map<string, string>();
let isInitialized = false;

// Determine tone number (1-5) from pinyin syllable
function extractToneNumber(pinyinSyllable: string): number {
  if (!pinyinSyllable) return 5;
  if (/[āēīōūǖĀĒĪŌŪǕ]/.test(pinyinSyllable)) return 1;
  if (/[áéíóúǘÁÉÍÓÚǗ]/.test(pinyinSyllable)) return 2;
  if (/[ǎěǐǒǔǚǍĚǏǑǓǙ]/.test(pinyinSyllable)) return 3;
  if (/[àèìòùǜÀÈÌÒÙǛ]/.test(pinyinSyllable)) return 4;
  const numMatch = pinyinSyllable.match(/[1-5]/);
  if (numMatch) return parseInt(numMatch[0], 10);
  return 5;
}

/**
 * Re-indexes in-memory lookup caches from the entries map
 */
function refreshLookupMaps(): void {
  pinyinRuleMap.clear();
  englishRuleMap.clear();

  for (const rule of ruleEntriesMap.values()) {
    if (!rule || rule.enabled === false) continue;
    const cleanHanzi = (rule.hanzi || "").trim();
    if (!cleanHanzi) continue;

    if (rule.pinyin && rule.pinyin.trim()) {
      pinyinRuleMap.set(cleanHanzi, rule.pinyin.trim());
    }

    const effectiveEnglish = (rule.english || rule.translation || "").trim();
    if (effectiveEnglish) {
      englishRuleMap.set(cleanHanzi, effectiveEnglish);
    }
  }
}

/**
 * Loads rules from primary persistent storage (localStorage)
 */
export function initRuleBasedOverrides(): void {
  if (isInitialized) return;
  isInitialized = true;

  if (typeof window === "undefined" || !window.localStorage) return;

  try {
    const raw = localStorage.getItem(RULE_BASED_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      ruleEntriesMap.clear();
      for (const item of parsed) {
        if (item && item.hanzi) {
          const clean = item.hanzi.trim();
          if (clean) {
            const isSingleChar = isSingleCharacterHanzi(clean);
            const isQuizExcluded =
              isSingleChar &&
              Boolean(
                item.excludeFromQuiz === true ||
                item.excludeFromQuiz === "true" ||
                item.exclude_from_quiz === true ||
                item.exclude_from_quiz === "true"
              );
            const rule: RuleBasedOverride = {
              id: item.id || `rule-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              hanzi: clean,
              pinyin: item.pinyin?.trim() || undefined,
              english: (item.english || item.translation)?.trim() || undefined,
              translation: (item.english || item.translation)?.trim() || undefined,
              enabled: item.enabled !== false,
              excludeFromQuiz: isQuizExcluded,
              category: item.category?.trim() || undefined,
              notes: item.notes?.trim() || undefined,
              createdAt: typeof item.createdAt === "number" ? item.createdAt : Date.now(),
              updatedAt: typeof item.updatedAt === "number" ? item.updatedAt : undefined,
            };
            ruleEntriesMap.set(clean, rule);
          }
        }
      }
      refreshLookupMaps();
    }
  } catch (err) {
    console.warn("Failed to load rule-based dictionary overrides from storage:", err);
  }
}

/**
 * Forces a fresh reload of Rule-Based Dictionary Overrides from localStorage
 * (useful after rollback or storage restore).
 */
export function reloadRuleBasedOverridesFromStorage(): void {
  isInitialized = false;
  ruleEntriesMap.clear();
  pinyinRuleMap.clear();
  englishRuleMap.clear();
  initRuleBasedOverrides();
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(RULE_BASED_UPDATED_EVENT, {
        detail: {
          count: ruleEntriesMap.size,
          activeCount: pinyinRuleMap.size + englishRuleMap.size,
          rules: Array.from(ruleEntriesMap.values()),
        },
      })
    );
  }
}

// Auto-initialize on module load if in browser
if (typeof window !== "undefined") {
  initRuleBasedOverrides();
}

/**
 * Persists current in-memory rules to localStorage and notifies listeners
 */
function persistRules(): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    const arr = Array.from(ruleEntriesMap.values());
    localStorage.setItem(RULE_BASED_STORAGE_KEY, JSON.stringify(arr));
    refreshLookupMaps();

    window.dispatchEvent(
      new CustomEvent(RULE_BASED_UPDATED_EVENT, {
        detail: {
          count: arr.length,
          activeCount: pinyinRuleMap.size + englishRuleMap.size,
          rules: arr,
        },
      })
    );
  } catch (err) {
    console.error("Failed to persist rule-based dictionary overrides:", err);
  }
}

/**
 * Retrieve all registered rule-based overrides
 */
export function getRuleBasedOverrides(): RuleBasedOverride[] {
  initRuleBasedOverrides();
  return Array.from(ruleEntriesMap.values()).sort((a, b) =>
    a.hanzi.localeCompare(b.hanzi, "zh-CN")
  );
}

/**
 * Retrieve active custom Pinyin override for a Hanzi word
 */
export function getRuleBasedPinyin(hanzi: string): string | null {
  if (!hanzi) return null;
  initRuleBasedOverrides();
  const clean = hanzi.trim();
  return pinyinRuleMap.get(clean) || null;
}

/**
 * Retrieve active custom English translation override for a Hanzi word
 */
export function getRuleBasedEnglish(hanzi: string): string | null {
  if (!hanzi) return null;
  initRuleBasedOverrides();
  const clean = hanzi.trim();
  return englishRuleMap.get(clean) || null;
}

/**
 * Check if a Hanzi word has any active override rule (pinyin or english)
 */
export function hasRuleBasedOverride(hanzi: string): boolean {
  if (!hanzi) return false;
  initRuleBasedOverrides();
  const clean = hanzi.trim();
  return pinyinRuleMap.has(clean) || englishRuleMap.has(clean);
}

/**
 * Get full rule entry by Hanzi
 */
export function getRuleBasedOverride(hanzi: string): RuleBasedOverride | null {
  if (!hanzi) return null;
  initRuleBasedOverrides();
  return ruleEntriesMap.get(hanzi.trim()) || null;
}

/**
 * Get map of all active pinyin overrides
 */
export function getAllRuleBasedPinyinOverrides(): Record<string, string> {
  initRuleBasedOverrides();
  const res: Record<string, string> = {};
  pinyinRuleMap.forEach((val, key) => {
    res[key] = val;
  });
  return res;
}

/**
 * Get map of all active english translation overrides
 */
export function getAllRuleBasedEnglishOverrides(): Record<string, string> {
  initRuleBasedOverrides();
  const res: Record<string, string> = {};
  englishRuleMap.forEach((val, key) => {
    res[key] = val;
  });
  return res;
}

/**
 * Save or update a rule-based override entry
 */
export function saveRuleBasedOverride(
  rule: Omit<RuleBasedOverride, "id"> & { id?: string }
): RuleBasedOverride {
  initRuleBasedOverrides();
  const cleanHanzi = (rule.hanzi || "").trim();
  if (!cleanHanzi) {
    throw new Error("Hanzi character or word is required for rule override.");
  }

  // If editing an existing rule ID whose Hanzi changed, remove the old key
  if (rule.id) {
    for (const [k, existingById] of ruleEntriesMap.entries()) {
      if (existingById.id === rule.id && k !== cleanHanzi) {
        ruleEntriesMap.delete(k);
        break;
      }
    }
  }

  const existing = ruleEntriesMap.get(cleanHanzi);
  const now = Date.now();
  const id = rule.id || existing?.id || `rule-${now}-${Math.random().toString(36).slice(2, 7)}`;

  const cleanEnglish = (rule.english || rule.translation)?.trim() || undefined;
  const isSingleChar = isSingleCharacterHanzi(cleanHanzi);
  const resolvedExcludeFromQuiz = isSingleChar
    ? rule.excludeFromQuiz !== undefined
      ? Boolean(rule.excludeFromQuiz)
      : Boolean(existing?.excludeFromQuiz)
    : false;

  const entry: RuleBasedOverride = {
    id,
    hanzi: cleanHanzi,
    pinyin: rule.pinyin?.trim() || undefined,
    english: cleanEnglish,
    translation: cleanEnglish,
    enabled: rule.enabled !== undefined ? Boolean(rule.enabled) : existing ? existing.enabled !== false : true,
    excludeFromQuiz: resolvedExcludeFromQuiz,
    category: rule.category?.trim() || existing?.category || undefined,
    notes: rule.notes?.trim() || existing?.notes || undefined,
    createdAt: existing ? existing.createdAt : now,
    updatedAt: now,
  };

  ruleEntriesMap.set(cleanHanzi, entry);
  persistRules();
  return entry;
}

/**
 * Toggle an override rule's enabled status
 */
export function toggleRuleBasedOverride(idOrHanzi: string): boolean {
  initRuleBasedOverrides();
  for (const [, rule] of ruleEntriesMap.entries()) {
    if (rule.id === idOrHanzi || rule.hanzi === idOrHanzi) {
      rule.enabled = rule.enabled === false;
      rule.updatedAt = Date.now();
      persistRules();
      return true;
    }
  }
  return false;
}

/**
 * Toggle 'Exclude from Word Quiz' flag for a single-character Rule-Based override entry.
 * Multi-character rule entries cannot be flagged and return null.
 */
export function toggleRuleBasedExcludeFromQuiz(idOrHanzi: string): RuleBasedOverride | null {
  initRuleBasedOverrides();
  for (const [, rule] of ruleEntriesMap.entries()) {
    if (rule.id === idOrHanzi || rule.hanzi === idOrHanzi) {
      if (!isSingleCharacterHanzi(rule.hanzi)) {
        return null;
      }
      rule.excludeFromQuiz = !Boolean(rule.excludeFromQuiz);
      rule.updatedAt = Date.now();
      persistRules();
      return { ...rule };
    }
  }
  return null;
}

/**
 * Returns a Set of single-character Hanzi strings that are active (enabled !== false)
 * and flagged with excludeFromQuiz === true in Rule-Based Dictionary Overrides.
 */
export function getQuizExcludedSingleCharRuleOverridesSet(
  rules?: RuleBasedOverride[]
): Set<string> {
  if (!rules) {
    initRuleBasedOverrides();
  }
  const source: Iterable<RuleBasedOverride> = Array.isArray(rules)
    ? rules
    : ruleEntriesMap.values();
  const excluded = new Set<string>();
  for (const rule of source) {
    if (!rule || rule.enabled === false) continue;
    const clean = (rule.hanzi || "").trim();
    if (!isSingleCharacterHanzi(clean)) continue;
    const isExcluded = Boolean(
      rule.excludeFromQuiz === true ||
      (rule as any).excludeFromQuiz === "true" ||
      (rule as any).exclude_from_quiz === true ||
      (rule as any).exclude_from_quiz === "true"
    );
    if (isExcluded) {
      excluded.add(clean);
    }
  }
  return excluded;
}

/**
 * Delete a rule-based override entry
 */
export function deleteRuleBasedOverride(idOrHanzi: string): boolean {
  initRuleBasedOverrides();
  let foundKey: string | null = null;
  for (const [key, rule] of ruleEntriesMap.entries()) {
    if (rule.id === idOrHanzi || rule.hanzi === idOrHanzi) {
      foundKey = key;
      break;
    }
  }
  if (foundKey) {
    ruleEntriesMap.delete(foundKey);
    persistRules();
    return true;
  }
  return false;
}

/**
 * Clear all rule-based override entries
 */
export function clearRuleBasedOverrides(): void {
  ruleEntriesMap.clear();
  pinyinRuleMap.clear();
  englishRuleMap.clear();
  persistRules();
}

/**
 * Parse any format of RuleBased file content:
 * - JSON:
 *    - Array of RuleBasedOverride
 *    - Object mapping Hanzi -> { pinyin, english }
 *    - Object mapping Hanzi -> "pinyin / english"
 *    - Wrapped { rules: [...] } or { overrides: [...] }
 * - CSV / TSV / Delimited:
 *    - Hanzi, Pinyin, English
 *    - Hanzi \t Pinyin \t English
 *    - Hanzi -> Pinyin / English
 */
export function parseRuleBasedFileContent(
  content: string,
  fileName: string = "RuleBased"
): RuleBasedOverride[] {
  if (!content || !content.trim()) return [];

  const trimmed = content.trim();
  const rules: RuleBasedOverride[] = [];

  // 1. Attempt JSON parsing
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);

      // 1a. Array of rule objects
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (!item) continue;
          if (typeof item === "string") {
            const h = item.trim();
            if (h) rules.push({ id: `r-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, hanzi: h, enabled: true });
          } else if (typeof item === "object") {
            const h = (item.hanzi || item.word || item.char || item.text || item.chinese || "").trim();
            if (h) {
              const p = (item.pinyin || item.py || "").trim() || undefined;
              const e = (item.english || item.translation || item.definition || item.meaning || "").trim() || undefined;
              const isSingleChar = isSingleCharacterHanzi(h);
              const isQuizExcluded =
                isSingleChar &&
                Boolean(
                  item.excludeFromQuiz === true ||
                  item.excludeFromQuiz === "true" ||
                  item.exclude_from_quiz === true ||
                  item.exclude_from_quiz === "true"
                );
              rules.push({
                id: item.id || `r-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                hanzi: h,
                pinyin: p,
                english: e,
                translation: e,
                enabled: item.enabled !== false,
                excludeFromQuiz: isQuizExcluded,
                notes: item.notes?.trim() || undefined,
                category: item.category?.trim() || undefined,
              });
            }
          }
        }
        if (rules.length > 0) return rules;
      }

      // 1b. Object with wrapped array { rules: [...] } or { overrides: [...] }
      if (parsed && typeof parsed === "object") {
        const potentialList = parsed.rules || parsed.overrides || parsed.items || parsed.mappings;
        if (Array.isArray(potentialList)) {
          return parseRuleBasedFileContent(JSON.stringify(potentialList), fileName);
        }

        // 1c. Paired sections { pinyinOverrides: Record<string, string>, englishOverrides: Record<string, string> }
        if (parsed.pinyinOverrides || parsed.englishOverrides) {
          const map = new Map<string, Partial<RuleBasedOverride>>();
          if (parsed.pinyinOverrides && typeof parsed.pinyinOverrides === "object") {
            for (const [h, py] of Object.entries(parsed.pinyinOverrides)) {
              const k = (h || "").trim();
              if (k) {
                map.set(k, { hanzi: k, pinyin: String(py || "").trim() });
              }
            }
          }
          if (parsed.englishOverrides && typeof parsed.englishOverrides === "object") {
            for (const [h, en] of Object.entries(parsed.englishOverrides)) {
              const k = (h || "").trim();
              if (k) {
                const existing = map.get(k) || { hanzi: k };
                existing.english = String(en || "").trim();
                existing.translation = existing.english;
                map.set(k, existing);
              }
            }
          }
          for (const item of map.values()) {
            if (item.hanzi) {
              rules.push({
                id: `r-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                hanzi: item.hanzi,
                pinyin: item.pinyin,
                english: item.english,
                translation: item.english,
                enabled: true,
              });
            }
          }
          if (rules.length > 0) return rules;
        }

        // 1d. Dictionary key-value map: { "银行": { pinyin: "yín háng", english: "bank" } } or { "银行": "yín háng | bank" }
        for (const [key, val] of Object.entries(parsed)) {
          const cleanKey = (key || "").trim();
          if (!cleanKey) continue;

          if (typeof val === "object" && val !== null) {
            const item: any = val;
            const p = (item.pinyin || item.py || "").trim() || undefined;
            const e = (item.english || item.translation || item.definition || item.meaning || "").trim() || undefined;
            const isSingleChar = isSingleCharacterHanzi(cleanKey);
            const isQuizExcluded =
              isSingleChar &&
              Boolean(
                item.excludeFromQuiz === true ||
                item.excludeFromQuiz === "true" ||
                item.exclude_from_quiz === true ||
                item.exclude_from_quiz === "true"
              );
            rules.push({
              id: item.id || `r-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              hanzi: cleanKey,
              pinyin: p,
              english: e,
              translation: e,
              enabled: item.enabled !== false,
              excludeFromQuiz: isQuizExcluded,
              notes: item.notes?.trim() || undefined,
            });
          } else if (typeof val === "string") {
            const rawVal = val.trim();
            // Check if string contains separator like "|" or "/" or " - " for pinyin and english
            let p: string | undefined;
            let e: string | undefined;

            if (rawVal.includes("|")) {
              const parts = rawVal.split("|").map((s) => s.trim());
              p = parts[0] || undefined;
              e = parts.slice(1).join(" | ").trim() || undefined;
            } else if (rawVal.includes(";") && !rawVal.includes("&")) {
              const parts = rawVal.split(";").map((s) => s.trim());
              p = parts[0] || undefined;
              e = parts.slice(1).join("; ").trim() || undefined;
            } else if (/[a-zA-Zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/.test(rawVal) && !/[a-zA-Z]{5,}/.test(rawVal) && !rawVal.includes(" ")) {
              // Looks like single pinyin word
              p = rawVal;
            } else {
              // Could be definition
              e = rawVal;
            }

            rules.push({
              id: `r-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              hanzi: cleanKey,
              pinyin: p,
              english: e,
              translation: e,
              enabled: true,
            });
          }
        }
        if (rules.length > 0) return rules;
      }
    } catch {
      // Continue to CSV / text parsing if JSON parse fails
    }
  }

  // 2. CSV / TSV / Delimited lines parsing
  const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));

  let isFirstLine = true;
  let hasHeader = false;
  let excludeColIdx = -1;
  let enabledColIdx = -1;

  for (const line of lines) {
    if (!line) continue;

    // Detect delimiter
    let delimiter = ",";
    if (line.includes("\t")) {
      delimiter = "\t";
    } else if (line.includes(";")) {
      delimiter = ";";
    } else if (line.includes("|")) {
      delimiter = "|";
    } else if (line.includes("->")) {
      delimiter = "->";
    }

    const rawCols = line.split(delimiter).map((c) => c.trim().replace(/^["']|["']$/g, ""));

    // Check for header line
    if (isFirstLine) {
      isFirstLine = false;
      const lower0 = rawCols[0]?.toLowerCase();
      if (lower0 === "hanzi" || lower0 === "word" || lower0 === "character" || lower0 === "chinese") {
        hasHeader = true;
        excludeColIdx = rawCols.findIndex((c) => {
          const lc = c.toLowerCase().replace(/[^a-z]/g, "");
          return lc === "excludefromquiz" || lc === "quizexcluded";
        });
        enabledColIdx = rawCols.findIndex((c) => c.toLowerCase().trim() === "enabled");
        continue;
      }
    }

    const hanzi = rawCols[0]?.trim();
    if (!hanzi) continue;

    let pinyinStr: string | undefined;
    let englishStr: string | undefined;
    const isSingleChar = isSingleCharacterHanzi(hanzi);
    let isExcludedVal = false;
    let isEnabledVal = true;

    if (hasHeader && (excludeColIdx >= 2 || enabledColIdx >= 2)) {
      pinyinStr = rawCols[1]?.trim() || undefined;
      if (excludeColIdx >= 0 && rawCols[excludeColIdx] !== undefined) {
        isExcludedVal = isSingleChar && rawCols[excludeColIdx].toLowerCase() === "true";
      }
      if (enabledColIdx >= 0 && rawCols[enabledColIdx] !== undefined) {
        isEnabledVal = rawCols[enabledColIdx].toLowerCase() !== "false";
      }
      englishStr = rawCols[2]?.trim() || undefined;
    } else if (rawCols.length >= 3) {
      pinyinStr = rawCols[1]?.trim() || undefined;
      englishStr = rawCols.slice(2).join(", ").trim() || undefined;
    } else if (rawCols.length === 2) {
      const col1 = rawCols[1]?.trim() || "";
      // If second column has tone diacritics or looks like pinyin
      if (/[a-zA-Zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]+[1-5]?/.test(col1) && col1.length < 35 && !col1.includes("the ") && !col1.includes("to ")) {
        pinyinStr = col1;
      } else {
        englishStr = col1;
      }
    }

    rules.push({
      id: `r-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      hanzi,
      pinyin: pinyinStr,
      english: englishStr,
      translation: englishStr,
      enabled: isEnabledVal,
      excludeFromQuiz: isExcludedVal,
    });
  }

  return rules;
}

/**
 * Imports an array of parsed rule overrides into active persistent storage
 */
export function importRuleBasedOverrides(
  newRules: RuleBasedOverride[],
  mode: "merge" | "replace" = "merge"
): { count: number; added: number; updated: number } {
  initRuleBasedOverrides();
  let added = 0;
  let updated = 0;

  if (mode === "replace") {
    ruleEntriesMap.clear();
  }

  const now = Date.now();

  for (const r of newRules) {
    const cleanHanzi = (r.hanzi || "").trim();
    if (!cleanHanzi) continue;

    const existing = ruleEntriesMap.get(cleanHanzi);
    const isSingleChar = isSingleCharacterHanzi(cleanHanzi);
    if (existing) {
      existing.pinyin = r.pinyin?.trim() || existing.pinyin;
      const effectiveEnglish = (r.english || r.translation)?.trim();
      if (effectiveEnglish) {
        existing.english = effectiveEnglish;
        existing.translation = effectiveEnglish;
      }
      if (r.enabled !== undefined) {
        existing.enabled = Boolean(r.enabled);
      }
      if (isSingleChar) {
        if (r.excludeFromQuiz !== undefined) {
          existing.excludeFromQuiz = Boolean(r.excludeFromQuiz);
        }
      } else {
        existing.excludeFromQuiz = false;
      }
      if (r.category?.trim()) {
        existing.category = r.category.trim();
      }
      if (r.notes?.trim()) {
        existing.notes = r.notes.trim();
      }
      existing.updatedAt = now;
      updated++;
    } else {
      const cleanEnglish = (r.english || r.translation)?.trim() || undefined;
      const entry: RuleBasedOverride = {
        id: r.id || `rule-${now}-${Math.random().toString(36).slice(2, 7)}`,
        hanzi: cleanHanzi,
        pinyin: r.pinyin?.trim() || undefined,
        english: cleanEnglish,
        translation: cleanEnglish,
        enabled: r.enabled !== false,
        excludeFromQuiz: isSingleChar && Boolean(r.excludeFromQuiz),
        category: r.category?.trim() || undefined,
        notes: r.notes?.trim() || undefined,
        createdAt: now,
        updatedAt: now,
      };
      ruleEntriesMap.set(cleanHanzi, entry);
      added++;
    }
  }

  persistRules();
  return {
    count: ruleEntriesMap.size,
    added,
    updated,
  };
}

/**
 * Merges or restores Rule-Based Dictionary Overrides & single-character word-quiz exclusions
 * during Cloud Lesson Import.
 */
export function mergeImportedRuleBasedOverrides(
  incomingRules?: RuleBasedOverride[] | null,
  excludedSingleChars?: string[] | null,
  mode: "keep" | "replace" = "keep"
): RuleBasedOverride[] {
  initRuleBasedOverrides();

  const excludedSet = new Set<string>();
  if (Array.isArray(excludedSingleChars)) {
    for (const ch of excludedSingleChars) {
      const clean = (ch || "").trim();
      if (isSingleCharacterHanzi(clean)) {
        excludedSet.add(clean);
      }
    }
  }

  const incomingList: RuleBasedOverride[] = Array.isArray(incomingRules) ? incomingRules : [];
  for (const r of incomingList) {
    if (!r || !r.hanzi) continue;
    const clean = r.hanzi.trim();
    if (isSingleCharacterHanzi(clean) && Boolean(r.excludeFromQuiz)) {
      excludedSet.add(clean);
    }
  }

  if (mode === "replace" && Array.isArray(incomingRules)) {
    ruleEntriesMap.clear();
  }

  const now = Date.now();
  let changed = mode === "replace" && Array.isArray(incomingRules);

  for (const r of incomingList) {
    if (!r || !r.hanzi) continue;
    const cleanHanzi = r.hanzi.trim();
    if (!cleanHanzi) continue;
    const isSingleChar = isSingleCharacterHanzi(cleanHanzi);
    const shouldExclude =
      isSingleChar && (Boolean(r.excludeFromQuiz) || excludedSet.has(cleanHanzi));

    const existing = ruleEntriesMap.get(cleanHanzi);
    if (existing) {
      if (mode === "replace") {
        existing.pinyin = r.pinyin?.trim() || existing.pinyin;
        const effectiveEnglish = (r.english || r.translation)?.trim();
        if (effectiveEnglish) {
          existing.english = effectiveEnglish;
          existing.translation = effectiveEnglish;
        }
        existing.enabled = r.enabled !== false;
        existing.excludeFromQuiz = shouldExclude;
        existing.notes = r.notes?.trim() || existing.notes;
        existing.updatedAt = now;
        changed = true;
      } else {
        // Keep mode: preserve user's existing rules, merge single-char quiz exclusion & fill missing fields
        if (shouldExclude && !existing.excludeFromQuiz) {
          existing.excludeFromQuiz = true;
          existing.enabled = true;
          changed = true;
        }
        if (!existing.pinyin && r.pinyin?.trim()) {
          existing.pinyin = r.pinyin.trim();
          changed = true;
        }
        const effectiveEnglish = (r.english || r.translation)?.trim();
        if (!existing.english && effectiveEnglish) {
          existing.english = effectiveEnglish;
          existing.translation = effectiveEnglish;
          changed = true;
        }
      }
    } else {
      const cleanEnglish = (r.english || r.translation)?.trim() || undefined;
      ruleEntriesMap.set(cleanHanzi, {
        id: r.id || `rule-${now}-${Math.random().toString(36).slice(2, 7)}`,
        hanzi: cleanHanzi,
        pinyin: r.pinyin?.trim() || undefined,
        english: cleanEnglish,
        translation: cleanEnglish,
        enabled: r.enabled !== false,
        excludeFromQuiz: shouldExclude,
        category: r.category?.trim() || undefined,
        notes: r.notes?.trim() || undefined,
        createdAt: typeof r.createdAt === "number" ? r.createdAt : now,
        updatedAt: now,
      });
      changed = true;
    }
  }

  for (const ch of excludedSet) {
    const existing = ruleEntriesMap.get(ch);
    if (existing) {
      if (!existing.excludeFromQuiz) {
        existing.excludeFromQuiz = true;
        existing.enabled = true;
        existing.updatedAt = now;
        changed = true;
      }
    } else {
      ruleEntriesMap.set(ch, {
        id: `rule-${now}-${Math.random().toString(36).slice(2, 7)}`,
        hanzi: ch,
        enabled: true,
        excludeFromQuiz: true,
        createdAt: now,
        updatedAt: now,
      });
      changed = true;
    }
  }

  if (changed) {
    persistRules();
  }

  return getRuleBasedOverrides();
}

/**
 * Export active rules to formatted JSON string
 */
export function exportRuleBasedJson(): string {
  const rules = getRuleBasedOverrides();
  const exportPayload = {
    schema: "RuleBased-Dictionary-Overrides-v1",
    version: "1.0",
    exportedAt: new Date().toISOString(),
    totalRules: rules.length,
    rules: rules.map((r) => ({
      hanzi: r.hanzi,
      pinyin: r.pinyin,
      english: r.english,
      enabled: r.enabled !== false,
      excludeFromQuiz: isSingleCharacterHanzi(r.hanzi) ? Boolean(r.excludeFromQuiz) : undefined,
      category: r.category,
      notes: r.notes,
    })),
  };
  return JSON.stringify(exportPayload, null, 2);
}

/**
 * Export active rules to CSV string
 */
export function exportRuleBasedCsv(): string {
  const rules = getRuleBasedOverrides();
  const rows = ["Hanzi,Pinyin,English,Category,Notes,Enabled,ExcludeFromQuiz"];
  for (const r of rules) {
    const h = `"${(r.hanzi || "").replace(/"/g, '""')}"`;
    const p = `"${(r.pinyin || "").replace(/"/g, '""')}"`;
    const e = `"${(r.english || r.translation || "").replace(/"/g, '""')}"`;
    const c = `"${(r.category || "").replace(/"/g, '""')}"`;
    const n = `"${(r.notes || "").replace(/"/g, '""')}"`;
    const en = r.enabled !== false ? "true" : "false";
    const ex = isSingleCharacterHanzi(r.hanzi) && r.excludeFromQuiz ? "true" : "false";
    rows.push(`${h},${p},${e},${c},${n},${en},${ex}`);
  }
  return rows.join("\n");
}

/**
 * Applies active rule-based overrides (pinyin & english) to a single WordItem
 */
export function applyRuleBasedOverridesToWord(word: WordItem): WordItem {
  if (!word || !word.char) return word;

  const hanzi = word.char.trim();
  const customPinyin = getRuleBasedPinyin(hanzi);
  const customEnglish = getRuleBasedEnglish(hanzi);

  if (!customPinyin && !customEnglish) {
    return word;
  }

  let updatedPinyin = word.pinyin;
  let updatedTone = word.toneNumber;
  let updatedCharDetails = word.charDetails;

  if (customPinyin) {
    updatedPinyin = customPinyin;
    const syllables = customPinyin.split(/\s+/).filter(Boolean);
    const chars = Array.from(word.char);

    if (syllables.length === chars.length) {
      updatedCharDetails = chars.map((c, i) => {
        const syl = syllables[i] || "";
        return {
          char: c,
          pinyin: syl,
          toneNumber: extractToneNumber(syl),
        };
      });
      updatedTone = updatedCharDetails[0]?.toneNumber || extractToneNumber(customPinyin);
    } else {
      updatedTone = extractToneNumber(customPinyin);
    }
  }

  return {
    ...word,
    pinyin: updatedPinyin,
    toneNumber: updatedTone,
    meaning: customEnglish || word.meaning,
    charDetails: updatedCharDetails,
  };
}

/**
 * Applies active rule-based overrides across an array of WordItem tokens
 */
export function applyRuleBasedOverridesToWords(words: WordItem[]): WordItem[] {
  if (!Array.isArray(words) || words.length === 0) return [];
  return words.map((w) => applyRuleBasedOverridesToWord(w));
}

/**
 * Applies active rule-based overrides across a full Sentence object
 */
export function applyRuleBasedOverridesToSentence(sentence: Sentence): Sentence {
  if (!sentence) return sentence;

  const updatedWords = sentence.words ? applyRuleBasedOverridesToWords(sentence.words) : undefined;
  
  // Also check if the whole sentence text or individual compound phrases have an explicit override
  let sentencePinyin = sentence.pinyin;
  let sentenceTranslation = sentence.translation || sentence.englishTranslation;

  const wholeSentencePinyin = getRuleBasedPinyin(sentence.text);
  if (wholeSentencePinyin) {
    sentencePinyin = wholeSentencePinyin;
  }

  const wholeSentenceEnglish = getRuleBasedEnglish(sentence.text);
  if (wholeSentenceEnglish) {
    sentenceTranslation = wholeSentenceEnglish;
  }

  return {
    ...sentence,
    pinyin: sentencePinyin,
    translation: sentenceTranslation,
    englishTranslation: sentenceTranslation,
    words: updatedWords || sentence.words,
  };
}

/**
 * Applies active rule-based overrides across all sentences in a document
 */
export function applyRuleBasedOverridesToSentences(sentences: Sentence[]): Sentence[] {
  if (!Array.isArray(sentences) || sentences.length === 0) return [];
  return sentences.map((s) => applyRuleBasedOverridesToSentence(s));
}
