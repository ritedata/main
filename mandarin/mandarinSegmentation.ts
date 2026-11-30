import { pinyin } from "pinyin-pro";
import { WordItem, CharDetail, WordBoundaryItem, WordBoundaryMetadata, Sentence } from "../types";
import { translationService } from "./translationService";
import { getRuleBasedPinyin, getRuleBasedEnglish } from "./ruleBasedDictionary";
import { BUILT_IN_DICTIONARY } from "./hskDictionary";
import {
  mandarinTrie,
  ALL_UNIFIED_WORDS,
  CHINESE_SURNAMES,
  MANDARIN_ROLE_WORDS,
  TITLE_SUFFIXES,
  CUSTOM_PINYIN_DICT,
  getCustomCompoundWords,
  getDictionaryOverrides,
  getCustomCompoundEntries,
  getCustomCompoundEntryByWord,
  saveCustomCompoundEntry,
  updateCustomCompoundEntry,
  toggleCustomCompoundEntryEnabled,
  toggleAllCustomCompoundEntries,
  toggleCustomCompoundEntryQuizExcluded,
  getQuizExcludedCompoundWordsSet,
  isWordExcludedFromQuiz,
  mergeImportedCompoundQuizExclusions,
  deleteCustomCompoundEntry,
  deleteCustomCompoundWord,
  importCustomCompoundEntries,
  clearAllCustomCompoundEntries,
  isCustomCompoundWord,
  isCustomCompoundDisabled,
  getDisabledCustomCompoundsSet,
  getEnabledCustomCompoundsSet,
  findMatchingEnabledCustomCompound,
  rebuildSegmentationEngine,
  registerCustomCompoundWords,
  registerDictionaryOverrides,
  registerSavedVocabularyWords,
  clearCustomDictionaryData,
  STARTER_COMPOUND_PRESETS,
} from "./mandarinDictionary";

export {
  CHINESE_SURNAMES,
  MANDARIN_ROLE_WORDS,
  TITLE_SUFFIXES,
  ALL_UNIFIED_WORDS,
  CUSTOM_PINYIN_DICT,
  getCustomCompoundWords,
  getDictionaryOverrides,
  getCustomCompoundEntries,
  getCustomCompoundEntryByWord,
  saveCustomCompoundEntry,
  updateCustomCompoundEntry,
  toggleCustomCompoundEntryEnabled,
  toggleAllCustomCompoundEntries,
  toggleCustomCompoundEntryQuizExcluded,
  getQuizExcludedCompoundWordsSet,
  isWordExcludedFromQuiz,
  mergeImportedCompoundQuizExclusions,
  deleteCustomCompoundEntry,
  deleteCustomCompoundWord,
  importCustomCompoundEntries,
  clearAllCustomCompoundEntries,
  isCustomCompoundWord,
  isCustomCompoundDisabled,
  getDisabledCustomCompoundsSet,
  getEnabledCustomCompoundsSet,
  findMatchingEnabledCustomCompound,
  rebuildSegmentationEngine,
  registerCustomCompoundWords,
  registerDictionaryOverrides,
  registerSavedVocabularyWords,
  clearCustomDictionaryData,
  STARTER_COMPOUND_PRESETS,
};

const MANDARIN_ROLE_WORDS_SET = new Set(MANDARIN_ROLE_WORDS);

const NON_CONTENT_FUNCTION_CHARS = new Set([
  "的", "得", "地", "了", "着", "过", "吗", "呢", "吧", "啊", "呀", "啦", "嘛", "哦",
  "我", "你", "您", "他", "她", "它", "谁", "这", "那", "哪", "每", "各", "某",
  "不", "没", "很", "太", "真", "最", "都", "也", "只", "就", "才", "还", "再", "又",
  "在", "从", "到", "向", "往", "给", "跟", "和", "与", "对", "把", "被", "比", "让",
]);

const NON_VERB_PREFIX_CHARS = new Set([
  ...NON_CONTENT_FUNCTION_CHARS,
  "一", "二", "两", "三", "四", "五", "六", "七", "八", "九", "十", "百", "千", "万", "几", "半", "第",
  "好", "坏", "大", "小", "多", "少", "快", "慢", "早", "晚", "新", "旧",
]);

const MONOSYLLABIC_ACTION_VERBS = new Set([
  "站", "坐", "跑", "走", "拿", "放", "传", "活", "停", "笑", "哭", "唱", "跳", "飞", "爬", "掉",
  "举", "抬", "搬", "拉", "推", "带", "送", "寄", "买", "卖", "借", "还", "写", "画", "读", "说",
  "讲", "打", "吃", "喝", "睡", "醒", "想", "记", "看", "听", "找", "收", "开", "关", "闭", "穿",
  "脱", "洗", "起", "落", "出", "进", "回", "上", "下", "过", "挂", "贴", "摆", "盛", "倒", "切",
  "炒", "煮", "烤", "藏", "躲", "抱", "背", "扛", "端", "提", "扶", "拉", "抓", "扔", "丢", "捡",
  "踩", "踢", "游", "滑", "流", "飘", "升", "降", "热", "冷", "亮", "暗", "好", "多", "少",
]);

const MONOSYLLABIC_POTENTIAL_VERBS = new Set([
  "看", "听", "说", "读", "写", "记", "想", "认", "找", "买", "卖", "吃", "喝", "拿", "搬", "走",
  "跑", "过", "进", "出", "回", "上", "下", "站", "坐", "办", "做", "受", "忍", "睡", "打", "学",
  "教", "用", "装", "放", "开", "闻", "摸", "尝", "猜", "算", "改", "换", "留", "带", "救", "治",
  "防", "躲", "藏", "管", "顾", "等", "醒", "忘", "懂", "穿", "洗", "画", "唱", "跳", "抬", "举",
  "拉", "推", "接", "送", "抓", "捡", "来", "去", "对",
]);

const INTL_SPLIT_PARTICLES = new Set([
  "的", "得", "地", "了", "着", "过", "吗", "呢", "吧", "啊", "呀", "啦", "嘛", "哦",
]);

const INTL_SPLIT_PRONOUNS = new Set([
  "我", "你", "您", "他", "她", "它", "谁", "这", "那", "哪",
]);

const INTL_SPLIT_PREFIX_OPERATORS = new Set([
  "不", "没", "很", "太", "真", "最", "更", "较", "都", "也", "只", "就", "才", "还", "再", "又",
]);

const INTL_SPLIT_GRAMMAR_OPERATORS = new Set([
  "在", "从", "到", "向", "往", "离", "把", "被", "给", "跟", "和", "对", "比", "是", "有",
]);

const ALL_UNIFIED_WORDS_SET = new Set(ALL_UNIFIED_WORDS);

const SAFE_LEXICALIZED_FUNCTION_COMPOUNDS = new Set([
  "我们", "你们", "他们", "她们", "它们", "咱们", "自己", "别人", "大家",
  "这里", "这儿", "那里", "那儿", "哪里", "哪儿", "这些", "那些", "哪些",
  "这样", "那样", "怎样", "这么", "那么", "怎么", "怎么样", "为什么", "什么",
  "没有", "不是", "不要", "不用", "不错", "不但", "不仅", "不过", "不同", "不少", "不幸", "不如", "不然", "不客气", "不好意思",
  "没关系", "没问题", "没事", "没错", "觉得", "记得", "值得", "显得", "懂得", "难得", "免得", "懒得", "舍得", "巴不得",
  "不得了", "了不起", "对得起", "对不起", "为了", "除了", "除非", "虽然", "但是", "因为", "所以", "如果", "而且", "或者", "还是",
  "总是", "可是", "就是", "只是", "于是", "而是", "要是", "是否", "存在", "所在", "实在", "自在", "拥有", "富有", "享有", "具有", "有些",
  "正在", "已经", "一起", "一样", "一直", "一般", "一定", "一点", "有点", "有时", "有时候", "有名", "有效", "有趣", "有用", "有意思",
  "在乎", "在于", "左右", "前后", "真正", "最好", "最初", "最后", "最近", "更加", "甚至", "其实", "所有", "比较", "相比", "对比", "彼此",
  "东西", "时候", "过去", "现在", "将来", "未来", "原来", "后来",
  "一年级", "一辈子", "一会儿", "一下子", "一部分", "一路上", "一方面",
]);

const INTL_SPLIT_PREFIX_MULTI_OPERATORS = [
  "一起", "马上", "已经", "正在", "经常", "常常", "总是", "非常", "特别", "十分",
  "刚刚", "不要", "可以", "应该", "必须", "想要", "准备",
];

// Core high-frequency lexicalized adverbs & compounds that must stay intact before pattern rules or Intl merges
const LEXICALIZED_CORE_WORDS_BY_CHAR = (() => {
  const words = [
    "一起", "已经", "正在", "非常", "十分", "特别", "经常", "常常", "总是", "刚才", "刚刚",
    "马上", "立刻", "突然", "互相", "比较", "而且", "但是", "因为", "所以", "虽然", "如果",
    "可以", "应该", "必须", "愿意", "打算", "准备",
    "一年级", "二年级", "三年级", "一辈子", "一会儿", "一下子", "一部分", "一路上", "一方面",
  ];
  const map = new Map<string, string[]>();
  for (const w of words) {
    const arr = map.get(w[0]) || [];
    arr.push(w);
    map.set(w[0], arr);
  }
  for (const arr of map.values()) {
    arr.sort((a, b) => b.length - a.length);
  }
  return map;
})();

function findLexicalizedCoreWord(text: string, startIndex: number): string | null {
  const candidates = LEXICALIZED_CORE_WORDS_BY_CHAR.get(text[startIndex]);
  if (!candidates) return null;
  for (const w of candidates) {
    if (text.startsWith(w, startIndex)) {
      return w;
    }
  }
  return null;
}

function isLexicalizedDictionaryWord(word: string): boolean {
  return (
    ALL_UNIFIED_WORDS_SET.has(word) ||
    Boolean(BUILT_IN_DICTIONARY[word]) ||
    Boolean(CUSTOM_PINYIN_DICT[word]) ||
    SAFE_LEXICALIZED_FUNCTION_COMPOUNDS.has(word) ||
    isMandarinRoleOrTitle(word)
  );
}

function isIntlSegmentSafeToEmit(seg: string): boolean {
  if (!seg || seg.length < 2) return false;
  if (isLexicalizedDictionaryWord(seg)) return true;

  const chars = Array.from(seg);
  // Never let fallback Intl.Segmenter glue grammatical particles (的/得/地/了/着/过/吗/呢/吧...) onto words
  if (chars.some((c) => INTL_SPLIT_PARTICLES.has(c))) return false;
  // Never glue pronouns onto prepositions/verbs/coverbs (我在, 他在, 我把, 我的)
  if (chars.some((c) => INTL_SPLIT_PRONOUNS.has(c))) return false;
  // Never glue coverbs, prepositions, copula 是, or existential 有 onto adjacent words (放在, 上有, 是老师, 把书)
  if (chars.some((c) => INTL_SPLIT_GRAMMAR_OPERATORS.has(c))) return false;
  // Never glue grammatical adverbs onto adjectives/verbs (很好, 很快, 不去)
  if (INTL_SPLIT_PREFIX_OPERATORS.has(chars[0])) return false;
  // Never glue multi-char adverbs/modals onto following verbs (一起去, 已经走, 非常快)
  if (INTL_SPLIT_PREFIX_MULTI_OPERATORS.some((p) => seg.startsWith(p) && seg.length > p.length)) {
    return false;
  }

  return true;
}

// Cache global Intl.Segmenter instance once to avoid mobile browser memory & loop instantiation bottleneck
let cachedIntlSegmenter: any = null;
try {
  if (typeof Intl !== "undefined" && (Intl as any).Segmenter) {
    cachedIntlSegmenter = new (Intl as any).Segmenter("zh-CN", { granularity: "word" });
  }
} catch {
  cachedIntlSegmenter = null;
}

interface IntlSegmentContext {
  byStartIndex: Map<number, string>;
  wordsSet: Set<string>;
}

function buildIntlSegmentContext(text: string): IntlSegmentContext {
  const byStartIndex = new Map<number, string>();
  const wordsSet = new Set<string>();
  if (!cachedIntlSegmenter || !text) {
    return { byStartIndex, wordsSet };
  }
  try {
    for (const seg of cachedIntlSegmenter.segment(text)) {
      if (seg.isWordLike && seg.segment.length >= 2 && containsChinese(seg.segment)) {
        byStartIndex.set(seg.index, seg.segment);
        wordsSet.add(seg.segment);
      }
    }
  } catch {
    // ignore segmenter failure in unsupported environments
  }
  return { byStartIndex, wordsSet };
}

function isKnownMultiCharWord(word: string, intlCtx?: IntlSegmentContext): boolean {
  if (!word || word.length < 2) return false;
  if (CUSTOM_PINYIN_DICT[word] || BUILT_IN_DICTIONARY[word]) return true;
  if (mandarinTrie.findLongestMatch(word, 0) === word) return true;
  if (intlCtx?.wordsSet.has(word)) return true;
  return false;
}

function startsMultiCharWordAt(text: string, pos: number, intlCtx?: IntlSegmentContext): boolean {
  if (pos < 0 || pos >= text.length) return false;
  const intlSeg = intlCtx?.byStartIndex.get(pos);
  if (intlSeg && intlSeg.length >= 2) return true;
  const trieMatch = mandarinTrie.findLongestMatch(text, pos);
  if (trieMatch && trieMatch.length >= 2) return true;
  return false;
}

// Determine tone number from pinyin string (1-5)
export function getToneNumberFromPinyin(pinyinStr: string): number {
  if (!pinyinStr) return 5;
  if (/[āēīōūǖĀĒĪŌŪǕ]/.test(pinyinStr)) return 1;
  if (/[áéíóúǘÁÉÍÓÚǗ]/.test(pinyinStr)) return 2;
  if (/[ǎěǐǒǔǚǍĚǏǑǓǙ]/.test(pinyinStr)) return 3;
  if (/[àèìòùǜÀÈÌÒÙǛ]/.test(pinyinStr)) return 4;
  const numMatch = pinyinStr.match(/[1-5]/);
  if (numMatch) {
    return parseInt(numMatch[0], 10);
  }
  return 5;
}

// Check if a character or word contains Chinese characters
export function containsChinese(text: string): boolean {
  return /[\u4e00-\u9fa5]/.test(text);
}

// Check if a word token is a recognized compound role word or title
export function isMandarinRoleOrTitle(token: string): boolean {
  if (!token || !containsChinese(token)) return false;
  if (MANDARIN_ROLE_WORDS_SET.has(token)) return true;

  // Check prefix + Surname (e.g. 老王, 小李)
  if (
    token.length === 2 &&
    (token[0] === "老" || token[0] === "小") &&
    CHINESE_SURNAMES.has(token[1])
  ) {
    return true;
  }

  // Check Surname + Title Suffix (e.g. 王老师, 李医生, 张总)
  for (const surname of CHINESE_SURNAMES) {
    if (token.startsWith(surname)) {
      const rest = token.slice(surname.length);
      if (TITLE_SUFFIXES.includes(rest) || MANDARIN_ROLE_WORDS_SET.has(rest)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Check for productive Reduplication & Verbal iteration patterns:
 * AABB (e.g. 高高兴兴, 开开心心, 漂漂亮亮, 认认真真, 仔仔细细, 明明白白, 清清楚楚, 舒舒服服)
 * ABAB (e.g. 讨论讨论, 研究研究, 学习学习, 整理整理, 休息休息, 打扫打扫, 考虑考虑)
 * A一A / A了A / A一下 (e.g. 试一试, 看一看, 想一想, 看了看, 看一下, 试一下)
 */
function matchReduplicationPattern(
  text: string,
  startIndex: number,
  intlCtx?: IntlSegmentContext
): string | null {
  const remaining = text.slice(startIndex);
  if (remaining.length < 3) return null;

  // AABB (e.g. 高高兴兴, 漂漂亮亮)
  if (remaining.length >= 4) {
    const char0 = remaining[0];
    const char1 = remaining[1];
    const char2 = remaining[2];
    const char3 = remaining[3];
    if (
      containsChinese(char0) &&
      containsChinese(char2) &&
      !NON_CONTENT_FUNCTION_CHARS.has(char0) &&
      !NON_CONTENT_FUNCTION_CHARS.has(char2) &&
      char0 === char1 &&
      char2 === char3 &&
      char0 !== char2
    ) {
      return remaining.slice(0, 4);
    }
  }

  // ABAB (e.g. 讨论讨论, 整理整理, 打扫打扫) — guard against quantifier pairs like 一个一个
  if (remaining.length >= 4) {
    const char0 = remaining[0];
    const char1 = remaining[1];
    const char2 = remaining[2];
    const char3 = remaining[3];
    const ab = remaining.slice(0, 2);
    if (
      containsChinese(char0) &&
      containsChinese(char1) &&
      !NON_CONTENT_FUNCTION_CHARS.has(char0) &&
      !NON_CONTENT_FUNCTION_CHARS.has(char1) &&
      char0 === char2 &&
      char1 === char3 &&
      char0 !== char1 &&
      !matchQuantifierPattern(ab, 0, intlCtx) &&
      isKnownMultiCharWord(ab, intlCtx)
    ) {
      return remaining.slice(0, 4);
    }
  }

  // A一A / A了A (e.g. 试一试, 看一看, 想一想, 看了看, 笑了笑)
  if (remaining.length >= 3) {
    const char0 = remaining[0];
    const char1 = remaining[1];
    const char2 = remaining[2];
    if (
      containsChinese(char0) &&
      !NON_CONTENT_FUNCTION_CHARS.has(char0) &&
      (char1 === "一" || char1 === "了") &&
      char0 === char2 &&
      char0 !== char1
    ) {
      return remaining.slice(0, 3);
    }
  }

  // A一下 (e.g. 看一下, 试一下, 想一下, 等一下, 听一下, 坐一下, 停一下)
  if (remaining.length >= 3) {
    const char0 = remaining[0];
    const rest2 = remaining.slice(1, 3);
    if (
      containsChinese(char0) &&
      !NON_VERB_PREFIX_CHARS.has(char0) &&
      (rest2 === "一下" || rest2 === "一眼" || rest2 === "一声")
    ) {
      return remaining.slice(0, 3);
    }
  }

  return null;
}

/**
 * Check for productive A-not-A question patterns:
 * e.g. 是不是, 对不对, 好不好, 行不行, 想不想, 喜不喜欢, 可不可以, 愿不愿意, 知不知道, 能不能, 有没有, 在不在, 去不去
 */
function matchANotAPattern(
  text: string,
  startIndex: number,
  intlCtx?: IntlSegmentContext
): string | null {
  const remaining = text.slice(startIndex);
  if (remaining.length < 3) return null;

  // AB不AB / AB没AB (e.g. 喜欢不喜欢, 知道不知道)
  if (remaining.length >= 5) {
    const c0 = remaining[0];
    const c1 = remaining[1];
    const c2 = remaining[2];
    const c3 = remaining[3];
    const c4 = remaining[4];
    const ab = c0 + c1;
    if (
      containsChinese(c0) &&
      containsChinese(c1) &&
      (c2 === "不" || c2 === "没") &&
      ab === c3 + c4 &&
      isKnownMultiCharWord(ab, intlCtx)
    ) {
      return remaining.slice(0, 5);
    }
  }

  // A不AB or A没AB (e.g. 喜不喜欢, 可不可以, 愿不愿意, 知不知道, 认不认识)
  // Guard: c0+c3 MUST be a real 2-char compound word so 3-char A-not-A ("是不是老师", "去不去北京")
  // never steals the first character of the following object word!
  if (remaining.length >= 4) {
    const c0 = remaining[0];
    const c1 = remaining[1];
    const c2 = remaining[2];
    const c3 = remaining[3];
    const abCandidate = c0 + c3;
    if (
      containsChinese(c0) &&
      (c1 === "不" || c1 === "没") &&
      c0 === c2 &&
      c0 !== c1 &&
      containsChinese(c3) &&
      isKnownMultiCharWord(abCandidate, intlCtx) &&
      !startsMultiCharWordAt(text, startIndex + 3, intlCtx)
    ) {
      return remaining.slice(0, 4);
    }
  }

  // A不A or A没A (e.g. 是不是, 对不对, 好不好, 行不行, 想不想, 能不能, 有没有, 在不在, 去不去, 懂不懂)
  if (remaining.length >= 3) {
    const c0 = remaining[0];
    const c1 = remaining[1];
    const c2 = remaining[2];
    if (
      containsChinese(c0) &&
      (c1 === "不" || c1 === "没") &&
      c0 === c2 &&
      c0 !== c1
    ) {
      return remaining.slice(0, 3);
    }
  }

  return null;
}

/**
 * Check for Directional and Resultative verbal complements:
 * e.g. [Verb]起来, [Verb]下来, [Verb]过去, [Verb]过来, [Verb]出来, [Verb]进去, [Verb]回去, [Verb]上去, [Verb]下去
 * e.g. [Verb]得[Adj/Result], [Verb]不[Adj/Result] (看得见, 看不见, 听得清, 听不清, 想得到, 想不到, 记不住, 买得起, 买不起)
 */
function matchVerbComplementPattern(text: string, startIndex: number): string | null {
  const remaining = text.slice(startIndex);
  if (remaining.length < 3) return null;

  const firstChar = remaining[0];
  if (NON_VERB_PREFIX_CHARS.has(firstChar)) return null;

  // 3-character directional compounds: e.g. 站起来, 坐下来, 跑过去, 走过来, 拿出来, 走进去, 放回去, 传下去, 活下去
  if (MONOSYLLABIC_ACTION_VERBS.has(firstChar)) {
    const dirMatch = remaining.match(/^[\u4e00-\u9fa5](?:起来|下来|过去|过来|出来|进去|回去|上去|下去|开来)/);
    if (dirMatch) {
      return dirMatch[0];
    }
  }

  // 3-4 character potential complements: e.g. 看得见, 看不见, 听得懂, 听不懂, 听得清楚, 洗得干净
  if (MONOSYLLABIC_POTENTIAL_VERBS.has(firstChar)) {
    const pot4Match = remaining.match(/^[\u4e00-\u9fa5][得不](?:清楚|明白|干净|下去|下来|起来|出来|过来|过去|进去|回去)/);
    if (pot4Match) {
      return pot4Match[0];
    }
    const pot3Match = remaining.match(/^[\u4e00-\u9fa5][得不](?:见|懂|清|完|到|起|下|动|准|了|出|进|回|过|好|对|错|上|走|着|住)/);
    if (pot3Match) {
      return pot3Match[0];
    }
  }

  return null;
}

/**
 * Check for quantifier + noun or demonstrative + quantifier (e.g. 这个, 那个, 哪本, 一杯, 两张, 三只, 四件, 五个, 第一名)
 */
function matchQuantifierPattern(
  text: string,
  startIndex: number,
  intlCtx?: IntlSegmentContext
): string | null {
  const remaining = text.slice(startIndex);
  if (remaining.length < 2) return null;

  // Preserve longer lexicalized compounds such as 一年级 / 一辈子 / 一会儿
  const intlWhole = intlCtx?.byStartIndex.get(startIndex);
  if (intlWhole && intlWhole.length >= 3 && isLexicalizedDictionaryWord(intlWhole)) {
    return null;
  }

  // Demonstrative + 2-char temporal/unit measure (e.g. 这个月, 下星期, 那分钟)
  const dem2Match = remaining.match(/^[这那哪每某各][个]?(?:分钟|小时|星期|个月|季度)/);
  if (dem2Match) {
    return dem2Match[0];
  }

  // Demonstrative + single-char measure (e.g. 这个, 那个, 哪本, 每位, 这天, 每天, 那年)
  const demMatch = remaining.match(/^[这那哪每某各同]个|^[这那哪每][天年次]|^[这那哪每某各][本位张只杯件条座种次把口名双副批支辆艘架台颗粒盒包根段门篇章节瓶碗盘家间所]/);
  if (demMatch) {
    return demMatch[0];
  }

  // Number + 2-char measure/duration unit (e.g. 三分钟, 两小时, 五公里, 十块钱)
  const num2MeasureMatch = remaining.match(/^(?:[一二两三四五六七八九十百千万几半\d]+)(?:分钟|小时|星期|个月|公斤|公里|厘米|毫米|毫升|块钱|美元|欧元)/);
  if (num2MeasureMatch) {
    return num2MeasureMatch[0];
  }

  // Number + 1-char measure (e.g. 一杯, 两只, 三个, 四本, 五条, 第一名)
  const numMeasureMatch = remaining.match(/^(?:第[一二三四五六七八九十百千万\d]+[名个次位届步阶号层楼]|[一二两三四五六七八九十百千万几半\d]+[个本位张只杯件条座种次把口名双副批支辆艘架台颗粒盒包根段门篇章节瓶分秒点元角块毛斤两升米尺寸度天周月年碗桶串盘趟遍顿场封架辆])/);
  if (numMeasureMatch) {
    return numMeasureMatch[0];
  }

  return null;
}

/**
 * Check for Prefix + Surname (e.g. 老王, 小李) or Surname + Title Suffix (e.g. 王老师, 李医生, 张总, 赵师傅)
 */
function matchRoleOrTitlePattern(
  text: string,
  startIndex: number,
  intlCtx?: IntlSegmentContext
): string | null {
  const remaining = text.slice(startIndex);
  if (remaining.length < 2) return null;

  // Prefix + Surname (e.g. 老王, 小李) — only when surname isn't initiating a common 2+ char word (e.g. 老百姓, 小石头, 小马路)
  if (
    (remaining[0] === "老" || remaining[0] === "小") &&
    CHINESE_SURNAMES.has(remaining[1]) &&
    !startsMultiCharWordAt(text, startIndex + 1, intlCtx)
  ) {
    return remaining.slice(0, 2);
  }

  // Surname + Title Suffix (e.g. 王老师, 李医生, 张总, 赵师傅)
  for (const surname of CHINESE_SURNAMES) {
    if (remaining.startsWith(surname)) {
      const suffixStart = startIndex + surname.length;
      const rest = remaining.slice(surname.length);
      for (const suffix of TITLE_SUFFIXES) {
        if (rest.startsWith(suffix)) {
          // Guard single-char suffixes (总/导/官/哥...) when that char starts a non-title multi-char word (e.g. 方总结)
          if (suffix.length === 1 && startsMultiCharWordAt(text, suffixStart, intlCtx)) {
            continue;
          }
          return surname + suffix;
        }
      }
      for (const role of MANDARIN_ROLE_WORDS) {
        if (rest.startsWith(role)) {
          return surname + role;
        }
      }
    }
  }

  return null;
}

/**
 * Find if text starting at startIndex matches any disabled custom compound word.
 * Returns the longest matching disabled word if found, or null.
 */
function findMatchingDisabledCompound(text: string, startIndex: number): string | null {
  const disabledSet = getDisabledCustomCompoundsSet();
  if (!disabledSet || disabledSet.size === 0) return null;

  let longestDisabled: string | null = null;
  for (const w of disabledSet) {
    if (w && w.length >= 2 && text.startsWith(w, startIndex)) {
      if (!longestDisabled || w.length > longestDisabled.length) {
        longestDisabled = w;
      }
    }
  }
  return longestDisabled;
}

/**
 * Segment Chinese text into rich word tokens:
 * - Multi-character compound words (from Custom Dictionary, Saved Vocabulary, Predefined Unified Dictionary, or Grammar Patterns) are tokenized as unified single continuous units.
 * - Single isolated characters are emitted as individual character tokens.
 * - Disabled compound words are strictly kept as individual separated character tokens.
 */
export function segmentMandarinText(text: string): WordItem[] {
  if (!text) return [];

  const intlCtx = buildIntlSegmentContext(text);
  const enabledSet = getEnabledCustomCompoundsSet();
  const disabledSet = getDisabledCustomCompoundsSet();

  // Precompute custom-enabled start boundaries & disabled character spans across text
  const enabledStarts = new Array<boolean>(text.length).fill(false);
  const isDisabledChar = new Array<boolean>(text.length).fill(false);

  if (enabledSet.size > 0 || disabledSet.size > 0) {
    for (let pos = 0; pos < text.length; pos++) {
      if (enabledSet.size > 0) {
        for (const w of enabledSet) {
          if (w && w.length >= 2 && text.startsWith(w, pos)) {
            enabledStarts[pos] = true;
            break;
          }
        }
      }
      if (disabledSet.size > 0) {
        for (const w of disabledSet) {
          if (w && w.length >= 2 && text.startsWith(w, pos)) {
            for (let k = pos; k < pos + w.length && k < text.length; k++) {
              isDisabledChar[k] = true;
            }
          }
        }
      }
    }
  }

  const crossesBoundary = (start: number, length: number): boolean => {
    for (let k = start; k < start + length && k < text.length; k++) {
      if (isDisabledChar[k]) return true;
      if (k > start && enabledStarts[k]) return true;
    }
    return false;
  };

  const rawTokens: Array<{ text: string; isRole: boolean; startIndex: number; endIndex: number }> = [];
  let i = 0;
  let disabledSpanEnd = -1;

  while (i < text.length) {
    const char = text[i];

    // 1. Non-Chinese characters / punctuation / whitespace: capture as individual symbol
    if (!/[\u4e00-\u9fa5]/.test(char)) {
      rawTokens.push({ text: char, isRole: false, startIndex: i, endIndex: i + 1 });
      i++;
      continue;
    }

    // 2. CRITICAL: Check for explicitly ENABLED Custom Compound Words FIRST (Highest Priority)
    // Custom Compound Dictionary entries marked as enabled MUST be grouped together with top priority!
    const enabledCustomMatch = findMatchingEnabledCustomCompound(text, i);
    if (enabledCustomMatch && enabledCustomMatch.length >= 2) {
      rawTokens.push({
        text: enabledCustomMatch,
        isRole: isMandarinRoleOrTitle(enabledCustomMatch),
        startIndex: i,
        endIndex: i + enabledCustomMatch.length,
      });
      i += enabledCustomMatch.length;
      if (i >= disabledSpanEnd) {
        disabledSpanEnd = -1;
      }
      continue;
    }

    // 3. Check if current position initiates or sits inside an explicitly disabled compound word
    const disabledMatch = findMatchingDisabledCompound(text, i);
    if (disabledMatch) {
      disabledSpanEnd = Math.max(disabledSpanEnd, i + disabledMatch.length);
    }

    if (i < disabledSpanEnd || isDisabledChar[i]) {
      rawTokens.push({
        text: char,
        isRole: isMandarinRoleOrTitle(char),
        startIndex: i,
        endIndex: i + 1,
      });
      i++;
      continue;
    }

    // 4. Search Trie for longest matching unified compound word (Custom, Saved, Standard Dictionary)
    const trieMatch = mandarinTrie.findLongestMatch(text, i);
    const coreMatch = findLexicalizedCoreWord(text, i);
    const dictMatch =
      coreMatch &&
      !isCustomCompoundDisabled(coreMatch) &&
      !crossesBoundary(i, coreMatch.length) &&
      (!trieMatch || coreMatch.length > trieMatch.length)
        ? coreMatch
        : trieMatch;

    if (
      dictMatch &&
      dictMatch.length >= 2 &&
      !isCustomCompoundDisabled(dictMatch) &&
      !crossesBoundary(i, dictMatch.length)
    ) {
      rawTokens.push({
        text: dictMatch,
        isRole: isMandarinRoleOrTitle(dictMatch),
        startIndex: i,
        endIndex: i + dictMatch.length,
      });
      i += dictMatch.length;
      continue;
    }

    // 5. Productive Reduplication Pattern (e.g. 高高兴兴, 讨论讨论, 试一试, 看一下)
    const redupMatch = matchReduplicationPattern(text, i, intlCtx);
    if (
      redupMatch &&
      redupMatch.length >= 2 &&
      !isCustomCompoundDisabled(redupMatch) &&
      !crossesBoundary(i, redupMatch.length)
    ) {
      rawTokens.push({
        text: redupMatch,
        isRole: false,
        startIndex: i,
        endIndex: i + redupMatch.length,
      });
      i += redupMatch.length;
      continue;
    }

    // 6. A-not-A Question Pattern (e.g. 是不是, 对不对, 喜不喜欢, 可不可以)
    const anotAMatch = matchANotAPattern(text, i, intlCtx);
    if (
      anotAMatch &&
      anotAMatch.length >= 2 &&
      !isCustomCompoundDisabled(anotAMatch) &&
      !crossesBoundary(i, anotAMatch.length)
    ) {
      rawTokens.push({
        text: anotAMatch,
        isRole: false,
        startIndex: i,
        endIndex: i + anotAMatch.length,
      });
      i += anotAMatch.length;
      continue;
    }

    // 7. Role / Surname + Title Pattern (e.g. 王老师, 李医生, 张总, 赵师傅, 老王, 小李)
    const roleTitleMatch = matchRoleOrTitlePattern(text, i, intlCtx);
    if (
      roleTitleMatch &&
      roleTitleMatch.length >= 2 &&
      !isCustomCompoundDisabled(roleTitleMatch) &&
      !crossesBoundary(i, roleTitleMatch.length)
    ) {
      rawTokens.push({
        text: roleTitleMatch,
        isRole: true,
        startIndex: i,
        endIndex: i + roleTitleMatch.length,
      });
      i += roleTitleMatch.length;
      continue;
    }

    // 8. Directional and Resultative Verb Complement Pattern (e.g. 跑过去, 看得见, 听不懂, 站起来)
    const verbCompMatch = matchVerbComplementPattern(text, i);
    if (
      verbCompMatch &&
      verbCompMatch.length >= 2 &&
      !isCustomCompoundDisabled(verbCompMatch) &&
      !crossesBoundary(i, verbCompMatch.length)
    ) {
      rawTokens.push({
        text: verbCompMatch,
        isRole: false,
        startIndex: i,
        endIndex: i + verbCompMatch.length,
      });
      i += verbCompMatch.length;
      continue;
    }

    // 9. Quantifier & Measure Word Pattern (e.g. 这个, 那个, 哪本, 一杯, 两张, 第一名, 三分钟)
    const quantMatch = matchQuantifierPattern(text, i, intlCtx);
    if (
      quantMatch &&
      quantMatch.length >= 2 &&
      !isCustomCompoundDisabled(quantMatch) &&
      !crossesBoundary(i, quantMatch.length)
    ) {
      rawTokens.push({
        text: quantMatch,
        isRole: false,
        startIndex: i,
        endIndex: i + quantMatch.length,
      });
      i += quantMatch.length;
      continue;
    }

    // 10. Whole-sentence Intl.Segmenter fallback for lexicalized multi-character content words
    const intlMatch = intlCtx.byStartIndex.get(i);
    if (
      intlMatch &&
      intlMatch.length >= 2 &&
      isIntlSegmentSafeToEmit(intlMatch) &&
      !isCustomCompoundDisabled(intlMatch) &&
      !crossesBoundary(i, intlMatch.length)
    ) {
      rawTokens.push({
        text: intlMatch,
        isRole: isMandarinRoleOrTitle(intlMatch),
        startIndex: i,
        endIndex: i + intlMatch.length,
      });
      i += intlMatch.length;
      continue;
    }

    // 11. Single Chinese character fallback
    rawTokens.push({
      text: char,
      isRole: isMandarinRoleOrTitle(char),
      startIndex: i,
      endIndex: i + 1,
    });
    i++;
  }

  // Convert raw text tokens into rich WordItem objects with pinyin and character details
  return rawTokens.map(({ text: tokenText, isRole, startIndex, endIndex }) => {
    if (!containsChinese(tokenText)) {
      return {
        char: tokenText,
        pinyin: "",
        toneNumber: 5,
        isRoleOrTitle: false,
        startIndex,
        endIndex,
      };
    }

    const customEntry = getCustomCompoundEntryByWord(tokenText, false);
    const isCustom = isCustomCompoundWord(tokenText) || !!customEntry;
    const overrides = getDictionaryOverrides();

    const rulePinyin = getRuleBasedPinyin(tokenText);
    const ruleEnglish = getRuleBasedEnglish(tokenText);

    // For multi-character compound words:
    if (tokenText.length > 1) {
      let fullPinyin =
        rulePinyin ||
        customEntry?.pinyin?.trim() ||
        overrides[tokenText] ||
        CUSTOM_PINYIN_DICT[tokenText] ||
        "";

      if (!fullPinyin) {
        try {
          fullPinyin = pinyin(tokenText, { toneType: "symbol", type: "string" });
        } catch {
          fullPinyin = "";
        }
      }

      const chars = Array.from(tokenText);
      let syllables: string[] = [];

      if (rulePinyin) {
        const parts = rulePinyin.split(/\s+/).filter(Boolean);
        if (parts.length === chars.length) {
          syllables = parts;
        }
      } else if (customEntry?.pinyin?.trim()) {
        const parts = customEntry.pinyin.trim().split(/\s+/).filter(Boolean);
        if (parts.length === chars.length) {
          syllables = parts;
        }
      }

      if (syllables.length !== chars.length) {
        try {
          syllables = pinyin(tokenText, { toneType: "symbol", type: "array" });
        } catch {
          syllables = [];
        }
      }

      const charDetails: CharDetail[] = chars.map((c, idx) => {
        const singleCharRulePinyin = getRuleBasedPinyin(c);
        const cPinyin =
          syllables[idx] ||
          singleCharRulePinyin ||
          (containsChinese(c)
            ? pinyin(c, { toneType: "symbol", type: "string" })
            : "");
        return {
          char: c,
          pinyin: cPinyin,
          toneNumber: getToneNumberFromPinyin(cPinyin),
        };
      });

      const primaryTone =
        charDetails.length > 0
          ? charDetails[0].toneNumber
          : getToneNumberFromPinyin(fullPinyin);

      const meaning =
        ruleEnglish ||
        customEntry?.englishTranslation ||
        translationService.getCached(tokenText) ||
        undefined;

      return {
        char: tokenText,
        pinyin: fullPinyin,
        toneNumber: primaryTone,
        meaning: meaning && meaning !== "Mandarin Character" ? meaning : undefined,
        charDetails,
        isRoleOrTitle: isRole || isMandarinRoleOrTitle(tokenText),
        isCustomCompound: isCustom,
        startIndex,
        endIndex,
      };
    }

    // Individual single Chinese character with separated Pinyin annotation
    let singlePinyin = rulePinyin || "";
    if (!singlePinyin) {
      try {
        singlePinyin = pinyin(tokenText, { toneType: "symbol", type: "string" });
      } catch {
        singlePinyin = "";
      }
    }

    const singleTone = getToneNumberFromPinyin(singlePinyin);
    const singleMeaning = ruleEnglish || translationService.getCached(tokenText);

    return {
      char: tokenText,
      pinyin: singlePinyin,
      toneNumber: singleTone,
      meaning: singleMeaning && singleMeaning !== "Mandarin Character" ? singleMeaning : undefined,
      charDetails: [
        {
          char: tokenText,
          pinyin: singlePinyin,
          toneNumber: singleTone,
        },
      ],
      isRoleOrTitle: isRole || isMandarinRoleOrTitle(tokenText),
      isCustomCompound: false,
      startIndex,
      endIndex,
    };
  });
}

/**
 * Build precise word boundary items for a given sentence
 */
export function buildSentenceWordBoundaries(sentence: Sentence): WordBoundaryItem[] {
  if (!sentence || !sentence.text) return [];

  const words =
    sentence.words && sentence.words.length > 0
      ? sentence.words
      : segmentMandarinText(sentence.text);

  let currentOffset = 0;
  return words.map((w) => {
    const wordText = w.char;
    const start = typeof w.startIndex === "number" ? w.startIndex : currentOffset;
    const end = typeof w.endIndex === "number" ? w.endIndex : start + wordText.length;
    currentOffset = end;

    return {
      word: wordText,
      startIndex: start,
      endIndex: end,
      pinyin: w.pinyin || "",
      toneNumber: w.toneNumber ?? 5,
      isRoleOrTitle: !!w.isRoleOrTitle,
    };
  });
}

/**
 * Extract complete word boundary metadata across all sentences in a document,
 * enabling 100% synchronized restoration across devices and backup files.
 */
export function extractDocumentWordBoundaryMetadata(
  sentences: Sentence[],
  customCompounds: string[] = [],
  overrides: Record<string, string> = {}
): WordBoundaryMetadata {
  const sentenceBoundaries: Record<string, WordBoundaryItem[]> = {};
  let totalWords = 0;
  const compoundSet = new Set<string>(customCompounds);

  (sentences || []).forEach((sent, index) => {
    const key = sent.id || `sentence-${index}`;
    const boundaries = buildSentenceWordBoundaries(sent);
    sentenceBoundaries[key] = boundaries;
    totalWords += boundaries.length;

    // Collect all multi-character segmented words as potential compound metadata
    boundaries.forEach((b) => {
      if (b.word.length >= 2 && containsChinese(b.word)) {
        compoundSet.add(b.word);
      }
    });
  });

  const quizExcludedWords = Array.from(getQuizExcludedCompoundWordsSet());

  return {
    version: 2,
    totalSentences: (sentences || []).length,
    totalWords,
    customCompoundsCount: compoundSet.size,
    dictionaryOverridesCount: Object.keys(overrides).length,
    sentenceBoundaries,
    customCompoundList: Array.from(compoundSet),
    quizExcludedWords,
  };
}
