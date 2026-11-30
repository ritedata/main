import { AppSyncData } from "../components/QuickSyncModal";
import { ExamplePhrasesResult, SavedWord, Sentence } from "../types";
import {
  CloudLessonRegistryItem,
  fetchCloudBackupFile,
  getCachedSyncDataFromIDB,
  getStreamableAudioUrl,
  saveCachedSyncDataToIDB,
  updateCloudRegistryItem,
  validateAndHydrateBackup,
} from "./cloudImportUtils";
import { segmentMandarinText } from "./pinyinUtils";
import { translationService } from "./translationService";

const OFFLINE_IDB_NAME = "mandarin_offline_lesson_assets_v1";
const OFFLINE_IDB_VERSION = 1;

const STORE_MANIFESTS = "manifests";
const STORE_MP3_BLOBS = "mp3_blobs";
const STORE_TRANSLATIONS = "translations";
const STORE_EXAMPLE_PHRASES = "example_phrases";

export interface OfflineLessonManifest {
  lessonId: string;
  lessonName: string;
  status: "ready" | "partial";
  downloadedAt: number;
  mp3Urls: string[];
  mp3Count: number;
  mp3TotalBytes: number;
  translationKeys: string[];
  translationCount: number;
  examplePhraseKeys: string[];
  examplePhraseCount: number;
  failedItemsCount: number;
  lastError?: string;
}

export type OfflineDownloadStage =
  | "resolving_lesson"
  | "downloading_mp3"
  | "fetching_translations"
  | "fetching_example_phrases"
  | "finalizing";

export interface OfflineDownloadProgress {
  lessonId: string;
  stage: OfflineDownloadStage;
  stageLabel: string;
  completedSteps: number;
  totalSteps: number;
  percent: number;
}

interface OfflineMp3Record {
  key: string;
  rawUrl: string;
  streamableUrl: string;
  blob: Blob;
  mimeType: string;
  sizeBytes: number;
  updatedAt: number;
}

interface OfflineTranslationRecord {
  key: string;
  text: string;
  translation: string;
  updatedAt: number;
}

interface OfflineExamplePhraseRecord {
  cacheKey: string;
  sentenceText: string;
  targetWord: string;
  data: ExamplePhrasesResult;
  updatedAt: number;
}

// Managed in-memory Blob Object URLs for instant offline playback without leaks
const activeObjectUrls = new Map<string, string>();

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openOfflineDB(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !window.indexedDB) {
    return Promise.resolve(null);
  }
  if (dbPromise) {
    return dbPromise;
  }
  dbPromise = new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(OFFLINE_IDB_NAME, OFFLINE_IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_MANIFESTS)) {
          db.createObjectStore(STORE_MANIFESTS, { keyPath: "lessonId" });
        }
        if (!db.objectStoreNames.contains(STORE_MP3_BLOBS)) {
          db.createObjectStore(STORE_MP3_BLOBS, { keyPath: "key" });
        }
        if (!db.objectStoreNames.contains(STORE_TRANSLATIONS)) {
          db.createObjectStore(STORE_TRANSLATIONS, { keyPath: "key" });
        }
        if (!db.objectStoreNames.contains(STORE_EXAMPLE_PHRASES)) {
          db.createObjectStore(STORE_EXAMPLE_PHRASES, { keyPath: "cacheKey" });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

export function normalizeOfflineTranslationKey(text: string): string {
  return (text || "").trim().replace(/\s+/g, "");
}

export function normalizeOfflineExampleKey(sentenceText: string, targetWord?: string): string {
  const cleanWord =
    !targetWord || targetWord.trim() === "all" || targetWord.trim() === "全部"
      ? ""
      : targetWord.trim();
  return `${(sentenceText || "").trim()}:::${cleanWord}`;
}

export function canonicalAudioKey(rawUrl?: string): string {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("blob:") || trimmed.startsWith("data:")) {
    return trimmed;
  }
  try {
    return getStreamableAudioUrl(trimmed) || trimmed;
  } catch {
    return trimmed;
  }
}

function idbGet<T>(db: IDBDatabase, storeName: string, key: IDBValidKey): Promise<T | undefined> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

function idbGetAll<T>(db: IDBDatabase, storeName: string): Promise<T[]> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as T[]) : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

function idbPut(db: IDBDatabase, storeName: string, value: any): Promise<void> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function idbPutBatch(db: IDBDatabase, storeName: string, values: any[]): Promise<void> {
  if (!values || values.length === 0) return Promise.resolve();
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, "readwrite");
      const store = tx.objectStore(storeName);
      values.forEach((v) => {
        store.put(v);
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function idbDeleteBatch(db: IDBDatabase, storeName: string, keys: IDBValidKey[]): Promise<void> {
  if (!keys || keys.length === 0) return Promise.resolve();
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, "readwrite");
      const store = tx.objectStore(storeName);
      keys.forEach((k) => {
        store.delete(k);
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function dispatchOfflineCacheUpdated(lessonId?: string, action?: string) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("offline_lesson_cache_updated", {
        detail: { lessonId, action },
      })
    );
  }
}

/**
 * Retrieve offline manifest for a single lesson
 */
export async function getOfflineManifest(lessonId: string): Promise<OfflineLessonManifest | null> {
  if (!lessonId) return null;
  const db = await openOfflineDB();
  if (!db) return null;
  const rec = await idbGet<OfflineLessonManifest>(db, STORE_MANIFESTS, lessonId);
  return rec || null;
}

/**
 * Retrieve all offline lesson manifests indexed by lessonId
 */
export async function getAllOfflineManifests(): Promise<Record<string, OfflineLessonManifest>> {
  const db = await openOfflineDB();
  if (!db) return {};
  const list = await idbGetAll<OfflineLessonManifest>(db, STORE_MANIFESTS);
  const map: Record<string, OfflineLessonManifest> = {};
  list.forEach((m) => {
    if (m?.lessonId) {
      map[m.lessonId] = m;
    }
  });
  return map;
}

/**
 * Retrieve a cached MP3 Blob from IndexedDB by raw or streamable URL
 */
export async function getOfflineMp3Blob(url?: string): Promise<Blob | null> {
  if (!url || !url.trim()) return null;
  const db = await openOfflineDB();
  if (!db) return null;

  const trimmed = url.trim();
  const canonical = canonicalAudioKey(trimmed);

  const candidates = Array.from(new Set([canonical, trimmed].filter(Boolean)));
  for (const key of candidates) {
    const rec = await idbGet<OfflineMp3Record>(db, STORE_MP3_BLOBS, key);
    if (rec?.blob && rec.blob.size > 0) {
      return rec.blob;
    }
  }
  return null;
}

/**
 * Resolves an MP3 URL to a local IndexedDB Blob ObjectURL when cached offline,
 * otherwise returns the standard streamable URL.
 */
export async function resolveOfflineAudioUrl(rawUrl?: string): Promise<string> {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) return "";

  if (trimmed.startsWith("blob:") || trimmed.startsWith("data:")) {
    return trimmed;
  }

  const canonical = canonicalAudioKey(trimmed);
  if (activeObjectUrls.has(canonical)) {
    return activeObjectUrls.get(canonical)!;
  }

  const blob = await getOfflineMp3Blob(trimmed);
  if (blob) {
    const objectUrl = URL.createObjectURL(blob);
    activeObjectUrls.set(canonical, objectUrl);
    return objectUrl;
  }

  return canonical || getStreamableAudioUrl(trimmed);
}

/**
 * Save a batch of Chinese->English translations into IndexedDB
 */
export async function saveOfflineTranslationsBatch(entries: Record<string, string>): Promise<void> {
  const db = await openOfflineDB();
  if (!db) return;

  const now = Date.now();
  const records: OfflineTranslationRecord[] = [];
  Object.entries(entries).forEach(([text, translation]) => {
    const cleanText = (text || "").trim();
    const cleanTrans = (translation || "").trim();
    if (!cleanText || !cleanTrans) return;
    const key = normalizeOfflineTranslationKey(cleanText);
    if (!key) return;
    records.push({
      key,
      text: cleanText,
      translation: cleanTrans,
      updatedAt: now,
    });
  });

  if (records.length > 0) {
    await idbPutBatch(db, STORE_TRANSLATIONS, records);
  }
}

/**
 * Get a single cached translation from IndexedDB
 */
export async function getOfflineTranslation(chineseText: string): Promise<string | null> {
  const key = normalizeOfflineTranslationKey(chineseText);
  if (!key) return null;
  const db = await openOfflineDB();
  if (!db) return null;
  const rec = await idbGet<OfflineTranslationRecord>(db, STORE_TRANSLATIONS, key);
  return rec?.translation || null;
}

/**
 * Load all offline translations from IndexedDB as a key->translation dictionary
 */
export async function getAllOfflineTranslationsMap(): Promise<Record<string, string>> {
  const db = await openOfflineDB();
  if (!db) return {};
  const list = await idbGetAll<OfflineTranslationRecord>(db, STORE_TRANSLATIONS);
  const map: Record<string, string> = {};
  list.forEach((rec) => {
    if (rec?.key && rec?.translation) {
      map[rec.key] = rec.translation;
    }
  });
  return map;
}

/**
 * Save an ExamplePhrasesResult payload to IndexedDB
 */
export async function saveOfflineExamplePhrases(
  sentenceText: string,
  targetWord: string,
  data: ExamplePhrasesResult,
  extraWordKey?: boolean
): Promise<void> {
  if (!data || !Array.isArray(data.phrases) || data.phrases.length === 0) return;
  const db = await openOfflineDB();
  if (!db) return;

  const cleanWord =
    !targetWord || targetWord.trim() === "all" || targetWord.trim() === "全部"
      ? ""
      : targetWord.trim();
  const cacheKey = normalizeOfflineExampleKey(sentenceText, cleanWord);
  const now = Date.now();

  const records: OfflineExamplePhraseRecord[] = [
    {
      cacheKey,
      sentenceText: sentenceText.trim(),
      targetWord: cleanWord,
      data,
      updatedAt: now,
    },
  ];

  if (extraWordKey && cleanWord) {
    records.push({
      cacheKey: `word:::${cleanWord}`,
      sentenceText: sentenceText.trim(),
      targetWord: cleanWord,
      data,
      updatedAt: now,
    });
  }

  await idbPutBatch(db, STORE_EXAMPLE_PHRASES, records);
}

/**
 * Retrieve cached ExamplePhrasesResult from IndexedDB by sentence + targetWord (with word-level fallback)
 */
export async function getOfflineExamplePhrases(
  sentenceText: string,
  targetWord?: string
): Promise<ExamplePhrasesResult | null> {
  const db = await openOfflineDB();
  if (!db) return null;

  const cleanWord =
    !targetWord || targetWord.trim() === "all" || targetWord.trim() === "全部"
      ? ""
      : targetWord.trim();
  const primaryKey = normalizeOfflineExampleKey(sentenceText, cleanWord);
  const exact = await idbGet<OfflineExamplePhraseRecord>(db, STORE_EXAMPLE_PHRASES, primaryKey);
  if (exact?.data && Array.isArray(exact.data.phrases) && exact.data.phrases.length > 0) {
    return exact.data;
  }

  if (cleanWord) {
    const wordFallback = await idbGet<OfflineExamplePhraseRecord>(
      db,
      STORE_EXAMPLE_PHRASES,
      `word:::${cleanWord}`
    );
    if (
      wordFallback?.data &&
      Array.isArray(wordFallback.data.phrases) &&
      wordFallback.data.phrases.length > 0
    ) {
      return wordFallback.data;
    }
  }

  return null;
}

/**
 * Remove offline assets for a given lesson, garbage-collecting assets not shared by other downloaded lessons
 */
export async function removeLessonOfflineCache(lessonId: string): Promise<void> {
  if (!lessonId) return;
  const db = await openOfflineDB();
  if (!db) return;

  const allManifests = await idbGetAll<OfflineLessonManifest>(db, STORE_MANIFESTS);
  const target = allManifests.find((m) => m.lessonId === lessonId);
  const remaining = allManifests.filter((m) => m.lessonId !== lessonId);

  await idbDeleteBatch(db, STORE_MANIFESTS, [lessonId]);

  if (target) {
    const keepMp3 = new Set<string>();
    const keepTranslations = new Set<string>();
    const keepPhrases = new Set<string>();

    remaining.forEach((m) => {
      (m.mp3Urls || []).forEach((u) => keepMp3.add(u));
      (m.translationKeys || []).forEach((k) => keepTranslations.add(k));
      (m.examplePhraseKeys || []).forEach((k) => keepPhrases.add(k));
    });

    const mp3ToDelete = (target.mp3Urls || []).filter((u) => !keepMp3.has(u));
    const transToDelete = (target.translationKeys || []).filter((k) => !keepTranslations.has(k));
    const phrasesToDelete = (target.examplePhraseKeys || []).filter((k) => !keepPhrases.has(k));

    mp3ToDelete.forEach((key) => {
      const objUrl = activeObjectUrls.get(key);
      if (objUrl) {
        try {
          URL.revokeObjectURL(objUrl);
        } catch {}
        activeObjectUrls.delete(key);
      }
    });

    await idbDeleteBatch(db, STORE_MP3_BLOBS, mp3ToDelete);
    await idbDeleteBatch(db, STORE_TRANSLATIONS, transToDelete);
    await idbDeleteBatch(db, STORE_EXAMPLE_PHRASES, phrasesToDelete);
  }

  dispatchOfflineCacheUpdated(lessonId, "removed");
}

function collectLessonSavedWords(
  syncData: AppSyncData,
  sentences: Sentence[],
  extraSavedWords?: SavedWord[]
): SavedWord[] {
  const seen = new Set<string>();
  const combined: SavedWord[] = [];

  const pushWord = (w?: SavedWord) => {
    const text = w?.word?.trim();
    if (!text || seen.has(text)) return;
    if (!/[\u4e00-\u9fa5]/.test(text)) return;
    seen.add(text);
    combined.push(w!);
  };

  if (Array.isArray(syncData.savedWords)) {
    syncData.savedWords.forEach(pushWord);
  }

  const lessonTextJoined = sentences.map((s) => s.text || "").join("\n");
  const filterToLesson = (w?: SavedWord) => {
    const text = w?.word?.trim();
    if (!text || !lessonTextJoined.includes(text)) return;
    pushWord(w);
  };

  if (Array.isArray(extraSavedWords)) {
    extraSavedWords.forEach(filterToLesson);
  } else if (typeof window !== "undefined") {
    try {
      const raw =
        localStorage.getItem("mandarin_saved_vocab") ||
        localStorage.getItem("mandarin_saved_words");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          parsed.forEach((w: SavedWord) => filterToLesson(w));
        }
      }
    } catch {}
  }

  return combined;
}

function collectLessonMp3Urls(item: CloudLessonRegistryItem, syncData: AppSyncData): string[] {
  const urls = new Set<string>();
  const addUrl = (u?: string) => {
    const clean = (u || "").trim();
    if (!clean) return;
    if (clean.startsWith("data:") || clean.startsWith("blob:")) return;
    urls.add(clean);
  };

  addUrl(item.mp3Url);
  addUrl(syncData.mp3Url);
  addUrl(syncData.currentDocument?.mp3Url);
  addUrl((syncData as any).audioSync?.mp3Url);

  const sentences = syncData.currentDocument?.sentences || [];
  sentences.forEach((s: Sentence) => {
    addUrl(s.referenceAudio);
    if (s.referenceAudioPayload && typeof s.referenceAudioPayload === "object") {
      addUrl(s.referenceAudioPayload.audioUrl);
    }
  });

  return Array.from(urls);
}

/**
 * Pre-fetches lesson JSON, MP3 audio files, missing translations, and Example Phrases
 * (one per sentence + saved vocabulary words) into IndexedDB for offline use.
 */
export async function preCacheLessonForOffline(
  item: CloudLessonRegistryItem,
  options?: {
    refresh?: boolean;
    signal?: AbortSignal;
    onProgress?: (progress: OfflineDownloadProgress) => void;
    activeSavedWords?: SavedWord[];
  }
): Promise<OfflineLessonManifest> {
  const signal = options?.signal;
  const refresh = Boolean(options?.refresh);
  const reportProgress = (
    stage: OfflineDownloadStage,
    stageLabel: string,
    completedSteps: number,
    totalSteps: number,
    percent: number
  ) => {
    options?.onProgress?.({
      lessonId: item.id,
      stage,
      stageLabel,
      completedSteps,
      totalSteps,
      percent: Math.max(0, Math.min(100, Math.round(percent))),
    });
  };

  const checkAborted = () => {
    if (signal?.aborted) {
      throw new DOMException("Offline download canceled", "AbortError");
    }
  };

  checkAborted();
  const db = await openOfflineDB();
  if (!db) {
    throw new Error("IndexedDB is not available in this browser.");
  }

  // Stage 1: Resolve full lesson sync payload
  reportProgress("resolving_lesson", "Loading lesson data...", 0, 1, 5);

  let syncData: AppSyncData | undefined = !refresh
    ? item.cachedSyncData || (await getCachedSyncDataFromIDB(item.id))
    : undefined;

  if (!syncData || !syncData.currentDocument) {
    if (item.url && item.url.trim()) {
      const { data: rawJson } = await fetchCloudBackupFile(item.url.trim(), {
        signal,
        timeoutMs: 25000,
      });
      const validation = validateAndHydrateBackup(
        rawJson,
        item.name.trim(),
        item.description?.trim()
      );
      if (!validation.isValid || !validation.hydratedSyncData) {
        throw new Error(validation.error || "Cloud lesson failed validation.");
      }
      syncData = validation.hydratedSyncData;
      const resolvedMp3Url =
        item.mp3Url || syncData.mp3Url || syncData.currentDocument?.mp3Url;
      if (syncData.currentDocument) {
        syncData.currentDocument.mp3Url = resolvedMp3Url;
        syncData.currentDocument.cloudUrl = item.url.trim();
      }
      syncData.mp3Url = resolvedMp3Url;

      await saveCachedSyncDataToIDB(item.id, syncData);
      updateCloudRegistryItem(item.id, {
        ...(resolvedMp3Url ? { mp3Url: resolvedMp3Url } : {}),
        sentenceCount: validation.sentenceCount,
        vocabCount: validation.vocabCount,
        compoundCount: validation.compoundCount,
        cachedSyncData: syncData,
      });
    } else {
      syncData = item.cachedSyncData || (await getCachedSyncDataFromIDB(item.id));
    }
  }

  checkAborted();

  if (!syncData?.currentDocument) {
    throw new Error("No lesson content available to download for offline use.");
  }

  const doc = syncData.currentDocument;
  const sentences: Sentence[] = Array.isArray(doc.sentences) ? doc.sentences : [];
  const lessonSavedWords = collectLessonSavedWords(syncData, sentences, options?.activeSavedWords);
  const mp3RawUrls = collectLessonMp3Urls(item, syncData);

  // Build translation targets (existing + missing)
  const existingTranslationsToPersist: Record<string, string> = {};
  const missingTranslationTexts: string[] = [];
  const seenMissingTransKeys = new Set<string>();
  const allLessonTranslationKeys = new Set<string>();

  const registerKnownOrMissing = async (rawText?: string, embeddedTranslation?: string) => {
    const cleanText = (rawText || "").trim();
    if (!cleanText || !/[\u4e00-\u9fa5]/.test(cleanText)) return;
    const normKey = normalizeOfflineTranslationKey(cleanText);
    if (!normKey) return;
    allLessonTranslationKeys.add(normKey);

    const cleanEmbedded = (embeddedTranslation || "").trim();
    if (
      cleanEmbedded &&
      cleanEmbedded !== "Mandarin Character" &&
      cleanEmbedded !== "Mandarin Word" &&
      cleanEmbedded !== cleanText
    ) {
      existingTranslationsToPersist[cleanText] = cleanEmbedded;
      if (!refresh) return;
    }

    const memCached = translationService.getCached(cleanText);
    if (
      memCached &&
      memCached !== "Mandarin Character" &&
      memCached !== "Mandarin Word" &&
      memCached !== cleanText
    ) {
      existingTranslationsToPersist[cleanText] = memCached;
      if (!refresh) return;
    }

    const idbCached = await idbGet<OfflineTranslationRecord>(db, STORE_TRANSLATIONS, normKey);
    if (idbCached?.translation) {
      existingTranslationsToPersist[cleanText] = idbCached.translation;
      if (!refresh) return;
    }

    if (!seenMissingTransKeys.has(normKey)) {
      seenMissingTransKeys.add(normKey);
      missingTranslationTexts.push(cleanText);
    }
  };

  for (const s of sentences) {
    await registerKnownOrMissing(s.text, s.englishTranslation || s.translation);
    const words =
      Array.isArray(s.words) && s.words.length > 0 ? s.words : segmentMandarinText(s.text);
    for (const w of words) {
      await registerKnownOrMissing(w.char, w.meaning);
    }
  }

  for (const sw of lessonSavedWords) {
    await registerKnownOrMissing(sw.word, sw.englishTranslation || sw.meaning);
  }

  // Build Example Phrases tasks: 1 per sentence + saved vocabulary words appearing in or attached to lesson
  interface PhraseTask {
    cacheKey: string;
    wordAliasKey?: string;
    sentenceText: string;
    pinyin?: string;
    targetWord: string;
  }

  const phraseTasks: PhraseTask[] = [];
  const seenPhraseKeys = new Set<string>();

  for (const s of sentences) {
    const cleanSent = (s.text || "").trim();
    if (!cleanSent || !/[\u4e00-\u9fa5]/.test(cleanSent)) continue;
    const cacheKey = normalizeOfflineExampleKey(cleanSent, "");
    if (!seenPhraseKeys.has(cacheKey)) {
      seenPhraseKeys.add(cacheKey);
      phraseTasks.push({
        cacheKey,
        sentenceText: cleanSent,
        pinyin: s.pinyin,
        targetWord: "",
      });
    }
  }

  for (const sw of lessonSavedWords) {
    const vw = sw.word.trim();
    if (!vw) continue;
    const matchingSentence = sentences.find((s) => (s.text || "").includes(vw));
    const contextText = (matchingSentence?.text || sw.sentenceContext || vw).trim();
    if (!contextText) continue;
    const cacheKey = normalizeOfflineExampleKey(contextText, vw);
    if (!seenPhraseKeys.has(cacheKey)) {
      seenPhraseKeys.add(cacheKey);
      phraseTasks.push({
        cacheKey,
        wordAliasKey: `word:::${vw}`,
        sentenceText: contextText,
        pinyin: matchingSentence?.pinyin || sw.pinyin,
        targetWord: vw,
      });
    }
  }

  let failedItemsCount = 0;
  let lastError: string | undefined;

  const totalUnits =
    Math.max(1, mp3RawUrls.length) +
    Math.max(1, missingTranslationTexts.length) +
    Math.max(1, phraseTasks.length);
  let completedUnits = 0;

  const computePercent = () => 15 + (completedUnits / Math.max(1, totalUnits)) * 83;

  // Stage 2: Download all MP3 files into IndexedDB
  const cachedMp3Keys: string[] = [];
  let mp3TotalBytes = 0;

  if (mp3RawUrls.length > 0) {
    for (let i = 0; i < mp3RawUrls.length; i++) {
      checkAborted();
      const rawUrl = mp3RawUrls[i];
      const streamableUrl = canonicalAudioKey(rawUrl);
      reportProgress(
        "downloading_mp3",
        `Downloading audio (${i + 1}/${mp3RawUrls.length})...`,
        i,
        mp3RawUrls.length,
        computePercent()
      );

      try {
        let blob: Blob | null = null;
        if (!refresh) {
          blob = await getOfflineMp3Blob(rawUrl);
        }
        if (!blob) {
          const res = await fetch(streamableUrl, { signal });
          if (!res.ok) {
            throw new Error(`Audio fetch failed (${res.status})`);
          }
          const downloadedBlob = await res.blob();
          if (downloadedBlob.size === 0 || downloadedBlob.type.includes("text/html")) {
            throw new Error("Downloaded audio file was empty or invalid HTML.");
          }
          blob = downloadedBlob;
          const record: OfflineMp3Record = {
            key: streamableUrl,
            rawUrl,
            streamableUrl,
            blob,
            mimeType: blob.type || "audio/mpeg",
            sizeBytes: blob.size,
            updatedAt: Date.now(),
          };
          await idbPut(db, STORE_MP3_BLOBS, record);
        }
        cachedMp3Keys.push(streamableUrl);
        mp3TotalBytes += blob.size;
      } catch (err: any) {
        if (err?.name === "AbortError") throw err;
        failedItemsCount += 1;
        lastError = err?.message || "Failed to download MP3 audio.";
      }
      completedUnits += 1;
    }
  } else {
    completedUnits += 1;
  }

  checkAborted();

  // Stage 3: Pre-fetch missing sentence & word translations and persist all to IDB
  if (Object.keys(existingTranslationsToPersist).length > 0) {
    translationService.setCacheBatch(existingTranslationsToPersist);
    await saveOfflineTranslationsBatch(existingTranslationsToPersist);
  }

  if (missingTranslationTexts.length > 0) {
    reportProgress(
      "fetching_translations",
      `Fetching missing translations (0/${missingTranslationTexts.length})...`,
      0,
      missingTranslationTexts.length,
      computePercent()
    );

    const CHUNK = 30;
    let processedTrans = 0;
    for (let i = 0; i < missingTranslationTexts.length; i += CHUNK) {
      checkAborted();
      const slice = missingTranslationTexts.slice(i, i + CHUNK);
      try {
        const translatedMap = await translationService.translateBatch(slice);
        if (translatedMap && Object.keys(translatedMap).length > 0) {
          await saveOfflineTranslationsBatch(translatedMap);
        }
      } catch (err: any) {
        if (err?.name === "AbortError") throw err;
        failedItemsCount += slice.length;
        lastError = err?.message || "Some translations could not be fetched.";
      }
      processedTrans += slice.length;
      completedUnits += slice.length;
      reportProgress(
        "fetching_translations",
        `Fetching missing translations (${processedTrans}/${missingTranslationTexts.length})...`,
        processedTrans,
        missingTranslationTexts.length,
        computePercent()
      );
    }
  } else {
    completedUnits += 1;
  }

  checkAborted();

  // Stage 4: Pre-fetch Example Phrases (1 per sentence + saved vocabulary words)
  const cachedExampleKeys = new Set<string>();
  const pendingPhraseTasks: PhraseTask[] = [];

  for (const task of phraseTasks) {
    if (!refresh) {
      const existing = await idbGet<OfflineExamplePhraseRecord>(
        db,
        STORE_EXAMPLE_PHRASES,
        task.cacheKey
      );
      if (existing?.data && Array.isArray(existing.data.phrases) && existing.data.phrases.length > 0) {
        cachedExampleKeys.add(task.cacheKey);
        if (task.wordAliasKey) cachedExampleKeys.add(task.wordAliasKey);
        completedUnits += 1;
        continue;
      }
    }
    pendingPhraseTasks.push(task);
  }

  if (pendingPhraseTasks.length > 0) {
    const CONCURRENCY = 3;
    let nextIdx = 0;
    let completedPhrases = phraseTasks.length - pendingPhraseTasks.length;

    const worker = async () => {
      while (nextIdx < pendingPhraseTasks.length) {
        checkAborted();
        const current = pendingPhraseTasks[nextIdx++];
        try {
          const res = await fetch("/api/gemini/generate-example-phrases", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal,
            body: JSON.stringify({
              sentenceText: current.sentenceText,
              pinyin: current.pinyin,
              targetWord: current.targetWord,
            }),
          });
          const payload = await res.json().catch(() => ({}));
          if (!res.ok || !payload?.success || !payload?.data) {
            throw new Error(payload?.error || `Example phrases failed (${res.status})`);
          }
          await saveOfflineExamplePhrases(
            current.sentenceText,
            current.targetWord,
            payload.data,
            Boolean(current.wordAliasKey)
          );
          cachedExampleKeys.add(current.cacheKey);
          if (current.wordAliasKey) {
            cachedExampleKeys.add(current.wordAliasKey);
          }
        } catch (err: any) {
          if (err?.name === "AbortError") throw err;
          failedItemsCount += 1;
          lastError = err?.message || "Some example phrases could not be cached.";
        } finally {
          completedPhrases += 1;
          completedUnits += 1;
          reportProgress(
            "fetching_example_phrases",
            `Pre-fetching Example Phrases (${completedPhrases}/${phraseTasks.length})...`,
            completedPhrases,
            phraseTasks.length,
            computePercent()
          );
        }
      }
    };

    const workers = Array.from({ length: Math.min(CONCURRENCY, pendingPhraseTasks.length) }, () =>
      worker()
    );
    await Promise.all(workers);
  } else if (phraseTasks.length === 0) {
    completedUnits += 1;
  }

  checkAborted();

  // Stage 5: Save Offline Manifest
  reportProgress("finalizing", "Finalizing offline package...", 1, 1, 99);

  const manifest: OfflineLessonManifest = {
    lessonId: item.id,
    lessonName: item.name || doc.title || "Untitled Lesson",
    status: failedItemsCount > 0 ? "partial" : "ready",
    downloadedAt: Date.now(),
    mp3Urls: cachedMp3Keys,
    mp3Count: cachedMp3Keys.length,
    mp3TotalBytes,
    translationKeys: Array.from(allLessonTranslationKeys),
    translationCount: allLessonTranslationKeys.size,
    examplePhraseKeys: Array.from(cachedExampleKeys),
    examplePhraseCount: cachedExampleKeys.size,
    failedItemsCount,
    ...(lastError ? { lastError } : {}),
  };

  await idbPut(db, STORE_MANIFESTS, manifest);
  reportProgress("finalizing", "Offline Ready", 1, 1, 100);
  dispatchOfflineCacheUpdated(item.id, "cached");

  return manifest;
}
