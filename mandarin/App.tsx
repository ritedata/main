import React, { useState, useEffect, useCallback, useRef } from "react";
import { Navbar } from "./components/Navbar";
import { TextReaderView } from "./components/TextReaderView";
import { TxtUploaderModal } from "./components/TxtUploaderModal";
import { VoiceSettingsModal } from "./components/VoiceSettingsModal";
import { WordLookupModal } from "./components/WordLookupModal";
import { TextAnalysisDrawer } from "./components/TextAnalysisDrawer";
import { VocabularyDrawer } from "./components/VocabularyDrawer";
import { ReviewLaterDrawer } from "./components/ReviewLaterDrawer";
import { PronunciationStudio } from "./components/PronunciationStudio";
import { QuickSyncModal, AppSyncData } from "./components/QuickSyncModal";
import { CloudLessonImportModal } from "./components/CloudLessonImportModal";
import { CustomCompoundDictionaryModal } from "./components/CustomCompoundDictionaryModal";
import { AboutModal } from "./components/AboutModal";
import { VocabularyExportModal } from "./components/VocabularyExportModal";
import { VocabularyImportModal } from "./components/VocabularyImportModal";
import { PracticeModeModal, buildPracticeQuestions, clearWordsQuizUsedHistory, clearSentenceTestHistory } from "./components/PracticeModeModal";
import { AudioSyncSetupModal } from "./components/AudioSyncSetupModal";
import { RearrangeCardsModal } from "./components/RearrangeCardsModal";
import { RuleBasedOverridesModal } from "./components/RuleBasedOverridesModal";
import { ChapterModificationsBanner } from "./components/ChapterModificationsBanner";
import { ActiveChangesScreen } from "./components/ActiveChangesScreen";
import {
  applyRuleBasedOverridesToSentences,
  getRuleBasedOverrides,
  mergeImportedRuleBasedOverrides,
  reloadRuleBasedOverridesFromStorage,
  isSingleCharacterHanzi,
  RuleBasedOverride,
  RULE_BASED_STORAGE_KEY,
  RULE_BASED_UPDATED_EVENT,
} from "./utils/ruleBasedDictionary";
import {
  trackChapterModification,
  clearChapterModifications,
  clearPermanentChapterChangeLogs,
  clearAllActiveChangesDatabase,
  saveChapterModifications,
  setChapterModifications,
  setPermanentChapterChangeLogs,
  OPEN_CHAPTER_MODS_DETAIL_EVENT,
} from "./utils/chapterChangesTracker";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { logHistoryEvent, logLastSentenceUpdate, clearAllStudyReviewHistory } from "./utils/systemHistory";
import {
  clearCloudRegistry,
  clearAllCachedSyncDataFromIDB,
  CloudLessonRegistryItem,
  CLOUD_LESSON_REGISTRY_KEY,
  REGISTRY_STORAGE_KEY,
  CLOUD_LESSON_PINNED_IDS_STORAGE_KEY,
} from "./utils/cloudImportUtils";
import { getActiveLessonMp3Url } from "./utils/audioSyncUtils";
import {
  executeAsyncChunkedImport,
  captureDatabaseSnapshot,
  executeDatabaseRollback,
  IMPORT_TIMEOUT_MS,
} from "./utils/importBackgroundWorker";

import {
  TextDocument,
  Sentence,
  WordItem,
  AudioSettings,
  SavedWord,
  StarredSentence,
  TextAnalysis,
  CustomCompoundEntry,
  CompoundDictLaunchContext,
} from "./types";
import {
  parseMandarinText,
  refreshAllSentencesCompounds,
  segmentMandarinText,
  convertToPinyin,
  sentenceContainsSavedWord,
  applyPinyinToWords,
  getToneNumber,
} from "./utils/pinyinUtils";
import {
  registerCustomCompoundWords,
  registerDictionaryOverrides,
  registerSavedVocabularyWords,
  getCustomCompoundEntries,
  importCustomCompoundEntries,
  mergeImportedCompoundQuizExclusions,
  clearAllCustomCompoundEntries,
  deleteCustomCompoundWord,
  rebuildSegmentationEngine,
} from "./utils/mandarinSegmentation";
import { translationService } from "./utils/translationService";
import { ttsEngine } from "./utils/speechSynthesis";
import { updateCustomCompoundTranslation, getCustomCompoundEntryByWord } from "./utils/mandarinDictionary";
import { isSentenceMuted, isSentenceExcludedFromQuiz } from "./utils/properNounUtils";

export default function App() {
  // Dark Mode Theme State (Defaults to dark mode, persists user preference)
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    try {
      const savedTheme = localStorage.getItem("mandarin_theme");
      if (savedTheme === "light") return false;
      return true;
    } catch {
      return true;
    }
  });
  const [refreshNotification, setRefreshNotification] = useState<string | null>(null);

  // Global toast notification event listener for real-time app events
  useEffect(() => {
    const handleToast = (e: any) => {
      const msg = typeof e.detail === "string" ? e.detail : e.detail?.message;
      if (msg) {
        setRefreshNotification(msg);
        setTimeout(() => setRefreshNotification(null), 5000);
      }
    };
    window.addEventListener("app_toast_notification" as any, handleToast);
    return () => window.removeEventListener("app_toast_notification" as any, handleToast);
  }, []);

  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add("dark");
      localStorage.setItem("mandarin_theme", "dark");
    } else {
      document.documentElement.classList.remove("dark");
      localStorage.setItem("mandarin_theme", "light");
    }
  }, [isDarkMode]);

  // Active Document State - Initialized synchronously so the app displays immediately on startup
  const [activeDoc, setActiveDoc] = useState<TextDocument>(() => {
    let initialStarredList: StarredSentence[] = [];
    let initialSavedVocabList: SavedWord[] = [];
    try {
      const storedStarred = localStorage.getItem("mandarin_starred_sentences");
      if (storedStarred) {
        initialStarredList = JSON.parse(storedStarred);
      }
    } catch {}
    try {
      const storedSaved = localStorage.getItem("mandarin_saved_vocab");
      if (storedSaved) {
        initialSavedVocabList = JSON.parse(storedSaved);
      }
    } catch {}

    const isStarredCheck = (sentId: string, chineseText: string, docId?: string, sentObj?: Sentence): boolean => {
      const isSavedVocab = sentObj ? sentenceContainsSavedWord(sentObj, initialSavedVocabList) : false;
      if (isSavedVocab) return true;
      return initialStarredList.some(
        (s) => s.id === sentId || (s.text === chineseText && (!s.documentId || !docId || s.documentId === docId))
      );
    };

    const initialTaggedIds = (() => {
      try {
        const stored = localStorage.getItem("mandarin_tagged_sentence_ids");
        return new Set<string>(stored ? JSON.parse(stored) : []);
      } catch {
        return new Set<string>();
      }
    })();

    try {
      const storedLastDoc = localStorage.getItem("mandarin_last_uploaded_doc");
      if (storedLastDoc) {
        const parsedDoc: TextDocument = JSON.parse(storedLastDoc);

        if (parsedDoc && Array.isArray(parsedDoc.sentences) && parsedDoc.sentences.length > 0) {
          // Re-segment word tokens using latest compound role words & dictionary while preserving each sentence's persisted state (IDs, text, pinyin, notes, translations, categories, isMuted, isStarred, isTagged)
          const mergedSentences: Sentence[] = parsedDoc.sentences.map((oldSent, idx) => {
            const chineseText =
              oldSent.text ||
              (oldSent.words && oldSent.words.length > 0
                ? oldSent.words.map((w) => w.char).join("")
                : "");
            const resegmentedWords = chineseText ? segmentMandarinText(chineseText) : oldSent.words;
            const hasSavedWord = sentenceContainsSavedWord(oldSent, initialSavedVocabList);
            const isStarred =
              Boolean(oldSent.isStarred) ||
              hasSavedWord ||
              isStarredCheck(oldSent.id, chineseText, parsedDoc.id, oldSent);
            const isTagged =
              Boolean(oldSent.isTagged || (oldSent as any).is_tagged) ||
              (oldSent.id ? initialTaggedIds.has(oldSent.id) : false) ||
              initialTaggedIds.has(`sent-${idx}-${chineseText}`);

            const staticImportIndex =
              oldSent.import_index !== undefined && oldSent.import_index !== null && !isNaN(Number(oldSent.import_index))
                ? Number(oldSent.import_index) <= 0
                  ? Number(oldSent.import_index) + 1
                  : Number(oldSent.import_index)
                : oldSent.importIndex !== undefined && oldSent.importIndex !== null && !isNaN(Number(oldSent.importIndex))
                ? Number(oldSent.importIndex) <= 0
                  ? Number(oldSent.importIndex) + 1
                  : Number(oldSent.importIndex)
                : typeof oldSent.index === "number" && !isNaN(oldSent.index)
                ? oldSent.index + 1
                : idx + 1;

            return {
              ...oldSent,
              id: oldSent.id || `sent-${idx}-${chineseText}`,
              index: idx,
              import_index: staticImportIndex,
              importIndex: staticImportIndex,
              text: chineseText,
              pinyin: oldSent.pinyin || convertToPinyin(chineseText),
              words: resegmentedWords && resegmentedWords.length > 0 ? resegmentedWords : oldSent.words,
              chapterNumber: oldSent.chapterNumber,
              classNumber: oldSent.classNumber,
              notes: oldSent.notes,
              translation: oldSent.translation,
              englishTranslation: oldSent.englishTranslation,
              isStarred,
              starredByVocab: hasSavedWord,
              manualStar: oldSent.manualStar,
              isMuted: Boolean(oldSent.isMuted),
              excludeFromQuiz: Boolean(
                oldSent.excludeFromQuiz ||
                (oldSent as any).exclude_from_quiz ||
                (oldSent as any).isQuizExcluded
              ),
              isTagged,
              is_tagged: isTagged,
            };
          });

          // Clear stale cleared flag since we have successfully rehydrated a persisted document
          try {
            localStorage.removeItem("mandarin_doc_cleared");
          } catch {}

          return {
            ...parsedDoc,
            rawText: mergedSentences.map((s) => s.text).join("\n"),
            sentences: mergedSentences,
          };
        } else if (parsedDoc && Array.isArray(parsedDoc.sentences)) {
          return {
            ...parsedDoc,
            rawText: "",
            sentences: [],
          };
        }
      }

      // Secondary fallback: rehydrate from local sentences database if active document is not cached
      const storedSentences = localStorage.getItem("mandarin_sentences") || localStorage.getItem("sentences");
      if (storedSentences) {
        const parsedSentences = JSON.parse(storedSentences);
        if (Array.isArray(parsedSentences) && parsedSentences.length > 0) {
          const rawText = parsedSentences.map((s: any) => s.text || "").join("\n");
          try {
            localStorage.removeItem("mandarin_doc_cleared");
          } catch {}
          return {
            id: `doc-rehydrated-${Date.now()}`,
            title: "Restored Document",
            sentences: parsedSentences,
            rawText,
            createdAt: Date.now(),
          };
        }
      }
    } catch (e) {
      console.error("Failed to restore last uploaded document from localStorage", e);
    }

    const isDocCleared = (() => {
      try {
        return localStorage.getItem("mandarin_doc_cleared") === "true";
      } catch {
        return false;
      }
    })();

    if (isDocCleared) {
      return null;
    }

    // Default to unseeded empty state - guides user to Cloud Lesson Import
    return null;
  });

  // Audio & Reader Settings - strictly preserves user preferences without resetting speed or parameters
  const [audioSettings, setAudioSettings] = useState<AudioSettings>(() => {
    try {
      const userChoseManualOff =
        localStorage.getItem("mandarin_auto_bypass_compound_conflict_manual_choice") === "false";

      const stored = localStorage.getItem("mandarin_audio_settings");
      if (stored) {
        const parsed = JSON.parse(stored);
        const validRate = typeof parsed.rate === "number" && !isNaN(parsed.rate) ? parsed.rate : 0.75;
        return {
          ...parsed,
          rate: validRate,
          preservePitch: parsed.preservePitch ?? true,
          quizCardsPerSession:
            typeof parsed.quizCardsPerSession === "number" && parsed.quizCardsPerSession > 0
              ? parsed.quizCardsPerSession
              : 10,
          // Always ON by default (true) unless user explicitly turned it off via manual choice
          autoBypassCompoundConflict: userChoseManualOff ? false : true,
        };
      }
    } catch (e) {
      console.warn("Failed to load audioSettings from localStorage", e);
    }
    return {
      voiceName: "",
      mandarinGender: "auto",
      englishVoiceName: "",
      englishGender: "auto",
      rate: 0.75,
      pitch: 1.0,
      preservePitch: true,
      volume: 1.0,
      pinyinDisplay: "below",
      pinyinFontSize: "base",
      compactSentenceFontSize: "base",
      toneColoring: false,
      autoAdvance: true,
      sentencePauseDuration: 2,
      sentenceLoopCount: 1,
      recordingLanguage: "zh-CN",
      quizCardsPerSession: 10,
      autoBypassCompoundConflict: true,
    };
  });

  useEffect(() => {
    try {
      localStorage.setItem("mandarin_audio_settings", JSON.stringify(audioSettings));
    } catch (e) {
      console.error("Failed to persist audioSettings to localStorage", e);
    }
  }, [audioSettings]);

  // Saved Vocabulary State
  const [savedWords, setSavedWords] = useState<SavedWord[]>(() => {
    try {
      const stored = localStorage.getItem("mandarin_saved_vocab");
      if (!stored) return [];
      const parsed = JSON.parse(stored);
      return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
    } catch {
      return [];
    }
  });

  // Rehydrate SQLite saved_vocabulary and merge with client state on mount
  useEffect(() => {
    fetch("/api/vocabulary")
      .then((res) => res.json())
      .then((data) => {
        if (data?.success && Array.isArray(data.words) && data.words.length > 0) {
          setSavedWords((prev) => {
            const map = new Map<string, SavedWord>();
            (prev || []).forEach((w) => {
              if (w && w.word) map.set(w.word, w);
            });
            data.words.forEach((w: SavedWord) => {
              if (w && w.word) {
                map.set(w.word, { ...map.get(w.word), ...w });
              }
            });
            return Array.from(map.values());
          });
        }
      })
      .catch((err) => {
        console.warn("[SQLite Sync] Vocabulary check:", err);
      });
  }, []);

  useEffect(() => {
    try {
      if (Array.isArray(savedWords)) {
        localStorage.setItem("mandarin_saved_vocab", JSON.stringify(savedWords));
        if (savedWords.length > 0) {
          const wordList = savedWords
            .filter(Boolean)
            .map((w) => (typeof w.word === "string" ? w.word : (w.word as any)?.char || String(w.word || "")))
            .filter(Boolean);
          registerSavedVocabularyWords(wordList);
        }
      }
    } catch (e) {
      console.error("Failed to persist savedWords to localStorage", e);
    }
  }, [savedWords]);

  // Starred Sentences for Review Later
  const [starredSentences, setStarredSentences] = useState<StarredSentence[]>(() => {
    try {
      const stored = localStorage.getItem("mandarin_starred_sentences");
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem("mandarin_starred_sentences", JSON.stringify(starredSentences));
    } catch (e) {
      console.error("Failed to persist starredSentences to localStorage", e);
    }
  }, [starredSentences]);

  const isInitialMount = useRef(true);
  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      if (activeDoc) {
        try {
          localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(activeDoc));
          if (Array.isArray(activeDoc.sentences) && activeDoc.sentences.length > 0) {
            localStorage.setItem("mandarin_sentences", JSON.stringify(activeDoc.sentences));
          }
        } catch (e) {
          console.error("Failed to persist activeDoc to localStorage", e);
        }
      }
      return;
    }

    try {
      if (activeDoc) {
        localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(activeDoc));
        localStorage.removeItem("mandarin_doc_cleared");
        if (Array.isArray(activeDoc.sentences) && activeDoc.sentences.length > 0) {
          localStorage.setItem("mandarin_sentences", JSON.stringify(activeDoc.sentences));
        }
      } else {
        localStorage.removeItem("mandarin_last_uploaded_doc");
      }
    } catch (e) {
      console.error("Failed to persist activeDoc to localStorage", e);
    }
  }, [activeDoc]);

  // Startup database synchronization and rehydration routine
  useEffect(() => {
    let isCancelled = false;
    const synchronizeStartupDatabase = async () => {
      try {
        if (activeDoc && Array.isArray(activeDoc.sentences) && activeDoc.sentences.length > 0) {
          // Sync existing client state to server database table
          await fetch("/api/sentences/sync", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sentences: activeDoc.sentences }),
          });
        } else if (!activeDoc) {
          // Rehydrate from server database table if client has no active document
          const res = await fetch("/api/sentences");
          if (res.ok && !isCancelled) {
            const data = await res.json();
            if (data && Array.isArray(data.sentences) && data.sentences.length > 0) {
              const restoredDoc: TextDocument = {
                id: `doc-db-${Date.now()}`,
                title: "Restored Document",
                sentences: data.sentences,
                rawText: data.sentences.map((s: any) => s.text || "").join("\n"),
                createdAt: Date.now(),
              };
              setActiveDoc(restoredDoc);
              localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(restoredDoc));
              localStorage.setItem("mandarin_sentences", JSON.stringify(data.sentences));
              localStorage.removeItem("mandarin_doc_cleared");
            }
          }
        }
      } catch (err) {
        console.warn("Startup database rehydration check:", err);
      }
    };
    synchronizeStartupDatabase();
    return () => {
      isCancelled = true;
    };
  }, []);

  // Modals & Drawers Visibility State
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isAnalysisOpen, setIsAnalysisOpen] = useState(false);
  const [isVocabOpen, setIsVocabOpen] = useState(false);
  const [isReviewLaterOpen, setIsReviewLaterOpen] = useState(false);
  const [isSyncOpen, setIsSyncOpen] = useState(false);
  const [isCloudImportOpen, setIsCloudImportOpen] = useState(false);
  const [isAboutOpen, setIsAboutOpen] = useState(false);
  const [isCompoundDictOpen, setIsCompoundDictOpen] = useState(false);
  const [isVocabExportOpen, setIsVocabExportOpen] = useState(false);
  const [isVocabImportOpen, setIsVocabImportOpen] = useState(false);
  const [isPracticeModeOpen, setIsPracticeModeOpen] = useState(false);
  const [isAudioSyncModalOpen, setIsAudioSyncModalOpen] = useState(false);
  const [isRearrangeCardsOpen, setIsRearrangeCardsOpen] = useState(false);
  const [isRuleBasedModalOpen, setIsRuleBasedModalOpen] = useState(false);
  const hasLessonMp3 = Boolean(getActiveLessonMp3Url(activeDoc));
  const [activeRuleCount, setActiveRuleCount] = useState<number>(() => {
    try {
      return getRuleBasedOverrides().filter((r) => r.enabled !== false).length;
    } catch {
      return 0;
    }
  });

  // Handler to synchronously re-apply active rule-based overrides across current document
  const handleRefreshRulesOnDoc = useCallback(() => {
    setActiveDoc((prevDoc) => {
      if (!prevDoc || !Array.isArray(prevDoc.sentences) || prevDoc.sentences.length === 0) return prevDoc;
      const updated = applyRuleBasedOverridesToSentences(prevDoc.sentences);
      const updatedDoc: TextDocument = { ...prevDoc, sentences: updated };
      try {
        localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(updatedDoc));
        localStorage.setItem("mandarin_sentences", JSON.stringify(updated));
      } catch {}
      return updatedDoc;
    });
  }, []);

  // Listen for global rule updates across all components
  useEffect(() => {
    const handleGlobalRuleUpdate = () => {
      try {
        setActiveRuleCount(getRuleBasedOverrides().filter((r) => r.enabled !== false).length);
      } catch {}
      handleRefreshRulesOnDoc();
    };
    const handleOpenModal = () => setIsRuleBasedModalOpen(true);
    window.addEventListener(RULE_BASED_UPDATED_EVENT, handleGlobalRuleUpdate);
    window.addEventListener("mandarin_open_rule_based_modal", handleOpenModal);
    return () => {
      window.removeEventListener(RULE_BASED_UPDATED_EVENT, handleGlobalRuleUpdate);
      window.removeEventListener("mandarin_open_rule_based_modal", handleOpenModal);
    };
  }, [handleRefreshRulesOnDoc]);
  const [activeCardId, setActiveCardId] = useState<string | null>(() => {
    try {
      return localStorage.getItem("mandarin_active_card_id") || null;
    } catch {
      return null;
    }
  });
  const [targetScrollSentenceId, setTargetScrollSentenceId] = useState<string | null>(null);
  const [initialCompoundContext, setInitialCompoundContext] = useState<CompoundDictLaunchContext | undefined>(undefined);
  const [customCompoundEntries, setCustomCompoundEntries] = useState<CustomCompoundEntry[]>(() => getCustomCompoundEntries());

  // Active Changes Modal Overlay state (matching Audio Synchronize and Compound Dictionary presentation)
  // Default on APP start is false so reader card sentences view is immediately shown
  const [isActiveChangesOpen, setIsActiveChangesOpen] = useState(false);
  const [isOptionsMenuOpen, setIsOptionsMenuOpen] = useState(false);

  const handleCloseActiveChanges = useCallback(() => {
    setIsActiveChangesOpen(false);
    if (typeof window !== "undefined") {
      if (
        window.location.hash === "#/active-changes" ||
        window.location.hash === "#active-changes"
      ) {
        try {
          window.history.replaceState(null, "", window.location.pathname);
        } catch {}
      }
    }
  }, []);

  // On mount, ensure app always starts on card sentences and clean any lingering route hash
  useEffect(() => {
    if (typeof window !== "undefined") {
      if (
        window.location.hash === "#/active-changes" ||
        window.location.hash === "#active-changes"
      ) {
        try {
          window.history.replaceState(null, "", window.location.pathname);
        } catch {}
      }
    }
  }, []);

  // Synchronize modal state with browser hashchange and custom open events
  useEffect(() => {
    const handleLocationChange = () => {
      const hash = window.location.hash;
      if (hash === "#/active-changes" || hash === "#active-changes") {
        setIsActiveChangesOpen(true);
      }
    };

    const handleOpenActiveChangesEvent = () => {
      setIsActiveChangesOpen(true);
    };

    window.addEventListener("hashchange", handleLocationChange);
    window.addEventListener(OPEN_CHAPTER_MODS_DETAIL_EVENT, handleOpenActiveChangesEvent);

    return () => {
      window.removeEventListener("hashchange", handleLocationChange);
      window.removeEventListener(OPEN_CHAPTER_MODS_DETAIL_EVENT, handleOpenActiveChangesEvent);
    };
  }, []);

  // Keep customCompoundEntries reactive when toggled/updated inside modals
  useEffect(() => {
    const syncCustomCompounds = () => {
      setCustomCompoundEntries(getCustomCompoundEntries());
    };
    window.addEventListener("mandarin_custom_compounds_updated", syncCustomCompounds);
    return () => {
      window.removeEventListener("mandarin_custom_compounds_updated", syncCustomCompounds);
    };
  }, []);

  // Keep activeDoc.sourceUrl synced when edited in the Cloud Lesson Registry
  useEffect(() => {
    const handleCloudMetadataUpdate = (event: Event) => {
      const updatedItem = (event as CustomEvent)?.detail?.item;
      if (!updatedItem) return;

      setActiveDoc((prevDoc) => {
        if (!prevDoc) return prevDoc;
        const matchesActiveDoc =
          (prevDoc.cloudUrl && updatedItem.url && prevDoc.cloudUrl === updatedItem.url) ||
          (prevDoc.title && (updatedItem.name === prevDoc.title || updatedItem.title === prevDoc.title)) ||
          (prevDoc.id && updatedItem.id && prevDoc.id === updatedItem.id);

        if (!matchesActiveDoc) return prevDoc;

        const nextDoc: TextDocument = {
          ...prevDoc,
          sourceUrl: updatedItem.sourceUrl,
        };
        try {
          localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(nextDoc));
        } catch {}
        return nextDoc;
      });
    };

    window.addEventListener("cloud_lesson_metadata_updated", handleCloudMetadataUpdate);
    return () => {
      window.removeEventListener("cloud_lesson_metadata_updated", handleCloudMetadataUpdate);
    };
  }, []);

  // Count available practice cloze questions from starred sentences (excluding muted & quiz-excluded sentences)
  const practiceQuestionCount = React.useMemo(() => {
    const combined: (Sentence | StarredSentence)[] = [...starredSentences];
    if (activeDoc && Array.isArray(activeDoc.sentences)) {
      activeDoc.sentences.forEach((s) => {
        if (s.isStarred && !combined.some((c) => c.id === s.id || c.text === s.text)) {
          combined.push(s);
        }
      });
    }
    const eligible = combined.filter(
      (s) => !isSentenceMuted(s) && !isSentenceExcludedFromQuiz(s)
    );
    return buildPracticeQuestions(eligible, savedWords, customCompoundEntries, activeDoc).length;
  }, [starredSentences, activeDoc, savedWords, customCompoundEntries, activeRuleCount]);

  // Increment mastery score for correct Cloze recall
  const handleIncrementMastery = useCallback((wordText: string) => {
    setSavedWords((prev) =>
      prev.map((w) => {
        if (w.word === wordText) {
          const cur = w.masteryScore || 0;
          return { ...w, masteryScore: cur + 1 };
        }
        return w;
      })
    );
  }, []);

  // Handle imported vocabulary with merge or overwrite
  const handleImportVocabulary = (
    newWords: SavedWord[],
    mode: "merge" | "overwrite",
    summary: { count: number; addedCount: number; updatedCount: number; fileName: string }
  ) => {
    setSavedWords(newWords);
    try {
      localStorage.setItem("mandarin_saved_vocab", JSON.stringify(newWords));
    } catch (e) {
      console.error("Failed to persist imported vocabulary", e);
    }

    // Refresh sentence highlight stars for vocabulary words
    if (activeDoc && Array.isArray(activeDoc.sentences)) {
      const updatedSentences = activeDoc.sentences.map((sent) => {
        const hasSavedWord = sentenceContainsSavedWord(sent, newWords);
        const isStarred = sent.manualStar || hasSavedWord;
        return {
          ...sent,
          isStarred,
          starredByVocab: hasSavedWord,
        };
      });
      const updatedDoc: TextDocument = { ...activeDoc, sentences: updatedSentences };
      setActiveDoc(updatedDoc);
      try {
        localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(updatedDoc));
      } catch {}
    }

    const resolvedChapter =
      activeDoc?.title?.match(/Chapter\s*(\d+)/i)?.[1] ||
      (activeDoc?.sentences?.find((s) => s.chapterNumber?.trim())?.chapterNumber?.trim()) ||
      "General";

    trackChapterModification({
      chapter: resolvedChapter,
      type: "addition",
      description: `Imported ${summary.addedCount || summary.count} vocabulary entries`,
    });

    const msg =
      mode === "merge"
        ? `Vocabulary Merged: +${summary.addedCount} new words, ${summary.updatedCount} updated (${newWords.length} total)`
        : `Vocabulary Restored: Overwrote notebook with ${newWords.length} words from ${summary.fileName}`;
    setRefreshNotification(msg);
    setTimeout(() => {
      setRefreshNotification(null);
    }, 4500);
  };

  // Focus Mode State (concentrate purely on current sentence & pronunciation)
  const [isFocusMode, setIsFocusMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem("mandarin_focus_mode") === "true";
    } catch {
      return false;
    }
  });

  const handleToggleFocusMode = () => {
    setIsFocusMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("mandarin_focus_mode", String(next));
      } catch (e) {
        console.error("Failed to persist focus mode state", e);
      }
      return next;
    });
  };

  // Hide Controls State (Temporarily hide all UI buttons & nav bars, leaving only sentences)
  const [isControlsHidden, setIsControlsHidden] = useState<boolean>(true);

  const handleToggleHideControls = () => {
    setIsControlsHidden((prev) => !prev);
  };

  const handleSetHideControls = (hidden: boolean) => {
    setIsControlsHidden(hidden);
  };

  // Global Escape key shortcut to restore controls
  useEffect(() => {
    if (!isControlsHidden) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsControlsHidden(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isControlsHidden]);

  // Sync / Import Data Handler: Offloaded to asynchronous background worker using chunked bulk insertions
  // with strict 10-second timeout and atomic rollback safety.
  const handleImportSyncData = async (
    data: AppSyncData,
    options?: {
      compoundAction?: "keep" | "replace";
      onProgress?: (update: any) => void;
      signal?: AbortSignal;
      timeoutMs?: number;
    }
  ) => {
    const keepExistingCompounds = options?.compoundAction === "keep";

    // 0. Take a database snapshot before wipe for rollback safety
    const preSnapshot = captureDatabaseSnapshot({
      activeDoc,
      savedWords,
      starredSentences,
      customCompounds: customCompoundEntries,
    });

    try {
      return await executeAsyncChunkedImport(data, {
        compoundAction: options?.compoundAction,
        timeoutMs: options?.timeoutMs ?? IMPORT_TIMEOUT_MS,
        onProgress: options?.onProgress,
        currentState: {
          activeDoc,
          savedWords,
          starredSentences,
          customCompounds: customCompoundEntries,
        },
        applyImportedState: ({
          activeDoc: newDoc,
          savedWords: newWords,
          starredSentences: newStarred,
        }) => {
          const incomingExcludedWords = Array.from(
            new Set([
              ...(Array.isArray(data.quizExcludedWords) ? data.quizExcludedWords : []),
              ...(Array.isArray((data as any).quiz_excluded_words) ? (data as any).quiz_excluded_words : []),
              ...(Array.isArray(data.excludedCompoundWords) ? data.excludedCompoundWords : []),
              ...(Array.isArray((data as any).excluded_compound_words) ? (data as any).excluded_compound_words : []),
              ...(Array.isArray((data as any).excludedWords) ? (data as any).excludedWords : []),
              ...(Array.isArray(data.wordBoundaryMetadata?.quizExcludedWords)
                ? data.wordBoundaryMetadata.quizExcludedWords
                : []),
            ])
          );

          if (!keepExistingCompounds) {
            clearAllCustomCompoundEntries();
            if (
              data.customCompoundEntries &&
              Array.isArray(data.customCompoundEntries) &&
              data.customCompoundEntries.length > 0
            ) {
              importCustomCompoundEntries(data.customCompoundEntries, true);
            } else if (
              data.customCompoundWords &&
              Array.isArray(data.customCompoundWords) &&
              data.customCompoundWords.length > 0
            ) {
              registerCustomCompoundWords(data.customCompoundWords, true);
            }
            if (incomingExcludedWords.length > 0 || (data.customCompoundEntries && data.customCompoundEntries.length > 0)) {
              mergeImportedCompoundQuizExclusions(
                data.customCompoundEntries,
                incomingExcludedWords
              );
            }
            if (data.dictionaryOverrides && typeof data.dictionaryOverrides === "object") {
              registerDictionaryOverrides(data.dictionaryOverrides, true);
            }
            setCustomCompoundEntries(getCustomCompoundEntries());
          } else {
            // Preserve existing custom compounds while merging lesson-level quiz-exclusion flags
            mergeImportedCompoundQuizExclusions(
              data.customCompoundEntries,
              incomingExcludedWords
            );
            setCustomCompoundEntries(getCustomCompoundEntries());
          }

          const incomingRuleBased: RuleBasedOverride[] | undefined = Array.isArray(data.ruleBasedOverrides)
            ? data.ruleBasedOverrides
            : Array.isArray((data as any).rule_based_overrides)
            ? (data as any).rule_based_overrides
            : undefined;
          const incomingSingleCharExcludedSet = new Set<string>();
          const rawSingleCharRuleSources = [
            data.quizExcludedSingleCharRules,
            (data as any).quiz_excluded_single_char_rules,
            data.quizExcludedWords,
            (data as any).quiz_excluded_words,
            data.excludedCompoundWords,
            (data as any).excluded_compound_words,
            (data as any).excludedWords,
            data.wordBoundaryMetadata?.quizExcludedWords,
          ];
          for (const src of rawSingleCharRuleSources) {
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
          try {
            setActiveRuleCount(getRuleBasedOverrides().filter((r) => r.enabled !== false).length);
          } catch {}

          setSavedWords(newWords);
          setStarredSentences(newStarred);
          if (newDoc) {
            const rulesApplied = applyRuleBasedOverridesToSentences(newDoc.sentences);
            setActiveDoc({ ...newDoc, sentences: rulesApplied });
          }

          if (data.audioSettings) {
            setAudioSettings((prev) => ({ ...prev, ...data.audioSettings }));
          }

          if (data.translationCache && typeof data.translationCache === "object") {
            translationService.setCacheBatch(data.translationCache);
          }

          if (data.chapterModifications && Array.isArray(data.chapterModifications)) {
            setChapterModifications(data.chapterModifications);
          }
          if (data.permanentChapterLogs && Array.isArray(data.permanentChapterLogs)) {
            setPermanentChapterChangeLogs(data.permanentChapterLogs);
          }

          // Reset transient studio and inspector states
          setActiveStudioSentence(null);
          setInspectedWord(null);
          setDocAnalysis(null);
          setActiveVocabFilters([]);
        },
        restoreAppState: (s) => {
          reloadRuleBasedOverridesFromStorage();
          try {
            setActiveRuleCount(getRuleBasedOverrides().filter((r) => r.enabled !== false).length);
          } catch {}
          setActiveDoc(s.activeDoc);
          setSavedWords(s.savedWords);
          setStarredSentences(s.starredSentences);
          setCustomCompoundEntries(s.customCompoundEntries);
          setActiveStudioSentence(null);
          setInspectedWord(null);
          setDocAnalysis(null);
          setActiveVocabFilters([]);
        },
      });
    } catch (err: any) {
      console.error("[App] Import failed, rollback safety restored pre-import database state:", err);
      await executeDatabaseRollback(preSnapshot, (s) => {
        setActiveDoc(s.activeDoc);
        setSavedWords(s.savedWords);
        setStarredSentences(s.starredSentences);
        setCustomCompoundEntries(s.customCompoundEntries);
      });
      throw err;
    }
  };

  // Selected Word & Sentence States
  const [inspectedWord, setInspectedWord] = useState<{
    wordItem: WordItem;
    sentenceContext: string;
  } | null>(null);

  // Active Vocabulary Filter state for sentences list
  const [activeVocabFilters, setActiveVocabFilters] = useState<string[]>([]);

  // Bulk Translation Visibility Toggle State (ON by default)
  const [showAllTranslations, setShowAllTranslations] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("mandarin_show_all_translations");
      if (saved !== null) {
        return JSON.parse(saved);
      }
    } catch (e) {
      console.warn("Failed to load showAllTranslations from localStorage", e);
    }
    return true;
  });

  useEffect(() => {
    try {
      localStorage.setItem(
        "mandarin_show_all_translations",
        JSON.stringify(showAllTranslations)
      );
    } catch (e) {
      console.error("Failed to persist showAllTranslations", e);
    }
  }, [showAllTranslations]);

  const handleToggleShowAllTranslations = () => {
    setShowAllTranslations((prev) => !prev);
  };

  const handleFilterByVocabWord = (word: string) => {
    const clean = word.trim();
    if (!clean) return;
    setActiveVocabFilters([clean]);
  };

  const [activeStudioSentence, setActiveStudioSentence] = useState<Sentence | null>(null);

  useEffect(() => {
    const handleOpenStudio = (e: any) => {
      if (e.detail) {
        setActiveStudioSentence(e.detail);
      }
    };
    window.addEventListener("mandarin_open_pronunciation_studio", handleOpenStudio);
    return () => {
      window.removeEventListener("mandarin_open_pronunciation_studio", handleOpenStudio);
    };
  }, []);

  // Gemini Passage Analysis State
  const [docAnalysis, setDocAnalysis] = useState<TextAnalysis | null>(null);
  const [isAnalyzingText, setIsAnalyzingText] = useState(false);

  // Save Vocab to LocalStorage
  useEffect(() => {
    try {
      localStorage.setItem("mandarin_saved_vocab", JSON.stringify(savedWords));
    } catch (e) {
      console.error("Failed to persist saved vocab", e);
    }
  }, [savedWords]);

  // Dynamically update starred status of sentences whenever savedWords changes or active document updates
  useEffect(() => {
    if (!activeDoc || !Array.isArray(activeDoc.sentences) || activeDoc.sentences.length === 0) {
      return;
    }

    let hasDocChanges = false;
    const updatedSentences = activeDoc.sentences.map((sent) => {
      const containsSaved = sentenceContainsSavedWord(sent, savedWords);
      const isStarred = containsSaved || Boolean(sent.manualStar);
      const starredByVocab = containsSaved;

      if (sent.isStarred !== isStarred || sent.starredByVocab !== starredByVocab) {
        hasDocChanges = true;
        return {
          ...sent,
          isStarred,
          starredByVocab,
        };
      }
      return sent;
    });

    if (hasDocChanges) {
      const updatedDoc: TextDocument = {
        ...activeDoc,
        sentences: updatedSentences,
      };
      setActiveDoc(updatedDoc);
      try {
        localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(updatedDoc));
      } catch (e) {
        console.error("Failed to persist updated activeDoc to localStorage", e);
      }
    }

    // Synchronize starredSentences list for Review Later & star badges
    setStarredSentences((prev) => {
      let changed = false;

      // 1. Remove sentences that were only auto-starred by a saved word that has now been removed (and not manually starred)
      const remainingPrev = prev.filter((item) => {
        if (item.manualStar) return true; // keep manually starred sentences
        const stillContains = sentenceContainsSavedWord(item, savedWords);
        if (!stillContains && item.starredByVocab) {
          changed = true;
          return false;
        }
        return true;
      });

      // 2. Add matching sentences from activeDoc into starredSentences if not present
      const newItemsToAdd: StarredSentence[] = [];
      updatedSentences.forEach((sent) => {
        const containsSaved = sentenceContainsSavedWord(sent, savedWords);
        if (containsSaved) {
          const mandarinText =
            sent.words && sent.words.length > 0 ? sent.words.map((w) => w.char).join("") : sent.text;
          const alreadyInList = remainingPrev.some(
            (s) =>
              s.id === sent.id ||
              (s.text === mandarinText && (!s.documentId || !activeDoc.id || s.documentId === activeDoc.id))
          );
          if (!alreadyInList) {
            const pinyinText = sent.words
              ? sent.words.map((w) => w.pinyin || w.char).join(" ")
              : sent.pinyin;
            const resolvedTrans =
              sent.englishTranslation ||
              sent.translation ||
              translationService.getCached(mandarinText) ||
              undefined;

            newItemsToAdd.push({
              id: sent.id,
              text: mandarinText,
              pinyin: pinyinText,
              documentTitle: activeDoc.title,
              docTitle: activeDoc.title,
              documentId: activeDoc.id,
              savedAt: Date.now(),
              dateAdded: Date.now(),
              words: sent.words,
              chapterNumber: sent.chapterNumber,
              classNumber: sent.classNumber,
              notes: sent.notes,
              englishTranslation: resolvedTrans,
              translation: resolvedTrans,
              starredByVocab: true,
              manualStar: Boolean(sent.manualStar),
            });
            changed = true;
          }
        }
      });

      if (!changed) return prev;
      const updatedStarredList = [...newItemsToAdd, ...remainingPrev];
      try {
        localStorage.setItem("mandarin_starred_sentences", JSON.stringify(updatedStarredList));
      } catch (e) {
        console.error("Failed to persist starredSentences to localStorage", e);
      }
      return updatedStarredList;
    });
  }, [savedWords, activeDoc?.id]);

  // Load uploaded or pasted custom text or Excel spreadsheets with automatic English translation for untranslated sentences
  const handleTextLoaded = async (
    title: string,
    rawText: string,
    filename?: string,
    mode: "overwrite" | "append" = "overwrite",
    clearCompoundDict: boolean = false,
    preParsedSentences?: Sentence[],
    importedCompounds?: CustomCompoundEntry[]
  ) => {
    // 1. Parse raw text into structured sentences or use pre-parsed sentences (e.g. from Excel spreadsheet)
    const parsedNewSentences =
      preParsedSentences && preParsedSentences.length > 0
        ? preParsedSentences
        : parseMandarinText(rawText);

    // 2. Prepare combined or new sentence list
    let initialSentences: Sentence[] = [];
    let initialRawText = rawText;
    let baseDocId = `doc-${Date.now()}`;
    let baseTitle = title;
    let baseFilename = filename;

    if (mode === "append" && activeDoc) {
      const existingLen = activeDoc.sentences.length;
      initialSentences = [
        ...activeDoc.sentences,
        ...parsedNewSentences.map((s, idx) => {
          const fallbackNum = existingLen + idx + 1;
          const staticImportIndex =
            s.import_index !== undefined && s.import_index !== null
              ? s.import_index
              : s.importIndex !== undefined && s.importIndex !== null
              ? s.importIndex
              : fallbackNum;
          return {
            ...s,
            index: existingLen + idx,
            import_index: staticImportIndex,
            importIndex: staticImportIndex,
          };
        }),
      ];
      initialRawText = activeDoc.rawText
        ? `${activeDoc.rawText}\n${rawText}`
        : rawText;
      baseDocId = activeDoc.id;
      baseTitle = activeDoc.title;
      baseFilename = activeDoc.filename;

      // Track additions to chapters if any
      const chaptersInNew = new Set(
        parsedNewSentences
          .map((s) => s.chapterNumber?.trim())
          .filter(Boolean) as string[]
      );
      if (chaptersInNew.size > 0) {
        chaptersInNew.forEach((ch) => {
          trackChapterModification({
            chapter: ch,
            type: "addition",
            description: `Appended ${parsedNewSentences.length} sentences to Chapter ${ch}`,
          });
        });
      }

      if (importedCompounds && importedCompounds.length > 0) {
        importCustomCompoundEntries(importedCompounds, false);
        setCustomCompoundEntries(getCustomCompoundEntries());
      }
    } else {
      initialSentences = parsedNewSentences;
      // In Overwrite mode: completely wipe out and reset the Active Changes database/ledger, clearing all prior change logs
      clearAllActiveChangesDatabase();

      // In Overwrite mode: automatically delete all existing saved vocabulary
      setSavedWords([]);
      try {
        localStorage.removeItem("mandarin_saved_vocab");
      } catch (e) {
        console.error("Failed to remove saved vocab from localStorage", e);
      }

      // If uploaded file included custom compound entries, import them
      if (importedCompounds && importedCompounds.length > 0) {
        importCustomCompoundEntries(importedCompounds, true);
        setCustomCompoundEntries(getCustomCompoundEntries());
      } else if (clearCompoundDict) {
        // If user confirmed to also clear the Compound Dictionary
        clearAllCustomCompoundEntries();
        setCustomCompoundEntries([]);
      }

      // Automatically clear existing starred sentences and tagged sentences
      setStarredSentences([]);
      try {
        localStorage.removeItem("mandarin_starred_sentences");
        localStorage.removeItem("mandarin_tagged_sentence_ids");
      } catch (e) {
        console.error("Failed to remove starred sentences from localStorage", e);
      }

      // Reset studio/active word inspection
      setActiveStudioSentence(null);
      setInspectedWord(null);
      setActiveVocabFilters([]);
    }

    // 3. Preserve pre-existing translations & identify untranslated sentences
    const untranslatedTexts: string[] = [];

    const enrichedSentences: Sentence[] = initialSentences.map((sentence) => {
      const mandarinText =
        sentence.words && sentence.words.length > 0
          ? sentence.words.map((w) => w.char).join("")
          : sentence.text;

      const preExistingTrans =
        sentence.englishTranslation ||
        sentence.translation ||
        translationService.getCached(mandarinText) ||
        undefined;

      const isTagged = Boolean(sentence.isTagged || (sentence as any).is_tagged);
      const isQuizExcluded = Boolean(
        sentence.excludeFromQuiz ||
        (sentence as any).exclude_from_quiz ||
        (sentence as any).isQuizExcluded
      );

      if (preExistingTrans) {
        // Pre-load / preserve translation in cache and on sentence object
        translationService.setCached(mandarinText, preExistingTrans);
        return {
          ...sentence,
          translation: preExistingTrans,
          englishTranslation: preExistingTrans,
          excludeFromQuiz: isQuizExcluded,
          isTagged,
          is_tagged: isTagged,
        };
      } else {
        if (mandarinText && !untranslatedTexts.includes(mandarinText)) {
          untranslatedTexts.push(mandarinText);
        }
        return {
          ...sentence,
          excludeFromQuiz: isQuizExcluded,
          isTagged,
          is_tagged: isTagged,
        };
      }
    });

    const rulesEnforcedSentences = applyRuleBasedOverridesToSentences(enrichedSentences);

    const initialDoc: TextDocument = {
      id: baseDocId,
      title: baseTitle,
      filename: baseFilename,
      isUserUploaded: true,
      rawText: initialRawText,
      sentences: rulesEnforcedSentences,
      createdAt: Date.now(),
    };

    // Render immediately with parsed content and preserved translations
    setActiveDoc(initialDoc);
    setDocAnalysis(null);

    const isExcel = Boolean(baseFilename && /\.(xlsx|xls)$/i.test(baseFilename));
    logHistoryEvent({
      type: "upload",
      actionName:
        mode === "append"
          ? isExcel
            ? "Excel Spreadsheet Append"
            : "TXT File Append"
          : isExcel
          ? "Excel Spreadsheet Upload"
          : "TXT File Upload",
      fileName: baseFilename || `${baseTitle || "Document"}.${isExcel ? "xlsx" : "txt"}`,
      details: `${mode === "append" ? "Appended" : "Loaded"} ${parsedNewSentences.length} sentences (${initialSentences.length} total)`,
    });

    try {
      localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(initialDoc));
      localStorage.setItem("mandarin_sentences", JSON.stringify(enrichedSentences));
      localStorage.removeItem("mandarin_doc_cleared");
      const currentTaggedIds = initialDoc.sentences
        .filter((s) => Boolean(s.isTagged || s.is_tagged))
        .map((s) => s.id);
      localStorage.setItem("mandarin_tagged_sentence_ids", JSON.stringify(currentTaggedIds));
      fetch("/api/sentences/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sentences: enrichedSentences }),
      }).catch(() => {});
    } catch (e) {
      console.error("Failed to persist doc to localStorage", e);
    }

    // 4. Automatically trigger English translation for all untranslated sentences during upload
    if (untranslatedTexts.length > 0) {
      try {
        const batchResults = await translationService.translateBatch(untranslatedTexts);
        if (batchResults && Object.keys(batchResults).length > 0) {
          // Save and apply all newly translated sentences
          const fullyTranslatedSentences = enrichedSentences.map((s) => {
            const text =
              s.words && s.words.length > 0
                ? s.words.map((w) => w.char).join("")
                : s.text;
            const newTrans = batchResults[text] || s.translation || s.englishTranslation;
            if (newTrans) {
              // Persist to database translation cache
              translationService.setCached(text, newTrans);
              return {
                ...s,
                translation: newTrans,
                englishTranslation: newTrans,
              };
            }
            return s;
          });

          const fullyUpdatedDoc: TextDocument = {
            ...initialDoc,
            sentences: fullyTranslatedSentences,
          };

          // Save new translations to database / localStorage
          try {
            localStorage.setItem(
              "mandarin_last_uploaded_doc",
              JSON.stringify(fullyUpdatedDoc)
            );
            localStorage.setItem(
              "mandarin_sentences",
              JSON.stringify(fullyTranslatedSentences)
            );
            fetch("/api/sentences/sync", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ sentences: fullyTranslatedSentences }),
            }).catch(() => {});
          } catch (e) {
            console.error("Failed to persist fully translated doc to localStorage", e);
          }

          setActiveDoc(fullyUpdatedDoc);
        }
      } catch (err) {
        console.error("Auto translation error during file upload:", err);
      }
    }
  };

  // Trigger Gemini passage overview
  const handleFetchPassageAnalysis = async () => {
    if (!activeDoc || !activeDoc.rawText) return;

    setIsAnalysisOpen(true);
    if (docAnalysis) return; // Already fetched for this document

    setIsAnalyzingText(true);
    try {
      const res = await fetch("/api/gemini/analyze-text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: activeDoc.rawText }),
      });
      const data = await res.json();
      if (data.success && data.data) {
        setDocAnalysis(data.data);
      }
    } catch (e) {
      console.error("Failed to analyze text passage:", e);
    } finally {
      setIsAnalyzingText(false);
    }
  };

  // Global cascading translation update: Updates database cache, backend sync, all sentence cards in document & starred cards, custom compounds, and saved vocab
  const handleGlobalWordTranslationUpdate = useCallback(
    (targetWord: string, newTranslation: string) => {
      const cleanWord = (targetWord || "").trim();
      const cleanTranslation = (newTranslation || "").trim();
      if (!cleanWord || !cleanTranslation) return;

      // 1. Update in-memory & localStorage translation database cache
      translationService.setCached(cleanWord, cleanTranslation);

      // Async backend cache synchronization
      fetch("/api/translation/update-cache", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newText: cleanWord,
          translation: cleanTranslation,
        }),
      }).catch(() => {});

      // 2. Cascade update to all sentence cards across the currently loaded document
      setActiveDoc((prevDoc) => {
        if (!prevDoc) return prevDoc;
        let docUpdated = false;

        const updatedSentences = prevDoc.sentences.map((sentence) => {
          if (!sentence.words || sentence.words.length === 0) return sentence;
          let sentenceUpdated = false;
          const updatedWords = sentence.words.map((w) => {
            const wChar = (w.char || (w as any).word || "").trim();
            if (wChar === cleanWord || w.char === cleanWord || (w as any).word === cleanWord) {
              sentenceUpdated = true;
              docUpdated = true;
              return {
                ...w,
                meaning: cleanTranslation,
              };
            }
            return w;
          });

          if (!sentenceUpdated) return sentence;
          return {
            ...sentence,
            words: updatedWords,
          };
        });

        let updatedAnalysis = prevDoc.analysis;
        if (prevDoc.analysis?.keyVocabulary) {
          const updatedVocab = prevDoc.analysis.keyVocabulary.map((kv) => {
            const kvWord = (kv.word || "").trim();
            if (kvWord === cleanWord || kv.word === cleanWord) {
              docUpdated = true;
              return {
                ...kv,
                meaning: cleanTranslation,
              };
            }
            return kv;
          });
          updatedAnalysis = {
            ...prevDoc.analysis,
            keyVocabulary: updatedVocab,
          };
        }

        if (!docUpdated) return prevDoc;

        const newDoc: TextDocument = {
          ...prevDoc,
          sentences: updatedSentences,
          analysis: updatedAnalysis,
        };

        try {
          localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(newDoc));
        } catch (e) {
          console.error("Failed to persist updated activeDoc to localStorage", e);
        }

        return newDoc;
      });

      // 3. Cascade update to Starred Sentences (Review Later cards)
      setStarredSentences((prevStarred) => {
        let starredUpdated = false;
        const updatedStarred = prevStarred.map((s) => {
          if (!s.words || s.words.length === 0) return s;
          let sentUpdated = false;
          const updatedWords = s.words.map((w) => {
            const wChar = (w.char || (w as any).word || "").trim();
            if (wChar === cleanWord || w.char === cleanWord || (w as any).word === cleanWord) {
              sentUpdated = true;
              starredUpdated = true;
              return {
                ...w,
                meaning: cleanTranslation,
              };
            }
            return w;
          });

          if (!sentUpdated) return s;
          return {
            ...s,
            words: updatedWords,
          };
        });

        if (!starredUpdated) return prevStarred;

        try {
          localStorage.setItem("mandarin_starred_sentences", JSON.stringify(updatedStarred));
        } catch (e) {
          console.error("Failed to persist updated starredSentences to localStorage", e);
        }
        return updatedStarred;
      });

      // 4. Cascade update to Custom Compound Dictionary entries in database
      updateCustomCompoundTranslation(cleanWord, cleanTranslation);
      setCustomCompoundEntries(getCustomCompoundEntries());

      // 5. Cascade update to Saved Vocabulary records across entire application
      setSavedWords((prevSaved) => {
        let savedChanged = false;
        const updated = prevSaved.map((w) => {
          const wWord = (w.word || "").trim();
          if (wWord === cleanWord || w.word === cleanWord) {
            savedChanged = true;
            return {
              ...w,
              meaning: cleanTranslation,
              englishTranslation: cleanTranslation,
            };
          }
          return w;
        });

        if (savedChanged) {
          try {
            localStorage.setItem("mandarin_saved_vocab", JSON.stringify(updated));
          } catch (e) {
            console.error("Failed to persist updated savedWords to localStorage", e);
          }
        }
        return updated;
      });

      // Synchronously update raw localStorage for saved vocab
      try {
        const storedVocab = localStorage.getItem("mandarin_saved_vocab");
        if (storedVocab) {
          const parsed = JSON.parse(storedVocab);
          if (Array.isArray(parsed)) {
            let changed = false;
            const updated = parsed.map((item: any) => {
              if (item && ((item.word || "").trim() === cleanWord || item.word === cleanWord)) {
                changed = true;
                return {
                  ...item,
                  meaning: cleanTranslation,
                  englishTranslation: cleanTranslation,
                };
              }
              return item;
            });
            if (changed) {
              localStorage.setItem("mandarin_saved_vocab", JSON.stringify(updated));
            }
          }
        }
      } catch (e) {
        console.warn("Could not sync mandarin_saved_vocab directly in localStorage", e);
      }

      // 6. Broadcast global events for real-time reactivity
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("mandarin_word_translation_updated", {
            detail: {
              word: cleanWord,
              translation: cleanTranslation,
            },
          })
        );
        window.dispatchEvent(
          new CustomEvent("mandarin_custom_compounds_updated", {
            detail: {
              word: cleanWord,
              translation: cleanTranslation,
            },
          })
        );
      }
    },
    []
  );

  // Save Vocab Word (insert or update)
  const handleSaveWord = (newWord: SavedWord) => {
    let isUpdate = false;
    setSavedWords((prev) => {
      const idx = prev.findIndex((w) => w.word === newWord.word);
      if (idx >= 0) {
        isUpdate = true;
        const copy = [...prev];
        copy[idx] = {
          ...copy[idx],
          ...newWord,
          meaning: newWord.meaning || copy[idx].meaning,
          englishTranslation: newWord.englishTranslation || newWord.meaning || copy[idx].englishTranslation,
        };
        return copy;
      }
      return [newWord, ...prev];
    });

    const effectiveMeaning = (newWord.englishTranslation || newWord.meaning || "").trim();
    if (effectiveMeaning) {
      handleGlobalWordTranslationUpdate(newWord.word, effectiveMeaning);
    }

    const resolvedChapter =
      activeDoc?.title?.match(/Chapter\s*(\d+)/i)?.[1] ||
      (activeDoc?.sentences?.find((s) => s.chapterNumber?.trim())?.chapterNumber?.trim()) ||
      "General";

    trackChapterModification({
      chapter: resolvedChapter,
      type: isUpdate ? "update" : "addition",
      description: `${isUpdate ? "Updated" : "Added"} vocabulary entry "${newWord.word}"`,
    });
  };

  const handleUpdateWord = (updatedWord: SavedWord) => {
    setSavedWords((prev) =>
      prev.map((w) =>
        w.id === updatedWord.id || w.word === updatedWord.word
          ? {
              ...w,
              ...updatedWord,
              meaning: updatedWord.meaning || w.meaning,
              englishTranslation: updatedWord.englishTranslation || updatedWord.meaning || w.englishTranslation,
            }
          : w
      )
    );

    const effectiveMeaning = (updatedWord.englishTranslation || updatedWord.meaning || "").trim();
    if (effectiveMeaning) {
      handleGlobalWordTranslationUpdate(updatedWord.word, effectiveMeaning);
    }

    const resolvedChapter =
      activeDoc?.title?.match(/Chapter\s*(\d+)/i)?.[1] ||
      (activeDoc?.sentences?.find((s) => s.chapterNumber?.trim())?.chapterNumber?.trim()) ||
      "General";

    trackChapterModification({
      chapter: resolvedChapter,
      type: "update",
      description: `Updated vocabulary entry "${updatedWord.word}"`,
    });
  };

  const handleRemoveWord = (id: string, wordChar?: string) => {
    const targetWord = savedWords.find((w) => w.id === id) || (wordChar ? savedWords.find((w) => (w.word || "").trim() === wordChar.trim()) : undefined);
    const cleanTargetWord = (wordChar || targetWord?.word || "").trim();
    const matchingIds = savedWords
      .filter((w) => (id && w.id === id) || (cleanTargetWord && (w.word || "").trim() === cleanTargetWord))
      .map((w) => w.id);

    setSavedWords((prev) => {
      const next = prev.filter(
        (w) => !(id && w.id === id) && !(cleanTargetWord && (w.word || "").trim() === cleanTargetWord)
      );
      try {
        localStorage.setItem("mandarin_saved_vocab", JSON.stringify(next));
      } catch (e) {
        console.error("Failed to persist savedWords removal to localStorage", e);
      }
      return next;
    });

    const idsToDelete = matchingIds.length > 0 ? matchingIds : id ? [id] : [];
    if (idsToDelete.length > 0) {
      idsToDelete.forEach((delId) => {
        const query = cleanTargetWord ? `?word=${encodeURIComponent(cleanTargetWord)}` : "";
        fetch(`/api/vocabulary/${encodeURIComponent(delId)}${query}`, { method: "DELETE" }).catch(() => {});
      });
    } else if (cleanTargetWord) {
      fetch(`/api/vocabulary/${encodeURIComponent(cleanTargetWord)}?word=${encodeURIComponent(cleanTargetWord)}`, {
        method: "DELETE",
      }).catch(() => {});
    }

    if (cleanTargetWord) {
      setActiveVocabFilters((prev) => prev.filter((f) => f.trim() !== cleanTargetWord));
      setInspectedWord((prev) =>
        prev && (prev.wordItem.char || "").trim() === cleanTargetWord
          ? { ...prev, wordItem: { ...prev.wordItem, isSavedVocab: false } }
          : prev
      );
    }

    const resolvedChapter =
      activeDoc?.title?.match(/Chapter\s*(\d+)/i)?.[1] ||
      (activeDoc?.sentences?.find((s) => s.chapterNumber?.trim())?.chapterNumber?.trim()) ||
      "General";

    trackChapterModification({
      chapter: resolvedChapter,
      type: "update",
      description: `Removed vocabulary entry${cleanTargetWord ? ` "${cleanTargetWord}"` : ""}`,
    });
  };

  const handleClearAll = () => {
    // Explicitly stop any active audio / speech synthesis
    if (typeof window !== "undefined" && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }

    // Explicitly delete all records from the sentences table, active document, and state
    setActiveDoc(null);
    setStarredSentences([]);
    setActiveStudioSentence(null);
    setInspectedWord(null);
    setDocAnalysis(null);
    setActiveVocabFilters([]);

    try {
      localStorage.removeItem("mandarin_last_uploaded_doc");
      localStorage.removeItem("mandarin_starred_sentences");
      localStorage.removeItem("mandarin_tagged_sentence_ids");
      localStorage.removeItem("mandarin_last_played_idx");
      localStorage.removeItem("mandarin_last_sentence_update");
      localStorage.removeItem("mandarin_sentences");
      localStorage.removeItem("sentences");
      localStorage.setItem("mandarin_sentences", JSON.stringify([]));
      localStorage.setItem("sentences", JSON.stringify([]));
      sessionStorage.removeItem("mandarin_sentences");
      sessionStorage.removeItem("sentences");
      sessionStorage.setItem("sentences", JSON.stringify([]));
      clearChapterModifications();
      localStorage.setItem("mandarin_doc_cleared", "true");

      // Clean up any individual document sentence progress pointers
      Object.keys(localStorage).forEach((key) => {
        if (key.startsWith("mandarin_last_sentence_") || key.startsWith("mandarin_sentence_")) {
          localStorage.removeItem(key);
        }
      });
    } catch (e) {
      console.error("Failed to delete records from sentences table in localStorage", e);
    }

    // Purge any IndexedDB 'sentences' store
    if (typeof window !== "undefined" && window.indexedDB) {
      try {
        ["mandarin", "mandarin_flow", "mandarin_db", "sentences", "app_db", "MandarinFlow", "db"].forEach((dbName) => {
          try {
            const req = window.indexedDB.open(dbName);
            req.onsuccess = () => {
              const db = req.result;
              ["sentences", "mandarin_sentences"].forEach((storeName) => {
                if (db.objectStoreNames && db.objectStoreNames.contains(storeName)) {
                  try {
                    const tx = db.transaction(storeName, "readwrite");
                    tx.objectStore(storeName).clear();
                  } catch {}
                }
              });
            };
          } catch {}
        });
      } catch {}
    }

    // Notify all UI listeners of sentence purge
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("mandarin_sentence_updated"));
      window.dispatchEvent(new CustomEvent("storage"));
    }

    try {
      fetch("/api/sentences", { method: "DELETE" }).catch(() => {});
      fetch("/api/sentences/clear", { method: "POST" }).catch(() => {});
      fetch("/api/clear-all", { method: "POST" }).catch(() => {});
    } catch {}
  };

  const handleClearVocabulary = () => {
    setSavedWords([]);
    try {
      localStorage.removeItem("mandarin_saved_vocab");
    } catch (e) {
      console.error("Failed to remove saved vocab from localStorage", e);
    }
  };

  const handleClearCompoundDictionary = (shouldResegment: boolean = true) => {
    clearAllCustomCompoundEntries();
    setCustomCompoundEntries([]);
    // Resegment active document against base characters only if shouldResegment is explicitly enabled and sentences are not being purged
    if (shouldResegment && activeDoc && Array.isArray(activeDoc.sentences) && activeDoc.sentences.length > 0) {
      const refreshedSentences = refreshAllSentencesCompounds(activeDoc.sentences);
      const updatedDoc: TextDocument = {
        ...activeDoc,
        sentences: refreshedSentences,
      };
      setActiveDoc(updatedDoc);
      try {
        localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(updatedDoc));
      } catch (e) {
        console.error("Failed to save doc after compound dict clear", e);
      }
    }
  };

  const handleClearEntireDatabase = () => {
    handleClearMultiple({
      sentences: true,
      vocabulary: true,
      compounds: true,
      translationCache: true,
      cloudRegistry: true,
      historyLogs: true,
      audioSync: true,
      activeChanges: true,
    });
  };

  const handleClearMultiple = (options: {
    sentences: boolean;
    vocabulary: boolean;
    compounds: boolean;
    translationCache: boolean;
    cloudRegistry: boolean;
    historyLogs: boolean;
    audioSync?: boolean;
    activeChanges?: boolean;
  }) => {
    // 0. Stop any active speech synthesis immediately
    if (typeof window !== "undefined" && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }

    // Step 0.5: Active Changes & Chapter Modification Logs
    if (options.activeChanges) {
      clearChapterModifications();
      clearPermanentChapterChangeLogs();
    }

    // Transaction execution order:
    // Step 1: Auxiliary and dependent data tables first
    if (options.historyLogs) {
      clearAllStudyReviewHistory();
      clearWordsQuizUsedHistory();
      clearSentenceTestHistory();
    }
    if (options.cloudRegistry) {
      clearCloudRegistry();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("cloud_registry_updated"));
      }
    }
    if (options.translationCache) {
      translationService.clearCache();
    }
    if (options.compounds) {
      // Transaction safety: If sentences are also being purged in this batch, do NOT resegment or resurrect active document!
      handleClearCompoundDictionary(!options.sentences);
    }
    if (options.vocabulary) {
      handleClearVocabulary();
    }

    // Step 1.5: Audio Synchronize timing files and sentence timestamps
    if (options.audioSync && !options.sentences) {
      if (activeDoc && Array.isArray(activeDoc.sentences)) {
        const updatedSentences = activeDoc.sentences.map((s) => {
          const { audioStartTime, ...rest } = s;
          return rest;
        });
        const updatedDoc: TextDocument = {
          ...activeDoc,
          mp3Url: undefined,
          sentences: updatedSentences,
        };
        setActiveDoc(updatedDoc);
        try {
          localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(updatedDoc));
          localStorage.setItem("mandarin_sentences", JSON.stringify(updatedSentences));
          const docsJson = localStorage.getItem("mandarin_docs");
          if (docsJson) {
            const docs = JSON.parse(docsJson);
            if (Array.isArray(docs)) {
              const dIdx = docs.findIndex((d: TextDocument) => d.id === updatedDoc.id);
              if (dIdx !== -1) {
                docs[dIdx] = updatedDoc;
                localStorage.setItem("mandarin_docs", JSON.stringify(docs));
              }
            }
          }
        } catch (e) {
          console.error("Failed to clear audio sync in localStorage", e);
        }
      }
      logHistoryEvent({
        type: "restore",
        actionName: "Audio Synchronize Cleared",
        fileName: "Audio Timing & Timestamps",
        details: "Selectively deleted saved audio timing files and timestamp data",
      });
      setRefreshNotification("Audio Synchronize timing files and timestamp data cleared.");
      setTimeout(() => setRefreshNotification(null), 3500);
    }

    // Step 2: Primary Sentence & Text data table
    if (options.sentences) {
      handleClearAll();
    }

    // Step 3: Broadcast global events so all UI components refresh atomically
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("mandarin_sentence_updated"));
      window.dispatchEvent(new CustomEvent("cloud_registry_updated"));
      window.dispatchEvent(new CustomEvent("storage"));
    }

    // Step 4: Server batch transaction sync
    try {
      fetch("/api/clear-multiple", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(options),
      }).catch(() => {});
    } catch {}

    // Step 5: Upgraded 'Clear Translation Cache' option
    // Explicitly wipes out all Sentences and text datasets alongside translation caches, while continuing to preserve only the Cloud Lesson Registry.
    if (options.translationCache) {
      // 0. Explicitly wipe out all Sentences and active text datasets
      handleClearAll();

      // 1. Halt all active audio buffers
      try {
        ttsEngine.stop();
      } catch {}
      if (typeof window !== "undefined" && window.speechSynthesis) {
        try {
          window.speechSynthesis.cancel();
        } catch {}
      }
      if (typeof document !== "undefined") {
        document.querySelectorAll("audio").forEach((el) => {
          try {
            el.pause();
            el.removeAttribute("src");
            el.src = "";
            el.load();
          } catch {}
        });
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("mandarin_stop_audio"));
      }

      // 2. Clear translation memory and service caches
      translationService.clearCache();

      // 3. Clear IndexedDB lesson caches
      try {
        clearAllCachedSyncDataFromIDB();
      } catch {}
      if (typeof window !== "undefined" && window.indexedDB) {
        const lessonDbs = [
          "mandarin_cloud_lesson_cache_v1",
          "mandarin_lesson_cache",
          "lesson_cache",
          "mandarin",
          "mandarin_flow",
          "mandarin_db",
          "sentences",
          "app_db",
          "MandarinFlow",
          "db",
        ];
        lessonDbs.forEach((dbName) => {
          try {
            window.indexedDB.deleteDatabase(dbName);
          } catch {}
        });
      }

      // 4. Wipe local storage and session storage (preserving Cloud Lesson Registry unless options.cloudRegistry is requested, and always preserving Rule-Based Dictionary Overrides across cache purges)
      try {
        if (typeof window !== "undefined" && window.localStorage) {
          const shouldPreserveCloudRegistry = !options.cloudRegistry;
          const registryKeys = [
            CLOUD_LESSON_REGISTRY_KEY,
            REGISTRY_STORAGE_KEY,
            CLOUD_LESSON_PINNED_IDS_STORAGE_KEY,
          ];
          const alwaysPreservedKeys = [RULE_BASED_STORAGE_KEY];

          const preservedRegistryData: Record<string, string | null> = {};
          if (shouldPreserveCloudRegistry) {
            registryKeys.forEach((key) => {
              try {
                const val = localStorage.getItem(key);
                if (val !== null) preservedRegistryData[key] = val;
              } catch {}
            });
          }
          alwaysPreservedKeys.forEach((key) => {
            try {
              const val = localStorage.getItem(key);
              if (val !== null) preservedRegistryData[key] = val;
            } catch {}
          });

          let preservedSessionRegistry: string | null = null;
          if (shouldPreserveCloudRegistry && typeof window.sessionStorage !== "undefined") {
            try {
              preservedSessionRegistry = sessionStorage.getItem(CLOUD_LESSON_REGISTRY_KEY);
            } catch {}
          }

          // Collect all non-preserved keys to remove
          const keysToRemove: string[] = [];
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k) {
              if (alwaysPreservedKeys.includes(k)) {
                continue;
              }
              if (shouldPreserveCloudRegistry && registryKeys.includes(k)) {
                continue;
              }
              keysToRemove.push(k);
            }
          }
          keysToRemove.forEach((k) => {
            try {
              localStorage.removeItem(k);
            } catch {}
          });

          // Clear session storage except registry
          if (typeof window.sessionStorage !== "undefined") {
            try {
              sessionStorage.clear();
              if (shouldPreserveCloudRegistry && preservedSessionRegistry !== null) {
                sessionStorage.setItem(CLOUD_LESSON_REGISTRY_KEY, preservedSessionRegistry);
              }
            } catch {}
          }

          // Restore and verify preserved items (cloud registry if not cleared + Rule-Based overrides always)
          Object.entries(preservedRegistryData).forEach(([key, val]) => {
            if (val !== null) {
              try {
                localStorage.setItem(key, val);
              } catch {}
            }
          });
        }
      } catch (e) {
        console.error("Failed to wipe local storage", e);
      }

      // 5. Reload the app to free up memory
      if (typeof window !== "undefined") {
        setTimeout(() => {
          window.location.reload();
        }, 120);
      }
      return;
    }
  };

  const handleDeleteSentence = (sentenceId: string) => {
    if (!activeDoc) return;
    const targetSentence = activeDoc.sentences.find((s) => s.id === sentenceId);
    const targetIdx = activeDoc.sentences.findIndex((s) => s.id === sentenceId);
    const resolvedChapter =
      targetSentence?.chapterNumber ||
      (activeDoc.title?.match(/Chapter\s*(\d+)/i)?.[1]);
    const cardNum = targetIdx !== -1 ? targetIdx + 1 : (typeof targetSentence?.index === "number" ? targetSentence.index + 1 : undefined);
    if (resolvedChapter) {
      trackChapterModification({
        chapter: resolvedChapter,
        type: "removal",
        description: `Sentence ${cardNum ? `Card #${cardNum} ` : ""}removed`,
        sentenceId,
        sentenceText: targetSentence?.text,
        sentenceCardNumber: cardNum,
      });
    }

    const updatedSentences = activeDoc.sentences
      .filter((s) => s.id !== sentenceId)
      .map((s, idx) => ({ ...s, index: idx }));
    const updatedDoc: TextDocument = {
      ...activeDoc,
      rawText: updatedSentences.map((s) => s.text).join("\n"),
      sentences: updatedSentences,
    };
    setActiveDoc(updatedDoc);
    try {
      localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(updatedDoc));
      if (updatedSentences.length === 0) {
        localStorage.setItem("mandarin_doc_cleared", "true");
      }
      const storedTagged = localStorage.getItem("mandarin_tagged_sentence_ids");
      if (storedTagged) {
        const ids: string[] = JSON.parse(storedTagged);
        const filtered = ids.filter((id) => id !== sentenceId);
        localStorage.setItem("mandarin_tagged_sentence_ids", JSON.stringify(filtered));
      }
    } catch (e) {
      console.error("Failed to update activeDoc in localStorage", e);
    }
    setStarredSentences((prev) => prev.filter((s) => s.id !== sentenceId));
  };

  const handleToggleMuteSentence = (sentence: Sentence) => {
    if (!activeDoc || !Array.isArray(activeDoc.sentences)) return;
    const targetSentence = activeDoc.sentences.find((s) => s.id === sentence.id) || sentence;
    const isNowMuted = !targetSentence.isMuted;

    const updatedSentences = activeDoc.sentences.map((s) => {
      if (s.id === sentence.id) {
        return {
          ...s,
          isMuted: !s.isMuted,
        };
      }
      return s;
    });
    const updatedDoc: TextDocument = {
      ...activeDoc,
      rawText: updatedSentences.map((s) => s.text).join("\n"),
      sentences: updatedSentences,
    };
    setActiveDoc(updatedDoc);
    try {
      localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(updatedDoc));
    } catch (e) {
      console.error("Failed to update activeDoc in localStorage after mute toggle", e);
    }

    const resolvedChapter =
      targetSentence.chapterNumber?.trim() ||
      activeDoc.title?.match(/Chapter\s*(\d+)/i)?.[1] ||
      "General";

    const targetIdx = activeDoc.sentences.findIndex((s) => s.id === sentence.id);
    const cardNum = targetIdx !== -1 ? targetIdx + 1 : (typeof sentence.index === "number" ? sentence.index + 1 : undefined);

    trackChapterModification({
      chapter: resolvedChapter,
      type: "update",
      description: `${isNowMuted ? "Muted" : "Unmuted"} sentence ${cardNum ? `Card #${cardNum}` : "card"}`,
      sentenceId: sentence.id,
      sentenceText: sentence.text,
      sentenceCardNumber: cardNum,
    });
  };

  const handleToggleExcludeQuizSentence = (sentence: Sentence) => {
    if (!activeDoc || !Array.isArray(activeDoc.sentences)) return;
    const targetSentence = activeDoc.sentences.find((s) => s.id === sentence.id) || sentence;
    const isNowExcluded = !Boolean(targetSentence.excludeFromQuiz);

    const updatedSentences = activeDoc.sentences.map((s) => {
      if (s.id === sentence.id) {
        return {
          ...s,
          excludeFromQuiz: isNowExcluded,
        };
      }
      return s;
    });
    const updatedDoc: TextDocument = {
      ...activeDoc,
      rawText: updatedSentences.map((s) => s.text).join("\n"),
      sentences: updatedSentences,
    };
    setActiveDoc(updatedDoc);
    try {
      localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(updatedDoc));
      localStorage.setItem("mandarin_sentences", JSON.stringify(updatedSentences));
    } catch (e) {
      console.error("Failed to update activeDoc in localStorage after quiz exclusion toggle", e);
    }

    setStarredSentences((prev) => {
      const updatedStarred = prev.map((st) =>
        st.id === sentence.id || (sentence.text && st.text === sentence.text)
          ? { ...st, excludeFromQuiz: isNowExcluded }
          : st
      );
      try {
        localStorage.setItem("mandarin_starred_sentences", JSON.stringify(updatedStarred));
      } catch {}
      return updatedStarred;
    });

    const resolvedChapter =
      targetSentence.chapterNumber?.trim() ||
      activeDoc.title?.match(/Chapter\s*(\d+)/i)?.[1] ||
      "General";

    const targetIdx = activeDoc.sentences.findIndex((s) => s.id === sentence.id);
    const cardNum = targetIdx !== -1 ? targetIdx + 1 : (typeof sentence.index === "number" ? sentence.index + 1 : undefined);

    trackChapterModification({
      chapter: resolvedChapter,
      type: "update",
      description: `${isNowExcluded ? "Excluded from quizzes" : "Included in quizzes"}: ${cardNum ? `Card #${cardNum}` : "sentence card"}`,
      sentenceId: sentence.id,
      sentenceText: sentence.text,
      sentenceCardNumber: cardNum,
    });
  };

  const handleToggleTagSentence = (sentence: Sentence) => {
    if (!activeDoc || !Array.isArray(activeDoc.sentences)) return;
    const targetId = sentence.id;
    const targetText =
      sentence.text ||
      (sentence.words && sentence.words.length > 0
        ? sentence.words.map((w) => w.char).join("")
        : "");

    // Look up matching sentence in activeDoc to find its current authoritative tagged state
    const currentDocSent = activeDoc.sentences.find(
      (s) =>
        (targetId && s.id === targetId) ||
        (targetText && (s.text === targetText || (s.words && s.words.map((w) => w.char).join("") === targetText)))
    );

    const currentTagged = currentDocSent
      ? Boolean(currentDocSent.isTagged ?? (currentDocSent as any).is_tagged)
      : Boolean(sentence.isTagged ?? (sentence as any).is_tagged);
    const nextTagged = !currentTagged;

    // Mutate the local sentence instances so any immediate references reflect nextTagged synchronously
    sentence.isTagged = nextTagged;
    sentence.is_tagged = nextTagged;
    if (currentDocSent) {
      currentDocSent.isTagged = nextTagged;
      currentDocSent.is_tagged = nextTagged;
    }

    const updatedSentences = activeDoc.sentences.map((s) => {
      const sText =
        s.text ||
        (s.words && s.words.length > 0 ? s.words.map((w) => w.char).join("") : "");
      const isMatch =
        (targetId && s.id === targetId) ||
        (sText && sText === targetText && (s.index === sentence.index || !targetId || !s.id));

      if (isMatch) {
        return {
          ...s,
          isTagged: nextTagged,
          is_tagged: nextTagged,
        };
      }
      const existingTag = Boolean(s.isTagged ?? (s as any).is_tagged);
      return {
        ...s,
        isTagged: existingTag,
        is_tagged: existingTag,
      };
    });

    const updatedDoc: TextDocument = {
      ...activeDoc,
      rawText: updatedSentences.map((s) => s.text).join("\n"),
      sentences: updatedSentences,
    };

    // Immediate database transactions:
    // 1. Persist active document with mutated is_tagged to primary document database ("mandarin_last_uploaded_doc") and saved documents list ("mandarin_docs")
    try {
      localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(updatedDoc));
      const docsJson = localStorage.getItem("mandarin_docs");
      if (docsJson) {
        const docs = JSON.parse(docsJson);
        if (Array.isArray(docs)) {
          const idx = docs.findIndex((d: TextDocument) => d.id === updatedDoc.id);
          if (idx !== -1) {
            docs[idx] = updatedDoc;
            localStorage.setItem("mandarin_docs", JSON.stringify(docs));
          }
        }
      }
    } catch (e) {
      console.error("Database transaction error: Failed to update activeDoc in localStorage after tag toggle", e);
    }

    // 2. Persist to dedicated tagged sentences database ("mandarin_tagged_sentence_ids")
    try {
      const taggedIds = updatedSentences
        .filter((s) => Boolean(s.isTagged || s.is_tagged))
        .map((s) => s.id);
      localStorage.setItem("mandarin_tagged_sentence_ids", JSON.stringify(taggedIds));
    } catch (e) {
      console.error("Database transaction error: Failed to persist tagged IDs to localStorage", e);
    }

    // 3. Keep starred sentences synchronized if card is also starred
    setStarredSentences((prev) => {
      const exists = prev.some((st) => (targetId && st.id === targetId) || st.text === targetText);
      if (!exists) return prev;
      const updated = prev.map((st) => {
        if ((targetId && st.id === targetId) || st.text === targetText) {
          return {
            ...st,
            isTagged: nextTagged,
            is_tagged: nextTagged,
          };
        }
        return st;
      });
      try {
        localStorage.setItem("mandarin_starred_sentences", JSON.stringify(updated));
      } catch (e) {
        console.error("Database transaction error: Failed to persist updated starredSentences after tag toggle", e);
      }
      return updated;
    });

    // 4. Update state to trigger immediate real-time re-render for 'Show Tagged Only' filter view
    setActiveDoc(updatedDoc);

    const resolvedChapter =
      currentDocSent?.chapterNumber?.trim() ||
      sentence.chapterNumber?.trim() ||
      activeDoc.title?.match(/Chapter\s*(\d+)/i)?.[1] ||
      "General";

    const targetIdx = activeDoc.sentences.findIndex((s) => s.id === sentence.id);
    const cardNum = targetIdx !== -1 ? targetIdx + 1 : (typeof sentence.index === "number" ? sentence.index + 1 : undefined);

    trackChapterModification({
      chapter: resolvedChapter,
      type: "update",
      description: `${nextTagged ? "Tagged" : "Untagged"} sentence ${cardNum ? `Card #${cardNum}` : "card"}`,
      sentenceId: sentence.id,
      sentenceText: targetText || sentence.text,
      sentenceCardNumber: cardNum,
    });
  };

  // Assign Chapter # and Class # to sentences
  const handleAssignSentenceCategory = (
    sentenceId: string,
    chapterNumber: string,
    classNumber: string,
    scope: "single" | "forward" | "all" = "single"
  ) => {
    if (!activeDoc) return;

    const targetIdx = activeDoc.sentences.findIndex((s) => s.id === sentenceId);
    if (targetIdx === -1 && scope !== "all") return;
    const cardNum = targetIdx !== -1 ? targetIdx + 1 : undefined;

    const cleanChapter = chapterNumber ? chapterNumber.trim() : "";
    if (cleanChapter) {
      trackChapterModification({
        chapter: cleanChapter,
        type: scope === "all" ? "update" : "addition",
        description: `Assigned ${scope === "all" ? "all sentences" : scope === "forward" ? "following sentences" : `sentence ${cardNum ? `Card #${cardNum} ` : ""}`}to category`,
        sentenceId,
        sentenceCardNumber: cardNum,
      });
    } else {
      const targetSent = activeDoc.sentences.find((s) => s.id === sentenceId);
      if (targetSent?.chapterNumber) {
        trackChapterModification({
          chapter: targetSent.chapterNumber,
          type: "update",
          description: "Removed chapter category",
          sentenceId,
          sentenceText: targetSent.text,
          sentenceCardNumber: cardNum,
        });
      }
    }

    const updatedSentences = activeDoc.sentences.map((sentence, idx) => {
      let shouldUpdate = false;
      if (scope === "single") {
        shouldUpdate = sentence.id === sentenceId;
      } else if (scope === "forward") {
        shouldUpdate = idx >= targetIdx;
      } else if (scope === "all") {
        shouldUpdate = true;
      }

      if (shouldUpdate) {
        return {
          ...sentence,
          chapterNumber: chapterNumber ? chapterNumber.trim() : undefined,
          classNumber: classNumber ? classNumber.trim() : undefined,
        };
      }
      return sentence;
    });

    const updatedDoc = {
      ...activeDoc,
      sentences: updatedSentences,
    };
    setActiveDoc(updatedDoc);
    try {
      localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(updatedDoc));
    } catch (e) {
      console.error("Failed to update activeDoc in localStorage", e);
    }

    // Keep starred sentences in sync
    setStarredSentences((prev) =>
      prev.map((starred) => {
        const matched = updatedSentences.find((s) => s.id === starred.id);
        if (matched) {
          return {
            ...starred,
            chapterNumber: matched.chapterNumber,
            classNumber: matched.classNumber,
          };
        }
        return starred;
      })
    );
  };

  // Toggle Starred / Review Later Sentence
  const handleToggleStarSentence = (sentence: Sentence) => {
    const pinyinText = sentence.words
      ? sentence.words.map((w) => w.pinyin || w.char).join(" ")
      : "";
    const mandarinText =
      sentence.words && sentence.words.length > 0
        ? sentence.words.map((w) => w.char).join("")
        : sentence.text;
    const resolvedTrans =
      sentence.englishTranslation ||
      sentence.translation ||
      translationService.getCached(mandarinText) ||
      undefined;

    const containsSaved = sentenceContainsSavedWord(sentence, savedWords);
    let willBeStarred = false;
    let isManual = false;

    setStarredSentences((prev) => {
      const exists = prev.some(
        (s) => s.id === sentence.id || (s.text === mandarinText && (!s.documentId || !activeDoc?.id || s.documentId === activeDoc?.id))
      );
      let updated: StarredSentence[];
      if (exists) {
        updated = prev.filter(
          (s) => s.id !== sentence.id && !(s.text === mandarinText && (!s.documentId || !activeDoc?.id || s.documentId === activeDoc?.id))
        );
        willBeStarred = false;
        isManual = false;
      } else {
        const newStarred: StarredSentence = {
          id: sentence.id,
          text: mandarinText,
          pinyin: pinyinText,
          documentTitle: activeDoc?.title,
          docTitle: activeDoc?.title,
          documentId: activeDoc?.id,
          savedAt: Date.now(),
          dateAdded: Date.now(),
          words: sentence.words,
          chapterNumber: sentence.chapterNumber,
          classNumber: sentence.classNumber,
          notes: sentence.notes,
          englishTranslation: resolvedTrans,
          translation: resolvedTrans,
          manualStar: true,
          starredByVocab: containsSaved,
        };
        updated = [newStarred, ...prev];
        willBeStarred = true;
        isManual = true;
      }

      try {
        localStorage.setItem("mandarin_starred_sentences", JSON.stringify(updated));
      } catch (e) {
        console.error("Failed to persist starredSentences to localStorage", e);
      }

      return updated;
    });

    // Also synchronize activeDoc and persist to localStorage
    if (activeDoc && Array.isArray(activeDoc.sentences)) {
      const updatedSentences = activeDoc.sentences.map((s) => {
        const text = s.words && s.words.length > 0 ? s.words.map((w) => w.char).join("") : s.text;
        if (s.id === sentence.id || (text === mandarinText && (!activeDoc?.id || !sentence.id || s.id === sentence.id))) {
          return {
            ...s,
            isStarred: willBeStarred,
            manualStar: isManual,
            starredByVocab: willBeStarred ? containsSaved : false,
          };
        }
        return s;
      });
      const updatedDoc: TextDocument = {
        ...activeDoc,
        sentences: updatedSentences,
      };
      setActiveDoc(updatedDoc);
      try {
        localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(updatedDoc));
      } catch (e) {
        console.error("Failed to persist activeDoc to localStorage", e);
      }
    }
  };

  const handleUpdateSentenceTranslation = (sentenceId: string, translation: string) => {
    const cleanTrans = translation ? translation.trim() : "";
    let targetMandarinText = "";

    if (activeDoc && Array.isArray(activeDoc.sentences)) {
      const targetSentence = activeDoc.sentences.find((s) => s.id === sentenceId);
      const targetIdx = activeDoc.sentences.findIndex((s) => s.id === sentenceId);
      const chapter = targetSentence?.chapterNumber || (activeDoc.title?.match(/Chapter\s*(\d+)/i)?.[1]);
      const cardNum = targetIdx !== -1 ? targetIdx + 1 : (typeof targetSentence?.index === "number" ? targetSentence.index + 1 : undefined);
      if (chapter) {
        trackChapterModification({
          chapter,
          type: "update",
          description: `Translation updated for ${cardNum ? `Card #${cardNum}` : "sentence"}`,
          sentenceId,
          sentenceText: targetSentence?.text,
          sentenceCardNumber: cardNum,
        });
      }

      const updatedSentences = activeDoc.sentences.map((s) => {
        if (s.id === sentenceId) {
          targetMandarinText = s.text;
          return {
            ...s,
            translation: cleanTrans || undefined,
            englishTranslation: cleanTrans || undefined,
          };
        }
        return s;
      });

      const updatedDoc: TextDocument = {
        ...activeDoc,
        sentences: updatedSentences,
      };
      setActiveDoc(updatedDoc);
      try {
        localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(updatedDoc));
      } catch (e) {
        console.error("Failed to update sentence translation in localStorage", e);
      }
    }

    // Update translation database cache for instant 0ms global access
    if (targetMandarinText && cleanTrans) {
      translationService.setCached(targetMandarinText, cleanTrans);
      fetch("/api/translation/update-cache", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newText: targetMandarinText,
          translation: cleanTrans,
        }),
      }).catch((err) => console.warn("Failed to sync translation to server cache", err));
    }

    logLastSentenceUpdate({
      sentenceId,
      sentenceText: targetMandarinText || "",
      editType: "translation",
    });

    // Keep starred sentences in sync and persist reactively
    setStarredSentences((prev) => {
      const updated = prev.map((starred) => {
        if (starred.id === sentenceId) {
          return {
            ...starred,
            translation: cleanTrans || undefined,
            englishTranslation: cleanTrans || undefined,
          };
        }
        return starred;
      });
      try {
        localStorage.setItem("mandarin_starred_sentences", JSON.stringify(updated));
      } catch (e) {
        console.error("Failed to update starred sentences in localStorage", e);
      }
      return updated;
    });
  };

  const handleUpdateSentenceNotes = (sentenceId: string, notes: string) => {
    let targetMandarinText = "";
    if (activeDoc && Array.isArray(activeDoc.sentences)) {
      const targetSentence = activeDoc.sentences.find((s) => s.id === sentenceId);
      const targetIdx = activeDoc.sentences.findIndex((s) => s.id === sentenceId);
      const chapter = targetSentence?.chapterNumber || (activeDoc.title?.match(/Chapter\s*(\d+)/i)?.[1]);
      const cardNum = targetIdx !== -1 ? targetIdx + 1 : (typeof targetSentence?.index === "number" ? targetSentence.index + 1 : undefined);
      if (chapter) {
        trackChapterModification({
          chapter,
          type: "update",
          description: `Notes updated for ${cardNum ? `Card #${cardNum}` : "sentence"}`,
          sentenceId,
          sentenceText: targetSentence?.text,
          sentenceCardNumber: cardNum,
        });
      }

      const updatedSentences = activeDoc.sentences.map((s) => {
        if (s.id === sentenceId) {
          targetMandarinText = s.text;
          return {
            ...s,
            notes: notes ? notes : undefined,
          };
        }
        return s;
      });

      const updatedDoc: TextDocument = {
        ...activeDoc,
        sentences: updatedSentences,
      };
      setActiveDoc(updatedDoc);
      try {
        localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(updatedDoc));
      } catch (e) {
        console.error("Failed to update sentence notes in localStorage", e);
      }
    }

    logLastSentenceUpdate({
      sentenceId,
      sentenceText: targetMandarinText || "",
      editType: "notes",
    });

    // Keep starred sentences in sync and persist reactively
    setStarredSentences((prev) => {
      const updated = prev.map((starred) => {
        if (starred.id === sentenceId) {
          return {
            ...starred,
            notes: notes ? notes : undefined,
          };
        }
        return starred;
      });
      try {
        localStorage.setItem("mandarin_starred_sentences", JSON.stringify(updated));
      } catch (e) {
        console.error("Failed to update starred sentence notes in localStorage", e);
      }
      return updated;
    });
  };

  const handleEditSentence = (
    sentenceId: string,
    newText: string,
    newPinyin?: string,
    newTranslation?: string,
    newNotes?: string,
    chapterNumber?: string,
    classNumber?: string,
    originalText?: string
  ) => {
    const cleanText = newText.trim();
    if (!cleanText) return;

    // Resegment the updated Mandarin text & compute pinyin
    const resegmentedWords = segmentMandarinText(cleanText);
    const generatedPinyin = convertToPinyin(cleanText);
    const finalPinyin = newPinyin?.trim() || generatedPinyin;
    // Align words, syllables, tones, and character details with the updated Pinyin
    const finalWords = applyPinyinToWords(resegmentedWords, finalPinyin);
    const cleanTranslation = newTranslation !== undefined ? (newTranslation ? newTranslation.trim() : undefined) : undefined;
    const cleanNotes = newNotes !== undefined ? (newNotes ? newNotes.trim() : undefined) : undefined;

    let oldText = originalText || "";

    const existingSent =
      activeDoc?.sentences?.find((s) => s.id === sentenceId) ||
      (oldText ? activeDoc?.sentences?.find((s) => s.text === oldText) : undefined);
    const resolvedChapter =
      (chapterNumber !== undefined && chapterNumber.trim()) ||
      existingSent?.chapterNumber ||
      (activeDoc?.title?.match(/Chapter\s*(\d+)/i)?.[1]);

    if (resolvedChapter) {
      const isTextChanged = existingSent && existingSent.text !== cleanText;
      const isTransChanged =
        existingSent &&
        cleanTranslation !== undefined &&
        cleanTranslation !== (existingSent.translation || existingSent.englishTranslation || "");
      const isNotesChanged =
        existingSent &&
        cleanNotes !== undefined &&
        cleanNotes !== (existingSent.notes || "");
      const isChapterChanged =
        existingSent &&
        chapterNumber !== undefined &&
        chapterNumber.trim() !== (existingSent.chapterNumber || "");

      let modType: "edit" | "addition" | "update" = "edit";
      let desc = "Sentence edited";
      if (isChapterChanged && !existingSent?.chapterNumber) {
        modType = "addition";
        desc = "Sentence added";
      } else if (isTextChanged) {
        modType = "edit";
        desc = "Text/Pinyin edited";
      } else if (isTransChanged) {
        modType = "update";
        desc = "Translation updated";
      } else if (isNotesChanged) {
        modType = "update";
        desc = "Notes updated";
      }

      const targetIdx = activeDoc?.sentences?.findIndex((s) => s.id === sentenceId) ?? -1;
      const cardNum = targetIdx !== -1 ? targetIdx + 1 : undefined;

      trackChapterModification({
        chapter: resolvedChapter,
        type: modType,
        description: `${desc}${cardNum ? ` (Card #${cardNum})` : ""}`,
        sentenceId,
        sentenceText: cleanText,
        sentenceCardNumber: cardNum,
      });
    }

    // 1. Update active document state and localStorage reactively
    let updatedSentencesRef: Sentence[] | null = null;
    if (activeDoc && Array.isArray(activeDoc.sentences)) {
      const hasExactIdMatch = activeDoc.sentences.some((s) => s.id === sentenceId);
      const updatedSentences = activeDoc.sentences.map((s) => {
        if (hasExactIdMatch ? s.id === sentenceId : Boolean(oldText && s.text === oldText)) {
          if (!oldText) oldText = s.text;
          return {
            ...s,
            text: cleanText,
            pinyin: finalPinyin,
            words: finalWords,
            translation: cleanTranslation !== undefined ? cleanTranslation : s.translation,
            englishTranslation: cleanTranslation !== undefined ? cleanTranslation : s.englishTranslation,
            notes: cleanNotes !== undefined ? cleanNotes : s.notes,
            chapterNumber:
              chapterNumber !== undefined
                ? chapterNumber
                  ? chapterNumber.trim()
                  : undefined
                : s.chapterNumber,
            classNumber:
              classNumber !== undefined
                ? classNumber
                  ? classNumber.trim()
                  : undefined
                : s.classNumber,
          };
        }
        return s;
      });
      updatedSentencesRef = updatedSentences;

      const updatedDoc: TextDocument = {
        ...activeDoc,
        rawText: updatedSentences.map((s) => s.text).join("\n"),
        sentences: updatedSentences,
      };

      setActiveDoc(updatedDoc);
      try {
        localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(updatedDoc));
        localStorage.setItem("mandarin_sentences", JSON.stringify(updatedSentences));
      } catch (e) {
        console.error("Failed to persist updated document to localStorage", e);
      }
    }

    // 2. Reactively update active studio sentence or inspected word if active
    if (activeStudioSentence && (activeStudioSentence.id === sentenceId || (oldText && activeStudioSentence.text === oldText))) {
      setActiveStudioSentence({
        ...activeStudioSentence,
        text: cleanText,
        pinyin: finalPinyin,
        words: finalWords,
        translation: cleanTranslation !== undefined ? cleanTranslation : activeStudioSentence.translation,
        englishTranslation: cleanTranslation !== undefined ? cleanTranslation : activeStudioSentence.englishTranslation,
        notes: cleanNotes !== undefined ? cleanNotes : activeStudioSentence.notes,
      });
    }

    if (inspectedWord && oldText && inspectedWord.sentenceContext === oldText) {
      setInspectedWord({
        ...inspectedWord,
        sentenceContext: cleanText,
      });
    }

    // 3. Reactively refresh translation database & local cache
    const anotherCardUsesOldText = Boolean(
      oldText && updatedSentencesRef?.some((s) => s.id !== sentenceId && s.text === oldText)
    );
    if (oldText && oldText !== cleanText && !anotherCardUsesOldText) {
      translationService.removeCached(oldText);
    }
    if (cleanTranslation) {
      translationService.setCached(cleanText, cleanTranslation);
    } else if (cleanTranslation === "" && !anotherCardUsesOldText) {
      translationService.removeCached(cleanText);
    }

    // 4. Reactively sync server-side cache and persist immediately to database table
    fetch("/api/translation/update-cache", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        oldText,
        newText: cleanText,
        translation: cleanTranslation || "",
      }),
    }).catch((err) => {
      console.warn("Failed to sync translation to server cache", err);
    });

    // Immediate database table persistence
    const dbSentencePayload = {
      id: sentenceId,
      sentenceId,
      text: cleanText,
      pinyin: finalPinyin,
      words: finalWords,
      translation: cleanTranslation,
      englishTranslation: cleanTranslation,
      notes: cleanNotes,
      chapterNumber,
      classNumber,
      oldText,
    };

    fetch("/api/sentences/update", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(dbSentencePayload),
    }).catch((err) => {
      console.warn("Failed to persist sentence update to server database", err);
    });

    fetch(`/api/sentences/${encodeURIComponent(sentenceId)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(dbSentencePayload),
    }).catch(() => {});

    logLastSentenceUpdate({
      sentenceId,
      sentenceText: cleanText,
      editType: "text",
    });

    // 5. Keep starred sentences in sync and persist reactively
    setStarredSentences((prev) => {
      const hasStarredIdMatch = prev.some((st) => st.id === sentenceId);
      const updated = prev.map((starred) => {
        if (hasStarredIdMatch ? starred.id === sentenceId : Boolean(oldText && starred.text === oldText)) {
          return {
            ...starred,
            text: cleanText,
            pinyin: finalPinyin,
            words: finalWords,
            translation: cleanTranslation !== undefined ? cleanTranslation : starred.translation,
            englishTranslation: cleanTranslation !== undefined ? cleanTranslation : starred.englishTranslation,
            notes: cleanNotes !== undefined ? cleanNotes : starred.notes,
            chapterNumber:
              chapterNumber !== undefined
                ? chapterNumber
                  ? chapterNumber.trim()
                  : undefined
                : starred.chapterNumber,
            classNumber:
              classNumber !== undefined
                ? classNumber
                  ? classNumber.trim()
                  : undefined
                : starred.classNumber,
          };
        }
        return starred;
      });
      try {
        localStorage.setItem("mandarin_starred_sentences", JSON.stringify(updated));
      } catch (e) {
        console.error("Failed to persist starred sentences to localStorage", e);
      }
      return updated;
    });

    // 6. Broadcast real-time sentence update event across all views
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("mandarin_sentence_updated", {
          detail: {
            sentenceId,
            text: cleanText,
            pinyin: finalPinyin,
            words: finalWords,
            translation: cleanTranslation,
            notes: cleanNotes,
            chapterNumber,
            classNumber,
          },
        })
      );
    }
  };

  const handleAppendExampleToActiveDeck = ({
    chinese,
    pinyin,
    english,
    sourceSentence,
    notes,
  }: {
    chinese: string;
    pinyin?: string;
    english?: string;
    sourceSentence?: Sentence | null;
    notes?: string;
  }) => {
    const cleanText = chinese.trim();
    if (!cleanText || !activeDoc) return;

    const existingSentences = Array.isArray(activeDoc.sentences) ? activeDoc.sentences : [];
    const maxImportIndex = existingSentences.reduce((max, s, idx) => {
      const candidate =
        s.import_index !== undefined && s.import_index !== null
          ? s.import_index
          : s.importIndex !== undefined && s.importIndex !== null
          ? s.importIndex
          : s.index !== undefined
          ? s.index + 1
          : idx + 1;
      return Math.max(max, candidate);
    }, 0);

    const nextIndex = existingSentences.length;
    const nextImportIndex = maxImportIndex + 1;
    const resegmentedWords = segmentMandarinText(cleanText);
    const finalPinyin = pinyin?.trim() || convertToPinyin(cleanText);
    const finalWords = applyPinyinToWords(resegmentedWords, finalPinyin);
    const cleanEnglish = english?.trim() || undefined;

    if (cleanEnglish) {
      translationService.setCached(cleanText, cleanEnglish);
    }

    const rawNewSentence: Sentence = {
      id: `sent-example-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      index: nextIndex,
      import_index: nextImportIndex,
      importIndex: nextImportIndex,
      text: cleanText,
      pinyin: finalPinyin,
      words: finalWords,
      translation: cleanEnglish,
      englishTranslation: cleanEnglish,
      notes: notes?.trim() || "Added by the Example Phrases",
      chapterNumber: sourceSentence?.chapterNumber,
      classNumber: sourceSentence?.classNumber,
      isTagged: false,
      is_tagged: false,
      excludeFromQuiz: false,
    };

    const [enforcedSentence] = applyRuleBasedOverridesToSentences([rawNewSentence]);
    const finalNewSentence = enforcedSentence || rawNewSentence;

    const updatedSentences = [...existingSentences, finalNewSentence];
    const updatedRawText = activeDoc.rawText
      ? `${activeDoc.rawText}\n${cleanText}`
      : updatedSentences.map((s) => s.text).join("\n");

    const updatedDoc: TextDocument = {
      ...activeDoc,
      rawText: updatedRawText,
      sentences: updatedSentences,
    };

    setActiveDoc(updatedDoc);

    try {
      localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(updatedDoc));
      localStorage.setItem("mandarin_sentences", JSON.stringify(updatedSentences));
      localStorage.removeItem("mandarin_doc_cleared");
      fetch("/api/sentences/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sentences: updatedSentences }),
      }).catch(() => {});
    } catch (e) {
      console.error("Failed to persist appended example sentence to localStorage", e);
    }

    const resolvedChapter =
      finalNewSentence.chapterNumber?.trim() ||
      activeDoc.title?.match(/Chapter\s*(\d+)/i)?.[1] ||
      "General";

    trackChapterModification({
      chapter: resolvedChapter,
      type: "addition",
      description: `Added example phrase to active deck (Card #${nextImportIndex})`,
      sentenceId: finalNewSentence.id,
      sentenceText: cleanText,
      sentenceCardNumber: nextImportIndex,
    });

    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("mandarin_sentence_updated", {
          detail: {
            sentenceId: finalNewSentence.id,
            text: cleanText,
            pinyin: finalPinyin,
            words: finalWords,
            translation: cleanEnglish,
            notes: finalNewSentence.notes,
          },
        })
      );
      window.dispatchEvent(
        new CustomEvent("app_toast_notification", {
          detail: `Sent to Active Deck as Card #${nextImportIndex}: "${cleanText}"`,
        })
      );
    }
  };

  const handleRemoveStarredSentence = (id: string) => {
    let removedText = "";
    setStarredSentences((prev) => {
      const target = prev.find((s) => s.id === id);
      if (target) removedText = target.text;
      const updated = prev.filter((s) => s.id !== id);
      try {
        localStorage.setItem("mandarin_starred_sentences", JSON.stringify(updated));
      } catch (e) {
        console.error("Failed to persist starredSentences to localStorage", e);
      }
      return updated;
    });

    if (activeDoc && Array.isArray(activeDoc.sentences)) {
      const updatedSentences = activeDoc.sentences.map((s) => {
        const text = s.words && s.words.length > 0 ? s.words.map((w) => w.char).join("") : s.text;
        if (s.id === id || (removedText && text === removedText)) {
          return { ...s, isStarred: false, manualStar: false, starredByVocab: false };
        }
        return s;
      });
      const updatedDoc: TextDocument = { ...activeDoc, sentences: updatedSentences };
      setActiveDoc(updatedDoc);
      try {
        localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(updatedDoc));
      } catch {}
    }
  };

  const handleClearAllStarredSentences = () => {
    setStarredSentences([]);
    try {
      localStorage.setItem("mandarin_starred_sentences", JSON.stringify([]));
    } catch (e) {
      console.error("Failed to clear starredSentences in localStorage", e);
    }
    if (activeDoc && Array.isArray(activeDoc.sentences)) {
      const updatedSentences = activeDoc.sentences.map((s) => ({
        ...s,
        isStarred: false,
        manualStar: false,
        starredByVocab: false,
      }));
      const updatedDoc: TextDocument = { ...activeDoc, sentences: updatedSentences };
      setActiveDoc(updatedDoc);
      try {
        localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(updatedDoc));
      } catch {}
    }
  };

  const refreshInspectedWordFromDictionaries = useCallback(
    (
      refreshedDocSentences?: Sentence[],
      editedEntry?: CustomCompoundEntry | null,
      previousWord?: string
    ) => {
      setInspectedWord((prev) => {
        if (!prev) return null;
        const prevChar = (prev.wordItem.char || "").trim();
        const prevWordClean = (previousWord || "").trim();
        const editedWordClean = (editedEntry?.word || "").trim();

        const isEditingThisWord =
          Boolean(editedEntry) &&
          (editedWordClean === prevChar || (Boolean(prevWordClean) && prevWordClean === prevChar));

        const targetChar = isEditingThisWord && editedWordClean ? editedWordClean : prevChar;
        const storedEntry =
          (isEditingThisWord ? editedEntry : undefined) ||
          getCustomCompoundEntryByWord(targetChar, true);

        let matchedToken: WordItem | undefined;
        if (Array.isArray(refreshedDocSentences) && refreshedDocSentences.length > 0) {
          const contextSentence = prev.sentenceContext
            ? refreshedDocSentences.find((s) => s.text === prev.sentenceContext)
            : undefined;
          if (contextSentence?.words) {
            matchedToken = contextSentence.words.find(
              (w) => (w.char || "").trim() === targetChar
            );
          }
          if (!matchedToken) {
            for (const s of refreshedDocSentences) {
              const found = s.words?.find((w) => (w.char || "").trim() === targetChar);
              if (found) {
                matchedToken = found;
                break;
              }
            }
          }
        }

        const segmentedFallback = targetChar ? segmentMandarinText(targetChar) : [];
        const singleSegmented =
          segmentedFallback.length === 1 && segmentedFallback[0].char.trim() === targetChar
            ? segmentedFallback[0]
            : undefined;

        const baseWord = matchedToken || singleSegmented || prev.wordItem;
        const resolvedPinyin =
          (storedEntry?.pinyin && storedEntry.pinyin.trim()) ||
          (matchedToken?.pinyin && matchedToken.pinyin.trim()) ||
          (singleSegmented?.pinyin && singleSegmented.pinyin.trim()) ||
          convertToPinyin(targetChar) ||
          prev.wordItem.pinyin;

        const resolvedMeaning = storedEntry
          ? storedEntry.englishTranslation?.trim() || undefined
          : matchedToken?.meaning || singleSegmented?.meaning || prev.wordItem.meaning;

        const chars = Array.from(targetChar);
        const syllables = resolvedPinyin.trim().split(/\s+/).filter(Boolean);
        const rebuiltCharDetails =
          chars.length > 1
            ? chars.map((ch, idx) => {
                const syl =
                  syllables.length === chars.length
                    ? syllables[idx]
                    : matchedToken?.charDetails?.[idx]?.pinyin ||
                      singleSegmented?.charDetails?.[idx]?.pinyin ||
                      convertToPinyin(ch);
                return {
                  char: ch,
                  pinyin: syl,
                  toneNumber: getToneNumber(syl),
                };
              })
            : baseWord.charDetails;

        return {
          ...prev,
          wordItem: {
            ...baseWord,
            char: targetChar,
            pinyin: resolvedPinyin,
            toneNumber: getToneNumber(resolvedPinyin) || baseWord.toneNumber,
            meaning: resolvedMeaning,
            isCustomCompound: storedEntry
              ? storedEntry.enabled !== false && storedEntry.isEnabled !== false
              : Boolean(matchedToken?.isCustomCompound ?? singleSegmented?.isCustomCompound),
            charDetails: rebuiltCharDetails,
          },
        };
      });
    },
    []
  );

  // Re-evaluates and re-segments all current sentences strictly against the Custom Compound Dictionary
  const handleRefreshCompoundWords = (
    silent: boolean = false,
    editedEntry?: CustomCompoundEntry | null,
    previousWord?: string
  ) => {
    rebuildSegmentationEngine(true);

    let refreshedSentencesForInspector: Sentence[] | undefined;

    if (activeDoc && Array.isArray(activeDoc.sentences) && activeDoc.sentences.length > 0) {
      const refreshedSentences = refreshAllSentencesCompounds(activeDoc.sentences);
      refreshedSentencesForInspector = refreshedSentences;
      const updatedDoc: TextDocument = {
        ...activeDoc,
        sentences: refreshedSentences,
      };

      setActiveDoc(updatedDoc);
      try {
        localStorage.setItem(
          "mandarin_last_uploaded_doc",
          JSON.stringify(updatedDoc)
        );
      } catch (e) {
        console.error("Failed to save refreshed doc to localStorage", e);
      }

      if (!silent) {
        setRefreshNotification(
          `Resegmented ${refreshedSentences.length} sentences. Non-custom compound words reverted to individual characters.`
        );
        setTimeout(() => {
          setRefreshNotification(null);
        }, 4000);
      }
    } else if (!silent) {
      setRefreshNotification("No active document loaded to refresh.");
      setTimeout(() => setRefreshNotification(null), 3500);
    }

    // Also refresh starred sentences
    if (starredSentences.length > 0) {
      setStarredSentences((prev) => refreshAllSentencesCompounds(prev as any) as any);
    }

    setCustomCompoundEntries(getCustomCompoundEntries());
    refreshInspectedWordFromDictionaries(refreshedSentencesForInspector, editedEntry, previousWord);
  };

  const handleSaveSentenceTimestamps = (
    sentenceTimestamps: { sentenceId: string; audioStartTime?: number }[]
  ) => {
    if (!activeDoc) return;
    const timestampMap = new Map<string, number | undefined>();
    sentenceTimestamps.forEach((st) => timestampMap.set(st.sentenceId, st.audioStartTime));

    const updatedSentences = activeDoc.sentences.map((sentence) => {
      if (timestampMap.has(sentence.id)) {
        return {
          ...sentence,
          audioStartTime: timestampMap.get(sentence.id),
        };
      }
      return sentence;
    });

    const updatedDoc: TextDocument = { ...activeDoc, sentences: updatedSentences };
    setActiveDoc(updatedDoc);

    const chapters = new Set(
      activeDoc.sentences
        .filter((s) => timestampMap.has(s.id) && s.chapterNumber?.trim())
        .map((s) => s.chapterNumber!.trim())
    );
    if (chapters.size > 0) {
      chapters.forEach((ch) => {
        trackChapterModification({
          chapter: ch,
          type: "update",
          description: "Updated audio timestamps",
        });
      });
    } else {
      const resolvedChapter =
        activeDoc.title?.match(/Chapter\s*(\d+)/i)?.[1] ||
        (activeDoc.sentences.find((s) => s.chapterNumber?.trim())?.chapterNumber?.trim()) ||
        "General";
      trackChapterModification({
        chapter: resolvedChapter,
        type: "update",
        description: "Updated audio synchronization timestamps",
      });
    }
    try {
      localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(updatedDoc));
      const docsJson = localStorage.getItem("mandarin_docs");
      if (docsJson) {
        const docs = JSON.parse(docsJson);
        if (Array.isArray(docs)) {
          const idx = docs.findIndex((d: TextDocument) => d.id === updatedDoc.id);
          if (idx !== -1) {
            docs[idx] = updatedDoc;
            localStorage.setItem("mandarin_docs", JSON.stringify(docs));
          }
        }
      }
    } catch {}

    setRefreshNotification("Audio timestamps synchronized and saved successfully.");
    setTimeout(() => setRefreshNotification(null), 4000);
  };

  // Commit reordered, added, duplicated, or deleted sentences from RearrangeCardsModal
  const handleReorderSentences = (reorderedSentences: Sentence[]) => {
    if (!activeDoc) return;
    const reindexedSentences = reorderedSentences.map((s, idx) => ({
      ...s,
      index: idx,
      import_index: idx + 1,
      importIndex: idx + 1,
    }));
    const retainedIds = new Set(reindexedSentences.map((s) => s.id));
    const updatedDoc: TextDocument = {
      ...activeDoc,
      rawText: reindexedSentences.map((s) => s.text).join("\n"),
      sentences: reindexedSentences,
    };
    setActiveDoc(updatedDoc);
    setStarredSentences((prev) => prev.filter((s) => retainedIds.has(s.id)));

    const chapters = new Set(
      reindexedSentences
        .map((s) => s.chapterNumber?.trim())
        .filter(Boolean) as string[]
    );
    if (chapters.size > 0) {
      chapters.forEach((ch) => {
        trackChapterModification({
          chapter: ch,
          type: "update",
          description: "Updated card arrangement / deck",
        });
      });
    } else {
      const resolvedChapter =
        activeDoc.title?.match(/Chapter\s*(\d+)/i)?.[1] ||
        (reindexedSentences.find((s) => s.chapterNumber?.trim())?.chapterNumber?.trim()) ||
        "General";
      trackChapterModification({
        chapter: resolvedChapter,
        type: "update",
        description: "Updated card arrangement / deck",
      });
    }
    try {
      localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(updatedDoc));
      localStorage.setItem("mandarin_sentences", JSON.stringify(reindexedSentences));
      if (reindexedSentences.length === 0) {
        localStorage.setItem("mandarin_doc_cleared", "true");
      } else {
        localStorage.removeItem("mandarin_doc_cleared");
      }
      const storedTagged = localStorage.getItem("mandarin_tagged_sentence_ids");
      if (storedTagged) {
        const ids: string[] = JSON.parse(storedTagged);
        if (Array.isArray(ids)) {
          localStorage.setItem(
            "mandarin_tagged_sentence_ids",
            JSON.stringify(ids.filter((id) => retainedIds.has(id)))
          );
        }
      }
      const docsJson = localStorage.getItem("mandarin_docs");
      if (docsJson) {
        const docs = JSON.parse(docsJson);
        if (Array.isArray(docs)) {
          const idx = docs.findIndex((d: any) => d.id === updatedDoc.id);
          if (idx !== -1) {
            docs[idx] = updatedDoc;
            localStorage.setItem("mandarin_docs", JSON.stringify(docs));
          }
        }
      }
      fetch("/api/sentences/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sentences: reindexedSentences }),
      }).catch(() => {});
    } catch (e) {
      console.error("Failed to persist reordered sentences to localStorage", e);
    }

    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("mandarin_sentence_updated"));
      window.dispatchEvent(new CustomEvent("storage"));
    }

    setRefreshNotification("Card deck updated successfully.");
    setTimeout(() => setRefreshNotification(null), 3500);
  };

  // Commit and persist chapter changes callback when user saves from the notification banner
  const handleCommitSaveChapterChanges = useCallback(() => {
    if (activeDoc) {
      try {
        localStorage.setItem("mandarin_last_uploaded_doc", JSON.stringify(activeDoc));
        if (activeDoc.sentences) {
          localStorage.setItem("mandarin_sentences", JSON.stringify(activeDoc.sentences));
        }
        const docsJson = localStorage.getItem("mandarin_docs");
        if (docsJson) {
          const docs = JSON.parse(docsJson);
          if (Array.isArray(docs)) {
            const idx = docs.findIndex((d: any) => d.id === activeDoc.id);
            if (idx !== -1) {
              docs[idx] = activeDoc;
              localStorage.setItem("mandarin_docs", JSON.stringify(docs));
            }
          }
        }
      } catch (e) {
        console.error("Failed to commit chapter changes to localStorage", e);
      }
    }
    setRefreshNotification("All chapter modifications saved successfully.");
    setTimeout(() => setRefreshNotification(null), 3500);
  }, [activeDoc]);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-sans selection:bg-rose-500 selection:text-white">
      {/* Top Header Region with Navigation & Temporary Chapter Notification Banner */}
      <div className={`sticky top-0 ${isOptionsMenuOpen ? "z-50" : "z-40"} bg-white dark:bg-slate-900`}>
        <Navbar
          onOptionsOpenChange={setIsOptionsMenuOpen}
          onOpenUpload={() => setIsUploadOpen(true)}
          onOpenSettings={() => setIsSettingsOpen(true)}
          onOpenVocab={() => setIsVocabOpen(true)}
          onOpenActiveChanges={() => setIsActiveChangesOpen(true)}
          onOpenSync={() => setIsSyncOpen(true)}
          onOpenCloudImport={() => setIsCloudImportOpen(true)}
          onOpenAbout={() => setIsAboutOpen(true)}
          onOpenReviewLater={() => setIsReviewLaterOpen(true)}
          onOpenPracticeMode={() => setIsPracticeModeOpen(true)}
          onOpenRuleBasedModal={() => setIsRuleBasedModalOpen(true)}
          ruleBasedCount={activeRuleCount}
          practiceCount={practiceQuestionCount}
          hasMp3={hasLessonMp3}
          audioTimestampCount={
            (activeDoc?.sentences || []).filter((s) => typeof s.audioStartTime === "number").length
          }
          onOpenAudioSync={() => setIsAudioSyncModalOpen(true)}
          onOpenRearrangeCards={() => setIsRearrangeCardsOpen(true)}
          onClearAll={handleClearAll}
          onClearVocabulary={handleClearVocabulary}
          onClearCompoundDictionary={handleClearCompoundDictionary}
          onClearEntireDatabase={handleClearEntireDatabase}
          onClearMultiple={handleClearMultiple}
          onRefreshCompoundWords={handleRefreshCompoundWords}
          onOpenCompoundDict={() => {
            setInitialCompoundContext(undefined);
            setIsCompoundDictOpen(true);
          }}
          customCompoundCount={customCompoundEntries.length}
          showAllTranslations={showAllTranslations}
          onToggleShowAllTranslations={handleToggleShowAllTranslations}
          savedWordsCount={Array.isArray(savedWords) ? savedWords.length : 0}
          sentenceCount={activeDoc?.sentences?.length || 0}
          hasDocument={!!activeDoc && (activeDoc.sentences?.length || 0) > 0}
          isFocusMode={isFocusMode}
          onToggleFocusMode={handleToggleFocusMode}
          isControlsHidden={isControlsHidden}
          onToggleHideControls={handleToggleHideControls}
          documentTitle={activeDoc?.title || "Mandarin Reader"}
          hskLevel={activeDoc?.hskLevel}
          geminiAvailable={true}
          isDarkMode={isDarkMode}
          starredCount={Array.isArray(starredSentences) ? starredSentences.length : 0}
          onToggleDarkMode={() => setIsDarkMode((prev) => !prev)}
        />
        {/* Real-time Status Indicator Banner in Top Header (Shown when unsaved changes exist) */}
        <ChapterModificationsBanner onCommitSave={handleCommitSaveChapterChanges} />
      </div>

      {/* Main Screen Content: Mandarin Text Reader Canvas */}
      <main className="flex-1 flex flex-col min-h-0">
        <TextReaderView
          document={activeDoc}
          activeCardId={activeCardId}
          onClearActiveCardId={() => setActiveCardId(null)}
          targetScrollSentenceId={targetScrollSentenceId}
          onClearTargetScrollSentenceId={() => setTargetScrollSentenceId(null)}
          settings={audioSettings}
          savedWords={savedWords}
          starredSentenceIds={starredSentences.map((s) => s.id)}
          starredSentences={starredSentences}
          activeVocabFilters={activeVocabFilters}
          onUpdateVocabFilters={setActiveVocabFilters}
          isFocusMode={isFocusMode}
          onToggleFocusMode={handleToggleFocusMode}
          isControlsHidden={isControlsHidden}
          onToggleHideControls={handleToggleHideControls}
          onSetHideControls={handleSetHideControls}
          showAllTranslations={showAllTranslations}
          onUpdateSettings={setAudioSettings}
          onUpdateSentenceNotes={handleUpdateSentenceNotes}
          onUpdateSentenceTranslation={handleUpdateSentenceTranslation}
          onEditSentence={handleEditSentence}
          onAppendExampleToDeck={handleAppendExampleToActiveDeck}
          onSelectWord={(word, context) =>
            setInspectedWord({ wordItem: word, sentenceContext: context })
          }
          onOpenPronunciationStudio={(sentence) =>
            setActiveStudioSentence(sentence)
          }
          onOpenAnalysis={handleFetchPassageAnalysis}
          onClearAll={handleClearAll}
          onDeleteSentence={handleDeleteSentence}
          onToggleMuteSentence={handleToggleMuteSentence}
          onToggleExcludeQuizSentence={handleToggleExcludeQuizSentence}
          onToggleTagSentence={handleToggleTagSentence}
          customCompounds={customCompoundEntries}
          onToggleStarSentence={handleToggleStarSentence}
          onAssignSentenceCategory={handleAssignSentenceCategory}
          onOpenReviewLater={() => setIsReviewLaterOpen(true)}
          onOpenUpload={() => setIsUploadOpen(true)}
          onOpenCloudImport={() => setIsCloudImportOpen(true)}
        />
      </main>

      {/* Active Changes Detailed Breakdown & Audit Modal Overlay (matches Audio Sync & Compound Dict pattern) */}
      <ActiveChangesScreen
        isOpen={isActiveChangesOpen}
        onClose={handleCloseActiveChanges}
        onExit={handleCloseActiveChanges}
        onCommitSave={handleCommitSaveChapterChanges}
        onNavigateToSentence={(sentenceId) => {
          setTargetScrollSentenceId(sentenceId);
          setActiveCardId(sentenceId);
          handleCloseActiveChanges();
        }}
        documentTitle={activeDoc?.title || "Mandarin Reader"}
        isDarkMode={isDarkMode}
      />

      {/* Upload TXT Modal */}
      <TxtUploaderModal
        isOpen={isUploadOpen}
        onClose={() => setIsUploadOpen(false)}
        onTextLoaded={handleTextLoaded}
        existingSentenceCount={activeDoc?.sentences?.length || 0}
        existingCompoundCount={customCompoundEntries.length}
        audioSettings={audioSettings}
        onUpdateAudioSettings={setAudioSettings}
      />

      {/* Voice & Preferences Modal */}
      <VoiceSettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        settings={audioSettings}
        onUpdateSettings={setAudioSettings}
        onOpenSync={() => setIsSyncOpen(true)}
        onOpenRuleBasedModal={() => setIsRuleBasedModalOpen(true)}
        isDarkMode={isDarkMode}
        onToggleDarkMode={() => setIsDarkMode((prev) => !prev)}
      />

      {/* Word Lookup Dictionary Modal (Character Details) */}
      <WordLookupModal
        wordItem={inspectedWord?.wordItem || null}
        sentenceContext={inspectedWord?.sentenceContext}
        onClose={() => setInspectedWord(null)}
        onSaveWord={handleSaveWord}
        onUpdateWord={handleUpdateWord}
        onDeleteSavedWord={(wordId, wordChar) => {
          handleRemoveWord(wordId || "", wordChar);
        }}
        onGlobalTranslationUpdate={handleGlobalWordTranslationUpdate}
        existingSavedWord={
          inspectedWord
            ? savedWords.find((w) => (w.word || "").trim() === (inspectedWord.wordItem.char || "").trim()) || null
            : null
        }
        isSaved={
          inspectedWord
            ? savedWords.some((w) => (w.word || "").trim() === (inspectedWord.wordItem.char || "").trim())
            : false
        }
        onFilterByWord={(word) => {
          handleFilterByVocabWord(word);
          setInspectedWord(null);
        }}
        onOpenCompoundDict={(wordOrContext) => {
          if (typeof wordOrContext === "string") {
            setInitialCompoundContext({ word: wordOrContext });
          } else {
            setInitialCompoundContext(wordOrContext);
          }
          setIsCompoundDictOpen(true);
        }}
        onRemoveCustomCompound={(word) => {
          deleteCustomCompoundWord(word);
          const resolvedChapter =
            activeDoc?.title?.match(/Chapter\s*(\d+)/i)?.[1] ||
            (activeDoc?.sentences?.find((s) => s.chapterNumber?.trim())?.chapterNumber?.trim()) ||
            "General";
          trackChapterModification({
            chapter: resolvedChapter,
            type: "update",
            description: `Removed compound dictionary item "${word}"`,
          });
          handleRefreshCompoundWords(true);
          setInspectedWord(null);
        }}
        activeLessonSentences={activeDoc?.sentences || []}
        onOpenPronunciationStudio={(sentence) => {
          setActiveStudioSentence(sentence);
        }}
        suppressAutoPlay={isCompoundDictOpen}
      />

      {/* Custom Compound Word Dictionary Management Modal */}
      <CustomCompoundDictionaryModal
        isOpen={isCompoundDictOpen}
        onClose={() => {
          setIsCompoundDictOpen(false);
          setInitialCompoundContext(undefined);
          setCustomCompoundEntries(getCustomCompoundEntries());
          handleRefreshCompoundWords(true);
        }}
        onApplyAndResegment={(savedEntry, previousWord) => {
          handleRefreshCompoundWords(false, savedEntry, previousWord);
          setCustomCompoundEntries(getCustomCompoundEntries());
        }}
        currentDocumentSentences={activeDoc?.sentences || []}
        initialContext={initialCompoundContext}
      />

      {/* AI Real-Time Pronunciation Studio */}
      <PronunciationStudio
        sentence={activeStudioSentence}
        onClose={() => setActiveStudioSentence(null)}
        settings={audioSettings}
      />

      {/* AI Text Passage Overview Drawer */}
      <TextAnalysisDrawer
        isOpen={isAnalysisOpen}
        onClose={() => setIsAnalysisOpen(false)}
        analysis={docAnalysis}
        isLoading={isAnalyzingText}
        onSaveVocab={handleSaveWord}
      />

      {/* Saved Vocabulary Flashcard Drawer */}
      <ErrorBoundary
        fallbackTitle="Unable to Display Saved Vocabulary"
        fallbackMessage="There was a temporary issue rendering the vocabulary notebook. Please try reopening or refreshing."
        onReset={() => setIsVocabOpen(false)}
      >
        <VocabularyDrawer
          isOpen={isVocabOpen}
          onClose={() => setIsVocabOpen(false)}
          savedWords={Array.isArray(savedWords) ? savedWords : []}
          onRemoveWord={handleRemoveWord}
          onUpdateWord={handleUpdateWord}
          onAddWord={handleSaveWord}
          onClearAllVocab={handleClearVocabulary}
          onOpenSync={() => setIsSyncOpen(true)}
          onImportVocabulary={handleImportVocabulary}
          onExportVocabulary={() => setIsVocabExportOpen(true)}
          documentSentences={activeDoc?.sentences || []}
          onFilterSentencesByVocab={(word) => {
            handleFilterByVocabWord(word);
            setIsVocabOpen(false);
          }}
        />
      </ErrorBoundary>

      {/* Structured Vocabulary Export Modal */}
      <VocabularyExportModal
        isOpen={isVocabExportOpen}
        onClose={() => setIsVocabExportOpen(false)}
        savedWords={savedWords}
        onExportSuccess={(fileName, count) => {
          setRefreshNotification(`Exported ${count} saved vocabulary words as "${fileName}"`);
          setTimeout(() => setRefreshNotification(null), 4000);
        }}
      />

      {/* Structured Vocabulary Import Modal */}
      <VocabularyImportModal
        isOpen={isVocabImportOpen}
        onClose={() => setIsVocabImportOpen(false)}
        currentSavedWords={savedWords}
        onImportComplete={(newWords, mode, summary) => {
          handleImportVocabulary(newWords, mode, summary);
        }}
      />

      {/* Review Later / Starred Sentences Drawer */}
      <ReviewLaterDrawer
        isOpen={isReviewLaterOpen}
        onClose={() => setIsReviewLaterOpen(false)}
        starredSentences={starredSentences}
        onToggleStarSentence={handleToggleStarSentence}
        onUpdateSentenceNotes={handleUpdateSentenceNotes}
        onUpdateSentenceTranslation={handleUpdateSentenceTranslation}
        onEditSentence={handleEditSentence}
        onClearAllStarred={handleClearAllStarredSentences}
        onSelectWord={(word, context) =>
          setInspectedWord({ wordItem: word, sentenceContext: context })
        }
        onOpenPronunciationStudio={(sentence) =>
          setActiveStudioSentence(sentence)
        }
      />

      {/* Quick Sync & Cross-Device Backup Modal */}
      <QuickSyncModal
        isOpen={isSyncOpen}
        onClose={() => setIsSyncOpen(false)}
        savedWords={savedWords}
        starredSentenceIds={starredSentences.map((s) => s.id)}
        starredSentences={starredSentences}
        currentDocument={activeDoc}
        audioSettings={audioSettings}
        onUpdateAudioSettings={setAudioSettings}
        onImportData={handleImportSyncData}
        existingCompoundCount={customCompoundEntries.length}
      />

      {/* Cloud Lesson Import Modal */}
      <CloudLessonImportModal
        isOpen={isCloudImportOpen}
        onClose={() => setIsCloudImportOpen(false)}
        onImportData={handleImportSyncData}
        onSuccessNotification={(msg) => {
          setRefreshNotification(msg);
          setTimeout(() => setRefreshNotification(null), 5000);
        }}
        existingCompoundCount={customCompoundEntries.length}
        audioSettings={audioSettings}
      />

      {/* About & System Metadata Modal */}
      <AboutModal
        isOpen={isAboutOpen}
        onClose={() => setIsAboutOpen(false)}
        sentenceCount={activeDoc?.sentences?.length || 0}
        starredSentenceCount={starredSentences.length}
        savedVocabCount={savedWords.length}
        compoundDictCount={customCompoundEntries.length}
        activeDocTitle={activeDoc?.title || "Active Document"}
      />

      {/* Practice Mode (Fill-in-the-Blank Cloze Test) Modal */}
      <PracticeModeModal
        isOpen={isPracticeModeOpen}
        onClose={() => {
          setIsPracticeModeOpen(false);
        }}
        starredSentences={starredSentences}
        savedWords={savedWords}
        customCompounds={customCompoundEntries}
        activeDoc={activeDoc}
        audioSettings={audioSettings}
        onIncrementMastery={handleIncrementMastery}
        onNavigateToSentence={(sentenceId) => {
          try {
            localStorage.setItem("mandarin_active_card_id", sentenceId);
            localStorage.setItem("mandarin_last_active_sentence_id", sentenceId);
          } catch {}
          setTargetScrollSentenceId(sentenceId);
          setActiveCardId(sentenceId);
          setIsPracticeModeOpen(false);
        }}
      />

      {/* Audio Synchronize Setup Modal */}
      <AudioSyncSetupModal
        isOpen={isAudioSyncModalOpen}
        onClose={() => setIsAudioSyncModalOpen(false)}
        document={activeDoc}
        onSaveTimestamps={handleSaveSentenceTimestamps}
        onToggleTagSentence={handleToggleTagSentence}
        onDeleteSentence={handleDeleteSentence}
      />

      {/* Rearrange Cards (Drag-and-Drop Sequence Management) Modal */}
      <RearrangeCardsModal
        isOpen={isRearrangeCardsOpen}
        onClose={() => setIsRearrangeCardsOpen(false)}
        document={activeDoc}
        onSaveOrder={handleReorderSentences}
      />

      {/* Global Rule-Based Dictionary Overrides ("RuleBased" File) Modal */}
      <RuleBasedOverridesModal
        isOpen={isRuleBasedModalOpen}
        onClose={() => setIsRuleBasedModalOpen(false)}
        onRulesChanged={handleRefreshRulesOnDoc}
      />

      {/* Floating Notification Toast */}
      {refreshNotification && (
        <div
          id="toast-notification"
          data-testid="toast-notification"
          className="fixed bottom-6 right-6 z-[100] flex items-center gap-2.5 px-4 py-3 rounded-2xl bg-slate-900/95 dark:bg-slate-800/95 text-white text-xs font-semibold shadow-2xl border border-slate-700/80 backdrop-blur-md animate-in fade-in slide-in-from-bottom-3 duration-200"
        >
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
          <span>{refreshNotification}</span>
          <button
            onClick={() => setRefreshNotification(null)}
            className="ml-2 text-slate-400 hover:text-white transition-colors cursor-pointer text-sm font-bold"
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}
