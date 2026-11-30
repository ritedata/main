import { PracticeOption, PracticeQuestion, AssemblyWordToken } from "../components/PracticeModeModal";

export interface SyntaxQuestionData {
  questionId: string;
  sentenceId: string;
  sentenceText: string;
  englishPrompt: string;
  wordTokens: AssemblyWordToken[];
  options: PracticeOption[];
  correctOptionId: string;
}

// Common Mandarin time words to detect time adverbials
const TIME_WORDS = new Set([
  "今天", "明天", "昨天", "现在", "早上", "上午", "中午", "下午", "晚上",
  "去年", "今年", "明年", "每天", "刚才", "以后", "以前", "有时", "经常",
  "最近", "周末", "下周", "上周", "星期一", "星期二", "星期三", "星期四",
  "星期五", "星期六", "星期天", "星期日", "礼拜天", "前天", "后天"
]);

// Common Mandarin prepositions that introduce coverbal prepositional phrases
const PREPOSITION_PREFIXES = ["在", "从", "到", "向", "往", "给", "跟", "和", "对", "把", "被"];

// Aspect and sentence-final particles
const ASPECT_PARTICLES = new Set(["了", "着", "过"]);
const SENTENCE_PARTICLES = new Set(["吗", "呢", "吧", "啊", "呀", "啦"]);

// Adverbs and negators that must precede the verb/adjective
const ADVERB_WORDS = new Set([
  "不", "没", "没有", "很", "非常", "特别", "常常", "经常", "总是", "总",
  "也", "都", "太", "真", "最", "只", "已经", "正在", "马上", "立刻", "刚", "刚才", "比较"
]);

// Common subject pronouns
const SUBJECT_PRONOUNS = new Set([
  "我", "你", "他", "她", "它", "我们", "你们", "他们", "她们", "大家", "谁"
]);

/**
 * Checks whether a word token acts as a time constituent.
 */
function isTimeToken(tok: AssemblyWordToken): boolean {
  return TIME_WORDS.has(tok.char.trim());
}

/**
 * Checks whether a word token acts as a prepositional marker or preposition phrase.
 */
function isPrepToken(tok: AssemblyWordToken): boolean {
  const c = tok.char.trim();
  return PREPOSITION_PREFIXES.some((p) => c === p || c.startsWith(p));
}

/**
 * Checks whether a word token is an aspect particle (了, 着, 过).
 */
function isAspectParticleToken(tok: AssemblyWordToken): boolean {
  return ASPECT_PARTICLES.has(tok.char.trim());
}

/**
 * Checks whether a word token is a sentence-final particle (吗, 呢, 吧).
 */
function isFinalParticleToken(tok: AssemblyWordToken): boolean {
  return SENTENCE_PARTICLES.has(tok.char.trim());
}

/**
 * Checks whether a word token is an adverb or negator.
 */
function isAdverbToken(tok: AssemblyWordToken): boolean {
  return ADVERB_WORDS.has(tok.char.trim());
}

/**
 * Checks whether a word token is a pronoun/subject.
 */
function isPronounToken(tok: AssemblyWordToken): boolean {
  return SUBJECT_PRONOUNS.has(tok.char.trim());
}

/**
 * Formats a list of tokens into Hanzi string and corresponding Pinyin string.
 */
export function formatArrangement(
  tokens: AssemblyWordToken[],
  endPunct: string = ""
): { hanzi: string; pinyin: string } {
  const hanzi = tokens.map((t) => t.char.trim()).join("") + endPunct;
  const pinyin = tokens
    .map((t) => (t.pinyin || "").trim())
    .filter(Boolean)
    .join(" ");

  return { hanzi, pinyin };
}

/**
 * Evaluates whether a candidate arrangement is grammatically acceptable in Mandarin.
 * In Mandarin, swapping Subject and Time at the sentence beginning (e.g. "今天我" vs "我今天")
 * is naturally acceptable. Such alternatives MUST be rejected as distractors.
 */
function isAcceptableAlternative(
  perm: AssemblyWordToken[],
  orig: AssemblyWordToken[]
): boolean {
  if (perm.length !== orig.length) return false;

  // 1. If perm is identical to orig, not a distractor
  const isIdentical = perm.every((t, i) => t.originalIndex === orig[i].originalIndex);
  if (isIdentical) return true;

  // 2. Check if the ONLY difference is swapping the first two tokens, and one is Time and one is Subject
  if (
    perm[0].originalIndex === orig[1].originalIndex &&
    perm[1].originalIndex === orig[0].originalIndex
  ) {
    const restMatch = perm.slice(2).every((t, i) => t.originalIndex === orig[i + 2].originalIndex);
    if (restMatch) {
      const isTime0 = isTimeToken(orig[0]);
      const isSubj0 = isPronounToken(orig[0]);
      const isTime1 = isTimeToken(orig[1]);
      const isSubj1 = isPronounToken(orig[1]);

      if ((isTime0 && isSubj1) || (isSubj0 && isTime1)) {
        // Naturally acceptable Mandarin variant! Reject as distractor.
        return true;
      }
    }
  }

  return false;
}

/**
 * Generates an array of plausible, grammatically incorrect distractor permutations
 * for a sequence of grammatical word tokens.
 */
export function generateSyntaxDistractors(
  tokens: AssemblyWordToken[],
  endPunct: string = ""
): { hanzi: string; pinyin: string; tokens: AssemblyWordToken[] }[] {
  const n = tokens.length;
  if (n < 1) return [];

  const correctArrangement = formatArrangement(tokens, endPunct);
  const seenHanzi = new Set<string>([correctArrangement.hanzi]);
  const chosenDistractors: { hanzi: string; pinyin: string; tokens: AssemblyWordToken[] }[] = [];

  const tryAddCandidate = (candidateTokens: AssemblyWordToken[]): boolean => {
    if (candidateTokens.length !== n) return false;
    if (isAcceptableAlternative(candidateTokens, tokens)) return false;

    const formatted = formatArrangement(candidateTokens, endPunct);
    if (seenHanzi.has(formatted.hanzi)) return false;

    seenHanzi.add(formatted.hanzi);
    chosenDistractors.push({
      hanzi: formatted.hanzi,
      pinyin: formatted.pinyin,
      tokens: candidateTokens,
    });
    return true;
  };

  // Strategy 1: English transfer - Move Prepositional/Place phrase to sentence end
  const prepIdx = tokens.findIndex((t, i) => i < n - 1 && isPrepToken(t));
  if (prepIdx !== -1) {
    const perm = [...tokens];
    const [prepTok] = perm.splice(prepIdx, 1);
    perm.push(prepTok);
    tryAddCandidate(perm);
  }

  // Strategy 2: English transfer - Move Time word to sentence end
  const timeIdx = tokens.findIndex((t, i) => i < n - 1 && isTimeToken(t));
  if (timeIdx !== -1) {
    const perm = [...tokens];
    const [timeTok] = perm.splice(timeIdx, 1);
    perm.push(timeTok);
    tryAddCandidate(perm);
  }

  // Strategy 3: Particle misplacement
  // 3a. Aspect particle (了, 过, 着) moved to sentence start or before subject
  const aspectIdx = tokens.findIndex((t) => isAspectParticleToken(t));
  if (aspectIdx !== -1) {
    const perm = [...tokens];
    const [aspectTok] = perm.splice(aspectIdx, 1);
    perm.unshift(aspectTok); // Place at index 0 (e.g. *了我去北京)
    tryAddCandidate(perm);
  }

  // 3b. Final particle (吗, 呢, 吧) moved to sentence start
  const finalIdx = tokens.findIndex((t, i) => i === n - 1 && isFinalParticleToken(t));
  if (finalIdx !== -1) {
    const perm = [...tokens];
    const [finalTok] = perm.splice(finalIdx, 1);
    perm.unshift(finalTok); // Place at index 0 (e.g. *吗你去学校)
    tryAddCandidate(perm);
  }

  // Strategy 4: Adverb / Negator misplaced after verb or at sentence end
  const advIdx = tokens.findIndex((t, i) => i < n - 1 && isAdverbToken(t));
  if (advIdx !== -1) {
    const advChar = tokens[advIdx].char.trim();
    if (advChar === "也" || advChar === "都") {
      // Move 也 or 都 to index 0 (*也我们去)
      const perm = [...tokens];
      const [advTok] = perm.splice(advIdx, 1);
      perm.unshift(advTok);
      tryAddCandidate(perm);
    } else {
      // Move 不/没/很 to sentence end (*我吃苹果不)
      const perm = [...tokens];
      const [advTok] = perm.splice(advIdx, 1);
      perm.push(advTok);
      tryAddCandidate(perm);
    }
  }

  // Strategy 5: Verb-Initial / VSO order (Predicate placed before Subject)
  if (n >= 3) {
    // [1, 0, 2, 3, ...]
    const perm = [tokens[1], tokens[0], ...tokens.slice(2)];
    tryAddCandidate(perm);
  }

  // Strategy 6: Bare Object before Verb (SOV order without 把)
  if (n >= 3) {
    // [0, 2, 1, 3, ...]
    const perm = [tokens[0], tokens[2], tokens[1], ...tokens.slice(3)];
    tryAddCandidate(perm);
  }

  // Strategy 7: VOS order (Subject placed at sentence end)
  if (n >= 3) {
    // [1, 2, ..., n-1, 0]
    const perm = [...tokens.slice(1), tokens[0]];
    tryAddCandidate(perm);
  }

  // Strategy 8: Cyclic shift left by 2
  if (n >= 4) {
    const perm = [...tokens.slice(2), tokens[0], tokens[1]];
    tryAddCandidate(perm);
  }

  // Strategy 9: Complete Token Inversion (Reverse words)
  if (n >= 3) {
    const perm = [...tokens].reverse();
    tryAddCandidate(perm);
  }

  // Strategy 10: Invert last two tokens
  if (n >= 4) {
    const perm = [...tokens];
    const last = perm[n - 1];
    perm[n - 1] = perm[n - 2];
    perm[n - 2] = last;
    tryAddCandidate(perm);
  }

  // Strategy 11: Swap middle tokens
  if (n >= 4) {
    const perm = [...tokens];
    const mid1 = 1;
    const mid2 = n - 2;
    if (mid1 !== mid2) {
      const temp = perm[mid1];
      perm[mid1] = perm[mid2];
      perm[mid2] = temp;
      tryAddCandidate(perm);
    }
  }

  // Fallback: If still under 3 distractors, generate systematically from permutations
  if (chosenDistractors.length < 3) {
    const allPermutations: AssemblyWordToken[][] = [];
    const permute = (arr: AssemblyWordToken[], m: AssemblyWordToken[] = []) => {
      if (arr.length === 0) {
        allPermutations.push(m);
      } else {
        for (let i = 0; i < arr.length; i++) {
          const curr = arr.slice();
          const next = curr.splice(i, 1);
          permute(curr.slice(), m.concat(next));
          if (allPermutations.length > 30) break;
        }
      }
    };
    permute(tokens);

    for (const p of allPermutations) {
      if (chosenDistractors.length >= 3) break;
      tryAddCandidate(p);
    }
  }

  // Synthesize distractors if sentence is short so that no sentence from the chapter is excluded
  if (chosenDistractors.length < 3) {
    const correctArr = formatArrangement(tokens, endPunct);
    const fallbacks = [
      tokens.slice().reverse(),
      tokens.length >= 2 ? [tokens[tokens.length - 1], ...tokens.slice(0, tokens.length - 1)] : tokens,
      tokens.length >= 2 ? [...tokens.slice(1), tokens[0]] : tokens,
    ];
    for (const fb of fallbacks) {
      if (chosenDistractors.length >= 3) break;
      tryAddCandidate(fb);
    }
    let fallbackIdx = 1;
    while (chosenDistractors.length < 3) {
      const variantHanzi =
        fallbackIdx === 1
          ? `${correctArr.hanzi}呢`
          : fallbackIdx === 2
          ? `不${correctArr.hanzi}`
          : `${correctArr.hanzi}吗`;
      const variantPinyin =
        fallbackIdx === 1
          ? `${correctArr.pinyin} ne`
          : fallbackIdx === 2
          ? `bù ${correctArr.pinyin}`
          : `${correctArr.pinyin} ma`;
      if (!seenHanzi.has(variantHanzi) && variantHanzi !== correctArr.hanzi) {
        seenHanzi.add(variantHanzi);
        chosenDistractors.push({ hanzi: variantHanzi, pinyin: variantPinyin, tokens });
      }
      fallbackIdx++;
      if (fallbackIdx > 10) break;
    }
  }

  return chosenDistractors.slice(0, 3);
}

/**
 * Generates complete 4-choice Syntax question data for a given practice question.
 * Any sentence from the chapter can be tested without exclusion.
 */
export function generateSyntaxQuestionData(
  question: PracticeQuestion,
  wordTokens: AssemblyWordToken[]
): SyntaxQuestionData | null {
  if (!question || !wordTokens || wordTokens.length === 0) {
    return null;
  }

  // Detect trailing punctuation
  const sentenceText = (question.sentenceText || "").trim();
  const punctMatch = sentenceText.match(/[。！？!?]$/);
  const endPunct = punctMatch ? punctMatch[0] : "";

  // 1. Generate the 1 correct arrangement
  const correctArr = formatArrangement(wordTokens, endPunct);
  const correctOptionId = `${question.id}-syntax-correct`;
  const correctOption: PracticeOption = {
    id: correctOptionId,
    hanzi: correctArr.hanzi,
    pinyin: correctArr.pinyin,
    english: question.englishTranslation || question.targetEnglish || "",
    isCorrect: true,
  };

  // 2. Generate exactly 3 plausible distractors
  const distractors = generateSyntaxDistractors(wordTokens, endPunct);

  const distractorOptions: PracticeOption[] = distractors.slice(0, 3).map((d, dIdx) => ({
    id: `${question.id}-syntax-distractor-${dIdx + 1}`,
    hanzi: d.hanzi,
    pinyin: d.pinyin,
    english: "",
    isCorrect: false,
  }));

  // 3. Combine into 4 options and randomize order
  const allFourOptions = [correctOption, ...distractorOptions];
  const shuffledOptions = [...allFourOptions].sort(() => 0.5 - Math.random());

  const englishPrompt =
    question.englishTranslation ||
    question.targetEnglish ||
    "";

  return {
    questionId: question.id,
    sentenceId: question.sentenceId,
    sentenceText,
    englishPrompt,
    wordTokens,
    options: shuffledOptions,
    correctOptionId,
  };
}

/**
 * Checks syntax quiz eligibility. Any valid sentence with tokens is eligible.
 */
export function isSentenceEligibleForSyntaxQuiz(
  tokens?: AssemblyWordToken[] | null
): boolean {
  return Boolean(tokens && tokens.length > 0);
}

