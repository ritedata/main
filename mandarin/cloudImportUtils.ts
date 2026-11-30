import { AppSyncData } from "../components/QuickSyncModal";
import { TextDocument, Sentence, SavedWord, CustomCompoundEntry } from "../types";
import { parseMandarinText } from "./pinyinUtils";
import { segmentMandarinText } from "./mandarinSegmentation";
import { pinyin as getPinyinPro } from "pinyin-pro";
import { parseMmSsToSeconds, formatSecondsToMmSsDec } from "./audioSyncUtils";
import { RuleBasedOverride, isSingleCharacterHanzi } from "./ruleBasedDictionary";

export interface TransformedCloudUrlInfo {
  originalUrl: string;
  transformedUrl: string;
  provider: "google_drive" | "dropbox" | "onedrive" | "github" | "direct" | "unknown";
  providerLabel: string;
  fileId?: string;
  isTransformed: boolean;
}

/**
 * Validates and normalizes an external lesson source / reference URL.
 * Allows empty values (returns { url: undefined }), prepends https:// when protocol is omitted,
 * and rejects dangerous or invalid URLs.
 */
export function normalizeExternalReferenceUrl(raw?: string): { url?: string; error?: string } {
  const trimmed = (raw || "").trim();
  if (!trimmed) {
    return { url: undefined };
  }

  // Reject unsafe protocols explicitly
  if (/^(javascript|data|vbscript|file):/i.test(trimmed)) {
    return { error: "Source URL must use http:// or https://." };
  }

  const candidate = !/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed)
    ? `https://${trimmed}`
    : trimmed;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { error: "Source URL must use http:// or https://." };
    }
    if (!parsed.hostname || !parsed.hostname.includes(".")) {
      return { error: "Please enter a valid web URL (e.g. https://example.com/lesson)." };
    }
    return { url: candidate };
  } catch {
    return { error: "Please enter a valid web URL (e.g. https://example.com/lesson)." };
  }
}

/**
 * Returns a safe http/https href for rendering external source links, or null if unsafe/invalid.
 */
export function getSafeExternalHref(raw?: string): string | null {
  const res = normalizeExternalReferenceUrl(raw);
  return res.url || null;
}

/**
 * Transforms shared cloud links (Google Drive, Dropbox, OneDrive, GitHub) to direct raw download endpoints.
 */
export function transformCloudUrl(rawUrl: string): TransformedCloudUrlInfo {
  let trimmed = (rawUrl || "").trim();
  if (!trimmed) {
    return {
      originalUrl: "",
      transformedUrl: "",
      provider: "unknown",
      providerLabel: "Empty URL",
      isTransformed: false,
    };
  }

  // Auto-normalize: Prepend https:// if protocol is omitted and not a relative API path
  if (!/^https?:\/\//i.test(trimmed) && !trimmed.startsWith("/")) {
    trimmed = `https://${trimmed}`;
  }

  // 1. Google Drive Transformation
  if (trimmed.includes("drive.google.com") || trimmed.includes("docs.google.com")) {
    const fileIdMatch =
      trimmed.match(/\/file\/d\/([a-zA-Z0-9_-]+)/i) ||
      trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/i);

    const fileId = fileIdMatch ? fileIdMatch[1] : undefined;

    if (fileId) {
      return {
        originalUrl: trimmed,
        transformedUrl: `https://drive.google.com/uc?export=download&id=${fileId}`,
        provider: "google_drive",
        providerLabel: "Google Drive",
        fileId,
        isTransformed: true,
      };
    }

    return {
      originalUrl: trimmed,
      transformedUrl: trimmed,
      provider: "google_drive",
      providerLabel: "Google Drive",
      isTransformed: false,
    };
  }

  // 2. Dropbox Transformation
  if (trimmed.includes("dropbox.com")) {
    let directUrl = trimmed;

    // Replace dl=0 with dl=1
    if (directUrl.includes("dl=0")) {
      directUrl = directUrl.replace(/([?&])dl=0/g, "$1dl=1");
    } else if (!directUrl.includes("dl=1")) {
      directUrl = directUrl.includes("?") ? `${directUrl}&dl=1` : `${directUrl}?dl=1`;
    }

    // Switch hostname to direct user content host for faster streaming
    directUrl = directUrl.replace("www.dropbox.com", "dl.dropboxusercontent.com");

    return {
      originalUrl: trimmed,
      transformedUrl: directUrl,
      provider: "dropbox",
      providerLabel: "Dropbox",
      isTransformed: true,
    };
  }

  // 3. GitHub & GitHub Gist Transformation
  if (trimmed.includes("github.com") && trimmed.includes("/blob/")) {
    const directUrl = trimmed
      .replace("github.com", "raw.githubusercontent.com")
      .replace("/blob/", "/");
    return {
      originalUrl: trimmed,
      transformedUrl: directUrl,
      provider: "github",
      providerLabel: "GitHub (Raw File)",
      isTransformed: true,
    };
  }

  if (trimmed.includes("gist.github.com") && !trimmed.endsWith("/raw")) {
    return {
      originalUrl: trimmed,
      transformedUrl: `${trimmed.replace(/\/$/, "")}/raw`,
      provider: "github",
      providerLabel: "GitHub Gist (Raw Stream)",
      isTransformed: true,
    };
  }

  // 4. Microsoft OneDrive Transformation
  if (trimmed.includes("1drv.ms") || trimmed.includes("onedrive.live.com")) {
    let directUrl = trimmed;
    if (!directUrl.includes("download=1")) {
      directUrl = directUrl.includes("?") ? `${directUrl}&download=1` : `${directUrl}?download=1`;
    }
    return {
      originalUrl: trimmed,
      transformedUrl: directUrl,
      provider: "onedrive",
      providerLabel: "OneDrive (Direct Download)",
      isTransformed: true,
    };
  }

  // 5. Direct or other HTTP/HTTPS JSON link
  return {
    originalUrl: trimmed,
    transformedUrl: trimmed,
    provider: "direct",
    providerLabel: "Direct Remote URL",
    isTransformed: false,
  };
}

/**
 * Appends a cache-busting timestamp parameter to a URL to ensure fresh content is fetched.
 */
export function appendCacheBuster(url: string, paramName: string = "t"): string {
  if (!url) return url;
  const timestamp = Date.now();
  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}${paramName}=${timestamp}`;
}

/**
 * Resolves an audio URL to a reliable streamable endpoint.
 * Remote URLs (Google Drive, Dropbox, OneDrive, external HTTP/HTTPS) are routed
 * through the server-side audio streaming proxy `/api/proxy-audio` to bypass
 * CORS, CORP (Cross-Origin-Resource-Policy: same-site), mixed-content restrictions,
 * and media codec errors caused by octet-stream MIME types or virus scan interstitial pages.
 */
export function getStreamableAudioUrl(rawUrl?: string): string {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) return "";

  // Data URLs, Blobs, or already proxied endpoints can be used directly
  if (
    trimmed.startsWith("blob:") ||
    trimmed.startsWith("data:") ||
    trimmed.startsWith("/api/proxy-audio") ||
    trimmed.startsWith("/api/stream-audio")
  ) {
    return trimmed;
  }

  // Relative local file paths on same origin
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }

  // Route through proxy to ensure correct audio/mpeg MIME type, byte range headers, and CORS bypass
  return `/api/proxy-audio?url=${encodeURIComponent(trimmed)}`;
}

export interface ValidationReport {
  isValid: boolean;
  error?: string;
  lessonName: string;
  description: string;
  sentenceCount: number;
  wordCount: number;
  vocabCount: number;
  compoundCount: number;
  hasAudioSettings: boolean;
  hydratedSyncData?: AppSyncData;
}

/**
 * Validates a parsed JSON backup object and hydrates it into full AppSyncData
 */
export function validateAndHydrateBackup(
  rawJson: any,
  userInputLessonName?: string,
  userInputDescription?: string
): ValidationReport {
  if (!rawJson || (typeof rawJson !== "object" && !Array.isArray(rawJson))) {
    return {
      isValid: false,
      error: "Invalid JSON format: Cloud file must be a JSON object or array.",
      lessonName: "",
      description: "",
      sentenceCount: 0,
      wordCount: 0,
      vocabCount: 0,
      compoundCount: 0,
      hasAudioSettings: false,
    };
  }

  let baseDoc: any = null;
  let rawSentences: any[] = [];
  let rawSavedWords: any[] = [];
  let rawCompounds: any[] = [];
  let rawStarred: any[] = [];
  let rawTranslationCache: Record<string, string> = {};

  // Helper to extract vocabulary entries from various key conventions (vocabulary_entries, savedWords, etc.)
  const extractRawVocab = (obj: any): any[] => {
    if (!obj || typeof obj !== "object") return [];
    if (Array.isArray(obj.vocabulary_entries)) return obj.vocabulary_entries;
    if (Array.isArray(obj.vocabularyEntries)) return obj.vocabularyEntries;
    if (Array.isArray(obj.vocabulary)) return obj.vocabulary;
    if (Array.isArray(obj.vocab_entries)) return obj.vocab_entries;
    if (Array.isArray(obj.vocab)) return obj.vocab;
    if (Array.isArray(obj.savedWords)) return obj.savedWords;
    if (Array.isArray(obj.saved_words)) return obj.saved_words;
    if (
      Array.isArray(obj.words) &&
      obj.words.length > 0 &&
      (obj.words[0]?.word || obj.words[0]?.pinyin || obj.words[0]?.meaning || obj.words[0]?.definition)
    ) {
      return obj.words;
    }
    return [];
  };

  const topLevelVocab = extractRawVocab(rawJson);
  const docLevelVocab = extractRawVocab(rawJson.currentDocument);
  const discoveredVocab = topLevelVocab.length > 0 ? topLevelVocab : docLevelVocab;

  // Case 1: Standard MandarinFlow AppSyncData full backup or structured lesson object
  if (
    rawJson.currentDocument ||
    rawJson.savedWords ||
    rawJson.vocabulary_entries ||
    rawJson.vocabularyEntries ||
    rawJson.vocabulary ||
    rawJson.vocab_entries ||
    rawJson.vocab ||
    rawJson.sentences ||
    rawJson.version ||
    discoveredVocab.length > 0
  ) {
    baseDoc = rawJson.currentDocument || null;
    rawSentences = baseDoc?.sentences || rawJson.sentences || [];
    rawSavedWords = discoveredVocab;
    rawCompounds =
      rawJson.customCompoundEntries ||
      rawJson.compound_dictionary ||
      rawJson.compoundDictionary ||
      rawJson.customCompoundWords ||
      rawJson.wordBoundaryMetadata?.customCompoundList ||
      rawJson.compounds ||
      [];
    rawStarred = rawJson.starredSentences || rawJson.starredSentenceIds || [];
    rawTranslationCache = rawJson.translationCache || {};
  }
  // Case 2: Direct TextDocument object
  else if (rawJson.sentences && Array.isArray(rawJson.sentences)) {
    baseDoc = rawJson;
    rawSentences = rawJson.sentences;
    rawCompounds =
      rawJson.customCompoundEntries ||
      rawJson.compound_dictionary ||
      rawJson.compoundDictionary ||
      rawJson.customCompoundWords ||
      rawJson.wordBoundaryMetadata?.customCompoundList ||
      rawJson.compounds ||
      [];
    rawSavedWords = discoveredVocab;
    rawStarred = rawJson.starredSentences || rawJson.starredSentenceIds || [];
    rawTranslationCache = rawJson.translationCache || {};
  }
  // Case 3: Lesson format with rawText or content
  else if (typeof rawJson.rawText === "string" || typeof rawJson.content === "string") {
    const textContent = rawJson.rawText || rawJson.content;
    rawSentences = parseMandarinText(textContent);
    baseDoc = {
      title: rawJson.title || rawJson.lessonName || "Cloud Lesson",
      rawText: textContent,
      sentences: rawSentences,
    };
    rawCompounds =
      rawJson.customCompoundEntries ||
      rawJson.compound_dictionary ||
      rawJson.compoundDictionary ||
      rawJson.customCompoundWords ||
      rawJson.wordBoundaryMetadata?.customCompoundList ||
      rawJson.compounds ||
      [];
    rawSavedWords = discoveredVocab;
    rawStarred = rawJson.starredSentences || rawJson.starredSentenceIds || [];
    rawTranslationCache = rawJson.translationCache || {};
  }
  // Case 4: Top-level Array of sentences or vocabulary items
  else if (Array.isArray(rawJson)) {
    if (rawJson.length === 0) {
      return {
        isValid: false,
        error: "Backup file is an empty array.",
        lessonName: "",
        description: "",
        sentenceCount: 0,
        wordCount: 0,
        vocabCount: 0,
        compoundCount: 0,
        hasAudioSettings: false,
      };
    }

    const firstItem = rawJson[0];
    if (firstItem && (firstItem.text || firstItem.words || firstItem.chinese) && !firstItem.meaning && !firstItem.definition) {
      rawSentences = rawJson;
    } else if (
      firstItem &&
      (firstItem.word ||
        firstItem.pinyin ||
        firstItem.meaning ||
        firstItem.definition ||
        firstItem.vocab ||
        firstItem.simplified ||
        firstItem.character)
    ) {
      rawSavedWords = rawJson;
    } else {
      return {
        isValid: false,
        error: "Schema validation failed: Array items do not match Mandarin sentences or vocabulary format.",
        lessonName: "",
        description: "",
        sentenceCount: 0,
        wordCount: 0,
        vocabCount: 0,
        compoundCount: 0,
        hasAudioSettings: false,
      };
    }
  } else {
    return {
      isValid: false,
      error: "Schema validation failed: Could not find document, sentences, or vocabulary in the cloud JSON file.",
      lessonName: "",
      description: "",
      sentenceCount: 0,
      wordCount: 0,
      vocabCount: 0,
      compoundCount: 0,
      hasAudioSettings: false,
    };
  }

  // Derive final lesson name:
  // User input takes highest priority; otherwise backup internal name; fallback to "Cloud Lesson"
  const resolvedLessonName =
    (userInputLessonName && userInputLessonName.trim()) ||
    (baseDoc && baseDoc.title && baseDoc.title.trim()) ||
    (rawJson.lessonName && String(rawJson.lessonName).trim()) ||
    (rawJson.title && String(rawJson.title).trim()) ||
    "Cloud Lesson";

  // Derive final description
  const resolvedDescription =
    (userInputDescription && userInputDescription.trim()) ||
    (baseDoc && baseDoc.description && String(baseDoc.description).trim()) ||
    (rawJson.description && String(rawJson.description).trim()) ||
    "";

  // Build translation map from sentences and saved words
  const translationMap: Record<string, string> = { ...rawTranslationCache };

  // Resolve audio timing sources from rawJson
  const rawAudioSync = rawJson.audioSync || rawJson.audio_sync;
  const rawAudioTimeMap = rawJson.audioStartTimeMap || rawJson.audio_start_time_map || {};
  const rawTimestampsList: any[] = Array.isArray(rawAudioSync?.timestamps)
    ? rawAudioSync.timestamps
    : Array.isArray(rawJson.timestamps)
    ? rawJson.timestamps
    : [];

  const resolvedMp3Url =
    (typeof rawAudioSync?.mp3Url === "string" && rawAudioSync.mp3Url.trim()) ||
    (typeof rawJson.mp3Url === "string" && rawJson.mp3Url.trim()) ||
    (typeof baseDoc?.mp3Url === "string" && baseDoc.mp3Url.trim()) ||
    undefined;

  const resolvedSourceUrl =
    (typeof rawJson.sourceUrl === "string" && rawJson.sourceUrl.trim()) ||
    (typeof rawJson.lessonSourceUrl === "string" && rawJson.lessonSourceUrl.trim()) ||
    (typeof rawJson.source_url === "string" && rawJson.source_url.trim()) ||
    (typeof rawJson.referenceUrl === "string" && rawJson.referenceUrl.trim()) ||
    (typeof rawJson.reference_url === "string" && rawJson.reference_url.trim()) ||
    (typeof baseDoc?.sourceUrl === "string" && baseDoc.sourceUrl.trim()) ||
    (typeof baseDoc?.lessonSourceUrl === "string" && baseDoc.lessonSourceUrl.trim()) ||
    (typeof baseDoc?.source_url === "string" && baseDoc.source_url.trim()) ||
    (typeof baseDoc?.referenceUrl === "string" && baseDoc.referenceUrl.trim()) ||
    undefined;

  // Sanitize sentences
  const sanitizedSentences: Sentence[] = rawSentences.map((sent: any, idx: number) => {
    const text =
      sent.text ||
      (Array.isArray(sent.words) ? sent.words.map((w: any) => w.char || w.word || "").join("") : "") ||
      `Sentence ${idx + 1}`;

    const translation =
      sent.englishTranslation ||
      sent.translation ||
      sent.english ||
      translationMap[text] ||
      undefined;

    if (translation) {
      translationMap[text] = translation;
    }

    const words =
      Array.isArray(sent.words) && sent.words.length > 0
        ? sent.words
        : text
        ? segmentMandarinText(text)
        : [];

    const sentencePinyin =
      sent.pinyin ||
      (Array.isArray(words) ? words.map((w: any) => w.pinyin || "").join(" ").trim() : "");

    const staticImportIndex =
      sent.import_index !== undefined && sent.import_index !== null && !isNaN(Number(sent.import_index))
        ? Number(sent.import_index) <= 0
          ? Number(sent.import_index) + 1
          : Number(sent.import_index)
        : sent.importIndex !== undefined && sent.importIndex !== null && !isNaN(Number(sent.importIndex))
        ? Number(sent.importIndex) <= 0
          ? Number(sent.importIndex) + 1
          : Number(sent.importIndex)
        : typeof sent.index === "number" && !isNaN(sent.index)
        ? sent.index + 1
        : idx + 1;

    // Resolve audioStartTime for sentence
    let audioStartTime: number | undefined =
      typeof sent.audioStartTime === "number" ? sent.audioStartTime : undefined;

    if (audioStartTime === undefined && rawAudioTimeMap) {
      if (typeof rawAudioTimeMap[sent.id] === "number") {
        audioStartTime = rawAudioTimeMap[sent.id];
      } else if (typeof rawAudioTimeMap[String(idx)] === "number") {
        audioStartTime = rawAudioTimeMap[String(idx)];
      }
    }

    if (audioStartTime === undefined && rawTimestampsList.length > 0) {
      const matched = rawTimestampsList.find(
        (t: any) =>
          t &&
          (t.sentenceId === sent.id ||
            t.sentenceIndex === idx ||
            t.index === idx ||
            (text && t.text === text))
      );
      if (matched) {
        if (typeof matched.audioStartTime === "number") {
          audioStartTime = matched.audioStartTime;
        } else if (matched.minutes !== undefined && matched.seconds !== undefined) {
          audioStartTime = parseMmSsToSeconds(String(matched.minutes), String(matched.seconds));
        } else if (typeof matched.formattedTime === "string") {
          const parts = matched.formattedTime.split(":");
          if (parts.length === 2) {
            audioStartTime = parseMmSsToSeconds(parts[0], parts[1]);
          }
        }
      }
    }

    return {
      id: sent.id || `cloud-sent-${idx}-${Date.now()}`,
      index: idx,
      import_index: staticImportIndex,
      importIndex: staticImportIndex,
      text,
      pinyin: sentencePinyin,
      words,
      translation,
      englishTranslation: translation,
      notes: sent.notes || undefined,
      isStarred: Boolean(sent.isStarred),
      isMuted: Boolean(sent.isMuted),
      excludeFromQuiz: Boolean(sent.excludeFromQuiz || sent.exclude_from_quiz),
      isTagged: Boolean(sent.isTagged || sent.is_tagged),
      is_tagged: Boolean(sent.isTagged || sent.is_tagged),
      chapterNumber: sent.chapterNumber || undefined,
      classNumber: sent.classNumber || undefined,
      audioStartTime: typeof audioStartTime === "number" ? audioStartTime : undefined,
    };
  });

  // Calculate word count
  let totalWordCount = 0;
  sanitizedSentences.forEach((s) => {
    totalWordCount += s.words ? s.words.length : 0;
  });

  // Sanitize Saved Words / Vocabulary Entries
  const sanitizedSavedWords: SavedWord[] = Array.isArray(rawSavedWords)
    ? rawSavedWords
        .map((w: any, idx: number): SavedWord | null => {
          if (!w) return null;
          if (typeof w === "string") {
            const wordText = w.trim();
            if (!wordText) return null;
            const pinyinVal = getPinyinPro(wordText);
            const en = translationMap[wordText] || "Mandarin Word";
            return {
              id: `vocab-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
              word: wordText,
              pinyin: pinyinVal,
              meaning: en,
              englishTranslation: en,
              dateAdded: Date.now(),
              sourceDocumentId: (baseDoc && baseDoc.id) || undefined,
              documentId: (baseDoc && baseDoc.id) || undefined,
              lessonId: (baseDoc && baseDoc.id) || undefined,
              lessonName: resolvedLessonName,
              enabled: true,
              isEnabled: true,
            };
          }

          const wordText = String(
            w.word ||
              w.chinese ||
              w.simplified ||
              w.text ||
              w.hanzi ||
              w.character ||
              w.vocab ||
              ""
          ).trim();
          if (!wordText) return null;

          const en =
            w.englishTranslation ||
            w.meaning ||
            w.translation ||
            w.definition ||
            w.english ||
            translationMap[wordText] ||
            "Mandarin Word";

          const pinyinVal = String(
            w.pinyin || (wordText ? getPinyinPro(wordText) : "")
          ).trim();

          return {
            id: w.id || `vocab-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
            word: wordText,
            pinyin: pinyinVal,
            meaning: en,
            englishTranslation: en,
            sentenceContext: w.sentenceContext ? String(w.sentenceContext) : undefined,
            notes: w.notes ? String(w.notes).trim() : undefined,
            enabled: w.enabled !== false && (w as any).isEnabled !== false,
            isEnabled: w.enabled !== false && (w as any).isEnabled !== false,
            sourceDocumentId:
              w.sourceDocumentId ||
              w.documentId ||
              w.lessonId ||
              (baseDoc && baseDoc.id) ||
              undefined,
            documentId:
              w.documentId ||
              w.sourceDocumentId ||
              w.lessonId ||
              (baseDoc && baseDoc.id) ||
              undefined,
            lessonId:
              w.lessonId ||
              w.sourceDocumentId ||
              w.documentId ||
              (baseDoc && baseDoc.id) ||
              undefined,
            lessonName: w.lessonName || resolvedLessonName,
            dateAdded: typeof w.dateAdded === "number" ? w.dateAdded : Date.now(),
          };
        })
        .filter((w): w is SavedWord => w !== null)
    : [];

  // Populate translation map with any vocabulary meanings
  sanitizedSavedWords.forEach((vw) => {
    if (vw.word && vw.meaning && vw.meaning !== "Mandarin Word" && !translationMap[vw.word]) {
      translationMap[vw.word] = vw.meaning;
    }
  });

  // Collect any bundled word-level quiz exclusions across supported backup shapes
  const rawQuizExcludedSet = new Set<string>();
  const rawSingleCharRuleExcludedSet = new Set<string>();
  const rawExclusionSources = [
    rawJson.quizExcludedWords,
    rawJson.quiz_excluded_words,
    rawJson.excludedCompoundWords,
    rawJson.excluded_compound_words,
    rawJson.excludedWords,
    rawJson.excluded_words,
    rawJson.wordBoundaryMetadata?.quizExcludedWords,
    rawJson.wordBoundaryMetadata?.excludedCompoundWords,
  ];
  for (const src of rawExclusionSources) {
    if (Array.isArray(src)) {
      for (const w of src) {
        if (typeof w === "string" && w.trim()) {
          const clean = w.trim();
          if (isSingleCharacterHanzi(clean)) {
            rawSingleCharRuleExcludedSet.add(clean);
          } else {
            rawQuizExcludedSet.add(clean);
          }
        }
      }
    }
  }

  const rawSingleCharSources = [
    rawJson.quizExcludedSingleCharRules,
    rawJson.quiz_excluded_single_char_rules,
  ];
  for (const src of rawSingleCharSources) {
    if (Array.isArray(src)) {
      for (const ch of src) {
        if (typeof ch === "string" && isSingleCharacterHanzi(ch)) {
          rawSingleCharRuleExcludedSet.add(ch.trim());
        }
      }
    }
  }

  // Sanitize Rule-Based Dictionary Overrides while strictly preserving single-char excludeFromQuiz flags
  const rawRuleOverridesList = Array.isArray(rawJson.ruleBasedOverrides)
    ? rawJson.ruleBasedOverrides
    : Array.isArray(rawJson.rule_based_overrides)
    ? rawJson.rule_based_overrides
    : Array.isArray(rawJson.ruleBasedRules)
    ? rawJson.ruleBasedRules
    : [];

  const sanitizedRuleOverridesMap = new Map<string, RuleBasedOverride>();
  for (const item of rawRuleOverridesList) {
    if (!item || !item.hanzi) continue;
    const cleanHanzi = String(item.hanzi).trim();
    if (!cleanHanzi) continue;
    const isSingleChar = isSingleCharacterHanzi(cleanHanzi);
    const isQuizExcluded =
      isSingleChar &&
      Boolean(
        item.excludeFromQuiz === true ||
        item.excludeFromQuiz === "true" ||
        item.exclude_from_quiz === true ||
        item.exclude_from_quiz === "true" ||
        rawSingleCharRuleExcludedSet.has(cleanHanzi)
      );
    if (isQuizExcluded) {
      rawSingleCharRuleExcludedSet.add(cleanHanzi);
    }
    const cleanEnglish = (item.english || item.translation)
      ? String(item.english || item.translation).trim()
      : undefined;
    sanitizedRuleOverridesMap.set(cleanHanzi, {
      id: item.id || `rule-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      hanzi: cleanHanzi,
      pinyin: item.pinyin ? String(item.pinyin).trim() : undefined,
      english: cleanEnglish,
      translation: cleanEnglish,
      enabled: item.enabled !== false,
      excludeFromQuiz: isQuizExcluded,
      category: item.category ? String(item.category).trim() : undefined,
      notes: item.notes ? String(item.notes).trim() : undefined,
      createdAt: typeof item.createdAt === "number" ? item.createdAt : Date.now(),
      updatedAt: typeof item.updatedAt === "number" ? item.updatedAt : undefined,
    });
  }
  for (const excludedCh of rawSingleCharRuleExcludedSet) {
    if (!sanitizedRuleOverridesMap.has(excludedCh)) {
      sanitizedRuleOverridesMap.set(excludedCh, {
        id: `rule-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        hanzi: excludedCh,
        enabled: true,
        excludeFromQuiz: true,
        createdAt: Date.now(),
      });
    }
  }
  const sanitizedRuleBasedOverrides = Array.from(sanitizedRuleOverridesMap.values());
  const quizExcludedSingleCharRulesList = Array.from(rawSingleCharRuleExcludedSet);

  // Sanitize Compound Entries while strictly preserving excludeFromQuiz flags
  const sanitizedCompoundsMap = new Map<string, CustomCompoundEntry>();
  if (Array.isArray(rawCompounds)) {
    for (const item of rawCompounds) {
      if (!item) continue;
      if (typeof item === "string") {
        const cleanWord = item.trim();
        if (!cleanWord) continue;
        const isExcluded = rawQuizExcludedSet.has(cleanWord);
        if (isExcluded) rawQuizExcludedSet.add(cleanWord);
        const existing = sanitizedCompoundsMap.get(cleanWord);
        if (existing) {
          if (isExcluded) existing.excludeFromQuiz = true;
        } else {
          sanitizedCompoundsMap.set(cleanWord, {
            id: `cc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            word: cleanWord,
            enabled: true,
            isEnabled: true,
            excludeFromQuiz: isExcluded,
            isUserManual: true,
            createdAt: Date.now(),
          });
        }
        continue;
      }

      const cleanWord = String(item.word || "").trim();
      if (!cleanWord) continue;
      const isEnabled =
        item.is_enabled !== undefined
          ? Boolean(item.is_enabled) && String(item.is_enabled) !== "false"
          : item.isEnabled !== undefined
          ? Boolean(item.isEnabled) && String(item.isEnabled) !== "false"
          : item.enabled !== undefined
          ? Boolean(item.enabled) && String(item.enabled) !== "false"
          : true;
      const isQuizExcluded = Boolean(
        item.excludeFromQuiz === true ||
        item.excludeFromQuiz === "true" ||
        item.exclude_from_quiz === true ||
        item.exclude_from_quiz === "true" ||
        item.isQuizExcluded === true ||
        item.isQuizExcluded === "true" ||
        item.quizExcluded === true ||
        item.quizExcluded === "true" ||
        rawQuizExcludedSet.has(cleanWord)
      );
      if (isQuizExcluded) {
        rawQuizExcludedSet.add(cleanWord);
      }

      const rawRefCandidate =
        typeof item.referenceUrl === "string"
          ? item.referenceUrl
          : typeof item.reference_url === "string"
          ? item.reference_url
          : undefined;
      const sanitizedRefUrl = rawRefCandidate
        ? normalizeExternalReferenceUrl(rawRefCandidate).url
        : undefined;

      const existing = sanitizedCompoundsMap.get(cleanWord);
      if (existing) {
        if (isQuizExcluded) existing.excludeFromQuiz = true;
        if (!existing.pinyin && item.pinyin) existing.pinyin = String(item.pinyin).trim();
        if (!existing.englishTranslation && item.englishTranslation) {
          existing.englishTranslation = String(item.englishTranslation).trim();
        }
        if (!existing.notes && item.notes) existing.notes = String(item.notes);
        if (!existing.referenceUrl && sanitizedRefUrl) existing.referenceUrl = sanitizedRefUrl;
      } else {
        sanitizedCompoundsMap.set(cleanWord, {
          id: item.id || `cc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          word: cleanWord,
          pinyin: item.pinyin ? String(item.pinyin).trim() : undefined,
          englishTranslation: item.englishTranslation ? String(item.englishTranslation).trim() : undefined,
          notes: item.notes ? String(item.notes) : undefined,
          referenceUrl: sanitizedRefUrl,
          enabled: isEnabled,
          isEnabled: isEnabled,
          is_enabled: isEnabled,
          excludeFromQuiz: isQuizExcluded,
          isUserManual: true,
          createdAt: typeof item.createdAt === "number" ? item.createdAt : Date.now(),
          updatedAt: typeof item.updatedAt === "number" ? item.updatedAt : undefined,
        });
      }
    }
  }

  // Ensure any word in quizExcludedWords that wasn't already in sanitizedCompounds is preserved as an entry
  for (const excludedWord of rawQuizExcludedSet) {
    if (excludedWord.length >= 2 && !sanitizedCompoundsMap.has(excludedWord)) {
      sanitizedCompoundsMap.set(excludedWord, {
        id: `cc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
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

  const sanitizedCompounds: CustomCompoundEntry[] = Array.from(sanitizedCompoundsMap.values());
  const quizExcludedWordsList = Array.from(rawQuizExcludedSet);

  // Assemble full TextDocument
  const fullDocument: TextDocument = {
    id: (baseDoc && baseDoc.id) || `doc-${Date.now()}`,
    title: resolvedLessonName,
    description: resolvedDescription,
    mp3Url: resolvedMp3Url,
    sourceUrl: resolvedSourceUrl,
    rawText:
      (baseDoc && baseDoc.rawText) ||
      sanitizedSentences.map((s) => s.text).join("\n"),
    sentences: sanitizedSentences,
    createdAt: (baseDoc && baseDoc.createdAt) || Date.now(),
    hskLevel: (baseDoc && baseDoc.hskLevel) || rawJson.hskLevel || undefined,
    isUserUploaded: true,
    isCloudImported: true,
  };

  const docTimestamps = sanitizedSentences
    .filter((s) => typeof s.audioStartTime === "number")
    .map((s, sIdx) => ({
      sentenceId: s.id,
      sentenceIndex: sIdx,
      text: s.text,
      audioStartTime: s.audioStartTime,
      formattedTime: formatSecondsToMmSsDec(s.audioStartTime),
    }));

  const docTimeMap = sanitizedSentences.reduce(
    (acc: Record<string, number>, s, sIdx) => {
      if (typeof s.audioStartTime === "number") {
        acc[s.id] = s.audioStartTime;
        acc[String(sIdx)] = s.audioStartTime;
      }
      return acc;
    },
    { ...rawAudioTimeMap }
  );

  const hydratedBoundaryMetadata = rawJson.wordBoundaryMetadata
    ? {
        ...rawJson.wordBoundaryMetadata,
        quizExcludedWords: quizExcludedWordsList,
      }
    : undefined;

  const hydratedSyncData: AppSyncData = {
    version: rawJson.version || 2,
    exportedAt: new Date().toISOString(),
    savedWords: sanitizedSavedWords,
    vocabulary_entries: sanitizedSavedWords,
    vocabularyEntries: sanitizedSavedWords,
    vocabulary: sanitizedSavedWords,
    starredSentenceIds: Array.isArray(rawStarred)
      ? rawStarred.map((s: any) => (typeof s === "string" ? s : s.id))
      : [],
    starredSentences: Array.isArray(rawStarred)
      ? rawStarred.filter((s: any) => typeof s === "object" && s !== null)
      : undefined,
    lastPlayedIndex: typeof rawJson.lastPlayedIndex === "number" ? rawJson.lastPlayedIndex : 0,
    currentDocument: fullDocument,
    audioSettings: rawJson.audioSettings,
    translationCache: translationMap,
    customCompoundEntries: sanitizedCompounds,
    customCompoundWords: sanitizedCompounds.map((c) => c.word),
    quizExcludedWords: quizExcludedWordsList,
    excludedCompoundWords: quizExcludedWordsList,
    ruleBasedOverrides: sanitizedRuleBasedOverrides.length > 0 ? sanitizedRuleBasedOverrides : undefined,
    quizExcludedSingleCharRules: quizExcludedSingleCharRulesList.length > 0 ? quizExcludedSingleCharRulesList : undefined,
    dictionaryOverrides: rawJson.dictionaryOverrides || {},
    wordBoundaryMetadata: hydratedBoundaryMetadata,
    mp3Url: resolvedMp3Url,
    sourceUrl: resolvedSourceUrl,
    audioStartTimeMap: docTimeMap,
    audioSync: rawAudioSync || (resolvedMp3Url || docTimestamps.length > 0 ? {
      mp3Url: resolvedMp3Url,
      timestamps: docTimestamps,
    } : undefined),
    chapterModifications: Array.isArray(rawJson.chapterModifications)
      ? rawJson.chapterModifications
      : undefined,
    permanentChapterLogs: Array.isArray(rawJson.permanentChapterLogs)
      ? rawJson.permanentChapterLogs
      : undefined,
  };

  return {
    isValid: true,
    lessonName: resolvedLessonName,
    description: resolvedDescription,
    sentenceCount: sanitizedSentences.length,
    wordCount: totalWordCount,
    vocabCount: sanitizedSavedWords.length,
    compoundCount: sanitizedCompounds.length,
    hasAudioSettings: !!rawJson.audioSettings,
    hydratedSyncData,
  };
}

/**
 * Downloads a remote cloud backup file using the server proxy with client-side fallback
 * strictly enforced by a 10-second timeout to prevent infinite loading loops.
 */
export async function fetchCloudBackupFile(
  cloudUrl: string,
  options?: { signal?: AbortSignal; timeoutMs?: number }
): Promise<{
  data: any;
  transformedUrl: string;
  source: "server_proxy" | "direct_fetch";
}> {
  const { transformedUrl } = transformCloudUrl(cloudUrl);
  const timeoutMs = options?.timeoutMs ?? 10000;

  // Internal abort controller combining caller's signal and 10s timeout
  const abortController = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    abortController.abort();
  }, timeoutMs);

  if (options?.signal) {
    options.signal.addEventListener("abort", () => {
      abortController.abort();
    });
  }

  try {
    // 1. Try server-side proxy route (bypasses CORS restrictions on Google Drive / Dropbox)
    try {
      const proxyResp = await fetch(`/api/fetch-cloud-backup?t=${Date.now()}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-cache, no-store, must-revalidate",
          Pragma: "no-cache",
          Expires: "0",
        },
        cache: "no-store",
        body: JSON.stringify({ url: cloudUrl }),
        signal: abortController.signal,
      });

      if (proxyResp.ok) {
        const result = await proxyResp.json();
        if (result.success && result.data) {
          clearTimeout(timer);
          return {
            data: result.data,
            transformedUrl: result.transformedUrl || transformedUrl,
            source: "server_proxy",
          };
        }
        throw new Error(result.error || "Server proxy returned error");
      }

      const errData = await proxyResp.json().catch(() => ({}));
      if (errData.error) {
        throw new Error(errData.error);
      }
    } catch (proxyError: any) {
      if (timedOut) {
        throw new Error(`Cloud download timed out after ${Math.round(timeoutMs / 1000)} seconds. Request aborted.`);
      }
      if (proxyError?.name === "AbortError") {
        throw proxyError;
      }
      console.warn("Server proxy fetch failed or unavailable, attempting direct fetch fallback...", proxyError);
    }

    if (abortController.signal.aborted) {
      throw new Error(`Cloud download timed out after ${Math.round(timeoutMs / 1000)} seconds.`);
    }

    // 2. Direct fetch fallback (works for CORS-enabled links or raw endpoints)
    const directFetchUrl = appendCacheBuster(transformedUrl);
    const directResp = await fetch(directFetchUrl, {
      headers: {
        Accept: "application/json, text/plain, */*",
        "Cache-Control": "no-cache, no-store, must-revalidate",
        Pragma: "no-cache",
        Expires: "0",
      },
      cache: "no-store",
      signal: abortController.signal,
    });

    if (!directResp.ok) {
      throw new Error(
        `Cloud server responded with status HTTP ${directResp.status}: ${directResp.statusText}. Please verify the file is shared publicly.`
      );
    }

    const text = await directResp.text();
    const cleanedText = text.replace(/^\uFEFF/, "").trim();

    if (cleanedText.startsWith("<!DOCTYPE") || cleanedText.startsWith("<html")) {
      throw new Error(
        "The cloud link returned an HTML webpage instead of a JSON file. Ensure your Google Drive or Dropbox file link sharing is set to 'Anyone with the link can view'."
      );
    }

    try {
      const parsed = JSON.parse(cleanedText);
      clearTimeout(timer);
      return {
        data: parsed,
        transformedUrl,
        source: "direct_fetch",
      };
    } catch (parseErr: any) {
      throw new Error(`Failed to parse cloud file as JSON: ${parseErr?.message || "Syntax error"}`);
    }
  } catch (err: any) {
    clearTimeout(timer);
    if (timedOut || err?.name === "AbortError") {
      throw new Error(
        `Cloud download timed out after ${Math.round(timeoutMs / 1000)} seconds. Request aborted to eliminate infinite loading loop.`
      );
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Cloud Lesson Registry (Persistent queue & real-time import status)
// ---------------------------------------------------------------------------

export type CloudRegistryStatus = "not_imported" | "imported" | "importing" | "failed";

export interface CloudLessonRegistryItem {
  id: string;
  name: string; // Mandatory NOT NULL field in database schema
  title?: string;
  url: string; // Mandatory NOT NULL field in database schema
  mp3Url?: string; // Optional link to an MP3 audio file
  sourceUrl?: string; // Optional link to the lesson's original source / reference page
  description?: string;
  status: CloudRegistryStatus;
  createdAt: number;
  importedAt?: number;
  sentenceCount?: number;
  wordCount?: number;
  vocabCount?: number;
  compoundCount?: number;
  lastError?: string;
  cachedSyncData?: AppSyncData;
  isPinned?: boolean;
  pinnedAt?: number;
}

/**
 * Database Schema Definition:
 * Table: cloud_lesson_registry
 * -----------------------------------------------------------------------------
 * id               VARCHAR(255) PRIMARY KEY,
 * name             VARCHAR(255) NOT NULL, -- Mandatory field with NOT NULL constraint
 * title            VARCHAR(255) NOT NULL, -- Mandatory field with NOT NULL constraint
 * description      TEXT,
 * url              TEXT NOT NULL,
 * status           VARCHAR(50) DEFAULT 'not_imported',
 * created_at       TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
 * updated_at       TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
 * sentence_count   INTEGER,
 * word_count       INTEGER,
 * vocab_count      INTEGER,
 * compound_count   INTEGER,
 * is_pinned        BOOLEAN DEFAULT FALSE,
 * cached_sync_data JSONB
 * -----------------------------------------------------------------------------
 */
export const CLOUD_LESSON_REGISTRY_KEY = "cloud_lesson_registry";
export const REGISTRY_STORAGE_KEY = "mandarinflow_cloud_registry_v1";
export const CLOUD_LESSON_PINNED_IDS_STORAGE_KEY = "mandarin_cloud_lesson_pinned_ids";

/**
 * Loads the set of pinned lesson IDs from localStorage.
 */
export function loadPinnedCloudLessonIds(): Set<string> {
  try {
    if (typeof window === "undefined" || !window.localStorage) return new Set();
    const raw = localStorage.getItem(CLOUD_LESSON_PINNED_IDS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return new Set(parsed.filter((id) => typeof id === "string" && id.trim()));
      }
    }
  } catch (e) {
    console.error("Failed to load pinned cloud lessons:", e);
  }
  return new Set();
}

/**
 * Saves the set of pinned lesson IDs to localStorage.
 */
export function savePinnedCloudLessonIds(ids: Set<string>): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    localStorage.setItem(CLOUD_LESSON_PINNED_IDS_STORAGE_KEY, JSON.stringify(Array.from(ids)));
  } catch (e) {
    console.error("Failed to save pinned cloud lessons:", e);
  }
}

/**
 * Toggles the pinned status of a cloud lesson item.
 * Returns true if now pinned, false if unpinned.
 */
export function togglePinCloudLesson(id: string): boolean {
  if (!id) return false;
  const pinnedSet = loadPinnedCloudLessonIds();
  const isNowPinned = !pinnedSet.has(id);
  if (isNowPinned) {
    pinnedSet.add(id);
  } else {
    pinnedSet.delete(id);
  }
  savePinnedCloudLessonIds(pinnedSet);

  // Sync with cloud registry items in localStorage
  try {
    const registry = getCloudRegistry();
    const now = Date.now();
    let updated = false;
    const nextRegistry = registry.map((item) => {
      if (item.id === id) {
        updated = true;
        return {
          ...item,
          isPinned: isNowPinned,
          pinnedAt: isNowPinned ? now : undefined,
        };
      }
      return item;
    });
    if (updated) {
      saveCloudRegistry(nextRegistry);
    }
  } catch (err) {
    console.warn("Failed to update isPinned on registry item:", err);
  }

  return isNowPinned;
}

// In-memory cache for full lesson sync data to avoid persisting massive payloads in localStorage
const cloudLessonDataCache = new Map<string, AppSyncData>();

// IndexedDB storage for offline durable caching of full sync data without localStorage quota pressure
const CLOUD_CACHE_IDB_NAME = "mandarin_cloud_lesson_cache_v1";
const CLOUD_CACHE_IDB_STORE = "sync_data";
const CLOUD_CACHE_IDB_VERSION = 1;

function openCloudCacheDB(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !window.indexedDB) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(CLOUD_CACHE_IDB_NAME, CLOUD_CACHE_IDB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(CLOUD_CACHE_IDB_STORE)) {
          db.createObjectStore(CLOUD_CACHE_IDB_STORE, { keyPath: "id" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveCachedSyncDataToIDB(id: string, data: AppSyncData): Promise<void> {
  try {
    if (!id || !data) return;
    const db = await openCloudCacheDB();
    if (!db) return;
    const tx = db.transaction(CLOUD_CACHE_IDB_STORE, "readwrite");
    const store = tx.objectStore(CLOUD_CACHE_IDB_STORE);
    store.put({ id, data, updatedAt: Date.now() });
  } catch {
    // Non-blocking catch for IndexedDB exceptions
  }
}

export async function getCachedSyncDataFromIDB(id: string): Promise<AppSyncData | undefined> {
  try {
    if (!id) return undefined;
    if (cloudLessonDataCache.has(id)) {
      return cloudLessonDataCache.get(id);
    }
    const db = await openCloudCacheDB();
    if (!db) return undefined;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(CLOUD_CACHE_IDB_STORE, "readonly");
        const store = tx.objectStore(CLOUD_CACHE_IDB_STORE);
        const req = store.get(id);
        req.onsuccess = () => {
          const res = req.result?.data;
          if (res) {
            cloudLessonDataCache.set(id, res);
          }
          resolve(res);
        };
        req.onerror = () => resolve(undefined);
      } catch {
        resolve(undefined);
      }
    });
  } catch {
    return undefined;
  }
}

/**
 * Synchronously retrieves cached sync data from memory if present
 */
export function getCachedSyncDataSync(idOrUrl?: string): AppSyncData | undefined {
  if (!idOrUrl) return undefined;
  return cloudLessonDataCache.get(idOrUrl);
}

/**
 * Retrieves the active staging payload from all immediate staging memory / item references
 */
export function getActiveStagingPayload(
  item?: CloudLessonRegistryItem | null,
  overridePayload?: AppSyncData | null
): AppSyncData | undefined {
  if (overridePayload) return overridePayload;
  if (!item) return undefined;
  if (item.cachedSyncData) return item.cachedSyncData;
  if (item.id && cloudLessonDataCache.has(item.id)) return cloudLessonDataCache.get(item.id);
  if (item.url && cloudLessonDataCache.has(item.url)) return cloudLessonDataCache.get(item.url);
  return undefined;
}

/**
 * Metric summary dynamically calculated from active staging payload
 */
export interface PayloadContentMetrics {
  sentenceCount: number;
  vocabCount: number;
  compoundCount: number;
  wordCount?: number;
  isRecalculated: boolean;
  recalculatedAt: number;
}

/**
 * Dynamically recalculates Payload Content Status metrics (# of sentences, # of vocabulary words, and # of compounds)
 * immediately from the active staging payload or cached lesson structure.
 */
export function recalculatePayloadMetrics(
  payload?: AppSyncData | null,
  itemFallback?: CloudLessonRegistryItem | null
): PayloadContentMetrics {
  let sentenceCount = 0;
  let vocabCount = 0;
  let compoundCount = 0;
  let wordCount = 0;
  let isRecalculated = false;

  if (payload) {
    isRecalculated = true;

    // 1. Sentences (# of sentences)
    const rawSentences =
      payload.currentDocument?.sentences ||
      (payload as any).sentences ||
      (Array.isArray(payload.currentDocument) ? payload.currentDocument : null);
    if (Array.isArray(rawSentences)) {
      sentenceCount = rawSentences.length;
      rawSentences.forEach((s: any) => {
        if (Array.isArray(s?.words)) {
          wordCount += s.words.length;
        } else if (typeof s?.text === "string") {
          wordCount += s.text.length;
        }
      });
    } else if (typeof (payload as any).sentenceCount === "number") {
      sentenceCount = (payload as any).sentenceCount;
    }

    // 2. Vocabulary Words (# of vocabulary words)
    const rawVocab =
      payload.savedWords ||
      (payload as any).vocabulary_entries ||
      (payload as any).vocabularyEntries ||
      (payload as any).vocabulary;
    if (Array.isArray(rawVocab)) {
      vocabCount = rawVocab.length;
    } else if (typeof (payload as any).vocabCount === "number") {
      vocabCount = (payload as any).vocabCount;
    }

    // 3. Compounds (# of compounds)
    const rawCompounds =
      payload.customCompoundEntries ||
      payload.customCompoundWords ||
      payload.wordBoundaryMetadata?.customCompoundList ||
      (payload as any).compound_dictionary ||
      (payload as any).compoundDictionary ||
      (payload as any).compounds;
    if (Array.isArray(rawCompounds)) {
      compoundCount = rawCompounds.length;
    } else if (rawCompounds && typeof rawCompounds === "object") {
      compoundCount = Object.keys(rawCompounds).length;
    } else if (typeof (payload as any).compoundCount === "number") {
      compoundCount = (payload as any).compoundCount;
    }
  }

  // Fallback to item metadata if active payload did not supply them
  if (sentenceCount === 0 && typeof itemFallback?.sentenceCount === "number") {
    sentenceCount = itemFallback.sentenceCount;
  }
  if (vocabCount === 0 && typeof itemFallback?.vocabCount === "number") {
    vocabCount = itemFallback.vocabCount;
  }
  if (compoundCount === 0 && typeof itemFallback?.compoundCount === "number") {
    compoundCount = itemFallback.compoundCount;
  }
  if (wordCount === 0 && typeof itemFallback?.wordCount === "number") {
    wordCount = itemFallback.wordCount;
  }

  return {
    sentenceCount,
    vocabCount,
    compoundCount,
    wordCount,
    isRecalculated: isRecalculated || sentenceCount > 0 || vocabCount > 0 || compoundCount > 0,
    recalculatedAt: Date.now(),
  };
}

export async function deleteCachedSyncDataFromIDB(id: string): Promise<void> {
  try {
    if (!id) return;
    cloudLessonDataCache.delete(id);
    const db = await openCloudCacheDB();
    if (!db) return;
    const tx = db.transaction(CLOUD_CACHE_IDB_STORE, "readwrite");
    tx.objectStore(CLOUD_CACHE_IDB_STORE).delete(id);
  } catch {}
}

export async function clearAllCachedSyncDataFromIDB(): Promise<void> {
  try {
    cloudLessonDataCache.clear();
    const db = await openCloudCacheDB();
    if (!db) return;
    const tx = db.transaction(CLOUD_CACHE_IDB_STORE, "readwrite");
    tx.objectStore(CLOUD_CACHE_IDB_STORE).clear();
  } catch {}
}

/**
 * Emergency storage cleanup to reclaim localStorage quota when quota limit is approached or exceeded.
 */
function performEmergencyStorageCleanup(): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;

    // 1. Remove duplicate legacy key
    localStorage.removeItem(REGISTRY_STORAGE_KEY);

    // 2. Prune old syntax caches (keep at most 20 recent syntax cache entries)
    const syntaxKeys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (k.startsWith("mandarin_syntax_cache_v1:") || k.startsWith("syntax_cache_"))) {
        syntaxKeys.push(k);
      }
    }
    if (syntaxKeys.length > 20) {
      for (let i = 20; i < syntaxKeys.length; i++) {
        localStorage.removeItem(syntaxKeys[i]);
      }
    }

    // 3. Clear temporary or obsolete keys
    const staleKeys = [
      "mandarin_temp_backup",
      "mandarin_import_temp",
      "study_review_history",
      "mandarin_study_review_history",
    ];
    for (const key of staleKeys) {
      try {
        localStorage.removeItem(key);
      } catch {}
    }
  } catch (err) {
    console.warn("Emergency storage cleanup error:", err);
  }
}

/**
 * Sanitizes a registry item before saving to localStorage by stripping out the massive cachedSyncData
 * and ensuring cachedSyncData is safely moved to memory & IndexedDB caches.
 */
function sanitizeItemForStorage(item: CloudLessonRegistryItem): Omit<CloudLessonRegistryItem, "cachedSyncData"> {
  const { cachedSyncData, ...clean } = item;
  if (cachedSyncData) {
    if (clean.id) {
      cloudLessonDataCache.set(clean.id, cachedSyncData);
      saveCachedSyncDataToIDB(clean.id, cachedSyncData);
    }
    if (clean.url) {
      cloudLessonDataCache.set(clean.url, cachedSyncData);
    }
  }
  return clean;
}

export function getCloudRegistry(): CloudLessonRegistryItem[] {
  try {
    const rawPrimary = localStorage.getItem(CLOUD_LESSON_REGISTRY_KEY);
    const rawLegacy = localStorage.getItem(REGISTRY_STORAGE_KEY);
    const raw = rawPrimary || rawLegacy;

    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    let needsResave = false;

    // If legacy key exists, remove it to reclaim storage quota
    if (rawLegacy && rawPrimary) {
      try {
        localStorage.removeItem(REGISTRY_STORAGE_KEY);
      } catch {}
    }

    const pinnedSet = loadPinnedCloudLessonIds();
    let pinnedSetChanged = false;

    const items: CloudLessonRegistryItem[] = parsed.map((item: any) => {
      let updatedItem: CloudLessonRegistryItem = { ...item };

      // Ensure isPinned is synchronized with persistent pinnedSet
      const isPinned = pinnedSet.has(updatedItem.id) || Boolean(updatedItem.isPinned);
      updatedItem.isPinned = isPinned;
      if (isPinned && !pinnedSet.has(updatedItem.id)) {
        pinnedSet.add(updatedItem.id);
        pinnedSetChanged = true;
      }

      // If an existing item in localStorage still contains embedded cachedSyncData from older versions,
      // extract it to memory/IDB and trigger an automatic resave to clean up localStorage
      if (updatedItem.cachedSyncData) {
        if (updatedItem.id) {
          cloudLessonDataCache.set(updatedItem.id, updatedItem.cachedSyncData);
          saveCachedSyncDataToIDB(updatedItem.id, updatedItem.cachedSyncData);
        }
        if (updatedItem.url) {
          cloudLessonDataCache.set(updatedItem.url, updatedItem.cachedSyncData);
        }
        needsResave = true;
      }

      // Re-hydrate cachedSyncData from in-memory cache if available
      const cached =
        updatedItem.cachedSyncData ||
        (updatedItem.id ? cloudLessonDataCache.get(updatedItem.id) : undefined) ||
        (updatedItem.url ? cloudLessonDataCache.get(updatedItem.url) : undefined);

      if (cached) {
        updatedItem.cachedSyncData = cached;
      }

      // Calculate missing metadata counts from cached data if needed
      if (updatedItem.vocabCount === undefined && updatedItem.cachedSyncData) {
        const vocab =
          updatedItem.cachedSyncData.savedWords ||
          (updatedItem.cachedSyncData as any).vocabulary_entries ||
          (updatedItem.cachedSyncData as any).vocabularyEntries ||
          (updatedItem.cachedSyncData as any).vocabulary;
        if (Array.isArray(vocab)) {
          updatedItem.vocabCount = vocab.length;
        }
      }
      if (updatedItem.compoundCount === undefined && updatedItem.cachedSyncData) {
        const compounds =
          updatedItem.cachedSyncData.customCompoundEntries ||
          updatedItem.cachedSyncData.customCompoundWords ||
          updatedItem.cachedSyncData.wordBoundaryMetadata?.customCompoundList;
        if (Array.isArray(compounds)) {
          updatedItem.compoundCount = compounds.length;
        }
      }
      return updatedItem;
    });

    if (pinnedSetChanged) {
      savePinnedCloudLessonIds(pinnedSet);
    }

    // If we loaded from legacy key without primary, or cleaned embedded cachedSyncData, resave lightweight
    if ((rawLegacy && !rawPrimary) || needsResave) {
      saveCloudRegistry(items);
    }

    return items;
  } catch (e) {
    console.error("Failed to load cloud registry from storage:", e);
    return [];
  }
}

export function saveCloudRegistry(items: CloudLessonRegistryItem[]): void {
  try {
    // 1. Sanitize all items to ensure cachedSyncData is cached in memory/IDB and stripped from localStorage
    const sanitized = items.map(sanitizeItemForStorage);
    const serialized = JSON.stringify(sanitized);

    // 2. Always remove legacy duplicate key to immediately eliminate redundant storage usage
    try {
      localStorage.removeItem(REGISTRY_STORAGE_KEY);
    } catch {}

    // 3. Save exclusively to primary key with quota error recovery
    try {
      localStorage.setItem(CLOUD_LESSON_REGISTRY_KEY, serialized);
    } catch (writeErr: any) {
      // If quota exceeded, perform emergency cleanup of non-critical caches and retry
      if (
        writeErr?.name === "QuotaExceededError" ||
        /quota/i.test(writeErr?.message || "")
      ) {
        console.warn("Storage quota exceeded in saveCloudRegistry. Performing emergency cleanup...");
        performEmergencyStorageCleanup();

        // Retry saving minimal metadata
        const minimalItems = sanitized.map((i) => ({
          id: i.id,
          name: i.name.slice(0, 100),
          url: i.url,
          mp3Url: i.mp3Url,
          sourceUrl: i.sourceUrl,
          status: i.status,
          createdAt: i.createdAt,
          sentenceCount: i.sentenceCount,
          vocabCount: i.vocabCount,
          compoundCount: i.compoundCount,
          isPinned: i.isPinned,
          pinnedAt: i.pinnedAt,
        }));
        try {
          localStorage.setItem(CLOUD_LESSON_REGISTRY_KEY, JSON.stringify(minimalItems));
        } catch {
          // As a last-resort fallback for extreme browser storage starvation, use sessionStorage
          try {
            sessionStorage.setItem(CLOUD_LESSON_REGISTRY_KEY, JSON.stringify(minimalItems));
          } catch {}
        }
      } else {
        throw writeErr;
      }
    }

    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("cloud_registry_updated"));
    }
  } catch (e) {
    console.error("Failed to save cloud registry to storage:", e);
  }
}

export function addToCloudRegistry(
  entry: Omit<CloudLessonRegistryItem, "id" | "createdAt" | "status"> & {
    status?: CloudRegistryStatus;
    importedAt?: number;
    cachedSyncData?: AppSyncData;
  },
  allowDuplicate = true
): { item: CloudLessonRegistryItem; isUpdate: boolean } {
  const items = getCloudRegistry();
  const cleanName = (entry.name || "").trim();
  if (!cleanName) {
    throw new Error("NOT NULL constraint failed: Lesson Name is required and cannot be empty.");
  }
  const cleanUrl = (entry.url || "").trim();
  if (!cleanUrl) {
    throw new Error("NOT NULL constraint failed: Cloud Location URL is required and cannot be empty.");
  }

  // If entry contains cachedSyncData, store it in memory/IDB cache immediately
  if (entry.cachedSyncData && cleanUrl) {
    cloudLessonDataCache.set(cleanUrl, entry.cachedSyncData);
  }

  const existingIdx = allowDuplicate
    ? -1
    : items.findIndex((i) => i.url.trim().toLowerCase() === cleanUrl.toLowerCase());

  if (existingIdx >= 0) {
    // Update existing entry and bump to top
    const existing = items[existingIdx];
    const updatedItem: CloudLessonRegistryItem = {
      ...existing,
      name: cleanName || existing.name,
      description: entry.description !== undefined ? entry.description.trim() || undefined : existing.description,
      mp3Url: entry.mp3Url !== undefined ? entry.mp3Url?.trim() || undefined : existing.mp3Url,
      sourceUrl: entry.sourceUrl !== undefined ? entry.sourceUrl?.trim() || undefined : existing.sourceUrl,
      status: entry.status || existing.status,
      createdAt: Date.now(),
      importedAt: entry.status === "imported" ? Date.now() : existing.importedAt,
      sentenceCount: entry.sentenceCount !== undefined ? entry.sentenceCount : existing.sentenceCount,
      wordCount: entry.wordCount !== undefined ? entry.wordCount : existing.wordCount,
      vocabCount: entry.vocabCount !== undefined ? entry.vocabCount : existing.vocabCount,
      compoundCount: entry.compoundCount !== undefined ? entry.compoundCount : existing.compoundCount,
      cachedSyncData: entry.cachedSyncData || existing.cachedSyncData,
      lastError: undefined,
    };
    if (updatedItem.cachedSyncData) {
      cloudLessonDataCache.set(updatedItem.id, updatedItem.cachedSyncData);
      saveCachedSyncDataToIDB(updatedItem.id, updatedItem.cachedSyncData);
    }
    const withoutExisting = items.filter((_, idx) => idx !== existingIdx);
    const updated = [updatedItem, ...withoutExisting];
    saveCloudRegistry(updated);
    return { item: updatedItem, isUpdate: true };
  }

  const newItemId = `clr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const newItem: CloudLessonRegistryItem = {
    id: newItemId,
    name: cleanName,
    url: cleanUrl,
    mp3Url: entry.mp3Url?.trim() || undefined,
    sourceUrl: entry.sourceUrl?.trim() || undefined,
    description: entry.description?.trim() || undefined,
    status: entry.status || "not_imported",
    createdAt: Date.now(),
    importedAt: entry.status === "imported" ? Date.now() : undefined,
    sentenceCount: entry.sentenceCount,
    wordCount: entry.wordCount,
    vocabCount: entry.vocabCount,
    compoundCount: entry.compoundCount,
    cachedSyncData: entry.cachedSyncData,
  };

  if (newItem.cachedSyncData) {
    cloudLessonDataCache.set(newItemId, newItem.cachedSyncData);
    saveCachedSyncDataToIDB(newItemId, newItem.cachedSyncData);
  }

  const updated = [newItem, ...items];
  saveCloudRegistry(updated);
  return { item: newItem, isUpdate: false };
}

export function updateCloudRegistryItem(
  id: string,
  updates: Partial<CloudLessonRegistryItem>
): CloudLessonRegistryItem[] {
  if (updates.cachedSyncData) {
    cloudLessonDataCache.set(id, updates.cachedSyncData);
    saveCachedSyncDataToIDB(id, updates.cachedSyncData);
  }
  const items = getCloudRegistry();
  const updated = items.map((item) => (item.id === id ? { ...item, ...updates } : item));
  saveCloudRegistry(updated);
  return updated;
}

/**
 * Executes an atomic SQL UPDATE against the cloud_lesson_registry table
 * for Title, Description, and Cloud Location URL.
 * Updates both the persistent server database and in-memory application state in real time.
 */
export async function executeSqlUpdateCloudLessonRegistry(
  id: string,
  updates: {
    title?: string;
    name?: string;
    description?: string;
    url?: string;
    cachedSyncData?: AppSyncData;
    sentenceCount?: number;
    wordCount?: number;
    vocabCount?: number;
    compoundCount?: number;
    status?: CloudRegistryStatus;
    lastError?: string;
    mp3Url?: string;
    sourceUrl?: string;
  }
): Promise<{ success: boolean; item: CloudLessonRegistryItem; sql: string }> {
  const cleanTitle = (updates.title !== undefined ? updates.title : updates.name !== undefined ? updates.name : "").trim();
  if ((updates.title !== undefined || updates.name !== undefined) && !cleanTitle) {
    throw new Error("NOT NULL constraint failed: cloud_lesson_registry.name cannot be null or empty.");
  }
  const cleanDescription = updates.description !== undefined ? updates.description.trim() : undefined;
  const cleanUrl = (updates.url || "").trim();
  const now = new Date().toISOString();
  const targetId = (id || "").trim();

  const sql = `UPDATE cloud_lesson_registry SET title = '${cleanTitle.replace(/'/g, "''")}', description = '${(cleanDescription || "").replace(/'/g, "''")}', url = '${cleanUrl.replace(/'/g, "''")}', updated_at = '${now}' WHERE id = '${targetId.replace(/'/g, "''")}';`;

  console.log("[cloudImportUtils] Executing atomic SQL UPDATE:", sql);

  // 1. Immediately update client-side in-memory registry & storage in real time
  const registryUpdates: Partial<CloudLessonRegistryItem> = {
    name: cleanTitle,
    title: cleanTitle,
    description: cleanDescription,
    url: cleanUrl,
    ...(updates.mp3Url !== undefined ? { mp3Url: updates.mp3Url?.trim() || undefined } : {}),
    ...(updates.sourceUrl !== undefined ? { sourceUrl: updates.sourceUrl?.trim() || undefined } : {}),
    ...(updates.status ? { status: updates.status } : {}),
    ...(updates.sentenceCount !== undefined ? { sentenceCount: updates.sentenceCount } : {}),
    ...(updates.wordCount !== undefined ? { wordCount: updates.wordCount } : {}),
    ...(updates.vocabCount !== undefined ? { vocabCount: updates.vocabCount } : {}),
    ...(updates.compoundCount !== undefined ? { compoundCount: updates.compoundCount } : {}),
    cachedSyncData: updates.cachedSyncData,
    lastError: undefined,
  };

  const updatedItems = updateCloudRegistryItem(targetId, registryUpdates);
  const updatedItem = updatedItems.find((i) => i.id === targetId) || {
    id: targetId,
    name: cleanTitle,
    title: cleanTitle,
    description: cleanDescription,
    url: cleanUrl,
    ...(updates.mp3Url !== undefined ? { mp3Url: updates.mp3Url?.trim() || undefined } : {}),
    ...(updates.sourceUrl !== undefined ? { sourceUrl: updates.sourceUrl?.trim() || undefined } : {}),
    status: "not_imported" as CloudRegistryStatus,
    createdAt: Date.now(),
    cachedSyncData: updates.cachedSyncData,
  };

  // 2. Broadcast real-time in-memory event across all components
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("cloud_lesson_metadata_updated", {
        detail: { id: targetId, item: updatedItem, sql },
      })
    );
  }

  // 3. Atomically execute SQL UPDATE on server database table
  try {
    const response = await fetch("/api/cloud-lesson-registry/sql", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: targetId,
        title: cleanTitle,
        name: cleanTitle,
        description: cleanDescription,
        url: cleanUrl,
        mp3Url: updates.mp3Url,
        sourceUrl: updates.sourceUrl,
        sentenceCount: updates.sentenceCount,
        wordCount: updates.wordCount,
        vocabCount: updates.vocabCount,
        compoundCount: updates.compoundCount,
        sql,
      }),
    });
    if (!response.ok) {
      console.warn(`[cloudImportUtils] Server returned ${response.status} for SQL UPDATE, local persistence maintained.`);
    }
  } catch (netErr) {
    console.warn("[cloudImportUtils] Network error executing SQL UPDATE on server, local persistence maintained:", netErr);
  }

  return { success: true, item: updatedItem, sql };
}

export function deleteFromCloudRegistry(id: string): CloudLessonRegistryItem[] {
  cloudLessonDataCache.delete(id);
  deleteCachedSyncDataFromIDB(id);
  const items = getCloudRegistry();
  const updated = items.filter((item) => item.id !== id);
  saveCloudRegistry(updated);
  try {
    const pinnedSet = loadPinnedCloudLessonIds();
    if (pinnedSet.has(id)) {
      pinnedSet.delete(id);
      savePinnedCloudLessonIds(pinnedSet);
    }
  } catch {}
  return updated;
}

export function clearCloudRegistry(): void {
  try {
    cloudLessonDataCache.clear();
    clearAllCachedSyncDataFromIDB();
    localStorage.removeItem(REGISTRY_STORAGE_KEY);
    localStorage.removeItem(CLOUD_LESSON_REGISTRY_KEY);
    localStorage.removeItem(CLOUD_LESSON_PINNED_IDS_STORAGE_KEY);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("cloud_registry_updated"));
    }
  } catch (e) {
    console.error("Failed to clear cloud registry:", e);
  }
}

export interface CloudRegistryExportPayload {
  format: "cloud-registry";
  version: 1;
  exportedAt: string;
  total: number;
  registry: Array<{
    name: string;
    url: string;
    mp3Url?: string;
    sourceUrl?: string;
    description?: string;
    status?: CloudRegistryStatus;
    createdAt?: number;
    sentenceCount?: number;
    vocabCount?: number;
    compoundCount?: number;
  }>;
}

/**
 * Transforms an audio URL (e.g. Google Drive, Dropbox, OneDrive) into a direct streaming link
 */
export function formatAudioUrl(url?: string): string {
  if (!url) return "";
  const trimmed = url.trim();
  if (!trimmed) return "";
  const res = transformCloudUrl(trimmed);
  return res.transformedUrl || trimmed;
}

/**
 * Exports exclusively the Cloud Lesson URL/Name registry list as JSON string (.cloud-registry.json).
 * Isolated from the main database backup.
 */
export function exportCloudRegistryToJson(): string {
  const items = getCloudRegistry();
  const payload: CloudRegistryExportPayload = {
    format: "cloud-registry",
    version: 1,
    exportedAt: new Date().toISOString(),
    total: items.length,
    registry: items.map((i) => ({
      name: i.name,
      url: i.url,
      mp3Url: i.mp3Url,
      sourceUrl:
        i.sourceUrl ||
        i.cachedSyncData?.sourceUrl ||
        i.cachedSyncData?.currentDocument?.sourceUrl ||
        undefined,
      description: i.description,
      status: i.status,
      createdAt: i.createdAt,
      sentenceCount: i.sentenceCount,
      vocabCount: i.vocabCount,
      compoundCount: i.compoundCount,
      isPinned: Boolean(i.isPinned),
      pinnedAt: i.pinnedAt,
    })),
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Imports exclusively a Cloud Lesson URL/Name registry list from a .cloud-registry.json or JSON file.
 * Isolated from the main database restore.
 */
export function importCloudRegistryFromJson(jsonContent: string): {
  success: boolean;
  count: number;
  error?: string;
  updatedItems?: CloudLessonRegistryItem[];
} {
  try {
    const data = JSON.parse(jsonContent);
    let candidateItems: any[] = [];

    if (Array.isArray(data)) {
      candidateItems = data;
    } else if (data && typeof data === "object") {
      if (Array.isArray(data.registry)) {
        candidateItems = data.registry;
      } else if (Array.isArray(data.items)) {
        candidateItems = data.items;
      } else if (Array.isArray(data.lessons)) {
        candidateItems = data.lessons;
      } else {
        return {
          success: false,
          count: 0,
          error: "Invalid file format. Expected a .cloud-registry.json file with a 'registry' list of cloud lessons.",
        };
      }
    } else {
      return {
        success: false,
        count: 0,
        error: "Unrecognized file structure.",
      };
    }

    const validEntries = candidateItems.filter(
      (entry) =>
        entry &&
        typeof entry === "object" &&
        typeof entry.url === "string" &&
        entry.url.trim().length > 0
    );

    if (validEntries.length === 0) {
      return {
        success: false,
        count: 0,
        error: "No valid cloud lesson URLs found in the file.",
      };
    }

    const currentRegistry = getCloudRegistry();
    const mergedList = [...currentRegistry];
    const pinnedSet = loadPinnedCloudLessonIds();
    let pinnedSetChanged = false;

    for (const entry of validEntries) {
      const cleanUrl = entry.url.trim();
      const cleanName =
        (typeof entry.name === "string" && entry.name.trim()) || "Untitled Cloud Lesson";
      const cleanDesc =
        typeof entry.description === "string" && entry.description.trim()
          ? entry.description.trim()
          : undefined;
      const cleanMp3Url =
        typeof entry.mp3Url === "string" && entry.mp3Url.trim()
          ? entry.mp3Url.trim()
          : undefined;
      const rawEntrySourceUrl =
        (typeof entry.sourceUrl === "string" && entry.sourceUrl.trim()) ||
        (typeof entry.lessonSourceUrl === "string" && entry.lessonSourceUrl.trim()) ||
        (typeof entry.source_url === "string" && entry.source_url.trim()) ||
        (typeof entry.referenceUrl === "string" && entry.referenceUrl.trim()) ||
        (typeof entry.reference_url === "string" && entry.reference_url.trim()) ||
        "";
      const cleanSourceUrl = rawEntrySourceUrl || undefined;

      const existingIdx = mergedList.findIndex(
        (i) => i.url.trim().toLowerCase() === cleanUrl.toLowerCase()
      );

      const entryIsPinned = Boolean(entry.isPinned);

      if (existingIdx >= 0) {
        const existing = mergedList[existingIdx];
        const isPinned = entry.isPinned !== undefined ? entryIsPinned : Boolean(existing.isPinned);
        if (isPinned && !pinnedSet.has(existing.id)) {
          pinnedSet.add(existing.id);
          pinnedSetChanged = true;
        } else if (entry.isPinned === false && pinnedSet.has(existing.id)) {
          pinnedSet.delete(existing.id);
          pinnedSetChanged = true;
        }

        mergedList[existingIdx] = {
          ...existing,
          name: cleanName || existing.name,
          description: cleanDesc !== undefined ? cleanDesc : existing.description,
          mp3Url: cleanMp3Url !== undefined ? cleanMp3Url : existing.mp3Url,
          sourceUrl: cleanSourceUrl !== undefined ? cleanSourceUrl : existing.sourceUrl,
          isPinned,
          pinnedAt: typeof entry.pinnedAt === "number" ? entry.pinnedAt : existing.pinnedAt,
        };
      } else {
        const newItemId = `clr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        if (entryIsPinned) {
          pinnedSet.add(newItemId);
          pinnedSetChanged = true;
        }

        const newItem: CloudLessonRegistryItem = {
          id: newItemId,
          name: cleanName,
          url: cleanUrl,
          mp3Url: cleanMp3Url,
          sourceUrl: cleanSourceUrl,
          description: cleanDesc,
          status: "not_imported",
          createdAt: typeof entry.createdAt === "number" ? entry.createdAt : Date.now(),
          sentenceCount: typeof entry.sentenceCount === "number" ? entry.sentenceCount : undefined,
          vocabCount: typeof entry.vocabCount === "number" ? entry.vocabCount : undefined,
          compoundCount: typeof entry.compoundCount === "number" ? entry.compoundCount : undefined,
          isPinned: entryIsPinned,
          pinnedAt: typeof entry.pinnedAt === "number" ? entry.pinnedAt : (entryIsPinned ? Date.now() : undefined),
        };
        mergedList.unshift(newItem);
      }
    }

    if (pinnedSetChanged) {
      savePinnedCloudLessonIds(pinnedSet);
    }

    saveCloudRegistry(mergedList);
    return {
      success: true,
      count: validEntries.length,
      updatedItems: mergedList,
    };
  } catch (err: any) {
    return {
      success: false,
      count: 0,
      error: `Failed to parse registry file: ${err?.message || "Invalid JSON"}`,
    };
  }
}

