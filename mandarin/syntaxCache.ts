import { SentenceSyntaxAnalysis, SyntaxConstituentCode, SyntaxSegment } from "../types";
import { pinyin as getPinyinPro } from "pinyin-pro";
import { lookupBuiltInDictionary, BUILT_IN_DICTIONARY } from "./hskDictionary";
import { getCustomCompoundEntryByWord } from "./mandarinDictionary";
import { segmentMandarinText } from "./mandarinSegmentation";
import { translationService } from "./translationService";

const LOCAL_STORAGE_KEY_PREFIX = "mandarin_syntax_cache_v1:";
export const CURRENT_CLIENT_SYNTAX_VERSION = 2;
const memoryCache = new Map<string, SentenceSyntaxAnalysis>();

const COMMON_SYNTAX_GLOSSES: Record<string, { pinyin: string; english: string }> = {
  "我": { pinyin: "wǒ", english: "I / me" },
  "你": { pinyin: "nǐ", english: "you" },
  "您": { pinyin: "nín", english: "you (polite)" },
  "他": { pinyin: "tā", english: "he / him" },
  "她": { pinyin: "tā", english: "she / her" },
  "它": { pinyin: "tā", english: "it" },
  "我们": { pinyin: "wǒmen", english: "we / us" },
  "你们": { pinyin: "nǐmen", english: "you (plural)" },
  "他们": { pinyin: "tāmen", english: "they / them" },
  "她们": { pinyin: "tāmen", english: "they / them" },
  "大家": { pinyin: "dàjiā", english: "everyone" },
  "老师": { pinyin: "lǎoshī", english: "teacher" },
  "学生": { pinyin: "xuésheng", english: "student" },
  "朋友": { pinyin: "péngyou", english: "friend" },
  "爸爸": { pinyin: "bàba", english: "dad" },
  "妈妈": { pinyin: "māma", english: "mom" },
  "哥哥": { pinyin: "gēge", english: "older brother" },
  "姐姐": { pinyin: "jiějie", english: "older sister" },
  "弟弟": { pinyin: "dìdi", english: "younger brother" },
  "妹妹": { pinyin: "mèimei", english: "younger sister" },
  "医生": { pinyin: "yīshēng", english: "doctor" },
  "经理": { pinyin: "jīnglǐ", english: "manager" },
  "今天": { pinyin: "jīntiān", english: "today" },
  "明天": { pinyin: "míngtiān", english: "tomorrow" },
  "昨天": { pinyin: "zuótiān", english: "yesterday" },
  "现在": { pinyin: "xiànzài", english: "now" },
  "早上": { pinyin: "zǎoshang", english: "morning" },
  "上午": { pinyin: "shàngwǔ", english: "morning" },
  "中午": { pinyin: "zhōngwǔ", english: "noon" },
  "下午": { pinyin: "xiàwǔ", english: "afternoon" },
  "晚上": { pinyin: "wǎnshang", english: "evening" },
  "去年": { pinyin: "qùnián", english: "last year" },
  "今年": { pinyin: "jīnnián", english: "this year" },
  "明年": { pinyin: "míngnián", english: "next year" },
  "每天": { pinyin: "měitiān", english: "every day" },
  "刚才": { pinyin: "gāngcái", english: "just now" },
  "以后": { pinyin: "yǐhòu", english: "afterwards" },
  "以前": { pinyin: "yǐqián", english: "before / ago" },
  "有时": { pinyin: "yǒushí", english: "sometimes" },
  "经常": { pinyin: "jīngcháng", english: "often" },
  "最近": { pinyin: "zuìjìn", english: "recently" },
  "周末": { pinyin: "zhōumò", english: "weekend" },
  "下周": { pinyin: "xiàzhōu", english: "next week" },
  "上周": { pinyin: "shàngzhōu", english: "last week" },
  "在": { pinyin: "zài", english: "at / in / (progressive)" },
  "从": { pinyin: "cóng", english: "from" },
  "到": { pinyin: "dào", english: "to / arrive" },
  "向": { pinyin: "xiàng", english: "towards" },
  "往": { pinyin: "wǎng", english: "towards" },
  "离": { pinyin: "lí", english: "away from" },
  "把": { pinyin: "bǎ", english: "(disposal marker)" },
  "被": { pinyin: "bèi", english: "by (passive marker)" },
  "给": { pinyin: "gěi", english: "for / to / give" },
  "跟": { pinyin: "gēn", english: "with" },
  "和": { pinyin: "hé", english: "and / with" },
  "对": { pinyin: "duì", english: "towards / regarding / correct" },
  "比": { pinyin: "bǐ", english: "compared with" },
  "非常": { pinyin: "fēicháng", english: "very / extremely" },
  "特别": { pinyin: "tèbié", english: "especially" },
  "十分": { pinyin: "shífēn", english: "very / fully" },
  "总是": { pinyin: "zǒngshì", english: "always" },
  "常常": { pinyin: "chángcháng", english: "often" },
  "一起": { pinyin: "yīqǐ", english: "together" },
  "已经": { pinyin: "yǐjīng", english: "already" },
  "正在": { pinyin: "zhèngzài", english: "in process of" },
  "马上": { pinyin: "mǎshàng", english: "immediately" },
  "立刻": { pinyin: "lìkè", english: "right away" },
  "突然": { pinyin: "tūrán", english: "suddenly" },
  "互相": { pinyin: "hùxiāng", english: "mutually / each other" },
  "比较": { pinyin: "bǐjiào", english: "relatively" },
  "太": { pinyin: "tài", english: "too / extremely" },
  "很": { pinyin: "hěn", english: "very" },
  "真": { pinyin: "zhēn", english: "really / truly" },
  "最": { pinyin: "zuì", english: "most / -est" },
  "也": { pinyin: "yě", english: "also / too" },
  "都": { pinyin: "dōu", english: "all / both" },
  "只": { pinyin: "zhǐ", english: "only" },
  "不": { pinyin: "bù", english: "not / no" },
  "没": { pinyin: "méi", english: "not" },
  "没有": { pinyin: "méiyǒu", english: "not have / didn't" },
  "吗": { pinyin: "ma", english: "question particle" },
  "吧": { pinyin: "ba", english: "suggestion particle" },
  "呢": { pinyin: "ne", english: "aspect/query particle" },
  "啊": { pinyin: "a", english: "modal particle" },
  "呀": { pinyin: "ya", english: "softening particle" },
  "啦": { pinyin: "la", english: "exclamation particle" },
  "嘛": { pinyin: "ma", english: "modal particle" },
  "哦": { pinyin: "ò", english: "oh / modal particle" },
  "了": { pinyin: "le", english: "completed action / change of state" },
  "着": { pinyin: "zhe", english: "ongoing state particle" },
  "过": { pinyin: "guò", english: "experiential aspect particle" },
  "的": { pinyin: "de", english: "possessive / attributive particle" },
  "得": { pinyin: "de", english: "complement particle" },
  "地": { pinyin: "de", english: "adverbial particle" },
};

function isStaleHeuristicAnalysis(parsed: SentenceSyntaxAnalysis | null | undefined): boolean {
  if (!parsed) return false;
  if (parsed.source === "heuristic") {
    return (parsed.heuristicVersion ?? 1) < CURRENT_CLIENT_SYNTAX_VERSION;
  }
  // Legacy v1 heuristic parses stored before `source` / `heuristicVersion` existed
  if (!parsed.source && typeof parsed.summary === "string" && parsed.summary.startsWith("Instant syntactic breakdown (")) {
    return true;
  }
  return false;
}

export function enrichSegmentPinyinAndEnglish(seg: SyntaxSegment): void {
  if (!seg) return;
  const text = (seg.text || "").trim();
  if (!text) return;

  // 1. Ensure Pinyin
  if (!seg.pinyin || !seg.pinyin.trim()) {
    if (COMMON_SYNTAX_GLOSSES[text]?.pinyin) {
      seg.pinyin = COMMON_SYNTAX_GLOSSES[text].pinyin;
    } else {
      try {
        seg.pinyin = getPinyinPro(text, { toneType: "symbol", type: "string" });
      } catch {
        seg.pinyin = "";
      }
    }
  }

  // 2. Ensure English
  if (!seg.english || !seg.english.trim()) {
    if (COMMON_SYNTAX_GLOSSES[text]?.english) {
      seg.english = COMMON_SYNTAX_GLOSSES[text].english;
    } else {
      const custom = getCustomCompoundEntryByWord(text);
      if (custom?.englishTranslation?.trim()) {
        seg.english = custom.englishTranslation.trim();
      } else {
        const builtIn = lookupBuiltInDictionary(text);
        if (builtIn && builtIn !== "Mandarin Character" && builtIn !== "Mandarin Word") {
          seg.english = builtIn;
        } else {
          const cached = translationService.getCached(text);
          if (cached && cached !== "Mandarin Character" && cached !== "Mandarin Word") {
            seg.english = cached;
          } else {
            seg.english = BUILT_IN_DICTIONARY[text] || seg.roleLabel || text;
          }
        }
      }
    }
  }
}

// Load any existing localStorage items into memory on startup
export function initSyntaxCache(): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(LOCAL_STORAGE_KEY_PREFIX)) {
        const sentenceText = key.slice(LOCAL_STORAGE_KEY_PREFIX.length);
        const val = localStorage.getItem(key);
        if (val) {
          try {
            const parsed = JSON.parse(val) as SentenceSyntaxAnalysis;
            if (parsed && parsed.segments && parsed.segments.length > 0 && !isStaleHeuristicAnalysis(parsed)) {
              memoryCache.set(sentenceText, parsed);
            }
          } catch {
            // Ignore invalid JSON
          }
        }
      }
    }
  } catch (err) {
    console.warn("Error initializing syntax cache:", err);
  }
}

// Get cached analysis (instant sync lookup)
export function getCachedSyntaxAnalysis(sentenceText: string): SentenceSyntaxAnalysis | null {
  if (!sentenceText) return null;
  const clean = sentenceText.trim();

  if (memoryCache.has(clean)) {
    const cached = memoryCache.get(clean)!;
    if (isStaleHeuristicAnalysis(cached)) {
      memoryCache.delete(clean);
    } else {
      if (cached && Array.isArray(cached.segments)) {
        cached.segments.forEach(enrichSegmentPinyinAndEnglish);
      }
      return cached;
    }
  }

  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const item = localStorage.getItem(`${LOCAL_STORAGE_KEY_PREFIX}${clean}`);
      if (item) {
        const parsed = JSON.parse(item) as SentenceSyntaxAnalysis;
        if (isStaleHeuristicAnalysis(parsed)) {
          const refreshed = generateInstantClientSyntaxAnalysis(clean, parsed.pinyin, parsed.englishTranslation);
          saveCachedSyntaxAnalysis(clean, refreshed);
          return refreshed;
        }
        if (parsed && Array.isArray(parsed.segments)) {
          parsed.segments.forEach(enrichSegmentPinyinAndEnglish);
          memoryCache.set(clean, parsed);
          return parsed;
        }
      }
    }
  } catch (err) {
    console.warn("Error reading syntax cache from localStorage:", err);
  }

  return null;
}

// Save analysis to memory and localStorage
export function saveCachedSyntaxAnalysis(sentenceText: string, analysis: SentenceSyntaxAnalysis): void {
  if (!sentenceText || !analysis) return;
  const clean = sentenceText.trim();
  memoryCache.set(clean, analysis);

  try {
    if (typeof window !== "undefined" && window.localStorage) {
      localStorage.setItem(`${LOCAL_STORAGE_KEY_PREFIX}${clean}`, JSON.stringify(analysis));
    }
  } catch (err) {
    // If quota exceeded, silently continue with in-memory cache
    console.warn("Error persisting syntax cache:", err);
  }
}

// ==================== Deterministic Local Grammar Lexicons ====================

const CLAUSE_CONNECTORS = new Set([
  "因为", "所以", "虽然", "但是", "可是", "不过", "然而", "如果", "要是", "只要",
  "只有", "既然", "即使", "哪怕", "无论", "不管", "而且", "并且", "然后", "于是",
  "接着", "或者", "还是", "不但", "不仅", "既", "另外", "此外",
]);

const TIME_LEXICON = new Set([
  "今天", "明天", "昨天", "前天", "大前天", "后天", "大后天", "今晚", "昨晚", "明晚",
  "现在", "目前", "刚才", "刚刚", "以前", "以后", "之后", "之前", "时候", "将来",
  "未来", "过去", "从前", "早上", "早晨", "清晨", "上午", "中午", "下午", "傍晚",
  "黄昏", "晚上", "半夜", "午夜", "凌晨", "今年", "去年", "前年", "明年", "后年",
  "本周", "上周", "下周", "周末", "平时", "每天", "每年", "每月", "每周", "天天",
  "最近", "这几天", "有时候", "有时", "春天", "夏天", "秋天", "冬天", "春节",
  "中秋节", "国庆节", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六",
  "星期日", "星期天", "礼拜一", "礼拜二", "礼拜三", "礼拜四", "礼拜五", "礼拜六",
  "礼拜天", "礼拜日", "周一", "周二", "周三", "周四", "周五", "周六", "周日",
  "上个月", "这个月", "下个月", "上个星期", "这个星期", "下个星期",
]);

const TEMPORAL_POSTPOSITIONS = new Set(["以后", "以前", "之后", "之前", "时候", "时"]);

const PLACE_PREPOSITIONS = new Set(["在", "从", "到", "向", "往", "离", "沿着", "顺着"]);

const COVERB_PREPOSITIONS = new Set([
  "把", "被", "让", "叫", "给", "跟", "和", "同", "对", "对于", "关于", "比", "为", "为了", "用",
]);

const LOCATIVE_SUFFIXES = new Set([
  "里", "里面", "内", "中", "上", "上面", "下", "下面", "旁", "旁边",
  "前", "前面", "后", "后面", "外", "外面", "左", "左边", "右", "右边", "附近",
]);

const PLACE_NOUNS = new Set([
  "家", "家里", "学校", "大学", "中学", "小学", "图书馆", "教室", "医院", "商店",
  "超市", "饭馆", "餐厅", "咖啡馆", "公司", "办公室", "公园", "机场", "飞机场",
  "火车站", "地铁站", "银行", "邮局", "酒店", "房间", "宿舍", "北京", "上海",
  "广州", "深圳", "杭州", "成都", "中国", "美国", "日本", "这里", "这儿", "那里",
  "那儿", "哪里", "哪儿", "桌子上", "椅子上", "床上", "地上", "路上", "网上",
]);

const PRONOUN_OR_DEMONSTRATIVE_SUBJECTS = new Set([
  "我", "你", "您", "他", "她", "它", "我们", "你们", "他们", "她们", "它们",
  "大家", "自己", "别人", "谁", "这", "那", "这里", "这儿", "那里", "那儿",
]);

const DETERMINER_PREFIXES = new Set(["这", "那", "哪", "每", "某", "各"]);

const ADVERB_LEXICON = new Set([
  "非常", "特别", "十分", "挺", "相当", "极其", "太", "很", "真", "最", "更", "比较",
  "不", "没", "没有", "别", "不要", "甭", "请",
  "经常", "常常", "总是", "总", "往往", "偶尔", "很少", "从不",
  "一起", "互相", "共同", "独自",
  "已经", "正在", "刚", "刚刚", "快", "马上", "立刻", "突然", "渐渐", "慢慢",
  "也", "都", "只", "就", "才", "还", "再", "又", "却", "倒", "几乎", "差不多", "大概", "可能", "也许", "一定",
]);

const MODAL_AUXILIARIES = new Set([
  "想", "要", "会", "能", "能够", "可以", "应该", "应当", "必须", "得", "愿意", "敢", "肯", "需要", "打算", "准备",
]);

const PREDICATE_ADJECTIVES = new Set([
  "好", "坏", "大", "小", "多", "少", "高", "矮", "长", "短", "胖", "瘦", "快", "慢",
  "早", "晚", "新", "旧", "远", "近", "冷", "热", "暖和", "凉快", "贵", "便宜",
  "难", "容易", "简单", "复杂", "方便", "高兴", "开心", "快乐", "难过", "伤心",
  "累", "忙", "饿", "渴", "饱", "困", "生病", "健康", "漂亮", "美", "美丽", "帅",
  "聪明", "认真", "努力", "重要", "有意思", "有趣", "无聊", "对", "错", "行", "清楚", "明白", "干净",
]);

const KNOWN_VERBS = new Set([
  "是", "不是", "有", "没有", "爱", "喜欢", "讨厌", "看", "看见", "看书", "看电视", "看电影",
  "听", "听见", "听说", "听懂", "说", "说话", "讲", "讲课", "读", "写", "写字",
  "吃", "吃饭", "喝", "喝茶", "做", "做饭", "买", "卖", "去", "来", "回", "回家",
  "住", "坐", "站", "跑", "跑步", "走", "走路", "学", "学习", "教", "工作", "上班", "下班",
  "开", "关", "找", "问", "请问", "回答", "送", "给", "穿", "洗", "玩", "笑", "哭",
  "睡", "睡觉", "起床", "休息", "准备", "开始", "结束", "介绍", "欢迎", "帮助",
  "希望", "觉得", "认为", "知道", "认识", "明白", "懂", "忘", "忘记", "记得",
  "拿", "放", "带", "寄", "借", "还", "等", "打", "打电话", "踢", "游泳", "唱歌", "跳舞",
  "打破", "打开", "关上", "穿上", "脱下", "找到", "收到", "做到", "看到", "听到", "完成",
  "解决", "发生", "发现", "决定", "参加", "影响", "使用", "保护", "提高", "改变", "修理",
  "旅游", "运动", "散步", "聊天", "讨论", "研究", "整理", "打扫", "考虑", "检查", "复习",
  "下雨", "下雪", "刮风", "出", "进", "上", "下", "谢谢", "对不起", "变", "成为",
]);

const RESULTATIVE_COMPLEMENT_TOKENS = new Set([
  "完", "好", "到", "懂", "见", "错", "对", "清楚", "明白", "干净", "掉", "住", "着",
  "起来", "下来", "出来", "过去", "过来", "回去", "进去", "上去", "下去", "开来",
]);

const ASPECT_PARTICLES = new Set(["了", "着", "过"]);
const MODAL_END_PARTICLES = new Set(["吗", "吧", "呢", "啊", "呀", "啦", "嘛", "哦", "呗"]);

function isPunctuationToken(tok: string): boolean {
  return /^[，。！？；：、,.!?;:（）()《》「」『』“”""''—…·\s]+$/.test(tok);
}

function isTimeToken(tok: string): boolean {
  if (!tok) return false;
  if (TIME_LEXICON.has(tok)) return true;
  if (/^(?:[这那哪每上本下][个]?)(?:天|周|星期|礼拜|月|年|季度)$/.test(tok)) return true;
  if (/^[\d一二两三四五六七八九十百半几]+[点时分秒号日天周月年岁刻](?:半|钟头|左右|多|前|后)?$/.test(tok)) return true;
  if (/^(?:\d{1,2}[:：]\d{2}|\d{4}年|\d{1,2}月|\d{1,2}[日号])$/.test(tok)) return true;
  return false;
}

function isDurationOrFrequencyComplement(tok: string): boolean {
  if (!tok) return false;
  if (tok === "一下" || tok === "一会儿" || tok === "半天") return true;
  return /^[一二两三四五六七八九十百几半\d]+(?:次|遍|趟|下|分钟|小时|天|周|个月|年|声|眼)$/.test(tok);
}

function isPlaceLikeToken(tok: string): boolean {
  if (!tok) return false;
  if (PLACE_NOUNS.has(tok)) return true;
  for (const suf of LOCATIVE_SUFFIXES) {
    if (tok.length > suf.length && tok.endsWith(suf)) {
      return true;
    }
  }
  return false;
}

function isANotAVerbToken(tok: string): boolean {
  if (!tok || tok.length < 3) return false;
  const chars = Array.from(tok);
  if (chars.length === 3 && (chars[1] === "不" || chars[1] === "没") && chars[0] === chars[2]) return true;
  if (chars.length === 4 && (chars[1] === "不" || chars[1] === "没") && chars[0] === chars[2]) return true;
  if (chars.length === 5 && (chars[2] === "不" || chars[2] === "没") && chars[0] + chars[1] === chars[3] + chars[4]) return true;
  return false;
}

function isLikelyVerbOrPredicate(tok: string): boolean {
  if (!tok) return false;
  if (KNOWN_VERBS.has(tok) || PREDICATE_ADJECTIVES.has(tok) || isANotAVerbToken(tok)) return true;
  // Reduplication verb patterns: 试一试, 看一下, 看了看, 讨论讨论
  if (tok.length === 3 && (tok[1] === "一" || tok[1] === "了") && tok[0] === tok[2]) return true;
  if (tok.length === 3 && (tok.endsWith("一下") || tok.endsWith("一眼"))) return true;
  if (tok.length === 4 && tok.slice(0, 2) === tok.slice(2, 4)) return true;
  // Unified directional/potential/resultative complement verbs like 站起来, 听得懂, 打破, 吃掉
  if (/^[\u4e00-\u9fa5](?:起来|下来|出来|过去|过来|回去|进去|上去|下去|开来)$/.test(tok)) return true;
  if (/^[\u4e00-\u9fa5][得不](?:见|懂|清|完|到|起|下|动|准|了|出|进|回|过|好|对|错|上|走|着|住|清楚|明白|干净)/.test(tok)) return true;
  if (tok.length === 2 && KNOWN_VERBS.has(tok[0]) && /^(?:完|好|到|懂|见|掉|破|坏|开|关|住|着|错|对)$/.test(tok[1])) {
    return true;
  }
  return false;
}

function makeSegment(
  text: string,
  constituent: SyntaxSegment["constituent"],
  roleCode: SyntaxConstituentCode,
  roleLabel: string,
  explanation: string
): SyntaxSegment {
  return { text, constituent, roleCode, roleLabel, explanation };
}

function isModifierOrPredicateStarterAt(tokens: string[], k: number, end: number): boolean {
  if (k >= end) return false;
  const t = tokens[k];
  if (t === "的") return false; // Possessive/attributive bridge belongs inside NP!
  if (isTimeToken(t)) return true;
  if (PLACE_PREPOSITIONS.has(t) || COVERB_PREPOSITIONS.has(t)) return true;
  if (ADVERB_LEXICON.has(t) || MODAL_AUXILIARIES.has(t)) return true;
  if (t === "是" || t === "有" || t === "没有") return true;
  if (PREDICATE_ADJECTIVES.has(t) || isLikelyVerbOrPredicate(t)) return true;
  return false;
}

function findNextWordIndexSkippingDe(tokens: string[], start: number, end: number): number {
  let k = start;
  while (k < end && tokens[k] === "的") {
    k++;
  }
  return k;
}

function isMeasureOrQuantifierToken(tok: string): boolean {
  if (!tok) return false;
  return /^(?:[这那哪每某各一二两三四五六七八九十百千万几半\d]+|第[一二三四五六七八九十\d]+)[个本位张只杯件条座种次把口名双副批支辆艘架台颗粒盒包根段门篇章节瓶分秒点元角块毛斤两升米天周月年碗桶串盘家间所分钟小时星期个月公斤公里]$/.test(tok);
}

function parseClauseTokens(tokens: string[]): SyntaxSegment[] {
  const segments: SyntaxSegment[] = [];
  if (tokens.length === 0) return segments;

  let idx = 0;
  let end = tokens.length;

  // 1. Strip trailing sentence-end modal particles (stacked: 了吗, 了吧, 啊, 呢, 吗, 吧, 了)
  const trailingParticles: string[] = [];
  while (end > idx) {
    const last = tokens[end - 1];
    if (MODAL_END_PARTICLES.has(last)) {
      trailingParticles.unshift(last);
      end--;
    } else if (last === "了" && end - 1 > idx) {
      trailingParticles.unshift(last);
      end--;
    } else if (
      last === "的" &&
      end - 1 > idx &&
      tokens.slice(idx, end - 1).includes("是")
    ) {
      trailingParticles.unshift(last);
      end--;
    } else {
      break;
    }
  }

  // 2. Leading clause connectors / conjunctions (因为, 所以, 虽然, 但是, 如果, 而且, 然后...)
  while (idx < end && CLAUSE_CONNECTORS.has(tokens[idx])) {
    segments.push(
      makeSegment(
        tokens[idx],
        "other",
        "Other",
        "Connector",
        "Clausal conjunction or discourse transition marker."
      )
    );
    idx++;
  }

  // 3. Check for trailing temporal postpositions (回家以后 / 上课的时候)
  const trailingTimeTokens: string[] = [];
  if (end - idx >= 2) {
    const last = tokens[end - 1];
    const prev = tokens[end - 2];
    if (prev === "的" && (last === "时候" || last === "时")) {
      trailingTimeTokens.push("的" + last);
      end -= 2;
    } else if (TEMPORAL_POSTPOSITIONS.has(last)) {
      trailingTimeTokens.push(last);
      end -= 1;
    }
  }

  // 4. Leading Time Phrase(s) before Subject (e.g. 今天早上, 昨天, 明年, or 回家以后我...)
  if (idx < end && isTimeToken(tokens[idx])) {
    let tEnd = idx + 1;
    while (tEnd < end && isTimeToken(tokens[tEnd])) {
      tEnd++;
    }
    const timeText = tokens.slice(idx, tEnd).join("");
    segments.push(
      makeSegment(timeText, "time", "T", "Time (T)", "Specifies when the action takes place.")
    );
    idx = tEnd;
  } else if (idx + 1 < end && !PRONOUN_OR_DEMONSTRATIVE_SUBJECTS.has(tokens[idx])) {
    // Check leading non-comma temporal postposition clause ("回家以后我喝茶", "下课的时候我们...")
    const maxLookahead = Math.min(end - 1, idx + 4);
    for (let k = idx + 1; k < maxLookahead; k++) {
      const t = tokens[k];
      if (
        (TEMPORAL_POSTPOSITIONS.has(t) && (t !== "时候" && t !== "时" || tokens[k - 1] === "的")) &&
        k + 1 < end
      ) {
        const timeText = tokens.slice(idx, k + 1).join("");
        segments.push(
          makeSegment(timeText, "time", "T", "Time (T)", "Temporal clause frame specifying when the main action occurs.")
        );
        idx = k + 1;
        break;
      }
    }
  }

  // 5. Identify Subject NP (S) if clause is not starting directly with a Place frame, Adverbial, Imperative, or Verb
  if (idx < end) {
    const firstTok = tokens[idx];
    const startsWithLocativeBeforeExistential =
      (isPlaceLikeToken(firstTok) ||
        (idx + 1 < end && LOCATIVE_SUFFIXES.has(tokens[idx + 1]))) &&
      tokens.slice(idx + 1, end).includes("有");

    const startsWithPredicateOrFrame =
      ADVERB_LEXICON.has(firstTok) ||
      PLACE_PREPOSITIONS.has(firstTok) ||
      COVERB_PREPOSITIONS.has(firstTok) ||
      startsWithLocativeBeforeExistential;

    // A pure verb at start (like 下雨了, 吃饭吧, 请问图书馆在哪里) stays a Verb unless immediately followed by degree/copula/coverb (学习很重要)
    const nextAfterFirst = idx + 1 < end ? tokens[idx + 1] : "";
    const verbActingAsTopic =
      isLikelyVerbOrPredicate(firstTok) &&
      !ADVERB_LEXICON.has(nextAfterFirst) &&
      nextAfterFirst !== "是" &&
      !COVERB_PREPOSITIONS.has(nextAfterFirst);

    const isImperativeOrProDropVerb =
      (KNOWN_VERBS.has(firstTok) || isANotAVerbToken(firstTok)) &&
      verbActingAsTopic &&
      firstTok !== "是" &&
      firstTok !== "有";

    if (!startsWithPredicateOrFrame && !isImperativeOrProDropVerb && end - idx >= 2) {
      let sEnd = -1;

      // Case A: Starts with a pronoun or demonstrative ("我", "他", "这")
      if (PRONOUN_OR_DEMONSTRATIVE_SUBJECTS.has(firstTok)) {
        let scan = idx + 1;
        // Include possessive / attributive chain: 我的朋友, 我们的中文老师
        while (scan < end && tokens[scan] === "的") {
          scan++;
          while (
            scan < end &&
            !isModifierOrPredicateStarterAt(tokens, scan, end)
          ) {
            scan++;
          }
        }
        sEnd = scan;
      } else if (DETERMINER_PREFIXES.has(firstTok) || isMeasureOrQuantifierToken(firstTok)) {
        // Determiner / Quantifier + Noun ("这本书", "很多学生", "三个朋友")
        let scan = idx + 1;
        while (scan < end && !isModifierOrPredicateStarterAt(tokens, scan, end)) {
          if (tokens[scan] === "的") {
            scan++;
            continue;
          }
          scan++;
        }
        if (scan > idx) {
          sEnd = scan;
        }
      } else {
        // General Noun Phrase before a clear predicate anchor (e.g. "天气很冷", "小李明天...", "王老师在...", "北京的秋天很美")
        let scan = idx + 1;
        while (scan < end) {
          if (tokens[scan] === "的") {
            scan = findNextWordIndexSkippingDe(tokens, scan + 1, end);
            if (scan < end && !isModifierOrPredicateStarterAt(tokens, scan, end)) {
              scan++;
              continue;
            }
          }
          if (isModifierOrPredicateStarterAt(tokens, scan, end)) {
            sEnd = scan;
            break;
          }
          // Stop before a second distinct token if the remainder looks like predicate
          if (scan === idx + 1 && !PREDICATE_ADJECTIVES.has(firstTok) && !KNOWN_VERBS.has(firstTok)) {
            sEnd = scan;
            break;
          }
          scan++;
        }
      }

      if (sEnd > idx && sEnd <= end) {
        // Guard against consuming entire clause as Subject with nothing left for Predicate
        if (sEnd < end || trailingParticles.length === 0) {
          if (sEnd < end) {
            const subjText = tokens.slice(idx, sEnd).join("");
            segments.push(
              makeSegment(subjText, "subject", "S", "Subject (S)", "Performs the action or serves as the topic.")
            );
            idx = sEnd;
          }
        }
      }
    }
  }

  // 6. Fronted Locative Place before existential 有 (e.g. "桌子上有一本书")
  if (idx < end && !PLACE_PREPOSITIONS.has(tokens[idx])) {
    const locEnd =
      idx + 1 < end && LOCATIVE_SUFFIXES.has(tokens[idx + 1])
        ? idx + 2
        : isPlaceLikeToken(tokens[idx])
        ? idx + 1
        : -1;
    if (locEnd !== -1 && locEnd < end && (tokens[locEnd] === "有" || tokens[locEnd] === "没有")) {
      const placeText = tokens.slice(idx, locEnd).join("");
      segments.push(
        makeSegment(placeText, "place", "P", "Place (P)", "Locative frame introducing what exists there.")
      );
      idx = locEnd;
    }
  }

  // 7. Pre-verbal Adjuncts Loop: Time (T), Place (P), Coverb Phrases (Adv), Adverbs (Adv), Auxiliaries (Adv)
  let safetyCounter = 0;
  while (idx < end && safetyCounter < 40) {
    safetyCounter++;
    const tok = tokens[idx];

    // Time after Subject (e.g. 我明天...)
    if (isTimeToken(tok)) {
      let tEnd = idx + 1;
      while (tEnd < end && isTimeToken(tokens[tEnd])) {
        tEnd++;
      }
      segments.push(
        makeSegment(
          tokens.slice(idx, tEnd).join(""),
          "time",
          "T",
          "Time (T)",
          "Specifies when the action takes place."
        )
      );
      idx = tEnd;
      continue;
    }

    // Place / Locative Preposition (在, 从, 到, 向, 往, 离...)
    if (PLACE_PREPOSITIONS.has(tok)) {
      const nextTok = idx + 1 < end ? tokens[idx + 1] : "";

      // Progressive aspect marker: 在 + Verb (e.g. 他在看书, 我在学习)
      if (
        tok === "在" &&
        idx + 1 < end &&
        !isPlaceLikeToken(nextTok) &&
        (isLikelyVerbOrPredicate(nextTok) || ADVERB_LEXICON.has(nextTok))
      ) {
        segments.push(
          makeSegment("在", "adverbial", "Adv", "Adverbial (Adv)", "Progressive aspect adverbial indicating an ongoing action.")
        );
        idx++;
        continue;
      }

      // Locative phrase: 在/从/到 + Place NP
      let pEnd = idx + 1;
      while (pEnd < end) {
        const curr = tokens[pEnd];
        if (
          ADVERB_LEXICON.has(curr) ||
          COVERB_PREPOSITIONS.has(curr) ||
          MODAL_AUXILIARIES.has(curr) ||
          (PLACE_PREPOSITIONS.has(curr) && pEnd > idx + 1)
        ) {
          break;
        }
        // Stop right before the following main verb if we already collected >=1 place token
        if (pEnd > idx + 1 && isLikelyVerbOrPredicate(curr) && !LOCATIVE_SUFFIXES.has(curr)) {
          break;
        }
        pEnd++;
        // Complete immediately after explicit locative suffix ("里", "上面", "旁边") or recognized place noun
        if (LOCATIVE_SUFFIXES.has(curr) || PLACE_NOUNS.has(curr)) {
          if (pEnd < end && LOCATIVE_SUFFIXES.has(tokens[pEnd])) {
            pEnd++;
          }
          break;
        }
      }

      const remainingAfterPlace = pEnd < end;
      if (tok === "在" && !remainingAfterPlace && pEnd > idx + 1) {
        // Standalone locative predicate ("我在家", "我的手机在桌子上"): 在 = Main Verb (V), 家/桌子上 = Place (P)
        segments.push(
          makeSegment("在", "verb", "V", "Action/Verb (V)", "Locative predicate verb ('to be located at').")
        );
        segments.push(
          makeSegment(
            tokens.slice(idx + 1, pEnd).join(""),
            "place",
            "P",
            "Place (P)",
            "Location target of the locative verb 在."
          )
        );
        idx = pEnd;
        continue;
      }

      if (pEnd > idx + 1) {
        segments.push(
          makeSegment(
            tokens.slice(idx, pEnd).join(""),
            "place",
            "P",
            "Place (P)",
            "Location adverbial specifying where the action occurs."
          )
        );
        idx = pEnd;
        continue;
      }
    }

    // Coverb / Prepositional Adjuncts (把, 被, 给, 跟, 和, 对, 比, 用, 为...)
    if (COVERB_PREPOSITIONS.has(tok) && idx + 1 < end) {
      // If 给 is main ditransitive verb with no following main verb (e.g. 他给我一本书), let Step 8 treat 给 as V!
      const hasFollowingVerb = tokens
        .slice(idx + 1, end)
        .some((t, offset) => offset >= 1 && (isLikelyVerbOrPredicate(t) || ADVERB_LEXICON.has(t)));

      if (tok !== "给" || hasFollowingVerb) {
        let cEnd = idx + 1;
        while (cEnd < end) {
          const curr = tokens[cEnd];
          if (cEnd > idx + 1 && (ADVERB_LEXICON.has(curr) || MODAL_AUXILIARIES.has(curr))) {
            if (curr === "一起") {
              cEnd++;
            }
            break;
          }
          if (cEnd > idx + 1 && (isLikelyVerbOrPredicate(curr) || PREDICATE_ADJECTIVES.has(curr))) {
            break;
          }
          cEnd++;
        }
        if (cEnd > idx + 1) {
          segments.push(
            makeSegment(
              tokens.slice(idx, cEnd).join(""),
              "adverbial",
              "Adv",
              "Adverbial (Adv)",
              `Prepositional / coverb phrase introduced by "${tok}" modifying the predicate.`
            )
          );
          idx = cEnd;
          continue;
        }
      }
    }

    // Adverbs (很, 非常, 不, 没, 没有, 已经, 正在, 都, 也, 只, 一起...)
    if (ADVERB_LEXICON.has(tok)) {
      // If 没有 is the main possessive/existential verb with a noun object or alone ("我没有钱", "没有"), leave for Verb step!
      if ((tok === "没有" || tok === "没") && (idx + 1 >= end || !isLikelyVerbOrPredicate(tokens[idx + 1]))) {
        break;
      }
      segments.push(
        makeSegment(tok, "adverbial", "Adv", "Adverbial (Adv)", "Modifies the degree, negation, or timing of the predicate.")
      );
      idx++;
      continue;
    }

    // Modal auxiliaries before another verb (想, 要, 会, 能, 可以, 应该, 必须...)
    if (MODAL_AUXILIARIES.has(tok) && idx + 1 < end && (isLikelyVerbOrPredicate(tokens[idx + 1]) || ADVERB_LEXICON.has(tokens[idx + 1]) || PLACE_PREPOSITIONS.has(tokens[idx + 1]) || COVERB_PREPOSITIONS.has(tokens[idx + 1]))) {
      segments.push(
        makeSegment(tok, "adverbial", "Adv", "Adverbial (Adv)", "Modal auxiliary expressing ability, intention, or necessity before the main verb.")
      );
      idx++;
      continue;
    }

    // Manner adverbial marked by 地 (e.g. 认真地写作业, 高高兴兴地回家)
    if (idx + 1 < end && tokens[idx + 1] === "地") {
      segments.push(
        makeSegment(
          tok + "地",
          "adverbial",
          "Adv",
          "Adverbial (Adv)",
          "Manner adverbial marked by 地 modifying how the action is performed."
        )
      );
      idx += 2;
      continue;
    }

    // Focus construction 是...的 ("他是昨天来的", "我是坐火车来的")
    if (
      tok === "是" &&
      trailingParticles.includes("的") &&
      idx + 1 < end &&
      tokens
        .slice(idx + 1, end)
        .some(
          (t) =>
            isTimeToken(t) ||
            PLACE_PREPOSITIONS.has(t) ||
            COVERB_PREPOSITIONS.has(t) ||
            isLikelyVerbOrPredicate(t)
        )
    ) {
      segments.push(
        makeSegment(
          "是",
          "adverbial",
          "Adv",
          "Adverbial (Adv)",
          "Focus marker 是 in a 是...的 emphasis sentence."
        )
      );
      idx++;
      continue;
    }

    break;
  }

  // 8. Predicate Core: Main Verb / Adjective Predicate (V), Aspect Particle (Part), Complement (C), Object (O)
  if (idx < end) {
    const verbTok = tokens[idx];
    const isAdjPred = PREDICATE_ADJECTIVES.has(verbTok) && !KNOWN_VERBS.has(verbTok);
    segments.push(
      makeSegment(
        verbTok,
        "verb",
        "V",
        "Action/Verb (V)",
        isAdjPred ? "Adjectival predicate describing a state or quality." : "Main predicate verb or action."
      )
    );
    idx++;

    // Immediate verbal aspect particle (了, 着, 过)
    if (idx < end && ASPECT_PARTICLES.has(tokens[idx])) {
      segments.push(
        makeSegment(
          tokens[idx],
          "particle",
          "Part",
          "Particle (Part)",
          "Aspect particle marking completion, continuation, or past experience."
        )
      );
      idx++;
    }

    // Complement check:
    // (a) Degree/Potential complement introduced by 得 ("跑得很快", "听得很清楚")
    if (idx < end && tokens[idx] === "得") {
      const compText = tokens.slice(idx, end).join("");
      segments.push(
        makeSegment(
          compText,
          "complement",
          "C",
          "Complement (C)",
          "Degree or potential complement introduced by 得 describing extent or capability."
        )
      );
      idx = end;
    } else if (idx < end && RESULTATIVE_COMPLEMENT_TOKENS.has(tokens[idx])) {
      // (b) Resultative / Directional complement ("写完", "看到", "整理起来")
      segments.push(
        makeSegment(
          tokens[idx],
          "complement",
          "C",
          "Complement (C)",
          "Resultative or directional complement specifying outcome or direction."
        )
      );
      idx++;
      // Optional post-complement aspect particle ("写完了作业")
      if (idx < end && ASPECT_PARTICLES.has(tokens[idx])) {
        segments.push(
          makeSegment(tokens[idx], "particle", "Part", "Particle (Part)", "Aspect particle after verbal complement.")
        );
        idx++;
      }
    }

    // (c) Duration or frequency complement after verb ("学了两年中文", "去过两次北京", "等了一会儿")
    if (idx < end && isDurationOrFrequencyComplement(tokens[idx])) {
      segments.push(
        makeSegment(
          tokens[idx],
          "complement",
          "C",
          "Complement (C)",
          "Duration or frequency complement specifying how long or how often."
        )
      );
      idx++;
    }

    // 9. Remaining Post-verbal Place / Object / Serial Verb Predicates
    if (idx < end) {
      // Post-verbal locative phrase: 住在上海, 放在桌子上, 坐在椅子上
      if (tokens[idx] === "在" && idx + 1 < end) {
        segments.push(
          makeSegment(
            tokens.slice(idx, end).join(""),
            "place",
            "P",
            "Place (P)",
            "Post-verbal locative phrase introduced by 在."
          )
        );
      } else {
        // Detect clean serial-verb split only when Object NP precedes an unambiguous final Verb (e.g. 去北京旅游)
        let splitSerialIdx = -1;
        for (let k = idx + 1; k < end; k++) {
          if (tokens[k - 1] !== "的" && isLikelyVerbOrPredicate(tokens[k]) && !PREDICATE_ADJECTIVES.has(tokens[k])) {
            // Ensure tokens before k look like a noun/place object rather than modifier of nominalized phrase
            if (tokens[end - 1] !== "的" && !tokens.slice(k + 1, end).includes("的")) {
              splitSerialIdx = k;
              break;
            }
          }
        }

        if (splitSerialIdx > idx) {
          const obj1Text = tokens.slice(idx, splitSerialIdx).join("");
          segments.push(
            makeSegment(obj1Text, "object", "O", "Object (O)", "Target or location of the first verb.")
          );
          // Recursively parse the serial second verb phrase
          segments.push(...parseClauseTokens(tokens.slice(splitSerialIdx, end)));
        } else {
          const objText = tokens.slice(idx, end).join("");
          segments.push(
            makeSegment(objText, "object", "O", "Object (O)", "Object, target, or entity receiving the action.")
          );
        }
      }
    }
  }

  // 10. Restore trailing temporal postpositions & modal particles in exact reading order
  for (const tPost of trailingTimeTokens) {
    segments.push(
      makeSegment(tPost, "time", "T", "Time (T)", "Temporal postposition marking clause timing.")
    );
  }
  for (const part of trailingParticles) {
    segments.push(
      makeSegment(part, "particle", "Part", "Particle (Part)", "Sentence-final modal or aspectual particle.")
    );
  }

  return segments;
}

// Instant client-side heuristic parser to provide an immediate <5ms accurate parse
export function generateInstantClientSyntaxAnalysis(
  sentenceText: string,
  pinyin?: string,
  englishTranslation?: string
): SentenceSyntaxAnalysis {
  const clean = (sentenceText || "").trim();
  if (!clean) {
    return {
      sentenceText: "",
      pinyin: pinyin || "",
      englishTranslation: englishTranslation || "",
      structurePattern: "S + V + O",
      summary: "No sentence content to analyze.",
      segments: [],
      constituents: {},
      grammarNotes: [],
      source: "heuristic",
      heuristicVersion: CURRENT_CLIENT_SYNTAX_VERSION,
    };
  }

  // Split into clauses while keeping punctuation awareness out of word segments
  const rawClauses = clean
    .split(/[，,;；：:]+/)
    .map((c) => c.trim())
    .filter(Boolean);

  const segments: SyntaxSegment[] = [];

  for (const rawClause of rawClauses) {
    const coreClause = rawClause
      .replace(/^[“"'（(「『\s]+/, "")
      .replace(/[。！？.!?”"'）)」』…\s]+$/, "")
      .trim();

    if (!coreClause) continue;

    const tokenized = segmentMandarinText(coreClause)
      .map((w) => w.char.trim())
      .filter((tok) => tok.length > 0 && !isPunctuationToken(tok));

    if (tokenized.length > 0) {
      segments.push(...parseClauseTokens(tokenized));
    }
  }

  if (segments.length === 0) {
    segments.push({
      text: clean,
      constituent: "other",
      roleCode: "Other",
      roleLabel: "Clause",
      explanation: "Mandarin sentence unit.",
    });
  }

  // Ensure all segments have Pinyin and English glosses
  segments.forEach(enrichSegmentPinyinAndEnglish);

  // Build standardized Constituent Sequence formula (S + T + P + Adv + V + C + O, deduplicating consecutive codes)
  const allowedFormulaCodes = new Set(["S", "T", "P", "Adv", "V", "C", "O"]);
  const formulaCodes: string[] = [];
  for (const seg of segments) {
    if (allowedFormulaCodes.has(seg.roleCode)) {
      if (formulaCodes[formulaCodes.length - 1] !== seg.roleCode) {
        formulaCodes.push(seg.roleCode);
      }
    }
  }
  const pattern = formulaCodes.length > 0 ? formulaCodes.join(" + ") : "S + V + O";

  // Populate summary constituent slots cleanly
  const firstByRole = (role: SyntaxSegment["constituent"]) => {
    const matches = segments.filter((s) => s.constituent === role);
    if (matches.length === 0) return undefined;
    return {
      text: matches.map((m) => m.text).join(" / "),
      explanation: matches[0].explanation,
    };
  };

  return {
    sentenceText: clean,
    pinyin: pinyin || "",
    englishTranslation: englishTranslation || "",
    structurePattern: pattern,
    summary: `Syntactic breakdown (${pattern}). Time, Place, and Adverbials precede the main predicate Verb, while Complements and Objects follow.`,
    segments,
    constituents: {
      subject: firstByRole("subject"),
      time: firstByRole("time"),
      place: firstByRole("place"),
      adverbial: firstByRole("adverbial"),
      verb: firstByRole("verb"),
      complement: firstByRole("complement"),
      object: firstByRole("object"),
      particle: firstByRole("particle"),
    },
    grammarNotes: [
      "Mandarin follows Topic-Comment / SVO order: Subject (S) + Time (T) + Place (P) + Adverbial (Adv) + Verb (V) + Complement (C) + Object (O).",
      "Degree adverbs (很/非常/太), coverb frames (把/被/跟/对/比), and locatives (在/从/到 + Place) sit before the predicate verb.",
    ],
    source: "heuristic",
    heuristicVersion: CURRENT_CLIENT_SYNTAX_VERSION,
  };
}

/**
 * Extracts the standardized Constituent Sequence formula:
 * ($S + T + P + V + O$, including Adverbials and Complements, excluding particles)
 */
export function extractConstituentSequence(analysis: SentenceSyntaxAnalysis): string {
  if (!analysis || !analysis.segments || analysis.segments.length === 0) {
    return "S + V + O";
  }

  const allowedRoles: Record<string, string> = {
    subject: "S",
    time: "T",
    place: "P",
    adverbial: "Adv",
    verb: "V",
    complement: "C",
    object: "O",
  };

  const allowedCodes = new Set(["S", "T", "P", "Adv", "V", "C", "O"]);
  const sequenceCodes: string[] = [];
  let lastCode: string | null = null;

  for (const seg of analysis.segments) {
    // Explicitly exclude particles ("particle", "Part") and "other"
    if (
      seg.constituent === "particle" ||
      seg.roleCode === "Part" ||
      seg.constituent === "other" ||
      seg.roleCode === "Other"
    ) {
      continue;
    }

    const cRole = seg.constituent ? seg.constituent.toLowerCase() : "";
    const code = allowedRoles[cRole] || (allowedCodes.has(seg.roleCode) ? seg.roleCode : null);

    if (code) {
      // Deduplicate consecutive identical constituent codes
      if (code !== lastCode) {
        sequenceCodes.push(code);
        lastCode = code;
      }
    }
  }

  if (sequenceCodes.length > 0) {
    return sequenceCodes.join(" + ");
  }

  // Fallback to structurePattern filtering out particles
  if (analysis.structurePattern) {
    const parts = analysis.structurePattern
      .split("+")
      .map((p) => p.trim())
      .filter((p) => allowedCodes.has(p) && p !== "Part" && p !== "Other");
    if (parts.length > 0) {
      return parts.join(" + ");
    }
  }

  return "S + V + O";
}

/**
 * Retrieves cached constituent sequence or immediately computes an instant client parse.
 */
export function getOrComputeSentenceConstituentSequence(
  sentenceText: string,
  pinyin?: string,
  englishTranslation?: string
): string {
  if (!sentenceText) return "";
  const cached = getCachedSyntaxAnalysis(sentenceText);
  if (cached) {
    return extractConstituentSequence(cached);
  }
  const instant = generateInstantClientSyntaxAnalysis(sentenceText, pinyin, englishTranslation);
  saveCachedSyntaxAnalysis(sentenceText, instant);
  return extractConstituentSequence(instant);
}

/**
 * Calculates a numerical structural complexity score for a sentence based on its syntactic constituents and pattern.
 * Higher score = greater structural complexity.
 */
export function computeSyntacticComplexityScore(
  pattern: string,
  wordCount: number = 0,
  charLength: number = 0
): number {
  if (!pattern) return charLength * 0.1;
  const parts = pattern.split("+").map((p) => p.trim()).filter(Boolean);

  // Base complexity: 100 points per active syntactic constituent
  let score = parts.length * 100;

  if (parts.includes("C")) score += 30;
  if (parts.includes("Adv")) score += 20;
  if (parts.includes("P")) score += 15;
  if (parts.includes("T")) score += 10;

  score += wordCount * 2;
  score += Math.min(charLength * 0.1, 10);

  return score;
}

// Prefetch and cache syntax for a sentence in background
export async function prefetchSyntaxAnalysis(
  sentenceText: string,
  pinyin?: string,
  englishTranslation?: string
): Promise<SentenceSyntaxAnalysis | null> {
  if (!sentenceText) return null;
  const clean = sentenceText.trim();
  const cached = getCachedSyntaxAnalysis(clean);
  if (cached && cached.source !== "heuristic") return cached;

  try {
    const res = await fetch("/api/gemini/analyze-syntax", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sentenceText: clean, pinyin, englishTranslation }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.success && data.data) {
        const aiData: SentenceSyntaxAnalysis = { ...data.data, source: "ai" };
        saveCachedSyntaxAnalysis(clean, aiData);
        return aiData;
      }
    }
  } catch {
    // Non-blocking background prefetch
  }
  return null;
}

// Delete cached syntax analysis for a sentence
export function deleteCachedSyntaxAnalysis(sentenceText: string): void {
  if (!sentenceText) return;
  const clean = sentenceText.trim();
  memoryCache.delete(clean);
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      localStorage.removeItem(`${LOCAL_STORAGE_KEY_PREFIX}${clean}`);
    }
  } catch (err) {
    console.warn("Error removing item from syntax cache:", err);
  }
}

// Batch clear syntax cache for multiple sentences (e.g. during lesson purge/refresh)
export function clearSyntaxCacheForSentences(sentenceTexts: string[]): void {
  if (!Array.isArray(sentenceTexts)) return;
  sentenceTexts.forEach((text) => deleteCachedSyntaxAnalysis(text));
}

export interface AssemblySlotRoleHint {
  code: string;
  shortLabel: string;
  fullLabel: string;
}

const ROLE_INFO_BY_KEY: Record<string, AssemblySlotRoleHint> = {
  subject: { code: "S", shortLabel: "Subject", fullLabel: "Subject (S)" },
  s: { code: "S", shortLabel: "Subject", fullLabel: "Subject (S)" },
  time: { code: "T", shortLabel: "Time", fullLabel: "Time (T)" },
  t: { code: "T", shortLabel: "Time", fullLabel: "Time (T)" },
  place: { code: "P", shortLabel: "Place", fullLabel: "Place (P)" },
  p: { code: "P", shortLabel: "Place", fullLabel: "Place (P)" },
  adverbial: { code: "Adv", shortLabel: "Adverb", fullLabel: "Adverbial (Adv)" },
  adv: { code: "Adv", shortLabel: "Adverb", fullLabel: "Adverbial (Adv)" },
  verb: { code: "V", shortLabel: "Verb", fullLabel: "Action/Verb (V)" },
  v: { code: "V", shortLabel: "Verb", fullLabel: "Action/Verb (V)" },
  complement: { code: "C", shortLabel: "Comp", fullLabel: "Complement (C)" },
  c: { code: "C", shortLabel: "Comp", fullLabel: "Complement (C)" },
  object: { code: "O", shortLabel: "Object", fullLabel: "Object (O)" },
  o: { code: "O", shortLabel: "Object", fullLabel: "Object (O)" },
  particle: { code: "Part", shortLabel: "Particle", fullLabel: "Particle (Part)" },
  part: { code: "Part", shortLabel: "Particle", fullLabel: "Particle (Part)" },
  other: { code: "Clause", shortLabel: "Phrase", fullLabel: "Phrase / Clause" },
};

const SLOT_PARTICLE_LEXICON = new Set([
  "了", "着", "过", "吗", "呢", "吧", "啊", "呀", "啦", "嘛", "哦", "的", "得", "地",
]);

function normalizeRoleHint(constituent?: string, roleCode?: string): AssemblySlotRoleHint {
  const cKey = (constituent || "").trim().toLowerCase();
  if (cKey && ROLE_INFO_BY_KEY[cKey]) {
    return ROLE_INFO_BY_KEY[cKey];
  }
  const rKey = (roleCode || "").trim().toLowerCase();
  if (rKey && ROLE_INFO_BY_KEY[rKey]) {
    return ROLE_INFO_BY_KEY[rKey];
  }
  return ROLE_INFO_BY_KEY.other;
}

function stripNonChineseChars(text: string): string {
  return (text || "").replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, "");
}

/**
 * Shared monotonic non-overlapping character-span aligner.
 * Maps ordered SyntaxSegments onto tokenized words cleanly so repeated single characters
 * (such as 的, 了, 在, 不) never falsely match unrelated phrases elsewhere in the sentence.
 */
export function alignSyntaxSegmentsToWordTokens(
  segments: SyntaxSegment[],
  wordTokens: { char: string }[]
): (SyntaxSegment | null)[] {
  if (!wordTokens || wordTokens.length === 0) return [];
  if (!segments || segments.length === 0) return new Array(wordTokens.length).fill(null);

  const tokenCleanChars = wordTokens.map((t) => stripNonChineseChars(t.char));
  const stream = tokenCleanChars.join("");
  if (!stream) return new Array(wordTokens.length).fill(null);

  const charToSegment: (SyntaxSegment | null)[] = new Array(stream.length).fill(null);

  let cursor = 0;
  for (const seg of segments) {
    const segClean = stripNonChineseChars(seg.text);
    if (!segClean) continue;

    let matchIdx = stream.indexOf(segClean, cursor);
    if (matchIdx === -1) {
      // Search forward from 0 ONLY in unclaimed spans
      let scanFrom = 0;
      while (scanFrom <= stream.length - segClean.length) {
        const candidate = stream.indexOf(segClean, scanFrom);
        if (candidate === -1) break;
        const alreadyClaimed = charToSegment
          .slice(candidate, candidate + segClean.length)
          .some((slot) => slot !== null);
        if (!alreadyClaimed) {
          matchIdx = candidate;
          break;
        }
        scanFrom = candidate + 1;
      }
    }

    if (matchIdx !== -1) {
      for (let i = matchIdx; i < matchIdx + segClean.length && i < charToSegment.length; i++) {
        if (charToSegment[i] === null) {
          charToSegment[i] = seg;
        }
      }
      if (matchIdx >= cursor) {
        cursor = matchIdx + segClean.length;
      }
    }
  }

  const aligned: (SyntaxSegment | null)[] = [];
  let charOffset = 0;

  for (let i = 0; i < wordTokens.length; i++) {
    const cleanTok = tokenCleanChars[i];
    const len = cleanTok.length;
    let resolved: SyntaxSegment | null = null;

    if (len > 0) {
      const counts = new Map<SyntaxSegment, number>();
      for (let k = charOffset; k < charOffset + len && k < charToSegment.length; k++) {
        const seg = charToSegment[k];
        if (seg) {
          counts.set(seg, (counts.get(seg) || 0) + 1);
        }
      }
      let bestCount = -1;
      counts.forEach((count, seg) => {
        if (count > bestCount) {
          bestCount = count;
          resolved = seg;
        }
      });
    }

    charOffset += len;
    aligned.push(resolved);
  }

  return aligned;
}

/**
 * Aligns syntactic constituent roles (S, T, P, Adv, V, C, O, Part) from cached
 * SentenceSyntaxAnalysis (or instant client heuristic fallback) onto Full Set word tokens.
 */
export function mapWordTokensToSyntaxRoles(
  sentenceText: string,
  wordTokens: { char: string }[],
  pinyin?: string,
  englishTranslation?: string
): AssemblySlotRoleHint[] {
  if (!wordTokens || wordTokens.length === 0) return [];

  let analysis = getCachedSyntaxAnalysis(sentenceText);
  if (!analysis) {
    analysis = generateInstantClientSyntaxAnalysis(sentenceText, pinyin, englishTranslation);
    saveCachedSyntaxAnalysis(sentenceText, analysis);
  }

  const alignedSegments = alignSyntaxSegmentsToWordTokens(analysis.segments || [], wordTokens);

  let seenVerbOrObject = false;
  return wordTokens.map((tok, idx) => {
    const text = tok.char.trim();
    const matchedSeg = alignedSegments[idx];
    const mapped = matchedSeg
      ? normalizeRoleHint(matchedSeg.constituent, matchedSeg.roleCode)
      : null;

    if (SLOT_PARTICLE_LEXICON.has(text)) {
      // Preserve attributive/possessive 的 inside S/O/P unless explicitly tagged Particle
      if (text === "的" && mapped && (mapped.code === "S" || mapped.code === "O" || mapped.code === "P" || mapped.code === "T")) {
        return ROLE_INFO_BY_KEY.particle;
      }
      if (!mapped || mapped.code !== "Adv" || text !== "地") {
        return ROLE_INFO_BY_KEY.particle;
      }
    }

    if (mapped) {
      if (mapped.code === "V" || mapped.code === "O" || mapped.code === "C") {
        seenVerbOrObject = true;
      }
      return mapped;
    }

    if (TIME_LEXICON.has(text) || isTimeToken(text)) {
      return ROLE_INFO_BY_KEY.time;
    }

    if (ADVERB_LEXICON.has(text)) {
      return ROLE_INFO_BY_KEY.adverbial;
    }

    if (PLACE_PREPOSITIONS.has(text)) {
      return ROLE_INFO_BY_KEY.place;
    }

    if (COVERB_PREPOSITIONS.has(text)) {
      return ROLE_INFO_BY_KEY.adverbial;
    }

    if (PRONOUN_OR_DEMONSTRATIVE_SUBJECTS.has(text)) {
      return seenVerbOrObject ? ROLE_INFO_BY_KEY.object : ROLE_INFO_BY_KEY.subject;
    }

    return seenVerbOrObject ? ROLE_INFO_BY_KEY.object : ROLE_INFO_BY_KEY.verb;
  });
}

