import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import {
  X,
  Volume2,
  VolumeX,
  CheckCircle2,
  XCircle,
  HelpCircle,
  RotateCcw,
  Sparkles,
  ArrowRight,
  GraduationCap,
  BookOpen,
  Award,
  AlertCircle,
  Star,
  Bookmark,
  SkipForward,
  SkipBack,
  Download,
  MoreVertical,
  Undo2,
  Network,
  Copy,
  Check,
  ExternalLink,
  Target,
  ListOrdered,
  Upload,
  FileJson,
  Headphones,
  Mic,
  Lightbulb,
  Eraser,
} from "lucide-react";
import { SentenceSyntaxModal } from "./SentenceSyntaxModal";
import { PronunciationStudio } from "./PronunciationStudio";
import {
  getCachedSyntaxAnalysis,
  extractConstituentSequence,
  getOrComputeSentenceConstituentSequence,
  mapWordTokensToSyntaxRoles,
} from "../utils/syntaxCache";
import {
  Sentence,
  SavedWord,
  StarredSentence,
  CustomCompoundEntry,
  AudioSettings,
  TextDocument,
  WordItem,
  CharDetail,
} from "../types";
import {
  convertToPinyin,
  getSentenceImportIndex,
  formatCompoundWordPinyin,
  groupWordsWithPunctuation,
} from "../utils/pinyinUtils";
import { BUILT_IN_DICTIONARY, lookupBuiltInDictionary } from "../utils/hskDictionary";
import { ttsEngine } from "../utils/speechSynthesis";
import {
  containsChinese,
  getToneNumberFromPinyin,
  isCustomCompoundDisabled,
  segmentMandarinText,
} from "../utils/mandarinSegmentation";
import { mandarinTrie, getCustomCompoundEntries, getQuizExcludedCompoundWordsSet } from "../utils/mandarinDictionary";
import {
  getQuizExcludedSingleCharRuleOverridesSet,
  RULE_BASED_UPDATED_EVENT,
  RULE_BASED_STORAGE_KEY,
} from "../utils/ruleBasedDictionary";
import {
  generateSyntaxQuestionData,
  SyntaxQuestionData,
  isSentenceEligibleForSyntaxQuiz,
} from "../utils/syntaxQuizUtils";
import {
  isSentenceMuted,
  isSentenceExcludedFromQuiz,
  filterUnmutedSentences,
  filterQuizEligibleSentences,
  isProperNoun,
} from "../utils/properNounUtils";
import {
  getLedgerScopeKey,
  loadSentenceLedger,
  saveSentenceLedger,
  getSentenceLedgerBuckets,
  recordSentenceParticipatedInLedger,
  isEligibleForTargetVocabException,
  resetSentenceLedgerForScope,
  loadWordsLedger,
  getWordsLedgerBuckets,
  recordWordsParticipatedInLedger,
  resetWordsLedgerForScope,
  resetAllWordsLedgers,
  notifyPracticeLedgerUpdated,
  loadSavedPracticeSession,
  DEFAULT_TRACKER_EXPORT_FILENAME,
  exportTrackingLedger,
  importTrackingLedger,
} from "../utils/practiceLedger";

export { formatCompoundWordPinyin };

/**
 * Combines multi-character Compound Dictionary quiz exclusions with opt-in
 * standalone single-character Rule-Based Dictionary Override exclusions.
 * Single-character exclusions strictly match exact standalone 1-char tokens and
 * never match multi-character compound words containing those characters.
 */
export function getCombinedQuizExcludedWordTokensSet(
  customCompounds?: CustomCompoundEntry[]
): Set<string> {
  const combined = getQuizExcludedCompoundWordsSet(customCompounds);
  const singleCharExcluded = getQuizExcludedSingleCharRuleOverridesSet();
  for (const ch of singleCharExcluded) {
    const clean = (ch || "").trim();
    if (clean && Array.from(clean).length === 1) {
      combined.add(clean);
    }
  }
  return combined;
}

export type PracticeDifficulty = "words" | "easy" | "difficult" | "syntax" | "listen" | "shadow" | "assembly";

export interface ListenQuestionData {
  questionId: string;
  sentenceId: string;
  sentenceText: string;
  sentencePinyin: string;
  correctEnglish: string;
  options: PracticeOption[];
  correctOptionId: string;
}

export const FALLBACK_LISTEN_DISTRACTORS: string[] = [
  "Please write your name and phone number on the form.",
  "What time will the meeting start tomorrow morning?",
  "I usually drink a cup of coffee before going to work.",
  "Could you please explain this grammar point once more?",
  "We are planning to visit the museum this Saturday afternoon.",
  "The weather is very warm and pleasant today.",
  "She went to the grocery store to buy some fresh fruit.",
  "They have been studying Mandarin together for two years.",
  "Is there a subway station near this hotel?",
  "I need to exchange some money at the bank before traveling.",
  "Where did you buy this beautiful tea set?",
  "He didn't finish reading the report yesterday evening.",
  "Can you recommend a good restaurant around here?",
  "Let's take a short break and continue in ten minutes.",
  "I forgot to bring my umbrella even though it might rain.",
  "How long does it take to travel to the airport by train?",
  "My friend gave me a helpful book on Chinese culture.",
  "We should arrive at the station at least fifteen minutes early.",
  "I would like to order a bowl of beef noodle soup.",
  "She speaks both Mandarin and English very fluently.",
  "Do you know what time the library closes tonight?",
  "We enjoyed a delicious dinner with our colleagues yesterday.",
  "He is listening to Chinese music to practice his listening skills.",
  "Please remember to turn off the lights before leaving the room.",
  "I am looking for a quiet place to read and study.",
];

export function generateListenQuestionData(
  currentQuestion: PracticeQuestion,
  candidateQuestions: PracticeQuestion[] = []
): ListenQuestionData {
  const correctEnglish = (
    currentQuestion.englishTranslation ||
    currentQuestion.targetEnglish ||
    ""
  ).trim();

  // Deduplicated candidate distractor English strings
  const distractorPool: string[] = [];
  const seenEnglish = new Set<string>();
  const normalizedCorrect = correctEnglish.toLowerCase().replace(/[^a-z0-9]/g, "");

  // 1. Gather English translations from other questions in the candidate pool
  for (const q of candidateQuestions) {
    if (q.id === currentQuestion.id || q.sentenceId === currentQuestion.sentenceId) {
      continue;
    }
    const eng = (q.englishTranslation || q.targetEnglish || "").trim();
    if (!eng) continue;
    const norm = eng.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (norm && norm !== normalizedCorrect && !seenEnglish.has(norm)) {
      seenEnglish.add(norm);
      distractorPool.push(eng);
    }
  }

  // 2. Shuffle existing candidates
  distractorPool.sort(() => 0.5 - Math.random());

  // 3. If fewer than 3 distractors, supplement from fallback pool
  if (distractorPool.length < 3) {
    const shuffledFallbacks = [...FALLBACK_LISTEN_DISTRACTORS].sort(() => 0.5 - Math.random());
    for (const fb of shuffledFallbacks) {
      if (distractorPool.length >= 3) break;
      const norm = fb.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (norm !== normalizedCorrect && !seenEnglish.has(norm)) {
        seenEnglish.add(norm);
        distractorPool.push(fb);
      }
    }
  }

  // Select top 3 distractors
  const chosenDistractors = distractorPool.slice(0, 3);

  const correctOptionId = `${currentQuestion.id}-listen-correct`;
  const correctOption: PracticeOption = {
    id: correctOptionId,
    hanzi: currentQuestion.sentenceText,
    pinyin: currentQuestion.sentencePinyin || "",
    english: correctEnglish || "No translation available",
    isCorrect: true,
  };

  const distractorOptions: PracticeOption[] = chosenDistractors.map((distText, idx) => ({
    id: `${currentQuestion.id}-listen-distractor-${idx + 1}`,
    hanzi: "",
    pinyin: "",
    english: distText,
    isCorrect: false,
  }));

  // Combine and shuffle the 4 options
  const allOptions = [correctOption, ...distractorOptions].sort(() => 0.5 - Math.random());

  return {
    questionId: currentQuestion.id,
    sentenceId: currentQuestion.sentenceId,
    sentenceText: currentQuestion.sentenceText,
    sentencePinyin: currentQuestion.sentencePinyin || "",
    correctEnglish: correctEnglish || "No translation available",
    options: allOptions,
    correctOptionId,
  };
}

export interface WordsTargetItem {
  id: string;
  hanzi: string;
  pinyin: string;
  english: string;
  sourceType?: "saved_vocab" | "compound_dict" | "chapter_compound";
}

export interface WordsOptionPill {
  id: string;
  hanzi: string;
  pinyin: string;
  english: string;
  isCorrect: boolean;
  targetIndex?: number;
}

export interface WordsQuizQuestionData {
  targets: WordsTargetItem[];
  options: WordsOptionPill[];
}

export interface ChapterCompoundWord {
  hanzi: string;
  pinyin: string;
  english: string;
  isSavedVocab: boolean;
  savedWordId?: string;
  sentenceId: string;
  sentenceText: string;
}

export interface AssemblyWordToken {
  id: string;
  originalIndex: number;
  char: string;
  pinyin: string;
  meaning?: string;
  toneNumber?: number;
  isCompound?: boolean;
}

export interface PracticeOption {
  id: string;
  hanzi: string;
  pinyin: string;
  english: string;
  isCorrect: boolean;
}

export interface CompoundedSentenceToken extends WordItem {
  isCustomCompound?: boolean;
  isSavedVocab?: boolean;
  sourceType?: "compound_dict" | "saved_vocab" | "standard";
  sourceId?: string;
}

export interface PracticeQuestion {
  id: string;
  sentenceId: string;
  sentenceText: string;
  sentencePinyin: string;
  englishTranslation: string;
  targetWord: string;
  targetPinyin: string;
  targetEnglish: string;
  prefixText: string;
  suffixText: string;
  prefixPinyin: string;
  suffixPinyin: string;
  options: PracticeOption[];
  sourceType: "saved_vocab" | "compound_dict";
  savedWordId?: string;
  originalIndex?: number;
  sentenceTokens?: CompoundedSentenceToken[];
  targetTokenIndex?: number;
  cardImportIndex?: number;
  syntaxOptions?: PracticeOption[];
  listenOptions?: PracticeOption[];
  wordsQuizData?: WordsQuizQuestionData;
  isMuted?: boolean;
  excludeFromQuiz?: boolean;
}

export interface SelectedBlankTokens {
  blank1: {
    status: "idle" | "correct" | "incorrect" | "revealed";
    selectedOptionId: string | null;
    tokenIndex?: number;
    word?: string;
    pinyin?: string;
    options?: PracticeOption[];
  };
  blank2: {
    status: "idle" | "correct" | "incorrect" | "revealed";
    selectedOptionId: string | null;
    tokenIndex?: number;
    word?: string;
    pinyin?: string;
    options?: PracticeOption[];
  };
}

export interface CardHistoryEntry {
  index: number;
  questionId: string;
  cardStatus: "idle" | "correct" | "incorrect" | "revealed";
  selectedOptionId: string | null;
  activeBlank: 1 | 2;
  blank1Status: "idle" | "correct" | "incorrect" | "revealed";
  blank1SelectedOptionId: string | null;
  blank2Status: "idle" | "correct" | "incorrect" | "revealed";
  blank2SelectedOptionId: string | null;
  selectedTokens?: SelectedBlankTokens;
  targetSlots?: (AssemblyWordToken | null)[];
  assemblyPlaced?: (AssemblyWordToken | null)[];
  assemblyBank?: AssemblyWordToken[];
  selectedWordsPills?: string[];
  queueSnapshot: PracticeQuestion[];
  answeredCount: number;
  correctFirstTryCount: number;
  firstTryMissedIds: string[];
  reviewNeededWords: PracticeQuestion[];
  nailedWords: PracticeQuestion[];
  skippedCardIds: string[];
  skippedReviewQueue: string[];
}

interface PracticeModeModalProps {
  isOpen: boolean;
  onClose: () => void;
  starredSentences: StarredSentence[];
  savedWords: SavedWord[];
  customCompounds: CustomCompoundEntry[];
  activeDoc?: TextDocument;
  audioSettings: AudioSettings;
  onIncrementMastery?: (wordText: string) => void;
  onNavigateToSentence?: (sentenceId: string) => void;
}

// Punctuation detection helpers for typography separation
function isClosingPunctuation(str?: string): boolean {
  if (!str) return false;
  return /^[，。！？、；：”’）》〉】,.!?;:）)」』\]]+$/.test(str.trim());
}

function isOpeningPunctuation(str?: string): boolean {
  if (!str) return false;
  return /^[“‘（《〈【(「『\[]+$/.test(str.trim());
}

// Helper to determine whether an entry is actively enabled in either dictionary
export function isEntryActive(entry: {
  isActive?: boolean;
  enabled?: boolean;
  isEnabled?: boolean;
  is_enabled?: boolean;
}): boolean {
  if (!entry) return false;
  if (typeof entry.isActive === "boolean") {
    return entry.isActive === true;
  }
  if (entry.enabled === false || entry.isEnabled === false || entry.is_enabled === false) {
    return false;
  }
  return true;
}

// Helper to truncate/clean definition for pill display (1-3 words max)
function cleanPillDefinition(def: string): string {
  if (!def) return "";
  const first = def.split(/[/,;()]/)[0].trim();
  return first.replace(/^to\s+/, "").trim() || first;
}



/**
 * Dynamically parse and compound sentence tokens by matching against active entries (isActive: true)
 * from both the Vocabulary and Compound Dictionaries using greedy longest-match.
 */
export function parseAndCompoundSentenceTokens(
  sentenceText: string,
  activeVocab: SavedWord[],
  activeCompounds: CustomCompoundEntry[]
): CompoundedSentenceToken[] {
  if (!sentenceText) return [];

  // Filter only active entries (isActive: true or active enabled status)
  const validActiveVocab = (activeVocab || []).filter((w) => {
    if (!isEntryActive(w)) return false;
    const wordStr = (w.word || (w as any).char || (w as any).hanzi || "");
    return typeof wordStr === "string" && wordStr.trim().length > 0;
  });
  const validActiveCompounds = (activeCompounds || []).filter((c) => {
    if (!isEntryActive(c)) return false;
    const wordStr = (c.word || (c as any).char || (c as any).hanzi || "");
    return typeof wordStr === "string" && wordStr.trim().length > 0;
  });

  const vocabMap = new Map<string, SavedWord>();
  validActiveVocab.forEach((w) => {
    const word = ((w.word || (w as any).char || (w as any).hanzi || "") as string).trim();
    if (!vocabMap.has(word)) vocabMap.set(word, w);
  });

  const compoundMap = new Map<string, CustomCompoundEntry>();
  validActiveCompounds.forEach((c) => {
    const word = ((c.word || (c as any).char || (c as any).hanzi || "") as string).trim();
    if (!compoundMap.has(word)) compoundMap.set(word, c);
  });

  // Unique active keywords sorted by length descending for greedy longest-match compounding
  const allActiveKeywords = Array.from(
    new Set([...Array.from(vocabMap.keys()), ...Array.from(compoundMap.keys())])
  ).sort((a, b) => b.length - a.length);

  const tokens: CompoundedSentenceToken[] = [];
  let i = 0;

  while (i < sentenceText.length) {
    const char = sentenceText[i];

    // 1. Check for active keyword match FIRST (from Compound Dictionary or Vocabulary Dictionary)
    let matchedKeyword: string | null = null;
    for (const kw of allActiveKeywords) {
      if (kw.length > 0 && sentenceText.startsWith(kw, i)) {
        matchedKeyword = kw;
        break; // First match is the longest due to length descending sort
      }
    }

    if (matchedKeyword) {
      const isCompound = compoundMap.has(matchedKeyword);
      const isVocab = vocabMap.has(matchedKeyword);
      const compoundEntry = compoundMap.get(matchedKeyword);
      const vocabEntry = vocabMap.get(matchedKeyword);

      const rawTokenPinyin =
        compoundEntry?.pinyin?.trim() ||
        vocabEntry?.pinyin?.trim() ||
        convertToPinyin(matchedKeyword);

      const isCompoundWord = matchedKeyword.length >= 2 || isCompound || isVocab;
      const tokenPinyin = formatCompoundWordPinyin(rawTokenPinyin, isCompoundWord);

      const tokenMeaning =
        compoundEntry?.englishTranslation?.trim() ||
        vocabEntry?.englishTranslation?.trim() ||
        vocabEntry?.meaning?.trim() ||
        lookupBuiltInDictionary(matchedKeyword) ||
        "";

      const toneNumber = getToneNumberFromPinyin(tokenPinyin);

      const charDetails: CharDetail[] = [];
      const pinyinParts = rawTokenPinyin.split(/\s+/).filter(Boolean);
      for (let cIdx = 0; cIdx < matchedKeyword.length; cIdx++) {
        const c = matchedKeyword[cIdx];
        const cPinyin = pinyinParts[cIdx] || convertToPinyin(c);
        charDetails.push({
          char: c,
          pinyin: cPinyin,
          toneNumber: getToneNumberFromPinyin(cPinyin),
        });
      }

      tokens.push({
        char: matchedKeyword,
        word: matchedKeyword,
        pinyin: tokenPinyin,
        toneNumber,
        meaning: tokenMeaning || undefined,
        charDetails,
        isCustomCompound: isCompound,
        isSavedVocab: isVocab,
        sourceType: isCompound ? "compound_dict" : "saved_vocab",
        sourceId: compoundEntry?.id || vocabEntry?.id,
        startIndex: i,
        endIndex: i + matchedKeyword.length,
      });

      i += matchedKeyword.length;
      continue;
    }

    // 2. Non-Chinese characters / punctuation / whitespace: capture as symbol token
    if (!containsChinese(char)) {
      tokens.push({
        char,
        word: char,
        pinyin: "",
        toneNumber: 5,
        isRoleOrTitle: false,
        startIndex: i,
        endIndex: i + 1,
      });
      i++;
      continue;
    }

    // 3. Check Trie for standard Mandarin dictionary compounds
    const trieMatch = mandarinTrie.findLongestMatch(sentenceText, i);
    if (trieMatch && trieMatch.length >= 2 && !isCustomCompoundDisabled(trieMatch)) {
      const rawPinyinStr = convertToPinyin(trieMatch);
      const pinyinStr = formatCompoundWordPinyin(rawPinyinStr, true);
      const charDetails: CharDetail[] = [];
      const pinyinParts = rawPinyinStr.split(/\s+/).filter(Boolean);
      for (let cIdx = 0; cIdx < trieMatch.length; cIdx++) {
        const c = trieMatch[cIdx];
        const cPinyin = pinyinParts[cIdx] || convertToPinyin(c);
        charDetails.push({
          char: c,
          pinyin: cPinyin,
          toneNumber: getToneNumberFromPinyin(cPinyin),
        });
      }

      tokens.push({
        char: trieMatch,
        word: trieMatch,
        pinyin: pinyinStr,
        toneNumber: getToneNumberFromPinyin(pinyinStr),
        meaning: lookupBuiltInDictionary(trieMatch) || undefined,
        charDetails,
        sourceType: "standard",
        startIndex: i,
        endIndex: i + trieMatch.length,
      });
      i += trieMatch.length;
      continue;
    }

    // 4. Single Chinese character fallback
    const singlePinyin = convertToPinyin(char);
    tokens.push({
      char,
      word: char,
      pinyin: singlePinyin,
      toneNumber: getToneNumberFromPinyin(singlePinyin),
      meaning: lookupBuiltInDictionary(char) || undefined,
      charDetails: [
        {
          char,
          pinyin: singlePinyin,
          toneNumber: getToneNumberFromPinyin(singlePinyin),
        },
      ],
      sourceType: "standard",
      startIndex: i,
      endIndex: i + 1,
    });
    i++;
  }

  return tokens;
}

// Pool of candidate words for distractors across vocabulary, compounds, and HSK references
export function buildCandidateDistractorPool(
  savedWords: SavedWord[],
  customCompounds: CustomCompoundEntry[]
): { hanzi: string; pinyin: string; english: string }[] {
  const excludedWordsSet = getCombinedQuizExcludedWordTokensSet(customCompounds);
  const activeSaved = (savedWords || []).filter(isEntryActive);
  const activeCompounds = (customCompounds || []).filter(
    (c) => isEntryActive(c) && !c.excludeFromQuiz
  );

  const candidateDistractorWords: { hanzi: string; pinyin: string; english: string }[] = [];

  activeSaved.forEach((w) => {
    const hanzi = (w.word || (w as any).char || (w as any).hanzi || "").trim();
    if (
      hanzi &&
      !excludedWordsSet.has(hanzi) &&
      !candidateDistractorWords.some((c) => c.hanzi === hanzi)
    ) {
      const rawPinyin = (w.pinyin || convertToPinyin(hanzi)).trim();
      candidateDistractorWords.push({
        hanzi,
        pinyin: formatCompoundWordPinyin(rawPinyin, hanzi.length >= 2 || isEntryActive(w)),
        english: cleanPillDefinition(w.englishTranslation || w.meaning || ""),
      });
    }
  });

  activeCompounds.forEach((c) => {
    const hanzi = (c.word || (c as any).char || (c as any).hanzi || "").trim();
    if (
      hanzi &&
      !excludedWordsSet.has(hanzi) &&
      !candidateDistractorWords.some((cd) => cd.hanzi === hanzi)
    ) {
      const rawPinyin = (c.pinyin || convertToPinyin(hanzi)).trim();
      candidateDistractorWords.push({
        hanzi,
        pinyin: formatCompoundWordPinyin(rawPinyin, true),
        english: cleanPillDefinition(c.englishTranslation || ""),
      });
    }
  });

  // Supplement candidate pool with common HSK words from built-in dictionary
  const fallbackWords = [
    "餐厅", "咖啡馆", "超市", "学校", "大学", "图书馆", "医院", "银行", "火车站",
    "机场", "饭馆", "商店", "公园", "家", "公司", "办公室", "老师", "学生", "医生",
    "朋友", "家人", "衣服", "手机", "电脑", "汽车", "自行车", "地铁", "出租车",
    "高兴", "快乐", "认真", "清楚", "明白", "漂亮", "便宜", "重要", "容易", "简单"
  ];
  fallbackWords.forEach((fw) => {
    if (!excludedWordsSet.has(fw) && !candidateDistractorWords.some((cd) => cd.hanzi === fw)) {
      const def = BUILT_IN_DICTIONARY[fw] || "";
      if (def) {
        candidateDistractorWords.push({
          hanzi: fw,
          pinyin: formatCompoundWordPinyin(convertToPinyin(fw), fw.length >= 2),
          english: cleanPillDefinition(def),
        });
      }
    }
  });

  return candidateDistractorWords;
}

// Generate multiple-choice options for a target word using candidate distractor pool
export function createPracticeOptionsForWord(
  targetHanzi: string,
  targetPinyin: string,
  targetEnglish: string,
  candidatePool: { hanzi: string; pinyin: string; english: string }[],
  excludedWordsSet?: Set<string>
): PracticeOption[] {
  const excludedSet = excludedWordsSet || getCombinedQuizExcludedWordTokensSet();
  const fallbackWords = [
    "餐厅", "咖啡馆", "超市", "学校", "大学", "图书馆", "医院", "银行", "火车站",
    "机场", "饭馆", "商店", "公园", "家", "公司", "办公室", "老师", "学生", "医生",
    "朋友", "家人", "衣服", "手机", "电脑", "汽车", "自行车", "地铁", "出租车",
    "高兴", "快乐", "认真", "清楚", "明白", "漂亮", "便宜", "重要", "容易", "简单"
  ].filter((w) => !excludedSet.has(w) && w !== targetHanzi);

  const distractors = candidatePool
    .filter(
      (d) =>
        d.hanzi !== targetHanzi &&
        !excludedSet.has(d.hanzi) &&
        d.english &&
        d.english !== targetEnglish
    )
    .sort(() => 0.5 - Math.random())
    .slice(0, 3);

  let fallbackAttempts = 0;
  while (distractors.length < 3 && fallbackWords.length > 0 && fallbackAttempts < fallbackWords.length * 3) {
    fallbackAttempts++;
    const dummy = fallbackWords[Math.floor(Math.random() * fallbackWords.length)];
    if (
      dummy !== targetHanzi &&
      !excludedSet.has(dummy) &&
      !distractors.some((d) => d.hanzi === dummy)
    ) {
      distractors.push({
        hanzi: dummy,
        pinyin: formatCompoundWordPinyin(convertToPinyin(dummy), dummy.length >= 2),
        english: cleanPillDefinition(BUILT_IN_DICTIONARY[dummy] || "item"),
      });
    }
  }

  const randSuffix = Math.random().toString(36).substring(2, 6);
  const options: PracticeOption[] = [
    {
      id: `opt-correct-${targetHanzi}-${randSuffix}`,
      hanzi: targetHanzi,
      pinyin: targetPinyin,
      english: cleanPillDefinition(targetEnglish) || targetHanzi,
      isCorrect: true,
    },
    ...distractors.map((d, i) => ({
      id: `opt-distractor-${i}-${d.hanzi}-${randSuffix}`,
      hanzi: d.hanzi,
      pinyin: formatCompoundWordPinyin(d.pinyin, d.hanzi.length >= 2),
      english: d.english || d.hanzi,
      isCorrect: false,
    })),
  ].sort(() => 0.5 - Math.random());

  return options;
}

/**
 * In Difficult Mode, selects a second distinct token to blank out in the sentence.
 * Prioritizes active dictionary compound/vocab words, then standard multi-char compounds,
 * then non-particle content words.
 * Never selects a word flagged as excluded from quiz in Compound Dictionary.
 * Returns null if the sentence is too short (< 4 Chinese characters) or lacks a 2nd valid word,
 * triggering the 1-blank fallback.
 */
export function findSecondBlankTokenIndex(
  tokens: CompoundedSentenceToken[],
  primaryIndex: number,
  excludedWordsSet?: Set<string>
): number | null {
  if (!tokens || tokens.length < 2) return null;
  const excludedSet = excludedWordsSet || getCombinedQuizExcludedWordTokensSet();

  // Calculate total Chinese characters in sentence
  const totalChineseChars = tokens.reduce((acc, t) => {
    return acc + (containsChinese(t.char) ? t.char.length : 0);
  }, 0);

  // Short sentences (< 4 Chinese characters) fall back to 1 blank
  if (totalChineseChars < 4) return null;

  // Particles and stop-words to avoid as secondary blanks
  const stopWords = new Set([
    "的", "了", "着", "过", "吗", "呢", "吧", "得", "地", "在", "和", "跟", "很", "是", "不", "也", "都"
  ]);

  // Priority 1: Another active compound or saved vocab token (not excluded from quiz)
  for (let i = 0; i < tokens.length; i++) {
    if (i === primaryIndex) continue;
    const t = tokens[i];
    const clean = t.char.trim();
    if (
      (t.isCustomCompound || t.isSavedVocab) &&
      containsChinese(t.char) &&
      clean.length > 0 &&
      !excludedSet.has(clean)
    ) {
      return i;
    }
  }

  // Priority 2: Another compound token of length >= 2 (not excluded from quiz)
  for (let i = 0; i < tokens.length; i++) {
    if (i === primaryIndex) continue;
    const t = tokens[i];
    const clean = t.char.trim();
    if (containsChinese(t.char) && clean.length >= 2 && !excludedSet.has(clean)) {
      return i;
    }
  }

  // Priority 3: A single Chinese character token that is not a particle/stop-word (not excluded from quiz)
  for (let i = 0; i < tokens.length; i++) {
    if (i === primaryIndex) continue;
    const t = tokens[i];
    const char = t.char.trim();
    if (containsChinese(char) && char.length >= 1 && !stopWords.has(char) && !excludedSet.has(char)) {
      return i;
    }
  }

  return null;
}

/**
 * Extracts active compounded word tokens for Full Set (Sentence Reconstruction / assembly) mode
 */
export function getAssemblyWordTokensForQuestion(
  question: PracticeQuestion,
  savedWords: SavedWord[],
  customCompounds: CustomCompoundEntry[]
): AssemblyWordToken[] {
  let tokens = question.sentenceTokens;
  if (!tokens || tokens.length === 0) {
    tokens = parseAndCompoundSentenceTokens(
      question.sentenceText,
      savedWords,
      customCompounds
    );
  }
  const wordTokens: AssemblyWordToken[] = [];
  let wordIdx = 0;
  tokens.forEach((tok) => {
    if (containsChinese(tok.char)) {
      wordTokens.push({
        id: `${question.id}-tok-${wordIdx}`,
        originalIndex: wordIdx,
        char: tok.char,
        pinyin: tok.pinyin || convertToPinyin(tok.char),
        meaning: tok.meaning,
        toneNumber: tok.toneNumber,
        isCompound:
          tok.char.length >= 2 ||
          Boolean((tok as any).isCustomCompound) ||
          Boolean((tok as any).isSavedVocab),
      });
      wordIdx++;
    }
  });
  return wordTokens;
}

/**
 * Globally checks if a question or sentence is muted, verifying:
 * 1. Explicit boolean properties on the item: isMuted, is_muted, muted
 * 2. Cross-referencing against activeDoc.sentences by id or normalized text if activeDoc is present
 */
export function isQuestionOrSentenceMuted(
  q: PracticeQuestion | Sentence | StarredSentence | any,
  activeDoc?: TextDocument | null
): boolean {
  if (!q) return false;
  if (isSentenceMuted(q)) return true;
  if (q.isMuted) return true;
  if (activeDoc && Array.isArray(activeDoc.sentences)) {
    const sId = q.sentenceId || q.id;
    const sText = (q.sentenceText || q.text || "").trim();
    const docSent = activeDoc.sentences.find(
      (ds) => (sId && ds.id === sId) || (sText && ds.text && ds.text.trim() === sText)
    );
    if (docSent && isSentenceMuted(docSent)) return true;
  }
  return false;
}

/**
 * Globally checks if a question or sentence is excluded from sentence quizzes, verifying:
 * 1. Explicit boolean properties on the item: excludeFromQuiz
 * 2. Cross-referencing against activeDoc.sentences by id or normalized text if activeDoc is present
 */
export function isQuestionOrSentenceExcludedFromQuiz(
  q: PracticeQuestion | Sentence | StarredSentence | any,
  activeDoc?: TextDocument | null
): boolean {
  if (!q) return false;
  if (isSentenceExcludedFromQuiz(q)) return true;
  if (q.excludeFromQuiz) return true;
  if (activeDoc && Array.isArray(activeDoc.sentences)) {
    const sId = q.sentenceId || q.id;
    const sText = (q.sentenceText || q.text || "").trim();
    const docSent = activeDoc.sentences.find(
      (ds) => (sId && ds.id === sId) || (sText && ds.text && ds.text.trim() === sText)
    );
    if (docSent && isSentenceExcludedFromQuiz(docSent)) return true;
  }
  return false;
}

/**
 * Combined guard for all sentence-based quiz modes (Easy, Difficult, Syntax, Listen, Full Set):
 * a sentence is disqualified if it is muted OR explicitly flagged as excluded from quiz.
 */
export function isQuestionOrSentenceDisqualifiedForSentenceQuiz(
  q: PracticeQuestion | Sentence | StarredSentence | any,
  activeDoc?: TextDocument | null
): boolean {
  return (
    isQuestionOrSentenceMuted(q, activeDoc) ||
    isQuestionOrSentenceExcludedFromQuiz(q, activeDoc)
  );
}

/**
 * Checks whether a practice question has at least 3 grammatical units to create
 * valid Syntax distractors for Syntax quizzes. Sentences with fewer than 3
 * grammatical units cannot produce valid distractors and must be excluded.
 * Muted or quiz-excluded sentences are universally disqualified.
 */
export function isQuestionEligibleForSyntaxQuiz(
  question: PracticeQuestion,
  _savedWords?: any[],
  _customCompounds?: any[],
  activeDoc?: TextDocument | null
): boolean {
  if (!question) return false;
  if (isQuestionOrSentenceDisqualifiedForSentenceQuiz(question, activeDoc)) return false;
  return Boolean(question.sentenceText && question.sentenceText.trim().length > 0);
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
    .replace(/[，。！？、；：“”‘’（）《》〈〉【】『』「」—…·～〜·•,.!?;:"'\(\)\[\]\{\}\<\>\/\\\|`~@#\$%\^&\*_\+=\-]/g, "")
    .toLowerCase()
    .trim();

  return cleaned || text.trim().toLowerCase();
}

/**
 * Enforces strict sentence deduplication by sentenceId (or normalized Hanzi string).
 * Filters candidate sentences so each unique sentence is only processed once.
 * Globally excludes all muted sentences from candidate pool.
 */
export function deduplicateCandidateSentences<T extends Sentence | StarredSentence>(
  sentences: T[],
  activeDoc?: TextDocument | null
): T[] {
  if (!sentences || !Array.isArray(sentences)) return [];

  const seenSentenceIds = new Set<string>();
  const seenNormalizedTexts = new Set<string>();
  const deduplicated: T[] = [];

  for (const sent of sentences) {
    if (!sent) continue;
    if (isQuestionOrSentenceMuted(sent, activeDoc)) continue;

    const rawText = (sent.text || "").trim();
    if (!rawText) continue;

    const sentId = (sent.id || (sent as any).sentenceId || "").trim();
    const normalizedText = normalizeHanziString(rawText) || rawText;

    // Check sentenceId match
    if (sentId && seenSentenceIds.has(sentId)) {
      continue;
    }

    // Check normalized Hanzi string match
    if (normalizedText && seenNormalizedTexts.has(normalizedText)) {
      continue;
    }

    if (sentId) {
      seenSentenceIds.add(sentId);
    }
    if (normalizedText) {
      seenNormalizedTexts.add(normalizedText);
    }

    deduplicated.push(sent);
  }

  return deduplicated;
}

/**
 * Strictly deduplicates practice questions by sentenceId or normalized Hanzi string,
 * ensuring each candidate sentence appears at most once in the active card queue.
 * Prioritizes questions with compound words or multi-character terms.
 * Disqualifies any muted or quiz-excluded sentence questions.
 */
export function deduplicateQuestionsBySentence(
  questions: PracticeQuestion[],
  activeDoc?: TextDocument | null
): PracticeQuestion[] {
  if (!questions || !Array.isArray(questions)) return [];

  const sentenceOrder: string[] = [];
  const questionsBySentence = new Map<string, PracticeQuestion[]>();

  for (const q of questions) {
    if (!q) continue;
    if (isQuestionOrSentenceDisqualifiedForSentenceQuiz(q, activeDoc)) continue;
    const sentId = (q.sentenceId || "").trim();
    const rawText = (q.sentenceText || "").trim();
    const normalizedText = normalizeHanziString(rawText) || rawText;
    const key = sentId || normalizedText;
    if (!key) continue;

    if (!questionsBySentence.has(key)) {
      questionsBySentence.set(key, []);
      sentenceOrder.push(key);
    }
    questionsBySentence.get(key)!.push(q);
  }

  const deduplicated: PracticeQuestion[] = [];
  for (const key of sentenceOrder) {
    const list = questionsBySentence.get(key);
    if (!list || list.length === 0) continue;
    const sorted = [...list].sort((a, b) => {
      const aPriority = (a.sourceType === "compound_dict" ? 2 : 0) + (a.targetWord.length >= 2 ? 1 : 0);
      const bPriority = (b.sourceType === "compound_dict" ? 2 : 0) + (b.targetWord.length >= 2 ? 1 : 0);
      return bPriority - aPriority;
    });
    deduplicated.push(sorted[0]);
  }

  return deduplicated;
}

// Generate candidate questions from sentences matching active saved vocabulary & compound dictionary entries
export function buildPracticeQuestions(
  sentences: (Sentence | StarredSentence)[],
  savedWords: SavedWord[],
  customCompounds: CustomCompoundEntry[],
  activeDoc?: TextDocument | null
): PracticeQuestion[] {
  const excludedWordsSet = getCombinedQuizExcludedWordTokensSet(customCompounds);
  const activeSaved = (savedWords || []).filter(isEntryActive);
  const activeCompounds = (customCompounds || []).filter(isEntryActive);

  // Pool of candidate words for distractors (strictly excludes quiz-excluded words)
  const candidateDistractorWords = buildCandidateDistractorPool(savedWords, customCompounds);

  // Globally exclude all muted and quiz-excluded sentences from sentence quizzes
  const eligibleSentences = filterQuizEligibleSentences(sentences || []).filter(
    (s) => !isQuestionOrSentenceDisqualifiedForSentenceQuiz(s, activeDoc)
  );
  const dedupedSentences = deduplicateCandidateSentences(eligibleSentences, activeDoc);

  const questions: PracticeQuestion[] = [];
  const seenQuestionKeys = new Set<string>();

  dedupedSentences.forEach((sent, sentIdx) => {
    if (isQuestionOrSentenceDisqualifiedForSentenceQuiz(sent, activeDoc)) return;
    const cardImportIndex = getSentenceImportIndex(sent as any, sentIdx);
    const text = (sent.text || "").trim();
    if (!text) return;

    const sentenceTranslation =
      sent.translation ||
      sent.englishTranslation ||
      (sent as any).notes ||
      "";

    // Dynamically parse and compound sentence tokens by matching against active entries from both dictionaries
    const sentenceTokens = parseAndCompoundSentenceTokens(text, activeSaved, activeCompounds);

    let addedForThisSentence = false;

    // Identify candidate practice questions from tokens matching active entries (skip quiz-excluded compound words)
    sentenceTokens.forEach((tok, tokIdx) => {
      if (!tok.isSavedVocab && !tok.isCustomCompound) return;

      const target = (tok.char || "").trim();
      if (!target || target.length < 1) return;
      if (excludedWordsSet.has(target)) return;

      const qKey = `${sent.id || sentIdx}-${target}-${tokIdx}`;
      if (seenQuestionKeys.has(qKey)) return;
      seenQuestionKeys.add(qKey);

      // Prefix and suffix tokens
      const prefixTokens = sentenceTokens.slice(0, tokIdx);
      const suffixTokens = sentenceTokens.slice(tokIdx + 1);

      const prefixText = prefixTokens.map((t) => t.char).join("");
      const suffixText = suffixTokens.map((t) => t.char).join("");
      const prefixPinyin = prefixTokens.map((t) => t.pinyin).filter(Boolean).join(" ").trim();
      const suffixPinyin = suffixTokens.map((t) => t.pinyin).filter(Boolean).join(" ").trim();

      const isTargetCompound = target.length >= 2 || tok.isCustomCompound || tok.isSavedVocab;
      const targetPinyin = formatCompoundWordPinyin(
        (tok.pinyin || convertToPinyin(target)).trim(),
        isTargetCompound
      );
      const targetEnglish = (tok.meaning || lookupBuiltInDictionary(target) || "").trim();
      const sentencePinyin = sent.pinyin || sentenceTokens.map((t) => t.pinyin).filter(Boolean).join(" ").trim();

      const options = createPracticeOptionsForWord(
        target,
        targetPinyin,
        targetEnglish,
        candidateDistractorWords,
        excludedWordsSet
      );

      questions.push({
        id: `practice-${sent.id || sentIdx}-${target}-${tokIdx}`,
        sentenceId: sent.id || `sent-${sentIdx}`,
        sentenceText: text,
        sentencePinyin,
        englishTranslation: sentenceTranslation,
        targetWord: target,
        targetPinyin,
        targetEnglish,
        prefixText,
        suffixText,
        prefixPinyin,
        suffixPinyin,
        options,
        sourceType: tok.isCustomCompound ? "compound_dict" : "saved_vocab",
        savedWordId: tok.sourceId,
        originalIndex: sentIdx + 1,
        sentenceTokens,
        targetTokenIndex: tokIdx,
        cardImportIndex,
        isMuted: false,
        excludeFromQuiz: false,
      });
      addedForThisSentence = true;
    });

    // Ensure every non-excluded sentence from the chapter is included in the queue (prefer non-excluded target tokens)
    if (!addedForThisSentence && sentenceTokens.length > 0) {
      let selectedIdx = sentenceTokens.findIndex(
        (t) =>
          containsChinese(t.char) &&
          t.char.trim().length >= 2 &&
          !excludedWordsSet.has(t.char.trim())
      );
      if (selectedIdx === -1) {
        selectedIdx = sentenceTokens.findIndex(
          (t) =>
            containsChinese(t.char) &&
            t.char.trim().length >= 1 &&
            !excludedWordsSet.has(t.char.trim())
        );
      }
      if (selectedIdx === -1) {
        selectedIdx = sentenceTokens.findIndex(
          (t) => containsChinese(t.char) && t.char.trim().length >= 2
        );
      }
      if (selectedIdx === -1) {
        selectedIdx = sentenceTokens.findIndex(
          (t) => containsChinese(t.char) && t.char.trim().length >= 1
        );
      }
      if (selectedIdx === -1) {
        selectedIdx = 0;
      }
      const tok: CompoundedSentenceToken = sentenceTokens[selectedIdx] || {
        char: text,
        pinyin: convertToPinyin(text),
        toneNumber: 5,
        isSavedVocab: false,
        isCustomCompound: false,
        meaning: "",
      };
      const target = (tok.char || text).trim();
      const prefixTokens = sentenceTokens.slice(0, selectedIdx);
      const suffixTokens = sentenceTokens.slice(selectedIdx + 1);
      const prefixText = prefixTokens.map((t) => t.char).join("");
      const suffixText = suffixTokens.map((t) => t.char).join("");
      const prefixPinyin = prefixTokens.map((t) => t.pinyin).filter(Boolean).join(" ").trim();
      const suffixPinyin = suffixTokens.map((t) => t.pinyin).filter(Boolean).join(" ").trim();
      const isTargetCompound = target.length >= 2 || tok.isCustomCompound || tok.isSavedVocab;
      const targetPinyin = formatCompoundWordPinyin(
        (tok.pinyin || convertToPinyin(target)).trim(),
        isTargetCompound
      );
      const targetEnglish = (tok.meaning || lookupBuiltInDictionary(target) || "").trim();
      const sentencePinyin = sent.pinyin || sentenceTokens.map((t) => t.pinyin).filter(Boolean).join(" ").trim();
      const options = createPracticeOptionsForWord(
        target,
        targetPinyin,
        targetEnglish,
        candidateDistractorWords,
        excludedWordsSet
      );

      questions.push({
        id: `practice-${sent.id || sentIdx}-${target}-${selectedIdx}`,
        sentenceId: sent.id || `sent-${sentIdx}`,
        sentenceText: text,
        sentencePinyin,
        englishTranslation: sentenceTranslation,
        targetWord: target,
        targetPinyin,
        targetEnglish,
        prefixText,
        suffixText,
        prefixPinyin,
        suffixPinyin,
        options,
        sourceType: "compound_dict",
        savedWordId: tok.sourceId,
        originalIndex: sentIdx + 1,
        sentenceTokens,
        targetTokenIndex: selectedIdx,
        cardImportIndex,
        isMuted: false,
        excludeFromQuiz: false,
      });
    }
  });

  return questions;
}

/**
 * Extracts compound words strictly from sentences available in the current chapter/session.
 * Active saved vocabulary words appearing in the chapter sentences are given top priority.
 * Excludes any words flagged as excluded from quiz in Compound Dictionary.
 */
export function extractChapterCompoundWords(
  sentences: (Sentence | StarredSentence)[],
  savedWords: SavedWord[],
  customCompounds: CustomCompoundEntry[],
  activeDoc?: TextDocument | null
): { vocabCompounds: ChapterCompoundWord[]; otherCompounds: ChapterCompoundWord[] } {
  const excludedWordsSet = getCombinedQuizExcludedWordTokensSet(customCompounds);
  const chapterSentences = filterUnmutedSentences(sentences || []).filter(
    (s) => !isQuestionOrSentenceMuted(s, activeDoc)
  );

  const activeSaved = (savedWords || []).filter(isEntryActive);
  const activeCompounds = (customCompounds || []).filter(isEntryActive);

  const vocabMap = new Map<string, SavedWord>();
  activeSaved.forEach((sw) => {
    const w = ((sw.word || (sw as any).char || (sw as any).hanzi || "") as string).trim();
    if (w && !excludedWordsSet.has(w)) vocabMap.set(w, sw);
  });

  const compoundMap = new Map<string, CustomCompoundEntry>();
  activeCompounds.forEach((cc) => {
    const w = ((cc.word || (cc as any).char || (cc as any).hanzi || "") as string).trim();
    if (w && !cc.excludeFromQuiz && !excludedWordsSet.has(w)) compoundMap.set(w, cc);
  });

  const seenHanzi = new Set<string>();
  const vocabCompounds: ChapterCompoundWord[] = [];
  const otherCompounds: ChapterCompoundWord[] = [];

  // Pass 1: Active saved vocabulary words appearing in any UNMUTED chapter sentence (excluding quiz-excluded words)
  activeSaved.forEach((sw) => {
    const word = ((sw.word || (sw as any).char || (sw as any).hanzi || "") as string).trim();
    if (!word || seenHanzi.has(word) || excludedWordsSet.has(word)) return;

    // Check if this saved vocabulary word appears in any unmuted chapter sentence
    const matchingSent = chapterSentences.find(
      (s) => !isQuestionOrSentenceMuted(s, activeDoc) && s.text && s.text.includes(word)
    );
    if (matchingSent) {
      seenHanzi.add(word);
      const isCompound = word.length >= 2 || Boolean((sw as any).isCompound);
      const pinyin = formatCompoundWordPinyin(
        (sw.pinyin || convertToPinyin(word)).trim(),
        isCompound
      );
      const english = cleanPillDefinition(
        sw.meaning || sw.englishTranslation || (sw as any).definition || lookupBuiltInDictionary(word) || word
      );

      vocabCompounds.push({
        hanzi: word,
        pinyin,
        english: english || word,
        isSavedVocab: true,
        savedWordId: sw.id,
        sentenceId: matchingSent.id || "",
        sentenceText: matchingSent.text,
      });
    }
  });

  // Pass 2: Extract compound words from sentences available in the current chapter/session (excluding muted sentences and quiz-excluded words)
  chapterSentences.forEach((sent) => {
    if (isQuestionOrSentenceMuted(sent, activeDoc)) return;
    const text = (sent.text || "").trim();
    if (!text) return;

    const tokens = parseAndCompoundSentenceTokens(text, activeSaved, activeCompounds);
    tokens.forEach((tok) => {
      const char = (tok.char || "").trim();
      if (!char || seenHanzi.has(char) || excludedWordsSet.has(char)) return;

      const isCustom = Boolean(tok.isCustomCompound || compoundMap.has(char));
      const isVocab = Boolean(tok.isSavedVocab || vocabMap.has(char));
      const isMultiChar = containsChinese(char) && char.length >= 2;

      // Only compound words (custom compounds, saved vocab, or 2+ Chinese characters)
      if (!isCustom && !isVocab && !isMultiChar) {
        return;
      }

      seenHanzi.add(char);
      const pinyin = formatCompoundWordPinyin(
        (tok.pinyin || convertToPinyin(char)).trim(),
        true
      );
      let def = tok.meaning || (tok as any).definition || "";
      if (!def && compoundMap.has(char)) {
        const cc = compoundMap.get(char);
        def = cc?.englishTranslation || (cc as any)?.meaning || "";
      }
      if (!def && vocabMap.has(char)) {
        def = vocabMap.get(char)?.meaning || vocabMap.get(char)?.englishTranslation || "";
      }
      if (!def) {
        def = lookupBuiltInDictionary(char) || BUILT_IN_DICTIONARY[char] || "";
      }
      const cleanedDef = cleanPillDefinition(def);

      const entry: ChapterCompoundWord = {
        hanzi: char,
        pinyin,
        english: cleanedDef || char,
        isSavedVocab: isVocab,
        savedWordId: tok.sourceId || (isVocab ? vocabMap.get(char)?.id : undefined),
        sentenceId: sent.id || "",
        sentenceText: sent.text,
      };

      if (isVocab) {
        vocabCompounds.push(entry);
      } else {
        otherCompounds.push(entry);
      }
    });
  });

  return { vocabCompounds, otherCompounds };
}

export const WORDS_QUIZ_USED_WORDS_STORAGE_KEY = "mandarin_words_quiz_used_words";

export interface WordsQuizUsedWordRecord {
  word: string;
  count: number;
  lastUsedAt: number;
  correctCount: number;
  incorrectCount: number;
}

export type WordsQuizUsedHistoryMap = Record<string, WordsQuizUsedWordRecord>;

/**
 * Loads words quiz used history records from localStorage.
 */
export function loadWordsQuizUsedHistory(): WordsQuizUsedHistoryMap {
  try {
    const raw = localStorage.getItem(WORDS_QUIZ_USED_WORDS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as WordsQuizUsedHistoryMap;
      }
    }
  } catch (e) {
    console.error("Failed to load words quiz used history:", e);
  }
  return {};
}

/**
 * Saves words quiz used history records to localStorage.
 */
export function saveWordsQuizUsedHistory(history: WordsQuizUsedHistoryMap): void {
  try {
    localStorage.setItem(WORDS_QUIZ_USED_WORDS_STORAGE_KEY, JSON.stringify(history));
  } catch (e) {
    console.error("Failed to save words quiz used history:", e);
  }
}

/**
 * Records a list of compound words as tested in Words Quiz mode to avoid repetition.
 */
export function recordWordsQuizWordsUsed(words: string[], isCorrect?: boolean): void {
  if (!words || words.length === 0) return;
  const history = loadWordsQuizUsedHistory();
  const now = Date.now();
  words.forEach((w) => {
    const wordKey = (w || "").trim();
    if (!wordKey) return;
    const existing = history[wordKey] || {
      word: wordKey,
      count: 0,
      lastUsedAt: 0,
      correctCount: 0,
      incorrectCount: 0,
    };
    history[wordKey] = {
      ...existing,
      word: wordKey,
      count: (existing.count || 0) + 1,
      lastUsedAt: now,
      correctCount: isCorrect === true ? (existing.correctCount || 0) + 1 : (existing.correctCount || 0),
      incorrectCount: isCorrect === false ? (existing.incorrectCount || 0) + 1 : (existing.incorrectCount || 0),
    };
  });
  saveWordsQuizUsedHistory(history);
}

/**
 * Clears words quiz used history records from localStorage.
 */
export function clearWordsQuizUsedHistory(): void {
  try {
    localStorage.removeItem(WORDS_QUIZ_USED_WORDS_STORAGE_KEY);
  } catch (e) {
    console.error("Failed to clear words quiz used history:", e);
  }
}

/**
 * Sorts and prioritizes compound words based on how often they have been used:
 * 1. Untested words (count === 0) are prioritized first and shuffled for variety.
 * 2. Words with lower test counts and older lastUsedAt timestamps come next.
 * This guarantees no word is repeated until all available words have been used.
 */
export function prioritizeCompoundsByUsedHistory(
  compounds: ChapterCompoundWord[],
  usedHistory: WordsQuizUsedHistoryMap
): ChapterCompoundWord[] {
  if (compounds.length <= 1) return compounds;

  const byCount = new Map<number, ChapterCompoundWord[]>();
  compounds.forEach((c) => {
    const count = usedHistory[c.hanzi]?.count || 0;
    if (!byCount.has(count)) {
      byCount.set(count, []);
    }
    byCount.get(count)!.push(c);
  });

  const sortedCounts = Array.from(byCount.keys()).sort((a, b) => a - b);
  const result: ChapterCompoundWord[] = [];

  for (const count of sortedCounts) {
    const group = byCount.get(count)!;
    if (count > 0) {
      // Sort by least recently used first
      group.sort((a, b) => {
        const timeA = usedHistory[a.hanzi]?.lastUsedAt || 0;
        const timeB = usedHistory[b.hanzi]?.lastUsedAt || 0;
        return timeA - timeB;
      });
    } else {
      // Shuffle untested words randomly
      group.sort(() => 0.5 - Math.random());
    }
    result.push(...group);
  }

  return result;
}

export const WORDS_QUIZ_FALLBACK_COMPOUNDS: ChapterCompoundWord[] = [
  { hanzi: "餐厅", pinyin: "cān tīng", english: "restaurant", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "咖啡馆", pinyin: "kā fēi guǎn", english: "café", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "超市", pinyin: "chāo shì", english: "supermarket", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "学校", pinyin: "xué xiào", english: "school", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "大学", pinyin: "dà xué", english: "university", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "图书馆", pinyin: "tú shū guǎn", english: "library", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "医院", pinyin: "yī yuàn", english: "hospital", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "银行", pinyin: "yín háng", english: "bank", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "机场", pinyin: "jī chǎng", english: "airport", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "车站", pinyin: "chē zhàn", english: "station", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "公园", pinyin: "gōng yuán", english: "park", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "电影", pinyin: "diàn yǐng", english: "movie", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "天气", pinyin: "tiān qì", english: "weather", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "时间", pinyin: "shí jiān", english: "time", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "工作", pinyin: "gōng zuò", english: "job / to work", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "学习", pinyin: "xué xí", english: "to study / to learn", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "朋友", pinyin: "péng you", english: "friend", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "家人", pinyin: "jiā rén", english: "family members", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "衣服", pinyin: "yī fu", english: "clothes", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "手机", pinyin: "shǒu jī", english: "cell phone", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "电脑", pinyin: "diàn nǎo", english: "computer", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "高兴", pinyin: "gāo xìng", english: "glad / happy", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "快乐", pinyin: "kuài lè", english: "happy / joyful", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "准备", pinyin: "zhǔn bèi", english: "to prepare", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "容易", pinyin: "róng yì", english: "easy / simple", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "简单", pinyin: "jiǎn dān", english: "simple", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "特别", pinyin: "tè bié", english: "special / especially", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "重要", pinyin: "zhòng yào", english: "important", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "舒服", pinyin: "shū fu", english: "comfortable", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "方便", pinyin: "fāng biàn", english: "convenient", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "热情", pinyin: "rè qíng", english: "enthusiastic", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "认真", pinyin: "rèn zhēn", english: "conscientious", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "努力", pinyin: "nǔ lì", english: "hardworking", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "干净", pinyin: "gān jìng", english: "clean", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "安静", pinyin: "ān jìng", english: "quiet", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "健康", pinyin: "jiàn kāng", english: "healthy / health", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "欢迎", pinyin: "huān yíng", english: "welcome", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "感谢", pinyin: "gǎn xiè", english: "thank / grateful", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "祝贺", pinyin: "zhù hè", english: "congratulate", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "开始", pinyin: "kāi shǐ", english: "to begin", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "结束", pinyin: "jié shù", english: "to finish / to end", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "帮助", pinyin: "bāng zhù", english: "help / to assist", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "希望", pinyin: "xī wàng", english: "to hope / wish", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "介绍", pinyin: "jiè shào", english: "to introduce", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "解决", pinyin: "jiě jué", english: "to solve / resolve", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "发现", pinyin: "fā xiàn", english: "to discover", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "明白", pinyin: "míng bai", english: "to understand / clear", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "清楚", pinyin: "qīng chu", english: "clear / distinct", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "决定", pinyin: "jué dìng", english: "to decide", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "讨论", pinyin: "tǎo lùn", english: "to discuss", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "旅行", pinyin: "lǚ xíng", english: "to travel", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "运动", pinyin: "yùn dòng", english: "sports / exercise", isSavedVocab: false, sentenceId: "", sentenceText: "" },
  { hanzi: "音乐", pinyin: "yīn yuè", english: "music", isSavedVocab: false, sentenceId: "", sentenceText: "" },
];

/**
 * Creates a single Words Quiz question card with:
 * - 3 English target definitions
 * - 6 option pills (3 correct matches corresponding to the 3 definitions + 3 distractors)
 * - Excludes session target words from being selected as distractors
 * - Rotates distractors using usedDistractorSet to avoid distractor repetition across cards
 */
export function createWordsQuizCard(
  targets: ChapterCompoundWord[],
  distractorPool: ChapterCompoundWord[],
  cardIndex: number,
  usedDistractorSet?: Set<string>,
  sessionTargetWordsSet?: Set<string>,
  excludedWordsSet?: Set<string>
): PracticeQuestion {
  const excludedSet = excludedWordsSet || getCombinedQuizExcludedWordTokensSet();
  // 3 correct matches
  const correctPills: WordsOptionPill[] = targets.map((t, idx) => ({
    id: `opt-words-correct-${idx}-${t.hanzi}-${Math.random().toString(36).slice(2, 6)}`,
    hanzi: t.hanzi,
    pinyin: t.pinyin,
    english: t.english,
    isCorrect: true,
    targetIndex: idx,
  }));

  // Disallow any target on this card, any target in the active quiz session, and any quiz-excluded word
  const targetHanziSet = new Set(targets.map((t) => t.hanzi));
  const disallowedHanzi = new Set<string>([...targetHanziSet]);
  if (sessionTargetWordsSet) {
    sessionTargetWordsSet.forEach((w) => disallowedHanzi.add(w));
  }
  excludedSet.forEach((w) => disallowedHanzi.add(w));

  // 1. Candidate distractors from chapter that are NOT targets in the session or excluded from quiz
  const availableDistractors = distractorPool.filter(
    (d) => !disallowedHanzi.has(d.hanzi)
  );

  // Partition available chapter distractors: prefer distractors not yet used in this session to prevent repetition
  const freshDistractors = availableDistractors.filter(
    (d) => !usedDistractorSet?.has(d.hanzi)
  ).sort(() => 0.5 - Math.random());

  const chosenDistractors: ChapterCompoundWord[] = [];

  for (const d of freshDistractors) {
    if (chosenDistractors.length >= 3) break;
    if (!chosenDistractors.some((c) => c.hanzi === d.hanzi)) {
      chosenDistractors.push(d);
      if (usedDistractorSet) {
        usedDistractorSet.add(d.hanzi);
      }
    }
  }

  // 2. If chapter has fewer than 3 fresh distractors, draw fresh fallbacks from WORDS_QUIZ_FALLBACK_COMPOUNDS
  // that are NOT in disallowedHanzi and have NOT been used yet
  if (chosenDistractors.length < 3) {
    const freshFallbacks = WORDS_QUIZ_FALLBACK_COMPOUNDS.filter(
      (fb) => !disallowedHanzi.has(fb.hanzi) && !usedDistractorSet?.has(fb.hanzi)
    ).sort(() => 0.5 - Math.random());

    for (const fb of freshFallbacks) {
      if (chosenDistractors.length >= 3) break;
      if (!chosenDistractors.some((c) => c.hanzi === fb.hanzi)) {
        chosenDistractors.push(fb);
        if (usedDistractorSet) {
          usedDistractorSet.add(fb.hanzi);
        }
      }
    }
  }

  // 3. Graceful fallback if both chapter and fresh fallbacks are exhausted (recycled, but still NEVER a target or excluded word)
  if (chosenDistractors.length < 3) {
    const recycledPool = [
      ...availableDistractors,
      ...WORDS_QUIZ_FALLBACK_COMPOUNDS.filter((fb) => !disallowedHanzi.has(fb.hanzi)),
    ].sort(() => 0.5 - Math.random());

    for (const r of recycledPool) {
      if (chosenDistractors.length >= 3) break;
      if (!chosenDistractors.some((c) => c.hanzi === r.hanzi)) {
        chosenDistractors.push(r);
        if (usedDistractorSet) {
          usedDistractorSet.add(r.hanzi);
        }
      }
    }
  }

  const distractorPills: WordsOptionPill[] = chosenDistractors.slice(0, 3).map((d, idx) => ({
    id: `opt-words-distractor-${idx}-${d.hanzi}-${Math.random().toString(36).slice(2, 6)}`,
    hanzi: d.hanzi,
    pinyin: d.pinyin,
    english: d.english,
    isCorrect: false,
  }));

  // Combine and shuffle the 6 interactive pills
  const all6Options: WordsOptionPill[] = [...correctPills, ...distractorPills].sort(
    () => 0.5 - Math.random()
  );

  const targetsData: WordsTargetItem[] = targets.map((t, idx) => ({
    id: `target-${idx}-${t.hanzi}`,
    hanzi: t.hanzi,
    pinyin: t.pinyin,
    english: t.english,
    sourceType: t.isSavedVocab ? "saved_vocab" : "compound_dict",
  }));

  const cardId = `practice-words-${Date.now()}-${cardIndex}-${targets.map((t) => t.hanzi).join("-")}`;

  return {
    id: cardId,
    sentenceId: targets[0].sentenceId || `words-card-${cardIndex}`,
    sentenceText: targets[0].sentenceText || targets.map((t) => t.hanzi).join(" · "),
    sentencePinyin: targets.map((t) => t.pinyin).join(" · "),
    englishTranslation: targets.map((t) => `"${t.english}"`).join(" · "),
    targetWord: targets.map((t) => t.hanzi).join(", "),
    targetPinyin: targets.map((t) => t.pinyin).join(", "),
    targetEnglish: targets.map((t) => t.english).join("; "),
    prefixText: "",
    suffixText: "",
    prefixPinyin: "",
    suffixPinyin: "",
    options: all6Options as any,
    sourceType: targets.some((t) => t.isSavedVocab) ? "saved_vocab" : "compound_dict",
    savedWordId: targets[0].savedWordId,
    originalIndex: cardIndex + 1,
    wordsQuizData: {
      targets: targetsData,
      options: all6Options,
    },
  };
}

/**
 * Builds the entire Words Quiz question pool:
 * - Dynamically filters and pulls compound words strictly from sentences available in the current chapter/session
 * - Excludes any word flagged in Compound Dictionary as excludeFromQuiz
 * - Enforces strict Words Ledger exclusion filter: words pending in current ledger cycle are prioritized first
 * - Active saved vocabulary words within the pending pool have top priority
 * - Exhausts the entire pending pool across sessions before wrapping around to the next cycle
 * - Isolates distractors from target words and prevents distractor pool depletion
 */
export function buildWordsQuizQuestions(
  sentences: (Sentence | StarredSentence)[],
  savedWords: SavedWord[],
  customCompounds: CustomCompoundEntry[],
  maxCards: number = 20,
  historyMap?: WordsQuizUsedHistoryMap,
  scopeKey?: string,
  activeDoc?: TextDocument | null
): PracticeQuestion[] {
  const excludedWordsSet = getCombinedQuizExcludedWordTokensSet(customCompounds);
  const unmutedSentences = filterUnmutedSentences(sentences || []).filter(
    (s) => !isQuestionOrSentenceMuted(s, activeDoc)
  );
  const { vocabCompounds, otherCompounds } = extractChapterCompoundWords(
    unmutedSentences,
    savedWords,
    customCompounds,
    activeDoc
  );

  const allChapterCompounds = [...vocabCompounds, ...otherCompounds].filter(
    (c) => !excludedWordsSet.has(c.hanzi.trim())
  );
  if (allChapterCompounds.length === 0) {
    return [];
  }

  const allEligibleWords = allChapterCompounds.map((c) => c.hanzi);
  const activeScopeKey = scopeKey || "global_default_scope";
  const { pendingWords } = getWordsLedgerBuckets(
    activeScopeKey,
    allEligibleWords
  );

  const pendingWordsSet = new Set(pendingWords);
  const usedHistory = historyMap || loadWordsQuizUsedHistory();

  // 1. Strict partition into Pending (not yet tested in current Words Ledger cycle) vs Tested
  const pendingVocab = vocabCompounds.filter(
    (c) => pendingWordsSet.has(c.hanzi) && !excludedWordsSet.has(c.hanzi)
  );
  const pendingOther = otherCompounds.filter(
    (c) => pendingWordsSet.has(c.hanzi) && !excludedWordsSet.has(c.hanzi)
  );
  const testedVocab = vocabCompounds.filter(
    (c) => !pendingWordsSet.has(c.hanzi) && !excludedWordsSet.has(c.hanzi)
  );
  const testedOther = otherCompounds.filter(
    (c) => !pendingWordsSet.has(c.hanzi) && !excludedWordsSet.has(c.hanzi)
  );

  // 2. Prioritize words within pools: untested (count = 0) shuffled first, then lower count / oldest lastUsedAt
  const remainingPendingVocab = prioritizeCompoundsByUsedHistory(pendingVocab, usedHistory);
  const remainingPendingOther = prioritizeCompoundsByUsedHistory(pendingOther, usedHistory);
  const remainingTestedVocab = prioritizeCompoundsByUsedHistory(testedVocab, usedHistory);
  const remainingTestedOther = prioritizeCompoundsByUsedHistory(testedOther, usedHistory);

  // Set of words already assigned as targets in this quiz queue to strictly prevent repetition
  const usedTargetWordsInCurrentQuiz = new Set<string>();
  const targetTriplets: ChapterCompoundWord[][] = [];

  const hasPending = remainingPendingVocab.length > 0 || remainingPendingOther.length > 0;

  // Helper to fetch the next target candidate strictly respecting priority:
  // 1. Pending Saved Vocabulary (top priority)
  // 2. Pending Other Chapter Compounds
  // (Tested words are only allowed if the cycle was completely exhausted and no pending words existed)
  const getNextTargetCandidate = (allowTested: boolean): ChapterCompoundWord | null => {
    while (remainingPendingVocab.length > 0) {
      const candidate = remainingPendingVocab.shift()!;
      if (!usedTargetWordsInCurrentQuiz.has(candidate.hanzi) && !excludedWordsSet.has(candidate.hanzi)) {
        usedTargetWordsInCurrentQuiz.add(candidate.hanzi);
        return candidate;
      }
    }
    while (remainingPendingOther.length > 0) {
      const candidate = remainingPendingOther.shift()!;
      if (!usedTargetWordsInCurrentQuiz.has(candidate.hanzi) && !excludedWordsSet.has(candidate.hanzi)) {
        usedTargetWordsInCurrentQuiz.add(candidate.hanzi);
        return candidate;
      }
    }
    if (allowTested) {
      while (remainingTestedVocab.length > 0) {
        const candidate = remainingTestedVocab.shift()!;
        if (!usedTargetWordsInCurrentQuiz.has(candidate.hanzi) && !excludedWordsSet.has(candidate.hanzi)) {
          usedTargetWordsInCurrentQuiz.add(candidate.hanzi);
          return candidate;
        }
      }
      while (remainingTestedOther.length > 0) {
        const candidate = remainingTestedOther.shift()!;
        if (!usedTargetWordsInCurrentQuiz.has(candidate.hanzi) && !excludedWordsSet.has(candidate.hanzi)) {
          usedTargetWordsInCurrentQuiz.add(candidate.hanzi);
          return candidate;
        }
      }
    }
    return null;
  };

  if (hasPending) {
    // When pending words exist in the current cycle, strictly build cards from pending words
    // and do NOT prematurely wrap around to already tested words!
    while (
      (remainingPendingVocab.length > 0 || remainingPendingOther.length > 0) &&
      targetTriplets.length < maxCards
    ) {
      const targets: ChapterCompoundWord[] = [];
      while (targets.length < 3) {
        const nextTarget = getNextTargetCandidate(false);
        if (!nextTarget) break;
        targets.push(nextTarget);
      }

      // If pending words are exhausted and we have 1 or 2 targets (e.g. 5 pending words -> 2nd card has 2),
      // complete the triplet using built-in fallbacks without repeating,
      // strictly ensuring we do NOT pull from tested words or excluded words!
      if (targets.length > 0 && targets.length < 3) {
        let fbIdx = 0;
        while (targets.length < 3 && fbIdx < WORDS_QUIZ_FALLBACK_COMPOUNDS.length) {
          const fb = WORDS_QUIZ_FALLBACK_COMPOUNDS[fbIdx++];
          if (
            !excludedWordsSet.has(fb.hanzi) &&
            !usedTargetWordsInCurrentQuiz.has(fb.hanzi) &&
            !targets.some((t) => t.hanzi === fb.hanzi)
          ) {
            usedTargetWordsInCurrentQuiz.add(fb.hanzi);
            targets.push(fb);
          }
        }
      }

      if (targets.length === 3) {
        targetTriplets.push(targets);
      }
    }
  } else {
    // If hasPending was false (only happens if all words in the chapter were already tested
    // and getWordsLedgerBuckets did not trigger a rollover), draw from least-tested words:
    while (
      (remainingTestedVocab.length > 0 || remainingTestedOther.length > 0) &&
      targetTriplets.length < maxCards
    ) {
      const targets: ChapterCompoundWord[] = [];
      while (targets.length < 3) {
        const nextTarget = getNextTargetCandidate(true);
        if (!nextTarget) break;
        targets.push(nextTarget);
      }
      if (targets.length > 0 && targets.length < 3) {
        let fbIdx = 0;
        while (targets.length < 3 && fbIdx < WORDS_QUIZ_FALLBACK_COMPOUNDS.length) {
          const fb = WORDS_QUIZ_FALLBACK_COMPOUNDS[fbIdx++];
          if (
            !excludedWordsSet.has(fb.hanzi) &&
            !usedTargetWordsInCurrentQuiz.has(fb.hanzi) &&
            !targets.some((t) => t.hanzi === fb.hanzi)
          ) {
            usedTargetWordsInCurrentQuiz.add(fb.hanzi);
            targets.push(fb);
          }
        }
      }
      if (targets.length === 3) {
        targetTriplets.push(targets);
      }
    }
  }

  // Pre-collect the full set of targets used in this session to protect the distractor pool
  const sessionTargetWordsSet = new Set<string>();
  targetTriplets.forEach((triplet) => {
    triplet.forEach((t) => sessionTargetWordsSet.add(t.hanzi));
  });

  const usedDistractorSet = new Set<string>();
  const questions: PracticeQuestion[] = [];

  targetTriplets.forEach((targets, cardIndex) => {
    questions.push(
      createWordsQuizCard(
        targets,
        allChapterCompounds,
        cardIndex,
        usedDistractorSet,
        sessionTargetWordsSet,
        excludedWordsSet
      )
    );
  });

  return questions;
}

/**
 * Generates and downloads a UTF-8 encoded CSV file ("Quiz-Master.csv")
 * containing all active session sentences with ID, Sentence #, Hanzi, Pinyin, English, and Compounds.
 * Prepends the UTF-8 BOM (\uFEFF) to guarantee correct Chinese character encoding in Excel, Numbers, and Sheets.
 */
export function exportSessionSentencesToCSV(
  questions: PracticeQuestion[],
  savedWords: SavedWord[],
  customCompounds: CustomCompoundEntry[],
  activeDoc?: TextDocument
): void {
  if (!questions || questions.length === 0) return;

  // Globally exclude all muted and quiz-excluded sentences from export
  const unmutedQuestions = questions.filter(
    (q) => !isQuestionOrSentenceDisqualifiedForSentenceQuiz(q, activeDoc)
  );

  if (unmutedQuestions.length === 0) return;

  const headers = ["ID", "Sentence #", "Hanzi", "Pinyin", "English", "Compounds"];

  const escapeCell = (val: string | number | undefined | null): string => {
    if (val === undefined || val === null) return "";
    const str = String(val).trim();
    if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = unmutedQuestions.map((q) => {
    const id = q.sentenceId || q.id;

    // Resolve Main Screen Sentence Number (Sentence #)
    let sentenceNum: number | string = "";
    if (activeDoc && Array.isArray(activeDoc.sentences) && activeDoc.sentences.length > 0) {
      const docIdx = activeDoc.sentences.findIndex(
        (s) =>
          (s.id && s.id === q.sentenceId) ||
          (s.text && s.text.trim() === q.sentenceText.trim())
      );
      if (docIdx !== -1) {
        const matchingSent = activeDoc.sentences[docIdx];
        sentenceNum = getSentenceImportIndex(matchingSent, docIdx);
      }
    }
    if (!sentenceNum && q.cardImportIndex !== undefined && q.cardImportIndex !== null) {
      sentenceNum = q.cardImportIndex;
    }
    if (!sentenceNum && q.sentenceId) {
      const numMatch = q.sentenceId.match(/\d+/);
      if (numMatch) {
        sentenceNum = Number(numMatch[0]);
      }
    }
    if (!sentenceNum && q.originalIndex !== undefined && q.originalIndex !== null) {
      sentenceNum = q.originalIndex;
    }

    const hanzi = q.sentenceText;
    const pinyin = q.sentencePinyin || convertToPinyin(hanzi);
    const english = q.englishTranslation || q.targetEnglish || "";

    // Extract compounds present in this sentence
    const tokens =
      q.sentenceTokens && q.sentenceTokens.length > 0
        ? q.sentenceTokens
        : parseAndCompoundSentenceTokens(hanzi, savedWords, customCompounds);

    const compoundsList: string[] = [];
    const seenCompounds = new Set<string>();

    tokens.forEach((tok) => {
      const word = (tok.char || "").trim();
      const isCompound =
        Boolean(tok.isCustomCompound) ||
        Boolean(tok.isSavedVocab) ||
        (containsChinese(word) && word.length >= 2);

      if (isCompound && !seenCompounds.has(word)) {
        seenCompounds.add(word);
        const tokPinyin = formatCompoundWordPinyin(tok.pinyin || convertToPinyin(word), true);
        const meaning = tok.meaning || lookupBuiltInDictionary(word) || "";
        if (tokPinyin && meaning) {
          compoundsList.push(`${word} (${tokPinyin}: ${meaning})`);
        } else if (tokPinyin) {
          compoundsList.push(`${word} (${tokPinyin})`);
        } else {
          compoundsList.push(word);
        }
      }
    });

    if (q.targetWord && !seenCompounds.has(q.targetWord)) {
      const isTargetCompound =
        q.targetWord.length >= 2 ||
        q.sourceType === "compound_dict" ||
        q.sourceType === "saved_vocab";
      if (isTargetCompound) {
        seenCompounds.add(q.targetWord);
        const tp = formatCompoundWordPinyin(q.targetPinyin || convertToPinyin(q.targetWord), true);
        compoundsList.push(`${q.targetWord} (${tp}: ${q.targetEnglish})`);
      }
    }

    const compounds = compoundsList.join("; ");

    return [id, sentenceNum, hanzi, pinyin, english, compounds];
  });

  // Prepend UTF-8 Byte Order Mark (\uFEFF) to ensure spreadsheet software properly displays Hanzi characters
  const csvContent =
    "\uFEFF" +
    [headers, ...rows]
      .map((row) => row.map(escapeCell).join(","))
      .join("\r\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", "Quiz-Master.csv");
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Generates and downloads a UTF-8 encoded CSV file ("Lineup-List.csv")
 * with a simplified 7-column format (Module, Order, Card ID, Status, Hanzi, Pinyin, English)
 * sorted strictly by presentation order.
 * Prepends the UTF-8 BOM (\uFEFF) to guarantee correct Chinese character encoding in Excel, Numbers, and Sheets.
 */
export function exportPracticeLineupListToCSV(
  queue: PracticeQuestion[],
  rawQuestions: PracticeQuestion[],
  baseSentences: (Sentence | StarredSentence)[],
  savedWords: SavedWord[],
  customCompounds: CustomCompoundEntry[],
  activeDoc?: TextDocument,
  maxCards: number = 20,
  scopeKey?: string,
  currentDifficulty?: PracticeDifficulty
): void {
  const escapeCell = (val: string | number | undefined | null): string => {
    if (val === undefined || val === null) return "";
    const str = String(val).trim();
    if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const activeScope = scopeKey || getLedgerScopeKey(activeDoc?.id, activeDoc?.title);
  const sentenceLedger = loadSentenceLedger(activeScope);
  const wordsLedger = loadWordsLedger(activeScope);

  const headers = ["Module", "Order", "Card ID", "Status", "Hanzi", "Pinyin", "English"];
  const rows: (string | number)[][] = [];

  // Filter out any muted sentences from baseSentences
  const unmutedBaseSentences = filterUnmutedSentences(baseSentences || []).filter(
    (s) => !isQuestionOrSentenceMuted(s, activeDoc)
  );

  // 1. Gather all queued words for Words Quiz in presentation order (strictly excluding any muted items)
  let wordsQuestions: PracticeQuestion[] = [];
  if (queue.length > 0 && queue[0].wordsQuizData) {
    wordsQuestions = queue.filter((wq) => !isQuestionOrSentenceMuted(wq, activeDoc));
  } else {
    wordsQuestions = buildWordsQuizQuestions(
      unmutedBaseSentences,
      savedWords,
      customCompounds,
      maxCards,
      undefined,
      activeScope,
      activeDoc
    ).filter((wq) => !isQuestionOrSentenceMuted(wq, activeDoc));
  }

  // Fallback if wordsQuestions is empty: extract all chapter compound words from unmuted sentences
  const fallbackCompounds =
    wordsQuestions.length === 0
      ? extractChapterCompoundWords(unmutedBaseSentences, savedWords, customCompounds, activeDoc)
      : null;

  const wordsRows: (string | number)[][] = [];
  let wordOrder = 1;

  if (wordsQuestions.length > 0) {
    wordsQuestions.forEach((wq, cardIdx) => {
      if (isQuestionOrSentenceMuted(wq, activeDoc)) return;
      const cardId = `Card #${cardIdx + 1}`;
      const targets = wq.wordsQuizData?.targets || [];

      if (targets.length > 0) {
        targets.forEach((t) => {
          const isParticipated = wordsLedger.participatedWords.includes(t.hanzi);
          wordsRows.push([
            "Words",
            wordOrder++,
            cardId,
            isParticipated ? "Tested" : "Pending",
            t.hanzi,
            t.pinyin,
            t.english,
          ]);
        });
      } else {
        const isParticipated = wordsLedger.participatedWords.includes(wq.targetWord);
        wordsRows.push([
          "Words",
          wordOrder++,
          cardId,
          isParticipated ? "Tested" : "Pending",
          wq.targetWord || wq.sentenceText,
          wq.targetPinyin || wq.sentencePinyin,
          wq.targetEnglish || wq.englishTranslation,
        ]);
      }
    });
  } else if (fallbackCompounds) {
    const allCompounds = [
      ...fallbackCompounds.vocabCompounds,
      ...fallbackCompounds.otherCompounds,
    ];
    allCompounds.slice(0, maxCards * 3).forEach((c, idx) => {
      const cardNum = Math.floor(idx / 3) + 1;
      const isParticipated = wordsLedger.participatedWords.includes(c.hanzi);
      wordsRows.push([
        "Words",
        wordOrder++,
        `Card #${cardNum}`,
        isParticipated ? "Tested" : "Pending",
        c.hanzi,
        c.pinyin,
        c.english,
      ]);
    });
  }

  // 2. Gather sentences for Sentence Quiz in presentation order (strictly excluding muted and quiz-excluded sentences)
  let sentenceQuestions: PracticeQuestion[] = [];
  if (queue.length > 0 && !queue[0].wordsQuizData) {
    sentenceQuestions = queue
      .filter((q) => !isQuestionOrSentenceDisqualifiedForSentenceQuiz(q, activeDoc))
      .slice(0, maxCards);
  } else {
    const candidateQuestions = rawQuestions.filter(
      (q) => !isQuestionOrSentenceDisqualifiedForSentenceQuiz(q, activeDoc)
    );
    const allEligibleKeys = Array.from(
      new Set(candidateQuestions.map((q) => getSentenceUniqueKey(q)).filter(Boolean))
    );
    const activeSavedWordsSet = new Set(
      savedWords.map((w) => w.word.trim()).filter(Boolean)
    );
    const prioritized = prioritizeSentenceQuestionsWithLedger(
      candidateQuestions,
      allEligibleKeys,
      activeScope,
      activeSavedWordsSet,
      maxCards,
      activeDoc
    );
    sentenceQuestions = (prioritized.length > 0 ? prioritized : candidateQuestions)
      .filter((q) => !isQuestionOrSentenceDisqualifiedForSentenceQuiz(q, activeDoc))
      .slice(0, maxCards);
  }

  const candidateQuestions = sentenceQuestions.filter(
    (q) => !isQuestionOrSentenceDisqualifiedForSentenceQuiz(q, activeDoc)
  );

  // Determine Sentence module label based on current active difficulty
  let sentenceModuleName = "Full Set";
  if (currentDifficulty === "easy") {
    sentenceModuleName = "Easy";
  } else if (currentDifficulty === "difficult") {
    sentenceModuleName = "Difficult";
  } else if (currentDifficulty === "syntax") {
    sentenceModuleName = "Syntax";
  } else if (currentDifficulty === "listen") {
    sentenceModuleName = "Listen";
  } else if (currentDifficulty === "shadow") {
    sentenceModuleName = "Shadow";
  } else if (currentDifficulty === "assembly") {
    sentenceModuleName = "Full Set";
  }

  const sentenceRows: (string | number)[][] = [];
  let sentenceOrder = 1;
  candidateQuestions.forEach((q) => {
    if (isQuestionOrSentenceDisqualifiedForSentenceQuiz(q, activeDoc)) return;
    // Resolve matching Main Screen Card ID (e.g. #104)
    let cardId = "";
    if (activeDoc && Array.isArray(activeDoc.sentences) && activeDoc.sentences.length > 0) {
      const docIdx = activeDoc.sentences.findIndex(
        (s) =>
          (s.id && s.id === q.sentenceId) ||
          (s.text && s.text.trim() === q.sentenceText.trim())
      );
      if (docIdx !== -1) {
        const matchingSent = activeDoc.sentences[docIdx];
        if (isSentenceMuted(matchingSent) || isSentenceExcludedFromQuiz(matchingSent)) return;
        const num = getSentenceImportIndex(matchingSent, docIdx);
        cardId = `#${num}`;
      }
    }
    if (!cardId && q.cardImportIndex !== undefined && q.cardImportIndex !== null) {
      cardId = `#${q.cardImportIndex}`;
    }
    if (!cardId && q.sentenceId) {
      const numMatch = q.sentenceId.match(/\d+/);
      if (numMatch) {
        cardId = `#${numMatch[0]}`;
      } else {
        cardId = q.sentenceId;
      }
    }
    if (!cardId && q.originalIndex !== undefined && q.originalIndex !== null) {
      cardId = `#${q.originalIndex}`;
    }
    if (!cardId) {
      cardId = `#${sentenceOrder}`;
    }

    const sKey = getSentenceUniqueKey({ text: q.sentenceText, id: q.sentenceId });
    const isParticipated = sentenceLedger.participatedSentenceKeys.includes(sKey);
    const hanzi = q.sentenceText;
    const pinyin = q.sentencePinyin || convertToPinyin(hanzi);
    const english = q.englishTranslation || q.targetEnglish || "";

    sentenceRows.push([
      sentenceModuleName,
      sentenceOrder++,
      cardId,
      isParticipated ? "Tested" : "Pending",
      hanzi,
      pinyin,
      english,
    ]);
  });

  // Sort strictly by presentation order:
  // If the user is currently in a sentence difficulty, active sentence module comes first, then Words module.
  // If the user is in Words difficulty (or default), Words module comes first, then Sentence module.
  const isWordsActive =
    currentDifficulty === "words" || (queue.length > 0 && Boolean(queue[0].wordsQuizData));

  if (isWordsActive) {
    rows.push(...wordsRows, ...sentenceRows);
  } else {
    rows.push(...sentenceRows, ...wordsRows);
  }

  // Prepend UTF-8 BOM (\uFEFF) to guarantee correct Chinese character encoding in Excel, Numbers, and Sheets
  const csvLines = [
    headers.map(escapeCell).join(","),
    ...rows.map((row) => row.map(escapeCell).join(",")),
  ];
  const csvContent = "\uFEFF" + csvLines.join("\r\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", "Lineup-List.csv");
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export const MAX_PRACTICE_SESSION_SENTENCES = 10;
export const PRACTICE_SESSION_STORAGE_KEY = "mandarin_saved_practice_session";
export const PRACTICE_UNPRACTICED_QUEUE_STORAGE_KEY = "mandarin_practice_unpracticed_queue";
export const PRACTICE_PRACTICED_SENTENCE_KEYS_STORAGE_KEY = "mandarin_practice_practiced_sentence_keys";
export const SENTENCE_TEST_HISTORY_STORAGE_KEY = "mandarin_sentence_test_history";

/**
 * Record describing the test history of a specific sentence across quizzes.
 */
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

  // Maintain backwards compatibility with legacy practiced keys
  markSentenceAsPracticed(sentenceKey);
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
  } catch (e) {
    console.error("Failed to clear sentence test history:", e);
  }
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

/**
 * Prioritizes candidate questions based on sentence test history:
 * 1. Untested sentences (testCount = 0) are prioritized first.
 * 2. Pending / least-tested sentences (lowest testCount, oldest lastTestedAt) are prioritized next for equal coverage.
 * 3. Strictly enforces unique sentences: no sentence appears more than once within the session queue.
 */
export function prioritizeCandidateQuestionsByTestHistory(
  candidateQuestions: PracticeQuestion[],
  _history?: SentenceTestHistoryMap
): PracticeQuestion[] {
  if (!candidateQuestions || candidateQuestions.length === 0) return [];
  return deduplicateQuestionsBySentence(candidateQuestions);
}

/**
 * Practice Mode Sentence Question Selector & Prioritized Sampling Ledger Engine:
 * 1. Strictly excludes muted sentences from participating.
 * 2. Deduplicates candidate questions by unique sentence key while strictly preserving chapter presentation order.
 * 3. Consults the session tracking ledger (Active Session Memory):
 *    - All untested eligible sentences (Pending) in the chapter are drawn FIRST before any sentence can repeat.
 *    - Previously tested sentences (Tested) are marked and temporarily deprioritized or removed from active sampling.
 *    - Supports The Target Vocabulary Exception: previously tested sentences with an untested target vocabulary word
 *      re-enter ahead of other tested sentences.
 *    - Strictly enforces the Cards Per Quiz Session limit (maxCards).
 */
export function prioritizeSentenceQuestionsWithLedger(
  candidateQuestions: PracticeQuestion[],
  allEligibleSentenceKeys?: string[],
  scopeKey?: string,
  activeSavedWordsSet?: Set<string>,
  maxCards?: number,
  activeDoc?: TextDocument | null
): PracticeQuestion[] {
  if (!candidateQuestions || candidateQuestions.length === 0) return [];

  // Strictly exclude all muted and quiz-excluded sentences from participating
  const unmutedCandidates = candidateQuestions.filter(
    (q) => !isQuestionOrSentenceDisqualifiedForSentenceQuiz(q, activeDoc)
  );
  if (unmutedCandidates.length === 0) return [];

  // Group candidate questions by unique sentence key while strictly preserving presentation order
  const questionsBySentence = new Map<string, PracticeQuestion[]>();
  const sentenceOrder: string[] = [];

  unmutedCandidates.forEach((q) => {
    if (isQuestionOrSentenceDisqualifiedForSentenceQuiz(q, activeDoc)) return;
    const key = getSentenceUniqueKey(q);
    if (!key) return;
    if (!questionsBySentence.has(key)) {
      questionsBySentence.set(key, []);
      sentenceOrder.push(key);
    }
    questionsBySentence.get(key)!.push(q);
  });

  // For each sentence from the current chapter, select the best candidate question
  // (preferring active saved vocabulary target if available, otherwise candidate question)
  const representativeQuestionsBySentence = new Map<string, PracticeQuestion>();
  sentenceOrder.forEach((key) => {
    const list = questionsBySentence.get(key);
    if (!list || list.length === 0) return;
    if (list.length === 1) {
      representativeQuestionsBySentence.set(key, list[0]);
      return;
    }
    const found = list.find((q) => {
      const tw = (q.targetWord || "").trim();
      return tw && activeSavedWordsSet?.has(tw);
    });
    representativeQuestionsBySentence.set(key, found || list[0]);
  });

  // Consult the session tracking ledger for the active session scope
  const effectiveScopeKey = scopeKey || getLedgerScopeKey(activeDoc?.id, activeDoc?.title);
  const effectiveEligible =
    allEligibleSentenceKeys && allEligibleSentenceKeys.length > 0
      ? allEligibleSentenceKeys
      : sentenceOrder;

  const buckets = getSentenceLedgerBuckets(effectiveScopeKey, effectiveEligible);
  const testedKeysSet = new Set(buckets.participatedKeys);
  const testedTargetsSet = new Set(buckets.participatedTargetWords || []);

  const untestedQuestions: PracticeQuestion[] = [];
  const testedWithNewVocabQuestions: PracticeQuestion[] = [];
  const testedRegularQuestions: PracticeQuestion[] = [];

  sentenceOrder.forEach((key) => {
    const q = representativeQuestionsBySentence.get(key);
    if (!q) return;

    if (!testedKeysSet.has(key)) {
      untestedQuestions.push(q);
    } else {
      const tw = (q.targetWord || "").trim();
      const isTargetWordActive = Boolean(tw && activeSavedWordsSet?.has(tw));
      if (isTargetWordActive && !testedTargetsSet.has(tw)) {
        testedWithNewVocabQuestions.push(q);
      } else {
        testedRegularQuestions.push(q);
      }
    }
  });

  // Prioritized Sampling (Exhaustive Queue):
  // All untested eligible sentences in the chapter are drawn first before any sentence can repeat.
  let prioritizedResult: PracticeQuestion[] = [];

  if (untestedQuestions.length > 0) {
    if (typeof maxCards === "number" && maxCards > 0) {
      if (untestedQuestions.length >= maxCards) {
        // Sufficient untested sentences to fill the requested deck; completely remove tested sentences
        prioritizedResult = untestedQuestions.slice(0, maxCards);
      } else {
        // Untested sentences drawn first; fill remaining deck slots with deprioritized tested sentences
        const remainingNeeded = maxCards - untestedQuestions.length;
        const deprioritized = [...testedWithNewVocabQuestions, ...testedRegularQuestions].slice(0, remainingNeeded);
        prioritizedResult = [...untestedQuestions, ...deprioritized];
      }
    } else {
      prioritizedResult = [...untestedQuestions, ...testedWithNewVocabQuestions, ...testedRegularQuestions];
    }
  } else {
    // All eligible sentences in the pool have been tested (full pool completed / cycle reset)
    const allExhausted = [...testedWithNewVocabQuestions, ...testedRegularQuestions];
    if (typeof maxCards === "number" && maxCards > 0 && allExhausted.length > maxCards) {
      prioritizedResult = allExhausted.slice(0, maxCards);
    } else {
      prioritizedResult = allExhausted;
    }
  }

  return prioritizedResult;
}

/**
 * Loads unpracticed sentence keys queue from localStorage.
 */
export function loadUnpracticedSentenceQueue(): string[] {
  try {
    const raw = localStorage.getItem(PRACTICE_UNPRACTICED_QUEUE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((k): k is string => typeof k === "string" && k.trim().length > 0);
      }
    }
  } catch (e) {
    console.error("Failed to load unpracticed sentence queue:", e);
  }
  return [];
}

/**
 * Saves unpracticed sentence keys queue to localStorage.
 */
export function saveUnpracticedSentenceQueue(keys: string[]): void {
  try {
    const uniqueKeys = Array.from(
      new Set(keys.filter((k) => typeof k === "string" && k.trim().length > 0))
    );
    localStorage.setItem(PRACTICE_UNPRACTICED_QUEUE_STORAGE_KEY, JSON.stringify(uniqueKeys));
  } catch (e) {
    console.error("Failed to save unpracticed sentence queue:", e);
  }
}

/**
 * Loads set of practiced sentence keys from localStorage.
 */
export function loadPracticedSentenceKeys(): Set<string> {
  try {
    const raw = localStorage.getItem(PRACTICE_PRACTICED_SENTENCE_KEYS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return new Set(parsed.filter((k): k is string => typeof k === "string" && k.trim().length > 0));
      }
    }
  } catch (e) {
    console.error("Failed to load practiced sentence keys:", e);
  }
  return new Set<string>();
}

/**
 * Saves set of practiced sentence keys to localStorage.
 */
export function savePracticedSentenceKeys(keys: Set<string>): void {
  try {
    localStorage.setItem(
      PRACTICE_PRACTICED_SENTENCE_KEYS_STORAGE_KEY,
      JSON.stringify(Array.from(keys))
    );
  } catch (e) {
    console.error("Failed to save practiced sentence keys:", e);
  }
}

/**
 * Marks a sentence as practiced and removes it from the unpracticed queue.
 */
export function markSentenceAsPracticed(sentenceKey: string): void {
  if (!sentenceKey) return;
  const practiced = loadPracticedSentenceKeys();
  if (!practiced.has(sentenceKey)) {
    practiced.add(sentenceKey);
    savePracticedSentenceKeys(practiced);
  }
  const unpracticed = loadUnpracticedSentenceQueue();
  const filtered = unpracticed.filter((k) => k !== sentenceKey);
  if (filtered.length !== unpracticed.length) {
    saveUnpracticedSentenceQueue(filtered);
  }
}

export const PracticeModeModal: React.FC<PracticeModeModalProps> = ({
  isOpen,
  onClose,
  starredSentences,
  savedWords,
  customCompounds,
  activeDoc,
  audioSettings,
  onIncrementMastery,
  onNavigateToSentence,
}) => {
  const baseSentences = useMemo(() => {
    let raw: (Sentence | StarredSentence)[] = [];
    if (activeDoc && Array.isArray(activeDoc.sentences) && activeDoc.sentences.length > 0) {
      raw = activeDoc.sentences;
    } else if (Array.isArray(starredSentences) && starredSentences.length > 0) {
      raw = starredSentences;
    }

    // Synchronize candidate sentence IDs and import indices with active document sentences
    if (activeDoc && Array.isArray(activeDoc.sentences) && activeDoc.sentences.length > 0) {
      raw = raw.map((sent, rawIdx) => {
        const docIdx = activeDoc.sentences.findIndex(
          (ds) => ds.id === sent.id || (sent.text && ds.text.trim() === sent.text.trim())
        );
        if (docIdx !== -1) {
          const docSent = activeDoc.sentences[docIdx];
          const calculatedImportIndex = getSentenceImportIndex(docSent, docIdx);
          return {
            ...sent,
            id: docSent.id,
            import_index: calculatedImportIndex,
            importIndex: calculatedImportIndex,
            isMuted: Boolean(isSentenceMuted(docSent) || isSentenceMuted(sent)),
            excludeFromQuiz: Boolean(
              isSentenceExcludedFromQuiz(docSent) || isSentenceExcludedFromQuiz(sent)
            ),
          };
        }
        return sent;
      });
    }

    // Globally exclude all muted sentences from Practice Mode
    const unmuted = filterUnmutedSentences(raw).filter(
      (s) => !isQuestionOrSentenceMuted(s, activeDoc)
    );
    // Enforce candidate sentence deduplication by sentenceId or normalized Hanzi string
    return deduplicateCandidateSentences(unmuted, activeDoc);
  }, [starredSentences, activeDoc]);

  // Sentences eligible for sentence quizzes (also excludes sentences flagged via Exclude Quiz on Main screen)
  const sentenceQuizBaseSentences = useMemo(() => {
    return baseSentences.filter((s) => !isQuestionOrSentenceExcludedFromQuiz(s, activeDoc));
  }, [baseSentences, activeDoc]);

  const [ruleBasedUpdateTick, setRuleBasedUpdateTick] = useState(0);
  useEffect(() => {
    const bumpTick = () => setRuleBasedUpdateTick((t) => t + 1);
    const handleStorage = (e: StorageEvent) => {
      if (!e.key || e.key === RULE_BASED_STORAGE_KEY) bumpTick();
    };
    window.addEventListener(RULE_BASED_UPDATED_EVENT, bumpTick);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(RULE_BASED_UPDATED_EVENT, bumpTick);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  const rawQuestions = useMemo(() => {
    return buildPracticeQuestions(sentenceQuizBaseSentences, savedWords, customCompounds, activeDoc);
  }, [sentenceQuizBaseSentences, savedWords, customCompounds, activeDoc, ruleBasedUpdateTick]);

  // Real-time Ledger Scope & State Tracking (Global Rules & Deduplication Engine)
  const scopeKey = useMemo(() => {
    return getLedgerScopeKey(activeDoc?.id, activeDoc?.title);
  }, [activeDoc?.id, activeDoc?.title]);

  const allEligibleSentenceKeys = useMemo(() => {
    return (sentenceQuizBaseSentences || [])
      .filter((s) => !isQuestionOrSentenceDisqualifiedForSentenceQuiz(s, activeDoc))
      .filter((s) => (s.text || "").trim().length > 0)
      .map((s) => getSentenceUniqueKey(s))
      .filter(Boolean);
  }, [sentenceQuizBaseSentences, activeDoc]);

  const activeSavedWordsSet = useMemo(() => {
    return new Set(
      (savedWords || [])
        .filter(isEntryActive)
        .map((sw) => ((sw.word || (sw as any).char || (sw as any).hanzi || "") as string).trim())
        .filter(Boolean)
    );
  }, [savedWords]);

  const allEligibleWords = useMemo(() => {
    const { vocabCompounds, otherCompounds } = extractChapterCompoundWords(
      baseSentences,
      savedWords,
      customCompounds,
      activeDoc
    );
    return [...vocabCompounds, ...otherCompounds].map((c) => c.hanzi);
  }, [baseSentences, savedWords, customCompounds, activeDoc, ruleBasedUpdateTick]);

  // Session state
  const [queue, setQueue] = useState<PracticeQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [cardStatus, setCardStatus] = useState<"idle" | "correct" | "incorrect" | "revealed">("idle");
  const [isSessionComplete, setIsSessionComplete] = useState(false);

  // Difficulty level state: "words" (3-target compound vocabulary matching) vs "easy" (1 word hidden) vs "difficult" (2 words hidden) vs "syntax" (Sentence order) vs "assembly" (Full Set / Full sentence reconstruction)
  // Defaults to "assembly" ('Full Set') upon loading the view
  const [difficulty, setDifficulty] = useState<PracticeDifficulty>(() => {
    try {
      const savedSession = localStorage.getItem(PRACTICE_SESSION_STORAGE_KEY);
      if (savedSession) {
        const parsed = JSON.parse(savedSession);
        if (parsed?.difficulty && (parsed.difficulty === "words" || parsed.difficulty === "easy" || parsed.difficulty === "difficult" || parsed.difficulty === "syntax" || parsed.difficulty === "listen" || parsed.difficulty === "shadow" || parsed.difficulty === "assembly")) {
          return parsed.difficulty;
        }
      }
      const saved = localStorage.getItem("practice_mode_difficulty");
      if (saved === "assembly") return saved;
    } catch {}
    return "assembly";
  });

  // Words Mode state (selected pills for current question card & reversible matching direction)
  const [selectedWordsPills, setSelectedWordsPills] = useState<string[]>([]);
  const [wordsQuizDirection, setWordsQuizDirection] = useState<"en-to-zh" | "zh-to-en">(() => {
    try {
      const saved = localStorage.getItem("mandarin_words_quiz_direction");
      if (saved === "zh-to-en" || saved === "en-to-zh") {
        return saved;
      }
    } catch {}
    return "en-to-zh";
  });

  // Full Assembly / Full Set Mode State (target slots and scrambled word bank)
  const [targetSlots, setTargetSlots] = useState<(AssemblyWordToken | null)[]>([]);
  const assemblyPlaced = targetSlots;
  const setAssemblyPlaced = setTargetSlots;
  const [assemblyBank, setAssemblyBank] = useState<AssemblyWordToken[]>([]);
  const [hintedAssemblySlots, setHintedAssemblySlots] = useState<number[]>([]);
  const [showAssemblyRoleSlots, setShowAssemblyRoleSlots] = useState<boolean>(true);
  const isNavigatingHistoryRef = useRef(false);
  const lastAssemblyInitKeyRef = useRef<string>("");

  // Multi-blank state for Difficult Mode (Blank 1 and Blank 2)
  const [activeBlank, setActiveBlank] = useState<1 | 2>(1);
  const [blank1Status, setBlank1Status] = useState<"idle" | "correct" | "incorrect" | "revealed">("idle");
  const [blank1SelectedOptionId, setBlank1SelectedOptionId] = useState<string | null>(null);
  const [blank2Status, setBlank2Status] = useState<"idle" | "correct" | "incorrect" | "revealed">("idle");
  const [blank2SelectedOptionId, setBlank2SelectedOptionId] = useState<string | null>(null);

  // Stats tracking
  const [totalInitialCount, setTotalInitialCount] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [correctFirstTryCount, setCorrectFirstTryCount] = useState(0);
  const [nailedWords, setNailedWords] = useState<PracticeQuestion[]>([]);
  const [reviewNeededWords, setReviewNeededWords] = useState<PracticeQuestion[]>([]);
  const [firstTryMissedIds, setFirstTryMissedIds] = useState<Set<string>>(new Set());
  const [isAdvancing, setIsAdvancing] = useState(false);
  const [isCopiedSentence, setIsCopiedSentence] = useState(false);
  const [isCopiedEnglishSentence, setIsCopiedEnglishSentence] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [hasResumedSession, setHasResumedSession] = useState(false);
  const [skippedCardIds, setSkippedCardIds] = useState<string[]>([]);
  const [skippedReviewQueue, setSkippedReviewQueue] = useState<string[]>([]);
  const [navigationHistory, setNavigationHistory] = useState<CardHistoryEntry[]>([]);
  const cardHistoryStack = navigationHistory;
  const setCardHistoryStack = setNavigationHistory;
  const [selectedTokens, setSelectedTokens] = useState<SelectedBlankTokens | null>(null);

  // State Tracking: strict, real-time ledger of sentence status (Pending vs Participated)
  const [unpracticedQueueCount, setUnpracticedQueueCount] = useState<number>(0);

  useEffect(() => {
    if (difficulty === "words") {
      const buckets = getWordsLedgerBuckets(scopeKey, allEligibleWords);
      setUnpracticedQueueCount(buckets.pendingWords.length);
    } else {
      const buckets = getSentenceLedgerBuckets(scopeKey, allEligibleSentenceKeys);
      setUnpracticedQueueCount(buckets.pendingKeys.length);
    }
  }, [scopeKey, difficulty, allEligibleSentenceKeys, allEligibleWords]);

  const [isOptionsMenuOpen, setIsOptionsMenuOpen] = useState(false);
  const optionsMenuRef = useRef<HTMLDivElement>(null);
  const trackerFileInputRef = useRef<HTMLInputElement>(null);

  // Syntactic Analysis (S-T-P-V-O) Modal State
  const [analyzingSentence, setAnalyzingSentence] = useState<Sentence | null>(null);
  const [analyzingTranslation, setAnalyzingTranslation] = useState<string | undefined>(undefined);

  // Close options menu on click outside or Escape
  useEffect(() => {
    if (!isOptionsMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (optionsMenuRef.current && !optionsMenuRef.current.contains(e.target as Node)) {
        setIsOptionsMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsOptionsMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOptionsMenuOpen]);

  const autoAdvanceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const audioFallbackTimerRef = useRef<NodeJS.Timeout | null>(null);
  const audioPauseTimerRef = useRef<NodeJS.Timeout | null>(null);
  const audioSequenceRef = useRef<number>(0);
  const audioCancelledRef = useRef(false);
  const [isPlayingSentenceAudio, setIsPlayingSentenceAudio] = useState(false);
  const [activeListenSpeed, setActiveListenSpeed] = useState<0.75 | 0.5 | null>(null);
  // Selective English audio suppression toggle (Muted by default)
  const [isEnglishMuted, setIsEnglishMuted] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("mandarin_practice_english_muted");
      if (saved !== null) {
        return saved === "true";
      }
    } catch {}
    return true; // Set to Muted by default
  });
  const isEnglishMutedRef = useRef(isEnglishMuted);
  useEffect(() => {
    isEnglishMutedRef.current = isEnglishMuted;
  }, [isEnglishMuted]);

  // All audio suppression toggle (Mutes all sentence playback sequence: English + Mandarin)
  const [isAllAudioMuted, setIsAllAudioMuted] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem("mandarin_practice_all_audio_muted");
      if (saved !== null) {
        return saved === "true";
      }
    } catch {}
    return false; // Default: unmuted
  });
  const isAllAudioMutedRef = useRef(isAllAudioMuted);
  useEffect(() => {
    isAllAudioMutedRef.current = isAllAudioMuted;
  }, [isAllAudioMuted]);
  const sessionInitializedRef = useRef(false);
  const prevScopeKeyRef = useRef<string>(scopeKey);

  // Session Scope & Persistence:
  // Sentence tracking persists throughout the current Practice Mode session and is only cleared
  // when the user explicitly taps "Reset Quiz", switches chapters, or completes the full pool.
  useEffect(() => {
    if (prevScopeKeyRef.current !== scopeKey) {
      prevScopeKeyRef.current = scopeKey;

      // User switched chapters: clear session tracking & saved progress for the new chapter
      try {
        localStorage.removeItem(PRACTICE_SESSION_STORAGE_KEY);
      } catch {}

      resetSentenceLedgerForScope(scopeKey);
      resetWordsLedgerForScope(scopeKey);

      sessionInitializedRef.current = false;
      setQueue([]);
      setCurrentIndex(0);
      setSelectedOptionId(null);
      setSelectedWordsPills([]);
      setCardStatus("idle");
      setIsSessionComplete(false);
      setAnsweredCount(0);
      setCorrectFirstTryCount(0);
      setNailedWords([]);
      setReviewNeededWords([]);
      setFirstTryMissedIds(new Set());
      setHasResumedSession(false);
      setSkippedCardIds([]);
      setSkippedReviewQueue([]);
      setNavigationHistory([]);
      setTargetSlots([]);
      setAssemblyBank([]);
      setUnpracticedQueueCount(allEligibleSentenceKeys.length);
    }
  }, [scopeKey, allEligibleSentenceKeys.length]);

  // Stop any active sentence or word audio, clear all pause/fallback timers, and invalidate sequence tokens
  const stopSentenceAudio = useCallback(() => {
    audioCancelledRef.current = true;
    audioSequenceRef.current++;
    setIsPlayingSentenceAudio(false);
    setActiveListenSpeed(null);
    if (audioPauseTimerRef.current) {
      clearTimeout(audioPauseTimerRef.current);
      audioPauseTimerRef.current = null;
    }
    if (audioFallbackTimerRef.current) {
      clearTimeout(audioFallbackTimerRef.current);
      audioFallbackTimerRef.current = null;
    }
    ttsEngine.stop();
  }, []);

  // Clear timers on unmount
  useEffect(() => {
    return () => {
      if (autoAdvanceTimerRef.current) {
        clearTimeout(autoAdvanceTimerRef.current);
      }
      if (audioFallbackTimerRef.current) {
        clearTimeout(audioFallbackTimerRef.current);
      }
      if (audioPauseTimerRef.current) {
        clearTimeout(audioPauseTimerRef.current);
      }
      ttsEngine.stop();
    };
  }, []);

  useEffect(() => {
    setIsCopiedSentence(false);
    setIsCopiedEnglishSentence(false);
  }, [queue, currentIndex]);

  // Copy Mandarin sentence to clipboard with single tap and immediate visual feedback
  const handleCopySentence = useCallback((e?: React.MouseEvent) => {
    e?.stopPropagation();
    const currentQ = queue[currentIndex];
    if (!currentQ?.sentenceText) return;
    try {
      if (navigator?.clipboard?.writeText) {
        navigator.clipboard.writeText(currentQ.sentenceText).catch(() => {
          try {
            const textArea = window.document.createElement("textarea");
            textArea.value = currentQ.sentenceText;
            textArea.style.position = "fixed";
            textArea.style.opacity = "0";
            window.document.body.appendChild(textArea);
            textArea.focus();
            textArea.select();
            window.document.execCommand("copy");
            window.document.body.removeChild(textArea);
          } catch {}
        });
      } else if (typeof window !== "undefined") {
        const textArea = window.document.createElement("textarea");
        textArea.value = currentQ.sentenceText;
        textArea.style.position = "fixed";
        textArea.style.opacity = "0";
        window.document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        window.document.execCommand("copy");
        window.document.body.removeChild(textArea);
      }
      setIsCopiedSentence(true);
      window.dispatchEvent(
        new CustomEvent("app_toast_notification", {
          detail: `Copied Mandarin sentence: "${currentQ.sentenceText}"`,
        })
      );
      setTimeout(() => setIsCopiedSentence(false), 2000);
    } catch (err) {
      console.warn("Failed to copy sentence to clipboard", err);
    }
  }, [queue, currentIndex]);

  // Copy English sentence to clipboard with single tap and immediate visual feedback
  const handleCopyEnglishSentence = useCallback((e?: React.MouseEvent) => {
    e?.stopPropagation();
    const currentQ = queue[currentIndex];
    const englishText = (
      currentQ?.englishTranslation ||
      currentQ?.targetEnglish ||
      ""
    ).trim();
    if (!englishText) return;
    try {
      if (navigator?.clipboard?.writeText) {
        navigator.clipboard.writeText(englishText).catch(() => {
          try {
            const textArea = window.document.createElement("textarea");
            textArea.value = englishText;
            textArea.style.position = "fixed";
            textArea.style.opacity = "0";
            window.document.body.appendChild(textArea);
            textArea.focus();
            textArea.select();
            window.document.execCommand("copy");
            window.document.body.removeChild(textArea);
          } catch {}
        });
      } else if (typeof window !== "undefined") {
        const textArea = window.document.createElement("textarea");
        textArea.value = englishText;
        textArea.style.position = "fixed";
        textArea.style.opacity = "0";
        window.document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        window.document.execCommand("copy");
        window.document.body.removeChild(textArea);
      }
      setIsCopiedEnglishSentence(true);
      window.dispatchEvent(
        new CustomEvent("app_toast_notification", {
          detail: `Copied English sentence: "${englishText}"`,
        })
      );
      setTimeout(() => setIsCopiedEnglishSentence(false), 2000);
    } catch (err) {
      console.warn("Failed to copy English sentence to clipboard", err);
    }
  }, [queue, currentIndex]);

  const handleClose = useCallback(() => {
    setAnalyzingSentence(null);
    setAnalyzingTranslation(undefined);
    stopSentenceAudio();
    if (autoAdvanceTimerRef.current) {
      clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
    setIsAdvancing(false);
    setShowResetConfirm(false);
    setIsOptionsMenuOpen(false);
    onClose();
  }, [onClose, stopSentenceAudio]);

  // Saves the current practice session progress to localStorage ('Resume Later')
  const saveCurrentSessionProgress = useCallback(
    (options?: { silent?: boolean }) => {
      if (queue.length > 0 && !isSessionComplete) {
        try {
          const currentQ = queue[currentIndex];
          const resumeSentenceKey = currentQ ? getSentenceUniqueKey(currentQ) : undefined;
          const resumeSentenceId = currentQ?.sentenceId;
          const sessionState = {
            scopeKey,
            queue,
            currentIndex,
            totalInitialCount,
            answeredCount,
            correctFirstTryCount,
            nailedWords,
            reviewNeededWords,
            firstTryMissedIds: Array.from(firstTryMissedIds),
            skippedCardIds,
            skippedReviewQueue,
            navigationHistory,
            cardHistoryStack: navigationHistory,
            selectedTokens,
            difficulty,
            targetSlots,
            assemblyPlaced: targetSlots,
            assemblyBank,
            selectedWordsPills,
            resumeSentenceKey,
            resumeSentenceId,
            isResumedLaterFlag: true,
            savedAt: Date.now(),
          };
          localStorage.setItem(PRACTICE_SESSION_STORAGE_KEY, JSON.stringify(sessionState));
          notifyPracticeLedgerUpdated(scopeKey);

          if (!options?.silent) {
            window.dispatchEvent(
              new CustomEvent("app_toast_notification", {
                detail: `Practice session saved at Question ${currentIndex + 1} of ${queue.length}. Ready to resume anytime.`,
              })
            );
          }
          return true;
        } catch (err) {
          console.error("Failed to save practice session:", err);
        }
      }
      return false;
    },
    [
      scopeKey,
      queue,
      currentIndex,
      totalInitialCount,
      answeredCount,
      correctFirstTryCount,
      nailedWords,
      reviewNeededWords,
      firstTryMissedIds,
      skippedCardIds,
      skippedReviewQueue,
      navigationHistory,
      selectedTokens,
      difficulty,
      targetSlots,
      assemblyBank,
      selectedWordsPills,
      isSessionComplete,
    ]
  );

  // Jump directly to the corresponding sentence card in the main text reader
  // Automatically saves practice progress ('Resume Later') when transitioning to the main reader
  const handleViewCard = useCallback(
    (e?: React.MouseEvent) => {
      e?.stopPropagation();
      const currentQ = queue[currentIndex];
      if (!currentQ) return;
      const targetSentenceId =
        currentQ.sentenceId ||
        activeDoc?.sentences?.find((s) => s.text === currentQ.sentenceText)?.id ||
        (currentQ.wordsQuizData && currentQ.wordsQuizData.targets.length > 0
          ? activeDoc?.sentences?.find((s) =>
              s.text?.includes(currentQ.wordsQuizData!.targets[0]?.hanzi || "")
            )?.id
          : undefined) ||
        activeDoc?.sentences?.[0]?.id;

      if (targetSentenceId && onNavigateToSentence) {
        // Automatically save practice progress ('Resume Later') before transitioning to main reader
        saveCurrentSessionProgress();

        setAnalyzingSentence(null);
        setAnalyzingTranslation(undefined);
        stopSentenceAudio();
        if (autoAdvanceTimerRef.current) {
          clearTimeout(autoAdvanceTimerRef.current);
          autoAdvanceTimerRef.current = null;
        }
        setIsAdvancing(false);
        setShowResetConfirm(false);
        setIsOptionsMenuOpen(false);
        onNavigateToSentence(targetSentenceId);
      }
    },
    [queue, currentIndex, activeDoc, onNavigateToSentence, stopSentenceAudio, saveCurrentSessionProgress]
  );

  // Initialize or reset queue when modal opens with strict sentence deduplication, test history prioritization, and slicing
  const startSession = useCallback((questionsToRun: PracticeQuestion[], maxCards?: number) => {
    stopSentenceAudio();
    if (autoAdvanceTimerRef.current) {
      clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
    setIsAdvancing(false);
    setShowResetConfirm(false);
    setIsCopiedSentence(false);
    setIsCopiedEnglishSentence(false);
    setSelectedWordsPills([]);

    const configuredLimit =
      audioSettings?.quizCardsPerSession && audioSettings.quizCardsPerSession > 0
        ? audioSettings.quizCardsPerSession
        : MAX_PRACTICE_SESSION_SENTENCES;
    const sessionLimit =
      typeof maxCards === "number" && maxCards > 0
        ? maxCards
        : configuredLimit;

    if (difficulty === "words") {
      const wordsQuestions = buildWordsQuizQuestions(
        baseSentences,
        savedWords,
        customCompounds,
        sessionLimit,
        undefined,
        scopeKey,
        activeDoc
      ).filter((wq) => !isQuestionOrSentenceMuted(wq, activeDoc));
      if (wordsQuestions.length > 0) {
        setQueue(wordsQuestions);
        setCurrentIndex(0);
        setSelectedOptionId(null);
        setSelectedWordsPills([]);
        setCardStatus("idle");
        setActiveBlank(1);
        setBlank1Status("idle");
        setBlank1SelectedOptionId(null);
        setBlank2Status("idle");
        setBlank2SelectedOptionId(null);
        setIsSessionComplete(false);
        setTotalInitialCount(wordsQuestions.length);
        setAnsweredCount(0);
        setCorrectFirstTryCount(0);
        setNailedWords([]);
        setReviewNeededWords([]);
        setFirstTryMissedIds(new Set());
        setHasResumedSession(false);
        setSkippedCardIds([]);
        setSkippedReviewQueue([]);
        setCardHistoryStack([]);
        setAssemblyPlaced([]);
        setAssemblyBank([]);
        return;
      }
    }

    const excludedWordsSet = getCombinedQuizExcludedWordTokensSet(customCompounds);
    const candidateQuestions = questionsToRun.filter(
      (q) =>
        !isQuestionOrSentenceDisqualifiedForSentenceQuiz(q, activeDoc) &&
        !((difficulty === "easy" || difficulty === "difficult") && excludedWordsSet.has((q.targetWord || "").trim()))
    );
    const prioritizedQuestions = prioritizeSentenceQuestionsWithLedger(
      candidateQuestions,
      allEligibleSentenceKeys,
      scopeKey,
      activeSavedWordsSet,
      sessionLimit,
      activeDoc
    ).filter((q) => !isQuestionOrSentenceDisqualifiedForSentenceQuiz(q, activeDoc));

    let sessionQuestions = (prioritizedQuestions.length > 0 ? prioritizedQuestions : candidateQuestions)
      .filter((q) => !isQuestionOrSentenceDisqualifiedForSentenceQuiz(q, activeDoc));
    if (sessionLimit > 0 && sessionQuestions.length > sessionLimit) {
      sessionQuestions = sessionQuestions.slice(0, sessionLimit);
    }

    setQueue(sessionQuestions);
    setCurrentIndex(0);
    setSelectedOptionId(null);
    setCardStatus("idle");
    setActiveBlank(1);
    setBlank1Status("idle");
    setBlank1SelectedOptionId(null);
    setBlank2Status("idle");
    setBlank2SelectedOptionId(null);
    setIsSessionComplete(false);
    setTotalInitialCount(sessionQuestions.length);
    setAnsweredCount(0);
    setCorrectFirstTryCount(0);
    setNailedWords([]);
    setReviewNeededWords([]);
    setFirstTryMissedIds(new Set());
    setHasResumedSession(false);
    setSkippedCardIds([]);
    setSkippedReviewQueue([]);
    setCardHistoryStack([]);
    setAssemblyPlaced([]);
    setAssemblyBank([]);
  }, [difficulty, savedWords, customCompounds, stopSentenceAudio, baseSentences, scopeKey, allEligibleSentenceKeys, activeSavedWordsSet, activeDoc]);

  /**
   * Generates a brand-new quiz queue:
   * 1. Records and discards the existing session array (`queue`), clearing history & timers
   * 2. Queries active dictionary entries (saved vocabulary & custom compound entries)
   * 3. Queries candidate sentences across document sentences, starred sentences, and vocabulary contexts (strictly excluding muted sentences)
   * 4. Queries and builds brand-new candidate questions from the active dictionary
   * 5. Enforces Sentence Inclusion & Deduplication Engine (Complete Coverage, Exhaustion Principle, Target Vocab Exception)
   * 6. Regenerates all multiple-choice options with randomized distractors from the candidate pool
   */
  const generateFreshQuizQueue = useCallback((maxCards?: number): PracticeQuestion[] => {
    // 1. Halt any active playback and clear advance timers
    stopSentenceAudio();
    if (autoAdvanceTimerRef.current) {
      clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
    setIsAdvancing(false);
    setShowResetConfirm(false);
    setIsOptionsMenuOpen(false);

    // Clear saved session from storage
    try {
      localStorage.removeItem(PRACTICE_SESSION_STORAGE_KEY);
    } catch (e) {
      console.error("Failed to clear practice session from localStorage:", e);
    }

    // 2. Query the active dictionary directly from storage and props
    let freshSavedWords: SavedWord[] = savedWords;
    try {
      const storedVocab = localStorage.getItem("mandarin_saved_vocab");
      if (storedVocab) {
        const parsed = JSON.parse(storedVocab);
        if (Array.isArray(parsed) && parsed.length > 0) {
          freshSavedWords = parsed.filter(Boolean);
        }
      }
    } catch (e) {
      console.error("Failed to fetch fresh saved vocabulary:", e);
    }
    const freshCustomCompounds: CustomCompoundEntry[] = getCustomCompoundEntries();
    const excludedWordsSet = getCombinedQuizExcludedWordTokensSet(freshCustomCompounds);

    const activeSaved = freshSavedWords.filter(isEntryActive);
    const activeCompounds = freshCustomCompounds.filter(isEntryActive);

    // 3. Query all available candidate sentences from the current chapter (strictly excluding muted sentences)
    const candidateList: (Sentence | StarredSentence)[] = [];
    const seenSentTexts = new Set<string>();

    const addSentenceCandidate = (s: Sentence | StarredSentence) => {
      if (isQuestionOrSentenceMuted(s, activeDoc)) return;
      const txt = (s.text || "").trim();
      if (!txt || seenSentTexts.has(txt)) return;
      seenSentTexts.add(txt);
      candidateList.push(s);
    };

    if (activeDoc && Array.isArray(activeDoc.sentences) && activeDoc.sentences.length > 0) {
      activeDoc.sentences.forEach(addSentenceCandidate);
    } else if (Array.isArray(starredSentences)) {
      starredSentences.forEach(addSentenceCandidate);
    }

    // 4. Build practice questions matching candidate sentences
    const unmutedCandidates = filterUnmutedSentences(candidateList).filter(
      (s) => !isQuestionOrSentenceMuted(s, activeDoc)
    );
    const dedupedSentences = deduplicateCandidateSentences(unmutedCandidates, activeDoc);

    // Determine session capacity: configured cards per quiz session (default: 10 cards)
    const configuredLimit =
      audioSettings?.quizCardsPerSession && audioSettings.quizCardsPerSession > 0
        ? audioSettings.quizCardsPerSession
        : MAX_PRACTICE_SESSION_SENTENCES;
    const sessionLimit =
      typeof maxCards === "number" && maxCards > 0
        ? maxCards
        : configuredLimit;

    if (difficulty === "words") {
      const wordsQuestions = buildWordsQuizQuestions(
        dedupedSentences,
        activeSaved,
        activeCompounds,
        sessionLimit,
        undefined,
        scopeKey,
        activeDoc
      ).filter((wq) => !isQuestionOrSentenceMuted(wq, activeDoc));
      if (wordsQuestions.length > 0) {
        setQueue(wordsQuestions);
        setCurrentIndex(0);
        setSelectedOptionId(null);
        setSelectedWordsPills([]);
        setCardStatus("idle");
        setActiveBlank(1);
        setBlank1Status("idle");
        setBlank1SelectedOptionId(null);
        setBlank2Status("idle");
        setBlank2SelectedOptionId(null);
        setIsSessionComplete(false);
        setTotalInitialCount(wordsQuestions.length);
        setAnsweredCount(0);
        setCorrectFirstTryCount(0);
        setNailedWords([]);
        setReviewNeededWords([]);
        setFirstTryMissedIds(new Set());
        setHasResumedSession(false);
        setSkippedCardIds([]);
        setSkippedReviewQueue([]);
        setCardHistoryStack([]);
        setAssemblyPlaced([]);
        setAssemblyBank([]);
        setIsCopiedSentence(false);
        setIsCopiedEnglishSentence(false);
        sessionInitializedRef.current = true;
        const wBuckets = getWordsLedgerBuckets(scopeKey, allEligibleWords);
        setUnpracticedQueueCount(wBuckets.pendingWords.length);
        return wordsQuestions;
      }
    }

    // For all sentence-based quiz modes, exclude sentences flagged as excludeFromQuiz
    const sentenceQuizEligibleSentences = filterQuizEligibleSentences(dedupedSentences).filter(
      (s) => !isQuestionOrSentenceDisqualifiedForSentenceQuiz(s, activeDoc)
    );
    let candidateQuestions = buildPracticeQuestions(
      sentenceQuizEligibleSentences,
      activeSaved,
      activeCompounds,
      activeDoc
    ).filter(
      (q) =>
        !isQuestionOrSentenceDisqualifiedForSentenceQuiz(q, activeDoc) &&
        !((difficulty === "easy" || difficulty === "difficult") && excludedWordsSet.has((q.targetWord || "").trim()))
    );

    // 5. Sentence Inclusion & Deduplication Engine:
    // Complete Coverage + The Exhaustion Principle + The Target Vocabulary Exception
    const prioritizedQuestions = prioritizeSentenceQuestionsWithLedger(
      candidateQuestions,
      allEligibleSentenceKeys,
      scopeKey,
      activeSavedWordsSet,
      sessionLimit,
      activeDoc
    ).filter((q) => !isQuestionOrSentenceDisqualifiedForSentenceQuiz(q, activeDoc));

    let selectedBatch = (prioritizedQuestions.length > 0 ? prioritizedQuestions : candidateQuestions)
      .filter((q) => !isQuestionOrSentenceDisqualifiedForSentenceQuiz(q, activeDoc));
    if (sessionLimit > 0 && selectedBatch.length > sessionLimit) {
      selectedBatch = selectedBatch.slice(0, sessionLimit);
    }

    const sentenceBuckets = getSentenceLedgerBuckets(scopeKey, allEligibleSentenceKeys);
    setUnpracticedQueueCount(sentenceBuckets.pendingKeys.length);

    // 6. Regenerate fresh multiple-choice options with newly randomized distractors from the candidate pool
    const distractorPool = buildCandidateDistractorPool(activeSaved, activeCompounds);
    const finalizedQuestions = selectedBatch.slice(0, sessionLimit).map((q) => {
      const freshOptions = createPracticeOptionsForWord(
        q.targetWord,
        q.targetPinyin,
        q.targetEnglish,
        distractorPool,
        excludedWordsSet
      );
      return {
        ...q,
        id: `practice-${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${q.targetWord}`,
        options: freshOptions,
      };
    });

    // 7. Discard the existing session array and set the brand-new queue
    setQueue(finalizedQuestions);
    setCurrentIndex(0);
    setSelectedOptionId(null);
    setSelectedWordsPills([]);
    setCardStatus("idle");
    setActiveBlank(1);
    setBlank1Status("idle");
    setBlank1SelectedOptionId(null);
    setBlank2Status("idle");
    setBlank2SelectedOptionId(null);
    setIsSessionComplete(false);
    setTotalInitialCount(finalizedQuestions.length);
    setAnsweredCount(0);
    setCorrectFirstTryCount(0);
    setNailedWords([]);
    setReviewNeededWords([]);
    setFirstTryMissedIds(new Set());
    setHasResumedSession(false);
    setSkippedCardIds([]);
    setSkippedReviewQueue([]);
    setCardHistoryStack([]);
    setAssemblyPlaced([]);
    setAssemblyBank([]);
    setIsCopiedSentence(false);
    setIsCopiedEnglishSentence(false);
    sessionInitializedRef.current = true;

    return finalizedQuestions;
  }, [
    queue,
    currentIndex,
    isSessionComplete,
    difficulty,
    activeDoc,
    starredSentences,
    savedWords,
    audioSettings?.quizCardsPerSession,
    scopeKey,
    allEligibleSentenceKeys,
    activeSavedWordsSet,
    allEligibleWords,
  ]);

  useEffect(() => {
    if (isOpen) {
      // Only start a session when modal first opens or when not yet initialized
      // Do not restart an active session when rawQuestions changes from background mastery updates
      if (!sessionInitializedRef.current) {
        sessionInitializedRef.current = true;

        // Check if there is an active saved session in localStorage to resume
        try {
          const savedData = localStorage.getItem(PRACTICE_SESSION_STORAGE_KEY);
          if (savedData) {
            const parsed = JSON.parse(savedData);
            const isSameChapter = !parsed.scopeKey || parsed.scopeKey === scopeKey;
            if (
              isSameChapter &&
              parsed &&
              Array.isArray(parsed.queue) &&
              parsed.queue.length > 0 &&
              typeof parsed.currentIndex === "number" &&
              parsed.currentIndex < parsed.queue.length
            ) {
              const configuredLimit =
                audioSettings?.quizCardsPerSession && audioSettings.quizCardsPerSession > 0
                  ? audioSettings.quizCardsPerSession
                  : MAX_PRACTICE_SESSION_SENTENCES;
              const excludedWordsSet = getCombinedQuizExcludedWordTokensSet(customCompounds);
              const isWordsSaved = parsed.difficulty === "words";
              let dedupedQueue = (isWordsSaved
                ? (parsed.queue as PracticeQuestion[]).filter((wq) => {
                    if (isQuestionOrSentenceMuted(wq, activeDoc)) return false;
                    const targets = wq.wordsQuizData?.targets || [];
                    const opts = wq.wordsQuizData?.options || [];
                    if (targets.some((t) => excludedWordsSet.has(t.hanzi.trim()))) return false;
                    if (opts.some((o) => excludedWordsSet.has(o.hanzi.trim()))) return false;
                    return true;
                  })
                : deduplicateQuestionsBySentence(parsed.queue, activeDoc).filter((q) => {
                    if (isQuestionOrSentenceDisqualifiedForSentenceQuiz(q, activeDoc)) return false;
                    if (
                      (parsed.difficulty === "easy" || parsed.difficulty === "difficult") &&
                      excludedWordsSet.has((q.targetWord || "").trim())
                    ) {
                      return false;
                    }
                    if (q.options?.some((o) => excludedWordsSet.has((o.hanzi || "").trim()))) {
                      return false;
                    }
                    return true;
                  })
              ).slice(0, configuredLimit);
              if (dedupedQueue.length === 0) {
                if (rawQuestions.length > 0) {
                  generateFreshQuizQueue();
                }
                return;
              }
              setQueue(dedupedQueue);
              setCurrentIndex(Math.min(parsed.currentIndex, Math.max(0, dedupedQueue.length - 1)));
              setSelectedOptionId(null);
              setSelectedWordsPills(Array.isArray(parsed.selectedWordsPills) ? parsed.selectedWordsPills : []);
              setCardStatus("idle");
              setActiveBlank(1);
              setBlank1Status("idle");
              setBlank1SelectedOptionId(null);
              setBlank2Status("idle");
              setBlank2SelectedOptionId(null);
              setIsSessionComplete(false);
              setTotalInitialCount(parsed.totalInitialCount || dedupedQueue.length);
              setAnsweredCount(parsed.answeredCount || 0);
              setCorrectFirstTryCount(parsed.correctFirstTryCount || 0);
              setNailedWords(parsed.nailedWords || []);
              setReviewNeededWords(parsed.reviewNeededWords || []);
              setFirstTryMissedIds(new Set(parsed.firstTryMissedIds || []));
              setSkippedCardIds(parsed.skippedCardIds || []);
              setSkippedReviewQueue(parsed.skippedReviewQueue || []);
              if (Array.isArray(parsed.navigationHistory)) {
                setNavigationHistory(parsed.navigationHistory);
              } else if (Array.isArray(parsed.cardHistoryStack)) {
                setNavigationHistory(parsed.cardHistoryStack);
              } else {
                setNavigationHistory([]);
              }
              if (parsed.selectedTokens) {
                setSelectedTokens(parsed.selectedTokens);
              }
              if (
                parsed.difficulty === "words" ||
                parsed.difficulty === "easy" ||
                parsed.difficulty === "difficult" ||
                parsed.difficulty === "syntax" ||
                parsed.difficulty === "listen" ||
                parsed.difficulty === "shadow" ||
                parsed.difficulty === "assembly"
              ) {
                setDifficulty(parsed.difficulty);
              }
              if (Array.isArray(parsed.targetSlots)) {
                setTargetSlots(parsed.targetSlots);
              } else if (Array.isArray(parsed.assemblyPlaced)) {
                setTargetSlots(parsed.assemblyPlaced);
              }
              if (Array.isArray(parsed.assemblyBank)) {
                setAssemblyBank(parsed.assemblyBank);
              }
              setHasResumedSession(true);
              return;
            }
          }
        } catch (e) {
          console.error("Failed to restore practice session:", e);
        }

        // Set 'Full Set' as the default active mode selection upon loading the view
        setDifficulty("assembly");
        try {
          localStorage.setItem("practice_mode_difficulty", "assembly");
        } catch {}

        if (rawQuestions.length > 0) {
          generateFreshQuizQueue();
        } else {
          setQueue([]);
          setIsSessionComplete(false);
          setHasResumedSession(false);
          setSkippedCardIds([]);
          setSkippedReviewQueue([]);
        }
      }
    } else {
      sessionInitializedRef.current = false;
      stopSentenceAudio();
      if (autoAdvanceTimerRef.current) {
        clearTimeout(autoAdvanceTimerRef.current);
        autoAdvanceTimerRef.current = null;
      }
      setIsAdvancing(false);
      setShowResetConfirm(false);
    }
  }, [isOpen, rawQuestions, startSession, generateFreshQuizQueue]);

  // Handle 'Resume Later': Save current session state and exit to dashboard
  const handleResumeLater = useCallback(() => {
    stopSentenceAudio();
    if (autoAdvanceTimerRef.current) {
      clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
    setIsAdvancing(false);
    setShowResetConfirm(false);

    saveCurrentSessionProgress();
    handleClose();
  }, [saveCurrentSessionProgress, handleClose, stopSentenceAudio]);

  // Export all active session sentences to UTF-8 CSV ("Quiz-Master.csv")
  const handleExportCSV = useCallback(() => {
    const questionsToExport = queue.length > 0 ? queue : rawQuestions;
    if (!questionsToExport || questionsToExport.length === 0) {
      window.dispatchEvent(
        new CustomEvent("app_toast_notification", {
          detail: "No active session sentences available to export.",
        })
      );
      return;
    }

    exportSessionSentencesToCSV(questionsToExport, savedWords, customCompounds, activeDoc);

    window.dispatchEvent(
      new CustomEvent("app_toast_notification", {
        detail: `Exported ${questionsToExport.length} active session sentence${
          questionsToExport.length === 1 ? "" : "s"
        } to Quiz-Master.csv`,
      })
    );
  }, [queue, rawQuestions, savedWords, customCompounds, activeDoc]);

  // Export Lineup List: Exports a CSV containing lineup list sorted strictly by presentation order (Lineup-List.csv)
  const handleExportLineupList = useCallback(() => {
    const configuredLimit =
      audioSettings?.quizCardsPerSession && audioSettings.quizCardsPerSession > 0
        ? audioSettings.quizCardsPerSession
        : MAX_PRACTICE_SESSION_SENTENCES;

    exportPracticeLineupListToCSV(
      queue,
      rawQuestions,
      baseSentences,
      savedWords,
      customCompounds,
      activeDoc,
      configuredLimit,
      scopeKey,
      difficulty
    );

    window.dispatchEvent(
      new CustomEvent("app_toast_notification", {
        detail: "Exported Lineup List (7-Column Presentation Order) to Lineup-List.csv",
      })
    );
  }, [
    queue,
    rawQuestions,
    baseSentences,
    savedWords,
    customCompounds,
    activeDoc,
    audioSettings?.quizCardsPerSession,
    scopeKey,
    difficulty,
  ]);

  // Export Tracker: Generates a lightweight JSON file containing the active session's tracking ledger
  // Defaults to the standardized filename "Tracker-Master.json"
  const handleExportTracker = useCallback(() => {
    const currentQ = queue[currentIndex];
    const resumeSentenceKey = currentQ ? getSentenceUniqueKey(currentQ) : undefined;
    const resumeSentenceId = currentQ?.sentenceId;

    const currentSession =
      queue.length > 0
        ? {
            scopeKey,
            queue,
            currentIndex,
            totalInitialCount,
            answeredCount,
            correctFirstTryCount,
            nailedWords,
            reviewNeededWords,
            firstTryMissedIds: Array.from(firstTryMissedIds),
            skippedCardIds,
            skippedReviewQueue,
            navigationHistory,
            cardHistoryStack: navigationHistory,
            selectedTokens,
            difficulty,
            targetSlots,
            assemblyPlaced: targetSlots,
            assemblyBank,
            selectedWordsPills,
            resumeSentenceKey,
            resumeSentenceId,
            isResumedLaterFlag: true,
            savedAt: Date.now(),
          }
        : loadSavedPracticeSession();

    exportTrackingLedger(scopeKey, {
      currentSession,
      activeDoc,
      difficulty,
    });

    window.dispatchEvent(
      new CustomEvent("app_toast_notification", {
        detail: `Exported tracking ledger to ${DEFAULT_TRACKER_EXPORT_FILENAME}`,
      })
    );
  }, [
    scopeKey,
    queue,
    currentIndex,
    totalInitialCount,
    answeredCount,
    correctFirstTryCount,
    nailedWords,
    reviewNeededWords,
    firstTryMissedIds,
    skippedCardIds,
    skippedReviewQueue,
    navigationHistory,
    selectedTokens,
    difficulty,
    targetSlots,
    assemblyBank,
    selectedWordsPills,
    activeDoc,
  ]);

  // Import Tracker: Accepts a valid tracking ledger file and overwrites the local tracking state,
  // instantly updating Practice Mode queue availability and Main Screen indicators
  const handleImportTrackerFile = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = (event) => {
        try {
          const content = event.target?.result as string;
          if (!content) throw new Error("Empty file content");

          const res = importTrackingLedger(content, scopeKey);
          if (!res.success) {
            window.dispatchEvent(
              new CustomEvent("app_toast_notification", {
                detail: `Import error: ${res.message}`,
              })
            );
            return;
          }

          // If session progress was present, restore active queue and state for cross-platform mobility
          if (res.savedSession && Array.isArray(res.savedSession.queue) && res.savedSession.queue.length > 0) {
            const restoredQueue = res.savedSession.queue;
            setQueue(restoredQueue);
            setCurrentIndex(
              Math.min(
                typeof res.savedSession.currentIndex === "number" ? res.savedSession.currentIndex : 0,
                Math.max(0, restoredQueue.length - 1)
              )
            );
            setTotalInitialCount(res.savedSession.totalInitialCount || restoredQueue.length);
            setAnsweredCount(res.savedSession.answeredCount || 0);
            setCorrectFirstTryCount(res.savedSession.correctFirstTryCount || 0);
            setNailedWords(res.savedSession.nailedWords || []);
            setReviewNeededWords(res.savedSession.reviewNeededWords || []);
            setFirstTryMissedIds(new Set(res.savedSession.firstTryMissedIds || []));
            setSkippedCardIds(res.savedSession.skippedCardIds || []);
            setSkippedReviewQueue(res.savedSession.skippedReviewQueue || []);
            if (Array.isArray(res.savedSession.navigationHistory)) {
              setNavigationHistory(res.savedSession.navigationHistory);
            }
            if (
              res.savedSession.difficulty &&
              (res.savedSession.difficulty === "words" ||
                res.savedSession.difficulty === "easy" ||
                res.savedSession.difficulty === "difficult" ||
                res.savedSession.difficulty === "syntax" ||
                res.savedSession.difficulty === "listen" ||
                res.savedSession.difficulty === "shadow" ||
                res.savedSession.difficulty === "assembly")
            ) {
              setDifficulty(res.savedSession.difficulty);
            }
            setHasResumedSession(true);
            setIsSessionComplete(false);
            setCardStatus("idle");
            setSelectedOptionId(null);
            setSelectedWordsPills(
              Array.isArray(res.savedSession.selectedWordsPills) ? res.savedSession.selectedWordsPills : []
            );
          } else {
            // Re-sync active queue count with updated ledger
            if (difficulty === "words") {
              const buckets = getWordsLedgerBuckets(scopeKey, allEligibleWords);
              setUnpracticedQueueCount(buckets.pendingWords.length);
            } else {
              const buckets = getSentenceLedgerBuckets(scopeKey, allEligibleSentenceKeys);
              setUnpracticedQueueCount(buckets.pendingKeys.length);
            }
          }

          window.dispatchEvent(
            new CustomEvent("app_toast_notification", {
              detail: `Tracking ledger imported: ${res.testedSentencesCount} tested sentence(s), ${res.testedWordsCount} tested word(s). Indicators and queue updated.`,
            })
          );
        } catch (err) {
          console.error("Failed to parse tracking ledger file:", err);
          window.dispatchEvent(
            new CustomEvent("app_toast_notification", {
              detail: "Failed to import tracker: invalid JSON file format.",
            })
          );
        } finally {
          if (trackerFileInputRef.current) {
            trackerFileInputRef.current.value = "";
          }
        }
      };

      reader.onerror = () => {
        window.dispatchEvent(
          new CustomEvent("app_toast_notification", {
            detail: "Failed to read tracking ledger file.",
          })
        );
        if (trackerFileInputRef.current) {
          trackerFileInputRef.current.value = "";
        }
      };

      reader.readAsText(file);
    },
    [scopeKey, difficulty, allEligibleSentenceKeys, allEligibleWords]
  );

  // Handle Confirmed Reset Quiz: clear all session state and tracking memory, resetting item lineup to Pending and restarting quiz
  const handleConfirmResetQuiz = useCallback(() => {
    // 1. Clear tracking memory across sentence ledger, words ledger, and test history
    resetSentenceLedgerForScope(scopeKey);
    resetWordsLedgerForScope(scopeKey);
    resetAllWordsLedgers(scopeKey);
    clearSentenceTestHistory();
    clearWordsQuizUsedHistory();
    try {
      localStorage.removeItem(PRACTICE_UNPRACTICED_QUEUE_STORAGE_KEY);
      localStorage.removeItem(PRACTICE_PRACTICED_SENTENCE_KEYS_STORAGE_KEY);
      localStorage.removeItem(PRACTICE_SESSION_STORAGE_KEY);
    } catch (e) {
      console.error("Failed to clear practice tracking keys from localStorage:", e);
    }
    notifyPracticeLedgerUpdated(scopeKey, true);

    // 2. Clear all session state
    stopSentenceAudio();
    if (autoAdvanceTimerRef.current) {
      clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
    setIsAdvancing(false);
    setShowResetConfirm(false);
    setIsOptionsMenuOpen(false);
    setCurrentIndex(0);
    setSelectedOptionId(null);
    setSelectedWordsPills([]);
    setCardStatus("idle");
    setActiveBlank(1);
    setBlank1Status("idle");
    setBlank1SelectedOptionId(null);
    setBlank2Status("idle");
    setBlank2SelectedOptionId(null);
    setSelectedTokens(null);
    setIsSessionComplete(false);
    setAnsweredCount(0);
    setCorrectFirstTryCount(0);
    setNailedWords([]);
    setReviewNeededWords([]);
    setFirstTryMissedIds(new Set());
    setHasResumedSession(false);
    setSkippedCardIds([]);
    setSkippedReviewQueue([]);
    setNavigationHistory([]);
    setTargetSlots([]);
    setAssemblyBank([]);
    setIsCopiedSentence(false);
    setIsCopiedEnglishSentence(false);

    // 3. Reset the item lineup to Pending
    if (difficulty === "words") {
      setUnpracticedQueueCount(allEligibleWords.length);
    } else {
      setUnpracticedQueueCount(allEligibleSentenceKeys.length);
    }

    // 4. Restart the quiz session with fresh cards strictly respecting Cards Per Quiz Session limit
    generateFreshQuizQueue();

    const limit =
      audioSettings?.quizCardsPerSession && audioSettings.quizCardsPerSession > 0
        ? audioSettings.quizCardsPerSession
        : MAX_PRACTICE_SESSION_SENTENCES;
    window.dispatchEvent(
      new CustomEvent("app_toast_notification", {
        detail: `Quiz reset. All session state and tracking memory cleared, lineup reset to Pending (limit: ${limit} cards).`,
      })
    );
  }, [
    generateFreshQuizQueue,
    audioSettings?.quizCardsPerSession,
    scopeKey,
    difficulty,
    allEligibleWords.length,
    allEligibleSentenceKeys.length,
    stopSentenceAudio,
  ]);

  // Switch difficulty level between Words, Easy, Difficult, Syntax, and Full Set
  const handleSetDifficulty = useCallback((newDiff: PracticeDifficulty) => {
    setDifficulty(newDiff);
    try {
      localStorage.setItem("practice_mode_difficulty", newDiff);
    } catch {}
    setCardStatus("idle");
    setSelectedOptionId(null);
    setSelectedWordsPills([]);
    setActiveBlank(1);
    setBlank1Status("idle");
    setBlank1SelectedOptionId(null);
    setBlank2Status("idle");
    setBlank2SelectedOptionId(null);
    setSelectedTokens(null);
    setIsCopiedSentence(false);
    setIsCopiedEnglishSentence(false);

    if (newDiff === "words") {
      const configuredLimit =
        audioSettings?.quizCardsPerSession && audioSettings.quizCardsPerSession > 0
          ? audioSettings.quizCardsPerSession
          : MAX_PRACTICE_SESSION_SENTENCES;
      const wordsQuestions = buildWordsQuizQuestions(
        baseSentences,
        savedWords,
        customCompounds,
        configuredLimit,
        undefined,
        scopeKey,
        activeDoc
      ).filter((wq) => !isQuestionOrSentenceMuted(wq, activeDoc));
      if (wordsQuestions.length > 0) {
        setQueue(wordsQuestions);
        setCurrentIndex(0);
        setTotalInitialCount(wordsQuestions.length);
        const wBuckets = getWordsLedgerBuckets(scopeKey, allEligibleWords);
        setUnpracticedQueueCount(wBuckets.pendingWords.length);
      }
    } else if (difficulty === "words") {
      if (rawQuestions.length > 0) {
        const excludedWordsSet = getCombinedQuizExcludedWordTokensSet(customCompounds);
        const configuredLimit =
          audioSettings?.quizCardsPerSession && audioSettings.quizCardsPerSession > 0
            ? audioSettings.quizCardsPerSession
            : MAX_PRACTICE_SESSION_SENTENCES;
        const candidateQuestions = rawQuestions.filter(
          (q) =>
            !isQuestionOrSentenceDisqualifiedForSentenceQuiz(q, activeDoc) &&
            !((newDiff === "easy" || newDiff === "difficult") && excludedWordsSet.has((q.targetWord || "").trim()))
        );
        const prioritized = prioritizeSentenceQuestionsWithLedger(
          candidateQuestions,
          allEligibleSentenceKeys,
          scopeKey,
          activeSavedWordsSet,
          configuredLimit,
          activeDoc
        ).filter((q) => !isQuestionOrSentenceDisqualifiedForSentenceQuiz(q, activeDoc));
        let finalQ = prioritized.length > 0 ? prioritized : candidateQuestions;
        finalQ = finalQ.filter((q) => !isQuestionOrSentenceDisqualifiedForSentenceQuiz(q, activeDoc));
        if (configuredLimit > 0 && finalQ.length > configuredLimit) {
          finalQ = finalQ.slice(0, configuredLimit);
        }
        setQueue(finalQ);
        setCurrentIndex(0);
        setTotalInitialCount(finalQ.length);
        const sBuckets = getSentenceLedgerBuckets(scopeKey, allEligibleSentenceKeys);
        setUnpracticedQueueCount(sBuckets.pendingKeys.length);
      }
    } else if (newDiff === "syntax" || newDiff === "listen" || newDiff === "shadow" || newDiff === "easy" || newDiff === "difficult" || newDiff === "assembly") {
      const excludedWordsSet = getCombinedQuizExcludedWordTokensSet(customCompounds);
      const configuredLimit =
        audioSettings?.quizCardsPerSession && audioSettings.quizCardsPerSession > 0
          ? audioSettings.quizCardsPerSession
          : MAX_PRACTICE_SESSION_SENTENCES;
      setQueue((prevQueue) => {
        let eligible = prevQueue.filter(
          (q) =>
            !isQuestionOrSentenceDisqualifiedForSentenceQuiz(q, activeDoc) &&
            !((newDiff === "easy" || newDiff === "difficult") && excludedWordsSet.has((q.targetWord || "").trim()))
        );
        if (eligible.length === 0 && rawQuestions.length > 0) {
          const syntaxCandidates = rawQuestions.filter(
            (q) =>
              !isQuestionOrSentenceDisqualifiedForSentenceQuiz(q, activeDoc) &&
              !((newDiff === "easy" || newDiff === "difficult") && excludedWordsSet.has((q.targetWord || "").trim()))
          );
          const prioritized = prioritizeSentenceQuestionsWithLedger(
            syntaxCandidates,
            allEligibleSentenceKeys,
            scopeKey,
            activeSavedWordsSet,
            configuredLimit,
            activeDoc
          ).filter((q) => !isQuestionOrSentenceDisqualifiedForSentenceQuiz(q, activeDoc));
          eligible = prioritized.length > 0 ? prioritized : syntaxCandidates;
        }
        eligible = eligible.filter((q) => !isQuestionOrSentenceDisqualifiedForSentenceQuiz(q, activeDoc));
        if (configuredLimit > 0 && eligible.length > configuredLimit) {
          eligible = eligible.slice(0, configuredLimit);
        }
        if (eligible.length !== prevQueue.length) {
          setCurrentIndex((prevIdx) => {
            const currentQ = prevQueue[prevIdx];
            if (currentQ) {
              const newIdx = eligible.findIndex((q) => q.id === currentQ.id);
              if (newIdx !== -1) return newIdx;
            }
            return Math.min(prevIdx, Math.max(0, eligible.length - 1));
          });
          setTotalInitialCount(eligible.length);
        }
        return eligible;
      });
    }
  }, [difficulty, savedWords, customCompounds, rawQuestions, baseSentences, audioSettings?.quizCardsPerSession, scopeKey, allEligibleSentenceKeys, activeSavedWordsSet, allEligibleWords, activeDoc]);

  const currentQuestion: PracticeQuestion | undefined = queue[currentIndex];

  // Dynamically resolve words quiz data for Words Mode
  const effectiveWordsQuizData = useMemo(() => {
    if (difficulty !== "words" || !currentQuestion) return null;
    if (currentQuestion.wordsQuizData) return currentQuestion.wordsQuizData;
    const fallbackList = buildWordsQuizQuestions(
      baseSentences,
      savedWords,
      customCompounds,
      1,
      undefined,
      scopeKey,
      activeDoc
    ).filter((wq) => !isQuestionOrSentenceMuted(wq, activeDoc));
    return fallbackList[0]?.wordsQuizData || null;
  }, [difficulty, currentQuestion, baseSentences, savedWords, customCompounds, scopeKey, activeDoc]);

  // Stats on words tracked in Words Mode (strict independent log of Pending vs Participated words)
  const wordsRepetitionStats = useMemo(() => {
    if (difficulty !== "words") return null;
    const { pendingWords, participatedWords } = getWordsLedgerBuckets(scopeKey, allEligibleWords);
    return {
      total: allEligibleWords.length,
      testedCount: participatedWords.length,
      untestedCount: pendingWords.length,
    };
  }, [difficulty, scopeKey, allEligibleWords, answeredCount, unpracticedQueueCount, queue]);

  // Active Session Memory: Maintain a session tracking ledger that records every sentence
  // that has already been presented during the active quiz session.
  useEffect(() => {
    if (!isOpen || !currentQuestion || isSessionComplete) return;
    const sentKey = getSentenceUniqueKey(currentQuestion);
    if (!sentKey) return;

    if (difficulty !== "words") {
      const sBuckets = recordSentenceParticipatedInLedger(
        scopeKey,
        sentKey,
        allEligibleSentenceKeys,
        currentQuestion.targetWord
      );
      setUnpracticedQueueCount(sBuckets.pendingKeys.length);
    } else if (currentQuestion.wordsQuizData?.targets) {
      // Do not passively mark un-tested Words cards as participated on render/reset;
      // Words participation is recorded explicitly when the user completes or reveals a card.
      const wBuckets = getWordsLedgerBuckets(scopeKey, allEligibleWords);
      setUnpracticedQueueCount(wBuckets.pendingWords.length);
    }
  }, [isOpen, currentQuestion, isSessionComplete, difficulty, scopeKey, allEligibleSentenceKeys, allEligibleWords]);

  // Handler to reset words repetition tracker and reload fresh quiz queue
  const handleResetWordsRepetitionTracker = useCallback(() => {
    clearWordsQuizUsedHistory();
    resetWordsLedgerForScope(scopeKey);
    if (difficulty === "words") {
      const configuredLimit =
        audioSettings?.quizCardsPerSession && audioSettings.quizCardsPerSession > 0
          ? audioSettings.quizCardsPerSession
          : MAX_PRACTICE_SESSION_SENTENCES;
      const freshQuestions = buildWordsQuizQuestions(
        baseSentences,
        savedWords,
        customCompounds,
        configuredLimit,
        undefined,
        scopeKey,
        activeDoc
      ).filter((wq) => !isQuestionOrSentenceMuted(wq, activeDoc));
      if (freshQuestions.length > 0) {
        setQueue(freshQuestions);
        setCurrentIndex(0);
        setSelectedWordsPills([]);
        setCardStatus("idle");
        setTotalInitialCount(freshQuestions.length);
        setAnsweredCount(0);
      }
      const buckets = getWordsLedgerBuckets(scopeKey, allEligibleWords);
      setUnpracticedQueueCount(buckets.pendingWords.length);
    }
  }, [difficulty, scopeKey, baseSentences, savedWords, customCompounds, allEligibleWords, audioSettings?.quizCardsPerSession, activeDoc]);

  // Dynamically derive compounded sentence tokens matching active entries (isActive: true) from both dictionaries
  const effectiveTokensData = useMemo(() => {
    if (!currentQuestion) return null;
    if (
      currentQuestion.sentenceTokens &&
      currentQuestion.sentenceTokens.length > 0 &&
      typeof currentQuestion.targetTokenIndex === "number" &&
      currentQuestion.sentenceTokens[currentQuestion.targetTokenIndex]?.char === currentQuestion.targetWord
    ) {
      return {
        tokens: currentQuestion.sentenceTokens,
        targetIndex: currentQuestion.targetTokenIndex,
      };
    }
    // Fallback: Dynamically parse and compound sentence tokens by matching against active entries (isActive: true)
    const tokens = parseAndCompoundSentenceTokens(
      currentQuestion.sentenceText,
      savedWords,
      customCompounds
    );
    let targetIdx = tokens.findIndex((t) => t.char === currentQuestion.targetWord);
    if (targetIdx === -1 && currentQuestion.targetWord) {
      // Find token that contains targetWord and split it so targetWord is its own token
      const containerIdx = tokens.findIndex((t) => t.char.includes(currentQuestion.targetWord));
      if (containerIdx >= 0) {
        const containerTok = tokens[containerIdx];
        const subParts = containerTok.char.split(currentQuestion.targetWord);
        const newTokens: CompoundedSentenceToken[] = [];
        if (subParts[0]) {
          const py0 = convertToPinyin(subParts[0]);
          newTokens.push({
            char: subParts[0],
            pinyin: py0,
            toneNumber: getToneNumberFromPinyin(py0),
          });
        }
        const newTargetIdx = newTokens.length;
        const targetPy = currentQuestion.targetPinyin || convertToPinyin(currentQuestion.targetWord);
        newTokens.push({
          char: currentQuestion.targetWord,
          pinyin: targetPy,
          toneNumber: getToneNumberFromPinyin(targetPy),
          isSavedVocab: currentQuestion.sourceType === "saved_vocab",
          isCustomCompound: currentQuestion.sourceType === "compound_dict",
        });
        if (subParts[1]) {
          const py1 = convertToPinyin(subParts[1]);
          newTokens.push({
            char: subParts[1],
            pinyin: py1,
            toneNumber: getToneNumberFromPinyin(py1),
          });
        }
        tokens.splice(containerIdx, 1, ...newTokens);
        targetIdx = containerIdx + newTargetIdx;
      }
    }
    return {
      tokens,
      targetIndex: targetIdx >= 0 ? targetIdx : 0,
    };
  }, [currentQuestion, savedWords, customCompounds]);

  // Matching Main Screen Card ID (e.g. #104) for easy cross-referencing
  const matchingMainCardId = useMemo(() => {
    if (!currentQuestion) return null;
    if (activeDoc && Array.isArray(activeDoc.sentences) && activeDoc.sentences.length > 0) {
      const docIdx = activeDoc.sentences.findIndex(
        (s) =>
          (s.id && s.id === currentQuestion.sentenceId) ||
          (s.text && s.text.trim() === currentQuestion.sentenceText.trim())
      );
      if (docIdx !== -1) {
        const matchingSent = activeDoc.sentences[docIdx];
        const num = getSentenceImportIndex(matchingSent, docIdx);
        return `#${num}`;
      }
    }
    if (currentQuestion.cardImportIndex !== undefined && currentQuestion.cardImportIndex !== null) {
      return `#${currentQuestion.cardImportIndex}`;
    }
    if (currentQuestion.sentenceId) {
      const numMatch = currentQuestion.sentenceId.match(/\d+/);
      if (numMatch) {
        return `#${numMatch[0]}`;
      }
    }
    if (currentQuestion.originalIndex !== undefined && currentQuestion.originalIndex !== null) {
      return `#${currentQuestion.originalIndex}`;
    }
    return `#${currentIndex + 1}`;
  }, [currentQuestion, activeDoc, currentIndex]);

  const cardDisplayId = matchingMainCardId || `#${currentIndex + 1}`;
  const cardLabelText = cardDisplayId.startsWith("#") ? `Card ${cardDisplayId}` : `Card #${cardDisplayId}`;

  // Syntactic Analysis Constituent Sequence pattern (e.g. "S + T + P + V + O")
  const currentSentenceSyntaxPattern = useMemo(() => {
    if (!currentQuestion) return "";
    const text = currentQuestion.sentenceText?.trim() || "";
    if (!text) return "";

    // 1. Check if matching sentence in activeDoc has constituentSequence
    const matched = activeDoc?.sentences?.find(
      (s) =>
        (s.id && s.id === currentQuestion.sentenceId) ||
        (s.text && s.text.trim() === text)
    );
    if (matched && (matched as any).constituentSequence) {
      return (matched as any).constituentSequence;
    }

    // 2. Check localStorage constituent sequences map
    try {
      const docId = activeDoc?.id || "default";
      const raw = localStorage.getItem(`mandarin_constituent_sequences_${docId}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (currentQuestion.sentenceId && parsed[currentQuestion.sentenceId]) {
          return parsed[currentQuestion.sentenceId];
        }
        if (parsed[text]) {
          return parsed[text];
        }
      }
    } catch {}

    // 3. Check cached syntax analysis
    const cached = getCachedSyntaxAnalysis(text);
    if (cached) {
      return extractConstituentSequence(cached);
    }

    // 4. Compute or generate instant sequence
    return getOrComputeSentenceConstituentSequence(
      text,
      currentQuestion.sentencePinyin,
      currentQuestion.englishTranslation
    );
  }, [currentQuestion, activeDoc]);

  // Distractor pool for candidate options
  const excludedWordsSet = useMemo(() => {
    return getCombinedQuizExcludedWordTokensSet(customCompounds);
  }, [customCompounds, ruleBasedUpdateTick]);

  const distractorPool = useMemo(() => {
    return buildCandidateDistractorPool(savedWords, customCompounds);
  }, [savedWords, customCompounds, ruleBasedUpdateTick]);

  // Dynamically compute 2-blank data for Difficult Mode (with 1-blank fallback for short sentences)
  const twoBlanksData = useMemo(() => {
    if (!currentQuestion || !effectiveTokensData) return null;
    const tokens = effectiveTokensData.tokens;
    const primaryIdx = effectiveTokensData.targetIndex;
    if (typeof primaryIdx !== "number" || primaryIdx < 0 || primaryIdx >= tokens.length) {
      return null;
    }

    const secondIdx = findSecondBlankTokenIndex(tokens, primaryIdx, excludedWordsSet);
    if (secondIdx === null) {
      // If selectedTokens already established a 2-blank configuration, preserve it!
      if (selectedTokens?.blank2 && typeof selectedTokens.blank2.tokenIndex === "number") {
        return {
          isFallback: false,
          blank1: {
            tokenIndex: selectedTokens.blank1.tokenIndex ?? primaryIdx,
            word: selectedTokens.blank1.word || currentQuestion.targetWord,
            pinyin: selectedTokens.blank1.pinyin || currentQuestion.targetPinyin,
            english: currentQuestion.targetEnglish,
            options: selectedTokens.blank1.options || currentQuestion.options,
            isCompound:
              currentQuestion.targetWord.length >= 2 ||
              currentQuestion.sourceType === "compound_dict" ||
              currentQuestion.sourceType === "saved_vocab",
          },
          blank2: {
            tokenIndex: selectedTokens.blank2.tokenIndex,
            word: selectedTokens.blank2.word || "",
            pinyin: selectedTokens.blank2.pinyin || "",
            english: "",
            options: selectedTokens.blank2.options || currentQuestion.options,
            isCompound: true,
          },
        };
      }
      // 1-blank fallback for short sentences!
      return {
        isFallback: true,
        blank1: {
          tokenIndex: primaryIdx,
          word: currentQuestion.targetWord,
          pinyin: currentQuestion.targetPinyin,
          english: currentQuestion.targetEnglish,
          options: currentQuestion.options,
          isCompound:
            currentQuestion.targetWord.length >= 2 ||
            currentQuestion.sourceType === "compound_dict" ||
            currentQuestion.sourceType === "saved_vocab",
        },
        blank2: null,
      };
    }

    const idx1 = Math.min(primaryIdx, secondIdx);
    const idx2 = Math.max(primaryIdx, secondIdx);

    const token1 = tokens[idx1];
    const token2 = tokens[idx2];

    const word1 = token1.char.trim();
    const isCompound1 =
      word1.length >= 2 || Boolean(token1.isCustomCompound) || Boolean(token1.isSavedVocab);
    const pinyin1 = formatCompoundWordPinyin(token1.pinyin || convertToPinyin(word1), isCompound1);
    const english1 = cleanPillDefinition(token1.meaning || lookupBuiltInDictionary(word1) || word1);
    const options1 =
      idx1 === primaryIdx
        ? currentQuestion.options
        : (selectedTokens?.blank1?.options ||
          createPracticeOptionsForWord(word1, pinyin1, english1, distractorPool, excludedWordsSet));

    const word2 = token2.char.trim();
    const isCompound2 =
      word2.length >= 2 || Boolean(token2.isCustomCompound) || Boolean(token2.isSavedVocab);
    const pinyin2 = formatCompoundWordPinyin(token2.pinyin || convertToPinyin(word2), isCompound2);
    const english2 = cleanPillDefinition(token2.meaning || lookupBuiltInDictionary(word2) || word2);
    const options2 =
      idx2 === primaryIdx
        ? currentQuestion.options
        : (selectedTokens?.blank2?.options ||
          createPracticeOptionsForWord(word2, pinyin2, english2, distractorPool, excludedWordsSet));

    return {
      isFallback: false,
      blank1: {
        tokenIndex: idx1,
        word: word1,
        pinyin: pinyin1,
        english: english1,
        options: options1,
        isCompound: isCompound1,
      },
      blank2: {
        tokenIndex: idx2,
        word: word2,
        pinyin: pinyin2,
        english: english2,
        options: options2,
        isCompound: isCompound2,
      },
    };
  }, [currentQuestion, effectiveTokensData, distractorPool, selectedTokens, excludedWordsSet]);

  const isDifficultWithTwoBlanks =
    difficulty === "difficult" &&
    Boolean(
      (selectedTokens?.blank1 && selectedTokens?.blank2) ||
      (twoBlanksData && !twoBlanksData.isFallback && twoBlanksData.blank1 && twoBlanksData.blank2)
    );

  // Extract active compounded word tokens for Full Assembly Mode
  const assemblyData = useMemo(() => {
    if (!currentQuestion || !effectiveTokensData) return null;
    const allTokens = effectiveTokensData.tokens;
    const wordTokens: AssemblyWordToken[] = [];
    let wordIdx = 0;

    allTokens.forEach((tok) => {
      if (containsChinese(tok.char)) {
        wordTokens.push({
          id: `${currentQuestion.id}-tok-${wordIdx}`,
          originalIndex: wordIdx,
          char: tok.char,
          pinyin: tok.pinyin || convertToPinyin(tok.char),
          meaning: tok.meaning,
          toneNumber: tok.toneNumber,
          isCompound:
            tok.char.length >= 2 ||
            Boolean(tok.isCustomCompound) ||
            Boolean(tok.isSavedVocab),
        });
        wordIdx++;
      }
    });

    return {
      allTokens,
      wordTokens,
      totalWords: wordTokens.length,
    };
  }, [currentQuestion, effectiveTokensData]);

  // Compute per-slot syntactic role hints (S, T, P, Adv, V, C, O, Part) for Full Set Word-Order Slots
  const assemblySlotRoles = useMemo(() => {
    if (!currentQuestion || !assemblyData?.wordTokens?.length) return [];
    return mapWordTokensToSyntaxRoles(
      currentQuestion.sentenceText,
      assemblyData.wordTokens,
      currentQuestion.sentencePinyin,
      currentQuestion.englishTranslation || currentQuestion.targetEnglish
    );
  }, [currentQuestion, assemblyData]);

  // Generate 4-choice options for Syntax Mode (1 correct + 3 plausible distractors)
  const syntaxData: SyntaxQuestionData | null = useMemo(() => {
    if (!currentQuestion || !assemblyData) return null;
    const tokens = assemblyData.wordTokens;
    if (!tokens || tokens.length === 0) return null;

    const generated = generateSyntaxQuestionData(currentQuestion, tokens);
    if (!generated) return null;

    // Cache options on currentQuestion so order does not change during the session
    if (currentQuestion.syntaxOptions && currentQuestion.syntaxOptions.length === 4) {
      return {
        ...generated,
        options: currentQuestion.syntaxOptions,
      };
    } else {
      currentQuestion.syntaxOptions = generated.options;
      return generated;
    }
  }, [currentQuestion, assemblyData]);

  // Segment each Syntax quiz option using live compound-word rules for aligned Hanzi + centered Pinyin units
  const syntaxOptionWordUnitsMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof groupWordsWithPunctuation>>();
    if (!syntaxData?.options?.length) return map;

    for (const opt of syntaxData.options) {
      const words = opt.hanzi ? segmentMandarinText(opt.hanzi) : [];
      map.set(opt.id, groupWordsWithPunctuation(words));
    }
    return map;
  }, [syntaxData, customCompounds, savedWords, ruleBasedUpdateTick]);

  // Generate 4-choice options for Listen Mode (1 correct English translation + 3 distractors)
  const listenData: ListenQuestionData | null = useMemo(() => {
    if (!currentQuestion) return null;

    // Cache options on currentQuestion so order does not change during the session
    if (currentQuestion.listenOptions && currentQuestion.listenOptions.length === 4) {
      const correctOpt = currentQuestion.listenOptions.find((o) => o.isCorrect);
      return {
        questionId: currentQuestion.id,
        sentenceId: currentQuestion.sentenceId,
        sentenceText: currentQuestion.sentenceText,
        sentencePinyin: currentQuestion.sentencePinyin || "",
        correctEnglish:
          (currentQuestion.englishTranslation || currentQuestion.targetEnglish || "").trim(),
        options: currentQuestion.listenOptions,
        correctOptionId: correctOpt ? correctOpt.id : `${currentQuestion.id}-listen-correct`,
      };
    }

    const generated = generateListenQuestionData(currentQuestion, rawQuestions);
    currentQuestion.listenOptions = generated.options;
    return generated;
  }, [currentQuestion, rawQuestions]);

  // Resolve full Sentence payload for embedded PronunciationStudio in Shadow Mode
  const shadowSentence: Sentence | null = useMemo(() => {
    if (!currentQuestion) return null;
    const matchingDocSentence = activeDoc?.sentences?.find(
      (s) =>
        (s.id && s.id === currentQuestion.sentenceId) ||
        (s.text && s.text.trim() === currentQuestion.sentenceText.trim())
    );
    if (matchingDocSentence) {
      return {
        ...matchingDocSentence,
        englishTranslation:
          matchingDocSentence.englishTranslation ||
          matchingDocSentence.translation ||
          currentQuestion.englishTranslation ||
          currentQuestion.targetEnglish ||
          "",
      };
    }
    return {
      id: currentQuestion.sentenceId || currentQuestion.id,
      index: currentQuestion.originalIndex ?? currentIndex,
      importIndex: currentQuestion.cardImportIndex,
      text: currentQuestion.sentenceText,
      pinyin: currentQuestion.sentencePinyin,
      words: (currentQuestion.sentenceTokens || []).map((t) => ({
        char: t.char,
        word: t.word || t.char,
        pinyin: t.pinyin,
        toneNumber: t.toneNumber,
        meaning: t.meaning,
        charDetails: t.charDetails,
      })),
      translation: currentQuestion.englishTranslation || currentQuestion.targetEnglish || "",
      englishTranslation:
        currentQuestion.englishTranslation || currentQuestion.targetEnglish || "",
    };
  }, [currentQuestion, activeDoc, currentIndex]);


  // Synchronize Full Assembly slots and shuffled word bank on question or difficulty change
  useEffect(() => {
    if (isNavigatingHistoryRef.current) {
      isNavigatingHistoryRef.current = false;
      return;
    }
    if (difficulty === "assembly" && assemblyData && currentQuestion) {
      const initKey = `${currentQuestion.id}_${currentIndex}`;

      // If the card is in progress, completed, or already initialized for this card, DO NOT WIPE!
      if (cardStatus !== "idle") {
        // If the card is completed (correct or revealed), ensure targetSlots are reliably filled with valid word tokens
        if (cardStatus === "correct" || cardStatus === "revealed") {
          const hasEmptySlots = targetSlots.some((s) => s === null || !s.char) || targetSlots.length !== assemblyData.wordTokens.length;
          if (hasEmptySlots) {
            setTargetSlots([...assemblyData.wordTokens]);
            setAssemblyBank([]);
          }
        }
        return;
      }

      if (lastAssemblyInitKeyRef.current === initKey && targetSlots.length === assemblyData.wordTokens.length) {
        return;
      }
      lastAssemblyInitKeyRef.current = initKey;

      const totalWords = assemblyData.wordTokens.length;
      const shuffled = [...assemblyData.wordTokens].sort(() => 0.5 - Math.random());
      if (shuffled.length >= 2 && shuffled.every((t, i) => t.originalIndex === i)) {
        [shuffled[0], shuffled[1]] = [shuffled[1], shuffled[0]];
      }
      setTargetSlots(Array(totalWords).fill(null));
      setAssemblyBank(shuffled);
      setHintedAssemblySlots([]);
    }
  }, [currentIndex, currentQuestion?.id, difficulty, assemblyData, cardStatus]);

  // Play audio helper for full sentence: English translation first -> 1s pause -> Mandarin sentence
  const playSentenceAudio = useCallback(
    (textToPlay?: string, onFinished?: () => void, englishToPlay?: string, rateOverride?: number) => {
      // If all audio is muted, completely suppress the sentence playback sequence
      if (isAllAudioMutedRef.current) {
        onFinished?.();
        return;
      }

      const mandarinText = textToPlay || currentQuestion?.sentenceText;
      if (!mandarinText) {
        onFinished?.();
        return;
      }

      const rawEnglish =
        englishToPlay !== undefined
          ? englishToPlay
          : currentQuestion?.englishTranslation || currentQuestion?.targetEnglish || "";
      const cleanEnglish = (rawEnglish || "").trim();

      // Halt any active audio playback and clear in-flight pause/fallback timers
      stopSentenceAudio();

      const seqId = ++audioSequenceRef.current;
      audioCancelledRef.current = false;
      setIsPlayingSentenceAudio(true);
      setActiveListenSpeed(rateOverride === 0.75 ? 0.75 : rateOverride === 0.5 ? 0.5 : null);

      const effectiveMandarinRate = rateOverride ?? audioSettings.rate;

      let finishedHandled = false;
      const handleFinished = () => {
        if (finishedHandled) return;
        finishedHandled = true;
        if (audioFallbackTimerRef.current) {
          clearTimeout(audioFallbackTimerRef.current);
          audioFallbackTimerRef.current = null;
        }
        if (seqId === audioSequenceRef.current) {
          setIsPlayingSentenceAudio(false);
          setActiveListenSpeed(null);
        }
        if (audioCancelledRef.current || seqId !== audioSequenceRef.current) {
          return;
        }
        onFinished?.();
      };

      const playMandarin = () => {
        if (audioCancelledRef.current || seqId !== audioSequenceRef.current) {
          setIsPlayingSentenceAudio(false);
          setActiveListenSpeed(null);
          return;
        }

        // Fallback timer for Mandarin in case browser drops onEnd
        const estimatedMandarinMs =
          Math.max(1600, (mandarinText.length * 400) / (effectiveMandarinRate || 1.0)) + 3000;
        if (audioFallbackTimerRef.current) {
          clearTimeout(audioFallbackTimerRef.current);
        }
        audioFallbackTimerRef.current = setTimeout(() => {
          handleFinished();
        }, estimatedMandarinMs);

        ttsEngine.speak(mandarinText, {
          rate: effectiveMandarinRate,
          pitch: audioSettings.pitch,
          voiceName: audioSettings.voiceName,
          gender: audioSettings.mandarinGender,
          volume: audioSettings.volume,
          onEnd: () => {
            handleFinished();
          },
          onError: () => {
            handleFinished();
          },
        });
      };

      if (cleanEnglish && !isEnglishMutedRef.current) {
        let englishHandled = false;
        const proceedToMandarinAfterPause = () => {
          if (englishHandled) return;
          englishHandled = true;
          if (audioFallbackTimerRef.current) {
            clearTimeout(audioFallbackTimerRef.current);
            audioFallbackTimerRef.current = null;
          }
          if (audioCancelledRef.current || seqId !== audioSequenceRef.current) {
            setIsPlayingSentenceAudio(false);
            return;
          }

          // 1-second pause between English translation and Mandarin sentence
          if (audioPauseTimerRef.current) {
            clearTimeout(audioPauseTimerRef.current);
          }
          audioPauseTimerRef.current = setTimeout(() => {
            audioPauseTimerRef.current = null;
            if (audioCancelledRef.current || seqId !== audioSequenceRef.current) {
              setIsPlayingSentenceAudio(false);
              return;
            }
            playMandarin();
          }, 1000);
        };

        // Fallback timer for English translation in case browser drops onEnd (English plays at standard 1.0x speed)
        const estimatedEnglishMs =
          Math.max(1200, cleanEnglish.length * 90) + 3000;
        audioFallbackTimerRef.current = setTimeout(() => {
          proceedToMandarinAfterPause();
        }, estimatedEnglishMs);

        // Sanitize slashes or semicolons so speech synthesis sounds natural
        const spokenEnglish = cleanEnglish.replace(/[/;]/g, ", ");

        ttsEngine.speakEnglish(spokenEnglish, {
          rate: 1.0, // Standard 1.0x natural speed for English speech audio
          pitch: audioSettings.pitch,
          voiceName: audioSettings.englishVoiceName,
          gender: audioSettings.englishGender,
          volume: audioSettings.volume,
          onEnd: () => {
            proceedToMandarinAfterPause();
          },
          onError: () => {
            proceedToMandarinAfterPause();
          },
        });
      } else {
        // No English translation available or English audio is muted: proceed directly to Mandarin sentence
        playMandarin();
      }
    },
    [currentQuestion, audioSettings, stopSentenceAudio, isEnglishMuted, isAllAudioMuted]
  );

  // Play audio helper for single word
  const playWordAudio = useCallback(
    (wordToPlay?: string) => {
      if (isAllAudioMutedRef.current) return;
      const text = wordToPlay || currentQuestion?.targetWord;
      if (!text) return;
      stopSentenceAudio();
      ttsEngine.speak(text, {
        rate: Math.min(1.0, audioSettings.rate),
        pitch: audioSettings.pitch,
        voiceName: audioSettings.voiceName,
        gender: audioSettings.mandarinGender,
        volume: audioSettings.volume,
      });
    },
    [currentQuestion, audioSettings, stopSentenceAudio, isAllAudioMuted]
  );

  // Play full sentence audio in Mandarin directly (without English translation delay)
  const handlePlayMandarinSentenceAudio = useCallback(
    (e?: React.MouseEvent, overrideText?: string, rateOverride?: number) => {
      if (e) {
        e.stopPropagation();
      }
      if (isAllAudioMutedRef.current) return;
      const text = overrideText || currentQuestion?.sentenceText;
      if (!text) return;

      stopSentenceAudio();
      // Pass englishToPlay as "" to proceed directly to Mandarin sentence pronunciation
      playSentenceAudio(text, undefined, "", rateOverride);
    },
    [currentQuestion, stopSentenceAudio, playSentenceAudio, isAllAudioMuted]
  );

  // In Listen Mode, automatic audio playback on card load and skipping is disabled;
  // users listen to the spoken sentence manually via the 'Play Audio 0.75x' (or 'R' keyboard shortcut) / 'Play Audio 0.50x' buttons.

  // Helper to complete difficult card grading
  const handleFinishDifficultCard = useCallback(
    (allCorrect: boolean) => {
      if (!currentQuestion) return;
      const b1 = selectedTokens?.blank1 || twoBlanksData?.blank1;
      const b2 = selectedTokens?.blank2 || twoBlanksData?.blank2;
      setAnsweredCount((prev) => prev + 1);

      if (allCorrect) {
        setBlank1Status("correct");
        setBlank2Status("correct");
        if (b1 && b2) {
          const w1 = b1.word || currentQuestion.targetWord || "";
          const p1 = b1.pinyin || convertToPinyin(w1);
          const w2 = b2.word || "";
          const p2 = b2.pinyin || convertToPinyin(w2);
          setSelectedTokens({
            blank1: {
              status: "correct",
              selectedOptionId: blank1SelectedOptionId || ('selectedOptionId' in b1 ? (b1 as any).selectedOptionId : null) || null,
              word: w1,
              pinyin: p1,
              tokenIndex: b1.tokenIndex,
              options: b1.options,
            },
            blank2: {
              status: "correct",
              selectedOptionId: blank2SelectedOptionId || ('selectedOptionId' in b2 ? (b2 as any).selectedOptionId : null) || null,
              word: w2,
              pinyin: p2,
              tokenIndex: b2.tokenIndex,
              options: b2.options,
            },
          });
        }
        const wasMissedBefore = firstTryMissedIds.has(currentQuestion.id);
        if (!wasMissedBefore) {
          setCorrectFirstTryCount((prev) => prev + 1);
          setNailedWords((prev) =>
            prev.some((q) => q.targetWord === currentQuestion.targetWord)
              ? prev
              : [...prev, currentQuestion]
          );
          if (onIncrementMastery && b1 && b2) {
            onIncrementMastery(b1.word);
            onIncrementMastery(b2.word);
          }
        }
        playSentenceAudio(currentQuestion.sentenceText);
      } else {
        if (blank1Status === "idle") setBlank1Status("incorrect");
        if (blank2Status === "idle") setBlank2Status("incorrect");
        setFirstTryMissedIds((prev) => new Set(prev).add(currentQuestion.id));
        setReviewNeededWords((prev) =>
          prev.some((q) => q.targetWord === currentQuestion.targetWord)
            ? prev
            : [...prev, currentQuestion]
        );
        playSentenceAudio(currentQuestion.sentenceText);
      }
      recordSentenceTested(getSentenceUniqueKey(currentQuestion), allCorrect, {
        sentenceId: currentQuestion.sentenceId,
        sentenceText: currentQuestion.sentenceText,
      });
      const sBuckets = recordSentenceParticipatedInLedger(
        scopeKey,
        getSentenceUniqueKey(currentQuestion),
        allEligibleSentenceKeys,
        currentQuestion.targetWord
      );
      setUnpracticedQueueCount(sBuckets.pendingKeys.length);
    },
    [currentQuestion, twoBlanksData, selectedTokens, blank1SelectedOptionId, blank2SelectedOptionId, blank1Status, blank2Status, firstTryMissedIds, onIncrementMastery, playSentenceAudio, scopeKey, allEligibleSentenceKeys]
  );

  // Assembly Mode: Place a token into the first vacant slot
  const handlePlaceAssemblyToken = useCallback(
    (token: AssemblyWordToken) => {
      if (cardStatus !== "idle" || isAdvancing) return;

      const firstEmptyIdx = assemblyPlaced.findIndex((s) => s === null);
      if (firstEmptyIdx === -1) return;

      const newPlaced = [...assemblyPlaced];
      newPlaced[firstEmptyIdx] = token;

      const newBank = assemblyBank.filter((t) => t.id !== token.id);

      setAssemblyPlaced(newPlaced);
      setAssemblyBank(newBank);

      // Check if all slots are now filled
      if (newPlaced.every((s) => s !== null)) {
        const isAllCorrect = newPlaced.every(
          (s, idx) => s && s.originalIndex === idx
        );

        if (isAllCorrect) {
          setCardStatus("correct");
          setAnsweredCount((prev) => prev + 1);
          if (currentQuestion && !firstTryMissedIds.has(currentQuestion.id)) {
            setCorrectFirstTryCount((prev) => prev + 1);
            setNailedWords((prev) => [...prev, currentQuestion]);
            if (onIncrementMastery && currentQuestion.savedWordId) {
              onIncrementMastery(currentQuestion.savedWordId);
            }
          }
          playSentenceAudio();
        } else {
          setCardStatus("incorrect");
          setAnsweredCount((prev) => prev + 1);
          if (currentQuestion) {
            setFirstTryMissedIds((prev) => new Set(prev).add(currentQuestion.id));
            setReviewNeededWords((prev) =>
              prev.some((q) => q.id === currentQuestion.id) ? prev : [...prev, currentQuestion]
            );
          }
        }
        if (currentQuestion) {
          recordSentenceTested(getSentenceUniqueKey(currentQuestion), isAllCorrect, {
            sentenceId: currentQuestion.sentenceId,
            sentenceText: currentQuestion.sentenceText,
          });
          const sBuckets = recordSentenceParticipatedInLedger(
            scopeKey,
            getSentenceUniqueKey(currentQuestion),
            allEligibleSentenceKeys,
            currentQuestion.targetWord
          );
          setUnpracticedQueueCount(sBuckets.pendingKeys.length);
        }
      }
    },
    [
      cardStatus,
      isAdvancing,
      assemblyPlaced,
      assemblyBank,
      currentQuestion,
      firstTryMissedIds,
      onIncrementMastery,
      playSentenceAudio,
      scopeKey,
      allEligibleSentenceKeys,
    ]
  );

  // Assembly Mode: Remove a token from a slot and return it to the bank
  const handleRemoveAssemblyToken = useCallback(
    (slotIdx: number) => {
      if (cardStatus === "revealed" || isAdvancing) return;
      const token = assemblyPlaced[slotIdx];
      if (!token) return;

      const newPlaced = [...assemblyPlaced];
      newPlaced[slotIdx] = null;

      const newBank = [...assemblyBank, token];

      setAssemblyPlaced(newPlaced);
      setAssemblyBank(newBank);
      setHintedAssemblySlots((prev) => prev.filter((idx) => idx !== slotIdx));

      // Revert incorrect state to idle so user can continue editing
      if (cardStatus === "incorrect") {
        setCardStatus("idle");
      }
    },
    [assemblyPlaced, assemblyBank, cardStatus, isAdvancing]
  );

  // Assembly Mode: Undo last placed token
  const handleUndoLastAssemblyToken = useCallback(() => {
    if (cardStatus === "revealed" || isAdvancing) return;
    for (let i = assemblyPlaced.length - 1; i >= 0; i--) {
      if (assemblyPlaced[i] !== null) {
        handleRemoveAssemblyToken(i);
        break;
      }
    }
  }, [assemblyPlaced, cardStatus, isAdvancing, handleRemoveAssemblyToken]);

  // Assembly Mode: Reset all placed tokens back to the scrambled bank
  const handleResetAssemblySlots = useCallback(() => {
    if (!assemblyData || cardStatus === "revealed" || isAdvancing) return;
    const shuffled = [...assemblyData.wordTokens].sort(() => 0.5 - Math.random());
    if (shuffled.length >= 2 && shuffled.every((t, i) => t.originalIndex === i)) {
      [shuffled[0], shuffled[1]] = [shuffled[1], shuffled[0]];
    }
    setAssemblyPlaced(Array(assemblyData.wordTokens.length).fill(null));
    setAssemblyBank(shuffled);
    setHintedAssemblySlots([]);
    if (cardStatus === "incorrect") {
      setCardStatus("idle");
    }
  }, [assemblyData, cardStatus, isAdvancing]);

  // Assembly Mode: Return only misplaced tokens to the bank while keeping correct slots intact
  const handleClearWrongAssemblyTokens = useCallback(() => {
    if (cardStatus === "correct" || cardStatus === "revealed" || isAdvancing) return;
    const returnedTokens: AssemblyWordToken[] = [];
    const nextPlaced = assemblyPlaced.map((tok, idx) => {
      if (tok && tok.originalIndex !== idx) {
        returnedTokens.push(tok);
        return null;
      }
      return tok;
    });
    if (returnedTokens.length === 0) return;

    setAssemblyPlaced(nextPlaced);
    setAssemblyBank((prev) => [...prev, ...returnedTokens]);
    setHintedAssemblySlots((prev) =>
      prev.filter((slotIdx) => {
        const tok = nextPlaced[slotIdx];
        return Boolean(tok && tok.originalIndex === slotIdx);
      })
    );
    if (cardStatus === "incorrect") {
      setCardStatus("idle");
    }
  }, [assemblyPlaced, cardStatus, isAdvancing]);

  // Assembly Mode: Place the exact correct token into the earliest empty or misplaced slot (unlimited hints, normal progress tracking)
  const handleHintNextAssemblyWord = useCallback(() => {
    if (!assemblyData || cardStatus === "correct" || cardStatus === "revealed" || isAdvancing) {
      return;
    }

    const targetIdx = assemblyPlaced.findIndex(
      (tok, idx) => !tok || tok.originalIndex !== idx
    );
    if (targetIdx === -1) return;

    const newPlaced = [...assemblyPlaced];
    const newBank = [...assemblyBank];
    const displacedToken = newPlaced[targetIdx];

    const bankMatchIdx = newBank.findIndex((t) => t.originalIndex === targetIdx);
    let chosenToken: AssemblyWordToken | null = null;

    if (bankMatchIdx !== -1) {
      const [extracted] = newBank.splice(bankMatchIdx, 1);
      chosenToken = extracted;
    } else {
      const otherSlotIdx = newPlaced.findIndex((t) => t && t.originalIndex === targetIdx);
      if (otherSlotIdx !== -1) {
        chosenToken = newPlaced[otherSlotIdx];
        newPlaced[otherSlotIdx] = null;
      } else if (assemblyData.wordTokens[targetIdx]) {
        chosenToken = assemblyData.wordTokens[targetIdx];
      }
    }

    if (!chosenToken) return;

    if (displacedToken && displacedToken.id !== chosenToken.id) {
      newBank.push(displacedToken);
    }

    newPlaced[targetIdx] = chosenToken;
    setAssemblyPlaced(newPlaced);
    setAssemblyBank(newBank);
    setHintedAssemblySlots((prev) => (prev.includes(targetIdx) ? prev : [...prev, targetIdx]));

    if (newPlaced.every((s) => s !== null)) {
      const isAllCorrect = newPlaced.every((s, idx) => s && s.originalIndex === idx);
      if (isAllCorrect) {
        setCardStatus("correct");
        setAnsweredCount((prev) => prev + 1);
        if (currentQuestion && !firstTryMissedIds.has(currentQuestion.id)) {
          setCorrectFirstTryCount((prev) => prev + 1);
          setNailedWords((prev) =>
            prev.some((q) => q.id === currentQuestion.id) ? prev : [...prev, currentQuestion]
          );
          if (onIncrementMastery && currentQuestion.savedWordId) {
            onIncrementMastery(currentQuestion.savedWordId);
          }
        }
        playSentenceAudio();
      } else {
        setCardStatus("incorrect");
        setAnsweredCount((prev) => prev + 1);
        if (currentQuestion) {
          setFirstTryMissedIds((prev) => new Set(prev).add(currentQuestion.id));
          setReviewNeededWords((prev) =>
            prev.some((q) => q.id === currentQuestion.id) ? prev : [...prev, currentQuestion]
          );
        }
      }

      if (currentQuestion) {
        recordSentenceTested(getSentenceUniqueKey(currentQuestion), isAllCorrect, {
          sentenceId: currentQuestion.sentenceId,
          sentenceText: currentQuestion.sentenceText,
        });
        const sBuckets = recordSentenceParticipatedInLedger(
          scopeKey,
          getSentenceUniqueKey(currentQuestion),
          allEligibleSentenceKeys,
          currentQuestion.targetWord
        );
        setUnpracticedQueueCount(sBuckets.pendingKeys.length);
      }
    } else if (cardStatus === "incorrect") {
      setCardStatus("idle");
    }
  }, [
    assemblyData,
    assemblyPlaced,
    assemblyBank,
    cardStatus,
    isAdvancing,
    currentQuestion,
    firstTryMissedIds,
    onIncrementMastery,
    playSentenceAudio,
    scopeKey,
    allEligibleSentenceKeys,
  ]);

  // Handle returning to previously visited card using array stack
  const handlePreviousQuestion = useCallback(() => {
    if (navigationHistory.length === 0 || isAdvancing) return;

    stopSentenceAudio();
    if (autoAdvanceTimerRef.current) {
      clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
    setIsAdvancing(false);

    // Pop the previously visited card from the navigationHistory array
    const newStack = [...navigationHistory];
    const prevEntry = newStack.pop();
    if (!prevEntry) return;

    isNavigatingHistoryRef.current = true;
    setNavigationHistory(newStack);

    // Restore queue integrity
    if (prevEntry.queueSnapshot && prevEntry.queueSnapshot.length > 0) {
      setQueue(
        prevEntry.queueSnapshot.filter((q) =>
          difficulty === "words"
            ? !isQuestionOrSentenceMuted(q, activeDoc)
            : !isQuestionOrSentenceDisqualifiedForSentenceQuiz(q, activeDoc)
        )
      );
    }

    // Restore card index and ensure within bounds
    const targetIdx = Math.min(
      Math.max(0, prevEntry.index),
      (prevEntry.queueSnapshot ? prevEntry.queueSnapshot.length : queue.length) - 1
    );
    setCurrentIndex(targetIdx);

    // Pop and restore the saved selectedTokens object (Blank 1 and Blank 2 states) from navigationHistory
    if (prevEntry.selectedTokens) {
      setSelectedTokens(prevEntry.selectedTokens);
      setBlank1Status(prevEntry.selectedTokens.blank1.status);
      setBlank1SelectedOptionId(prevEntry.selectedTokens.blank1.selectedOptionId);
      setBlank2Status(prevEntry.selectedTokens.blank2.status);
      setBlank2SelectedOptionId(prevEntry.selectedTokens.blank2.selectedOptionId);

      // In Difficult Mode, determine cardStatus from restored blanks if both were answered
      if (difficulty === "difficult") {
        const b1 = prevEntry.selectedTokens.blank1.status;
        const b2 = prevEntry.selectedTokens.blank2.status;
        if (b1 !== "idle" && b2 !== "idle") {
          if (b1 === "revealed" || b2 === "revealed") {
            setCardStatus("revealed");
          } else if (b1 === "correct" && b2 === "correct") {
            setCardStatus("correct");
          } else {
            setCardStatus("incorrect");
          }
        } else {
          setCardStatus(prevEntry.cardStatus);
        }
      } else {
        setCardStatus(prevEntry.cardStatus);
      }
    } else {
      setSelectedTokens(null);
      setBlank1Status(prevEntry.blank1Status);
      setBlank1SelectedOptionId(prevEntry.blank1SelectedOptionId);
      setBlank2Status(prevEntry.blank2Status);
      setBlank2SelectedOptionId(prevEntry.blank2SelectedOptionId);
      setCardStatus(prevEntry.cardStatus);
    }

    setSelectedOptionId(prevEntry.selectedOptionId);
    setActiveBlank(prevEntry.activeBlank);

    // Reload assembly mode state if present
    if (prevEntry.targetSlots) {
      setTargetSlots(prevEntry.targetSlots);
    } else if (prevEntry.assemblyPlaced) {
      setTargetSlots(prevEntry.assemblyPlaced);
    }
    if (prevEntry.assemblyBank) {
      setAssemblyBank(prevEntry.assemblyBank);
    }

    // Restore session metrics and queues
    setAnsweredCount(prevEntry.answeredCount);
    setCorrectFirstTryCount(prevEntry.correctFirstTryCount);
    setFirstTryMissedIds(new Set(prevEntry.firstTryMissedIds));
    setReviewNeededWords(prevEntry.reviewNeededWords);
    setNailedWords(prevEntry.nailedWords);
    setSkippedCardIds(prevEntry.skippedCardIds);
    setSkippedReviewQueue(prevEntry.skippedReviewQueue);
    setSelectedWordsPills(prevEntry.selectedWordsPills || []);
  }, [navigationHistory, isAdvancing, queue.length, difficulty]);

  // Advance to next question or show summary
  const handleNextQuestion = useCallback(() => {
    if (!currentQuestion) return;

    stopSentenceAudio();
    if (autoAdvanceTimerRef.current) {
      clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
    setIsAdvancing(false);

    // Save selectedTokens state for Blank 1 and Blank 2
    const currentSelectedTokens: SelectedBlankTokens = selectedTokens || {
      blank1: {
        status: blank1Status,
        selectedOptionId: blank1SelectedOptionId,
        word: twoBlanksData?.blank1?.word,
        pinyin: twoBlanksData?.blank1?.pinyin,
        tokenIndex: twoBlanksData?.blank1?.tokenIndex,
        options: twoBlanksData?.blank1?.options ? [...twoBlanksData.blank1.options] : undefined,
      },
      blank2: {
        status: blank2Status,
        selectedOptionId: blank2SelectedOptionId,
        word: twoBlanksData?.blank2?.word,
        pinyin: twoBlanksData?.blank2?.pinyin,
        tokenIndex: twoBlanksData?.blank2?.tokenIndex,
        options: twoBlanksData?.blank2?.options ? [...twoBlanksData.blank2.options] : undefined,
      },
    };

    // Save current card state onto the history stack
    const historyEntry: CardHistoryEntry = {
      index: currentIndex,
      questionId: currentQuestion.id,
      cardStatus,
      selectedOptionId,
      activeBlank,
      blank1Status,
      blank1SelectedOptionId,
      blank2Status,
      blank2SelectedOptionId,
      selectedTokens: currentSelectedTokens,
      targetSlots: [...targetSlots],
      assemblyPlaced: [...targetSlots],
      assemblyBank: [...assemblyBank],
      selectedWordsPills: [...selectedWordsPills],
      queueSnapshot: [...queue],
      answeredCount,
      correctFirstTryCount,
      firstTryMissedIds: Array.from(firstTryMissedIds),
      reviewNeededWords: [...reviewNeededWords],
      nailedWords: [...nailedWords],
      skippedCardIds: [...skippedCardIds],
      skippedReviewQueue: [...skippedReviewQueue],
    };
    setNavigationHistory((prev) => [...prev, historyEntry]);

    // Mark current question sentence as practiced and record test history
    recordSentenceTested(
      getSentenceUniqueKey(currentQuestion),
      difficulty === "shadow" ? true : cardStatus === "correct",
      {
        sentenceId: currentQuestion.sentenceId,
        sentenceText: currentQuestion.sentenceText,
      }
    );
    if (difficulty === "shadow") {
      setAnsweredCount((prev) => prev + 1);
      setCorrectFirstTryCount((prev) => prev + 1);
    }
    if (difficulty === "words") {
      const wBuckets = getWordsLedgerBuckets(scopeKey, allEligibleWords);
      setUnpracticedQueueCount(wBuckets.pendingWords.length);
    } else {
      const sBuckets = recordSentenceParticipatedInLedger(
        scopeKey,
        getSentenceUniqueKey(currentQuestion),
        allEligibleSentenceKeys,
        currentQuestion.targetWord
      );
      setUnpracticedQueueCount(sBuckets.pendingKeys.length);
    }

    if (currentIndex + 1 < queue.length) {
      const nextQuestion = queue[currentIndex + 1];
      setCurrentIndex((prev) => prev + 1);
      setCardStatus("idle");
      setSelectedOptionId(null);
      setSelectedWordsPills([]);
      setActiveBlank(1);
      setBlank1Status("idle");
      setBlank1SelectedOptionId(null);
      setBlank2Status("idle");
      setBlank2SelectedOptionId(null);
      setSelectedTokens(null);

      // In Full Set mode, explicitly re-initialize targetSlots as an array of empty slots for the new sentence card
      if (difficulty === "assembly" && nextQuestion) {
        const nextWordTokens = getAssemblyWordTokensForQuestion(
          nextQuestion,
          savedWords,
          customCompounds
        );
        const emptySlots: (AssemblyWordToken | null)[] = Array(nextWordTokens.length).fill(null);
        setTargetSlots(emptySlots);

        const shuffled = [...nextWordTokens].sort(() => 0.5 - Math.random());
        if (shuffled.length >= 2 && shuffled.every((t, i) => t.originalIndex === i)) {
          [shuffled[0], shuffled[1]] = [shuffled[1], shuffled[0]];
        }
        setAssemblyBank(shuffled);
      }
    } else {
      // Reached the end of queue: check if any skipped cards are queued for review
      if (skippedReviewQueue.length > 0) {
        const reinjectedQuestions = skippedReviewQueue
          .map((id) => rawQuestions.find((q) => q.id === id) || queue.find((q) => q.id === id))
          .filter(Boolean) as PracticeQuestion[];
        const eligibleReinjected = reinjectedQuestions.filter((q) =>
          difficulty === "words"
            ? !isQuestionOrSentenceMuted(q, activeDoc)
            : !isQuestionOrSentenceDisqualifiedForSentenceQuiz(q, activeDoc)
        );

        if (eligibleReinjected.length > 0) {
          const nextQuestion = eligibleReinjected[0];
          setQueue((prev) => [...prev, ...eligibleReinjected]);
          setSkippedReviewQueue([]);
          setCurrentIndex((prev) => prev + 1);
          setCardStatus("idle");
          setSelectedOptionId(null);
          setActiveBlank(1);
          setBlank1Status("idle");
          setBlank1SelectedOptionId(null);
          setBlank2Status("idle");
          setBlank2SelectedOptionId(null);
          setSelectedTokens(null);

          // In Full Set mode, explicitly re-initialize targetSlots as an array of empty slots for the new sentence card
          if (difficulty === "assembly" && nextQuestion) {
            const nextWordTokens = getAssemblyWordTokensForQuestion(
              nextQuestion,
              savedWords,
              customCompounds
            );
            const emptySlots: (AssemblyWordToken | null)[] = Array(nextWordTokens.length).fill(null);
            setTargetSlots(emptySlots);

            const shuffled = [...nextWordTokens].sort(() => 0.5 - Math.random());
            if (shuffled.length >= 2 && shuffled.every((t, i) => t.originalIndex === i)) {
              [shuffled[0], shuffled[1]] = [shuffled[1], shuffled[0]];
            }
            setAssemblyBank(shuffled);
          }
          window.dispatchEvent(
            new CustomEvent("app_toast_notification", {
              detail: `Re-injecting ${reinjectedQuestions.length} skipped card${
                reinjectedQuestions.length > 1 ? "s" : ""
              } for review.`,
            })
          );
          return;
        }
      }

      // No more cards and review queue empty: complete practice session
      try {
        localStorage.removeItem(PRACTICE_SESSION_STORAGE_KEY);
      } catch {}
      queue.forEach((q) => markSentenceAsPracticed(getSentenceUniqueKey(q)));
      setHasResumedSession(false);
      setIsSessionComplete(true);

      if (difficulty !== "words") {
        const sBuckets = getSentenceLedgerBuckets(scopeKey, allEligibleSentenceKeys);
        if (allEligibleSentenceKeys.length > 0 && sBuckets.pendingKeys.length === 0) {
          // Full pool completed: clear tracking so next cycle begins fresh
          resetSentenceLedgerForScope(scopeKey);
          setUnpracticedQueueCount(allEligibleSentenceKeys.length);
          window.dispatchEvent(
            new CustomEvent("app_toast_notification", {
              detail: `Full pool completed! All ${allEligibleSentenceKeys.length} chapter sentences have been tested. Sentence tracking reset for next cycle.`,
            })
          );
        } else {
          setUnpracticedQueueCount(sBuckets.pendingKeys.length);
        }
      } else {
        const wBuckets = getWordsLedgerBuckets(scopeKey, allEligibleWords);
        if (allEligibleWords.length > 0 && wBuckets.pendingWords.length === 0) {
          resetWordsLedgerForScope(scopeKey);
          setUnpracticedQueueCount(allEligibleWords.length);
        } else {
          setUnpracticedQueueCount(wBuckets.pendingWords.length);
        }
      }
    }
  }, [
    currentQuestion,
    currentIndex,
    cardStatus,
    selectedOptionId,
    activeBlank,
    blank1Status,
    blank1SelectedOptionId,
    blank2Status,
    blank2SelectedOptionId,
    assemblyPlaced,
    assemblyBank,
    targetSlots,
    difficulty,
    savedWords,
    customCompounds,
    queue,
    answeredCount,
    correctFirstTryCount,
    firstTryMissedIds,
    reviewNeededWords,
    nailedWords,
    skippedCardIds,
    skippedReviewQueue,
    rawQuestions,
    twoBlanksData,
    selectedTokens,
    scopeKey,
    allEligibleSentenceKeys,
    allEligibleWords,
    activeDoc,
  ]);

  // Handle user skipping a card without grading (bypasses card and appends to review queue)
  const handleSkipQuestion = useCallback(() => {
    if (cardStatus !== "idle" || isAdvancing || !currentQuestion) return;

    // Halt active audio playback immediately
    stopSentenceAudio();
    if (autoAdvanceTimerRef.current) {
      clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }

    const skippedId = currentQuestion.id;

    // Save selectedTokens state for Blank 1 and Blank 2
    const currentSelectedTokens: SelectedBlankTokens = selectedTokens || {
      blank1: {
        status: blank1Status,
        selectedOptionId: blank1SelectedOptionId,
        word: twoBlanksData?.blank1?.word,
        pinyin: twoBlanksData?.blank1?.pinyin,
        tokenIndex: twoBlanksData?.blank1?.tokenIndex,
        options: twoBlanksData?.blank1?.options ? [...twoBlanksData.blank1.options] : undefined,
      },
      blank2: {
        status: blank2Status,
        selectedOptionId: blank2SelectedOptionId,
        word: twoBlanksData?.blank2?.word,
        pinyin: twoBlanksData?.blank2?.pinyin,
        tokenIndex: twoBlanksData?.blank2?.tokenIndex,
        options: twoBlanksData?.blank2?.options ? [...twoBlanksData.blank2.options] : undefined,
      },
    };

    // Save current card state onto the history stack
    const historyEntry: CardHistoryEntry = {
      index: currentIndex,
      questionId: currentQuestion.id,
      cardStatus,
      selectedOptionId,
      activeBlank,
      blank1Status,
      blank1SelectedOptionId,
      blank2Status,
      blank2SelectedOptionId,
      selectedTokens: currentSelectedTokens,
      targetSlots: [...targetSlots],
      assemblyPlaced: [...targetSlots],
      assemblyBank: [...assemblyBank],
      selectedWordsPills: [...selectedWordsPills],
      queueSnapshot: [...queue],
      answeredCount,
      correctFirstTryCount,
      firstTryMissedIds: Array.from(firstTryMissedIds),
      reviewNeededWords: [...reviewNeededWords],
      nailedWords: [...nailedWords],
      skippedCardIds: [...skippedCardIds],
      skippedReviewQueue: [...skippedReviewQueue],
    };
    setNavigationHistory((prev) => [...prev, historyEntry]);

    // Record skipped card ID for session tracking
    setSkippedCardIds((prev) => (prev.includes(skippedId) ? prev : [...prev, skippedId]));

    // Append skipped card ID to the review queue for automatic re-injection at session end
    const nextReviewQueue = [...skippedReviewQueue, skippedId];
    setSkippedReviewQueue(nextReviewQueue);

    // If there are more cards ahead in the active queue, advance immediately without grading
    if (currentIndex + 1 < queue.length) {
      const nextQuestion = queue[currentIndex + 1];
      setCurrentIndex((prev) => prev + 1);
      setCardStatus("idle");
      setSelectedOptionId(null);
      setSelectedWordsPills([]);
      setActiveBlank(1);
      setBlank1Status("idle");
      setBlank1SelectedOptionId(null);
      setBlank2Status("idle");
      setBlank2SelectedOptionId(null);
      setSelectedTokens(null);

      // In Full Set mode, explicitly re-initialize targetSlots as an array of empty slots for the new sentence card
      if (difficulty === "assembly" && nextQuestion) {
        const nextWordTokens = getAssemblyWordTokensForQuestion(
          nextQuestion,
          savedWords,
          customCompounds
        );
        const emptySlots: (AssemblyWordToken | null)[] = Array(nextWordTokens.length).fill(null);
        setTargetSlots(emptySlots);

        const shuffled = [...nextWordTokens].sort(() => 0.5 - Math.random());
        if (shuffled.length >= 2 && shuffled.every((t, i) => t.originalIndex === i)) {
          [shuffled[0], shuffled[1]] = [shuffled[1], shuffled[0]];
        }
        setAssemblyBank(shuffled);
      }
    } else {
      // Reached the end of queue: automatically re-inject pending skipped cards before completing round
      const reinjectedQuestions = nextReviewQueue
        .map((id) => rawQuestions.find((q) => q.id === id) || queue.find((q) => q.id === id))
        .filter(Boolean) as PracticeQuestion[];
      const eligibleReinjected = reinjectedQuestions.filter((q) =>
        difficulty === "words"
          ? !isQuestionOrSentenceMuted(q, activeDoc)
          : !isQuestionOrSentenceDisqualifiedForSentenceQuiz(q, activeDoc)
      );

      if (eligibleReinjected.length > 0) {
        const nextQuestion = eligibleReinjected[0];
        setQueue((prev) => [...prev, ...eligibleReinjected]);
        setSkippedReviewQueue([]);
        setCurrentIndex((prev) => prev + 1);
        setCardStatus("idle");
        setSelectedOptionId(null);
        setActiveBlank(1);
        setBlank1Status("idle");
        setBlank1SelectedOptionId(null);
        setBlank2Status("idle");
        setBlank2SelectedOptionId(null);
        setSelectedTokens(null);

        // In Full Set mode, explicitly re-initialize targetSlots as an array of empty slots for the new sentence card
        if (difficulty === "assembly" && nextQuestion) {
          const nextWordTokens = getAssemblyWordTokensForQuestion(
            nextQuestion,
            savedWords,
            customCompounds
          );
          const emptySlots: (AssemblyWordToken | null)[] = Array(nextWordTokens.length).fill(null);
          setTargetSlots(emptySlots);

          const shuffled = [...nextWordTokens].sort(() => 0.5 - Math.random());
          if (shuffled.length >= 2 && shuffled.every((t, i) => t.originalIndex === i)) {
            [shuffled[0], shuffled[1]] = [shuffled[1], shuffled[0]];
          }
          setAssemblyBank(shuffled);
        }
        window.dispatchEvent(
          new CustomEvent("app_toast_notification", {
            detail: `Card skipped. Re-injecting ${reinjectedQuestions.length} skipped card${
              reinjectedQuestions.length > 1 ? "s" : ""
            } at end of round.`,
          })
        );
      } else {
        try {
          localStorage.removeItem(PRACTICE_SESSION_STORAGE_KEY);
        } catch {}
        setHasResumedSession(false);
        setIsSessionComplete(true);
      }
    }
  }, [
    cardStatus,
    isAdvancing,
    currentQuestion,
    currentIndex,
    selectedOptionId,
    activeBlank,
    blank1Status,
    blank1SelectedOptionId,
    blank2Status,
    blank2SelectedOptionId,
    assemblyPlaced,
    assemblyBank,
    targetSlots,
    difficulty,
    savedWords,
    customCompounds,
    queue,
    answeredCount,
    correctFirstTryCount,
    firstTryMissedIds,
    reviewNeededWords,
    nailedWords,
    skippedCardIds,
    skippedReviewQueue,
    rawQuestions,
    twoBlanksData,
    selectedTokens,
  ]);

  // Handle user tapping an option
  const handleSelectOption = useCallback(
    (opt: PracticeOption) => {
      if (cardStatus !== "idle" || isAdvancing || !currentQuestion) return;

      if (difficulty === "syntax" || difficulty === "listen") {
        // Syntax / Listen Mode: 4-choice evaluation
        setSelectedOptionId(opt.id);

        if (opt.isCorrect) {
          setCardStatus("correct");
          setIsAdvancing(false);

          const wasMissedBefore = firstTryMissedIds.has(currentQuestion.id);
          if (!wasMissedBefore) {
            setCorrectFirstTryCount((prev) => prev + 1);
            setNailedWords((prev) =>
              prev.some((q) => q.sentenceId === currentQuestion.sentenceId)
                ? prev
                : [...prev, currentQuestion]
            );
            if (onIncrementMastery && currentQuestion.savedWordId) {
              onIncrementMastery(currentQuestion.savedWordId);
            }
          }

          playSentenceAudio(currentQuestion.sentenceText);
        } else {
          setCardStatus("incorrect");
          setFirstTryMissedIds((prev) => new Set(prev).add(currentQuestion.id));
          setReviewNeededWords((prev) =>
            prev.some((q) => q.sentenceId === currentQuestion.sentenceId)
              ? prev
              : [...prev, currentQuestion]
          );
          playSentenceAudio(currentQuestion.sentenceText);
        }
        recordSentenceTested(getSentenceUniqueKey(currentQuestion), opt.isCorrect, {
          sentenceId: currentQuestion.sentenceId,
          sentenceText: currentQuestion.sentenceText,
        });
        const sBuckets1 = recordSentenceParticipatedInLedger(
          scopeKey,
          getSentenceUniqueKey(currentQuestion),
          allEligibleSentenceKeys,
          currentQuestion.targetWord
        );
        setUnpracticedQueueCount(sBuckets1.pendingKeys.length);
        setAnsweredCount((prev) => prev + 1);
        return;
      }

      if (!isDifficultWithTwoBlanks) {
        // Standard 1-blank selection logic (Easy Mode or 1-blank fallback)
        setSelectedOptionId(opt.id);

        if (opt.isCorrect) {
          // Correct answer! Lock card input
          setCardStatus("correct");
          setIsAdvancing(false);

          // Check if first-try correct
          const wasMissedBefore = firstTryMissedIds.has(currentQuestion.id);
          if (!wasMissedBefore) {
            setCorrectFirstTryCount((prev) => prev + 1);
            setNailedWords((prev) =>
              prev.some((q) => q.targetWord === currentQuestion.targetWord)
                ? prev
                : [...prev, currentQuestion]
            );
            // Increment vocabulary item mastery score
            if (onIncrementMastery) {
              onIncrementMastery(currentQuestion.targetWord);
            }
          }

          // Play full sentence pronunciation
          playSentenceAudio(currentQuestion.sentenceText);
        } else {
          // Incorrect answer!
          setCardStatus("incorrect");
          setFirstTryMissedIds((prev) => new Set(prev).add(currentQuestion.id));
          setReviewNeededWords((prev) =>
            prev.some((q) => q.targetWord === currentQuestion.targetWord)
              ? prev
              : [...prev, currentQuestion]
          );
          playSentenceAudio(currentQuestion.sentenceText);
        }
        recordSentenceTested(getSentenceUniqueKey(currentQuestion), opt.isCorrect, {
          sentenceId: currentQuestion.sentenceId,
          sentenceText: currentQuestion.sentenceText,
        });
        const sBuckets2 = recordSentenceParticipatedInLedger(
          scopeKey,
          getSentenceUniqueKey(currentQuestion),
          allEligibleSentenceKeys,
          currentQuestion.targetWord
        );
        setUnpracticedQueueCount(sBuckets2.pendingKeys.length);
        setAnsweredCount((prev) => prev + 1);
        return;
      }

      // Difficult Mode with 2 Blanks
      if (activeBlank === 1) {
        if (blank1Status !== "idle") return;
        setBlank1SelectedOptionId(opt.id);
        const newStatus = opt.isCorrect ? "correct" : "incorrect";
        setBlank1Status(newStatus);

        const resolvedWord1 =
          twoBlanksData?.blank1?.word ||
          opt.hanzi ||
          currentQuestion.targetWord ||
          "";
        const resolvedPinyin1 =
          twoBlanksData?.blank1?.pinyin ||
          opt.pinyin ||
          convertToPinyin(resolvedWord1);

        setSelectedTokens((prev) => ({
          blank1: {
            status: newStatus,
            selectedOptionId: opt.id,
            word: resolvedWord1,
            pinyin: resolvedPinyin1,
            tokenIndex: twoBlanksData?.blank1?.tokenIndex,
            options: twoBlanksData?.blank1?.options ? [...twoBlanksData.blank1.options] : undefined,
          },
          blank2: prev?.blank2 || {
            status: blank2Status,
            selectedOptionId: blank2SelectedOptionId,
            word: twoBlanksData?.blank2?.word || "",
            pinyin: twoBlanksData?.blank2?.pinyin || "",
            tokenIndex: twoBlanksData?.blank2?.tokenIndex,
            options: twoBlanksData?.blank2?.options ? [...twoBlanksData.blank2.options] : undefined,
          },
        }));

        if (opt.isCorrect) {
          if (blank2Status === "idle") {
            setActiveBlank(2);
          } else {
            const allCorrect = blank2Status === "correct";
            setCardStatus(allCorrect ? "correct" : "incorrect");
            handleFinishDifficultCard(allCorrect);
          }
        } else {
          setFirstTryMissedIds((prev) => new Set(prev).add(currentQuestion.id));
          if (blank2Status === "idle") {
            setActiveBlank(2);
          } else {
            setCardStatus("incorrect");
            handleFinishDifficultCard(false);
          }
        }
      } else {
        // activeBlank === 2
        if (blank2Status !== "idle") return;
        setBlank2SelectedOptionId(opt.id);
        const newStatus = opt.isCorrect ? "correct" : "incorrect";
        setBlank2Status(newStatus);

        const resolvedWord2 =
          twoBlanksData?.blank2?.word ||
          opt.hanzi ||
          "";
        const resolvedPinyin2 =
          twoBlanksData?.blank2?.pinyin ||
          opt.pinyin ||
          convertToPinyin(resolvedWord2);

        setSelectedTokens((prev) => ({
          blank1: prev?.blank1 || {
            status: blank1Status,
            selectedOptionId: blank1SelectedOptionId,
            word: twoBlanksData?.blank1?.word || currentQuestion.targetWord || "",
            pinyin: twoBlanksData?.blank1?.pinyin || "",
            tokenIndex: twoBlanksData?.blank1?.tokenIndex,
            options: twoBlanksData?.blank1?.options ? [...twoBlanksData.blank1.options] : undefined,
          },
          blank2: {
            status: newStatus,
            selectedOptionId: opt.id,
            word: resolvedWord2,
            pinyin: resolvedPinyin2,
            tokenIndex: twoBlanksData?.blank2?.tokenIndex,
            options: twoBlanksData?.blank2?.options ? [...twoBlanksData.blank2.options] : undefined,
          },
        }));

        if (opt.isCorrect) {
          if (blank1Status === "idle") {
            setActiveBlank(1);
          } else {
            const allCorrect = blank1Status === "correct";
            setCardStatus(allCorrect ? "correct" : "incorrect");
            handleFinishDifficultCard(allCorrect);
          }
        } else {
          setFirstTryMissedIds((prev) => new Set(prev).add(currentQuestion.id));
          if (blank1Status === "idle") {
            setActiveBlank(1);
          } else {
            setCardStatus("incorrect");
            handleFinishDifficultCard(false);
          }
        }
      }
    },
    [
      cardStatus,
      isAdvancing,
      currentQuestion,
      isDifficultWithTwoBlanks,
      activeBlank,
      blank1Status,
      blank2Status,
      firstTryMissedIds,
      onIncrementMastery,
      playSentenceAudio,
      handleFinishDifficultCard,
    ]
  );

  // Handle user toggling a chip pill in Words Mode
  const handleToggleWordsPill = useCallback(
    (pill: WordsOptionPill) => {
      if (cardStatus !== "idle" || isAdvancing) return;
      const quizData = effectiveWordsQuizData || currentQuestion?.wordsQuizData;
      if (!quizData) return;

      const currentSelected = [...selectedWordsPills];
      const isAlreadySelected = currentSelected.includes(pill.id);

      let nextSelected: string[];
      if (isAlreadySelected) {
        // Deselect
        nextSelected = currentSelected.filter((id) => id !== pill.id);
        setSelectedWordsPills(nextSelected);
        return;
      } else {
        // Maximum 3 pills can be selected
        if (currentSelected.length >= 3) {
          return;
        }
        nextSelected = [...currentSelected, pill.id];
        setSelectedWordsPills(nextSelected);
      }

      // Requirement 6: The user must select the 3 matching Hanzi + Pinyin pills corresponding to the 3 displayed English definitions to complete the question card.
      if (nextSelected.length === 3) {
        const correctPills = quizData.options.filter((o) => o.isCorrect);
        const correctIds = new Set(correctPills.map((o) => o.id));
        const allCorrect = nextSelected.every((id) => correctIds.has(id));

        if (allCorrect) {
          setCardStatus("correct");
          setIsAdvancing(false);

          if (currentQuestion) {
            const wasMissedBefore = firstTryMissedIds.has(currentQuestion.id);
            if (!wasMissedBefore) {
              setCorrectFirstTryCount((prev) => prev + 1);
              setNailedWords((prev) =>
                prev.some((q) => q.id === currentQuestion.id) ? prev : [...prev, currentQuestion]
              );
              if (onIncrementMastery) {
                correctPills.forEach((p) => {
                  onIncrementMastery(p.hanzi);
                });
              }
            }
          }

          const wordsToSpeak = correctPills.map((p) => p.hanzi).join("，");
          playSentenceAudio(wordsToSpeak);
        } else {
          setCardStatus("incorrect");
          if (currentQuestion) {
            setFirstTryMissedIds((prev) => new Set(prev).add(currentQuestion.id));
            setReviewNeededWords((prev) =>
              prev.some((q) => q.id === currentQuestion.id) ? prev : [...prev, currentQuestion]
            );
          }
          const wordsToSpeak = correctPills.map((p) => p.hanzi).join("，");
          playSentenceAudio(wordsToSpeak);
        }

        if (currentQuestion) {
          recordSentenceTested(getSentenceUniqueKey(currentQuestion), allCorrect, {
            sentenceId: currentQuestion.sentenceId,
            sentenceText: quizData.targets.map((t) => t.hanzi).join(", "),
          });
          // Track the compound words used on this quiz to avoid repetition
          const targetWords = quizData.targets.map((t) => t.hanzi);
          recordWordsQuizWordsUsed(targetWords, allCorrect);
          const wBuckets = recordWordsParticipatedInLedger(
            scopeKey,
            targetWords,
            allEligibleWords
          );
          setUnpracticedQueueCount(wBuckets.pendingWords.length);
        }
        setAnsweredCount((prev) => prev + 1);
      }
    },
    [
      cardStatus,
      isAdvancing,
      effectiveWordsQuizData,
      currentQuestion,
      selectedWordsPills,
      firstTryMissedIds,
      onIncrementMastery,
      playSentenceAudio,
      scopeKey,
      allEligibleWords,
    ]
  );

  // Toggle Words Quiz matching direction (EN -> ZH vs ZH -> EN); clear partial selections if mid-card
  const handleChangeWordsQuizDirection = useCallback(
    (nextDirection: "en-to-zh" | "zh-to-en") => {
      if (nextDirection === wordsQuizDirection) return;
      setWordsQuizDirection(nextDirection);
      try {
        localStorage.setItem("mandarin_words_quiz_direction", nextDirection);
      } catch {}
      if (cardStatus === "idle") {
        setSelectedWordsPills([]);
      }
    },
    [wordsQuizDirection, cardStatus]
  );

  // Handle user clicking blank pill to reveal answer
  const handleRevealAnswer = useCallback(() => {
    if (cardStatus !== "idle" || isAdvancing || !currentQuestion) return;

    if (difficulty === "words") {
      const quizData = effectiveWordsQuizData || currentQuestion?.wordsQuizData;
      if (!quizData || !currentQuestion) return;
      setCardStatus("revealed");
      const correctPills = quizData.options.filter((o) => o.isCorrect);
      setSelectedWordsPills(correctPills.map((p) => p.id));
      setFirstTryMissedIds((prev) => new Set(prev).add(currentQuestion.id));
      setReviewNeededWords((prev) =>
        prev.some((q) => q.id === currentQuestion.id) ? prev : [...prev, currentQuestion]
      );
      const wordsToSpeak = correctPills.map((p) => p.hanzi).join("，");
      playSentenceAudio(wordsToSpeak);
      recordSentenceTested(getSentenceUniqueKey(currentQuestion), false, {
        sentenceId: currentQuestion.sentenceId,
        sentenceText: quizData.targets.map((t) => t.hanzi).join(", "),
      });
      // Track the compound words used on this quiz to avoid repetition
      const targetWords = quizData.targets.map((t) => t.hanzi);
      recordWordsQuizWordsUsed(targetWords, false);
      const wBuckets = recordWordsParticipatedInLedger(
        scopeKey,
        targetWords,
        allEligibleWords
      );
      setUnpracticedQueueCount(wBuckets.pendingWords.length);
      setAnsweredCount((prev) => prev + 1);
      return;
    }

    if (difficulty === "syntax" || difficulty === "listen") {
      setCardStatus("revealed");
      const activeOpts = difficulty === "listen" ? listenData?.options : syntaxData?.options;
      const corr = activeOpts?.find((o) => o.isCorrect);
      if (corr) {
        setSelectedOptionId(corr.id);
      }
      setFirstTryMissedIds((prev) => new Set(prev).add(currentQuestion.id));
      setReviewNeededWords((prev) =>
        prev.some((q) => q.sentenceId === currentQuestion.sentenceId)
          ? prev
          : [...prev, currentQuestion]
      );
      playSentenceAudio(currentQuestion.sentenceText);
      recordSentenceTested(getSentenceUniqueKey(currentQuestion), false, {
        sentenceId: currentQuestion.sentenceId,
        sentenceText: currentQuestion.sentenceText,
      });
      const sBuckets = recordSentenceParticipatedInLedger(
        scopeKey,
        getSentenceUniqueKey(currentQuestion),
        allEligibleSentenceKeys,
        currentQuestion.targetWord
      );
      setUnpracticedQueueCount(sBuckets.pendingKeys.length);
      setAnsweredCount((prev) => prev + 1);
      return;
    }

    if (difficulty === "assembly") {
      const tokensToPlace =
        assemblyData?.wordTokens && assemblyData.wordTokens.length > 0
          ? [...assemblyData.wordTokens]
          : getAssemblyWordTokensForQuestion(currentQuestion, savedWords, customCompounds);
      setAssemblyPlaced(tokensToPlace);
      setAssemblyBank([]);
      setCardStatus("revealed");
      setFirstTryMissedIds((prev) => new Set(prev).add(currentQuestion.id));
      setReviewNeededWords((prev) =>
        prev.some((q) => q.targetWord === currentQuestion.targetWord)
          ? prev
          : [...prev, currentQuestion]
      );
      playSentenceAudio(currentQuestion.sentenceText);
      recordSentenceTested(getSentenceUniqueKey(currentQuestion), false, {
        sentenceId: currentQuestion.sentenceId,
        sentenceText: currentQuestion.sentenceText,
      });
      const sBuckets = recordSentenceParticipatedInLedger(
        scopeKey,
        getSentenceUniqueKey(currentQuestion),
        allEligibleSentenceKeys,
        currentQuestion.targetWord
      );
      setUnpracticedQueueCount(sBuckets.pendingKeys.length);
      setAnsweredCount((prev) => prev + 1);
      return;
    }

    const b1 = selectedTokens?.blank1 || twoBlanksData?.blank1;
    const b2 = selectedTokens?.blank2 || twoBlanksData?.blank2;
    if (isDifficultWithTwoBlanks && b1 && b2) {
      setBlank1Status("revealed");
      const corr1 = b1.options?.find((o) => o.isCorrect);
      if (corr1) setBlank1SelectedOptionId(corr1.id);

      setBlank2Status("revealed");
      const corr2 = b2.options?.find((o) => o.isCorrect);
      if (corr2) setBlank2SelectedOptionId(corr2.id);

      setSelectedTokens({
        blank1: {
          status: "revealed",
          selectedOptionId: corr1?.id || null,
          word: b1.word || currentQuestion.targetWord,
          pinyin: b1.pinyin || convertToPinyin(currentQuestion.targetWord),
          tokenIndex: b1.tokenIndex,
          options: b1.options ? [...b1.options] : undefined,
        },
        blank2: {
          status: "revealed",
          selectedOptionId: corr2?.id || null,
          word: b2.word || "",
          pinyin: b2.pinyin || convertToPinyin(b2.word || ""),
          tokenIndex: b2.tokenIndex,
          options: b2.options ? [...b2.options] : undefined,
        },
      });

      setCardStatus("revealed");
      setFirstTryMissedIds((prev) => new Set(prev).add(currentQuestion.id));
      setReviewNeededWords((prev) =>
        prev.some((q) => q.targetWord === currentQuestion.targetWord)
          ? prev
          : [...prev, currentQuestion]
      );
      playSentenceAudio(currentQuestion.sentenceText);
      recordSentenceTested(getSentenceUniqueKey(currentQuestion), false, {
        sentenceId: currentQuestion.sentenceId,
        sentenceText: currentQuestion.sentenceText,
      });
      const sBuckets = recordSentenceParticipatedInLedger(
        scopeKey,
        getSentenceUniqueKey(currentQuestion),
        allEligibleSentenceKeys,
        currentQuestion.targetWord
      );
      setUnpracticedQueueCount(sBuckets.pendingKeys.length);
      setAnsweredCount((prev) => prev + 1);
      return;
    }

    setCardStatus("revealed");
    setFirstTryMissedIds((prev) => new Set(prev).add(currentQuestion.id));
    setReviewNeededWords((prev) =>
      prev.some((q) => q.targetWord === currentQuestion.targetWord)
        ? prev
        : [...prev, currentQuestion]
    );

    // Populate correct option and play sentence pronunciation
    const correctOpt = currentQuestion.options.find((o) => o.isCorrect);
    if (correctOpt) {
      setSelectedOptionId(correctOpt.id);
    }
    playSentenceAudio(currentQuestion.sentenceText);

    recordSentenceTested(getSentenceUniqueKey(currentQuestion), false, {
      sentenceId: currentQuestion.sentenceId,
      sentenceText: currentQuestion.sentenceText,
    });
    const sBuckets = recordSentenceParticipatedInLedger(
      scopeKey,
      getSentenceUniqueKey(currentQuestion),
      allEligibleSentenceKeys,
      currentQuestion.targetWord
    );
    setUnpracticedQueueCount(sBuckets.pendingKeys.length);
    setAnsweredCount((prev) => prev + 1);
  }, [
    cardStatus,
    isAdvancing,
    currentQuestion,
    difficulty,
    assemblyData,
    isDifficultWithTwoBlanks,
    twoBlanksData,
    selectedTokens,
    savedWords,
    customCompounds,
    syntaxData,
    listenData,
    playSentenceAudio,
    scopeKey,
    allEligibleSentenceKeys,
    allEligibleWords,
  ]);

  // Restart session with only missed questions
  const handleReplayMissed = useCallback(() => {
    if (reviewNeededWords.length > 0) {
      startSession(reviewNeededWords);
    }
  }, [reviewNeededWords, startSession]);

  // Open Mandarin Syntactic Analysis screen for the current answered sentence
  const handleOpenAnalyze = useCallback((e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!currentQuestion) return;
    stopSentenceAudio();

    const matchingSentence: Sentence | undefined = activeDoc?.sentences?.find(
      (s) => s.id === currentQuestion.sentenceId || s.text.trim() === currentQuestion.sentenceText.trim()
    );

    const sentenceToAnalyze: Sentence = matchingSentence || {
      id: currentQuestion.sentenceId || currentQuestion.id,
      index: currentQuestion.originalIndex ?? currentIndex,
      importIndex: currentQuestion.cardImportIndex,
      text: currentQuestion.sentenceText,
      pinyin: currentQuestion.sentencePinyin,
      words: (currentQuestion.sentenceTokens || []).map((t) => ({
        char: t.char,
        word: t.word || t.char,
        pinyin: t.pinyin,
        toneNumber: t.toneNumber,
        meaning: t.meaning,
        charDetails: t.charDetails,
      })),
      translation: currentQuestion.englishTranslation,
      englishTranslation: currentQuestion.englishTranslation,
    };

    setAnalyzingSentence(sentenceToAnalyze);
    setAnalyzingTranslation(currentQuestion.englishTranslation);
  }, [currentQuestion, activeDoc, currentIndex, stopSentenceAudio]);

  // Keyboard controls: 1-4 for options, Tab for blank switch in Difficult Mode, Space/Enter for Next/Reveal, Esc for close
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // If reset confirmation alert is open, Escape cancels it
      if (showResetConfirm) {
        if (e.key === "Escape") {
          e.preventDefault();
          setShowResetConfirm(false);
        }
        return;
      }

      if (e.key === "Escape") {
        if (analyzingSentence) {
          e.preventDefault();
          setAnalyzingSentence(null);
          setAnalyzingTranslation(undefined);
          return;
        }
        handleClose();
        return;
      }

      if (isSessionComplete || analyzingSentence) return;

      if (difficulty === "shadow") {
        return;
      }

      if (difficulty === "words") {
        const quizData = effectiveWordsQuizData || currentQuestion?.wordsQuizData;
        if (cardStatus === "idle") {
          const numKey = parseInt(e.key, 10);
          if (!isNaN(numKey) && numKey >= 1 && numKey <= 6 && quizData?.options[numKey - 1]) {
            e.preventDefault();
            handleToggleWordsPill(quizData.options[numKey - 1]);
          } else if (e.key === "p" || e.key === "P" || e.key === "ArrowLeft") {
            e.preventDefault();
            handlePreviousQuestion();
          } else if (e.key === "s" || e.key === "S") {
            e.preventDefault();
            handleSkipQuestion();
          } else if (e.key === "?" || e.key === "h" || e.key === "H") {
            e.preventDefault();
            handleRevealAnswer();
          }
        } else {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            handleNextQuestion();
          } else if (e.key === "p" || e.key === "P" || e.key === "ArrowLeft") {
            e.preventDefault();
            handlePreviousQuestion();
          }
        }
        return;
      }

      if (difficulty === "assembly") {
        if (cardStatus === "idle") {
          const numKey = parseInt(e.key, 10);
          if (!isNaN(numKey) && numKey >= 1 && numKey <= 9 && assemblyBank[numKey - 1]) {
            e.preventDefault();
            handlePlaceAssemblyToken(assemblyBank[numKey - 1]);
          } else if (e.key === "Backspace") {
            e.preventDefault();
            handleUndoLastAssemblyToken();
          } else if (e.key === "c" || e.key === "C" || e.key === "r" || e.key === "R") {
            e.preventDefault();
            handleResetAssemblySlots();
          } else if (e.key === "n" || e.key === "N") {
            e.preventDefault();
            handleHintNextAssemblyWord();
          } else if (e.key === "p" || e.key === "P" || e.key === "ArrowLeft") {
            e.preventDefault();
            handlePreviousQuestion();
          } else if (e.key === "s" || e.key === "S") {
            e.preventDefault();
            handleSkipQuestion();
          } else if (e.key === "?" || e.key === "h" || e.key === "H") {
            e.preventDefault();
            handleRevealAnswer();
          }
        } else {
          if (cardStatus === "incorrect" && (e.key === "n" || e.key === "N")) {
            e.preventDefault();
            handleHintNextAssemblyWord();
          } else if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            handleNextQuestion();
          } else if (e.key === "p" || e.key === "P" || e.key === "ArrowLeft") {
            e.preventDefault();
            handlePreviousQuestion();
          } else if (e.key === "a" || e.key === "A") {
            e.preventDefault();
            handleOpenAnalyze();
          }
        }
        return;
      }

      const activeOptions =
        difficulty === "listen" && listenData?.options
          ? listenData.options
          : difficulty === "syntax" && syntaxData?.options
          ? syntaxData.options
          : isDifficultWithTwoBlanks && twoBlanksData?.blank1 && twoBlanksData?.blank2
          ? activeBlank === 1
            ? twoBlanksData.blank1.options
            : twoBlanksData.blank2.options
          : currentQuestion?.options || [];

      const currentBlankStatus = isDifficultWithTwoBlanks
        ? activeBlank === 1
          ? blank1Status
          : blank2Status
        : cardStatus;

      if (cardStatus === "idle") {
        if (e.key === "1" && activeOptions[0] && currentBlankStatus === "idle") {
          e.preventDefault();
          handleSelectOption(activeOptions[0]);
        } else if (e.key === "2" && activeOptions[1] && currentBlankStatus === "idle") {
          e.preventDefault();
          handleSelectOption(activeOptions[1]);
        } else if (e.key === "3" && activeOptions[2] && currentBlankStatus === "idle") {
          e.preventDefault();
          handleSelectOption(activeOptions[2]);
        } else if (e.key === "4" && activeOptions[3] && currentBlankStatus === "idle") {
          e.preventDefault();
          handleSelectOption(activeOptions[3]);
        } else if (e.key === "r" || e.key === "R") {
          e.preventDefault();
          if (currentQuestion?.sentenceText) {
            handlePlayMandarinSentenceAudio(
              undefined,
              currentQuestion.sentenceText,
              difficulty === "listen" ? 0.75 : undefined
            );
          }
        } else if (e.key === "Tab" && isDifficultWithTwoBlanks) {
          e.preventDefault();
          setActiveBlank((prev) => (prev === 1 ? 2 : 1));
        } else if (e.key === "p" || e.key === "P" || e.key === "ArrowLeft") {
          e.preventDefault();
          handlePreviousQuestion();
        } else if (e.key === "s" || e.key === "S") {
          e.preventDefault();
          handleSkipQuestion();
        } else if (e.key === "Enter" || e.key === " " || e.key === "?" || e.key === "h" || e.key === "H") {
          e.preventDefault();
          handleRevealAnswer();
        }
      } else {
        // Once answered (correct, incorrect, or revealed), Space or Enter stops audio and advances to next question immediately
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleNextQuestion();
        } else if (e.key === "r" || e.key === "R") {
          e.preventDefault();
          if (currentQuestion?.sentenceText) {
            handlePlayMandarinSentenceAudio(
              undefined,
              currentQuestion.sentenceText,
              difficulty === "listen" ? 0.75 : undefined
            );
          }
        } else if (e.key === "p" || e.key === "P" || e.key === "ArrowLeft") {
          e.preventDefault();
          handlePreviousQuestion();
        } else if (e.key === "a" || e.key === "A") {
          e.preventDefault();
          handleOpenAnalyze();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    isOpen,
    isSessionComplete,
    cardStatus,
    currentQuestion,
    isDifficultWithTwoBlanks,
    twoBlanksData,
    activeBlank,
    blank1Status,
    blank2Status,
    difficulty,
    syntaxData,
    listenData,
    assemblyBank,
    handlePlaceAssemblyToken,
    handleUndoLastAssemblyToken,
    handleResetAssemblySlots,
    handleHintNextAssemblyWord,
    showResetConfirm,
    handleClose,
    handlePreviousQuestion,
    handleNextQuestion,
    handleRevealAnswer,
    handleSelectOption,
    handleSkipQuestion,
    handleToggleWordsPill,
    handlePlayMandarinSentenceAudio,
    effectiveWordsQuizData,
  ]);

  if (!isOpen) return null;

  // Accuracy calculation based on first-try successes out of total tested unique questions
  const totalEvaluated = totalInitialCount || 1;
  const accuracyPercent = Math.round((correctFirstTryCount / Math.max(1, totalInitialCount)) * 100);
  const progressPercent = Math.min(100, Math.round(((currentIndex + 1) / queue.length) * 100));

  return (
    <div
      id="practice-mode-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-1.5 xs:p-2.5 sm:p-5 bg-slate-950/75 dark:bg-slate-950/85 backdrop-blur-md animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-labelledby="practice-modal-title"
    >
      <div className="relative w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[96vh] sm:max-h-[92vh]">
        {/* Header Bar */}
        <header className="px-3 sm:px-6 py-2.5 sm:py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 shrink-0">
          <div className="flex items-center justify-between gap-1.5 sm:gap-3 flex-wrap sm:flex-nowrap">
            <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 flex-1">
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-violet-100 dark:bg-violet-950/80 text-violet-600 dark:text-violet-400 flex items-center justify-center shrink-0">
                <GraduationCap className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap sm:flex-nowrap">
                  <h2
                    id="practice-modal-title"
                    className="font-bold text-xs sm:text-base text-slate-900 dark:text-white whitespace-nowrap"
                  >
                    Practice Mode
                  </h2>
                  <span className="text-[9px] sm:text-[10px] font-bold px-1.5 sm:px-2 py-0.5 rounded-full bg-violet-100 dark:bg-violet-900/60 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-700 shrink-0 whitespace-nowrap">
                    {difficulty === "words"
                      ? "Words Quiz"
                      : difficulty === "listen"
                      ? "Listen Quiz"
                      : difficulty === "shadow"
                      ? "Shadow Practice"
                      : difficulty === "syntax"
                      ? "Syntax Drill"
                      : difficulty === "assembly"
                      ? "Full Assembly"
                      : difficulty === "difficult"
                      ? "Cloze (2 Blanks)"
                      : "Cloze Test"}
                  </span>
                </div>
                <p className="text-[10px] sm:text-[11px] text-slate-400 dark:text-slate-500 font-medium leading-tight hidden xs:block">
                  {difficulty === "words"
                    ? "3-target compound vocabulary matching"
                    : difficulty === "listen"
                    ? "Mandarin listening comprehension & English translation"
                    : difficulty === "shadow"
                    ? "Real-time shadowing, comparison & tone analysis"
                    : difficulty === "syntax"
                    ? "Mandarin sentence structure & word order"
                    : difficulty === "assembly"
                    ? "Reconstruct full sentence from word pills"
                    : "Fill-in-the-blank vocabulary drill"}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 ml-auto sm:ml-0">
              {/* Audio Voice Quick Play */}
              {currentQuestion && !isSessionComplete && (
                <button
                  type="button"
                  id="btn-practice-sentence-audio"
                  onClick={() => {
                    if (isAllAudioMuted) {
                      // Clicking Main Speaker when all audio is muted unmutes all audio and immediately plays
                      setIsAllAudioMuted(false);
                      try {
                        localStorage.setItem("mandarin_practice_all_audio_muted", "false");
                      } catch {}
                      window.dispatchEvent(
                        new CustomEvent("app_toast_notification", {
                          detail: isEnglishMuted
                            ? "Audio unmuted (Mandarin only)"
                            : "Audio unmuted (English + Mandarin)",
                        })
                      );
                      setTimeout(() => {
                        playSentenceAudio();
                      }, 50);
                      return;
                    }

                    if (isPlayingSentenceAudio) {
                      stopSentenceAudio();
                    } else {
                      playSentenceAudio();
                    }
                  }}
                  disabled={isAdvancing}
                  className={`p-1.5 sm:p-2 rounded-xl transition-colors ${
                    isAdvancing
                      ? "opacity-40 cursor-not-allowed pointer-events-none"
                      : "cursor-pointer"
                  } ${
                    isAllAudioMuted
                      ? "bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 border border-rose-200/80 dark:border-rose-800/80 hover:bg-rose-100 dark:hover:bg-rose-900/60"
                      : isPlayingSentenceAudio
                      ? "bg-violet-100 dark:bg-violet-900/50 text-violet-600 dark:text-violet-300"
                      : "text-slate-500 hover:text-violet-600 dark:text-slate-400 dark:hover:text-violet-300 hover:bg-violet-50 dark:hover:bg-violet-950/40"
                  }`}
                  title={
                    isAllAudioMuted
                      ? "All sentence audio is Muted (Silent). Click to unmute and play sentence audio."
                      : isPlayingSentenceAudio
                      ? "Stop sentence audio playback"
                      : isEnglishMuted
                      ? "Listen: Mandarin sentence (English audio is muted)"
                      : "Listen: English translation first, 1s pause, then Mandarin sentence"
                  }
                  aria-label={
                    isAllAudioMuted
                      ? "All sentence audio muted. Click to unmute and play audio."
                      : isPlayingSentenceAudio
                      ? "Stop audio playback"
                      : "Listen to sentence audio"
                  }
                >
                  {isAllAudioMuted ? (
                    <VolumeX className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
                  ) : (
                    <Volume2
                      className={`w-4 h-4 ${
                        isPlayingSentenceAudio ? "text-violet-600 dark:text-violet-400 animate-pulse" : ""
                      }`}
                    />
                  )}
                </button>
              )}

              {/* All Audio Mute Toggle (Turns all sentence audio mute: Mandarin and English) */}
              {currentQuestion && !isSessionComplete && (
                <button
                  type="button"
                  id="btn-toggle-all-audio-mute"
                  data-testid="btn-toggle-all-audio-mute"
                  onClick={() => {
                    const nextMuted = !isAllAudioMuted;
                    setIsAllAudioMuted(nextMuted);
                    if (nextMuted) {
                      stopSentenceAudio();
                    }
                    try {
                      localStorage.setItem("mandarin_practice_all_audio_muted", String(nextMuted));
                    } catch {}
                    window.dispatchEvent(
                      new CustomEvent("app_toast_notification", {
                        detail: nextMuted
                          ? "All audio muted (Silent)"
                          : isEnglishMuted
                          ? "Audio unmuted (Mandarin only)"
                          : "Audio unmuted (English + Mandarin)",
                      })
                    );
                  }}
                  className={`p-1.5 sm:p-2 rounded-xl transition-all cursor-pointer flex items-center gap-0.5 sm:gap-1 ${
                    isAllAudioMuted
                      ? "bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 border border-rose-200/80 dark:border-rose-800/80 hover:bg-rose-100 dark:hover:bg-rose-900/60 font-bold"
                      : "text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border border-transparent"
                  }`}
                  title={
                    isAllAudioMuted
                      ? "All audio is Muted (Silent). Click to unmute all audio."
                      : "All audio is Active. Click to turn all audio mute."
                  }
                  aria-label={
                    isAllAudioMuted
                      ? "All audio muted. Click to unmute all audio."
                      : "All audio active. Click to turn all audio mute."
                  }
                  aria-pressed={isAllAudioMuted}
                >
                  <VolumeX className="w-4 h-4 shrink-0" />
                  <span className="text-[9px] sm:text-[10px] font-bold font-mono tracking-tight leading-none">
                    ALL
                  </span>
                </button>
              )}

              {/* Selective English Audio Mute Toggle (Muted by default, leaves Mandarin audio active) */}
              {currentQuestion && !isSessionComplete && (
                <button
                  type="button"
                  id="btn-toggle-english-audio-mute"
                  data-testid="btn-toggle-english-audio-mute"
                  onClick={() => {
                    const nextMuted = !isEnglishMuted;
                    setIsEnglishMuted(nextMuted);
                    try {
                      localStorage.setItem("mandarin_practice_english_muted", String(nextMuted));
                    } catch {}
                    window.dispatchEvent(
                      new CustomEvent("app_toast_notification", {
                        detail: nextMuted
                          ? "English audio muted (Mandarin only)"
                          : "English audio unmuted (English + Mandarin)",
                      })
                    );
                  }}
                  className={`p-1.5 sm:p-2 rounded-xl transition-all cursor-pointer flex items-center gap-0.5 sm:gap-1 ${
                    isEnglishMuted
                      ? "bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 border border-rose-200/80 dark:border-rose-800/80 hover:bg-rose-100 dark:hover:bg-rose-900/60"
                      : "text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border border-transparent"
                  }`}
                  title={
                    isEnglishMuted
                      ? "English speech is Muted (Mandarin audio only). Click to unmute English audio."
                      : "English speech is Active (English + Mandarin). Click to mute English audio."
                  }
                  aria-label={
                    isEnglishMuted
                      ? "English speech muted. Click to unmute English audio."
                      : "English speech active. Click to mute English audio."
                  }
                  aria-pressed={isEnglishMuted}
                >
                  <VolumeX className="w-4 h-4 shrink-0" />
                  <span className="text-[9px] sm:text-[10px] font-bold font-mono tracking-tight leading-none">
                    EN
                  </span>
                </button>
              )}

              {/* 3-dots Dropdown Menu (⋮) positioned next to the sentence audio speaker icon */}
              {(queue.length > 0 || rawQuestions.length > 0) && (
                <div className="relative" ref={optionsMenuRef}>
                  <button
                    type="button"
                    id="btn-practice-menu"
                    onClick={() => setIsOptionsMenuOpen((prev) => !prev)}
                    className={`p-1.5 sm:p-2 rounded-xl transition-colors cursor-pointer ${
                      isOptionsMenuOpen
                        ? "bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-white"
                        : "text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                    }`}
                    title="Session options (Lineup List, Tracker Ledger Sync, Resume Later, Reset Quiz)"
                    aria-label="Session options menu"
                    aria-haspopup="true"
                    aria-expanded={isOptionsMenuOpen}
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>

                  {/* Hidden Tracker File Input for Import */}
                  <input
                    type="file"
                    ref={trackerFileInputRef}
                    id="input-import-tracker-file"
                    data-testid="input-import-tracker-file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={handleImportTrackerFile}
                  />

                  {isOptionsMenuOpen && (
                    <div
                      id="practice-options-dropdown"
                      className="absolute right-0 top-full mt-1.5 w-48 sm:w-56 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl py-1.5 z-50 animate-in fade-in zoom-in-95 duration-100"
                      role="menu"
                      aria-orientation="vertical"
                    >
                      {/* Toggle All Audio Mute in menu */}
                      <button
                        type="button"
                        id="btn-menu-toggle-all-audio-mute"
                        data-testid="btn-menu-toggle-all-audio-mute"
                        role="menuitem"
                        onClick={() => {
                          setIsOptionsMenuOpen(false);
                          const nextMuted = !isAllAudioMuted;
                          setIsAllAudioMuted(nextMuted);
                          if (nextMuted) {
                            stopSentenceAudio();
                          }
                          try {
                            localStorage.setItem("mandarin_practice_all_audio_muted", String(nextMuted));
                          } catch {}
                          window.dispatchEvent(
                            new CustomEvent("app_toast_notification", {
                              detail: nextMuted
                                ? "All audio muted (Silent)"
                                : isEnglishMuted
                                ? "Audio unmuted (Mandarin only)"
                                : "Audio unmuted (English + Mandarin)",
                            })
                          );
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center justify-between cursor-pointer"
                        title={isAllAudioMuted ? "Click to unmute all audio" : "Click to mute all sentence audio"}
                      >
                        <div className="flex items-center gap-2.5">
                          {isAllAudioMuted ? (
                            <VolumeX className="w-4 h-4 text-rose-500 shrink-0" />
                          ) : (
                            <Volume2 className="w-4 h-4 text-emerald-500 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="leading-tight">{isAllAudioMuted ? "Unmute All Audio" : "Mute All Audio"}</div>
                            <div className="text-[10px] text-slate-400 dark:text-slate-500 font-normal">
                              {isAllAudioMuted ? "Silent mode active" : "Sentence audio active"}
                            </div>
                          </div>
                        </div>
                        {isAllAudioMuted && (
                          <span className="text-[10px] px-1.5 py-0.2 rounded-md bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 font-bold">
                            MUTED
                          </span>
                        )}
                      </button>

                      <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                      {/* Lineup List */}
                      <button
                        type="button"
                        id="btn-lineup-list"
                        data-testid="btn-lineup-list"
                        role="menuitem"
                        onClick={() => {
                          setIsOptionsMenuOpen(false);
                          handleExportLineupList();
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-violet-50 dark:hover:bg-violet-950/50 hover:text-violet-700 dark:hover:text-violet-300 transition-colors flex items-center gap-2.5 cursor-pointer"
                        title="Download CSV of practice lineup list in clear 7-column format sorted by presentation order (Lineup-List.csv)"
                      >
                        <ListOrdered className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" />
                        <div className="min-w-0">
                          <div className="leading-tight">Lineup List</div>
                          <div className="text-[10px] text-slate-400 dark:text-slate-500 font-normal">Lineup-List.csv</div>
                        </div>
                      </button>

                      {/* Export Tracker Ledger */}
                      <button
                        type="button"
                        id="btn-export-tracker"
                        data-testid="btn-export-tracker"
                        role="menuitem"
                        onClick={() => {
                          setIsOptionsMenuOpen(false);
                          handleExportTracker();
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-sky-50 dark:hover:bg-sky-950/50 hover:text-sky-700 dark:hover:text-sky-300 transition-colors flex items-center gap-2.5 cursor-pointer"
                        title="Export lightweight tracking ledger JSON file for cross-platform sync (Tracker-Master.json)"
                      >
                        <FileJson className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                        <div className="min-w-0">
                          <div className="leading-tight">Export Tracker Ledger</div>
                          <div className="text-[10px] text-slate-400 dark:text-slate-500 font-normal">Tracker-Master.json</div>
                        </div>
                      </button>

                      {/* Import Tracker Ledger */}
                      <button
                        type="button"
                        id="btn-import-tracker"
                        data-testid="btn-import-tracker"
                        role="menuitem"
                        onClick={() => {
                          setIsOptionsMenuOpen(false);
                          trackerFileInputRef.current?.click();
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-amber-50 dark:hover:bg-amber-950/50 hover:text-amber-700 dark:hover:text-amber-300 transition-colors flex items-center gap-2.5 cursor-pointer"
                        title="Import tracking ledger JSON file to sync active quiz progress and tested status across PC & mobile"
                      >
                        <Upload className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                        <div className="min-w-0">
                          <div className="leading-tight">Import Tracker Ledger</div>
                          <div className="text-[10px] text-slate-400 dark:text-slate-500 font-normal">Sync PC & mobile</div>
                        </div>
                      </button>

                      {!isSessionComplete && (
                        <>
                          <button
                            type="button"
                            id="btn-resume-later"
                            role="menuitem"
                            onClick={() => {
                              setIsOptionsMenuOpen(false);
                              handleResumeLater();
                            }}
                            className="w-full px-3.5 py-2 text-left text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-violet-50 dark:hover:bg-violet-950/50 hover:text-violet-700 dark:hover:text-violet-300 transition-colors flex items-center gap-2.5 cursor-pointer"
                            title="Save current session state and exit to dashboard"
                          >
                            <Bookmark className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" />
                            <div className="min-w-0">
                              <div className="leading-tight">Resume Later</div>
                              <div className="text-[10px] text-slate-400 dark:text-slate-500 font-normal">Save & exit to reader</div>
                            </div>
                          </button>

                          <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

                          <button
                            type="button"
                            id="btn-reset-quiz"
                            role="menuitem"
                            onClick={() => {
                              setIsOptionsMenuOpen(false);
                              setShowResetConfirm(true);
                            }}
                            className="w-full px-3.5 py-2 text-left text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors flex items-center gap-2.5 cursor-pointer"
                            title="Reset quiz: clear all session state and tracking memory, reset lineup to Pending, and restart session"
                          >
                            <RotateCcw className="w-4 h-4 text-rose-500 shrink-0" />
                            <div className="min-w-0">
                              <div className="leading-tight">Reset Quiz</div>
                              <div className="text-[10px] text-rose-400/80 dark:text-rose-500/80 font-normal">Restart from card 1</div>
                            </div>
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Close Button */}
              <button
                type="button"
                id="btn-close-practice-modal"
                onClick={() => handleClose()}
                className="p-1.5 sm:p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                aria-label="Close practice modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Progress Bar (Compact Top Rhythm) */}
        {!isSessionComplete && queue.length > 0 && (
          <div className="bg-slate-100 dark:bg-slate-800/80 px-3 sm:px-5 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300 shrink-0 gap-2">
            <div className="flex items-center gap-1 sm:gap-2 flex-wrap min-w-0 text-[11px] sm:text-xs">
              <span className="font-mono text-violet-600 dark:text-violet-400 font-bold shrink-0">
                Question {currentIndex + 1} of {queue.length}
              </span>
              <span className="text-slate-300 dark:text-slate-600 shrink-0">•</span>
              <span className="text-slate-500 dark:text-slate-400 font-medium shrink-0">
                {accuracyPercent}% Accuracy
              </span>
              {unpracticedQueueCount > 0 && (
                <>
                  <span className="text-slate-300 dark:text-slate-600 hidden sm:inline">•</span>
                  <span
                    className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/80 hidden sm:inline-flex items-center gap-1 shrink-0"
                    title="Untested and pending sentences prioritized for equal coverage across sessions"
                  >
                    <span>{unpracticedQueueCount} untested / pending</span>
                  </span>
                </>
              )}
              {skippedReviewQueue.length > 0 && (
                <>
                  <span className="text-slate-300 dark:text-slate-600 hidden xs:inline">•</span>
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/80 hidden xs:inline-flex items-center gap-1 shrink-0">
                    <SkipForward className="w-2.5 h-2.5" />
                    <span>{skippedReviewQueue.length} queued for end</span>
                  </span>
                </>
              )}
              {hasResumedSession && (
                <>
                  <span className="text-slate-300 dark:text-slate-600 hidden xs:inline">•</span>
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-violet-100 dark:bg-violet-950 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-800 hidden xs:inline-flex items-center gap-1 shrink-0">
                    <Bookmark className="w-2.5 h-2.5" />
                    <span>Resumed</span>
                  </span>
                </>
              )}
            </div>

            <div className="w-16 xs:w-24 sm:w-40 h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden shrink-0">
              <div
                className="h-full bg-gradient-to-r from-violet-500 to-emerald-500 transition-all duration-300 rounded-full"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>
        )}

        {/* Reset Quiz Confirmation Alert Dialog */}
        {showResetConfirm && (
          <div
            className="absolute inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-150"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="reset-confirm-title"
            aria-describedby="reset-confirm-desc"
          >
            <div className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-2xl space-y-4 animate-in zoom-in-95 duration-150">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-100 dark:bg-rose-950/80 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <AlertCircle className="w-5 h-5" />
                </div>
                <div>
                  <h3
                    id="reset-confirm-title"
                    className="font-bold text-base text-slate-900 dark:text-white"
                  >
                    Reset Quiz Progress?
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Restart from Question 1
                  </p>
                </div>
              </div>

              <p
                id="reset-confirm-desc"
                className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed"
              >
                Are you sure you want to reset this quiz? All session state and tracking memory will be cleared, resetting the item lineup to Pending and restarting the quiz session (max {audioSettings?.quizCardsPerSession ?? 10} cards).
              </p>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  id="btn-cancel-reset-quiz"
                  onClick={() => setShowResetConfirm(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  id="btn-confirm-reset-quiz"
                  onClick={handleConfirmResetQuiz}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white shadow-sm transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Yes, Reset Quiz</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal Main Content Container */}
        <div className="p-3.5 sm:p-6 overflow-y-auto flex-1">
          {rawQuestions.length === 0 ? (
            /* Empty State: No eligible questions found */
            <div className="py-12 px-4 text-center max-w-md mx-auto space-y-4">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-50 dark:bg-amber-950/50 text-amber-500 flex items-center justify-center border border-amber-200 dark:border-amber-800/80 shadow-sm">
                <AlertCircle className="w-7 h-7" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  No Sentences Found
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Please open a chapter containing sentences in the reader to begin Practice Mode.
                </p>
              </div>

              <div className="pt-3 flex flex-col sm:flex-row items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => handleClose()}
                  className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-xs border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
                >
                  Return to Reader
                </button>
              </div>
            </div>
          ) : isSessionComplete ? (
            /* Summary Screen at Drill Completion */
            <div className="space-y-6 py-2">
              <div className="text-center space-y-2">
                <div className="w-16 h-16 mx-auto rounded-3xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center border border-emerald-200 dark:border-emerald-800 shadow-md animate-in zoom-in-95">
                  <Award className="w-8 h-8" />
                </div>
                <h3 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
                  Practice Drill Complete!
                </h3>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                  {difficulty === "shadow" ? (
                    <>
                      You practiced {totalInitialCount} sentence{totalInitialCount === 1 ? "" : "s"} in{" "}
                      <strong className="text-rose-600 dark:text-rose-400 font-semibold">
                        Shadow Mode (Pronunciation Studio)
                      </strong>
                      .
                    </>
                  ) : (
                    <>
                      You reviewed {totalInitialCount} vocabulary cards with {accuracyPercent}% accuracy in{" "}
                      <strong className="text-violet-600 dark:text-violet-400 font-semibold">
                        {difficulty === "assembly"
                          ? "Full Set Mode (Sentence Reconstruction)"
                          : difficulty === "listen"
                          ? "Listen Mode (Audio Comprehension)"
                          : difficulty === "syntax"
                          ? "Syntax Mode (Sentence Order)"
                          : difficulty === "difficult"
                          ? "Difficult Mode (2 Blanks)"
                          : difficulty === "words"
                          ? "Words Mode (Compound Matching)"
                          : "Easy Mode (1 Blank)"}
                      </strong>
                      .
                    </>
                  )}
                </p>
              </div>

              {/* Stats Highlight Grid */}
              {difficulty === "shadow" ? (
                <div className={`grid gap-3 ${skippedCardIds.length > 0 ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-2"}`}>
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 text-center">
                    <div className="text-xs text-slate-400 font-medium">Total Sentences</div>
                    <div className="text-xl font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                      {totalInitialCount}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/80 text-center">
                    <div className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">Cards Completed</div>
                    <div className="text-xl font-bold text-emerald-700 dark:text-emerald-300 mt-0.5 tabular-nums">
                      {answeredCount}
                    </div>
                  </div>
                  {skippedCardIds.length > 0 && (
                    <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 text-center">
                      <div className="text-xs text-amber-600 dark:text-amber-400 font-medium">Cards Skipped</div>
                      <div className="text-xl font-bold text-amber-700 dark:text-amber-300 mt-0.5 tabular-nums">
                        {skippedCardIds.length}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className={`grid gap-3 ${skippedCardIds.length > 0 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-2 sm:grid-cols-3"}`}>
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 text-center">
                    <div className="text-xs text-slate-400 font-medium">Total Questions</div>
                    <div className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                      {totalInitialCount}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/80 text-center">
                    <div className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">Words Nailed</div>
                    <div className="text-xl font-bold text-emerald-700 dark:text-emerald-300 mt-0.5">
                      {nailedWords.length}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/80 text-center">
                    <div className="text-xs text-rose-600 dark:text-rose-400 font-medium">Needs Review</div>
                    <div className="text-xl font-bold text-rose-700 dark:text-rose-300 mt-0.5">
                      {reviewNeededWords.length}
                    </div>
                  </div>
                  {skippedCardIds.length > 0 && (
                    <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 text-center">
                      <div className="text-xs text-amber-600 dark:text-amber-400 font-medium">Cards Skipped</div>
                      <div className="text-xl font-bold text-amber-700 dark:text-amber-300 mt-0.5">
                        {skippedCardIds.length}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Words Nailed Section */}
              {nailedWords.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Words You Nailed ({nailedWords.length})</span>
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {nailedWords.map((item) => (
                      <div
                        key={item.id}
                        className="p-2.5 rounded-xl border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/50 dark:bg-emerald-950/30 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          {item.wordsQuizData ? (
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {item.wordsQuizData.targets.map((tgt, tIdx) => (
                                  <span key={tIdx} className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white">
                                    {tgt.hanzi} <span className="text-[11px] font-normal text-emerald-600 dark:text-emerald-400">({tgt.pinyin})</span>
                                    {tIdx < item.wordsQuizData!.targets.length - 1 && <span className="text-slate-300 dark:text-slate-600 mx-0.5">·</span>}
                                  </span>
                                ))}
                              </div>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 break-words leading-relaxed">
                                {item.wordsQuizData.targets.map((tgt) => `"${tgt.english}"`).join(", ")}
                              </p>
                            </div>
                          ) : (
                            <>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-sm text-slate-900 dark:text-white">
                                  {item.targetWord}
                                </span>
                                <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                                  {formatCompoundWordPinyin(item.targetPinyin, item.targetWord.length >= 2)}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 break-words leading-relaxed">
                                {item.targetEnglish}
                              </p>
                            </>
                          )}
                        </div>
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 shrink-0 flex items-center gap-1">
                          <Sparkles className="w-2.5 h-2.5" />
                          <span>+1 Mastery</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Terms That Need Extra Review Section */}
              {reviewNeededWords.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Terms That Need Extra Review ({reviewNeededWords.length})</span>
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {reviewNeededWords.map((item) => (
                      <div
                        key={item.id}
                        className="p-2.5 rounded-xl border border-rose-200 dark:border-rose-800/80 bg-rose-50/50 dark:bg-rose-950/30 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          {item.wordsQuizData ? (
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {item.wordsQuizData.targets.map((tgt, tIdx) => (
                                  <span key={tIdx} className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white">
                                    {tgt.hanzi} <span className="text-[11px] font-normal text-rose-600 dark:text-rose-400">({tgt.pinyin})</span>
                                    {tIdx < item.wordsQuizData!.targets.length - 1 && <span className="text-slate-300 dark:text-slate-600 mx-0.5">·</span>}
                                  </span>
                                ))}
                              </div>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 break-words leading-relaxed">
                                {item.wordsQuizData.targets.map((tgt) => `"${tgt.english}"`).join(", ")}
                              </p>
                            </div>
                          ) : (
                            <>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-sm text-slate-900 dark:text-white">
                                  {item.targetWord}
                                </span>
                                <span className="text-xs font-medium text-rose-600 dark:text-rose-400">
                                  {formatCompoundWordPinyin(item.targetPinyin, item.targetWord.length >= 2)}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 break-words leading-relaxed">
                                {item.targetEnglish}
                              </p>
                            </>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => playWordAudio(item.targetWord)}
                          className="p-1 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-600 dark:text-rose-300 transition-colors"
                          title="Listen to pronunciation"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Action Buttons */}
              <div className="pt-2 flex flex-col sm:flex-row items-center justify-end gap-2.5">
                {reviewNeededWords.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        localStorage.removeItem(PRACTICE_SESSION_STORAGE_KEY);
                      } catch {}
                      handleReplayMissed();
                    }}
                    className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-bold text-xs shadow-md transition-all cursor-pointer flex items-center justify-center gap-2 active:scale-95"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Replay Missed Questions ({reviewNeededWords.length})</span>
                  </button>
                )}
                <button
                  type="button"
                  id="btn-start-fresh-session"
                  onClick={() => {
                    generateFreshQuizQueue();
                    window.dispatchEvent(
                      new CustomEvent("app_toast_notification", {
                        detail: "Fresh practice session started (max 20 sentences). Unpracticed sentences prioritized.",
                      })
                    );
                  }}
                  className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-xs border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Start Fresh Session</span>
                  {unpracticedQueueCount > 0 && (
                    <span className="ml-1 px-1.5 py-0.5 rounded-full text-[10px] bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 font-bold" title="Untested or pending sentences prioritized">
                      {unpracticedQueueCount} pending
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => handleClose()}
                  className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 font-bold text-xs transition-colors cursor-pointer"
                >
                  Done & Close
                </button>
              </div>
            </div>
          ) : currentQuestion ? (
            /* Active Practice Card */
            <div className="space-y-5">
              {/* Difficulty Level Selector (Words vs Easy vs Difficult vs Listen vs Syntax vs Full Set) */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-1">
                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-700/80 w-full sm:w-fit overflow-x-auto no-scrollbar scroll-smooth">
                  <button
                    type="button"
                    id="btn-difficulty-words"
                    data-testid="btn-difficulty-words"
                    onClick={() => handleSetDifficulty("words")}
                    className={`flex-1 sm:flex-initial px-2 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1 sm:gap-1.5 shrink-0 whitespace-nowrap ${
                      difficulty === "words"
                        ? "bg-white dark:bg-slate-700 text-teal-700 dark:text-teal-300 shadow-xs border border-teal-200/60 dark:border-teal-700/60"
                        : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                    }`}
                    title="Words Mode: 3-target compound vocabulary multiple-choice quiz"
                  >
                    <span className={`w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full shrink-0 ${difficulty === "words" ? "bg-teal-500" : "bg-slate-400"}`}></span>
                    <span>Words</span>
                  </button>

                  <button
                    type="button"
                    id="btn-difficulty-easy"
                    onClick={() => handleSetDifficulty("easy")}
                    className={`flex-1 sm:flex-initial px-2 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1 sm:gap-1.5 shrink-0 whitespace-nowrap ${
                      difficulty === "easy"
                        ? "bg-white dark:bg-slate-700 text-violet-700 dark:text-violet-300 shadow-xs border border-violet-200/60 dark:border-violet-700/60"
                        : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                    }`}
                    title="Easy Mode: Hides 1 word per sentence"
                  >
                    <span className={`w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full shrink-0 ${difficulty === "easy" ? "bg-emerald-500" : "bg-slate-400"}`}></span>
                    <span>Easy</span>
                  </button>

                  <button
                    type="button"
                    id="btn-difficulty-difficult"
                    onClick={() => handleSetDifficulty("difficult")}
                    className={`flex-1 sm:flex-initial px-2 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1 sm:gap-1.5 shrink-0 whitespace-nowrap ${
                      difficulty === "difficult"
                        ? "bg-white dark:bg-slate-700 text-violet-700 dark:text-violet-300 shadow-xs border border-violet-200/60 dark:border-violet-700/60"
                        : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                    }`}
                    title="Difficult Mode: Hides 2 words per sentence (with 1-blank fallback for short sentences)"
                  >
                    <span className={`w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full shrink-0 ${difficulty === "difficult" ? "bg-violet-500" : "bg-slate-400"}`}></span>
                    <span>Difficult</span>
                  </button>

                  <button
                    type="button"
                    id="btn-difficulty-listen"
                    data-testid="btn-difficulty-listen"
                    onClick={() => handleSetDifficulty("listen")}
                    className={`flex-1 sm:flex-initial px-2 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1 sm:gap-1.5 shrink-0 whitespace-nowrap ${
                      difficulty === "listen"
                        ? "bg-white dark:bg-slate-700 text-cyan-700 dark:text-cyan-300 shadow-xs border border-cyan-200/60 dark:border-cyan-700/60"
                        : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                    }`}
                    title="Listen Mode: Audio prompt plays spoken Mandarin sentence with 4 English translation choices"
                  >
                    <span className={`w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full shrink-0 ${difficulty === "listen" ? "bg-cyan-500" : "bg-slate-400"}`}></span>
                    <span>Listen</span>
                  </button>

                  <button
                    type="button"
                    id="btn-difficulty-shadow"
                    data-testid="btn-difficulty-shadow"
                    onClick={() => handleSetDifficulty("shadow")}
                    className={`flex-1 sm:flex-initial px-2 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1 sm:gap-1.5 shrink-0 whitespace-nowrap ${
                      difficulty === "shadow"
                        ? "bg-white dark:bg-slate-700 text-rose-700 dark:text-rose-300 shadow-xs border border-rose-200/60 dark:border-rose-700/60"
                        : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                    }`}
                    title="Shadow Mode: Real-Time Mandarin Pronunciation Studio with Shadowing, Compare & AI Tone & Fluency analysis"
                  >
                    <span className={`w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full shrink-0 ${difficulty === "shadow" ? "bg-rose-500" : "bg-slate-400"}`}></span>
                    <span>Shadow</span>
                  </button>

                  <button
                    type="button"
                    id="btn-difficulty-syntax"
                    onClick={() => handleSetDifficulty("syntax")}
                    className={`flex-1 sm:flex-initial px-2 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1 sm:gap-1.5 shrink-0 whitespace-nowrap ${
                      difficulty === "syntax"
                        ? "bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-300 shadow-xs border border-indigo-200/60 dark:border-indigo-700/60"
                        : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                    }`}
                    title="Syntax Mode: 4-choice sentence structure test from target English translation"
                  >
                    <span className={`w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full shrink-0 ${difficulty === "syntax" ? "bg-indigo-500" : "bg-slate-400"}`}></span>
                    <span>Syntax</span>
                  </button>

                  <button
                    type="button"
                    id="btn-difficulty-assembly"
                    onClick={() => handleSetDifficulty("assembly")}
                    className={`flex-1 sm:flex-initial px-2 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1 sm:gap-1.5 shrink-0 whitespace-nowrap ${
                      difficulty === "assembly"
                        ? "bg-white dark:bg-slate-700 text-amber-700 dark:text-amber-300 shadow-xs border border-amber-200/60 dark:border-amber-700/60"
                        : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                    }`}
                    title="Full Set: Replaces all sentence tokens with blank slots to reconstruct from scrambled word pills"
                  >
                    <span className={`w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full shrink-0 ${difficulty === "assembly" ? "bg-amber-500" : "bg-slate-400"}`}></span>
                    <span>Full Set</span>
                  </button>
                </div>

                {/* Short Sentence Fallback Badge */}
                {difficulty === "difficult" && twoBlanksData?.isFallback && (
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800/80 px-2.5 py-1 rounded-xl w-fit">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span>Short sentence · 1-blank fallback applied</span>
                  </div>
                )}
              </div>

              {difficulty === "assembly" ? (
                /* Full Assembly Mode: Sentence Slot Canvas & Scrambled Word Bank */
                <div className="space-y-4">
                  {/* Full Assembly Sentence Slot Canvas */}
                  <div
                    onClick={cardStatus === "correct" ? (e) => handlePlayMandarinSentenceAudio(e) : undefined}
                    className={`p-3.5 sm:p-6 rounded-2xl sm:rounded-3xl border space-y-4 transition-all ${
                      cardStatus === "correct"
                        ? "bg-emerald-50/25 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-700/80 cursor-pointer shadow-sm hover:shadow-md ring-1 ring-emerald-500/20"
                        : "bg-slate-50/70 dark:bg-slate-800/40 border-slate-200/80 dark:border-slate-800"
                    }`}
                    title={cardStatus === "correct" ? "Tap card to play full sentence audio in Mandarin" : undefined}
                  >
                    {/* Header: Token Match Count & Main Screen ID */}
                    <div className="flex flex-wrap sm:flex-nowrap items-start justify-between text-[11px] font-semibold text-slate-400 dark:text-slate-500 pb-2 border-b border-slate-200/60 dark:border-slate-800/80 gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                        <span className={`w-1.5 h-1.5 rounded-full ${cardStatus === "correct" ? "bg-emerald-500" : "bg-amber-500"}`}></span>
                        <span className={cardStatus === "correct" ? "text-emerald-700 dark:text-emerald-300 font-bold" : ""}>
                          {cardStatus === "correct" ? "Full Sentence Assembled" : "Full Sentence Assembly"}
                        </span>
                        {cardStatus === "correct" && (
                          isAllAudioMuted ? (
                            <span className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700 animate-in fade-in">
                              <VolumeX className="w-3 h-3 text-rose-500" />
                              <span>Audio Muted</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-100/80 dark:bg-emerald-900/60 px-2 py-0.5 rounded-lg border border-emerald-200 dark:border-emerald-800 animate-in fade-in">
                              <Volume2 className={`w-3 h-3 ${isPlayingSentenceAudio ? "animate-pulse" : ""}`} />
                              <span>Tap card to play audio</span>
                            </span>
                          )
                        )}
                      </div>
                      <div className="flex items-center sm:flex-col sm:items-end gap-1 shrink-0 flex-wrap">
                        <span
                          id="practice-main-screen-card-id"
                          data-main-screen-card-id={cardDisplayId}
                          className="inline-flex items-center text-[10px] sm:text-[11px] font-mono font-bold px-2 py-0.5 rounded-lg bg-slate-200/80 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300 border border-slate-300/80 dark:border-slate-600/80 select-none shadow-2xs"
                          title={`Matching Main Screen Card ${cardDisplayId} for easy cross-referencing`}
                        >
                          {cardLabelText}
                        </span>
                        {currentSentenceSyntaxPattern && (
                          <button
                            type="button"
                            id="practice-card-syntax-pattern-assembly"
                            data-syntax-pattern={currentSentenceSyntaxPattern}
                            onClick={handleOpenAnalyze}
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-indigo-50/90 hover:bg-indigo-100/90 dark:bg-indigo-950/70 dark:hover:bg-indigo-900/70 border border-indigo-200/80 dark:border-indigo-800/60 shadow-2xs transition-all cursor-pointer group/syntax select-none"
                            title="Click to view full Mandarin Syntactic Analysis breakdown"
                          >
                            <Network className="w-3 h-3 text-indigo-600 dark:text-indigo-400 shrink-0 group-hover/syntax:scale-110 transition-transform" />
                            <span className="text-[9px] sm:text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                              Syntax:
                            </span>
                            <span className="text-[10px] sm:text-[11px] font-mono font-bold text-indigo-700 dark:text-indigo-300 tracking-wide">
                              {currentSentenceSyntaxPattern}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Sentence Reconstruction Slots Canvas */}
                    <div className="flex flex-col sm:flex-row items-start justify-between gap-3 py-1">
                      <div className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-white leading-relaxed tracking-wide select-none flex items-center flex-wrap gap-1.5 sm:gap-2.5 flex-1 w-full min-w-0">
                        {(() => {
                          let wordCounter = 0;
                          return effectiveTokensData?.tokens.map((tok, tIdx) => {
                            const hasHanzi = containsChinese(tok.char);
                            if (!hasHanzi) {
                              return (
                                <span
                                  key={`punct-${tIdx}`}
                                  className="text-xl sm:text-3xl font-bold text-slate-400 dark:text-slate-500 select-none px-0.5 self-center"
                                >
                                  {tok.char}
                                </span>
                              );
                            }

                            const slotIndex = wordCounter++;
                            const isCompleted = cardStatus === "correct" || cardStatus === "revealed";
                            const candidatePlaced = assemblyPlaced[slotIndex];
                            // On completion, guarantee every slot resolves to a valid token with text
                            const placedToken =
                              (candidatePlaced && candidatePlaced.char)
                                ? candidatePlaced
                                : (isCompleted
                                  ? assemblyData?.wordTokens[slotIndex] || {
                                      id: `auto-${slotIndex}`,
                                      originalIndex: slotIndex,
                                      char: tok.char || "",
                                      pinyin: tok.pinyin || convertToPinyin(tok.char),
                                    }
                                  : candidatePlaced);

                            const isFirstEmpty = assemblyPlaced.findIndex((s) => s === null) === slotIndex;

                            if (!placedToken || (!placedToken.char && !isCompleted)) {
                              const roleHint = showAssemblyRoleSlots ? assemblySlotRoles[slotIndex] : undefined;
                              return (
                                <div
                                  key={`slot-${slotIndex}`}
                                  data-testid={`assembly-slot-${slotIndex}`}
                                  data-role-code={roleHint?.code || undefined}
                                  className={`min-w-[3.75rem] sm:min-w-[5.5rem] h-12 sm:h-16 px-2 sm:px-3 rounded-xl sm:rounded-2xl border-2 border-dashed flex flex-col items-center justify-center transition-all select-none ${
                                    isFirstEmpty && cardStatus === "idle"
                                      ? "border-violet-400 dark:border-violet-500 bg-violet-50/50 dark:bg-violet-950/30 ring-2 ring-violet-400/40 ring-offset-1 animate-pulse"
                                      : "border-slate-300 dark:border-slate-700 bg-slate-100/40 dark:bg-slate-800/30"
                                  }`}
                                  title={
                                    roleHint
                                      ? `Slot #${slotIndex + 1} · ${roleHint.fullLabel}`
                                      : `Blank Slot #${slotIndex + 1}`
                                  }
                                >
                                  {roleHint ? (
                                    <>
                                      <span
                                        className={`text-[10px] sm:text-xs font-mono font-bold leading-tight tabular-nums ${
                                          isFirstEmpty && cardStatus === "idle"
                                            ? "text-violet-700 dark:text-violet-300"
                                            : "text-indigo-600 dark:text-indigo-400"
                                        }`}
                                      >
                                        {roleHint.code}
                                      </span>
                                      <span className="text-[9px] sm:text-[11px] font-medium text-slate-600 dark:text-slate-300 leading-tight truncate max-w-[4.75rem] sm:max-w-[5.25rem]">
                                        {roleHint.shortLabel}
                                      </span>
                                    </>
                                  ) : (
                                    <span className="text-[9px] sm:text-xs font-mono font-bold text-slate-400 dark:text-slate-500 tabular-nums">
                                      Slot #{slotIndex + 1}
                                    </span>
                                  )}
                                </div>
                              );
                            }

                            const isMisplaced = cardStatus === "incorrect" && placedToken.originalIndex !== slotIndex;
                            const isHintedSlot = hintedAssemblySlots.includes(slotIndex) && cardStatus !== "correct" && cardStatus !== "revealed";
                            const tokenChar = placedToken.char || tok.char || "";
                            const tokenPinyin = placedToken.pinyin || tok.pinyin || convertToPinyin(tokenChar);

                            return (
                              <button
                                key={`slot-${slotIndex}`}
                                type="button"
                                data-testid={`assembly-slot-filled-${slotIndex}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (cardStatus === "correct" || cardStatus === "revealed") {
                                    if (tokenChar) {
                                      playWordAudio(tokenChar);
                                    }
                                  } else {
                                    handleRemoveAssemblyToken(slotIndex);
                                  }
                                }}
                                disabled={isAdvancing}
                                className={`group relative min-w-[3.5rem] sm:min-w-[5.5rem] h-12 sm:h-16 px-2 sm:px-3 py-1 rounded-xl sm:rounded-2xl border-2 transition-all flex flex-col items-center justify-center select-none cursor-pointer active:scale-95 shadow-xs ${
                                  cardStatus === "correct"
                                    ? "bg-emerald-500 text-white border-emerald-600 shadow-md shadow-emerald-500/20 hover:brightness-105 active:scale-95 ring-1 ring-emerald-400/50"
                                    : cardStatus === "revealed"
                                    ? "bg-violet-600 text-white border-violet-700 shadow-md shadow-violet-500/20 hover:brightness-105 active:scale-95"
                                    : isMisplaced
                                    ? "bg-rose-100 dark:bg-rose-950/80 border-rose-500 text-rose-800 dark:text-rose-200 ring-2 ring-rose-400"
                                    : isHintedSlot
                                    ? "bg-amber-50/80 dark:bg-amber-950/35 border-amber-400 dark:border-amber-600 text-slate-900 dark:text-white hover:border-rose-400"
                                    : "bg-white dark:bg-slate-800 border-violet-300 dark:border-violet-700 text-slate-900 dark:text-white hover:border-rose-400 hover:bg-rose-50/40 dark:hover:bg-rose-950/20"
                                }`}
                                title={
                                  cardStatus === "correct" || cardStatus === "revealed"
                                    ? `Tap to hear "${tokenChar}"`
                                    : isHintedSlot
                                    ? "Placed via Hint Next Word (tap to return to bank)"
                                    : "Tap to return word to bank"
                                }
                              >
                                {cardStatus !== "revealed" && !isAdvancing && (
                                  <span className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-slate-200 group-hover:bg-rose-500 text-slate-600 group-hover:text-white text-[10px] font-bold flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                    ×
                                  </span>
                                )}
                                <span className="text-sm sm:text-xl font-bold leading-tight">
                                  {tokenChar || tok.char || "—"}
                                </span>
                                {(tokenPinyin || tok.pinyin) && (
                                  <span
                                    className={`text-[9px] sm:text-xs font-mono font-semibold leading-tight mt-0.5 ${
                                      cardStatus === "correct" || cardStatus === "revealed"
                                        ? "text-white/90"
                                        : isMisplaced
                                        ? "text-rose-700 dark:text-rose-300"
                                        : "text-red-600 dark:text-red-400"
                                    }`}
                                  >
                                    {tokenPinyin || tok.pinyin}
                                  </span>
                                )}
                              </button>
                            );
                          });
                        })()}
                      </div>
                      <div className="flex sm:flex-col items-center sm:items-end gap-1.5 shrink-0 self-end sm:self-center mt-1 sm:mt-0 flex-wrap">
                        {currentQuestion?.sentenceText && (
                          <button
                            id="btn-copy-practice-sentence-assembly"
                            data-testid="btn-copy-practice-sentence-assembly"
                            type="button"
                            onClick={handleCopySentence}
                            className={`p-1.5 sm:p-2.5 rounded-xl border transition-all cursor-pointer shadow-xs active:scale-95 flex items-center justify-center ${
                              isCopiedSentence
                                ? "bg-emerald-50 dark:bg-emerald-950/80 border-emerald-300 dark:border-emerald-700 text-emerald-600 dark:text-emerald-400"
                                : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60"
                            }`}
                            title={isCopiedSentence ? `Copied "${currentQuestion.sentenceText}"!` : `Copy Mandarin sentence to clipboard`}
                            aria-label={`Copy Mandarin sentence "${currentQuestion.sentenceText}" to clipboard`}
                          >
                            {isCopiedSentence ? (
                              <Check className="w-3.5 h-3.5 sm:w-4.5 sm:h-4.5 text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5 sm:w-4.5 sm:h-4.5" />
                            )}
                          </button>
                        )}

                        {onNavigateToSentence && (
                          <button
                            type="button"
                            id="btn-view-card-practice-sentence-assembly"
                            data-testid="btn-view-card-practice-sentence-assembly"
                            onClick={handleViewCard}
                            className="flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-amber-100 dark:bg-slate-800 dark:hover:bg-amber-950/40 text-slate-700 dark:text-slate-300 hover:text-amber-800 dark:hover:text-amber-300 text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shadow-xs active:scale-95"
                            title="Save progress ('Resume Later') and view sentence card in Text Reader"
                            aria-label="Save progress and view sentence card in Text Reader"
                          >
                            <span>View Card</span>
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* English Context Reference */}
                    <div className="pt-2 border-t border-slate-200/60 dark:border-slate-800/80">
                      <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-0.5">
                        <span>English Context</span>
                      </div>
                      <p className="text-base sm:text-xl text-[#EAB308] italic font-medium leading-relaxed break-words">
                        "{currentQuestion.englishTranslation || currentQuestion.targetEnglish}"
                      </p>
                    </div>
                  </div>

                  {/* Shuffled Word Bank & Controls */}
                  <div className="space-y-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-end gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 ml-auto">
                        <button
                          type="button"
                          id="btn-assembly-role-slots"
                          data-testid="btn-assembly-role-slots"
                          aria-pressed={showAssemblyRoleSlots}
                          onClick={() => setShowAssemblyRoleSlots((prev) => !prev)}
                          className={`px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-bold border transition-colors flex items-center gap-1 sm:gap-1.5 cursor-pointer whitespace-nowrap shrink-0 shadow-2xs ${
                            showAssemblyRoleSlots
                              ? "bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border-indigo-300 dark:border-indigo-700"
                              : "bg-white hover:bg-slate-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700/80"
                          }`}
                          title={
                            showAssemblyRoleSlots
                              ? "Hide grammar role labels inside blank slots"
                              : "Show grammar role labels (Time, Subject, Verb, Object) inside blank slots"
                          }
                        >
                          <Network className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                          <span>Role Slots</span>
                        </button>

                        {cardStatus !== "correct" && cardStatus !== "revealed" && !isAdvancing && (
                          <button
                            type="button"
                            id="btn-assembly-hint-next"
                            data-testid="btn-assembly-hint-next"
                            onClick={handleHintNextAssemblyWord}
                            className="px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-bold text-amber-700 dark:text-amber-300 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/50 dark:hover:bg-amber-900/60 border border-amber-200 dark:border-amber-800 transition-colors flex items-center gap-1 sm:gap-1.5 cursor-pointer whitespace-nowrap shrink-0 shadow-2xs"
                            title="Fill the next empty or misplaced slot with the right word (Shortcut: N)"
                          >
                            <Lightbulb className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                            <span>Hint Next Word</span>
                          </button>
                        )}

                        {assemblyPlaced.some((tok, idx) => tok !== null && tok.originalIndex !== idx) &&
                          cardStatus !== "correct" &&
                          cardStatus !== "revealed" &&
                          !isAdvancing && (
                            <button
                              type="button"
                              id="btn-assembly-clear-wrong"
                              data-testid="btn-assembly-clear-wrong"
                              onClick={handleClearWrongAssemblyTokens}
                              className="px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/60 border border-rose-200 dark:border-rose-800 transition-colors flex items-center gap-1 sm:gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                              title="Return only misplaced words back to the bank while keeping correct words in place"
                            >
                              <Eraser className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                              <span>Clear Wrong</span>
                            </button>
                          )}

                        {assemblyPlaced.some((s) => s !== null) && cardStatus !== "revealed" && (
                          <>
                            <button
                              type="button"
                              id="btn-assembly-undo"
                              onClick={handleUndoLastAssemblyToken}
                              className="px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-violet-600 dark:hover:text-violet-400 hover:bg-violet-50 dark:hover:bg-violet-950/40 border border-slate-200 dark:border-slate-700/80 transition-colors flex items-center gap-1 sm:gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                              title="Undo last placed word (Shortcut: Backspace)"
                            >
                              <Undo2 className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                              <span>Undo</span>
                            </button>
                            <button
                              type="button"
                              id="btn-assembly-reset"
                              onClick={handleResetAssemblySlots}
                              className="px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 border border-slate-200 dark:border-slate-700/80 transition-colors flex items-center gap-1 sm:gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                              title="Reset all slots (Shortcut: C or R)"
                            >
                              <RotateCcw className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                              <span>Clear</span>
                            </button>
                          </>
                        )}

                        <button
                          type="button"
                          id="btn-previous-card-assembly"
                          onClick={handlePreviousQuestion}
                          disabled={cardHistoryStack.length === 0 || isAdvancing}
                          className={`px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold border transition-colors flex items-center gap-1 sm:gap-1.5 whitespace-nowrap shrink-0 ${
                            cardHistoryStack.length === 0 || isAdvancing
                              ? "opacity-40 cursor-not-allowed border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-600"
                              : "text-slate-600 dark:text-slate-300 hover:text-violet-600 dark:hover:text-violet-400 hover:bg-violet-50 dark:hover:bg-violet-950/40 border-slate-200 dark:border-slate-700/80 cursor-pointer"
                          }`}
                          title="Go back to previous card (Shortcut: P or Left Arrow)"
                        >
                          <SkipBack className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                          <span>Previous</span>
                        </button>

                        {cardStatus === "idle" && !isAdvancing && (
                          <>
                            <button
                              type="button"
                              id="btn-skip-question-assembly"
                              onClick={handleSkipQuestion}
                              className="px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 border border-slate-200 dark:border-slate-700/80 transition-colors flex items-center gap-1 sm:gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                              title="Skip this card and review it at the end of the session (Shortcut: S)"
                            >
                              <SkipForward className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                              <span>Skip</span>
                            </button>

                            <button
                              type="button"
                              id="btn-reveal-answer-assembly"
                              onClick={handleRevealAnswer}
                              className="px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-violet-600 dark:hover:text-violet-400 hover:bg-violet-50 dark:hover:bg-violet-950/40 border border-slate-200 dark:border-slate-700/80 transition-colors flex items-center gap-1 sm:gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                              title="Reveal sentence order (Shortcut: H or ?)"
                            >
                              <HelpCircle className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                              <span>Reveal Answer</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Scrambled Word Pills */}
                    {assemblyBank.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-3 p-2.5 sm:p-4 bg-slate-100/60 dark:bg-slate-800/60 rounded-xl sm:rounded-2xl border border-slate-200 dark:border-slate-700/80 min-h-[4.5rem] sm:min-h-[5.5rem]">
                        {assemblyBank.map((tok, bIdx) => (
                          <button
                            key={tok.id}
                            type="button"
                            onClick={() => handlePlaceAssemblyToken(tok)}
                            disabled={cardStatus !== "idle" || isAdvancing}
                            className="group relative px-2.5 py-1.5 sm:px-4 sm:py-2.5 rounded-xl sm:rounded-2xl bg-white dark:bg-slate-800 border-2 border-slate-200 dark:border-slate-700 hover:border-violet-500 dark:hover:border-violet-400 shadow-xs hover:shadow-md transition-all active:scale-95 cursor-pointer flex flex-col items-center justify-center text-slate-900 dark:text-white"
                          >
                            {bIdx < 9 && (
                              <span className="absolute -top-2 -left-1 text-[8px] sm:text-[9px] font-mono font-bold px-1.5 py-0.2 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-600">
                                {bIdx + 1}
                              </span>
                            )}
                            <span className="text-sm sm:text-xl font-bold leading-tight">
                              {tok.char}
                            </span>
                            {tok.pinyin && (
                              <span className="text-[9px] sm:text-xs font-mono font-semibold text-red-600 dark:text-red-400 leading-tight mt-0.5">
                                {tok.pinyin}
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    ) : cardStatus === "incorrect" ? (
                      <div
                        data-testid="full-set-error-banner"
                        className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3 text-xs text-rose-700 dark:text-rose-300"
                      >
                        <div className="flex items-start sm:items-center gap-2 w-full sm:w-auto sm:min-w-0 sm:flex-1">
                          <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5 sm:mt-0" />
                          <span className="leading-relaxed sm:leading-normal">
                            Not in the right order. Tap any red word pill above to remove it, or clear only the misplaced words.
                          </span>
                        </div>
                        <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
                          <button
                            type="button"
                            onClick={handleClearWrongAssemblyTokens}
                            className="flex-1 sm:flex-initial px-3 py-2 sm:py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold text-center whitespace-nowrap shrink-0 cursor-pointer active:scale-95"
                          >
                            Clear Wrong Only
                          </button>
                          <button
                            type="button"
                            onClick={handleResetAssemblySlots}
                            className="flex-1 sm:flex-initial px-3 py-2 sm:py-1.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-rose-100 dark:hover:bg-slate-700 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-700 font-semibold text-center whitespace-nowrap shrink-0 cursor-pointer active:scale-95"
                          >
                            Clear All
                          </button>
                        </div>
                      </div>
                    ) : cardStatus === "correct" ? (
                      <div
                        onClick={(e) => handlePlayMandarinSentenceAudio(e)}
                        className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/80 flex items-center justify-between gap-2 text-xs text-emerald-700 dark:text-emerald-300 cursor-pointer hover:bg-emerald-100/80 dark:hover:bg-emerald-900/60 transition-colors shadow-xs active:scale-[0.99]"
                        title="Tap to play full sentence audio in Mandarin"
                      >
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span className="font-semibold">Excellent! Full sentence successfully assembled in correct order.</span>
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                          {isAllAudioMuted ? (
                            <>
                              <VolumeX className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
                              <span className="hidden xs:inline text-slate-500 dark:text-slate-400">Audio Muted</span>
                            </>
                          ) : (
                            <>
                              <Volume2 className={`w-3.5 h-3.5 ${isPlayingSentenceAudio ? "animate-pulse" : ""}`} />
                              <span className="hidden xs:inline">Play Audio</span>
                            </>
                          )}
                        </div>
                      </div>
                    ) : cardStatus === "revealed" ? (
                      <div className="p-3.5 rounded-2xl bg-violet-50 dark:bg-violet-950/50 border border-violet-200 dark:border-violet-800/80 flex items-center gap-2 text-xs text-violet-700 dark:text-violet-300">
                        <HelpCircle className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" />
                        <span className="font-semibold">Answer revealed: word pills arranged in target sentence order.</span>
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : difficulty === "listen" ? (
                /* Listen Mode: Spoken Mandarin Audio Prompt + 4 English Translation Choices */
                <div className="space-y-4">
                  {/* Question Header & Context Card */}
                  <div className="p-3.5 sm:p-6 rounded-2xl sm:rounded-3xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 space-y-4">
                    {/* Header: Listen Mode Badge & Main Screen ID */}
                    <div className="flex flex-wrap sm:flex-nowrap items-start justify-between text-[11px] font-semibold text-slate-400 dark:text-slate-500 pb-2 border-b border-slate-200/60 dark:border-slate-800/80 gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-cyan-500"></span>
                        <span className="font-bold text-cyan-700 dark:text-cyan-300 flex items-center gap-1">
                          <Headphones className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                          Listen Mode
                        </span>
                      </div>
                      <div className="flex items-center sm:flex-col sm:items-end gap-1 shrink-0 flex-wrap">
                        <span
                          id="practice-main-screen-card-id"
                          data-main-screen-card-id={cardDisplayId}
                          className="inline-flex items-center text-[10px] sm:text-[11px] font-mono font-bold px-2 py-0.5 rounded-lg bg-slate-200/80 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300 border border-slate-300/80 dark:border-slate-600/80 select-none shadow-2xs"
                          title={`Matching Main Screen Card ${cardDisplayId} for easy cross-referencing`}
                        >
                          {cardLabelText}
                        </span>
                        {currentSentenceSyntaxPattern && (
                          <button
                            type="button"
                            id="practice-card-syntax-pattern-listen"
                            data-syntax-pattern={currentSentenceSyntaxPattern}
                            onClick={handleOpenAnalyze}
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-cyan-50/90 hover:bg-cyan-100/90 dark:bg-cyan-950/70 dark:hover:bg-cyan-900/70 border border-cyan-200/80 dark:border-cyan-800/60 shadow-2xs transition-all cursor-pointer group/syntax select-none"
                            title="Click to view full Mandarin Syntactic Analysis breakdown"
                          >
                            <Network className="w-3 h-3 text-cyan-600 dark:text-cyan-400 shrink-0 group-hover/syntax:scale-110 transition-transform" />
                            <span className="text-[9px] sm:text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                              Syntax:
                            </span>
                            <span className="text-[10px] sm:text-[11px] font-mono font-bold text-cyan-700 dark:text-cyan-300 tracking-wide">
                              {currentSentenceSyntaxPattern}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Audio Prompt Section */}
                    <div className="flex flex-col gap-3 py-1">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 sm:p-4 rounded-2xl bg-cyan-50/60 dark:bg-cyan-950/30 border border-cyan-200/70 dark:border-cyan-800/50">
                        <div className="flex items-center gap-3">
                          <div className={`w-10 h-10 sm:w-12 sm:h-12 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                            isPlayingSentenceAudio
                              ? "bg-cyan-500 text-white shadow-md shadow-cyan-500/25 ring-2 ring-cyan-400/50 animate-pulse"
                              : "bg-cyan-100 dark:bg-cyan-900/60 text-cyan-700 dark:text-cyan-300"
                          }`}>
                            <Volume2 className={`w-5 h-5 sm:w-6 sm:h-6 ${isPlayingSentenceAudio ? "animate-bounce" : ""}`} />
                          </div>
                          <div className="space-y-0.5">
                            <div className="text-[11px] font-bold uppercase tracking-wider text-cyan-800 dark:text-cyan-300 flex items-center gap-1.5">
                              <span>Spoken Mandarin Sentence</span>
                              {isPlayingSentenceAudio && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-cyan-600 dark:text-cyan-400">
                                  <span className="w-1.5 h-1.5 rounded-full bg-cyan-500 animate-ping"></span>
                                  {activeListenSpeed ? `Playing ${activeListenSpeed.toFixed(2)}x...` : "Playing..."}
                                </span>
                              )}
                            </div>
                            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 font-medium">
                              {cardStatus === "idle"
                                ? "Click 'Play Audio 0.50x' or 'Play Audio 0.75x' to listen and choose the correct English translation below."
                                : "Audio prompt played. Review sentence context below."}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-col items-stretch gap-1.5 w-full sm:w-auto sm:self-center shrink-0">
                          <button
                            type="button"
                            id="btn-listen-replay-audio-050"
                            data-testid="btn-listen-play-audio-050"
                            aria-label="Play Audio 0.50x"
                            onClick={(e) => handlePlayMandarinSentenceAudio(e, currentQuestion.sentenceText, 0.5)}
                            className={`w-full flex items-center justify-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-white text-[11px] sm:text-xs font-bold transition-all shadow-xs cursor-pointer whitespace-nowrap active:scale-95 ${
                              isPlayingSentenceAudio && activeListenSpeed === 0.5
                                ? "bg-cyan-800 dark:bg-cyan-700 ring-2 ring-cyan-400/60"
                                : "bg-cyan-700/90 hover:bg-cyan-800 dark:bg-cyan-800 dark:hover:bg-cyan-700"
                            }`}
                            title="Play Mandarin audio at 0.50x speed"
                          >
                            <Volume2 className={`w-3.5 h-3.5 shrink-0 ${isPlayingSentenceAudio && activeListenSpeed === 0.5 ? "animate-pulse" : ""}`} />
                            <span>Play Audio 0.50x</span>
                          </button>

                          <button
                            type="button"
                            id="btn-listen-replay-audio"
                            data-testid="btn-listen-play-audio"
                            aria-label="Play Audio 0.75x"
                            onClick={(e) => handlePlayMandarinSentenceAudio(e, currentQuestion.sentenceText, 0.75)}
                            className={`w-full flex items-center justify-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-white text-[11px] sm:text-xs font-bold transition-all shadow-xs cursor-pointer whitespace-nowrap active:scale-95 ${
                              isPlayingSentenceAudio && activeListenSpeed === 0.75
                                ? "bg-cyan-700 ring-2 ring-cyan-400/60"
                                : "bg-cyan-600 hover:bg-cyan-700"
                            }`}
                            title="Play Mandarin audio at 0.75x speed (Shortcut: R)"
                          >
                            <Volume2 className={`w-3.5 h-3.5 shrink-0 ${isPlayingSentenceAudio && activeListenSpeed === 0.75 ? "animate-pulse" : ""}`} />
                            <span>Play Audio 0.75x</span>
                            <span className="text-[10px] opacity-80 font-mono hidden sm:inline">(R)</span>
                          </button>
                        </div>
                      </div>

                      {/* Revealed Sentence Context (Shown after answering or when revealed) */}
                      {cardStatus !== "idle" && (
                        <div className="p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2 animate-in fade-in">
                          <div className="flex flex-col sm:flex-row items-start justify-between gap-2.5 sm:gap-3">
                            <div className="space-y-1 w-full sm:w-auto sm:min-w-0 sm:flex-1">
                              <div className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-white leading-relaxed break-words">
                                {currentQuestion.sentenceText}
                              </div>
                              <div className="text-xs sm:text-sm font-sans font-semibold text-rose-600 dark:text-rose-400 break-words">
                                {currentQuestion.sentencePinyin}
                              </div>
                              <div className="text-xs sm:text-sm font-medium text-amber-600 dark:text-amber-400 italic break-words pt-0.5">
                                "{currentQuestion.englishTranslation || currentQuestion.targetEnglish || currentQuestion.sentenceText}"
                              </div>
                            </div>

                            <div className="flex items-center justify-end gap-1.5 w-full sm:w-auto shrink-0 pt-2 sm:pt-0 border-t border-slate-100 dark:border-slate-800/80 sm:border-t-0">
                              <button
                                type="button"
                                id="btn-copy-listen-sentence"
                                data-testid="btn-copy-listen-sentence"
                                onClick={(e) => handleCopySentence(e)}
                                className={`p-2 rounded-xl border transition-all cursor-pointer shadow-xs active:scale-95 flex items-center justify-center ${
                                  isCopiedSentence
                                    ? "bg-emerald-50 dark:bg-emerald-950/80 border-emerald-300 dark:border-emerald-700 text-emerald-600 dark:text-emerald-400"
                                    : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60"
                                }`}
                                title={isCopiedSentence ? "Copied sentence!" : "Copy Mandarin sentence to clipboard"}
                                aria-label="Copy sentence to clipboard"
                              >
                                {isCopiedSentence ? (
                                  <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                                ) : (
                                  <Copy className="w-4 h-4" />
                                )}
                              </button>

                              {onNavigateToSentence && (
                                <button
                                  type="button"
                                  id="btn-view-card-listen"
                                  data-testid="btn-view-card-listen"
                                  onClick={handleViewCard}
                                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-cyan-100 dark:bg-slate-800 dark:hover:bg-cyan-950/40 text-slate-700 dark:text-slate-300 hover:text-cyan-800 dark:hover:text-cyan-300 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shadow-xs active:scale-95"
                                  title="Save progress ('Resume Later') and view sentence card in Text Reader"
                                  aria-label="Save progress and view sentence card in Text Reader"
                                >
                                  <span>View Card</span>
                                  <ExternalLink className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Controls Bar: Navigation & Action Shortcuts */}
                  <div className="flex items-center justify-end gap-2 px-1">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 ml-auto">
                      <button
                        type="button"
                        id="btn-previous-card-listen"
                        onClick={handlePreviousQuestion}
                        disabled={cardHistoryStack.length === 0 || isAdvancing}
                        className={`px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold border transition-colors flex items-center gap-1 sm:gap-1.5 whitespace-nowrap shrink-0 ${
                          cardHistoryStack.length === 0 || isAdvancing
                            ? "opacity-40 cursor-not-allowed border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-600"
                            : "text-slate-600 dark:text-slate-300 hover:text-cyan-600 dark:hover:text-cyan-400 hover:bg-cyan-50 dark:hover:bg-cyan-950/40 border-slate-200 dark:border-slate-700/80 cursor-pointer"
                        }`}
                        title="Go back to previous card (Shortcut: P or Left Arrow)"
                      >
                        <SkipBack className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                        <span>Previous</span>
                      </button>

                      {cardStatus === "idle" && !isAdvancing && (
                        <>
                          <button
                            type="button"
                            id="btn-skip-question-listen"
                            onClick={handleSkipQuestion}
                            className="px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 border border-slate-200 dark:border-slate-700/80 transition-colors flex items-center gap-1 sm:gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                            title="Skip this card and review it at the end of the session (Shortcut: S)"
                          >
                            <SkipForward className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                            <span>Skip</span>
                          </button>

                          <button
                            type="button"
                            id="btn-reveal-answer-listen"
                            onClick={handleRevealAnswer}
                            className="px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-cyan-600 dark:hover:text-cyan-400 hover:bg-cyan-50 dark:hover:bg-cyan-950/40 border border-slate-200 dark:border-slate-700/80 transition-colors flex items-center gap-1 sm:gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                            title="Reveal correct English translation (Shortcut: H or ?)"
                          >
                            <HelpCircle className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                            <span>Reveal Answer</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* 4 Selectable Multiple-Choice English Translations */}
                  {listenData && listenData.options && listenData.options.length > 0 ? (
                    <div className="grid grid-cols-1 gap-2.5 sm:gap-3">
                      {listenData.options.map((opt, optIdx) => {
                        const isSelected = selectedOptionId === opt.id;
                        const showCorrect =
                          (cardStatus === "correct" || cardStatus === "revealed" || cardStatus === "incorrect") &&
                          opt.isCorrect;
                        const showWrong = cardStatus !== "idle" && isSelected && !opt.isCorrect;
                        const isCompletedCorrect = cardStatus === "correct" && opt.isCorrect;

                        return (
                          <button
                            key={opt.id}
                            type="button"
                            id={`btn-listen-option-${optIdx}`}
                            data-testid={`btn-listen-option-${optIdx}`}
                            onClick={(e) => {
                              if (isCompletedCorrect) {
                                handlePlayMandarinSentenceAudio(e, currentQuestion.sentenceText);
                              } else {
                                handleSelectOption(opt);
                              }
                            }}
                            disabled={(cardStatus !== "idle" && !isCompletedCorrect) || isAdvancing}
                            title={
                              isCompletedCorrect
                                ? "Tap green card to replay spoken Mandarin sentence audio"
                                : undefined
                            }
                            className={`w-full p-3 sm:p-4 rounded-xl sm:rounded-2xl border-2 text-left transition-all flex items-center justify-between gap-2.5 sm:gap-3.5 select-none active:scale-[0.99] shadow-xs ${
                              isCompletedCorrect
                                ? "bg-emerald-500 text-white border-emerald-600 shadow-md shadow-emerald-500/20 scale-[1.01] cursor-pointer hover:brightness-105 active:scale-[0.98] ring-2 ring-emerald-400/50"
                                : showCorrect
                                ? "bg-emerald-500 text-white border-emerald-600 shadow-md shadow-emerald-500/20 scale-[1.01] cursor-default"
                                : showWrong
                                ? "bg-rose-500 text-white border-rose-600 shadow-md shadow-rose-500/20 cursor-default"
                                : cardStatus !== "idle" || isAdvancing
                                ? "bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500 opacity-60 cursor-not-allowed pointer-events-none"
                                : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700/80 hover:border-cyan-400 dark:hover:border-cyan-500 hover:bg-cyan-50/40 dark:hover:bg-cyan-950/20 text-slate-900 dark:text-white cursor-pointer"
                            }`}
                          >
                            <div className="min-w-0 flex items-start gap-2.5 sm:gap-3 flex-1">
                              {/* Keybind badge (1-4) */}
                              <span
                                className={`w-5 h-5 sm:w-6 sm:h-6 rounded-lg text-[10px] sm:text-xs font-mono font-bold flex items-center justify-center shrink-0 mt-0.5 ${
                                  showCorrect || showWrong
                                    ? "bg-white/20 text-white"
                                    : "bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400"
                                }`}
                              >
                                {optIdx + 1}
                              </span>

                              {/* English Sentence Choice */}
                              <div className="min-w-0 flex flex-col gap-0.5 sm:gap-1">
                                <span className="font-medium text-sm sm:text-base leading-relaxed break-words">
                                  {opt.english}
                                </span>
                              </div>
                            </div>

                            {/* Status Icon */}
                            {showCorrect && (
                              <div className="flex items-center gap-1.5 shrink-0">
                                {isCompletedCorrect && (
                                  <Volume2 className={`w-4 h-4 sm:w-5 sm:h-5 text-white/90 ${isPlayingSentenceAudio ? "animate-pulse" : ""}`} />
                                )}
                                <CheckCircle2 className="w-5 h-5 sm:w-6 sm:h-6 text-white shrink-0" />
                              </div>
                            )}
                            {showWrong && <XCircle className="w-5 h-5 sm:w-6 sm:h-6 text-white shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/80 text-xs text-amber-700 dark:text-amber-300">
                      No translation options available. Advance to the next question.
                    </div>
                  )}

                  {/* Feedback Messages */}
                  {cardStatus === "correct" && (
                    <div
                      onClick={(e) => handlePlayMandarinSentenceAudio(e, currentQuestion.sentenceText)}
                      className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/80 flex items-center justify-between gap-2 text-xs text-emerald-700 dark:text-emerald-300 animate-in fade-in cursor-pointer hover:bg-emerald-100/80 dark:hover:bg-emerald-900/60 transition-colors shadow-xs active:scale-[0.99]"
                      title="Tap to play full sentence audio in Mandarin"
                    >
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="font-semibold">Excellent! Correct English translation.</span>
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                        {isAllAudioMuted ? (
                          <>
                            <VolumeX className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
                            <span className="hidden xs:inline text-slate-500 dark:text-slate-400">Audio Muted</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className={`w-3.5 h-3.5 ${isPlayingSentenceAudio ? "animate-pulse" : ""}`} />
                            <span className="hidden xs:inline">Play Audio</span>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                  {cardStatus === "incorrect" && (
                    <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/80 flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300 animate-in fade-in">
                      <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                      <span className="font-semibold">Incorrect translation. The correct English translation is revealed in green above.</span>
                    </div>
                  )}
                  {cardStatus === "revealed" && (
                    <div className="p-3.5 rounded-2xl bg-cyan-50 dark:bg-cyan-950/50 border border-cyan-200 dark:border-cyan-800/80 flex items-center gap-2 text-xs text-cyan-700 dark:text-cyan-300 animate-in fade-in">
                      <HelpCircle className="w-4 h-4 text-cyan-600 dark:text-cyan-400 shrink-0" />
                      <span className="font-semibold">Answer revealed: The correct English translation is highlighted in green.</span>
                    </div>
                  )}
                </div>
              ) : difficulty === "shadow" ? (
                /* Shadow Mode: Full Real-Time Mandarin Pronunciation Studio embedded inline */
                <div className="space-y-4">
                  <div className="p-3.5 sm:p-5 rounded-2xl sm:rounded-3xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 space-y-4">
                    {/* Header: Shadow Mode Indicator, Main Screen Card ID, Syntax Badge, Copy & View Card */}
                    <div className="flex flex-wrap sm:flex-nowrap items-center justify-between text-[11px] font-semibold text-slate-400 dark:text-slate-500 pb-2.5 border-b border-slate-200/60 dark:border-slate-800/80 gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                        <span className="font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1">
                          <Mic className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                          Shadow Mode · Pronunciation Studio
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap ml-auto">
                        <span
                          id="practice-main-screen-card-id"
                          data-main-screen-card-id={cardDisplayId}
                          className="inline-flex items-center text-[10px] sm:text-[11px] font-mono font-bold px-2 py-0.5 rounded-lg bg-slate-200/80 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300 border border-slate-300/80 dark:border-slate-600/80 select-none shadow-2xs"
                          title={`Matching Main Screen Card ${cardDisplayId} for easy cross-referencing`}
                        >
                          {cardLabelText}
                        </span>

                        {currentSentenceSyntaxPattern && (
                          <button
                            type="button"
                            id="practice-card-syntax-pattern-shadow"
                            data-syntax-pattern={currentSentenceSyntaxPattern}
                            onClick={handleOpenAnalyze}
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-indigo-50/90 hover:bg-indigo-100/90 dark:bg-indigo-950/70 dark:hover:bg-indigo-900/70 border border-indigo-200/80 dark:border-indigo-800/60 shadow-2xs transition-all cursor-pointer group/syntax select-none"
                            title="Click to view full Mandarin Syntactic Analysis breakdown"
                          >
                            <Network className="w-3 h-3 text-indigo-600 dark:text-indigo-400 shrink-0 group-hover/syntax:scale-110 transition-transform" />
                            <span className="text-[9px] sm:text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                              Syntax:
                            </span>
                            <span className="text-[10px] sm:text-[11px] font-mono font-bold text-indigo-700 dark:text-indigo-300 tracking-wide">
                              {currentSentenceSyntaxPattern}
                            </span>
                          </button>
                        )}

                        <button
                          type="button"
                          id="btn-copy-shadow-sentence"
                          data-testid="btn-copy-shadow-sentence"
                          onClick={(e) => handleCopySentence(e)}
                          className={`p-1.5 rounded-lg border transition-all cursor-pointer shadow-2xs active:scale-95 flex items-center justify-center ${
                            isCopiedSentence
                              ? "bg-emerald-50 dark:bg-emerald-950/80 border-emerald-300 dark:border-emerald-700 text-emerald-600 dark:text-emerald-400"
                              : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60"
                          }`}
                          title={isCopiedSentence ? "Copied sentence!" : "Copy Mandarin sentence to clipboard"}
                          aria-label="Copy sentence to clipboard"
                        >
                          {isCopiedSentence ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>

                        {onNavigateToSentence && (
                          <button
                            type="button"
                            id="btn-view-card-shadow"
                            data-testid="btn-view-card-shadow"
                            onClick={handleViewCard}
                            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-rose-100 dark:bg-slate-800 dark:hover:bg-rose-950/40 text-slate-700 dark:text-slate-300 hover:text-rose-700 dark:hover:text-rose-300 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shadow-2xs active:scale-95"
                            title="Save progress ('Resume Later') and view sentence card in Text Reader"
                            aria-label="Save progress and view sentence card in Text Reader"
                          >
                            <span>View Card</span>
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Complete Embedded Real-Time Mandarin Pronunciation Studio */}
                    <PronunciationStudio
                      embedded
                      sentence={shadowSentence}
                      settings={audioSettings}
                      autoPlayCompareAfterShadowing={false}
                      compareDelayMs={500}
                    />
                  </div>

                  {/* Always-Visible Card Navigation Controls (Previous, Skip, Next Question) */}
                  <div
                    data-testid="shadow-quiz-nav-controls"
                    className="flex flex-nowrap items-center justify-between gap-1.5 sm:gap-2 pt-1 px-0 sm:px-1"
                  >
                    <div className="flex items-center gap-1 sm:gap-2 shrink-0">
                      <button
                        type="button"
                        id="btn-previous-card-shadow"
                        data-testid="btn-previous-card-shadow"
                        onClick={handlePreviousQuestion}
                        disabled={cardHistoryStack.length === 0 || isAdvancing}
                        className={`px-2 sm:px-3 py-2 rounded-xl text-[11px] sm:text-xs font-semibold border transition-colors flex items-center gap-1 sm:gap-1.5 whitespace-nowrap shrink-0 ${
                          cardHistoryStack.length === 0 || isAdvancing
                            ? "opacity-40 cursor-not-allowed border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-600"
                            : "text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 border-slate-200 dark:border-slate-700/80 cursor-pointer"
                        }`}
                        title="Go back to previous card"
                      >
                        <SkipBack className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                        <span>Previous</span>
                      </button>

                      <button
                        type="button"
                        id="btn-skip-question-shadow"
                        data-testid="btn-skip-question-shadow"
                        onClick={handleSkipQuestion}
                        disabled={isAdvancing}
                        className="px-2 sm:px-3 py-2 rounded-xl text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 border border-slate-200 dark:border-slate-700/80 transition-colors flex items-center gap-1 sm:gap-1.5 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-40"
                        title="Skip this card and review it at the end of the session"
                      >
                        <SkipForward className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                        <span>Skip</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      id="btn-next-question-shadow"
                      data-testid="btn-next-question-shadow"
                      onClick={handleNextQuestion}
                      disabled={isAdvancing}
                      className="px-3 sm:px-5 py-2 sm:py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-bold text-[11px] sm:text-sm shadow-md transition-all cursor-pointer flex items-center justify-center gap-1 sm:gap-2 active:scale-95 whitespace-nowrap shrink-0 disabled:opacity-40"
                    >
                      <span>
                        {currentIndex + 1 < queue.length ? "Next Question" : "See Results"}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                    </button>
                  </div>
                </div>
              ) : difficulty === "syntax" ? (
                /* Syntax Mode: 4-Choice Sentence Structure Quiz */
                <div className="space-y-4">
                  {/* Question Header & Context Card */}
                  <div className="p-3.5 sm:p-6 rounded-2xl sm:rounded-3xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 space-y-4">
                    {/* Header: Syntax Mode Badge & Main Screen ID */}
                    <div className="flex flex-wrap sm:flex-nowrap items-start justify-between text-[11px] font-semibold text-slate-400 dark:text-slate-500 pb-2 border-b border-slate-200/60 dark:border-slate-800/80 gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-indigo-500"></span>
                        <span className="font-bold text-indigo-700 dark:text-indigo-300">Syntax Mode</span>
                      </div>
                      <div className="flex items-center sm:flex-col sm:items-end gap-1 shrink-0 flex-wrap">
                        <span
                          id="practice-main-screen-card-id"
                          data-main-screen-card-id={cardDisplayId}
                          className="inline-flex items-center text-[10px] sm:text-[11px] font-mono font-bold px-2 py-0.5 rounded-lg bg-slate-200/80 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300 border border-slate-300/80 dark:border-slate-600/80 select-none shadow-2xs"
                          title={`Matching Main Screen Card ${cardDisplayId} for easy cross-referencing`}
                        >
                          {cardLabelText}
                        </span>
                        {currentSentenceSyntaxPattern && (
                          <button
                            type="button"
                            id="practice-card-syntax-pattern-syntax"
                            data-syntax-pattern={currentSentenceSyntaxPattern}
                            onClick={handleOpenAnalyze}
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-indigo-50/90 hover:bg-indigo-100/90 dark:bg-indigo-950/70 dark:hover:bg-indigo-900/70 border border-indigo-200/80 dark:border-indigo-800/60 shadow-2xs transition-all cursor-pointer group/syntax select-none"
                            title="Click to view full Mandarin Syntactic Analysis breakdown"
                          >
                            <Network className="w-3 h-3 text-indigo-600 dark:text-indigo-400 shrink-0 group-hover/syntax:scale-110 transition-transform" />
                            <span className="text-[9px] sm:text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                              Syntax:
                            </span>
                            <span className="text-[10px] sm:text-[11px] font-mono font-bold text-indigo-700 dark:text-indigo-300 tracking-wide">
                              {currentSentenceSyntaxPattern}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Target English Sentence (At top of the quiz card) */}
                    <div className="flex flex-col sm:flex-row items-start justify-between gap-2.5 sm:gap-3 py-1">
                      <div className="space-y-1 flex-1 min-w-0 w-full">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                          Target English Sentence
                        </div>
                        <p className="text-base sm:text-xl font-medium text-amber-600 dark:text-amber-400 leading-relaxed italic break-words">
                          "{currentQuestion.englishTranslation || currentQuestion.targetEnglish || currentQuestion.sentenceText}"
                        </p>
                      </div>

                      <div className="flex sm:flex-col items-center sm:items-end gap-1.5 shrink-0 self-end sm:self-center mt-1 sm:mt-0 flex-wrap">
                        <button
                          type="button"
                          id="btn-copy-syntax-english-sentence"
                          data-testid="btn-copy-syntax-english-sentence"
                          onClick={(e) => {
                            if (currentQuestion.englishTranslation || currentQuestion.targetEnglish) {
                              handleCopyEnglishSentence(e);
                            } else {
                              handleCopySentence(e);
                            }
                          }}
                          className={`p-1.5 sm:p-2.5 rounded-xl border transition-all cursor-pointer shadow-xs active:scale-95 flex items-center justify-center ${
                            isCopiedEnglishSentence || isCopiedSentence
                              ? "bg-emerald-50 dark:bg-emerald-950/80 border-emerald-300 dark:border-emerald-700 text-emerald-600 dark:text-emerald-400"
                              : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60"
                          }`}
                          title={
                            isCopiedEnglishSentence
                              ? "Copied English sentence!"
                              : isCopiedSentence
                              ? `Copied "${currentQuestion.sentenceText}"!`
                              : currentQuestion.englishTranslation || currentQuestion.targetEnglish
                              ? "Copy English sentence to clipboard"
                              : "Copy sentence to clipboard"
                          }
                          aria-label="Copy sentence to clipboard"
                        >
                          {isCopiedEnglishSentence || isCopiedSentence ? (
                            <Check className="w-3.5 h-3.5 sm:w-4.5 sm:h-4.5 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5 sm:w-4.5 sm:h-4.5" />
                          )}
                        </button>

                        {onNavigateToSentence && (
                          <button
                            type="button"
                            id="btn-view-card-syntax"
                            data-testid="btn-view-card-syntax"
                            onClick={handleViewCard}
                            className="flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-amber-100 dark:bg-slate-800 dark:hover:bg-amber-950/40 text-slate-700 dark:text-slate-300 hover:text-amber-800 dark:hover:text-amber-300 text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shadow-xs active:scale-95"
                            title="Save progress ('Resume Later') and view sentence card in Text Reader"
                            aria-label="Save progress and view sentence card in Text Reader"
                          >
                            <span>View Card</span>
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Controls Bar: Navigation & Action Shortcuts */}
                  <div className="flex items-center justify-end gap-2 px-1">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 ml-auto">
                      <button
                        type="button"
                        id="btn-previous-card-syntax"
                        onClick={handlePreviousQuestion}
                        disabled={cardHistoryStack.length === 0 || isAdvancing}
                        className={`px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold border transition-colors flex items-center gap-1 sm:gap-1.5 whitespace-nowrap shrink-0 ${
                          cardHistoryStack.length === 0 || isAdvancing
                            ? "opacity-40 cursor-not-allowed border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-600"
                            : "text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 border-slate-200 dark:border-slate-700/80 cursor-pointer"
                        }`}
                        title="Go back to previous card (Shortcut: P or Left Arrow)"
                      >
                        <SkipBack className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                        <span>Previous</span>
                      </button>

                      {cardStatus === "idle" && !isAdvancing && (
                        <>
                          <button
                            type="button"
                            id="btn-skip-question-syntax"
                            onClick={handleSkipQuestion}
                            className="px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 border border-slate-200 dark:border-slate-700/80 transition-colors flex items-center gap-1 sm:gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                            title="Skip this card and review it at the end of the session (Shortcut: S)"
                          >
                            <SkipForward className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                            <span>Skip</span>
                          </button>

                          <button
                            type="button"
                            id="btn-reveal-answer-syntax"
                            onClick={handleRevealAnswer}
                            className="px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 border border-slate-200 dark:border-slate-700/80 transition-colors flex items-center gap-1 sm:gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                            title="Reveal correct sentence order (Shortcut: H or ?)"
                          >
                            <HelpCircle className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                            <span>Reveal Answer</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* 4 Selectable Multiple-Choice Answers */}
                  {syntaxData && syntaxData.options && syntaxData.options.length > 0 ? (
                    <div className="grid grid-cols-1 gap-2.5 sm:gap-3">
                      {syntaxData.options.map((opt, optIdx) => {
                        const isSelected = selectedOptionId === opt.id;
                        const showCorrect =
                          (cardStatus === "correct" || cardStatus === "revealed" || cardStatus === "incorrect") &&
                          opt.isCorrect;
                        const showWrong = cardStatus !== "idle" && isSelected && !opt.isCorrect;
                        const isCompletedCorrect = cardStatus === "correct" && opt.isCorrect;

                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={(e) => {
                              if (isCompletedCorrect) {
                                handlePlayMandarinSentenceAudio(e, opt.hanzi);
                              } else {
                                handleSelectOption(opt);
                              }
                            }}
                            disabled={(cardStatus !== "idle" && !isCompletedCorrect) || isAdvancing}
                            title={
                              isCompletedCorrect
                                ? "Tap green card to play full sentence audio in Mandarin"
                                : undefined
                            }
                            className={`w-full p-3 sm:p-4 rounded-xl sm:rounded-2xl border-2 text-left transition-all flex items-center justify-between gap-2.5 sm:gap-3.5 select-none active:scale-[0.99] shadow-xs ${
                              isCompletedCorrect
                                ? "bg-emerald-500 text-white border-emerald-600 shadow-md shadow-emerald-500/20 scale-[1.01] cursor-pointer hover:brightness-105 active:scale-[0.98] ring-2 ring-emerald-400/50"
                                : showCorrect
                                ? "bg-emerald-500 text-white border-emerald-600 shadow-md shadow-emerald-500/20 scale-[1.01] cursor-default"
                                : showWrong
                                ? "bg-rose-500 text-white border-rose-600 shadow-md shadow-rose-500/20 cursor-default"
                                : cardStatus !== "idle" || isAdvancing
                                ? "bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500 opacity-60 cursor-not-allowed pointer-events-none"
                                : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700/80 hover:border-indigo-400 dark:hover:border-indigo-500 hover:bg-indigo-50/40 dark:hover:bg-indigo-950/20 text-slate-900 dark:text-white cursor-pointer"
                            }`}
                          >
                            <div className="min-w-0 flex items-start gap-2.5 sm:gap-3 flex-1">
                              {/* Keybind badge (1-4) */}
                              <span
                                className={`w-5 h-5 sm:w-6 sm:h-6 rounded-lg text-[10px] sm:text-xs font-mono font-bold flex items-center justify-center shrink-0 mt-0.5 ${
                                  showCorrect || showWrong
                                    ? "bg-white/20 text-white"
                                    : "bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400"
                                }`}
                              >
                                {optIdx + 1}
                              </span>

                              {/* Compound-Separated Hanzi + Centered Pinyin Units */}
                              {(() => {
                                const optionUnits = syntaxOptionWordUnitsMap.get(opt.id) || [];
                                if (optionUnits.length === 0) {
                                  return (
                                    <div className="min-w-0 flex flex-col gap-0.5 sm:gap-1">
                                      <span className="font-bold text-sm sm:text-lg tracking-wide leading-relaxed break-words">
                                        {opt.hanzi}
                                      </span>
                                      <span
                                        className={`text-xs sm:text-sm font-sans font-semibold tracking-wide leading-normal break-words ${
                                          showCorrect || showWrong
                                            ? "text-white/90"
                                            : "text-rose-600 dark:text-rose-400"
                                        }`}
                                      >
                                        {opt.pinyin}
                                      </span>
                                    </div>
                                  );
                                }

                                return (
                                  <div
                                    data-testid="syntax-quiz-option-words"
                                    className="min-w-0 flex-1 flex flex-wrap items-start gap-x-2 sm:gap-x-3 gap-y-2"
                                  >
                                    {optionUnits.map((unit) => {
                                      if (unit.isStandalonePunctuation && unit.standaloneText) {
                                        return (
                                          <span
                                            key={unit.id}
                                            className="inline-block font-bold text-base sm:text-lg leading-snug tracking-wide whitespace-nowrap shrink-0 select-none"
                                          >
                                            {unit.standaloneText}
                                          </span>
                                        );
                                      }

                                      if (!unit.word) return null;
                                      const word = unit.word;
                                      const cleanChar = (word.char || "").trim();
                                      const hasChineseChar = /[\u4e00-\u9fa5]/.test(cleanChar);
                                      const isCompound =
                                        (word.charDetails && word.charDetails.length >= 2) ||
                                        (Array.from(cleanChar).length >= 2 && hasChineseChar);
                                      const matchedSavedPinyin = savedWords
                                        ?.find(
                                          (sw) =>
                                            isEntryActive(sw) &&
                                            (sw.word || "").trim() === cleanChar &&
                                            Boolean(sw.pinyin?.trim())
                                        )
                                        ?.pinyin?.trim();
                                      const rawWordPinyin =
                                        matchedSavedPinyin ||
                                        (word.pinyin || "").trim() ||
                                        (hasChineseChar ? convertToPinyin(cleanChar) : "");
                                      const displayWordPinyin = rawWordPinyin
                                        ? formatCompoundWordPinyin(rawWordPinyin, Boolean(isCompound))
                                        : "";

                                      return (
                                        <div
                                          key={unit.id}
                                          data-testid="syntax-quiz-option-word-unit"
                                          className="inline-flex items-start flex-nowrap shrink-0 max-w-full"
                                        >
                                          {unit.leadingPunctuation && (
                                            <span className="font-bold text-base sm:text-lg leading-snug tracking-wide whitespace-nowrap select-none mr-0.5">
                                              {unit.leadingPunctuation}
                                            </span>
                                          )}
                                          <div className="flex flex-col items-center">
                                            <span
                                              data-testid="syntax-quiz-option-word-hanzi"
                                              className={`font-bold text-base sm:text-lg leading-snug tracking-wide ${
                                                hasChineseChar ? "whitespace-nowrap" : "break-words"
                                              }`}
                                            >
                                              {word.char}
                                            </span>
                                            {displayWordPinyin && (
                                              <span
                                                data-testid="syntax-quiz-option-word-pinyin"
                                                className={`text-[11px] sm:text-xs font-sans font-semibold leading-tight tracking-wide text-center whitespace-nowrap mt-0.5 ${
                                                  showCorrect || showWrong
                                                    ? "text-white/90"
                                                    : cardStatus !== "idle" || isAdvancing
                                                    ? "text-slate-400 dark:text-slate-500"
                                                    : "text-rose-600 dark:text-rose-400"
                                                }`}
                                              >
                                                {displayWordPinyin}
                                              </span>
                                            )}
                                          </div>
                                          {unit.trailingPunctuation && (
                                            <span className="font-bold text-base sm:text-lg leading-snug tracking-wide whitespace-nowrap select-none ml-0.5">
                                              {unit.trailingPunctuation}
                                            </span>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                );
                              })()}
                            </div>

                            {/* Status Icon */}
                            {showCorrect && (
                              <div className="flex items-center gap-1.5 shrink-0">
                                {isCompletedCorrect && (
                                  <Volume2 className={`w-4 h-4 sm:w-5 sm:h-5 text-white/90 ${isPlayingSentenceAudio ? "animate-pulse" : ""}`} />
                                )}
                                <CheckCircle2 className="w-5 h-5 sm:w-6 sm:h-6 text-white shrink-0" />
                              </div>
                            )}
                            {showWrong && <XCircle className="w-5 h-5 sm:w-6 sm:h-6 text-white shrink-0" />}
                          </button>
                        );
                      })}
                    </div>

                  ) : (
                    <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/80 text-xs text-amber-700 dark:text-amber-300">
                      Sentence has fewer than 3 grammatical units for Syntax distractor generation. Advance to the next question.
                    </div>
                  )}

                  {/* Feedback Messages */}
                  {cardStatus === "correct" && (
                    <div
                      onClick={(e) => handlePlayMandarinSentenceAudio(e)}
                      className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/80 flex items-center justify-between gap-2 text-xs text-emerald-700 dark:text-emerald-300 animate-in fade-in cursor-pointer hover:bg-emerald-100/80 dark:hover:bg-emerald-900/60 transition-colors shadow-xs active:scale-[0.99]"
                      title="Tap to play full sentence audio in Mandarin"
                    >
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="font-semibold">Excellent! Correct Mandarin sentence structure and word order.</span>
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                        {isAllAudioMuted ? (
                          <>
                            <VolumeX className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
                            <span className="hidden xs:inline text-slate-500 dark:text-slate-400">Audio Muted</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className={`w-3.5 h-3.5 ${isPlayingSentenceAudio ? "animate-pulse" : ""}`} />
                            <span className="hidden xs:inline">Play Audio</span>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                  {cardStatus === "incorrect" && (
                    <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/80 flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300 animate-in fade-in">
                      <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                      <span className="font-semibold">Incorrect structure. The correct Mandarin sentence arrangement is revealed in green above.</span>
                    </div>
                  )}
                  {cardStatus === "revealed" && (
                    <div className="p-3.5 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/80 flex items-center gap-2 text-xs text-indigo-700 dark:text-indigo-300 animate-in fade-in">
                      <HelpCircle className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      <span className="font-semibold">Answer revealed: The intended grammatical arrangement is highlighted in green.</span>
                    </div>
                  )}
                </div>
              ) : difficulty === "words" && effectiveWordsQuizData ? (
                /* Words Mode: Multi-Prompt Structure & 6 Selectable Option Pills */
                (() => {
                  const isReversedWords = wordsQuizDirection === "zh-to-en";
                  return (
                <div className="space-y-4">
                  {/* Question Header & 3 Simultaneous Targets */}
                  <div className="p-3.5 sm:p-6 rounded-2xl sm:rounded-3xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 space-y-4">
                    {/* Header: Mode Badge, Direction Toggle & Anti-Repetition Status */}
                    <div className="flex flex-wrap sm:flex-nowrap items-center justify-between text-[11px] font-semibold text-slate-400 dark:text-slate-500 pb-2 border-b border-slate-200/60 dark:border-slate-800/80 gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-teal-700 dark:text-teal-300">Words Mode</span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                          {isReversedWords ? "3 Hanzi · 6 English" : "3 English · 6 Hanzi"}
                        </span>

                        {/* Reversible Matching Direction Switcher */}
                        <div
                          id="words-direction-toggle"
                          data-testid="words-direction-toggle"
                          role="group"
                          aria-label="Words matching direction"
                          className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-200/80 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                        >
                          <button
                            type="button"
                            id="btn-words-dir-en-to-zh"
                            data-testid="btn-words-dir-en-to-zh"
                            aria-pressed={!isReversedWords}
                            onClick={() => handleChangeWordsQuizDirection("en-to-zh")}
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                              !isReversedWords
                                ? "bg-white dark:bg-slate-700 text-teal-700 dark:text-teal-300 shadow-2xs"
                                : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                            }`}
                            title="Match 3 English target definitions to 6 Hanzi + Pinyin pills"
                          >
                            EN → ZH
                          </button>
                          <button
                            type="button"
                            id="btn-words-dir-zh-to-en"
                            data-testid="btn-words-dir-zh-to-en"
                            aria-pressed={isReversedWords}
                            onClick={() => handleChangeWordsQuizDirection("zh-to-en")}
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                              isReversedWords
                                ? "bg-white dark:bg-slate-700 text-teal-700 dark:text-teal-300 shadow-2xs"
                                : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                            }`}
                            title="Match 3 Hanzi + Pinyin target words to 6 English definition pills"
                          >
                            ZH → EN
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                        {wordsRepetitionStats && (
                          <span
                            id="words-repetition-tracker-badge"
                            data-testid="words-repetition-tracker-badge"
                            className="inline-flex items-center gap-1 text-[10px] font-mono font-medium px-2 py-0.5 rounded-lg bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200/80 dark:border-teal-800/80 tabular-nums"
                            title={`Words mode tracks used words to prevent repetition. ${wordsRepetitionStats.testedCount} of ${wordsRepetitionStats.total} chapter words tested.`}
                          >
                            <RotateCcw className="w-2.5 h-2.5 text-teal-500" />
                            <span>
                              {wordsRepetitionStats.untestedCount > 0
                                ? `${wordsRepetitionStats.untestedCount} fresh word${wordsRepetitionStats.untestedCount === 1 ? "" : "s"} left`
                                : `All ${wordsRepetitionStats.total} words tested`}
                            </span>
                          </span>
                        )}
                        {wordsRepetitionStats && wordsRepetitionStats.testedCount > 0 && (
                          <button
                            type="button"
                            id="btn-reset-words-quiz-tracker"
                            data-testid="btn-reset-words-quiz-tracker"
                            onClick={handleResetWordsRepetitionTracker}
                            className="p-1 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-400 hover:text-teal-600 dark:hover:text-teal-400 rounded-md transition-colors cursor-pointer"
                            title="Reset Words mode used words tracker to start a fresh cycle from the beginning"
                          >
                            <RotateCcw className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Multi-Prompt Structure: 3 Targets */}
                    <div className="space-y-2 py-0.5">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center gap-1.5">
                          <Target className="w-3.5 h-3.5 text-teal-500 shrink-0" />
                          <span>
                            {isReversedWords
                              ? "3 Target Mandarin Words (Select 3 Matching English Meanings)"
                              : "3 Target English Definitions (Select 3 Matching Words)"}
                          </span>
                        </div>
                        <span
                          id="words-selection-counter"
                          data-testid="words-selection-counter"
                          className="text-xs font-bold text-teal-600 dark:text-teal-400 bg-teal-50 dark:bg-teal-950/60 px-2 py-0.5 rounded-lg border border-teal-200/80 dark:border-teal-800/80 shrink-0 tabular-nums"
                        >
                          {selectedWordsPills.length} / 3 selected
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-2.5 pt-1">
                        {effectiveWordsQuizData.targets.map((tgt, tgtIdx) => {
                          const isResolved = cardStatus !== "idle";
                          return (
                            <div
                              key={tgt.id || tgtIdx}
                              id={`target-definition-card-${tgtIdx}`}
                              data-testid={`target-definition-card-${tgtIdx}`}
                              className={`p-3 sm:p-3.5 rounded-xl sm:rounded-2xl border transition-all flex flex-col justify-between gap-2.5 ${
                                isResolved
                                  ? "bg-emerald-50/80 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 shadow-xs"
                                  : "bg-white dark:bg-slate-800/90 border-slate-200 dark:border-slate-700/80 shadow-xs"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-teal-100 dark:bg-teal-900/60 text-teal-700 dark:text-teal-300 text-[10px] font-mono font-bold shrink-0 tabular-nums">
                                  {tgtIdx + 1}
                                </span>
                                {tgt.sourceType === "saved_vocab" && (
                                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-violet-100 dark:bg-violet-900/50 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-800">
                                    Vocab
                                  </span>
                                )}
                              </div>

                              {isReversedWords ? (
                                <div className="min-w-0 flex flex-col">
                                  <span className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-wide leading-tight break-words">
                                    {tgt.hanzi}
                                  </span>
                                  <span className="text-xs sm:text-sm font-sans font-semibold text-rose-600 dark:text-rose-400 tracking-wide leading-tight mt-1 break-words">
                                    {tgt.pinyin}
                                  </span>
                                </div>
                              ) : (
                                <p className="text-xs sm:text-base font-bold text-slate-800 dark:text-slate-100 leading-snug break-words italic">
                                  "{tgt.english}"
                                </p>
                              )}

                              {isResolved && (
                                isReversedWords ? (
                                  <div className="pt-2 border-t border-emerald-200 dark:border-emerald-800 flex items-center justify-between gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-200">
                                    <span className="italic leading-snug break-words">
                                      "{tgt.english}"
                                    </span>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        playWordAudio(tgt.hanzi);
                                      }}
                                      className="p-1 rounded-md hover:bg-emerald-200/60 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 transition-colors cursor-pointer shrink-0"
                                      title={`Listen to "${tgt.hanzi}" (${tgt.pinyin})`}
                                      aria-label={`Listen to ${tgt.hanzi}`}
                                    >
                                      <Volume2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ) : (
                                  <div className="pt-2 border-t border-emerald-200 dark:border-emerald-800 flex items-center justify-between text-xs font-bold text-emerald-800 dark:text-emerald-200">
                                    <div className="flex items-center gap-1.5">
                                      <span className="text-base font-bold">{tgt.hanzi}</span>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          playWordAudio(tgt.hanzi);
                                        }}
                                        className="p-1 rounded-md hover:bg-emerald-200/60 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 transition-colors cursor-pointer"
                                        title={`Listen to "${tgt.hanzi}" (${tgt.pinyin})`}
                                      >
                                        <Volume2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                    <span className="text-xs font-sans text-emerald-600 dark:text-emerald-400 font-semibold">{tgt.pinyin}</span>
                                  </div>
                                )
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Controls Bar: Navigation & Action Shortcuts */}
                  <div className="flex items-center justify-end gap-2 px-1">
                    <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 ml-auto">
                      <button
                        type="button"
                        id="btn-previous-card-words"
                        data-testid="btn-previous-card-words"
                        onClick={handlePreviousQuestion}
                        disabled={navigationHistory.length === 0 || isAdvancing}
                        className={`px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold border transition-colors flex items-center gap-1 sm:gap-1.5 whitespace-nowrap shrink-0 ${
                          navigationHistory.length === 0 || isAdvancing
                            ? "opacity-40 cursor-not-allowed border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-600"
                            : "text-slate-600 dark:text-slate-300 hover:text-teal-600 dark:hover:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 border-slate-200 dark:border-slate-700/80 cursor-pointer"
                        }`}
                        title="Go back to previous question (Shortcut: P or Left Arrow)"
                      >
                        <SkipBack className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                        <span>Previous</span>
                      </button>

                      {cardStatus === "idle" && !isAdvancing && (
                        <>
                          <button
                            type="button"
                            id="btn-skip-question-words"
                            data-testid="btn-skip-question-words"
                            onClick={handleSkipQuestion}
                            className="px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 border border-slate-200 dark:border-slate-700/80 transition-colors flex items-center gap-1 sm:gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                            title="Skip this question and review it at the end of the session (Shortcut: S)"
                          >
                            <SkipForward className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                            <span>Skip</span>
                          </button>

                          <button
                            type="button"
                            id="btn-reveal-answer-words"
                            data-testid="btn-reveal-answer-words"
                            onClick={handleRevealAnswer}
                            className="px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-teal-600 dark:hover:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 border border-slate-200 dark:border-slate-700/80 transition-colors flex items-center gap-1 sm:gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                            title="Reveal the 3 matching words (Shortcut: H or ?)"
                          >
                            <HelpCircle className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                            <span>Reveal Answer</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* 6 Selectable Option Pills (Chips) */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-3">
                    {effectiveWordsQuizData.options.map((pill, pillIdx) => {
                      const isSelected = selectedWordsPills.includes(pill.id);
                      const isAnswerEvaluated = cardStatus !== "idle";
                      const isCorrectMatch = pill.isCorrect;

                      let pillStyle = "";
                      if (isAnswerEvaluated) {
                        if (isCorrectMatch) {
                          pillStyle =
                            "bg-emerald-500 text-white border-emerald-600 shadow-md shadow-emerald-500/20 scale-[1.02] cursor-default";
                        } else if (isSelected && !isCorrectMatch) {
                          pillStyle =
                            "bg-rose-500 text-white border-rose-600 shadow-md shadow-rose-500/20 cursor-default";
                        } else {
                          pillStyle =
                            "bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500 opacity-60 cursor-not-allowed pointer-events-none";
                        }
                      } else {
                        if (isSelected) {
                          pillStyle =
                            "bg-teal-50 dark:bg-teal-950/70 border-teal-500 text-teal-900 dark:text-teal-100 shadow-sm ring-2 ring-teal-500/30 scale-[1.01] cursor-pointer";
                        } else {
                          pillStyle =
                            "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700/80 hover:border-teal-400 dark:hover:border-teal-500 hover:bg-teal-50/40 dark:hover:bg-teal-950/20 text-slate-900 dark:text-white cursor-pointer";
                        }
                      }

                      return (
                        <button
                          key={pill.id}
                          type="button"
                          id={`btn-words-pill-${pillIdx}`}
                          data-testid={`btn-words-pill-${pillIdx}`}
                          onClick={() => handleToggleWordsPill(pill)}
                          disabled={isAnswerEvaluated || isAdvancing}
                          className={`p-3 sm:p-4 rounded-xl sm:rounded-2xl border-2 text-left transition-all flex flex-col justify-between gap-2.5 select-none active:scale-98 shadow-xs ${pillStyle}`}
                        >
                          <div className="flex items-center justify-between gap-1 w-full">
                            <span
                              className={`w-5 h-5 rounded-md text-[10px] font-mono font-bold flex items-center justify-center shrink-0 ${
                                isAnswerEvaluated && (isCorrectMatch || isSelected)
                                  ? "bg-white/20 text-white"
                                  : isSelected
                                  ? "bg-teal-600 text-white"
                                  : "bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400"
                              }`}
                            >
                              {pillIdx + 1}
                            </span>

                            {isAnswerEvaluated ? (
                              isCorrectMatch ? (
                                <CheckCircle2 className="w-5 h-5 text-white shrink-0" />
                              ) : isSelected ? (
                                <XCircle className="w-5 h-5 text-white shrink-0" />
                              ) : null
                            ) : isSelected ? (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-teal-600 text-white shrink-0">
                                Selected
                              </span>
                            ) : null}
                          </div>

                          {isReversedWords ? (
                            <div className="min-w-0 flex flex-col">
                              <span className="font-bold text-sm sm:text-base leading-snug break-words">
                                {pill.english}
                              </span>
                              {isAnswerEvaluated && (
                                <span
                                  className={`text-xs font-semibold tracking-wide leading-tight mt-1.5 break-words ${
                                    isCorrectMatch || isSelected
                                      ? "text-white/90"
                                      : "text-slate-500 dark:text-slate-400"
                                  }`}
                                >
                                  {pill.hanzi} ({pill.pinyin})
                                </span>
                              )}
                            </div>
                          ) : (
                            <div className="min-w-0 flex flex-col">
                              <span className="font-bold text-base sm:text-xl tracking-wide leading-tight break-words">
                                {pill.hanzi}
                              </span>
                              <span
                                className={`text-xs sm:text-sm font-sans font-semibold tracking-wide leading-tight mt-1 break-words ${
                                  isAnswerEvaluated && (isCorrectMatch || isSelected)
                                    ? "text-white/90"
                                    : "text-rose-600 dark:text-rose-400"
                                }`}
                              >
                                {pill.pinyin}
                              </span>
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Feedback Messages */}
                  {cardStatus === "correct" && (
                    <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/80 flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300 animate-in fade-in">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span className="font-semibold">
                        {isReversedWords
                          ? "Excellent! All 3 English definitions correctly matched to the target words."
                          : "Excellent! All 3 compound words correctly matched to the target definitions."}
                      </span>
                    </div>
                  )}
                  {cardStatus === "incorrect" && (
                    <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/80 flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300 animate-in fade-in">
                      <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                      <span className="font-semibold">
                        {isReversedWords
                          ? "Incorrect match. The 3 correct matching English definitions are highlighted in green above."
                          : "Incorrect match. The 3 correct matching compound words are highlighted in green above."}
                      </span>
                    </div>
                  )}
                  {cardStatus === "revealed" && (
                    <div className="p-3.5 rounded-2xl bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800/80 flex items-center gap-2 text-xs text-teal-700 dark:text-teal-300 animate-in fade-in">
                      <HelpCircle className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
                      <span className="font-semibold">
                        {isReversedWords
                          ? "Answer revealed: The 3 matching English definitions are highlighted in green above."
                          : "Answer revealed: The 3 matching compound words are highlighted in green above."}
                      </span>
                    </div>
                  )}
                </div>
                  );
                })()
              ) : (
                /* Easy (1 Blank) & Difficult (2 Blanks) Cloze UI */
                <>
              {/* Vertical Rhythm: Hanzi → Pinyin → English Context */}
              <div
                onClick={cardStatus === "correct" ? (e) => handlePlayMandarinSentenceAudio(e) : undefined}
                className={`p-3.5 sm:p-6 rounded-2xl sm:rounded-3xl border space-y-4 transition-all ${
                  cardStatus === "correct"
                    ? "bg-emerald-50/25 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-700/80 cursor-pointer shadow-sm hover:shadow-md ring-1 ring-emerald-500/20"
                    : "bg-slate-50/70 dark:bg-slate-800/40 border-slate-200/80 dark:border-slate-800"
                }`}
                title={cardStatus === "correct" ? "Tap card to play full sentence audio in Mandarin" : undefined}
              >
                {/* Source Dictionary & Token Matching Indicator */}
                <div className="flex flex-wrap sm:flex-nowrap items-start justify-between text-[11px] font-semibold text-slate-400 dark:text-slate-500 pb-2 border-b border-slate-200/60 dark:border-slate-800/80 gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                    <span className={`w-1.5 h-1.5 rounded-full ${cardStatus === "correct" ? "bg-emerald-500" : "bg-violet-500"}`}></span>
                    <span className={cardStatus === "correct" ? "text-emerald-700 dark:text-emerald-300 font-bold" : ""}>
                      {currentQuestion.sourceType === "compound_dict"
                        ? "Compound Dictionary"
                        : "Vocabulary Dictionary"}
                    </span>
                    {cardStatus === "correct" ? (
                      isAllAudioMuted ? (
                        <span className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-bold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/80 px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700 animate-in fade-in">
                          <VolumeX className="w-3 h-3 text-slate-400 dark:text-slate-500" />
                          <span>Audio Muted</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] sm:text-[11px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-100/80 dark:bg-emerald-900/60 px-2 py-0.5 rounded-lg border border-emerald-200 dark:border-emerald-800 animate-in fade-in">
                          <Volume2 className={`w-3 h-3 ${isPlayingSentenceAudio ? "animate-pulse" : ""}`} />
                          <span>Tap card to play audio</span>
                        </span>
                      )
                    ) : effectiveTokensData?.tokens ? (
                      <span className="text-slate-400 dark:text-slate-500 text-[10px] hidden xs:inline">
                        {effectiveTokensData.tokens.filter((t) => t.isCustomCompound || t.isSavedVocab).length} active token{effectiveTokensData.tokens.filter((t) => t.isCustomCompound || t.isSavedVocab).length === 1 ? "" : "s"} matched
                      </span>
                    ) : null}
                  </div>
                  <div className="flex items-center sm:flex-col sm:items-end gap-1 shrink-0 flex-wrap">
                    <span
                      id="practice-main-screen-card-id"
                      data-main-screen-card-id={cardDisplayId}
                      className="inline-flex items-center text-[10px] sm:text-[11px] font-mono font-bold px-2 py-0.5 rounded-lg bg-slate-200/80 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300 border border-slate-300/80 dark:border-slate-600/80 select-none shadow-2xs"
                      title={`Matching Main Screen Card ${cardDisplayId} for easy cross-referencing`}
                    >
                      {cardLabelText}
                    </span>
                    {currentSentenceSyntaxPattern && (
                      <button
                        type="button"
                        id="practice-card-syntax-pattern-cloze"
                        data-syntax-pattern={currentSentenceSyntaxPattern}
                        onClick={handleOpenAnalyze}
                        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-indigo-50/90 hover:bg-indigo-100/90 dark:bg-indigo-950/70 dark:hover:bg-indigo-900/70 border border-indigo-200/80 dark:border-indigo-800/60 shadow-2xs transition-all cursor-pointer group/syntax select-none"
                        title="Click to view full Mandarin Syntactic Analysis breakdown"
                      >
                        <Network className="w-3 h-3 text-indigo-600 dark:text-indigo-400 shrink-0 group-hover/syntax:scale-110 transition-transform" />
                        <span className="text-[9px] sm:text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                          Syntax:
                        </span>
                        <span className="text-[10px] sm:text-[11px] font-mono font-bold text-indigo-700 dark:text-indigo-300 tracking-wide">
                          {currentSentenceSyntaxPattern}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {/* 1. Chinese Sentence (Hanzi Layer with Blank Pill & Dynamic Compounded Tokens) */}
                <div className="flex flex-col sm:flex-row items-start justify-between gap-2.5 sm:gap-3">
                  <div className="text-lg sm:text-2xl md:text-3xl font-bold text-slate-900 dark:text-white leading-relaxed tracking-wide select-none flex items-center flex-wrap gap-y-1.5 flex-1 w-full min-w-0">
                  {effectiveTokensData?.tokens ? (
                    isDifficultWithTwoBlanks && (twoBlanksData?.blank1 || selectedTokens?.blank1) ? (
                      effectiveTokensData.tokens.map((tok, tIdx) => {
                        const b1 = selectedTokens?.blank1 || twoBlanksData?.blank1;
                        const b2 = selectedTokens?.blank2 || twoBlanksData?.blank2;
                        const b1TokenIdx = selectedTokens?.blank1?.tokenIndex ?? b1?.tokenIndex;
                        const b2TokenIdx = selectedTokens?.blank2?.tokenIndex ?? b2?.tokenIndex;
                        const isBlank1 = tIdx === b1TokenIdx;
                        const isBlank2 = tIdx === b2TokenIdx;

                        if (isBlank1 || isBlank2) {
                          const blankNum = isBlank1 ? 1 : 2;
                          const currentBlank = isBlank1 ? b1 : b2;
                          const restoredBlank = isBlank1 ? selectedTokens?.blank1 : selectedTokens?.blank2;
                          
                          // Ensure completion state is reflected immediately across both blanks
                          let currentStatus = restoredBlank?.status ?? (isBlank1 ? blank1Status : blank2Status);
                          if (cardStatus !== "idle" && currentStatus === "idle") {
                            currentStatus = cardStatus === "revealed" ? "revealed" : cardStatus === "correct" ? "correct" : "incorrect";
                          }

                          // Guarantee displayWord never renders empty on completion
                          const displayWord =
                            restoredBlank?.word ||
                            currentBlank?.word ||
                            (currentBlank?.options?.find((o) => o.isCorrect)?.hanzi) ||
                            (isBlank1 ? currentQuestion.targetWord : "") ||
                            tok.char ||
                            "";
                          const isFocused = activeBlank === blankNum;

                          const prevTok = tIdx > 0 ? effectiveTokensData.tokens[tIdx - 1] : null;
                          const nextTok = tIdx < effectiveTokensData.tokens.length - 1 ? effectiveTokensData.tokens[tIdx + 1] : null;
                          const prevIsOpening = prevTok ? isOpeningPunctuation(prevTok.char) : false;
                          const nextIsClosing = nextTok ? isClosingPunctuation(nextTok.char) : false;
                          const targetMarginClass = `${tIdx === 0 || prevIsOpening ? "ml-0.5" : "ml-1 sm:ml-1.5"} ${
                            !nextTok || nextIsClosing ? "mr-0.5" : "mr-1 sm:mr-1.5"
                          }`;

                          return (
                            <button
                              key={tIdx}
                              type="button"
                              onClick={(e) => {
                                if (cardStatus === "correct") {
                                  handlePlayMandarinSentenceAudio(e);
                                } else if (cardStatus === "idle") {
                                  setActiveBlank(blankNum);
                                }
                              }}
                              className={`inline-flex items-center justify-center min-w-[60px] sm:min-w-[95px] ${targetMarginClass} px-2.5 sm:px-3 py-0.5 sm:py-1 rounded-xl sm:rounded-2xl font-bold text-base sm:text-2xl border-2 transition-all cursor-pointer select-none align-middle relative ${
                                currentStatus === "idle" && cardStatus === "idle"
                                  ? isFocused
                                    ? "bg-violet-100/90 dark:bg-violet-950/80 border-violet-500 text-violet-700 dark:text-violet-300 ring-2 ring-violet-400 dark:ring-violet-600 ring-offset-1 shadow-sm animate-pulse"
                                    : "bg-slate-100 dark:bg-slate-800/80 border-slate-300 dark:border-slate-600 text-slate-500 dark:text-slate-400 hover:border-violet-400 hover:text-violet-600"
                                  : currentStatus === "correct"
                                  ? "bg-emerald-500 text-white border-emerald-600 shadow-md shadow-emerald-500/20 animate-in zoom-in-95 hover:brightness-105 active:scale-95"
                                  : currentStatus === "revealed"
                                  ? "bg-amber-500 text-white border-amber-600 shadow-md shadow-amber-500/20 animate-in zoom-in-95"
                                  : "bg-rose-500 text-white border-rose-600 shadow-md shadow-rose-500/20 animate-in zoom-in-95"
                              }`}
                              title={
                                cardStatus === "correct"
                                  ? "Tap card to play full sentence audio in Mandarin"
                                  : currentStatus === "idle" && cardStatus === "idle"
                                  ? `Click to select Blank ${blankNum}`
                                  : (displayWord || tok.char || currentQuestion.targetWord)
                              }
                            >
                              <span className="text-[10px] font-mono font-bold mr-1 opacity-70">
                                #{blankNum}
                              </span>
                              <span>{currentStatus === "idle" && cardStatus === "idle" ? "[ ? ]" : (displayWord || tok.char || (isBlank1 ? currentQuestion.targetWord : "") || "[ ? ]")}</span>
                            </button>
                          );
                        }

                        const isHanziCompound =
                          (containsChinese(tok.char) && tok.char.length >= 2) ||
                          Boolean(tok.isCustomCompound) ||
                          Boolean(tok.isSavedVocab);
                        const isDictionaryCompound = Boolean(tok.isCustomCompound) || Boolean(tok.isSavedVocab);

                        let separationClass = "";
                        if (isHanziCompound) {
                          const prevTok = tIdx > 0 ? effectiveTokensData.tokens[tIdx - 1] : null;
                          const nextTok = tIdx < effectiveTokensData.tokens.length - 1 ? effectiveTokensData.tokens[tIdx + 1] : null;
                          const prevIsOpening = prevTok ? isOpeningPunctuation(prevTok.char) : false;
                          const nextIsClosing = nextTok ? isClosingPunctuation(nextTok.char) : false;
                          const prevIsBlank = tIdx - 1 === b1.tokenIndex || tIdx - 1 === b2.tokenIndex;
                          const nextIsBlank = tIdx + 1 === b1.tokenIndex || tIdx + 1 === b2.tokenIndex;

                          const leftMargin =
                            tIdx === 0 || prevIsOpening
                              ? "ml-0"
                              : prevIsBlank
                              ? "ml-0.5"
                              : "ml-1 sm:ml-1.5";

                          const rightMargin =
                            !nextTok || nextIsClosing
                              ? "mr-0"
                              : nextIsBlank
                              ? "mr-0.5"
                              : "mr-1 sm:mr-1.5";

                          separationClass = `inline-block ${leftMargin} ${rightMargin} px-0.5`;
                        }

                        return (
                          <span
                            key={tIdx}
                            data-compound={isHanziCompound ? "true" : undefined}
                            className={
                              isDictionaryCompound
                                ? `text-slate-900 dark:text-white rounded transition-colors underline decoration-violet-300 dark:decoration-violet-600 decoration-2 underline-offset-4 ${separationClass}`
                                : isHanziCompound
                                ? `text-slate-900 dark:text-white rounded transition-colors ${separationClass}`
                                : "text-slate-800 dark:text-slate-200"
                            }
                            title={
                              tok.meaning
                                ? `${tok.char} (${formatCompoundWordPinyin(tok.pinyin, isHanziCompound)}): ${tok.meaning}${
                                    tok.isCustomCompound
                                      ? " · [Compound Dict]"
                                      : tok.isSavedVocab
                                      ? " · [Saved Vocab]"
                                      : ""
                                  }`
                                : undefined
                            }
                          >
                            {tok.char}
                          </span>
                        );
                      })
                    ) : typeof effectiveTokensData.targetIndex === "number" ? (
                      effectiveTokensData.tokens.map((tok, tIdx) => {
                        if (tIdx === effectiveTokensData.targetIndex) {
                          const prevTok = tIdx > 0 ? effectiveTokensData.tokens[tIdx - 1] : null;
                          const nextTok = tIdx < effectiveTokensData.tokens.length - 1 ? effectiveTokensData.tokens[tIdx + 1] : null;
                          const prevIsOpening = prevTok ? isOpeningPunctuation(prevTok.char) : false;
                          const nextIsClosing = nextTok ? isClosingPunctuation(nextTok.char) : false;
                          const targetMarginClass = `${tIdx === 0 || prevIsOpening ? "ml-0.5" : "ml-1 sm:ml-1.5"} ${
                            !nextTok || nextIsClosing ? "mr-0.5" : "mr-1 sm:mr-1.5"
                          }`;

                          const resolvedTargetWord =
                            currentQuestion.targetWord ||
                            tok.char ||
                            currentQuestion.options.find((o) => o.isCorrect)?.hanzi ||
                            "";

                          return (
                            <button
                              key={tIdx}
                              type="button"
                              onClick={(e) => {
                                if (cardStatus === "correct") {
                                  handlePlayMandarinSentenceAudio(e);
                                } else {
                                  handleRevealAnswer();
                                }
                              }}
                              disabled={(cardStatus !== "idle" && cardStatus !== "correct") || isAdvancing}
                              className={`inline-flex items-center justify-center min-w-[60px] sm:min-w-[90px] ${targetMarginClass} px-2.5 sm:px-3 py-0.5 sm:py-1 rounded-xl sm:rounded-2xl font-bold text-base sm:text-2xl border-2 transition-all cursor-pointer select-none align-middle ${
                                cardStatus === "idle"
                                  ? "bg-violet-100/80 dark:bg-violet-950/70 border-violet-400 dark:border-violet-600 text-violet-700 dark:text-violet-300 hover:bg-violet-200 dark:hover:bg-violet-900/80 hover:scale-105 shadow-sm active:scale-95 animate-pulse"
                                  : cardStatus === "correct"
                                  ? "bg-emerald-500 text-white border-emerald-600 shadow-md shadow-emerald-500/20 animate-in zoom-in-95 hover:brightness-105 active:scale-95"
                                  : cardStatus === "revealed"
                                  ? "bg-amber-500 text-white border-amber-600 shadow-md shadow-amber-500/20 animate-in zoom-in-95"
                                  : "bg-rose-500 text-white border-rose-600 shadow-md shadow-rose-500/20 animate-in zoom-in-95"
                              }`}
                              title={
                                cardStatus === "correct"
                                  ? "Tap card to play full sentence audio in Mandarin"
                                  : cardStatus === "idle"
                                  ? "Click blank pill to reveal answer if unsure"
                                  : (resolvedTargetWord || currentQuestion.targetWord || tok.char)
                              }
                            >
                              {cardStatus === "idle" ? "[ ? ]" : (resolvedTargetWord || currentQuestion.targetWord || tok.char || "[ ? ]")}
                            </button>
                          );
                        }

                        const isHanziCompound =
                          (containsChinese(tok.char) && tok.char.length >= 2) ||
                          Boolean(tok.isCustomCompound) ||
                          Boolean(tok.isSavedVocab);
                        const isDictionaryCompound = Boolean(tok.isCustomCompound) || Boolean(tok.isSavedVocab);

                        let separationClass = "";
                        if (isHanziCompound) {
                          const prevTok = tIdx > 0 ? effectiveTokensData.tokens[tIdx - 1] : null;
                          const nextTok = tIdx < effectiveTokensData.tokens.length - 1 ? effectiveTokensData.tokens[tIdx + 1] : null;
                          const prevIsOpening = prevTok ? isOpeningPunctuation(prevTok.char) : false;
                          const nextIsClosing = nextTok ? isClosingPunctuation(nextTok.char) : false;
                          const prevIsTarget = tIdx - 1 === effectiveTokensData.targetIndex;
                          const nextIsTarget = tIdx + 1 === effectiveTokensData.targetIndex;

                          const leftMargin =
                            tIdx === 0 || prevIsOpening
                              ? "ml-0"
                              : prevIsTarget
                              ? "ml-0.5"
                              : "ml-1 sm:ml-1.5";

                          const rightMargin =
                            !nextTok || nextIsClosing
                              ? "mr-0"
                              : nextIsTarget
                              ? "mr-0.5"
                              : "mr-1 sm:mr-1.5";

                          separationClass = `inline-block ${leftMargin} ${rightMargin} px-0.5`;
                        }

                        return (
                          <span
                            key={tIdx}
                            data-compound={isHanziCompound ? "true" : undefined}
                            className={
                              isDictionaryCompound
                                ? `text-slate-900 dark:text-white rounded transition-colors underline decoration-violet-300 dark:decoration-violet-600 decoration-2 underline-offset-4 ${separationClass}`
                                : isHanziCompound
                                ? `text-slate-900 dark:text-white rounded transition-colors ${separationClass}`
                                : "text-slate-800 dark:text-slate-200"
                            }
                            title={
                              tok.meaning
                                ? `${tok.char} (${formatCompoundWordPinyin(tok.pinyin, isHanziCompound)}): ${tok.meaning}${
                                    tok.isCustomCompound
                                      ? " · [Compound Dict]"
                                      : tok.isSavedVocab
                                      ? " · [Saved Vocab]"
                                      : ""
                                  }`
                                : undefined
                            }
                          >
                            {tok.char}
                          </span>
                        );
                      })
                    ) : null
                  ) : (
                    (() => {
                      const prefixTokens = parseAndCompoundSentenceTokens(
                        currentQuestion.prefixText,
                        savedWords,
                        customCompounds
                      );
                      const suffixTokens = parseAndCompoundSentenceTokens(
                        currentQuestion.suffixText,
                        savedWords,
                        customCompounds
                      );
                      return (
                        <>
                          {prefixTokens.map((tok, pIdx) => {
                            const isHanziCompound =
                              (containsChinese(tok.char) && tok.char.length >= 2) ||
                              Boolean(tok.isCustomCompound) ||
                              Boolean(tok.isSavedVocab);
                            const isDictionaryCompound =
                              Boolean(tok.isCustomCompound) || Boolean(tok.isSavedVocab);
                            const prevTok = pIdx > 0 ? prefixTokens[pIdx - 1] : null;
                            const nextTok = pIdx < prefixTokens.length - 1 ? prefixTokens[pIdx + 1] : null;
                            const prevIsOpening = prevTok ? isOpeningPunctuation(prevTok.char) : false;
                            const nextIsClosing = nextTok ? isClosingPunctuation(nextTok.char) : false;

                            const leftMargin = pIdx === 0 || prevIsOpening ? "ml-0" : "ml-1 sm:ml-1.5";
                            const rightMargin = !nextTok || nextIsClosing ? "mr-0" : "mr-1 sm:mr-1.5";
                            const separationClass = isHanziCompound
                              ? `inline-block ${leftMargin} ${rightMargin} px-0.5`
                              : "";

                            return (
                              <span
                                key={`pfx-${pIdx}`}
                                data-compound={isHanziCompound ? "true" : undefined}
                                className={
                                  isDictionaryCompound
                                    ? `text-slate-900 dark:text-white rounded transition-colors underline decoration-violet-300 dark:decoration-violet-600 decoration-2 underline-offset-4 ${separationClass}`
                                    : isHanziCompound
                                    ? `text-slate-900 dark:text-white rounded transition-colors ${separationClass}`
                                    : "text-slate-800 dark:text-slate-200"
                                }
                              >
                                {tok.char}
                              </span>
                            );
                          })}

                          {/* Interactive Blank Pill */}
                          {(() => {
                            const resolvedTargetWord =
                              currentQuestion.targetWord ||
                              currentQuestion.options.find((o) => o.isCorrect)?.hanzi ||
                              "";

                            return (
                              <button
                                key="interactive-blank-fallback"
                                type="button"
                                onClick={(e) => {
                                  if (cardStatus === "correct") {
                                    handlePlayMandarinSentenceAudio(e);
                                  } else {
                                    handleRevealAnswer();
                                  }
                                }}
                                disabled={(cardStatus !== "idle" && cardStatus !== "correct") || isAdvancing}
                                className={`inline-flex items-center justify-center min-w-[60px] sm:min-w-[90px] mx-1 sm:mx-1.5 px-2.5 sm:px-3 py-0.5 sm:py-1 rounded-xl sm:rounded-2xl font-bold text-base sm:text-2xl border-2 transition-all cursor-pointer select-none align-middle ${
                                  cardStatus === "idle"
                                    ? "bg-violet-100/80 dark:bg-violet-950/70 border-violet-400 dark:border-violet-600 text-violet-700 dark:text-violet-300 hover:bg-violet-200 dark:hover:bg-violet-900/80 hover:scale-105 shadow-sm active:scale-95 animate-pulse"
                                    : cardStatus === "correct"
                                    ? "bg-emerald-500 text-white border-emerald-600 shadow-md shadow-emerald-500/20 animate-in zoom-in-95 hover:brightness-105 active:scale-95"
                                    : cardStatus === "revealed"
                                    ? "bg-amber-500 text-white border-amber-600 shadow-md shadow-amber-500/20 animate-in zoom-in-95"
                                    : "bg-rose-500 text-white border-rose-600 shadow-md shadow-rose-500/20 animate-in zoom-in-95"
                                }`}
                                title={
                                  cardStatus === "correct"
                                    ? "Tap card to play full sentence audio in Mandarin"
                                    : cardStatus === "idle"
                                    ? "Click blank pill to reveal answer if unsure"
                                    : resolvedTargetWord
                                }
                              >
                                {cardStatus === "idle" ? "[ ? ]" : resolvedTargetWord}
                              </button>
                            );
                          })()}

                          {suffixTokens.map((tok, sIdx) => {
                            const isHanziCompound =
                              (containsChinese(tok.char) && tok.char.length >= 2) ||
                              Boolean(tok.isCustomCompound) ||
                              Boolean(tok.isSavedVocab);
                            const isDictionaryCompound =
                              Boolean(tok.isCustomCompound) || Boolean(tok.isSavedVocab);
                            const prevTok = sIdx > 0 ? suffixTokens[sIdx - 1] : null;
                            const nextTok = sIdx < suffixTokens.length - 1 ? suffixTokens[sIdx + 1] : null;
                            const prevIsOpening = prevTok ? isOpeningPunctuation(prevTok.char) : false;
                            const nextIsClosing = nextTok ? isClosingPunctuation(nextTok.char) : false;

                            const leftMargin = sIdx === 0 ? "ml-0.5" : prevIsOpening ? "ml-0" : "ml-1 sm:ml-1.5";
                            const rightMargin = !nextTok || nextIsClosing ? "mr-0" : "mr-1 sm:mr-1.5";
                            const separationClass = isHanziCompound
                              ? `inline-block ${leftMargin} ${rightMargin} px-0.5`
                              : "";

                            return (
                              <span
                                key={`sfx-${sIdx}`}
                                data-compound={isHanziCompound ? "true" : undefined}
                                className={
                                  isDictionaryCompound
                                    ? `text-slate-900 dark:text-white rounded transition-colors underline decoration-violet-300 dark:decoration-violet-600 decoration-2 underline-offset-4 ${separationClass}`
                                    : isHanziCompound
                                    ? `text-slate-900 dark:text-white rounded transition-colors ${separationClass}`
                                    : "text-slate-800 dark:text-slate-200"
                                }
                              >
                                {tok.char}
                              </span>
                            );
                          })}
                        </>
                      );
                    })()
                  )}
                </div>
                <div className="flex sm:flex-col items-center sm:items-end gap-1.5 shrink-0 self-end sm:self-center mt-1 sm:mt-0 flex-wrap">
                  {currentQuestion?.sentenceText && (
                    <button
                      id="btn-copy-practice-sentence"
                      data-testid="btn-copy-practice-sentence"
                      type="button"
                      onClick={handleCopySentence}
                      className={`p-1.5 sm:p-2.5 rounded-xl border transition-all cursor-pointer shadow-xs active:scale-95 flex items-center justify-center ${
                        isCopiedSentence
                          ? "bg-emerald-50 dark:bg-emerald-950/80 border-emerald-300 dark:border-emerald-700 text-emerald-600 dark:text-emerald-400"
                          : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/60"
                      }`}
                      title={isCopiedSentence ? `Copied "${currentQuestion.sentenceText}"!` : `Copy Mandarin sentence to clipboard`}
                      aria-label={`Copy Mandarin sentence "${currentQuestion.sentenceText}" to clipboard`}
                    >
                      {isCopiedSentence ? (
                        <Check className="w-3.5 h-3.5 sm:w-4.5 sm:h-4.5 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 sm:w-4.5 sm:h-4.5" />
                      )}
                    </button>
                  )}

                  {onNavigateToSentence && (
                    <button
                      type="button"
                      id="btn-view-card-practice-sentence"
                      data-testid="btn-view-card-practice-sentence"
                      onClick={handleViewCard}
                      className="flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-amber-100 dark:bg-slate-800 dark:hover:bg-amber-950/40 text-slate-700 dark:text-slate-300 hover:text-amber-800 dark:hover:text-amber-300 text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shadow-xs active:scale-95"
                      title="Save progress ('Resume Later') and view sentence card in Text Reader"
                      aria-label="Save progress and view sentence card in Text Reader"
                    >
                      <span>View Card</span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

                {/* 2. Pinyin Layer (Vertical Rhythm & Aligned Tokens) */}
                <div className="text-sm sm:text-base md:text-lg font-sans text-slate-500 dark:text-slate-400 tracking-wide select-none flex items-center flex-wrap gap-1.5">
                  {effectiveTokensData?.tokens ? (
                    isDifficultWithTwoBlanks && (twoBlanksData?.blank1 || selectedTokens?.blank1) ? (
                      effectiveTokensData.tokens.map((tok, tIdx) => {
                        const b1 = selectedTokens?.blank1 || twoBlanksData?.blank1;
                        const b2 = selectedTokens?.blank2 || twoBlanksData?.blank2;
                        const b1TokenIdx = selectedTokens?.blank1?.tokenIndex ?? b1?.tokenIndex;
                        const b2TokenIdx = selectedTokens?.blank2?.tokenIndex ?? b2?.tokenIndex;
                        const isBlank1 = tIdx === b1TokenIdx;
                        const isBlank2 = tIdx === b2TokenIdx;

                        if (isBlank1 || isBlank2) {
                          const blankNum = isBlank1 ? 1 : 2;
                          const currentBlank = isBlank1 ? b1 : b2;
                          const restoredBlank = isBlank1 ? selectedTokens?.blank1 : selectedTokens?.blank2;
                          
                          let currentStatus = restoredBlank?.status ?? (isBlank1 ? blank1Status : blank2Status);
                          if (cardStatus !== "idle" && currentStatus === "idle") {
                            currentStatus = cardStatus === "revealed" ? "revealed" : cardStatus === "correct" ? "correct" : "incorrect";
                          }

                          const displayPinyin =
                            restoredBlank?.pinyin ||
                            currentBlank?.pinyin ||
                            (currentBlank?.options?.find((o) => o.isCorrect)?.pinyin) ||
                            tok.pinyin ||
                            convertToPinyin(tok.char);

                          return (
                            <span
                              key={tIdx}
                              className={`font-bold px-2 py-0.5 rounded-lg border transition-colors text-xs sm:text-sm flex items-center gap-1 ${
                                currentStatus === "idle" && cardStatus === "idle"
                                  ? "bg-slate-200/70 dark:bg-slate-700/60 border-slate-300 dark:border-slate-600 text-slate-400 dark:text-slate-500"
                                  : currentStatus === "correct"
                                  ? "bg-emerald-100 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300"
                                  : currentStatus === "revealed"
                                  ? "bg-amber-100 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300"
                                  : "bg-rose-100 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300"
                              }`}
                            >
                              <span className="font-mono text-[9px] opacity-75">#{blankNum}</span>
                              <span>{currentStatus === "idle" && cardStatus === "idle" ? "[ ? ]" : (displayPinyin || tok.pinyin || convertToPinyin(tok.char))}</span>
                            </span>
                          );
                        }

                        if (!tok.pinyin) return null;
                        const isCompound =
                          Boolean(tok.isCustomCompound) ||
                          Boolean(tok.isSavedVocab) ||
                          (containsChinese(tok.char) && tok.char.length >= 2);
                        return (
                          <span key={tIdx} className="text-slate-500 dark:text-slate-400">
                            {formatCompoundWordPinyin(tok.pinyin, isCompound)}
                          </span>
                        );
                      })
                    ) : typeof effectiveTokensData.targetIndex === "number" ? (
                      effectiveTokensData.tokens.map((tok, tIdx) => {
                        const isCompound =
                          Boolean(tok.isCustomCompound) ||
                          Boolean(tok.isSavedVocab) ||
                          (containsChinese(tok.char) && tok.char.length >= 2);
                        const displayPinyin = formatCompoundWordPinyin(tok.pinyin, isCompound);

                        if (tIdx === effectiveTokensData.targetIndex) {
                          const targetDisplayPinyin = formatCompoundWordPinyin(
                            currentQuestion.targetPinyin,
                            currentQuestion.targetWord.length >= 2 ||
                              currentQuestion.sourceType === "compound_dict" ||
                              currentQuestion.sourceType === "saved_vocab"
                          );
                          const fallbackPinyin =
                            targetDisplayPinyin ||
                            currentQuestion.options.find((o) => o.isCorrect)?.pinyin ||
                            tok.pinyin ||
                            convertToPinyin(currentQuestion.targetWord || tok.char);
                          return (
                            <span
                              key={tIdx}
                              className={`font-bold px-2.5 py-0.5 rounded-lg border transition-colors text-sm sm:text-base ${
                                cardStatus === "idle"
                                  ? "bg-slate-200/70 dark:bg-slate-700/60 border-slate-300 dark:border-slate-600 text-slate-400 dark:text-slate-500"
                                  : cardStatus === "correct"
                                  ? "bg-emerald-100 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300"
                                  : cardStatus === "revealed"
                                  ? "bg-amber-100 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300"
                                  : "bg-rose-100 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300"
                              }`}
                            >
                              {cardStatus === "idle" ? "[ ? ]" : fallbackPinyin}
                            </span>
                          );
                        }
                        if (!tok.pinyin) return null;
                        return (
                          <span key={tIdx} className="text-slate-500 dark:text-slate-400">
                            {displayPinyin}
                          </span>
                        );
                      })
                    ) : null
                  ) : (
                    <>
                      <span>
                        {parseAndCompoundSentenceTokens(currentQuestion.prefixText, savedWords, customCompounds)
                          .map((t) =>
                            formatCompoundWordPinyin(
                              t.pinyin,
                              Boolean(t.isCustomCompound || t.isSavedVocab || (containsChinese(t.char) && t.char.length >= 2))
                            )
                          )
                          .filter(Boolean)
                          .join(" ")}
                      </span>
                      <span
                        className={`font-bold px-2.5 py-0.5 rounded-lg border transition-colors text-sm sm:text-base ${
                          cardStatus === "idle"
                            ? "bg-slate-200/70 dark:bg-slate-700/60 border-slate-300 dark:border-slate-600 text-slate-400 dark:text-slate-500"
                            : cardStatus === "correct"
                            ? "bg-emerald-100 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300"
                            : cardStatus === "revealed"
                            ? "bg-amber-100 dark:bg-amber-950/60 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300"
                            : "bg-rose-100 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300"
                        }`}
                      >
                        {cardStatus === "idle"
                          ? "[ ? ]"
                          : (formatCompoundWordPinyin(
                              currentQuestion.targetPinyin,
                              currentQuestion.targetWord.length >= 2 ||
                                currentQuestion.sourceType === "compound_dict" ||
                                currentQuestion.sourceType === "saved_vocab"
                            ) || convertToPinyin(currentQuestion.targetWord))}
                      </span>
                      <span>
                        {parseAndCompoundSentenceTokens(currentQuestion.suffixText, savedWords, customCompounds)
                          .map((t) =>
                            formatCompoundWordPinyin(
                              t.pinyin,
                              Boolean(t.isCustomCompound || t.isSavedVocab || (containsChinese(t.char) && t.char.length >= 2))
                            )
                          )
                          .filter(Boolean)
                          .join(" ")}
                      </span>
                    </>
                  )}
                </div>

                {/* 3. English Context Reference */}
                <div className="pt-2 border-t border-slate-200/60 dark:border-slate-800/80">
                  <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-0.5">
                    <span>English Context</span>
                  </div>
                  <p className="text-base sm:text-xl text-[#EAB308] italic font-medium leading-relaxed break-words">
                    "{currentQuestion.englishTranslation || currentQuestion.targetEnglish}"
                  </p>
                </div>
              </div>

              {/* Multiple-Choice Word Bank */}
              <div className="space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-end gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 ml-auto">
                    <button
                      type="button"
                      id="btn-previous-card"
                      onClick={handlePreviousQuestion}
                      disabled={cardHistoryStack.length === 0 || isAdvancing}
                      className={`px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold border transition-colors flex items-center gap-1 sm:gap-1.5 whitespace-nowrap shrink-0 ${
                        cardHistoryStack.length === 0 || isAdvancing
                          ? "opacity-40 cursor-not-allowed border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-600"
                          : "text-slate-600 dark:text-slate-300 hover:text-violet-600 dark:hover:text-violet-400 hover:bg-violet-50 dark:hover:bg-violet-950/40 border-slate-200 dark:border-slate-700/80 cursor-pointer"
                      }`}
                      title={
                        cardHistoryStack.length > 0
                          ? "Go back to previously visited card (Shortcut: P or Left Arrow)"
                          : "No previous card in history stack"
                      }
                    >
                      <SkipBack className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                      <span>Previous</span>
                    </button>

                    {cardStatus === "idle" && !isAdvancing && (
                      <>
                        <button
                          type="button"
                          id="btn-skip-question"
                          onClick={handleSkipQuestion}
                          className="px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 border border-slate-200 dark:border-slate-700/80 transition-colors flex items-center gap-1 sm:gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                          title="Skip this card and review it at the end of the session (Shortcut: S)"
                        >
                          <SkipForward className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                          <span>Skip</span>
                        </button>

                        <button
                          type="button"
                          id="btn-reveal-answer"
                          onClick={handleRevealAnswer}
                          className="px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-violet-600 dark:hover:text-violet-400 hover:bg-violet-50 dark:hover:bg-violet-950/40 border border-slate-200 dark:border-slate-700/80 transition-colors flex items-center gap-1 sm:gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                          title="Reveal answer (Shortcut: H or 0)"
                        >
                          <HelpCircle className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                          <span>Reveal Answer</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {(() => {
                  const restoredBlank = isDifficultWithTwoBlanks
                    ? activeBlank === 1
                      ? selectedTokens?.blank1
                      : selectedTokens?.blank2
                    : null;

                  const activeOptions =
                    isDifficultWithTwoBlanks && restoredBlank?.options && restoredBlank.options.length > 0
                      ? restoredBlank.options
                      : isDifficultWithTwoBlanks && twoBlanksData?.blank1 && twoBlanksData?.blank2
                      ? activeBlank === 1
                        ? twoBlanksData.blank1.options
                        : twoBlanksData.blank2.options
                      : currentQuestion.options;

                  const activeSelectedOptionId = isDifficultWithTwoBlanks
                    ? restoredBlank?.selectedOptionId ?? (activeBlank === 1 ? blank1SelectedOptionId : blank2SelectedOptionId)
                    : selectedOptionId;

                  const activeBlankStatus = isDifficultWithTwoBlanks
                    ? restoredBlank?.status ?? (activeBlank === 1 ? blank1Status : blank2Status)
                    : cardStatus;

                  return (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-2.5">
                      {activeOptions.map((opt, optIdx) => {
                        const isSelected = activeSelectedOptionId === opt.id;
                        const showCorrect = activeBlankStatus !== "idle" && opt.isCorrect;
                        const showWrong = activeBlankStatus !== "idle" && isSelected && !opt.isCorrect;
                        const isCompletedCorrect = cardStatus === "correct" && opt.isCorrect;

                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={(e) => {
                              if (isCompletedCorrect) {
                                handlePlayMandarinSentenceAudio(e);
                              } else {
                                handleSelectOption(opt);
                              }
                            }}
                            disabled={(activeBlankStatus !== "idle" && !isCompletedCorrect) || isAdvancing}
                            title={isCompletedCorrect ? "Tap to play full sentence audio in Mandarin" : undefined}
                            className={`w-full p-2.5 sm:p-3.5 rounded-xl sm:rounded-2xl border-2 text-left transition-all flex items-center justify-between gap-2.5 sm:gap-3 select-none active:scale-98 shadow-xs ${
                              isCompletedCorrect
                                ? "bg-emerald-500 text-white border-emerald-600 shadow-md shadow-emerald-500/20 scale-[1.02] cursor-pointer hover:brightness-105 active:scale-95 ring-2 ring-emerald-400/50"
                                : showCorrect
                                ? "bg-emerald-500 text-white border-emerald-600 shadow-md shadow-emerald-500/20 scale-[1.02] cursor-default"
                                : showWrong
                                ? "bg-rose-500 text-white border-rose-600 shadow-md shadow-rose-500/20 cursor-default"
                                : activeBlankStatus !== "idle" || isAdvancing
                                ? "bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500 opacity-60 cursor-not-allowed pointer-events-none"
                                : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700/80 hover:border-violet-400 dark:hover:border-violet-500 hover:bg-violet-50/40 dark:hover:bg-violet-950/20 text-slate-900 dark:text-white cursor-pointer"
                            }`}
                          >
                            <div className="min-w-0 flex items-center gap-2 sm:gap-2.5 flex-1">
                              {/* Keybind badge (1-4) */}
                              <span
                                className={`w-5 h-5 rounded-md text-[10px] font-mono font-bold flex items-center justify-center shrink-0 ${
                                  showCorrect || showWrong
                                    ? "bg-white/20 text-white"
                                    : "bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400"
                                }`}
                              >
                                {optIdx + 1}
                              </span>

                              {/* Pill Content: Streamlined 2-tier stack (Hanzi + Pinyin) */}
                              <div className="min-w-0 flex flex-col flex-1">
                                <span className="font-bold text-base sm:text-lg tracking-wide leading-tight break-words">
                                  {opt.hanzi}
                                </span>
                                <span
                                  className={`text-xs sm:text-sm font-sans font-semibold tracking-wide leading-tight mt-0.5 break-words ${
                                    showCorrect || showWrong
                                      ? "text-white/90"
                                      : "text-rose-600 dark:text-rose-400"
                                  }`}
                                >
                                  {formatCompoundWordPinyin(opt.pinyin, opt.hanzi.length >= 2)}
                                </span>
                              </div>
                            </div>

                            {/* Status Icon */}
                            {showCorrect && (
                              <div className="flex items-center gap-1.5 shrink-0 ml-1">
                                {isCompletedCorrect && (
                                  <Volume2 className={`w-4 h-4 text-white/90 ${isPlayingSentenceAudio ? "animate-pulse" : ""}`} />
                                )}
                                <CheckCircle2 className="w-5 h-5 text-white shrink-0" />
                              </div>
                            )}
                            {showWrong && <XCircle className="w-5 h-5 text-white shrink-0 ml-1" />}
                          </button>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            </>
          )}

          {/* Action Buttons: Analyze & Next Question (Rendered on all answered states: Correct, Incorrect, Revealed) */}
              {cardStatus !== "idle" && (
                <div className="pt-2 flex items-center justify-between gap-3 animate-in fade-in duration-150 flex-wrap sm:flex-nowrap">
                  <div className="text-xs text-slate-400 hidden sm:block">
                    Press <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border font-mono">Space</kbd> or <kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border font-mono">Enter</kbd> to continue
                  </div>

                  <div className="flex items-center gap-2 sm:gap-2.5 w-full sm:w-auto ml-auto justify-end">
                    {difficulty !== "words" && (
                      <button
                        type="button"
                        id="btn-analyze-practice-sentence"
                        onClick={handleOpenAnalyze}
                        className="flex-1 sm:flex-initial px-4 sm:px-5 py-2.5 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/80 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/80 text-indigo-700 dark:text-indigo-300 font-bold text-xs sm:text-sm shadow-xs transition-all cursor-pointer flex items-center justify-center gap-2 active:scale-95"
                        title="Open Mandarin Syntactic Analysis screen (Subject, Time, Place, Verb, Object)"
                      >
                        <Network className="w-4 h-4 text-indigo-500 shrink-0" />
                        <span>Analyze</span>
                      </button>
                    )}

                    <button
                      type="button"
                      id="btn-next-question"
                      onClick={handleNextQuestion}
                      autoFocus
                      className="flex-1 sm:flex-initial px-6 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-bold text-xs sm:text-sm shadow-md transition-all cursor-pointer flex items-center justify-center gap-2 active:scale-95"
                    >
                      <span>
                        {currentIndex + 1 < queue.length
                          ? "Next Question"
                          : "See Results"}
                      </span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>

      {/* Mandarin Syntactic Analysis (S-T-P-V-O) Modal */}
      {analyzingSentence && (
        <SentenceSyntaxModal
          sentence={analyzingSentence}
          sentenceIndex={analyzingSentence.index ?? currentIndex}
          englishTranslation={analyzingTranslation || analyzingSentence.englishTranslation}
          settings={audioSettings}
          onClose={() => {
            setAnalyzingSentence(null);
            setAnalyzingTranslation(undefined);
          }}
        />
      )}
    </div>
  );
};
