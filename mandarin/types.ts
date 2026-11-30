export type HskLevel = "HSK 1" | "HSK 2" | "HSK 3" | "HSK 4" | "HSK 5" | "HSK 6" | "General";

export interface CharDetail {
  char: string;
  pinyin: string;
  toneNumber: number;
}

export interface WordItem {
  char: string;
  word?: string;
  pinyin: string;
  toneNumber: number; // 1, 2, 3, 4, 5
  meaning?: string;
  hskLevel?: string;
  charDetails?: CharDetail[];
  isRoleOrTitle?: boolean;
  isCustomCompound?: boolean;
  isSavedVocab?: boolean;
  detachedFromCompound?: boolean;
  startIndex?: number;
  endIndex?: number;
}

export interface WordBoundaryItem {
  word: string;
  startIndex: number;
  endIndex: number;
  pinyin: string;
  toneNumber: number;
  isRoleOrTitle?: boolean;
}

export interface WordBoundaryMetadata {
  version: number;
  totalSentences: number;
  totalWords: number;
  customCompoundsCount: number;
  dictionaryOverridesCount: number;
  sentenceBoundaries: Record<string, WordBoundaryItem[]>;
  customCompoundList: string[];
  quizExcludedWords?: string[];
}

export interface Sentence {
  id: string;
  index: number;
  import_index?: number;
  importIndex?: number;
  text: string; // Chinese text
  pinyin: string;
  words: WordItem[];
  translation?: string;
  englishTranslation?: string;
  chapterNumber?: string;
  classNumber?: string;
  notes?: string;
  isStarred?: boolean;
  manualStar?: boolean;
  starredByVocab?: boolean;
  isMuted?: boolean;
  excludeFromQuiz?: boolean;
  isTagged?: boolean;
  is_tagged?: boolean;
  referenceAudio?: string;
  referenceAudioPayload?: any;
  audioStartTime?: number;
}

export interface KeyVocabItem {
  word: string;
  pinyin: string;
  meaning: string;
  hskLevel?: string;
}

export interface TextAnalysis {
  title: string;
  estimatedHskLevel: string;
  englishTranslation: string;
  keyVocabulary: KeyVocabItem[];
  grammarNotes: string[];
  readingTips: string[];
}

export interface TextDocument {
  id: string;
  title: string;
  description?: string;
  filename?: string;
  isUserUploaded?: boolean;
  isCloudImported?: boolean;
  cloudUrl?: string;
  mp3Url?: string;
  sourceUrl?: string;
  rawText: string;
  sentences: Sentence[];
  analysis?: TextAnalysis;
  createdAt: number;
  hskLevel?: string;
}

export type ToneStatus = "correct" | "wrong_tone" | "wrong_sound" | "missing" | "extra";

export interface CharacterAnalysis {
  char: string;
  targetPinyin: string;
  spokenPinyin?: string;
  toneNumber: number;
  status: ToneStatus;
  tip: string;
}

export interface PronunciationResult {
  overallScore: number;
  accuracyScore: number;
  toneScore: number;
  fluencyScore: number;
  characterBreakdown: CharacterAnalysis[];
  toneErrors: string[];
  mouthTongueGuide: string[];
  toneSandhiNotes?: string;
  coachingSummary: string;
  timestamp: number;
}

export type SentenceLoopCount = 1 | 2 | 3;

export interface AudioSettings {
  voiceName: string; // specific Mandarin voice name or empty for auto
  mandarinGender?: "auto" | "female" | "male"; // Male vs Female preference for Mandarin
  englishVoiceName?: string; // specific English voice name or empty for auto
  englishGender?: "auto" | "female" | "male"; // Male vs Female preference for English
  rate: number; // 0.5 to 1.5
  pitch: number; // 0.8 to 1.2
  preservePitch?: boolean; // Enable pitch preservation for half-speed (0.5x) and slow playback
  volume: number; // 0 to 1
  pinyinDisplay: "above" | "below" | "none";
  pinyinFontSize?: "xs" | "sm" | "base" | "lg" | "xl";
  compactSentenceFontSize?: "xs" | "sm" | "base" | "lg" | "xl";
  toneColoring: boolean;
  autoAdvance: boolean;
  sentencePauseDuration: number; // pause in seconds between sentences during read-aloud
  sentenceLoopCount?: SentenceLoopCount; // number of Mandarin audio repetitions per card (1, 2, 3)
  recordingLanguage: "zh-CN" | "zh-TW";
  quizCardsPerSession?: number; // configured number of cards included per practice quiz session (default: 10)
  autoBypassCompoundConflict?: boolean; // Automatically bypass Compound Dictionary conflict warning during file uploads, always preserving larger dictionary (default: true)
}

export interface SavedWord {
  id: string;
  word: string;
  pinyin: string;
  meaning: string;
  englishTranslation?: string;
  sentenceContext?: string;
  notes?: string;
  isActive?: boolean;
  enabled?: boolean;
  isEnabled?: boolean;
  dateAdded: number;
  sourceDocumentId?: string;
  documentId?: string;
  lessonId?: string;
  lessonName?: string;
  masteryScore?: number;
}

export interface StarredSentence {
  id: string;
  index?: number;
  text: string;
  pinyin: string;
  words?: WordItem[];
  translation?: string;
  englishTranslation?: string;
  docTitle?: string;
  documentTitle?: string;
  documentId?: string;
  dateAdded?: number;
  savedAt?: number;
  chapterNumber?: string;
  classNumber?: string;
  notes?: string;
  manualStar?: boolean;
  starredByVocab?: boolean;
  isMuted?: boolean;
  excludeFromQuiz?: boolean;
  isTagged?: boolean;
  is_tagged?: boolean;
}

export interface ExamplePhrase {
  chinese: string;
  pinyin: string;
  english: string;
  breakdown?: string;
}

export interface ExamplePhrasesResult {
  sentenceText: string;
  targetWord?: string;
  keyWordsUsed?: string[];
  phrases: ExamplePhrase[];
}

export interface CustomCompoundEntry {
  id: string;
  word: string; // Hanzi compound, minimum 2 characters (e.g. 人工智能, 电子商务)
  pinyin?: string; // Custom pinyin with tone marks or tone numbers (e.g. rén gōng zhì néng)
  englishTranslation?: string; // English definition or meaning gloss
  notes?: string; // Category, notes, or usage tag (e.g. Tech, Slang, Name)
  referenceUrl?: string; // Optional external reference/resource URL for this compound word
  isActive?: boolean; // When false, the compound is excluded from active compounding and practice
  enabled?: boolean; // When false, the compound word is disabled and will be kept as separated individual characters in all sentences
  isEnabled?: boolean; // Boolean flag representing active/inactive status in backups and state
  is_enabled?: boolean; // Active status flag (is_enabled === true)
  excludeFromQuiz?: boolean; // When true, excluded from all word quizzes & never selected as a distractor; pinyin underlined in light grey on Main screen
  isUserManual?: boolean; // Explicitly set to true for words manually created or imported by the user
  createdAt: number;
  updatedAt?: number;
}

export interface CompoundDictLaunchContext {
  word: string;
  entryId?: string;
  pinyin?: string;
  englishTranslation?: string;
  notes?: string;
  referenceUrl?: string;
  enabled?: boolean;
  excludeFromQuiz?: boolean;
  isEditMode?: boolean;
}

export type SyntaxConstituentCode = "S" | "T" | "P" | "V" | "O" | "Adv" | "C" | "Part" | "Other";

export interface SyntaxSegment {
  text: string;
  pinyin?: string;
  english?: string;
  constituent: "subject" | "time" | "place" | "verb" | "object" | "adverbial" | "complement" | "particle" | "other";
  roleCode: SyntaxConstituentCode;
  roleLabel: string;
  explanation?: string;
}

export interface SentenceSyntaxConstituents {
  subject?: { text: string; pinyin?: string; english?: string; explanation?: string };
  time?: { text: string; pinyin?: string; english?: string; explanation?: string };
  place?: { text: string; pinyin?: string; english?: string; explanation?: string };
  verb?: { text: string; pinyin?: string; english?: string; explanation?: string };
  object?: { text: string; pinyin?: string; english?: string; explanation?: string };
  adverbial?: { text: string; pinyin?: string; english?: string; explanation?: string };
  complement?: { text: string; pinyin?: string; english?: string; explanation?: string };
  particle?: { text: string; pinyin?: string; english?: string; explanation?: string };
}

export interface SentenceSyntaxAnalysis {
  sentenceText: string;
  pinyin: string;
  englishTranslation: string;
  structurePattern: string; // e.g. "S + T + P + V + O"
  summary: string;
  segments: SyntaxSegment[];
  constituents: SentenceSyntaxConstituents;
  grammarNotes: string[];
  source?: "heuristic" | "ai";
  heuristicVersion?: number;
}

export type SentenceVariantRegister =
  | "Everyday Casual"
  | "Concise/Idiomatic"
  | "Polite/Formal";

export interface SentenceVariantItem {
  register: SentenceVariantRegister;
  chinese: string;
  pinyin: string;
  english: string;
  nuance?: string;
}

export interface SentenceVariantsResult {
  sentenceId: string;
  sentenceText: string;
  variants: SentenceVariantItem[];
  generatedAt: number;
}




