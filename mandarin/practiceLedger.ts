/**
 * Real-Time Practice Mode State Tracking & Deduplication Ledger Engine
 *
 * Manages strict, real-time ledgers for:
 * 1. Sentences: Pending Sentences (not yet tested in scope) vs Participated Sentences (already tested)
 *    Enforces Complete Coverage, The Exhaustion Principle, and The Target Vocabulary Exception.
 *    Provides Main Screen Quiz Status indicators (Tested green icon vs Resume Later amber/orange icon, hover/tap tooltips).
 * 2. Words Mode: Pending Words vs Participated Words
 *    Enforces Unrestricted Sentence Sampling with Global Exclusions and Independent Vocabulary Tracking.
 *    Provides Main Screen green underline highlighting (in Non-Compact Mode) for words tested in Words Mode.
 */

export const SENTENCE_LEDGER_STORAGE_KEY_PREFIX = "mandarin_sentence_ledger_v2:";
export const WORDS_LEDGER_STORAGE_KEY_PREFIX = "mandarin_words_ledger_v2:";
export const PRACTICE_SESSION_STORAGE_KEY = "mandarin_saved_practice_session";
export const SENTENCE_TEST_HISTORY_STORAGE_KEY = "mandarin_sentence_test_history";
export const PRACTICE_LEDGER_UPDATED_EVENT = "mandarin_practice_ledger_updated";

export interface SentenceLedgerState {
  chapterId: string;
  participatedSentenceKeys: string[]; // Keys of sentences tested in current cycle
  participatedTargetWords: string[];  // Target vocabulary words tested in sentence quizzes in current cycle
  cycleCount: number;                 // How many full exhaustion cycles completed
  lastUpdated: number;
}

export interface WordsLedgerState {
  chapterId: string;
  participatedWords: string[];        // Words tested in current words cycle
  cycleCount: number;                 // How many full exhaustion cycles completed
  lastUpdated: number;
}

export interface SentenceTestHistoryRecord {
  sentenceKey: string;
  sentenceId?: string;
  sentenceText?: string;
  testCount: number;         // Total times this sentence has been tested
  lastTestedAt: number;      // Unix timestamp (ms) of the most recent test
  correctCount: number;     // Times answered correctly
  incorrectCount: number;   // Times answered incorrectly
  lastResult?: "correct" | "incorrect" | "revealed";
}

export type SentenceTestHistoryMap = Record<string, SentenceTestHistoryRecord>;

/**
 * Dispatches a real-time DOM custom event to notify listeners (e.g., Main Screen TextReaderView)
 * that the practice ledger or saved session state has updated or reset.
 */
export function notifyPracticeLedgerUpdated(scopeKey?: string, reset?: boolean): void {
  try {
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent(PRACTICE_LEDGER_UPDATED_EVENT, {
          detail: { scopeKey, reset: Boolean(reset), timestamp: Date.now() },
        })
      );
    }
  } catch (e) {
    console.error("Failed to dispatch practice ledger event:", e);
  }
}

/**
 * Normalizes a chapter or document ID for persistent storage scoping.
 */
export function getLedgerScopeKey(activeDocId?: string, activeDocTitle?: string): string {
  if (activeDocId && activeDocId.trim().length > 0) {
    return activeDocId.trim();
  }
  if (activeDocTitle && activeDocTitle.trim().length > 0) {
    return activeDocTitle.trim().replace(/\s+/g, "_");
  }
  return "global_default_scope";
}

/**
 * Normalizes a Hanzi text string for strict deduplication comparisons:
 * - Trims and removes ASCII, Unicode, and full-width whitespace
 * - Strips full-width Chinese and ASCII punctuation marks
 * - Converts any ASCII characters to lowercase
 */
export function normalizeHanziString(text: string): string {
  if (!text) return "";
  const cleaned = text
    .replace(/[\s\u00A0\u2000-\u200B\u202F\u3000\uFEFF]/g, "")
    .replace(
      /[，。！？、；：“”‘’（）《》〈〉【】『』「」—…·～〜·•,.!?;:"'\(\)\[\]\{\}\<\>\/\\\|`~@#\$%\^&\*_\+=\-]/g,
      ""
    )
    .toLowerCase()
    .trim();
  return cleaned;
}

/**
 * Derives a canonical unique key for a candidate sentence.
 * Uses normalized Hanzi text so that whitespace and punctuation differences
 * do not cause duplicates, falling back to sentenceId if text is unavailable.
 */
export function getSentenceUniqueKey(questionOrSent: {
  sentenceText?: string;
  text?: string;
  sentenceId?: string;
  id?: string;
}): string {
  const text = (questionOrSent.sentenceText || questionOrSent.text || "").trim();
  const normalized = normalizeHanziString(text);
  if (normalized) return normalized;
  return (questionOrSent.sentenceId || questionOrSent.id || "").trim();
}

// ============================================================================
// 1. SENTENCE STATE TRACKING LEDGER
// ============================================================================

/**
 * Loads the sentence ledger for the given chapter scope.
 */
export function loadSentenceLedger(scopeKey: string): SentenceLedgerState {
  try {
    const raw = localStorage.getItem(`${SENTENCE_LEDGER_STORAGE_KEY_PREFIX}${scopeKey}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && Array.isArray(parsed.participatedSentenceKeys)) {
        return {
          chapterId: scopeKey,
          participatedSentenceKeys: parsed.participatedSentenceKeys,
          participatedTargetWords: Array.isArray(parsed.participatedTargetWords) ? parsed.participatedTargetWords : [],
          cycleCount: typeof parsed.cycleCount === "number" ? parsed.cycleCount : 1,
          lastUpdated: typeof parsed.lastUpdated === "number" ? parsed.lastUpdated : Date.now(),
        };
      }
    }
  } catch (e) {
    console.error("Failed to load sentence ledger:", e);
  }

  return {
    chapterId: scopeKey,
    participatedSentenceKeys: [],
    participatedTargetWords: [],
    cycleCount: 1,
    lastUpdated: Date.now(),
  };
}

/**
 * Saves the sentence ledger to localStorage and notifies listeners.
 */
export function saveSentenceLedger(scopeKey: string, ledger: SentenceLedgerState): void {
  try {
    localStorage.setItem(
      `${SENTENCE_LEDGER_STORAGE_KEY_PREFIX}${scopeKey}`,
      JSON.stringify(ledger)
    );
    notifyPracticeLedgerUpdated(scopeKey);
  } catch (e) {
    console.error("Failed to save sentence ledger:", e);
  }
}

/**
 * Reconciles the sentence ledger against the current list of eligible, non-muted sentences.
 * Divides into two distinct buckets:
 * - Pending Sentences (not yet tested in the current scope)
 * - Participated Sentences (already tested)
 *
 * If all eligible sentences have participated (Pending is empty), the Exhaustion Principle
 * triggers a cycle completion: participated resets to empty, and all eligible sentences
 * become Pending again for the next cycle.
 */
export function getSentenceLedgerBuckets(
  scopeKey: string,
  allEligibleSentenceKeys: string[]
): {
  pendingKeys: string[];
  participatedKeys: string[];
  participatedTargetWords: string[];
  cycleCount: number;
} {
  const uniqueEligible = Array.from(new Set(allEligibleSentenceKeys.filter(Boolean)));
  if (uniqueEligible.length === 0) {
    return { pendingKeys: [], participatedKeys: [], participatedTargetWords: [], cycleCount: 1 };
  }

  const state = loadSentenceLedger(scopeKey);
  const eligibleSet = new Set(uniqueEligible);

  // Keep only participated keys that are still among the eligible sentences
  let validParticipated = state.participatedSentenceKeys.filter((k) => eligibleSet.has(k));
  let participatedSet = new Set(validParticipated);
  let participatedTargets = Array.isArray(state.participatedTargetWords) ? state.participatedTargetWords : [];

  let pending = uniqueEligible.filter((k) => !participatedSet.has(k));

  // The Exhaustion Principle: If all eligible sentences have participated, reset the cycle!
  if (pending.length === 0 && validParticipated.length > 0) {
    const nextCycle = state.cycleCount + 1;
    validParticipated = [];
    participatedSet = new Set();
    participatedTargets = [];
    pending = [...uniqueEligible];

    saveSentenceLedger(scopeKey, {
      chapterId: scopeKey,
      participatedSentenceKeys: [],
      participatedTargetWords: [],
      cycleCount: nextCycle,
      lastUpdated: Date.now(),
    });

    return {
      pendingKeys: pending,
      participatedKeys: validParticipated,
      participatedTargetWords: participatedTargets,
      cycleCount: nextCycle,
    };
  }

  return {
    pendingKeys: pending,
    participatedKeys: validParticipated,
    participatedTargetWords: participatedTargets,
    cycleCount: state.cycleCount,
  };
}

/**
 * Records a sentence as participated in real-time.
 * Moves the sentence from Pending to Participated.
 * Optionally records a tested target vocabulary word to support The Target Vocabulary Exception.
 */
export function recordSentenceParticipatedInLedger(
  scopeKey: string,
  sentenceKey: string,
  allEligibleSentenceKeys: string[],
  testedTargetWord?: string
): {
  pendingKeys: string[];
  participatedKeys: string[];
  participatedTargetWords: string[];
  cycleCount: number;
} {
  if (!sentenceKey) {
    return getSentenceLedgerBuckets(scopeKey, allEligibleSentenceKeys);
  }

  const current = getSentenceLedgerBuckets(scopeKey, allEligibleSentenceKeys);
  const participatedSet = new Set(current.participatedKeys);
  const targetWordsSet = new Set(current.participatedTargetWords);

  let updated = false;

  if (!participatedSet.has(sentenceKey)) {
    participatedSet.add(sentenceKey);
    updated = true;
  }

  const cleanTarget = (testedTargetWord || "").trim();
  if (cleanTarget && !targetWordsSet.has(cleanTarget)) {
    targetWordsSet.add(cleanTarget);
    updated = true;
  }

  if (updated) {
    const updatedParticipated = Array.from(participatedSet);
    const updatedTargets = Array.from(targetWordsSet);
    const updatedPending = allEligibleSentenceKeys.filter((k) => !participatedSet.has(k));

    saveSentenceLedger(scopeKey, {
      chapterId: scopeKey,
      participatedSentenceKeys: updatedParticipated,
      participatedTargetWords: updatedTargets,
      cycleCount: current.cycleCount,
      lastUpdated: Date.now(),
    });

    return {
      pendingKeys: updatedPending,
      participatedKeys: updatedParticipated,
      participatedTargetWords: updatedTargets,
      cycleCount: current.cycleCount,
    };
  }

  return current;
}

/**
 * Evaluates whether a candidate sentence or question is eligible to re-enter
 * the active pool under The Target Vocabulary Exception:
 * A previously used sentence can re-enter the active pool early ONLY if it
 * contains a specific target vocabulary word that has not yet been tested in the session.
 */
export function isEligibleForTargetVocabException(
  sentenceKey: string,
  targetWord: string | undefined,
  isTargetWordActiveVocab: boolean,
  participatedSentenceKeysSet: Set<string>,
  participatedTargetWordsSet: Set<string>
): boolean {
  if (!participatedSentenceKeysSet.has(sentenceKey)) {
    // Not previously participated; already eligible as Pending
    return false;
  }
  if (!isTargetWordActiveVocab || !targetWord) {
    return false;
  }
  const cleanWord = targetWord.trim();
  if (!cleanWord) return false;
  return !participatedTargetWordsSet.has(cleanWord);
}

/**
 * Resets the sentence ledger for the chapter scope and notifies listeners.
 */
export function resetSentenceLedgerForScope(scopeKey: string): void {
  try {
    localStorage.removeItem(`${SENTENCE_LEDGER_STORAGE_KEY_PREFIX}${scopeKey}`);
    notifyPracticeLedgerUpdated(scopeKey, true);
  } catch (e) {
    console.error("Failed to reset sentence ledger:", e);
  }
}

// ============================================================================
// 2. WORDS MODE STATE TRACKING LEDGER
// ============================================================================

/**
 * Loads the words ledger for the given chapter scope.
 */
export function loadWordsLedger(scopeKey: string): WordsLedgerState {
  try {
    const raw = localStorage.getItem(`${WORDS_LEDGER_STORAGE_KEY_PREFIX}${scopeKey}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && Array.isArray(parsed.participatedWords)) {
        return {
          chapterId: scopeKey,
          participatedWords: parsed.participatedWords,
          cycleCount: typeof parsed.cycleCount === "number" ? parsed.cycleCount : 1,
          lastUpdated: typeof parsed.lastUpdated === "number" ? parsed.lastUpdated : Date.now(),
        };
      }
    }
  } catch (e) {
    console.error("Failed to load words ledger:", e);
  }

  return {
    chapterId: scopeKey,
    participatedWords: [],
    cycleCount: 1,
    lastUpdated: Date.now(),
  };
}

/**
 * Saves the words ledger to localStorage and notifies listeners.
 */
export function saveWordsLedger(scopeKey: string, ledger: WordsLedgerState): void {
  try {
    localStorage.setItem(
      `${WORDS_LEDGER_STORAGE_KEY_PREFIX}${scopeKey}`,
      JSON.stringify(ledger)
    );
    notifyPracticeLedgerUpdated(scopeKey);
  } catch (e) {
    console.error("Failed to save words ledger:", e);
  }
}

/**
 * Reconciles the words ledger against all eligible words sampled from active, unmuted sentences.
 * Divides into:
 * - Pending Words (not yet tested in the current words cycle)
 * - Participated Words (already tested)
 *
 * When all pending words have participated, the cycle increments and resets so all eligible
 * words become Pending again.
 */
export function getWordsLedgerBuckets(
  scopeKey: string,
  allEligibleWords: string[]
): {
  pendingWords: string[];
  participatedWords: string[];
  cycleCount: number;
} {
  const uniqueEligible = Array.from(new Set(allEligibleWords.map((w) => (w || "").trim()).filter(Boolean)));
  if (uniqueEligible.length === 0) {
    return { pendingWords: [], participatedWords: [], cycleCount: 1 };
  }

  const state = loadWordsLedger(scopeKey);
  const eligibleSet = new Set(uniqueEligible);

  let validParticipated = state.participatedWords.filter((w) => eligibleSet.has(w));
  let participatedSet = new Set(validParticipated);

  let pending = uniqueEligible.filter((w) => !participatedSet.has(w));

  // Exhaustion Principle for words: cycle resets when all pending words participate
  if (pending.length === 0 && validParticipated.length > 0) {
    const nextCycle = state.cycleCount + 1;
    validParticipated = [];
    participatedSet = new Set();
    pending = [...uniqueEligible];

    saveWordsLedger(scopeKey, {
      chapterId: scopeKey,
      participatedWords: [],
      cycleCount: nextCycle,
      lastUpdated: Date.now(),
    });

    return {
      pendingWords: pending,
      participatedWords: validParticipated,
      cycleCount: nextCycle,
    };
  }

  return {
    pendingWords: pending,
    participatedWords: validParticipated,
    cycleCount: state.cycleCount,
  };
}

/**
 * Records words as participated in real-time.
 */
export function recordWordsParticipatedInLedger(
  scopeKey: string,
  words: string[],
  allEligibleWords: string[]
): {
  pendingWords: string[];
  participatedWords: string[];
  cycleCount: number;
} {
  if (!words || words.length === 0) {
    return getWordsLedgerBuckets(scopeKey, allEligibleWords);
  }

  const current = getWordsLedgerBuckets(scopeKey, allEligibleWords);
  const participatedSet = new Set(current.participatedWords);

  let hasNew = false;
  words.forEach((w) => {
    const clean = (w || "").trim();
    if (clean && !participatedSet.has(clean)) {
      participatedSet.add(clean);
      hasNew = true;
    }
  });

  if (hasNew) {
    const updatedParticipated = Array.from(participatedSet);
    const updatedPending = allEligibleWords.filter((w) => !participatedSet.has(w));

    let nextCycle = current.cycleCount;
    let finalParticipated = updatedParticipated;
    let finalPending = updatedPending;

    if (updatedPending.length === 0 && updatedParticipated.length > 0) {
      nextCycle += 1;
      finalParticipated = [];
      finalPending = Array.from(new Set(allEligibleWords));
    }

    saveWordsLedger(scopeKey, {
      chapterId: scopeKey,
      participatedWords: finalParticipated,
      cycleCount: nextCycle,
      lastUpdated: Date.now(),
    });

    return {
      pendingWords: finalPending,
      participatedWords: finalParticipated,
      cycleCount: nextCycle,
    };
  }

  return current;
}

/**
 * Resets the words ledger for the chapter scope and notifies listeners.
 */
export function resetWordsLedgerForScope(scopeKey: string): void {
  try {
    localStorage.removeItem(`${WORDS_LEDGER_STORAGE_KEY_PREFIX}${scopeKey}`);
    notifyPracticeLedgerUpdated(scopeKey, true);
  } catch (e) {
    console.error("Failed to reset words ledger:", e);
  }
}

/**
 * Clears all Word-quiz participated word ledgers across any stored scopes and notifies listeners.
 */
export function resetAllWordsLedgers(activeScopeKey?: string): void {
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(WORDS_LEDGER_STORAGE_KEY_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((key) => {
      localStorage.removeItem(key);
    });
    if (activeScopeKey) {
      localStorage.removeItem(`${WORDS_LEDGER_STORAGE_KEY_PREFIX}${activeScopeKey}`);
    }
    notifyPracticeLedgerUpdated(activeScopeKey, true);
  } catch (e) {
    console.error("Failed to reset all words ledgers:", e);
  }
}

// ============================================================================
// 3. SENTENCE TEST HISTORY & TIMESTAMPS
// ============================================================================

/**
 * Loads sentence test history records from localStorage.
 */
export function loadSentenceTestHistory(): SentenceTestHistoryMap {
  try {
    const raw = localStorage.getItem(SENTENCE_TEST_HISTORY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as SentenceTestHistoryMap;
      }
    }
  } catch (e) {
    console.error("Failed to load sentence test history:", e);
  }
  return {};
}

/**
 * Saves sentence test history records to localStorage.
 */
export function saveSentenceTestHistory(history: SentenceTestHistoryMap): void {
  try {
    localStorage.setItem(SENTENCE_TEST_HISTORY_STORAGE_KEY, JSON.stringify(history));
    notifyPracticeLedgerUpdated();
  } catch (e) {
    console.error("Failed to save sentence test history:", e);
  }
}

/**
 * Records a test occurrence for a given sentence key, updating its testCount,
 * timestamp, and success counts in persistent test history.
 */
export function recordSentenceTested(
  sentenceKey: string,
  isCorrect?: boolean,
  sentenceInfo?: { sentenceId?: string; sentenceText?: string }
): void {
  if (!sentenceKey) return;
  const history = loadSentenceTestHistory();
  const existing = history[sentenceKey] || {
    sentenceKey,
    sentenceId: sentenceInfo?.sentenceId,
    sentenceText: sentenceInfo?.sentenceText,
    testCount: 0,
    lastTestedAt: 0,
    correctCount: 0,
    incorrectCount: 0,
  };

  const nextRecord: SentenceTestHistoryRecord = {
    ...existing,
    sentenceKey,
    sentenceId: sentenceInfo?.sentenceId || existing.sentenceId,
    sentenceText: sentenceInfo?.sentenceText || existing.sentenceText,
    testCount: (existing.testCount || 0) + 1,
    lastTestedAt: Date.now(),
    correctCount: isCorrect === true ? (existing.correctCount || 0) + 1 : (existing.correctCount || 0),
    incorrectCount: isCorrect === false ? (existing.incorrectCount || 0) + 1 : (existing.incorrectCount || 0),
    lastResult: isCorrect === true ? "correct" : isCorrect === false ? "incorrect" : "revealed",
  };

  history[sentenceKey] = nextRecord;
  saveSentenceTestHistory(history);
}

/**
 * Retrieves test statistics for a sentence key.
 */
export function getSentenceTestStats(sentenceKey: string): SentenceTestHistoryRecord | undefined {
  if (!sentenceKey) return undefined;
  const history = loadSentenceTestHistory();
  return history[sentenceKey];
}

/**
 * Clears sentence test history records from localStorage.
 */
export function clearSentenceTestHistory(): void {
  try {
    localStorage.removeItem(SENTENCE_TEST_HISTORY_STORAGE_KEY);
    notifyPracticeLedgerUpdated();
  } catch (e) {
    console.error("Failed to clear sentence test history:", e);
  }
}

// ============================================================================
// 4. MAIN SCREEN QUIZ STATUS INDICATORS & RESUME LATER LOGIC
// ============================================================================

/**
 * Formats a quiz status test timestamp for display in the tooltip:
 * - If today: "Today at 19:25"
 * - If yesterday: "Yesterday at 19:25"
 * - Otherwise: "Oct 20 at 19:25"
 */
export function formatQuizStatusTimestamp(timestamp?: number): string {
  if (!timestamp || typeof timestamp !== "number" || isNaN(timestamp) || timestamp <= 0) {
    return "Tested in Practice Mode";
  }
  const date = new Date(timestamp);
  const now = new Date();

  const isToday = now.toDateString() === date.toDateString();
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const isYesterday = yesterday.toDateString() === date.toDateString();

  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  const timeStr = `${hours}:${minutes}`;

  if (isToday) {
    return `Today at ${timeStr}`;
  }
  if (isYesterday) {
    return `Yesterday at ${timeStr}`;
  }

  const month = date.toLocaleDateString("en-US", { month: "short" });
  const day = date.getDate();
  return `${month} ${day} at ${timeStr}`;
}

/**
 * Loads the active saved practice session from localStorage.
 */
export function loadSavedPracticeSession(): any {
  try {
    const raw = localStorage.getItem(PRACTICE_SESSION_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Checks whether a given sentence is currently flagged to be "Resumed Later"
 * from a paused practice session in the specified chapter scope.
 * Scope: Exclusively applies to sentences tested in Easy, Difficult, Syntax, and Full Set Mode (not Words mode).
 */
export function isSentenceFlaggedToResumeLater(
  sentence: { id?: string; text?: string },
  scopeKey: string,
  savedSession?: any
): boolean {
  try {
    const session = savedSession !== undefined ? savedSession : loadSavedPracticeSession();
    if (!session || session.isSessionComplete) return false;
    if (session.scopeKey && session.scopeKey !== scopeKey) return false;
    if (session.difficulty === "words") return false; // Exclusively applies to sentence quiz modes

    const sentKey = getSentenceUniqueKey(sentence);
    const sentId = sentence.id?.trim();

    // 1. Direct paused question at currentIndex in the saved session
    if (Array.isArray(session.queue) && typeof session.currentIndex === "number") {
      const activeQ = session.queue[session.currentIndex];
      if (activeQ) {
        const activeKey = getSentenceUniqueKey(activeQ);
        if (activeKey && activeKey === sentKey) return true;
        if (sentId && activeQ.sentenceId === sentId) return true;
      }
    }

    // 2. Explicitly flagged resume properties
    if (session.resumeSentenceKey && session.resumeSentenceKey === sentKey) return true;
    if (sentId && session.resumeSentenceId && session.resumeSentenceId === sentId) return true;

    return false;
  } catch {
    return false;
  }
}

/**
 * Computes the complete Quiz Status for a sentence card on the Main Screen:
 * - Scope: Exclusively applies to Easy, Difficult, Syntax, and Full Set modes.
 * - isTested: true if sentence has participated in a practice mode quiz session.
 * - isResumedLater: true if flagged to be Resumed Later (overrides icon color to amber/orange).
 * - tooltipText: "Flagged to Resume Later" or e.g. "Yesterday at 19:25" / "Today at 14:10".
 */
export function getSentenceQuizStatus(
  sentence: { id?: string; text?: string },
  scopeKey: string,
  participatedSentenceKeys?: string[],
  savedSession?: any
): {
  isTested: boolean;
  isResumedLater: boolean;
  tooltipText: string;
  testedAt?: number;
} {
  const sentKey = getSentenceUniqueKey(sentence);
  const sentId = sentence.id?.trim();

  // Check if sentence participated in the active session sentence ledger
  let isTested = false;
  if (participatedSentenceKeys) {
    isTested =
      participatedSentenceKeys.includes(sentKey) ||
      (Boolean(sentId) && participatedSentenceKeys.includes(sentId!));
  } else {
    const sLedger = loadSentenceLedger(scopeKey);
    isTested =
      sLedger.participatedSentenceKeys.includes(sentKey) ||
      (Boolean(sentId) && sLedger.participatedSentenceKeys.includes(sentId!));
  }

  if (!isTested) {
    return {
      isTested: false,
      isResumedLater: false,
      tooltipText: "Untested",
    };
  }

  // Check if flagged to Resume Later
  const isResumed = isSentenceFlaggedToResumeLater(sentence, scopeKey, savedSession);
  if (isResumed) {
    return {
      isTested: true,
      isResumedLater: true,
      tooltipText: "Flagged to Resume Later",
    };
  }

  // Retrieve test history timestamp
  const history = loadSentenceTestHistory();
  const testRecord = history[sentKey] || (sentId ? history[sentId] : undefined);
  const testedAt = testRecord?.lastTestedAt;
  const timestampText = formatQuizStatusTimestamp(testedAt);

  return {
    isTested: true,
    isResumedLater: false,
    tooltipText: timestampText,
    testedAt,
  };
}

// ============================================================================
// 5. WORD MODE PARTICIPATION HIGHLIGHTING
// ============================================================================

/**
 * Evaluates whether a vocabulary word or compound character token has been tested
 * in a Words Mode quiz session under the active session ledger.
 * When true, the word is highlighted with a green underline across sentences on the Main Screen in Non-Compact Mode.
 */
export function isWordTestedInWordsLedger(
  wordChar: string,
  participatedWords: string[]
): boolean {
  if (!wordChar || !participatedWords || participatedWords.length === 0) return false;
  const clean = wordChar.trim();
  if (!clean) return false;

  // Direct exact match
  if (participatedWords.includes(clean)) return true;

  // Match if a multi-character tested word contains or is contained in this token
  for (const pw of participatedWords) {
    if (!pw) continue;
    const cleanPw = pw.trim();
    if (!cleanPw) continue;
    if (clean === cleanPw) return true;
    if (cleanPw.length >= 2 && clean.includes(cleanPw)) return true;
    if (clean.length >= 2 && cleanPw.includes(clean)) return true;
  }

  return false;
}

// ============================================================================
// 6. PRACTICE MODE TRACKING LEDGER SYNC (EXPORT / IMPORT)
// ============================================================================

export const DEFAULT_TRACKER_EXPORT_FILENAME = "Tracker-Master.json";

export interface ExportedPracticeTracker {
  version: number;
  appName: string;
  format: "practice-tracking-ledger";
  exportedAt: number;
  exportedAtFormatted: string;
  scopeKey: string;
  chapterId?: string;
  chapterTitle?: string;
  difficulty?: string;
  testedSentenceIds: string[];
  testedSentenceKeys: string[];
  testedWordIds: string[];
  testedWords: string[];
  sessionTimestamps: {
    exportedAt: number;
    lastTestedAt?: number;
    lastUpdated?: number;
    savedAt?: number;
  };
  sentenceLedger: SentenceLedgerState;
  wordsLedger: WordsLedgerState;
  sentenceTestHistory?: SentenceTestHistoryMap;
  savedSession?: any;
}

/**
 * Builds a standardized tracking ledger export payload containing:
 * - testedSentenceIds & testedSentenceKeys
 * - testedWordIds & testedWords
 * - sessionTimestamps
 * - complete sentenceLedger & wordsLedger states
 * - sentenceTestHistory map (timestamps, counts, results)
 * - active savedSession progress snapshot (for cross-platform mobility)
 */
export function createPracticeTrackerExportData(
  scopeKey: string,
  options?: {
    currentSession?: any;
    activeDoc?: { id?: string; title?: string; sentences?: Array<{ id?: string; text?: string }> };
    difficulty?: string;
  }
): ExportedPracticeTracker {
  const sentenceLedger = loadSentenceLedger(scopeKey);
  const wordsLedger = loadWordsLedger(scopeKey);
  const sentenceTestHistory = loadSentenceTestHistory();
  const savedSession = options?.currentSession || loadSavedPracticeSession();

  // Find all tested sentence unique keys from active ledger
  const testedSentenceKeys = Array.from(new Set(sentenceLedger.participatedSentenceKeys || []));

  // Build tested sentence IDs list (mapping keys against activeDoc sentences and test history)
  const testedSentenceIdsSet = new Set<string>();
  testedSentenceKeys.forEach((k) => testedSentenceIdsSet.add(k));

  if (options?.activeDoc?.sentences) {
    options.activeDoc.sentences.forEach((s) => {
      if (s.id && (s.text ? testedSentenceKeys.includes(normalizeHanziString(s.text)) : false)) {
        testedSentenceIdsSet.add(s.id);
      }
    });
  }

  // Also include sentenceId from test history records
  Object.values(sentenceTestHistory).forEach((rec) => {
    if (rec.sentenceId && testedSentenceKeys.includes(rec.sentenceKey)) {
      testedSentenceIdsSet.add(rec.sentenceId);
    }
  });

  const testedSentenceIds = Array.from(testedSentenceIdsSet);

  // Tested words from Words Mode ledger and sentence quiz targets
  const testedWordsSet = new Set<string>(wordsLedger.participatedWords || []);
  if (Array.isArray(sentenceLedger.participatedTargetWords)) {
    sentenceLedger.participatedTargetWords.forEach((w) => {
      if (w) testedWordsSet.add(w.trim());
    });
  }
  const testedWordIds = Array.from(testedWordsSet);

  // Find most recent test timestamp
  let latestTestedAt: number | undefined;
  Object.values(sentenceTestHistory).forEach((rec) => {
    if (rec.lastTestedAt && (!latestTestedAt || rec.lastTestedAt > latestTestedAt)) {
      latestTestedAt = rec.lastTestedAt;
    }
  });

  const now = Date.now();
  const sessionTimestamps = {
    exportedAt: now,
    lastTestedAt: latestTestedAt || sentenceLedger.lastUpdated,
    lastUpdated: Math.max(sentenceLedger.lastUpdated || 0, wordsLedger.lastUpdated || 0),
    savedAt: savedSession?.savedAt || now,
  };

  return {
    version: 1,
    appName: "Mandarin Reader & AI Coach",
    format: "practice-tracking-ledger",
    exportedAt: now,
    exportedAtFormatted: new Date(now).toISOString(),
    scopeKey,
    chapterId: options?.activeDoc?.id || scopeKey,
    chapterTitle: options?.activeDoc?.title || "",
    difficulty: options?.difficulty || "assembly",
    testedSentenceIds,
    testedSentenceKeys,
    testedWordIds,
    testedWords: testedWordIds,
    sessionTimestamps,
    sentenceLedger,
    wordsLedger,
    sentenceTestHistory,
    savedSession: savedSession || null,
  };
}

/**
 * Exports the tracking ledger payload to a downloaded JSON file defaulting to "Tracker-Master.json".
 */
export function exportTrackingLedger(
  scopeKey: string,
  options?: {
    currentSession?: any;
    activeDoc?: { id?: string; title?: string; sentences?: Array<{ id?: string; text?: string }> };
    difficulty?: string;
    filename?: string;
  }
): ExportedPracticeTracker {
  const data = createPracticeTrackerExportData(scopeKey, options);
  const filename = options?.filename || DEFAULT_TRACKER_EXPORT_FILENAME;

  try {
    const jsonContent = JSON.stringify(data, null, 2);
    const blob = new Blob([jsonContent], { type: "application/json;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  } catch (err) {
    console.error("Failed to export tracking ledger:", err);
  }

  return data;
}

/**
 * Imports a tracking ledger JSON payload, overwriting local tracking state:
 * - Updates sentenceLedger and wordsLedger in localStorage
 * - Updates sentenceTestHistory
 * - Restores savedSession if present
 * - Dispatches notifyPracticeLedgerUpdated to immediately update Main Screen indicators
 *   (tested sentence status icons and green word underlines) and Practice Mode queue availability.
 */
export function importTrackingLedger(
  jsonInput: string | any,
  currentScopeKey: string
): {
  success: boolean;
  message: string;
  testedSentencesCount: number;
  testedWordsCount: number;
  savedSession: any | null;
} {
  try {
    let parsed: any;
    if (typeof jsonInput === "string") {
      parsed = JSON.parse(jsonInput);
    } else {
      parsed = jsonInput;
    }

    if (!parsed || typeof parsed !== "object") {
      return {
        success: false,
        message: "Invalid JSON structure. Please select a valid Tracker-Master.json file.",
        testedSentencesCount: 0,
        testedWordsCount: 0,
        savedSession: null,
      };
    }

    const now = Date.now();

    // 1. Reconstruct and write Sentence Ledger
    const importedSentenceKeys: string[] = [];
    if (parsed.sentenceLedger && Array.isArray(parsed.sentenceLedger.participatedSentenceKeys)) {
      importedSentenceKeys.push(...parsed.sentenceLedger.participatedSentenceKeys);
    } else if (Array.isArray(parsed.testedSentenceKeys)) {
      importedSentenceKeys.push(...parsed.testedSentenceKeys);
    } else if (Array.isArray(parsed.testedSentenceIds)) {
      importedSentenceKeys.push(...parsed.testedSentenceIds);
    }

    const cleanSentenceKeys = Array.from(
      new Set(importedSentenceKeys.map((k) => String(k).trim()).filter(Boolean))
    );
    const targetWordsList = Array.isArray(parsed.sentenceLedger?.participatedTargetWords)
      ? parsed.sentenceLedger.participatedTargetWords
      : [];

    const nextSentenceLedger: SentenceLedgerState = {
      chapterId: currentScopeKey,
      participatedSentenceKeys: cleanSentenceKeys,
      participatedTargetWords: targetWordsList,
      cycleCount: typeof parsed.sentenceLedger?.cycleCount === "number" ? parsed.sentenceLedger.cycleCount : 1,
      lastUpdated: now,
    };
    saveSentenceLedger(currentScopeKey, nextSentenceLedger);

    if (parsed.scopeKey && parsed.scopeKey !== currentScopeKey) {
      saveSentenceLedger(parsed.scopeKey, { ...nextSentenceLedger, chapterId: parsed.scopeKey });
    }

    // 2. Reconstruct and write Words Ledger
    const importedWords: string[] = [];
    if (parsed.wordsLedger && Array.isArray(parsed.wordsLedger.participatedWords)) {
      importedWords.push(...parsed.wordsLedger.participatedWords);
    } else if (Array.isArray(parsed.testedWords)) {
      importedWords.push(...parsed.testedWords);
    } else if (Array.isArray(parsed.testedWordIds)) {
      importedWords.push(...parsed.testedWordIds);
    }

    const cleanWords = Array.from(
      new Set(importedWords.map((w) => String(w).trim()).filter(Boolean))
    );

    const nextWordsLedger: WordsLedgerState = {
      chapterId: currentScopeKey,
      participatedWords: cleanWords,
      cycleCount: typeof parsed.wordsLedger?.cycleCount === "number" ? parsed.wordsLedger.cycleCount : 1,
      lastUpdated: now,
    };
    saveWordsLedger(currentScopeKey, nextWordsLedger);

    if (parsed.scopeKey && parsed.scopeKey !== currentScopeKey) {
      saveWordsLedger(parsed.scopeKey, { ...nextWordsLedger, chapterId: parsed.scopeKey });
    }

    // 3. Sentence Test History
    if (parsed.sentenceTestHistory && typeof parsed.sentenceTestHistory === "object") {
      const existingHistory = loadSentenceTestHistory();
      const mergedHistory: SentenceTestHistoryMap = {
        ...existingHistory,
        ...parsed.sentenceTestHistory,
      };
      saveSentenceTestHistory(mergedHistory);
    } else if (cleanSentenceKeys.length > 0) {
      const existingHistory = loadSentenceTestHistory();
      const lastTestedAt = parsed.sessionTimestamps?.lastTestedAt || now;
      cleanSentenceKeys.forEach((k) => {
        if (!existingHistory[k]) {
          existingHistory[k] = {
            sentenceKey: k,
            testCount: 1,
            lastTestedAt,
            correctCount: 1,
            incorrectCount: 0,
            lastResult: "correct",
          };
        }
      });
      saveSentenceTestHistory(existingHistory);
    }

    // 4. Saved session progress (Cross-platform Mobility between PC and mobile)
    let savedSession: any = null;
    if (parsed.savedSession && typeof parsed.savedSession === "object") {
      savedSession = {
        ...parsed.savedSession,
        scopeKey: currentScopeKey,
      };
      try {
        localStorage.setItem(PRACTICE_SESSION_STORAGE_KEY, JSON.stringify(savedSession));
      } catch (e) {
        console.error("Failed to store imported practice session:", e);
      }
    }

    // 5. Instantly broadcast update to all listeners (Main Screen + Practice Mode)
    notifyPracticeLedgerUpdated(currentScopeKey);

    return {
      success: true,
      message: `Successfully imported tracker with ${cleanSentenceKeys.length} tested sentence(s) and ${cleanWords.length} tested word(s).`,
      testedSentencesCount: cleanSentenceKeys.length,
      testedWordsCount: cleanWords.length,
      savedSession,
    };
  } catch (err: any) {
    console.error("Error importing tracking ledger:", err);
    return {
      success: false,
      message: err?.message || "Failed to parse tracking ledger file.",
      testedSentencesCount: 0,
      testedWordsCount: 0,
      savedSession: null,
    };
  }
}
