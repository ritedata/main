import { CustomCompoundEntry } from "../types";
import { convertToPinyin } from "./pinyinUtils";

export const COMPOUND_DICT_QUIZ_LEDGER_KEY = "mandarin_compound_dict_quiz_ledger_v1";
export const COMPOUND_DICT_QUIZ_CARDS_PREF_KEY = "mandarin_compound_dict_quiz_cards_pref_v1";
export const COMPOUND_DICT_QUIZ_UPDATED_EVENT = "mandarin_compound_dict_quiz_updated";

export type CompoundQuizSessionSize = 10 | 20 | 30;

export interface CompoundQuizEntry {
  id: string;
  hanzi: string;
  pinyin: string;
  english: string;
  notes?: string;
}

export interface CompoundQuizSelectionInfo {
  count: number;
  lastSelectedAt: number;
}

export interface CompoundQuizWordRecord {
  word: string;
  timesTested: number;
  correctCount: number;
  incorrectCount: number;
  needsReinforcement: boolean;
  lastTestedAt: number;
  lastMissedAt?: number;
  selectionCount?: number;
  lastSelectedAt?: number;
}

export interface CompoundQuizLedger {
  version: number;
  cycleNumber: number;
  testedInCurrentCycle: string[];
  words: Record<string, CompoundQuizWordRecord>;
  lastSessionAt?: number;
}

export interface CompoundQuizEligibilityBreakdown {
  eligible: CompoundQuizEntry[];
  disabledCount: number;
  quizExcludedCount: number;
  untranslatedCount: number;
  totalUnique: number;
}

export interface CompoundQuizTrackerStats {
  totalEligible: number;
  testedInCycle: number;
  untestedInCycle: number;
  reinforcementCount: number;
  cycleNumber: number;
  totalEverTested: number;
}

export interface CompoundQuizTarget {
  id: string;
  hanzi: string;
  pinyin: string;
  english: string;
  isReinforcement: boolean;
}

export interface CompoundQuizOptionPill {
  id: string;
  hanzi: string;
  pinyin: string;
  english: string;
  isCorrect: boolean;
  targetIndex?: number;
}

export interface CompoundQuizCard {
  id: string;
  cardIndex: number;
  targets: CompoundQuizTarget[];
  options: CompoundQuizOptionPill[];
}

export interface CompoundQuizSessionPlan {
  cards: CompoundQuizCard[];
  requestedCards: number;
  actualCards: number;
  reinforcementTargetsUsed: number;
  freshTargetsUsed: number;
  seenFallbackTargetsUsed: number;
  cycleRolledOver: boolean;
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function normalizeEnglishForComparison(text: string): string {
  return (text || "")
    .toLowerCase()
    .replace(/[\s\.,;:!?'"()\[\]{}\/\\-]+/g, " ")
    .trim();
}

export function isCompoundEntryEnabled(entry: CustomCompoundEntry): boolean {
  if (entry.is_enabled !== undefined) return entry.is_enabled === true;
  if (entry.isEnabled !== undefined) return entry.isEnabled === true;
  if (entry.enabled !== undefined) return entry.enabled !== false;
  if (entry.isActive !== undefined) return entry.isActive !== false;
  return true;
}

export function getValidCompoundEnglish(entry: CustomCompoundEntry): string {
  const raw = (entry.englishTranslation || "").trim();
  if (!raw) return "";
  const lower = raw.toLowerCase();
  if (lower === "mandarin character" || lower === "mandarin word") return "";
  if (raw === (entry.word || "").trim()) return "";
  return raw;
}

export function getCompoundQuizEligibilityBreakdown(
  entries: CustomCompoundEntry[]
): CompoundQuizEligibilityBreakdown {
  const dedupedByWord = new Map<string, CustomCompoundEntry>();
  for (const entry of entries || []) {
    const word = (entry.word || "").trim();
    if (!word) continue;
    const existing = dedupedByWord.get(word);
    if (!existing) {
      dedupedByWord.set(word, entry);
      continue;
    }
    const existingEnabled = isCompoundEntryEnabled(existing);
    const currentEnabled = isCompoundEntryEnabled(entry);
    if (
      (!existingEnabled && currentEnabled) ||
      (existingEnabled === currentEnabled &&
        (entry.updatedAt || entry.createdAt || 0) >= (existing.updatedAt || existing.createdAt || 0))
    ) {
      dedupedByWord.set(word, entry);
    }
  }

  const eligible: CompoundQuizEntry[] = [];
  let disabledCount = 0;
  let quizExcludedCount = 0;
  let untranslatedCount = 0;

  dedupedByWord.forEach((entry, hanzi) => {
    if (!isCompoundEntryEnabled(entry)) {
      disabledCount += 1;
      return;
    }
    if (entry.excludeFromQuiz) {
      quizExcludedCount += 1;
      return;
    }
    const english = getValidCompoundEnglish(entry);
    if (!english) {
      untranslatedCount += 1;
      return;
    }
    const pinyin = (entry.pinyin && entry.pinyin.trim()) || convertToPinyin(hanzi) || "";
    eligible.push({
      id: entry.id,
      hanzi,
      pinyin,
      english,
      notes: entry.notes,
    });
  });

  return {
    eligible,
    disabledCount,
    quizExcludedCount,
    untranslatedCount,
    totalUnique: dedupedByWord.size,
  };
}

export function loadSavedQuizCardCountPref(): CompoundQuizSessionSize {
  try {
    const raw = localStorage.getItem(COMPOUND_DICT_QUIZ_CARDS_PREF_KEY);
    if (raw === "10" || raw === "20" || raw === "30") {
      return Number(raw) as CompoundQuizSessionSize;
    }
  } catch {}
  return 10;
}

export function saveQuizCardCountPref(size: CompoundQuizSessionSize): void {
  try {
    localStorage.setItem(COMPOUND_DICT_QUIZ_CARDS_PREF_KEY, String(size));
  } catch {}
}

export function loadCompoundQuizLedger(): CompoundQuizLedger {
  try {
    const raw = localStorage.getItem(COMPOUND_DICT_QUIZ_LEDGER_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return {
          version: 1,
          cycleNumber: typeof parsed.cycleNumber === "number" && parsed.cycleNumber >= 1 ? parsed.cycleNumber : 1,
          testedInCurrentCycle: Array.isArray(parsed.testedInCurrentCycle)
            ? parsed.testedInCurrentCycle.map((w: unknown) => String(w || "").trim()).filter(Boolean)
            : [],
          words: parsed.words && typeof parsed.words === "object" && !Array.isArray(parsed.words)
            ? (parsed.words as Record<string, CompoundQuizWordRecord>)
            : {},
          lastSessionAt: typeof parsed.lastSessionAt === "number" ? parsed.lastSessionAt : undefined,
        };
      }
    }
  } catch (err) {
    console.error("Failed to load compound dictionary quiz ledger:", err);
  }
  return {
    version: 1,
    cycleNumber: 1,
    testedInCurrentCycle: [],
    words: {},
  };
}

export function notifyCompoundQuizUpdated(): void {
  try {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(COMPOUND_DICT_QUIZ_UPDATED_EVENT));
    }
  } catch {}
}

export function saveCompoundQuizLedger(ledger: CompoundQuizLedger): void {
  try {
    localStorage.setItem(COMPOUND_DICT_QUIZ_LEDGER_KEY, JSON.stringify(ledger));
    notifyCompoundQuizUpdated();
  } catch (err) {
    console.error("Failed to save compound dictionary quiz ledger:", err);
  }
}

export function resetCompoundQuizLedger(): CompoundQuizLedger {
  const empty: CompoundQuizLedger = {
    version: 1,
    cycleNumber: 1,
    testedInCurrentCycle: [],
    words: {},
  };
  try {
    localStorage.removeItem(COMPOUND_DICT_QUIZ_LEDGER_KEY);
    notifyCompoundQuizUpdated();
  } catch (err) {
    console.error("Failed to reset compound dictionary quiz ledger:", err);
  }
  return empty;
}

export function getCompoundQuizSelectionMap(): Record<string, CompoundQuizSelectionInfo> {
  const ledger = loadCompoundQuizLedger();
  const result: Record<string, CompoundQuizSelectionInfo> = {};

  Object.entries(ledger.words || {}).forEach(([key, rec]) => {
    if (!rec) return;
    const wordKey = (rec.word || key || "").trim();
    if (!wordKey) return;
    const count = rec.selectionCount ?? rec.timesTested ?? 0;
    if (count <= 0) return;
    const lastSelectedAt = rec.lastSelectedAt ?? rec.lastTestedAt ?? 0;
    result[wordKey] = { count, lastSelectedAt };
  });

  return result;
}

export function formatCompoundQuizShortDate(timestamp?: number): string {
  if (!timestamp || typeof timestamp !== "number" || Number.isNaN(timestamp) || timestamp <= 0) {
    return "Tested";
  }
  const date = new Date(timestamp);
  const now = new Date();
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

function reconcileCycleState(
  ledger: CompoundQuizLedger,
  eligibleWords: string[]
): { ledger: CompoundQuizLedger; rolledOver: boolean } {
  const eligibleSet = new Set(eligibleWords);
  const validTested = Array.from(
    new Set(ledger.testedInCurrentCycle.filter((w) => eligibleSet.has(w)))
  );

  if (eligibleWords.length > 0 && validTested.length >= eligibleWords.length) {
    const nextLedger: CompoundQuizLedger = {
      ...ledger,
      cycleNumber: ledger.cycleNumber + 1,
      testedInCurrentCycle: [],
    };
    saveCompoundQuizLedger(nextLedger);
    return { ledger: nextLedger, rolledOver: true };
  }

  if (validTested.length !== ledger.testedInCurrentCycle.length) {
    const cleanedLedger: CompoundQuizLedger = {
      ...ledger,
      testedInCurrentCycle: validTested,
    };
    saveCompoundQuizLedger(cleanedLedger);
    return { ledger: cleanedLedger, rolledOver: false };
  }

  return { ledger, rolledOver: false };
}

export function getCompoundQuizTrackerStats(
  eligibleEntries: CompoundQuizEntry[]
): CompoundQuizTrackerStats {
  const eligibleWords = eligibleEntries.map((e) => e.hanzi);
  const rawLedger = loadCompoundQuizLedger();
  const { ledger } = reconcileCycleState(rawLedger, eligibleWords);

  const testedSet = new Set(ledger.testedInCurrentCycle);
  let untestedInCycle = 0;
  let reinforcementCount = 0;
  let totalEverTested = 0;

  for (const word of eligibleWords) {
    if (!testedSet.has(word)) {
      untestedInCycle += 1;
    }
    const rec = ledger.words[word];
    if (rec?.needsReinforcement) {
      reinforcementCount += 1;
    }
    if (rec && rec.timesTested > 0) {
      totalEverTested += 1;
    }
  }

  return {
    totalEligible: eligibleWords.length,
    testedInCycle: eligibleWords.length - untestedInCycle,
    untestedInCycle,
    reinforcementCount,
    cycleNumber: ledger.cycleNumber,
    totalEverTested,
  };
}

export function recordCompoundQuizOutcome(
  targetWords: string[],
  allCorrect: boolean,
  allEligibleWords: string[]
): CompoundQuizTrackerStats {
  const now = Date.now();
  const rawLedger = loadCompoundQuizLedger();
  const { ledger } = reconcileCycleState(rawLedger, allEligibleWords);

  const updatedWords: Record<string, CompoundQuizWordRecord> = { ...ledger.words };
  const testedSet = new Set(ledger.testedInCurrentCycle);

  for (const rawWord of targetWords) {
    const word = (rawWord || "").trim();
    if (!word) continue;

    testedSet.add(word);

    const existing = updatedWords[word] || {
      word,
      timesTested: 0,
      correctCount: 0,
      incorrectCount: 0,
      needsReinforcement: false,
      lastTestedAt: 0,
    };

    const priorSelectionCount = existing.selectionCount ?? existing.timesTested ?? 0;

    updatedWords[word] = {
      ...existing,
      word,
      timesTested: (existing.timesTested || 0) + 1,
      correctCount: allCorrect ? (existing.correctCount || 0) + 1 : existing.correctCount || 0,
      incorrectCount: !allCorrect ? (existing.incorrectCount || 0) + 1 : existing.incorrectCount || 0,
      needsReinforcement: !allCorrect,
      lastTestedAt: now,
      lastMissedAt: !allCorrect ? now : existing.lastMissedAt,
      selectionCount: priorSelectionCount + 1,
      lastSelectedAt: now,
    };
  }

  let nextLedger: CompoundQuizLedger = {
    ...ledger,
    testedInCurrentCycle: Array.from(testedSet),
    words: updatedWords,
    lastSessionAt: now,
  };

  const reconciled = reconcileCycleState(nextLedger, allEligibleWords);
  nextLedger = reconciled.ledger;
  saveCompoundQuizLedger(nextLedger);

  const eligibleSet = new Set(allEligibleWords);
  const currentTestedSet = new Set(nextLedger.testedInCurrentCycle);
  let untestedInCycle = 0;
  let reinforcementCount = 0;
  let totalEverTested = 0;

  eligibleSet.forEach((word) => {
    if (!currentTestedSet.has(word)) untestedInCycle += 1;
    const rec = nextLedger.words[word];
    if (rec?.needsReinforcement) reinforcementCount += 1;
    if (rec && rec.timesTested > 0) totalEverTested += 1;
  });

  return {
    totalEligible: eligibleSet.size,
    testedInCycle: eligibleSet.size - untestedInCycle,
    untestedInCycle,
    reinforcementCount,
    cycleNumber: nextLedger.cycleNumber,
    totalEverTested,
  };
}

function createCompoundQuizCard(
  targets: CompoundQuizEntry[],
  allEligible: CompoundQuizEntry[],
  cardIndex: number,
  reinforcementSet: Set<string>,
  sessionTargetHanziSet: Set<string>,
  usedDistractorSet: Set<string>
): CompoundQuizCard {
  const targetHanziSet = new Set(targets.map((t) => t.hanzi));
  const targetEnglishNormSet = new Set(
    targets.map((t) => normalizeEnglishForComparison(t.english)).filter(Boolean)
  );

  // Strict distractor selection: exclusively from eligible Compound Dictionary entries
  const isCleanDistractorCandidate = (entry: CompoundQuizEntry) => {
    if (targetHanziSet.has(entry.hanzi)) return false;
    const normEng = normalizeEnglishForComparison(entry.english);
    if (normEng && targetEnglishNormSet.has(normEng)) return false;
    return true;
  };

  // Tier A: Unused this session & not a target in this session
  const tierA = shuffleArray(
    allEligible.filter(
      (e) =>
        isCleanDistractorCandidate(e) &&
        !sessionTargetHanziSet.has(e.hanzi) &&
        !usedDistractorSet.has(e.hanzi)
    )
  );
  // Tier B: Unused as distractor this session (even if a target on another card)
  const tierB = shuffleArray(
    allEligible.filter(
      (e) =>
        isCleanDistractorCandidate(e) &&
        sessionTargetHanziSet.has(e.hanzi) &&
        !usedDistractorSet.has(e.hanzi)
    )
  );
  // Tier C: Recycled eligible distractors (when eligible dictionary is compact)
  const tierC = shuffleArray(
    allEligible.filter((e) => isCleanDistractorCandidate(e) && usedDistractorSet.has(e.hanzi))
  );
  // Tier D: Absolute fallback excluding current card's 3 targets
  const tierD = shuffleArray(allEligible.filter((e) => !targetHanziSet.has(e.hanzi)));

  const chosenDistractors: CompoundQuizEntry[] = [];
  for (const candidate of [...tierA, ...tierB, ...tierC, ...tierD]) {
    if (chosenDistractors.length >= 3) break;
    if (!chosenDistractors.some((d) => d.hanzi === candidate.hanzi)) {
      chosenDistractors.push(candidate);
      usedDistractorSet.add(candidate.hanzi);
    }
  }

  const correctPills: CompoundQuizOptionPill[] = targets.map((t, idx) => ({
    id: `cdq-correct-${cardIndex}-${idx}-${t.hanzi}`,
    hanzi: t.hanzi,
    pinyin: t.pinyin,
    english: t.english,
    isCorrect: true,
    targetIndex: idx,
  }));

  const distractorPills: CompoundQuizOptionPill[] = chosenDistractors.slice(0, 3).map((d, idx) => ({
    id: `cdq-distractor-${cardIndex}-${idx}-${d.hanzi}`,
    hanzi: d.hanzi,
    pinyin: d.pinyin,
    english: d.english,
    isCorrect: false,
  }));

  const options = shuffleArray([...correctPills, ...distractorPills]);

  const targetItems: CompoundQuizTarget[] = targets.map((t, idx) => ({
    id: `cdq-target-${cardIndex}-${idx}-${t.hanzi}`,
    hanzi: t.hanzi,
    pinyin: t.pinyin,
    english: t.english,
    isReinforcement: reinforcementSet.has(t.hanzi),
  }));

  return {
    id: `cdq-card-${Date.now()}-${cardIndex}-${targets.map((t) => t.hanzi).join("-")}`,
    cardIndex,
    targets: targetItems,
    options,
  };
}

export function buildCompoundQuizSession(
  eligibleEntries: CompoundQuizEntry[],
  requestedCards: CompoundQuizSessionSize | number,
  mode: "standard" | "missed_only" = "standard"
): CompoundQuizSessionPlan {
  if (eligibleEntries.length < 6) {
    return {
      cards: [],
      requestedCards,
      actualCards: 0,
      reinforcementTargetsUsed: 0,
      freshTargetsUsed: 0,
      seenFallbackTargetsUsed: 0,
      cycleRolledOver: false,
    };
  }

  const eligibleWords = eligibleEntries.map((e) => e.hanzi);
  const rawLedger = loadCompoundQuizLedger();
  const { ledger, rolledOver } = reconcileCycleState(rawLedger, eligibleWords);
  const testedSet = new Set(ledger.testedInCurrentCycle);

  // Partition into 3 priority buckets
  const reinforcementBucket: CompoundQuizEntry[] = [];
  const freshBucket: CompoundQuizEntry[] = [];
  const seenFallbackBucket: CompoundQuizEntry[] = [];

  for (const entry of eligibleEntries) {
    const rec = ledger.words[entry.hanzi];
    if (rec?.needsReinforcement) {
      reinforcementBucket.push(entry);
    } else if (!testedSet.has(entry.hanzi)) {
      freshBucket.push(entry);
    } else {
      seenFallbackBucket.push(entry);
    }
  }

  // Sort reinforcement words: oldest missed first so missed words repeat with natural spacing,
  // breaking ties by highest incorrect count.
  reinforcementBucket.sort((a, b) => {
    const recA = ledger.words[a.hanzi];
    const recB = ledger.words[b.hanzi];
    const missTimeDiff = (recA?.lastMissedAt || 0) - (recB?.lastMissedAt || 0);
    if (missTimeDiff !== 0) return missTimeDiff;
    return (recB?.incorrectCount || 0) - (recA?.incorrectCount || 0);
  });

  const shuffledFresh = shuffleArray(freshBucket);

  // Least recently tested seen words first (used only if reinforcement + fresh < needed)
  seenFallbackBucket.sort((a, b) => {
    const tA = ledger.words[a.hanzi]?.lastTestedAt || 0;
    const tB = ledger.words[b.hanzi]?.lastTestedAt || 0;
    return tA - tB;
  });

  const reinforcementSet = new Set(reinforcementBucket.map((e) => e.hanzi));

  let maxUniqueCardsPossible = Math.floor(eligibleEntries.length / 3);
  if (mode === "missed_only" && reinforcementBucket.length > 0) {
    const neededCardsForMissed = Math.ceil(reinforcementBucket.length / 3);
    maxUniqueCardsPossible = Math.min(maxUniqueCardsPossible, Math.max(1, neededCardsForMissed));
  }

  const actualCards = Math.max(0, Math.min(requestedCards, maxUniqueCardsPossible));
  const totalTargetsNeeded = actualCards * 3;

  const prioritizedPool =
    mode === "missed_only"
      ? [...reinforcementBucket, ...shuffledFresh, ...seenFallbackBucket]
      : [...reinforcementBucket, ...shuffledFresh, ...seenFallbackBucket];

  const chosenTargets = prioritizedPool.slice(0, totalTargetsNeeded);

  let reinforcementTargetsUsed = 0;
  let freshTargetsUsed = 0;
  let seenFallbackTargetsUsed = 0;

  chosenTargets.forEach((entry) => {
    if (reinforcementSet.has(entry.hanzi)) {
      reinforcementTargetsUsed += 1;
    } else if (!testedSet.has(entry.hanzi)) {
      freshTargetsUsed += 1;
    } else {
      seenFallbackTargetsUsed += 1;
    }
  });

  // Group into cards of 3 targets, avoiding duplicate normalized English definitions on the same card
  const remaining = [...chosenTargets];
  const cardGroups: CompoundQuizEntry[][] = [];

  while (remaining.length >= 3) {
    const group: CompoundQuizEntry[] = [remaining.shift()!];
    const usedEng = new Set([normalizeEnglishForComparison(group[0].english)]);

    for (let slot = 1; slot < 3; slot++) {
      let pickIdx = remaining.findIndex(
        (cand) => !usedEng.has(normalizeEnglishForComparison(cand.english))
      );
      if (pickIdx === -1) pickIdx = 0;
      const [picked] = remaining.splice(pickIdx, 1);
      group.push(picked);
      usedEng.add(normalizeEnglishForComparison(picked.english));
    }
    cardGroups.push(group);
  }

  const sessionTargetHanziSet = new Set(chosenTargets.map((t) => t.hanzi));
  const usedDistractorSet = new Set<string>();

  const cards = cardGroups.map((group, idx) =>
    createCompoundQuizCard(
      group,
      eligibleEntries,
      idx,
      reinforcementSet,
      sessionTargetHanziSet,
      usedDistractorSet
    )
  );

  return {
    cards,
    requestedCards,
    actualCards: cards.length,
    reinforcementTargetsUsed,
    freshTargetsUsed,
    seenFallbackTargetsUsed,
    cycleRolledOver: rolledOver,
  };
}
