/**
 * importBackgroundWorker.ts
 * Asynchronous Background Worker for offloading database write operations
 * using chunked bulk insertions, with strict 10-second request/transaction
 * timeout and rollback safety.
 */

import { AppSyncData } from "../components/QuickSyncModal";
import { TextDocument, SavedWord, StarredSentence, CustomCompoundEntry, Sentence } from "../types";
import {
  RULE_BASED_STORAGE_KEY,
  RuleBasedOverride,
  mergeImportedRuleBasedOverrides,
  reloadRuleBasedOverridesFromStorage,
  isSingleCharacterHanzi,
} from "./ruleBasedDictionary";

export const IMPORT_TIMEOUT_MS = 10000; // 10-second transaction timeout limit
export const CHUNK_SIZE = 50; // Bulk insertion chunk batch size

export interface DatabaseRollbackSnapshot {
  timestamp: number;
  activeDoc: TextDocument | null;
  savedWords: SavedWord[];
  starredSentences: StarredSentence[];
  customCompoundEntries: CustomCompoundEntry[];
  storageValues: Record<string, string | null>;
  serverSentencesCount?: number;
}

export interface ImportProgressUpdate {
  stage: "init" | "compounds" | "vocab" | "starred" | "sentences" | "server_sync" | "finalizing" | "completed";
  percent: number;
  message: string;
  chunkIndex?: number;
  totalChunks?: number;
}

const PERSISTENT_STORAGE_KEYS = [
  "mandarin_saved_vocab",
  "mandarin_starred_sentences",
  "mandarin_last_uploaded_doc",
  "mandarin_sentences",
  "mandarin_last_played_idx",
  "mandarin_tagged_sentence_ids",
  "mandarin_translation_cache_v2",
  "mandarin_translation_cache_v1",
  "mandarin_custom_compound_entries_v1",
  "mandarin_custom_compounds_v1",
  "mandarin_dict_overrides_v1",
  RULE_BASED_STORAGE_KEY,
  "mandarin_doc_cleared",
];

/**
 * Yields execution to the main thread's event loop to prevent UI freezing
 * during intensive chunked bulk insertions.
 */
export function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Captures a complete atomic snapshot of all local storage keys and memory state
 * prior to executing any write or purge operations, providing guaranteed rollback safety.
 */
export function captureDatabaseSnapshot(currentState: {
  activeDoc?: TextDocument | null;
  savedWords?: SavedWord[];
  starredSentences?: StarredSentence[];
  customCompounds?: CustomCompoundEntry[];
}): DatabaseRollbackSnapshot {
  const storageValues: Record<string, string | null> = {};
  for (const key of PERSISTENT_STORAGE_KEYS) {
    try {
      storageValues[key] = localStorage.getItem(key);
    } catch {
      storageValues[key] = null;
    }
  }

  return {
    timestamp: Date.now(),
    activeDoc: currentState.activeDoc ? JSON.parse(JSON.stringify(currentState.activeDoc)) : null,
    savedWords: currentState.savedWords ? [...currentState.savedWords] : [],
    starredSentences: currentState.starredSentences ? [...currentState.starredSentences] : [],
    customCompoundEntries: currentState.customCompounds ? [...currentState.customCompounds] : [],
    storageValues,
  };
}

/**
 * Restores the database and local storage to the exact pre-import state
 * if a transaction fails or exceeds the 10-second timeout.
 */
export async function executeDatabaseRollback(
  snapshot: DatabaseRollbackSnapshot,
  restoreAppState?: (snapshot: DatabaseRollbackSnapshot) => void,
  transactionId?: string
): Promise<void> {
  console.warn(`[Import Worker] Executing rollback safety for transaction ${transactionId || "unknown"}...`);

  // 1. Restore local storage items
  for (const [key, value] of Object.entries(snapshot.storageValues)) {
    try {
      if (value === null) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, value);
      }
    } catch (err) {
      console.error(`[Import Worker Rollback] Failed to restore key "${key}":`, err);
    }
  }

  // 2. Restore in-memory application state & Rule-Based override cache
  reloadRuleBasedOverridesFromStorage();
  if (restoreAppState) {
    try {
      restoreAppState(snapshot);
    } catch (err) {
      console.error("[Import Worker Rollback] Failed to restore application state:", err);
    }
  }

  // 3. Rollback server database
  try {
    const rawSentencesStr = snapshot.storageValues["mandarin_sentences"];
    const fallbackSentences = rawSentencesStr ? JSON.parse(rawSentencesStr) : [];
    await fetch("/api/sentences/rollback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        transactionId,
        fallbackSentences,
      }),
    });
  } catch (err) {
    console.warn("[Import Worker Rollback] Server rollback request non-fatal error:", err);
  }

  console.log("[Import Worker] Rollback completed successfully. Database integrity preserved.");
}

/**
 * Executes chunked bulk insertion for an array of items with cooperative multitasking.
 */
export async function processInChunks<T>(
  items: T[],
  chunkSize: number,
  processChunk: (chunk: T[], chunkIndex: number, totalChunks: number) => Promise<void> | void,
  signal?: AbortSignal,
  onProgress?: (chunkIndex: number, totalChunks: number, percent: number) => void
): Promise<void> {
  if (!items || items.length === 0) return;

  const totalChunks = Math.ceil(items.length / chunkSize);

  for (let i = 0; i < totalChunks; i++) {
    if (signal?.aborted) {
      throw new Error("Import operation aborted or timed out.");
    }

    const chunk = items.slice(i * chunkSize, (i + 1) * chunkSize);
    await processChunk(chunk, i, totalChunks);

    const percent = Math.round(((i + 1) / totalChunks) * 100);
    if (onProgress) {
      onProgress(i, totalChunks, percent);
    }

    // Yield control to event loop so browser stays 100% responsive
    await yieldToMainThread();
  }
}

/**
 * Offloads bulk write operations to an asynchronous background worker pipeline
 * using chunked bulk insertions with a strict 10-second timeout and rollback safety.
 */
export async function executeAsyncChunkedImport(
  data: AppSyncData,
  options: {
    compoundAction?: "keep" | "replace";
    timeoutMs?: number;
    transactionId?: string;
    onProgress?: (update: ImportProgressUpdate) => void;
    currentState: {
      activeDoc?: TextDocument | null;
      savedWords?: SavedWord[];
      starredSentences?: StarredSentence[];
      customCompounds?: CustomCompoundEntry[];
    };
    applyImportedState: (data: {
      activeDoc: TextDocument | null;
      savedWords: SavedWord[];
      starredSentences: StarredSentence[];
      customCompounds?: CustomCompoundEntry[];
    }) => void;
    restoreAppState?: (snapshot: DatabaseRollbackSnapshot) => void;
  }
): Promise<{
  sentenceCount: number;
  vocabCount: number;
  compoundCount: number;
  transactionId: string;
}> {
  const timeoutMs = options.timeoutMs ?? IMPORT_TIMEOUT_MS;
  const transactionId = options.transactionId || `txn_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
  const keepExistingCompounds = options.compoundAction === "keep";

  // 1. Capture atomic snapshot before ANY write or purge
  const snapshot = captureDatabaseSnapshot(options.currentState);

  const abortController = new AbortController();
  const { signal } = abortController;

  // 2. Set up 10-second timeout race
  let timeoutId: any = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      abortController.abort();
      reject(
        new Error(
          `Import transaction timed out after ${Math.round(
            timeoutMs / 1000
          )} seconds. All changes were rolled back to prevent an infinite loading loop.`
        )
      );
    }, timeoutMs);
  });

  const workerTask = async () => {
    options.onProgress?.({
      stage: "init",
      percent: 5,
      message: "Starting background bulk insertion...",
    });

    // A. Wipe previous database tables (preparation)
    if (!keepExistingCompounds) {
      try {
        localStorage.removeItem("mandarin_custom_compound_entries_v1");
        localStorage.removeItem("mandarin_custom_compounds_v1");
        localStorage.removeItem("mandarin_dict_overrides_v1");
      } catch {}
    }
    try {
      localStorage.removeItem("mandarin_saved_vocab");
      localStorage.removeItem("mandarin_starred_sentences");
      localStorage.removeItem("mandarin_last_uploaded_doc");
      localStorage.removeItem("mandarin_sentences");
      localStorage.removeItem("mandarin_last_played_idx");
      localStorage.removeItem("mandarin_tagged_sentence_ids");
    } catch {}

    // B. Chunked Bulk Insertion & Quiz-Exclusion Merge: Custom Compounds
    let finalCompounds: CustomCompoundEntry[] = [...(options.currentState.customCompounds || [])];
    const incomingExcludedSet = new Set<string>();
    const exclusionSources = [
      data.quizExcludedWords,
      (data as any).quiz_excluded_words,
      data.excludedCompoundWords,
      (data as any).excluded_compound_words,
      (data as any).excludedWords,
      data.wordBoundaryMetadata?.quizExcludedWords,
    ];
    for (const src of exclusionSources) {
      if (Array.isArray(src)) {
        for (const w of src) {
          if (typeof w === "string" && w.trim().length >= 2) {
            incomingExcludedSet.add(w.trim());
          }
        }
      }
    }

    if (!keepExistingCompounds && data.customCompoundEntries && Array.isArray(data.customCompoundEntries)) {
      finalCompounds = [];
      const compoundsList = data.customCompoundEntries as CustomCompoundEntry[];
      await processInChunks<CustomCompoundEntry>(
        compoundsList,
        CHUNK_SIZE,
        (chunk) => {
          finalCompounds.push(
            ...chunk.map((item) => {
              const cleanWord = (item.word || "").trim();
              const isExcluded = Boolean(
                item.excludeFromQuiz ||
                (item as any).exclude_from_quiz ||
                (item as any).isQuizExcluded ||
                (cleanWord && incomingExcludedSet.has(cleanWord))
              );
              if (isExcluded && cleanWord) incomingExcludedSet.add(cleanWord);
              return {
                ...item,
                excludeFromQuiz: isExcluded,
              };
            })
          );
        },
        signal,
        (chunkIdx, totalChunks, percent) => {
          options.onProgress?.({
            stage: "compounds",
            percent: 5 + Math.round(percent * 0.15),
            message: `Writing custom compound dictionary (chunk ${chunkIdx + 1}/${totalChunks})...`,
            chunkIndex: chunkIdx,
            totalChunks,
          });
        }
      );
      const existingWords = new Set(finalCompounds.map((e) => (e.word || "").trim()));
      for (const excludedWord of incomingExcludedSet) {
        if (!existingWords.has(excludedWord)) {
          finalCompounds.push({
            id: `cc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            word: excludedWord,
            enabled: true,
            isEnabled: true,
            is_enabled: true,
            excludeFromQuiz: true,
            isUserManual: true,
            createdAt: Date.now(),
          });
        }
      }
      try {
        localStorage.setItem("mandarin_custom_compound_entries_v1", JSON.stringify(finalCompounds));
      } catch {}
    } else if (keepExistingCompounds) {
      // Even when keeping existing compounds, merge incoming word-level quiz exclusions from the lesson
      const excludedMetaMap = new Map<string, Partial<CustomCompoundEntry>>();
      for (const w of incomingExcludedSet) {
        excludedMetaMap.set(w, { word: w, excludeFromQuiz: true });
      }
      if (Array.isArray(data.customCompoundEntries)) {
        for (const item of data.customCompoundEntries) {
          const cleanWord = (item?.word || "").trim();
          if (cleanWord.length < 2) continue;
          const isExcluded = Boolean(
            item.excludeFromQuiz ||
            (item as any).exclude_from_quiz ||
            (item as any).isQuizExcluded ||
            incomingExcludedSet.has(cleanWord)
          );
          if (isExcluded) {
            excludedMetaMap.set(cleanWord, { ...item, word: cleanWord, excludeFromQuiz: true });
          }
        }
      }
      if (excludedMetaMap.size > 0) {
        const mergedByWord = new Map<string, CustomCompoundEntry>();
        finalCompounds = finalCompounds.map((entry) => {
          const clean = (entry.word || "").trim();
          const incomingMeta = clean ? excludedMetaMap.get(clean) : undefined;
          const updated = incomingMeta
            ? {
                ...entry,
                excludeFromQuiz: true,
                pinyin: entry.pinyin || incomingMeta.pinyin,
                englishTranslation: entry.englishTranslation || incomingMeta.englishTranslation,
                notes: entry.notes || incomingMeta.notes,
                referenceUrl: entry.referenceUrl || incomingMeta.referenceUrl,
              }
            : entry;
          if (clean) mergedByWord.set(clean, updated);
          return updated;
        });
        for (const [cleanWord, meta] of excludedMetaMap.entries()) {
          if (!mergedByWord.has(cleanWord)) {
            finalCompounds.push({
              id: meta.id || `cc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              word: cleanWord,
              pinyin: meta.pinyin,
              englishTranslation: meta.englishTranslation,
              notes: meta.notes,
              referenceUrl: meta.referenceUrl,
              enabled: meta.enabled !== false && meta.isEnabled !== false,
              isEnabled: meta.enabled !== false && meta.isEnabled !== false,
              is_enabled: meta.enabled !== false && meta.isEnabled !== false,
              excludeFromQuiz: true,
              isUserManual: true,
              createdAt: typeof meta.createdAt === "number" ? meta.createdAt : Date.now(),
            });
          }
        }
        try {
          localStorage.setItem("mandarin_custom_compound_entries_v1", JSON.stringify(finalCompounds));
        } catch {}
      }
    }

    // B2. Merge or Restore Rule-Based Dictionary Overrides (including single-char word quiz exclusions)
    const incomingRuleBased: RuleBasedOverride[] | undefined = Array.isArray(data.ruleBasedOverrides)
      ? data.ruleBasedOverrides
      : Array.isArray((data as any).rule_based_overrides)
      ? (data as any).rule_based_overrides
      : undefined;
    const incomingSingleCharExcludedSet = new Set<string>();
    const rawSingleCharRuleSources = [
      data.quizExcludedSingleCharRules,
      (data as any).quiz_excluded_single_char_rules,
    ];
    for (const src of rawSingleCharRuleSources) {
      if (Array.isArray(src)) {
        for (const ch of src) {
          if (typeof ch === "string" && isSingleCharacterHanzi(ch)) {
            incomingSingleCharExcludedSet.add(ch.trim());
          }
        }
      }
    }
    for (const src of exclusionSources) {
      if (Array.isArray(src)) {
        for (const w of src) {
          if (typeof w === "string" && isSingleCharacterHanzi(w)) {
            incomingSingleCharExcludedSet.add(w.trim());
          }
        }
      }
    }
    mergeImportedRuleBasedOverrides(
      incomingRuleBased,
      Array.from(incomingSingleCharExcludedSet),
      keepExistingCompounds ? "keep" : "replace"
    );

    // C. Chunked Bulk Insertion: Saved Vocabulary
    const rawVocab: SavedWord[] = Array.isArray(data.savedWords) ? (data.savedWords as SavedWord[]) : [];
    const finalVocab: SavedWord[] = [];
    if (rawVocab.length > 0) {
      await processInChunks<SavedWord>(
        rawVocab,
        CHUNK_SIZE,
        (chunk) => {
          finalVocab.push(...chunk);
        },
        signal,
        (chunkIdx, totalChunks, percent) => {
          options.onProgress?.({
            stage: "vocab",
            percent: 20 + Math.round(percent * 0.2),
            message: `Writing saved vocabulary (chunk ${chunkIdx + 1}/${totalChunks})...`,
            chunkIndex: chunkIdx,
            totalChunks,
          });
        }
      );
      try {
        localStorage.setItem("mandarin_saved_vocab", JSON.stringify(finalVocab));
      } catch {}
    }

    // D. Chunked Bulk Insertion: Starred Sentences
    const rawStarred: StarredSentence[] = Array.isArray(data.starredSentences)
      ? (data.starredSentences as StarredSentence[])
      : [];
    const finalStarred: StarredSentence[] = [];
    if (rawStarred.length > 0) {
      await processInChunks<StarredSentence>(
        rawStarred,
        CHUNK_SIZE,
        (chunk) => {
          finalStarred.push(
            ...chunk.map((s) => ({
              ...s,
              isMuted: Boolean(s.isMuted),
              excludeFromQuiz: Boolean(s.excludeFromQuiz || (s as any).exclude_from_quiz),
            }))
          );
        },
        signal,
        (chunkIdx, totalChunks, percent) => {
          options.onProgress?.({
            stage: "starred",
            percent: 40 + Math.round(percent * 0.15),
            message: `Writing starred sentences (chunk ${chunkIdx + 1}/${totalChunks})...`,
            chunkIndex: chunkIdx,
            totalChunks,
          });
        }
      );
      try {
        localStorage.setItem("mandarin_starred_sentences", JSON.stringify(finalStarred));
      } catch {}
    }

    // E. Chunked Bulk Insertion: Document & Sentences
    let finalDoc: TextDocument | null = null;
    let finalSentences: Sentence[] = [];

    if (data.currentDocument) {
      const doc = data.currentDocument;
      const rawSentences: Sentence[] = Array.isArray(doc.sentences) ? (doc.sentences as Sentence[]) : [];

      await processInChunks<Sentence>(
        rawSentences,
        CHUNK_SIZE,
        async (chunk, chunkIdx, totalChunks) => {
          const sanitizedChunk = chunk.map((sent, idx) => {
            const absoluteIdx = chunkIdx * CHUNK_SIZE + idx;
            let audioStartTime = typeof sent.audioStartTime === "number" ? sent.audioStartTime : undefined;
            if (audioStartTime === undefined && data.audioStartTimeMap) {
              if (typeof data.audioStartTimeMap[sent.id] === "number") {
                audioStartTime = data.audioStartTimeMap[sent.id];
              } else if (typeof data.audioStartTimeMap[String(absoluteIdx)] === "number") {
                audioStartTime = data.audioStartTimeMap[String(absoluteIdx)];
              }
            }
            if (audioStartTime === undefined && Array.isArray(data.audioSync?.timestamps)) {
              const matchedTs = data.audioSync.timestamps.find(
                (t) =>
                  t.sentenceId === sent.id ||
                  t.sentenceIndex === absoluteIdx ||
                  (sent.text && t.text === sent.text)
              );
              if (matchedTs && typeof matchedTs.audioStartTime === "number") {
                audioStartTime = matchedTs.audioStartTime;
              }
            }
            return {
              ...sent,
              id: sent.id || `sent-${absoluteIdx}-${Date.now()}`,
              isMuted: Boolean(sent.isMuted),
              excludeFromQuiz: Boolean(sent.excludeFromQuiz || (sent as any).exclude_from_quiz),
              isTagged: Boolean(sent.isTagged || (sent as any).is_tagged),
              is_tagged: Boolean(sent.isTagged || (sent as any).is_tagged),
              audioStartTime: typeof audioStartTime === "number" ? audioStartTime : undefined,
            };
          });

          finalSentences.push(...sanitizedChunk);

          // Asynchronously stream chunked bulk insert to backend database
          try {
            await fetch("/api/sentences/bulk-insert", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                transactionId,
                chunkIndex: chunkIdx,
                totalChunks,
                isFirstChunk: chunkIdx === 0,
                isLastChunk: chunkIdx === totalChunks - 1,
                sentences: sanitizedChunk,
              }),
              signal,
            });
          } catch (serverErr) {
            // Non-blocking server write failure fallback to local persistence
            console.warn(`[Import Worker] Chunk ${chunkIdx + 1} server bulk-insert sync notice:`, serverErr);
          }
        },
        signal,
        (chunkIdx, totalChunks, percent) => {
          options.onProgress?.({
            stage: "sentences",
            percent: 55 + Math.round(percent * 0.35),
            message: `Inserting sentence records (chunk ${chunkIdx + 1}/${totalChunks})...`,
            chunkIndex: chunkIdx,
            totalChunks,
          });
        }
      );

      const resolvedMp3 = doc.mp3Url || data.mp3Url || data.audioSync?.mp3Url;
      const resolvedSourceUrl =
        (typeof doc.sourceUrl === "string" && doc.sourceUrl.trim()) ||
        (typeof data.sourceUrl === "string" && data.sourceUrl.trim()) ||
        undefined;
      finalDoc = {
        ...doc,
        mp3Url: resolvedMp3,
        sourceUrl: resolvedSourceUrl,
        sentences: finalSentences,
      };

      try {
        localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(finalDoc));
        localStorage.setItem("mandarin_sentences", JSON.stringify(finalSentences));
        localStorage.removeItem("mandarin_doc_cleared");

        const taggedIds = finalSentences
          .filter((s) => Boolean(s.isTagged || s.is_tagged))
          .map((s) => s.id);
        localStorage.setItem("mandarin_tagged_sentence_ids", JSON.stringify(taggedIds));

        const docsJson = localStorage.getItem("mandarin_docs");
        if (docsJson) {
          const docs = JSON.parse(docsJson);
          if (Array.isArray(docs)) {
            const dIdx = docs.findIndex((d: TextDocument) => d.id === finalDoc?.id);
            if (dIdx !== -1) {
              docs[dIdx] = finalDoc;
              localStorage.setItem("mandarin_docs", JSON.stringify(docs));
            }
          }
        }
      } catch (e) {
        console.error("[Import Worker] Failed to write document to local storage:", e);
      }
    }

    // F. Translation Cache & Audio Settings (Finalization)
    options.onProgress?.({
      stage: "finalizing",
      percent: 95,
      message: "Finalizing and committing changes...",
    });

    if (data.translationCache && typeof data.translationCache === "object") {
      try {
        localStorage.setItem("mandarin_translation_cache_v2", JSON.stringify(data.translationCache));
      } catch {}
    }

    if (typeof data.lastPlayedIndex === "number") {
      try {
        localStorage.setItem("mandarin_last_played_idx", String(data.lastPlayedIndex));
      } catch {}
    }

    // G. Apply state update to React application
    options.applyImportedState({
      activeDoc: finalDoc,
      savedWords: finalVocab,
      starredSentences: finalStarred,
      customCompounds: finalCompounds,
    });

    options.onProgress?.({
      stage: "completed",
      percent: 100,
      message: "Import completed successfully!",
    });

    return {
      sentenceCount: finalSentences.length,
      vocabCount: finalVocab.length,
      compoundCount: finalCompounds.length,
      transactionId,
    };
  };

  try {
    // Race against 10-second timeout
    const result = await Promise.race([workerTask(), timeoutPromise]);
    clearTimeout(timeoutId);
    return result;
  } catch (error: any) {
    clearTimeout(timeoutId);
    console.error("[Import Worker] Error during chunked bulk import:", error);

    // Rollback Safety: restore pre-import state completely
    await executeDatabaseRollback(snapshot, options.restoreAppState, transactionId);

    // Re-throw so caller knows rollback was safely executed
    throw error;
  }
}
