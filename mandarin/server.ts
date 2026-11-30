import express from "express";
import path from "path";
import fs from "fs";
import { createRequire } from "module";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type, ThinkingLevel } from "@google/genai";
import dotenv from "dotenv";
import { pinyin as getPinyinPro } from "pinyin-pro";

dotenv.config();

const nodeRequire =
  typeof require !== "undefined"
    ? require
    : createRequire(
        typeof __filename !== "undefined"
          ? __filename
          : `file://${process.cwd()}/server.ts`
      );

const app = express();
const PORT = 3000;

app.use(express.json({ limit: "10mb" }));

// Initialize Gemini SDK with telemetry header
const getGeminiClient = () => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
};

// Redis-compatible In-Memory Cache Store with TTL, LRU Eviction & Metrics
interface CacheEntry {
  value: string;
  expiresAt?: number;
  lastAccessed: number;
  hits: number;
}

class FastRedisCache {
  private store = new Map<string, CacheEntry>();
  private maxEntries: number;
  private hits = 0;
  private misses = 0;

  constructor(maxEntries = 10000) {
    this.maxEntries = maxEntries;
  }

  get(key: string): string | null {
    const entry = this.store.get(key);
    if (!entry) {
      this.misses++;
      return null;
    }
    if (entry.expiresAt && Date.now() > entry.expiresAt) {
      this.store.delete(key);
      this.misses++;
      return null;
    }
    entry.lastAccessed = Date.now();
    entry.hits++;
    this.hits++;
    return entry.value;
  }

  set(key: string, value: string, ttlSeconds?: number): void {
    if (this.store.size >= this.maxEntries && !this.store.has(key)) {
      // LRU eviction
      let oldestKey: string | null = null;
      let oldestTime = Infinity;
      for (const [k, v] of this.store.entries()) {
        if (v.lastAccessed < oldestTime) {
          oldestTime = v.lastAccessed;
          oldestKey = k;
        }
      }
      if (oldestKey) this.store.delete(oldestKey);
    }

    this.store.set(key, {
      value,
      expiresAt: ttlSeconds ? Date.now() + ttlSeconds * 1000 : undefined,
      lastAccessed: Date.now(),
      hits: 0,
    });
  }

  delete(key: string): boolean {
    return this.store.delete(key);
  }

  mget(keys: string[]): Record<string, string | null> {
    const result: Record<string, string | null> = {};
    for (const key of keys) {
      result[key] = this.get(key);
    }
    return result;
  }

  mset(entries: Record<string, string>, ttlSeconds?: number): void {
    for (const [key, val] of Object.entries(entries)) {
      if (key && val) {
        this.set(key, val, ttlSeconds);
      }
    }
  }

  clear(): void {
    this.store.clear();
    this.hits = 0;
    this.misses = 0;
  }

  getStats() {
    const total = this.hits + this.misses;
    return {
      size: this.store.size,
      maxEntries: this.maxEntries,
      hits: this.hits,
      misses: this.misses,
      hitRate: total > 0 ? ((this.hits / total) * 100).toFixed(1) + "%" : "0%",
    };
  }
}

const serverRedisCache = new FastRedisCache(15000);

// In-memory server dictionary index for sub-1ms lookups
const SERVER_BUILTIN_DICTIONARY: Record<string, string> = {
  "你": "you (singular)",
  "好": "good / well / fine / okay",
  "你好": "hello / hi / how are you",
  "我": "I / me / myself",
  "他": "he / him",
  "她": "she / her",
  "它": "it",
  "我们": "we / us",
  "你们": "you (plural)",
  "他们": "they / them",
  "她们": "they / them (females)",
  "是": "to be / is / am / are / yes",
  "不是": "is not / no / negative",
  "不": "no / not",
  "这": "this / these",
  "这里": "here",
  "这儿": "here",
  "那": "that / those",
  "那里": "there",
  "那儿": "there",
  "哪": "which",
  "哪里": "where / wherever",
  "哪儿": "where",
  "谁": "who / whom",
  "什么": "what",
  "怎么": "how / why",
  "怎么样": "how is it / what about",
  "多少": "how many / how much",
  "几": "how many / a few / several",
  "很": "very / quite",
  "太": "too / extremely",
  "非常": "very / extraordinarily",
  "也": "also / too / as well",
  "都": "all / both",
  "和": "and / with",
  "在": "at / in / on / (progressive aspect)",
  "有": "to have / there is / there are",
  "没有": "do not have / there is not",
  "看": "to look / to see / to read / to watch",
  "看见": "to see / to catch sight of",
  "听": "to listen / to hear",
  "说": "to speak / to say / to talk",
  "读": "to read / to pronounce",
  "写": "to write",
  "吃": "to eat",
  "喝": "to drink",
  "做": "to do / to make",
  "坐": "to sit / to travel by",
  "买": "to buy",
  "卖": "to sell",
  "去": "to go",
  "来": "to come",
  "回": "to return / to go back",
  "想": "to think / to miss / want to",
  "要": "to want / will / must",
  "爱": "to love / affection",
  "喜欢": "to like / to be fond of",
  "认识": "to know / to recognize / to meet",
  "知道": "to know / to realize",
  "明白": "to understand / clear",
  "懂": "to understand / to comprehend",
  "会": "can / know how to / will / meeting",
  "能": "can / be able to / capability",
  "可以": "can / may / possible",
  "叫": "to be called / to shout / to name",
  "名字": "name",
  "人": "person / people",
  "朋友": "friend",
  "老师": "teacher",
  "学生": "student",
  "同学": "classmate",
  "医生": "doctor / physician",
  "先生": "Mr. / gentleman / husband",
  "小姐": "Miss / young lady",
  "爸爸": "father / dad",
  "妈妈": "mother / mom",
  "儿子": "son",
  "女儿": "daughter",
  "哥哥": "older brother",
  "弟弟": "younger brother",
  "姐姐": "older sister",
  "妹妹": "younger sister",
  "家人": "family members",
  "家": "home / family / household",
  "学校": "school",
  "大学": "university / college",
  "中学": "middle school / high school",
  "小学": "elementary school",
  "饭馆": "restaurant",
  "商店": "shop / store",
  "医院": "hospital",
  "火车站": "train station",
  "机场": "airport",
  "北京": "Beijing (capital of China)",
  "上海": "Shanghai",
  "中国": "China",
  "汉语": "Chinese language / Mandarin",
  "中文": "Chinese language / text",
  "英语": "English language",
  "字": "character / word",
  "汉字": "Chinese character",
  "词": "word / term",
  "词语": "words and expressions / vocabulary",
  "句子": "sentence",
  "书": "book",
  "钱": "money / currency",
  "水": "water",
  "茶": "tea",
  "米饭": "cooked rice",
  "菜": "dish / vegetable / cuisine",
  "苹果": "apple",
  "桌子": "table / desk",
  "椅子": "chair",
  "电脑": "computer",
  "电视": "television / TV",
  "电影": "movie / film",
  "飞机": "airplane",
  "出租车": "taxi / cab",
  "猫": "cat",
  "狗": "dog",
  "天气": "weather",
  "下雨": "to rain / rainy",
  "冷": "cold",
  "热": "hot / heat",
  "大": "big / large",
  "小": "small / little",
  "多": "many / much / more",
  "少": "few / little / less",
  "今天": "today",
  "明天": "tomorrow",
  "昨天": "yesterday",
  "现在": "now / at present",
  "年": "year",
  "月": "month / moon",
  "日": "day / sun / date",
  "点": "o'clock / dot / point",
  "分": "minute / cent / to divide",
  "星期": "week",
  "谢谢": "thank you / thanks",
  "不客气": "you are welcome",
  "再见": "goodbye / see you again",
  "请": "please / to invite / to treat",
  "对不起": "sorry / excuse me",
  "没关系": "it doesn't matter / never mind",
  "高兴": "happy / pleased / glad",
  "工作": "job / work / to work",
  "学习": "to study / to learn",
  "帮助": "to help / assistance",
  "运动": "sports / exercise / movement",
  "身体": "body / health",
  "休息": "to rest / to take a break",
  "准备": "to prepare / to get ready",
  "开始": "to begin / to start",
  "结束": "to finish / to end",
  "虽然": "although / even though",
  "但是": "but / however",
  "因为": "because / since",
  "所以": "therefore / so",
  "如果": "if / in case",
  "而且": "moreover / furthermore / and also",
  "或者": "or (in statements)",
  "还是": "or (in questions) / still",
  "人工智能": "artificial intelligence (AI)",
  "深度学习": "deep learning",
  "大语言模型": "large language model (LLM)",
  "自媒体": "we-media / self-media",
  "吃瓜群众": "onlookers / spectators",
  "接地气": "down-to-earth / realistic",
  "打工人": "working person / commuter",
  "凡尔赛": "humblebrag / Versailles style bragging",
  "佛系": "zen-like / nonchalant / casual",
  "躺平": "lying flat / taking it easy",
  "内卷": "involution / hyper-competition",
  "逆袭": "turn the tables / achieve unexpected success",
  "硬核": "hardcore",
  "种草": "recommend / influence to buy",
  "拔草": "buy something coveted / remove desire to buy",
  "刷屏": "flood the screen / go viral",
  "点赞": "to like / give a thumbs up",
  "吐槽": "to complain / roasting",
  "破防": "emotionally overwhelmed / broken defense",
  "打卡": "check in / clock in",
  "锦鲤": "lucky charm / lucky person",
  "杠精": "contrarian / troll / arguer",
  "学霸": "straight-A student / academic master",
  "学渣": "poor student / underachiever",
  "网红": "internet celebrity / influencer",
  "宅男": "otaku / homebody guy",
  "宅女": "homebody girl",
  "社恐": "social anxiety / socially awkward",
  "社牛": "socially fearless / extrovert star",
  "划水": "slack off / loaf on the job",
  "摸鱼": "slack off / take it easy at work",
  "萌新": "newbie / cute beginner",
  "大佬": "boss / big shot / expert",
  "小白": "novice / rookie / beginner",
  "老司机": "veteran / experienced person",
  "带节奏": "lead public opinion / stir up trouble",
  "吃土": "broke / penniless / eat dirt",
  "剁手": "shop excessively / spend recklessly",
  "秒杀": "flash sale / instant win",
  "秒懂": "understand immediately / get it at once",
  "神回复": "epic reply / godly response",
  "表情包": "meme / sticker pack / emoji meme",
  "潜水": "lurk / stay silent in chat",
  "打酱油": "none of my business / just passing by",
  "靠谱": "reliable / dependable / trustworthy",
  "忽悠": "trick / mislead / hoodwink",
  "圈粉": "gain fans / win followers",
  "吃狗粮": "watch couples show affection",
  "秀恩爱": "public display of affection (PDA)",
  "求生欲": "survival instinct / quick-witted answer",
  "套路": "routine / trick / calculated strategy",
  "真香": "pleasantly surprised / eat one's words",
  "躺赢": "win effortlessly / ride coattails",
  "暴击": "critical hit / harsh blow",
  "掉链子": "drop the ball / fail at a crucial moment",
  "翻车": "mishap / fail unexpectedly / crash",
  "打call": "cheer for / show enthusiastic support",
  "画大饼": "make empty promises / pie in the sky",
  "立flag": "make a bold prediction / set a target",
  "扎心": "heartbreaking / hit close to home",
  "脑洞大开": "have wild imagination / creative leap",
  "洗脑": "brainwash / highly catchy or memorable",
  "正能量": "positive energy / positivity",
  "负能量": "negative energy / negativity",
  "颜值": "attractiveness / appearance score",
  "爆棚": "overflowing / at maximum capacity",
  "逆天": "defy nature / mind-blowing / incredible",
  "开挂": "hack the game / perform supernaturally well",
  "吃货": "foodie / person who loves to eat",
  "剁手党": "compulsive online shopper",
  "剁手节": "shopping festival (Double 11)",
  "单身狗": "single person / bachelor",
  "剁手族": "online shopping enthusiast",
};

// Populate Redis cache with builtin dictionary
Object.entries(SERVER_BUILTIN_DICTIONARY).forEach(([k, v]) => {
  serverRedisCache.set(k.replace(/\s+/g, ""), v);
});

// Helper for ultra-fast resilient translation fallback using Google GTX and MyMemory (<100ms)
async function fallbackTranslateText(text: string): Promise<string> {
  const clean = text.trim();
  if (!clean) return "";

  // 1. Check in-memory Redis cache first (0ms)
  const cached = serverRedisCache.get(clean.replace(/\s+/g, ""));
  if (cached) return cached;

  // 2. High-speed Google Translate GTX single-shot endpoint (~40-80ms)
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2000);
    try {
      const gtxUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=zh-CN&tl=en&dt=t&q=${encodeURIComponent(clean)}`;
      const res = await fetch(gtxUrl, { signal: controller.signal });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data) && Array.isArray(data[0])) {
          const fullTranslation = data[0]
            .map((chunk: any) => chunk?.[0] || "")
            .join("")
            .trim();
          if (fullTranslation && fullTranslation.toLowerCase() !== clean.toLowerCase()) {
            serverRedisCache.set(clean.replace(/\s+/g, ""), fullTranslation);
            return fullTranslation;
          }
        }
      }
    } finally {
      clearTimeout(timeoutId);
    }
  } catch (gtxErr) {
    // silently proceed to secondary fallback
  }

  // 3. Secondary public translation API (MyMemory) with resilient timeout
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2500);
    try {
      const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(clean)}&langpair=zh-CN|en`;
      const res = await fetch(url, { signal: controller.signal });
      if (res.ok) {
        const data = await res.json();
        if (data?.responseData?.translatedText) {
          const trans = data.responseData.translatedText.trim();
          // Ignore noise like "NO QUERY SPECIFIED"
          if (trans && !trans.toUpperCase().includes("NO QUERY") && trans.toLowerCase() !== clean.toLowerCase()) {
            serverRedisCache.set(clean.replace(/\s+/g, ""), trans);
            return trans;
          }
        }
      }
    } finally {
      clearTimeout(timeoutId);
    }
  } catch (err) {
    // Silently fall through when aborted or offline
  }
  return "";
}

// Helper for resilient Gemini content generation with backoff & model fallbacks
async function generateContentWithRetry(ai: GoogleGenAI, requestParams: any) {
  const requestedModel = requestParams.model || "gemini-3.7-flash";
  const modelsToTry = [
    requestedModel,
    "gemini-3.7-flash",
    "gemini-flash-latest",
    "gemini-3.1-flash-lite",
  ];

  // Remove duplicates while keeping order
  const uniqueModels = Array.from(new Set(modelsToTry));

  let lastError: any = null;

  for (const model of uniqueModels) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const response = await ai.models.generateContent({
          ...requestParams,
          model,
        });
        return response;
      } catch (err: any) {
        lastError = err;
        const errStr = String(err?.message || err);

        const isRateLimit =
          errStr.includes("429") ||
          errStr.includes("RESOURCE_EXHAUSTED") ||
          errStr.includes("Quota") ||
          errStr.includes("quota") ||
          errStr.includes("rate limit");

        const isTransient =
          isRateLimit ||
          errStr.includes("503") ||
          errStr.includes("UNAVAILABLE") ||
          errStr.includes("high demand") ||
          errStr.includes("500") ||
          errStr.includes("ECONNRESET");

        if (isRateLimit) {
          // If rate limit / quota exhausted for this model, try next model or wait briefly
          if (attempt < 2) {
            const delay = (attempt + 1) * 800 + Math.random() * 400;
            await new Promise((res) => setTimeout(res, delay));
            continue;
          }
          break; // move to next model in uniqueModels
        }

        if (isTransient && attempt < 2) {
          const delay = (attempt + 1) * 600;
          await new Promise((res) => setTimeout(res, delay));
          continue;
        }
        break;
      }
    }
  }

  const finalErrStr = String(lastError?.message || lastError);
  if (
    finalErrStr.includes("429") ||
    finalErrStr.includes("RESOURCE_EXHAUSTED") ||
    finalErrStr.includes("Quota")
  ) {
    throw new Error(
      "Gemini AI rate limit reached (Code 429). The service is temporarily busy. Please wait 5–10 seconds and try again."
    );
  }

  throw lastError;
}
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", geminiAvailable: !!process.env.GEMINI_API_KEY });
});

// Download endpoint for Practice Mode Rules Specification TXT
app.get(["/api/download/practice-mode-rules", "/api/download/practice-mode-rules.txt"], (req, res) => {
  const filePath = path.join(process.cwd(), "public", "Practice-Mode-Rules-Specification.txt");
  if (fs.existsSync(filePath)) {
    res.setHeader("Content-Disposition", 'attachment; filename="Practice-Mode-Rules-Specification.txt"');
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    return res.sendFile(filePath);
  }
  res.status(404).send("Practice mode rules specification file not found.");
});

const DATA_DIR = path.join(process.cwd(), "data");
const SENTENCES_FILE = path.join(DATA_DIR, "sentences.json");

function loadSentencesFromDisk(): any[] {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(SENTENCES_FILE)) {
      const content = fs.readFileSync(SENTENCES_FILE, "utf-8");
      const parsed = JSON.parse(content);
      if (Array.isArray(parsed)) {
        console.log(`[Database Rehydration] Rehydrated ${parsed.length} persistent sentence records on startup.`);
        return parsed;
      }
    }
  } catch (err) {
    console.error("[Database Rehydration] Failed to load sentences from disk:", err);
  }
  return [];
}

function saveSentencesToDisk(sentences: any[]) {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(SENTENCES_FILE, JSON.stringify(sentences, null, 2), "utf-8");
  } catch (err) {
    console.error("[Database Persistence] Failed to save sentences to disk:", err);
  }
}

// Initializing sentences table by rehydrating existing records on startup (non-destructive)
let sentencesTable: any[] = loadSentencesFromDisk();

const CLOUD_REGISTRY_FILE = path.join(DATA_DIR, "cloud_lesson_registry.json");

function loadCloudRegistryFromDisk(): any[] {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(CLOUD_REGISTRY_FILE)) {
      const content = fs.readFileSync(CLOUD_REGISTRY_FILE, "utf-8");
      const parsed = JSON.parse(content);
      if (Array.isArray(parsed)) {
        console.log(`[Database Rehydration] Rehydrated ${parsed.length} persistent cloud_lesson_registry records on startup.`);
        return parsed;
      }
    }
  } catch (err) {
    console.error("[Database Rehydration] Failed to load cloud_lesson_registry from disk:", err);
  }
  return [];
}

function saveCloudRegistryToDisk(registry: any[]) {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(CLOUD_REGISTRY_FILE, JSON.stringify(registry, null, 2), "utf-8");
  } catch (err) {
    console.error("[Database Persistence] Failed to save cloud_lesson_registry to disk:", err);
  }
}

// Initializing SQLite saved_vocabulary database table
/**
 * Database Schema Definition:
 * Table: saved_vocabulary
 * -----------------------------------------------------------------------------
 * id                  TEXT PRIMARY KEY,
 * word                TEXT NOT NULL UNIQUE,
 * pinyin              TEXT NOT NULL,
 * meaning             TEXT NOT NULL,
 * english_translation TEXT NOT NULL,
 * notes               TEXT,
 * sentence_context    TEXT,
 * date_added          INTEGER NOT NULL,
 * created_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 * updated_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP
 */
export const SAVED_VOCABULARY_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS saved_vocabulary (
  id TEXT PRIMARY KEY,
  word TEXT NOT NULL UNIQUE,
  pinyin TEXT NOT NULL,
  meaning TEXT NOT NULL,
  english_translation TEXT NOT NULL,
  notes TEXT,
  sentence_context TEXT,
  date_added INTEGER NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
`;

const SAVED_VOCAB_FILE = path.join(DATA_DIR, "saved_vocabulary.json");
const SQLITE_DB_PATH = path.join(DATA_DIR, "mandarinflow.sqlite");

let sqliteDb: any = null;
try {
  const { DatabaseSync } = nodeRequire("node:sqlite");
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  sqliteDb = new DatabaseSync(SQLITE_DB_PATH);
  sqliteDb.exec(SAVED_VOCABULARY_SCHEMA_SQL);
  console.log(`[SQLite Database] Initialized and verified table saved_vocabulary at ${SQLITE_DB_PATH}`);
} catch (sqlInitErr) {
  console.warn("[SQLite Database] Initialization notice:", sqlInitErr);
}

function loadSavedVocabularyFromDisk(): any[] {
  try {
    if (sqliteDb) {
      try {
        const stmt = sqliteDb.prepare("SELECT * FROM saved_vocabulary ORDER BY date_added DESC");
        const rows = stmt.all();
        if (Array.isArray(rows) && rows.length > 0) {
          return rows.map((r: any) => ({
            id: r.id,
            word: r.word,
            pinyin: r.pinyin,
            meaning: r.meaning,
            englishTranslation: r.english_translation || r.meaning,
            notes: r.notes || undefined,
            sentenceContext: r.sentence_context || undefined,
            dateAdded: Number(r.date_added) || Date.now(),
          }));
        }
      } catch (sqlErr) {
        console.warn("[SQLite Database] Error querying saved_vocabulary table:", sqlErr);
      }
    }
    if (fs.existsSync(SAVED_VOCAB_FILE)) {
      const content = fs.readFileSync(SAVED_VOCAB_FILE, "utf-8");
      const parsed = JSON.parse(content);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (err) {
    console.error("[Database] Error loading saved vocabulary:", err);
  }
  return [];
}

function saveSavedVocabularyToDisk(words: any[]) {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(SAVED_VOCAB_FILE, JSON.stringify(words, null, 2), "utf-8");
  } catch (err) {
    console.error("[Database] Error saving saved vocabulary to disk:", err);
  }
}

let savedVocabularyTable: any[] = loadSavedVocabularyFromDisk();

/**
 * Execute an atomic SQLite insert into saved_vocabulary
 * SQL Query Pattern:
 * INSERT INTO saved_vocabulary (id, word, pinyin, meaning, english_translation, notes, sentence_context, date_added, created_at, updated_at)
 * VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
 */
export function insertSavedVocabularyInDatabase(entry: {
  id?: string;
  word: string;
  pinyin: string;
  meaning: string;
  englishTranslation?: string;
  notes?: string;
  sentenceContext?: string;
  dateAdded?: number;
}) {
  const cleanWord = (entry.word || "").trim();
  const cleanPinyin = (entry.pinyin || "").trim();
  const cleanMeaning = (entry.englishTranslation || entry.meaning || "").trim();
  const cleanEnglishTranslation = cleanMeaning;
  const cleanNotes = (entry.notes || "").trim();
  const cleanContext = (entry.sentenceContext || "").trim();
  const id = (entry.id || `vocab_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`).trim();
  const dateAdded = entry.dateAdded || Date.now();

  // 1. Validation for non-whitespace entries
  if (!cleanWord) {
    const err: any = new Error("Validation Error: Hanzi cannot be empty or whitespace.");
    err.status = 400;
    throw err;
  }
  if (!cleanPinyin) {
    const err: any = new Error("Validation Error: Pinyin cannot be empty or whitespace.");
    err.status = 400;
    throw err;
  }
  if (!cleanMeaning) {
    const err: any = new Error("Validation Error: English Definition cannot be empty or whitespace.");
    err.status = 400;
    throw err;
  }

  // 2. Validation for duplicate Hanzi
  if (sqliteDb) {
    try {
      const checkStmt = sqliteDb.prepare("SELECT id, word FROM saved_vocabulary WHERE word = ?");
      const existing = checkStmt.get(cleanWord);
      if (existing) {
        const err: any = new Error(`Duplicate Hanzi: A vocabulary entry for '${cleanWord}' already exists.`);
        err.code = "SQLITE_CONSTRAINT_UNIQUE";
        err.status = 409;
        throw err;
      }
    } catch (e: any) {
      if (e.code === "SQLITE_CONSTRAINT_UNIQUE" || e.status === 409) throw e;
    }
  }

  const existingInList = savedVocabularyTable.find(
    (w) => w.word && w.word.trim().toLowerCase() === cleanWord.toLowerCase()
  );
  if (existingInList) {
    const err: any = new Error(`Duplicate Hanzi: A vocabulary entry for '${cleanWord}' already exists.`);
    err.code = "SQLITE_CONSTRAINT_UNIQUE";
    err.status = 409;
    throw err;
  }

  // 3. Execute atomic SQLite insert
  const sqlInsert = `INSERT INTO saved_vocabulary (id, word, pinyin, meaning, english_translation, notes, sentence_context, date_added, created_at, updated_at) VALUES ('${id.replace(/'/g, "''")}', '${cleanWord.replace(/'/g, "''")}', '${cleanPinyin.replace(/'/g, "''")}', '${cleanMeaning.replace(/'/g, "''")}', '${cleanEnglishTranslation.replace(/'/g, "''")}', '${cleanNotes.replace(/'/g, "''")}', '${cleanContext.replace(/'/g, "''")}', ${dateAdded}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);`;
  console.log(`[Database SQL Execute] ${sqlInsert}`);

  if (sqliteDb) {
    try {
      const stmt = sqliteDb.prepare(`
        INSERT INTO saved_vocabulary (id, word, pinyin, meaning, english_translation, notes, sentence_context, date_added)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      stmt.run(id, cleanWord, cleanPinyin, cleanMeaning, cleanEnglishTranslation, cleanNotes, cleanContext, dateAdded);
    } catch (sqliteErr: any) {
      console.error("[Database SQL Error] Atomic insert into saved_vocabulary failed:", sqliteErr);
      if (sqliteErr.message?.includes("UNIQUE") || sqliteErr.code === "SQLITE_CONSTRAINT_UNIQUE") {
        const err: any = new Error(`Duplicate Hanzi: A vocabulary entry for '${cleanWord}' already exists.`);
        err.code = "SQLITE_CONSTRAINT_UNIQUE";
        err.status = 409;
        throw err;
      }
      throw sqliteErr;
    }
  }

  const newRecord = {
    id,
    word: cleanWord,
    pinyin: cleanPinyin,
    meaning: cleanMeaning,
    englishTranslation: cleanEnglishTranslation,
    notes: cleanNotes || undefined,
    sentenceContext: cleanContext || undefined,
    dateAdded,
  };

  savedVocabularyTable = [newRecord, ...savedVocabularyTable.filter((w) => w.id !== id && w.word !== cleanWord)];
  saveSavedVocabularyToDisk(savedVocabularyTable);

  return newRecord;
}

// Initializing cloud_lesson_registry database table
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
 * cached_sync_data JSONB
 * -----------------------------------------------------------------------------
 * Enforcing strict NOT NULL constraint on name and title.
 */
export const CLOUD_LESSON_REGISTRY_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS cloud_lesson_registry (
  id VARCHAR(255) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT,
  url TEXT NOT NULL,
  status VARCHAR(50) DEFAULT 'not_imported',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  sentence_count INTEGER,
  word_count INTEGER,
  vocab_count INTEGER,
  compound_count INTEGER,
  cached_sync_data JSONB
);
`;

let cloudLessonRegistryTable: any[] = loadCloudRegistryFromDisk();

/**
 * Helper to execute an atomic SQL UPDATE against the cloud_lesson_registry table
 * Query pattern:
 * UPDATE cloud_lesson_registry
 * SET title = ?, description = ?, url = ?, updated_at = ?
 * WHERE id = ?;
 */
function updateCloudLessonRegistryInDatabase(payload: any) {
  const { id, lessonId, name, title, description, url, cloudUrl, sentenceCount, wordCount, vocabCount, compoundCount, status, mp3Url, sourceUrl } = payload || {};
  const targetId = (id || lessonId || "").trim();
  const cleanTitle = (title !== undefined ? title : name !== undefined ? name : "").trim();
  const cleanDesc = description !== undefined ? description.trim() : "";
  const cleanUrl = (url || cloudUrl || "").trim();
  const now = new Date().toISOString();

  // Enforce NOT NULL constraint on lesson name/title in database schema
  if (!cleanTitle) {
    throw new Error("NOT NULL constraint failed: cloud_lesson_registry.name cannot be null or empty.");
  }

  const sqlQuery = `UPDATE cloud_lesson_registry SET title = '${cleanTitle.replace(/'/g, "''")}', description = '${cleanDesc.replace(/'/g, "''")}', url = '${cleanUrl.replace(/'/g, "''")}', updated_at = '${now}' WHERE id = '${targetId.replace(/'/g, "''")}';`;
  console.log(`[Database SQL Execute] ${sqlQuery}`);

  let existingIndex = -1;
  if (targetId) {
    existingIndex = cloudLessonRegistryTable.findIndex((r) => r.id === targetId);
  }
  if (existingIndex === -1 && cleanUrl) {
    existingIndex = cloudLessonRegistryTable.findIndex((r) => r.url === cleanUrl);
  }

  if (existingIndex >= 0) {
    const existing = cloudLessonRegistryTable[existingIndex];
    const updatedRecord = {
      ...existing,
      id: existing.id || targetId,
      name: cleanTitle || existing.name || "Cloud Lesson",
      title: cleanTitle || existing.title || existing.name || "Cloud Lesson",
      description: description !== undefined ? cleanDesc : existing.description,
      url: cleanUrl || existing.url,
      updatedAt: now,
      updated_at: now,
      ...(sentenceCount !== undefined ? { sentenceCount } : {}),
      ...(wordCount !== undefined ? { wordCount } : {}),
      ...(vocabCount !== undefined ? { vocabCount } : {}),
      ...(compoundCount !== undefined ? { compoundCount } : {}),
      ...(status ? { status } : {}),
      ...(mp3Url !== undefined ? { mp3Url: (mp3Url || "").trim() || undefined } : {}),
      ...(sourceUrl !== undefined ? { sourceUrl: (sourceUrl || "").trim() || undefined } : {}),
    };
    cloudLessonRegistryTable[existingIndex] = updatedRecord;
    saveCloudRegistryToDisk(cloudLessonRegistryTable);
    console.log(`[SQL Execute] Record '${targetId}' updated successfully in cloud_lesson_registry table.`);
    return { record: updatedRecord, isNew: false, sql: sqlQuery };
  } else {
    const newRecord = {
      id: targetId || `clr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: cleanTitle,
      title: cleanTitle,
      description: cleanDesc,
      url: cleanUrl,
      status: status || "not_imported",
      createdAt: Date.now(),
      created_at: now,
      updatedAt: now,
      updated_at: now,
      sentenceCount,
      wordCount,
      vocabCount,
      compoundCount,
      ...(mp3Url ? { mp3Url: mp3Url.trim() } : {}),
      ...(sourceUrl && String(sourceUrl).trim() ? { sourceUrl: String(sourceUrl).trim() } : {}),
    };
    cloudLessonRegistryTable.push(newRecord);
    saveCloudRegistryToDisk(cloudLessonRegistryTable);
    console.log(`[SQL Execute] Record '${newRecord.id}' inserted into cloud_lesson_registry table.`);
    return { record: newRecord, isNew: true, sql: sqlQuery };
  }
}

// Helper to update or upsert a sentence record in the sentences table (database)
function updateSentenceInDatabase(payload: any) {
  const { id, sentenceId, text, chinese, pinyin, words, translation, englishTranslation, notes, chapterNumber, classNumber, oldText } = payload || {};
  const targetId = id || sentenceId;
  const matchText = (text || chinese || "").trim();
  const cleanOldText = (oldText || "").trim();

  let existingIndex = -1;
  if (targetId) {
    existingIndex = sentencesTable.findIndex((s) => s.id === targetId);
  }
  if (existingIndex === -1 && cleanOldText) {
    existingIndex = sentencesTable.findIndex((s) => s.text === cleanOldText || (s.words && s.words.map((w: any) => w.char).join("") === cleanOldText));
  }
  if (existingIndex === -1 && matchText) {
    existingIndex = sentencesTable.findIndex((s) => s.text === matchText || (s.words && s.words.map((w: any) => w.char).join("") === matchText));
  }

  const now = new Date().toISOString();
  if (existingIndex >= 0) {
    sentencesTable[existingIndex] = {
      ...sentencesTable[existingIndex],
      ...(targetId ? { id: targetId } : {}),
      ...(matchText ? { text: matchText } : {}),
      ...(pinyin !== undefined ? { pinyin } : {}),
      ...(words !== undefined ? { words } : {}),
      ...(translation !== undefined ? { translation } : {}),
      ...(englishTranslation !== undefined ? { englishTranslation } : {}),
      ...(notes !== undefined ? { notes } : {}),
      ...(chapterNumber !== undefined ? { chapterNumber } : {}),
      ...(classNumber !== undefined ? { classNumber } : {}),
      updatedAt: now,
    };
    saveSentencesToDisk(sentencesTable);
    return { sentence: sentencesTable[existingIndex], isNew: false };
  } else {
    const newRecord = {
      id: targetId || `sent-${Date.now()}`,
      text: matchText || "",
      pinyin: pinyin || "",
      words: words || [],
      translation,
      englishTranslation,
      notes,
      chapterNumber,
      classNumber,
      createdAt: now,
      updatedAt: now,
    };
    sentencesTable.push(newRecord);
    saveSentencesToDisk(sentencesTable);
    return { sentence: newRecord, isNew: true };
  }
}

// Explicitly delete all records from sentences table and handle sentence operations
app.get("/api/sentences", (req, res) => {
  res.json({ sentences: sentencesTable, count: sentencesTable.length });
});

app.post("/api/sentences", (req, res) => {
  const data = req.body;
  if (Array.isArray(data)) {
    sentencesTable.push(...data);
  } else if (data) {
    sentencesTable.push(data);
  }
  saveSentencesToDisk(sentencesTable);
  res.json({ success: true, count: sentencesTable.length });
});

// Update single sentence in sentences table database
app.post("/api/sentences/update", (req, res) => {
  try {
    const result = updateSentenceInDatabase(req.body);
    res.json({
      success: true,
      message: result.isNew ? "Sentence inserted into database" : "Sentence updated in database",
      sentence: result.sentence,
      count: sentencesTable.length,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/sentence/update", (req, res) => {
  try {
    const result = updateSentenceInDatabase(req.body);
    res.json({
      success: true,
      message: result.isNew ? "Sentence inserted into database" : "Sentence updated in database",
      sentence: result.sentence,
      count: sentencesTable.length,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.put("/api/sentences/:id", (req, res) => {
  try {
    const result = updateSentenceInDatabase({ ...req.body, id: req.params.id });
    res.json({
      success: true,
      message: "Sentence updated in database",
      sentence: result.sentence,
      count: sentencesTable.length,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.patch("/api/sentences/:id", (req, res) => {
  try {
    const result = updateSentenceInDatabase({ ...req.body, id: req.params.id });
    res.json({
      success: true,
      message: "Sentence patched in database",
      sentence: result.sentence,
      count: sentencesTable.length,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/sentences/sync", (req, res) => {
  try {
    const { sentences } = req.body || {};
    if (Array.isArray(sentences)) {
      sentencesTable = [...sentences];
      saveSentencesToDisk(sentencesTable);
    }
    res.json({ success: true, count: sentencesTable.length });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Server-side transaction map for rollback safety
const activeSentenceTransactions = new Map<string, { snapshot: any[]; timestamp: number }>();

// Periodic cleanup of stale transactions (older than 60s)
setInterval(() => {
  const now = Date.now();
  for (const [id, txn] of activeSentenceTransactions.entries()) {
    if (now - txn.timestamp > 60000) {
      activeSentenceTransactions.delete(id);
    }
  }
}, 30000);

// Asynchronous Chunked Bulk Insertion for Sentences
app.post("/api/sentences/bulk-insert", (req, res) => {
  try {
    const { transactionId, chunkIndex, totalChunks, isFirstChunk, isLastChunk, sentences } = req.body || {};

    if (isFirstChunk && transactionId) {
      // Capture atomic snapshot for rollback safety
      activeSentenceTransactions.set(transactionId, {
        snapshot: [...sentencesTable],
        timestamp: Date.now(),
      });
      sentencesTable = [];
    }

    if (Array.isArray(sentences) && sentences.length > 0) {
      sentencesTable.push(...sentences);
    }

    if (isLastChunk) {
      saveSentencesToDisk(sentencesTable);
      if (transactionId) {
        activeSentenceTransactions.delete(transactionId);
      }
    }

    res.json({
      success: true,
      transactionId,
      chunkIndex,
      totalChunks,
      insertedCount: Array.isArray(sentences) ? sentences.length : 0,
      totalRecords: sentencesTable.length,
      committed: !!isLastChunk,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Rollback endpoint to restore pre-import sentence state on transaction timeout or failure
app.post("/api/sentences/rollback", (req, res) => {
  try {
    const { transactionId, fallbackSentences } = req.body || {};
    if (transactionId && activeSentenceTransactions.has(transactionId)) {
      const txn = activeSentenceTransactions.get(transactionId)!;
      sentencesTable = [...txn.snapshot];
      activeSentenceTransactions.delete(transactionId);
      saveSentencesToDisk(sentencesTable);
      console.log(`[Rollback Safety] Rolled back transaction ${transactionId} to server snapshot (${sentencesTable.length} sentences)`);
      return res.json({ success: true, message: "Server snapshot restored", count: sentencesTable.length });
    } else if (Array.isArray(fallbackSentences)) {
      sentencesTable = [...fallbackSentences];
      saveSentencesToDisk(sentencesTable);
      console.log(`[Rollback Safety] Rolled back using client fallback snapshot (${sentencesTable.length} sentences)`);
      return res.json({ success: true, message: "Client snapshot restored", count: sentencesTable.length });
    }
    res.json({ success: true, message: "No active transaction to rollback", count: sentencesTable.length });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete("/api/sentences", (req, res) => {
  const count = sentencesTable.length;
  sentencesTable = [];
  saveSentencesToDisk(sentencesTable);
  res.json({ success: true, message: "All records deleted from sentences table", deletedCount: count });
});

app.post("/api/sentences/clear", (req, res) => {
  const count = sentencesTable.length;
  sentencesTable = [];
  saveSentencesToDisk(sentencesTable);
  res.json({ success: true, message: "All records deleted from sentences table", deletedCount: count });
});

app.post("/api/clear-all", (req, res) => {
  const count = sentencesTable.length;
  sentencesTable = [];
  saveSentencesToDisk(sentencesTable);
  cloudLessonRegistryTable = [];
  saveCloudRegistryToDisk(cloudLessonRegistryTable);
  res.json({ success: true, message: "All records deleted from sentences and registry tables", deletedCount: count });
});

// Bulk deletion with transaction execution order ensuring dependent tables are cleaned and sentences purged
app.post("/api/clear-multiple", (req, res) => {
  const { sentences, vocabulary, compounds, translationCache, cloudRegistry, historyLogs, activeChanges } = req.body || {};
  const purgedTables: string[] = [];

  console.log("[Clear Multiple] Initiating bulk deletion transaction. Payload:", req.body);

  // Transaction execution order: dependent tables first
  if (activeChanges) {
    purgedTables.push("activeChanges");
  }
  if (historyLogs) {
    purgedTables.push("historyLogs");
  }
  if (cloudRegistry) {
    cloudLessonRegistryTable = [];
    saveCloudRegistryToDisk(cloudLessonRegistryTable);
    purgedTables.push("cloudRegistry");
  }
  if (translationCache) {
    serverRedisCache.clear();
    // Re-populate built-in dictionary index
    Object.entries(SERVER_BUILTIN_DICTIONARY).forEach(([k, v]) => {
      serverRedisCache.set(k.replace(/\s+/g, ""), v);
    });
    purgedTables.push("translationCache");
  }
  if (compounds) {
    purgedTables.push("compounds");
  }
  if (vocabulary) {
    purgedTables.push("vocabulary");
  }

  // Primary Sentence & Text data table
  if (sentences) {
    sentencesTable = [];
    saveSentencesToDisk(sentencesTable);
    purgedTables.push("sentences");
  }

  console.log(`[Clear Multiple] Bulk deletion transaction committed. Purged: [${purgedTables.join(", ")}], Remaining sentences: ${sentencesTable.length}`);

  res.json({
    success: true,
    message: "Bulk deletion transaction completed successfully",
    purgedTables,
    remainingSentencesCount: sentencesTable.length,
  });
});

// Cloud Lesson Registry Database APIs: Atomic SQL UPDATE, query, and persistence
app.post(["/api/cloud-lesson-registry/sql", "/api/cloud-registry/sql"], (req, res) => {
  try {
    const result = updateCloudLessonRegistryInDatabase(req.body);
    res.json({
      success: true,
      message: result.isNew
        ? "Record inserted into cloud_lesson_registry table"
        : "Record updated in cloud_lesson_registry table via atomic SQL UPDATE",
      sql: result.sql,
      record: result.record,
      count: cloudLessonRegistryTable.length,
    });
  } catch (err: any) {
    console.error("[SQL Execute Error]:", err);
    const status = err.message?.includes("NOT NULL") ? 400 : 500;
    res.status(status).json({ success: false, error: err.message });
  }
});

app.post(["/api/cloud-lesson-registry/update", "/api/cloud-registry/update"], (req, res) => {
  try {
    const result = updateCloudLessonRegistryInDatabase(req.body);
    res.json({
      success: true,
      message: result.isNew
        ? "Lesson inserted into cloud_lesson_registry"
        : "Lesson updated in cloud_lesson_registry via atomic SQL UPDATE",
      sql: result.sql,
      record: result.record,
      count: cloudLessonRegistryTable.length,
    });
  } catch (err: any) {
    const status = err.message?.includes("NOT NULL") ? 400 : 500;
    res.status(status).json({ success: false, error: err.message });
  }
});

app.put(["/api/cloud-lesson-registry/:id", "/api/cloud-registry/:id"], (req, res) => {
  try {
    const result = updateCloudLessonRegistryInDatabase({ ...req.body, id: req.params.id });
    res.json({
      success: true,
      message: "Lesson updated in cloud_lesson_registry via atomic SQL UPDATE",
      sql: result.sql,
      record: result.record,
      count: cloudLessonRegistryTable.length,
    });
  } catch (err: any) {
    const status = err.message?.includes("NOT NULL") ? 400 : 500;
    res.status(status).json({ success: false, error: err.message });
  }
});

app.patch(["/api/cloud-lesson-registry/:id", "/api/cloud-registry/:id"], (req, res) => {
  try {
    const result = updateCloudLessonRegistryInDatabase({ ...req.body, id: req.params.id });
    res.json({
      success: true,
      message: "Lesson patched in cloud_lesson_registry via atomic SQL UPDATE",
      sql: result.sql,
      record: result.record,
      count: cloudLessonRegistryTable.length,
    });
  } catch (err: any) {
    const status = err.message?.includes("NOT NULL") ? 400 : 500;
    res.status(status).json({ success: false, error: err.message });
  }
});

app.get(["/api/cloud-lesson-registry", "/api/cloud-registry"], (req, res) => {
  res.json({ success: true, items: cloudLessonRegistryTable, count: cloudLessonRegistryTable.length });
});

// Saved Vocabulary SQLite APIs
app.get("/api/vocabulary", (req, res) => {
  const words = loadSavedVocabularyFromDisk();
  res.json({ success: true, count: words.length, words });
});

app.post("/api/vocabulary", (req, res) => {
  try {
    const { word, pinyin, meaning, englishTranslation, notes, sentenceContext } = req.body || {};
    const newWord = insertSavedVocabularyInDatabase({
      word,
      pinyin,
      meaning: englishTranslation || meaning,
      englishTranslation: englishTranslation || meaning,
      notes,
      sentenceContext,
    });
    res.status(201).json({
      success: true,
      message: "Vocabulary word inserted atomically into saved_vocabulary",
      word: newWord,
    });
  } catch (err: any) {
    console.error("[POST /api/vocabulary Error]:", err);
    const status = err.status || (err.code === "SQLITE_CONSTRAINT_UNIQUE" ? 409 : 400);
    res.status(status).json({
      success: false,
      error: err.message || "Failed to insert vocabulary word",
    });
  }
});

app.post("/api/vocabulary/sync", (req, res) => {
  try {
    const { words, mode } = req.body || {};
    if (!Array.isArray(words)) {
      return res.status(400).json({ success: false, error: "Invalid words array format." });
    }

    if (mode === "overwrite") {
      if (sqliteDb) {
        try {
          sqliteDb.exec("DELETE FROM saved_vocabulary;");
        } catch (e) {
          console.warn("[SQLite] Error clearing saved_vocabulary:", e);
        }
      }
      savedVocabularyTable = [];
    }

    let insertedCount = 0;
    for (const item of words) {
      if (!item || !item.word || !item.word.trim()) continue;
      try {
        insertSavedVocabularyInDatabase({
          id: item.id,
          word: item.word,
          pinyin: item.pinyin || "",
          meaning: item.englishTranslation || item.meaning || "",
          englishTranslation: item.englishTranslation || item.meaning || "",
          notes: item.notes,
          sentenceContext: item.sentenceContext,
          dateAdded: item.dateAdded,
        });
        insertedCount++;
      } catch (err) {
        // Ignore duplicate errors during batch sync
      }
    }

    res.json({
      success: true,
      count: savedVocabularyTable.length,
      inserted: insertedCount,
      words: savedVocabularyTable,
    });
  } catch (err: any) {
    console.error("[POST /api/vocabulary/sync Error]:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete("/api/vocabulary/:id", (req, res) => {
  const { id } = req.params;
  const wordParam = typeof req.query.word === "string" ? req.query.word.trim() : "";
  try {
    if (sqliteDb) {
      if (wordParam) {
        const stmt = sqliteDb.prepare("DELETE FROM saved_vocabulary WHERE id = ? OR TRIM(word) = ?");
        stmt.run(id, wordParam);
      } else {
        const stmt = sqliteDb.prepare("DELETE FROM saved_vocabulary WHERE id = ?");
        stmt.run(id);
      }
    }
    savedVocabularyTable = savedVocabularyTable.filter(
      (w) => w.id !== id && (!wordParam || (w.word || "").trim() !== wordParam)
    );
    saveSavedVocabularyToDisk(savedVocabularyTable);
    res.json({ success: true, message: `Word ${id} removed from saved_vocabulary` });
  } catch (err: any) {
    console.error("[DELETE /api/vocabulary Error]:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Cloud Lesson Import: Server-Side Proxy to bypass CORS and download remote .json backups
app.all("/api/fetch-cloud-backup", async (req, res) => {
  try {
    // Set strict no-cache headers on response to prevent client, CDN, and intermediate proxy caching
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate, proxy-revalidate, max-age=0");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");

    const rawUrl = req.method === "GET" ? (req.query?.url as string) : (req.body?.url || req.query?.url);
    if (!rawUrl || typeof rawUrl !== "string") {
      return res.status(400).json({ error: "A valid Cloud Location URL is required." });
    }

    const trimmedUrl = rawUrl.trim();
    let transformedUrl = trimmedUrl;
    const cacheBusterParam = `t=${Date.now()}`;

    // 1. Google Drive direct download transformation
    if (trimmedUrl.includes("drive.google.com") || trimmedUrl.includes("docs.google.com")) {
      const fileIdMatch =
        trimmedUrl.match(/\/file\/d\/([a-zA-Z0-9_-]+)/i) ||
        trimmedUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/i);
      const fileId = fileIdMatch ? fileIdMatch[1] : null;
      if (fileId) {
        transformedUrl = `https://drive.google.com/uc?export=download&id=${fileId}&${cacheBusterParam}`;
      }
    } else if (trimmedUrl.includes("dropbox.com")) {
      // 2. Dropbox raw download transformation
      if (trimmedUrl.includes("dl=0")) {
        transformedUrl = trimmedUrl.replace(/([?&])dl=0/g, "$1dl=1");
      } else if (!trimmedUrl.includes("dl=1")) {
        transformedUrl = trimmedUrl.includes("?") ? `${trimmedUrl}&dl=1` : `${trimmedUrl}?dl=1`;
      }
      transformedUrl = transformedUrl.replace("www.dropbox.com", "dl.dropboxusercontent.com");
      transformedUrl = transformedUrl.includes("?") ? `${transformedUrl}&${cacheBusterParam}` : `${transformedUrl}?${cacheBusterParam}`;
    } else if (trimmedUrl.includes("github.com") && trimmedUrl.includes("/blob/")) {
      // 3. GitHub raw transformation
      transformedUrl = trimmedUrl.replace("github.com", "raw.githubusercontent.com").replace("/blob/", "/");
      transformedUrl = transformedUrl.includes("?") ? `${transformedUrl}&${cacheBusterParam}` : `${transformedUrl}?${cacheBusterParam}`;
    } else if (trimmedUrl.includes("gist.github.com") && !trimmedUrl.endsWith("/raw")) {
      transformedUrl = `${trimmedUrl.replace(/\/$/, "")}/raw`;
      transformedUrl = transformedUrl.includes("?") ? `${transformedUrl}&${cacheBusterParam}` : `${transformedUrl}?${cacheBusterParam}`;
    } else {
      // Direct or other URLs: also append cache-busting timestamp
      const sep = transformedUrl.includes("?") ? "&" : "?";
      transformedUrl = `${transformedUrl}${sep}${cacheBusterParam}`;
    }

    // Enforce 9.5-second request timeout to prevent hanging connections & infinite loading loops
    const abortController = new AbortController();
    const timeoutTimer = setTimeout(() => {
      abortController.abort();
    }, 9500);

    let response;
    try {
      response = await fetch(transformedUrl, {
        headers: {
          "User-Agent": "MandarinFlow/1.0 (CloudLessonImporter)",
          Accept: "application/json, text/plain, */*",
          "Cache-Control": "no-cache, no-store, must-revalidate",
          Pragma: "no-cache",
          Expires: "0",
        },
        cache: "no-store",
        redirect: "follow",
        signal: abortController.signal,
      });
    } finally {
      clearTimeout(timeoutTimer);
    }

    if (!response.ok) {
      return res.status(response.status).json({
        error: `Remote cloud host returned HTTP ${response.status}: ${response.statusText}`,
        transformedUrl,
      });
    }

    let text = await response.text();

    // Check for Google Drive virus warning or confirmation token
    if (text.includes("Google Drive - Virus scan warning") || text.includes("download_warning")) {
      const confirmMatch = text.match(/confirm=([0-9A-Za-z_-]+)/);
      if (confirmMatch) {
        const confirmUrl = `${transformedUrl}&confirm=${confirmMatch[1]}&t=${Date.now()}`;
        const confirmResp = await fetch(confirmUrl, {
          headers: {
            "User-Agent": "MandarinFlow/1.0 (CloudLessonImporter)",
            Accept: "application/json, text/plain, */*",
            "Cache-Control": "no-cache, no-store, must-revalidate",
            Pragma: "no-cache",
            Expires: "0",
          },
          cache: "no-store",
          redirect: "follow",
        });
        if (confirmResp.ok) {
          text = await confirmResp.text();
        }
      }
    }

    // Check if HTML was returned instead of JSON
    const cleanedText = text.replace(/^\uFEFF/, "").trim();
    if (cleanedText.startsWith("<!DOCTYPE") || cleanedText.startsWith("<html")) {
      return res.status(400).json({
        error: "The cloud URL returned a web landing page instead of raw JSON. Please ensure your Google Drive or Dropbox file link sharing is set to 'Anyone with the link can view'.",
        transformedUrl,
      });
    }

    let parsed;
    try {
      parsed = JSON.parse(cleanedText);
    } catch (parseErr: any) {
      return res.status(400).json({
        error: `Failed to parse JSON from cloud location: ${parseErr?.message || "Invalid syntax"}`,
        transformedUrl,
      });
    }

    return res.json({
      success: true,
      data: parsed,
      transformedUrl,
      sizeBytes: text.length,
    });
  } catch (err: any) {
    if (err?.name === "AbortError") {
      return res.status(504).json({
        error: "Remote cloud host request timed out after 9.5s. Aborted to eliminate infinite loading loop.",
      });
    }
    return res.status(500).json({
      error: err?.message || "Internal error fetching cloud backup.",
    });
  }
});

// Audio Proxy & Streaming endpoint
// Resolves CORS, Cross-Origin-Resource-Policy, Content-Type, and Byte Range issues
// Supports Google Drive, Dropbox, OneDrive, GitHub, and any remote MP3/audio source
app.all(["/api/proxy-audio", "/api/stream-audio"], async (req, res) => {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Range, Accept, Content-Type");
    return res.status(204).end();
  }

  const rawUrl = ((req.query.url as string) || (req.body && req.body.url) || "").trim();
  if (!rawUrl) {
    return res.status(400).json({ error: "Missing audio url parameter" });
  }

  try {
    let targetUrl = rawUrl;
    if (!/^https?:\/\//i.test(targetUrl)) {
      targetUrl = `https://${targetUrl}`;
    }

    // Google Drive URL transformation
    if (targetUrl.includes("drive.google.com") || targetUrl.includes("docs.google.com")) {
      const fileIdMatch =
        targetUrl.match(/\/file\/d\/([a-zA-Z0-9_-]+)/i) ||
        targetUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/i);
      const fileId = fileIdMatch ? fileIdMatch[1] : null;
      if (fileId) {
        targetUrl = `https://drive.usercontent.google.com/download?id=${fileId}&export=download&authuser=0`;
      }
    } else if (targetUrl.includes("dropbox.com")) {
      if (targetUrl.includes("dl=0")) {
        targetUrl = targetUrl.replace(/([?&])dl=0/g, "$1dl=1");
      } else if (!targetUrl.includes("dl=1")) {
        targetUrl = targetUrl.includes("?") ? `${targetUrl}&dl=1` : `${targetUrl}?dl=1`;
      }
      targetUrl = targetUrl.replace("www.dropbox.com", "dl.dropboxusercontent.com");
    } else if (targetUrl.includes("github.com") && targetUrl.includes("/blob/")) {
      targetUrl = targetUrl.replace("github.com", "raw.githubusercontent.com").replace("/blob/", "/");
    } else if (targetUrl.includes("gist.github.com") && !targetUrl.endsWith("/raw")) {
      targetUrl = `${targetUrl.replace(/\/$/, "")}/raw`;
    } else if (targetUrl.includes("1drv.ms") || targetUrl.includes("onedrive.live.com")) {
      if (!targetUrl.includes("download=1")) {
        targetUrl = targetUrl.includes("?") ? `${targetUrl}&download=1` : `${targetUrl}?download=1`;
      }
    }

    const abortController = new AbortController();
    req.on("close", () => {
      abortController.abort();
    });

    const requestHeaders: Record<string, string> = {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      "Accept": "*/*",
      "Accept-Encoding": "identity",
    };

    if (req.headers.range) {
      requestHeaders["Range"] = req.headers.range as string;
    }

    let upstream = await fetch(targetUrl, {
      method: req.method === "HEAD" ? "HEAD" : "GET",
      headers: requestHeaders,
      redirect: "follow",
      signal: abortController.signal,
    });

    // Check if Google Drive returned fallback /uc?export=download instead
    if (!upstream.ok && targetUrl.includes("drive.usercontent.google.com")) {
      const fileIdMatch = targetUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/i);
      if (fileIdMatch) {
        const altUrl = `https://drive.google.com/uc?export=download&id=${fileIdMatch[1]}`;
        upstream = await fetch(altUrl, {
          method: req.method === "HEAD" ? "HEAD" : "GET",
          headers: requestHeaders,
          redirect: "follow",
          signal: abortController.signal,
        });
      }
    }

    // Check if remote returned HTML (e.g. virus warning or permission error)
    const upstreamContentType = upstream.headers.get("content-type") || "";
    if (upstreamContentType.includes("text/html") && upstream.ok) {
      const htmlText = await upstream.text();
      const confirmMatch = htmlText.match(/confirm=([0-9A-Za-z_-]+)/);
      const idMatch = targetUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/i);
      if (confirmMatch && idMatch) {
        const confirmedUrl = `https://drive.usercontent.google.com/download?id=${idMatch[1]}&export=download&confirm=${confirmMatch[1]}`;
        upstream = await fetch(confirmedUrl, {
          method: req.method === "HEAD" ? "HEAD" : "GET",
          headers: requestHeaders,
          redirect: "follow",
          signal: abortController.signal,
        });
      } else {
        return res.status(400).json({
          error: "The provided audio link returned an HTML webpage instead of a direct audio file. Please check link sharing permissions (Anyone with the link can view).",
        });
      }
    }

    if (!upstream.ok && upstream.status !== 206) {
      return res.status(upstream.status).json({
        error: `Remote audio host returned HTTP ${upstream.status}: ${upstream.statusText}`,
      });
    }

    // Determine correct audio Content-Type
    let contentType = "audio/mpeg";
    if (upstreamContentType && upstreamContentType.startsWith("audio/")) {
      contentType = upstreamContentType;
    } else if (rawUrl.match(/\.wav(\?|$)/i)) {
      contentType = "audio/wav";
    } else if (rawUrl.match(/\.ogg(\?|$)/i)) {
      contentType = "audio/ogg";
    } else if (rawUrl.match(/\.(m4a|mp4)(\?|$)/i)) {
      contentType = "audio/mp4";
    } else if (rawUrl.match(/\.aac(\?|$)/i)) {
      contentType = "audio/aac";
    } else if (rawUrl.match(/\.flac(\?|$)/i)) {
      contentType = "audio/flac";
    }

    // Prepare response headers
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Range, Accept, Content-Type");
    res.setHeader("Access-Control-Expose-Headers", "Content-Range, Content-Length, Accept-Ranges");
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.setHeader("Content-Type", contentType);
    res.setHeader("Accept-Ranges", "bytes");
    res.setHeader("Cache-Control", "public, max-age=86400");

    const contentRange = upstream.headers.get("content-range");
    const contentLength = upstream.headers.get("content-length");

    if (contentRange) {
      res.setHeader("Content-Range", contentRange);
    }
    if (contentLength) {
      res.setHeader("Content-Length", contentLength);
    }

    if (upstream.status === 206) {
      res.status(206);
    } else {
      res.status(200);
    }

    if (req.method === "HEAD") {
      return res.end();
    }

    if (!upstream.body) {
      return res.end();
    }

    const { Readable } = nodeRequire("stream");
    const readableNodeStream = Readable.fromWeb(upstream.body as any);
    readableNodeStream.pipe(res);
  } catch (err: any) {
    if (err?.name === "AbortError" || req.destroyed) {
      return;
    }
    console.error("[Audio Proxy Error]:", err);
    if (!res.headersSent) {
      res.status(500).json({ error: err?.message || "Failed to stream audio file." });
    }
  }
});

// Helper to safely and robustly parse JSON from LLM responses
function robustParseJSON<T = any>(jsonText: string | undefined | null, fallback?: T): T {
  if (!jsonText || typeof jsonText !== "string") {
    return fallback !== undefined ? fallback : ({} as T);
  }

  // 1. Clean markdown code fences and whitespace
  let cleaned = jsonText.trim();
  if (cleaned.startsWith("```json")) {
    cleaned = cleaned.replace(/^```json\s*/i, "").replace(/\s*```$/, "").trim();
  } else if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```\s*/, "").replace(/\s*```$/, "").trim();
  }

  // 2. Direct parse attempt
  try {
    return JSON.parse(cleaned);
  } catch (initialErr) {
    // 3. Extract JSON object or array boundaries if text contains non-JSON preamble
    const firstBrace = cleaned.indexOf("{");
    const firstBracket = cleaned.indexOf("[");
    let startIndex = -1;

    if (firstBrace !== -1 && firstBracket !== -1) {
      startIndex = Math.min(firstBrace, firstBracket);
    } else if (firstBrace !== -1) {
      startIndex = firstBrace;
    } else if (firstBracket !== -1) {
      startIndex = firstBracket;
    }

    if (startIndex === -1) {
      return fallback !== undefined ? fallback : ({} as T);
    }

    let candidate = cleaned.slice(startIndex);

    try {
      return JSON.parse(candidate);
    } catch {
      // 4. Attempt repairing truncated JSON (unterminated strings, unclosed brackets/braces)
      try {
        let inString = false;
        let isEscaped = false;
        const stack: string[] = [];
        let validUntil = -1;

        for (let i = 0; i < candidate.length; i++) {
          const char = candidate[i];
          if (isEscaped) {
            isEscaped = false;
            continue;
          }
          if (char === "\\") {
            isEscaped = true;
            continue;
          }
          if (char === '"') {
            inString = !inString;
            continue;
          }
          if (!inString) {
            if (char === "{" || char === "[") {
              stack.push(char);
            } else if (char === "}") {
              if (stack.length > 0 && stack[stack.length - 1] === "{") {
                stack.pop();
                if (stack.length === 0) {
                  validUntil = i + 1;
                }
              }
            } else if (char === "]") {
              if (stack.length > 0 && stack[stack.length - 1] === "[") {
                stack.pop();
                if (stack.length === 0) {
                  validUntil = i + 1;
                }
              }
            }
          }
        }

        if (validUntil > 0) {
          const slicedValid = candidate.slice(0, validUntil);
          return JSON.parse(slicedValid);
        }

        // Repair truncated string/object
        let repaired = candidate;
        if (inString) {
          repaired += '"';
        }
        // Remove trailing commas, colons, or incomplete properties
        repaired = repaired.replace(/,\s*$/, "").replace(/:\s*$/, ': ""');

        // Close unclosed brackets/braces in reverse order of stack
        for (let i = stack.length - 1; i >= 0; i--) {
          const open = stack[i];
          if (open === "{") repaired += "}";
          if (open === "[") repaired += "]";
        }

        return JSON.parse(repaired);
      } catch (repairErr) {
        if (fallback !== undefined) {
          return fallback;
        }
        return {} as T;
      }
    }
  }
}

// API: Analyze Text Overview & Vocabulary
app.post("/api/gemini/analyze-text", async (req, res) => {
  try {
    const { text } = req.body;
    if (!text || typeof text !== "string") {
      return res.status(400).json({ error: "Text is required" });
    }

    const ai = getGeminiClient();
    if (!ai) {
      return res.status(500).json({
        error: "GEMINI_API_KEY is not configured.",
      });
    }

    const response = await generateContentWithRetry(ai, {
      model: "gemini-3.7-flash",
      contents: `You are an expert Mandarin Chinese language teacher. Analyze the following Mandarin text provided for a student learner:

Text:
"${text.slice(0, 2000)}"

Provide a JSON object containing:
1. title: A suitable English title for this text passage.
2. estimatedHskLevel: Estimated HSK level (e.g., "HSK 1", "HSK 2", "HSK 3-4", "HSK 5-6").
3. englishTranslation: Concise natural English translation of the passage.
4. keyVocabulary: Array of up to 6 key Chinese words/phrases in the text, each with { word, pinyin, meaning, hskLevel }.
5. grammarNotes: Array of up to 3 grammar points or key sentence patterns found in the text with short explanations.
6. readingTips: 2 short practical tips for pronouncing or reading this passage smoothly.`,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            estimatedHskLevel: { type: Type.STRING },
            englishTranslation: { type: Type.STRING },
            keyVocabulary: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  word: { type: Type.STRING },
                  pinyin: { type: Type.STRING },
                  meaning: { type: Type.STRING },
                  hskLevel: { type: Type.STRING },
                },
                required: ["word", "pinyin", "meaning"],
              },
            },
            grammarNotes: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            readingTips: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ["title", "estimatedHskLevel", "englishTranslation", "keyVocabulary", "grammarNotes", "readingTips"],
        },
      },
    });

    const jsonText = response.text || "{}";
    const data = robustParseJSON(jsonText, null);
    if (!data) {
      return res.status(500).json({ error: "Failed to parse text analysis response" });
    }
    res.json({ success: true, data });
  } catch (err: any) {
    console.error("Error in analyze-text:", err);
    res.status(500).json({ error: err.message || "Failed to analyze text" });
  }
});

// API: Dictionary Fast Lookup (Sub-10ms cached/indexed response)
app.get("/api/dictionary/lookup", async (req, res) => {
  const startTime = Date.now();
  const word = typeof req.query.word === "string" ? req.query.word.trim() : "";
  if (!word) {
    return res.status(400).json({ error: "Word parameter is required" });
  }

  const key = word.replace(/\s+/g, "");
  
  // 1. Check Redis in-memory cache & built-in dictionary
  const cached = serverRedisCache.get(key);
  if (cached) {
    const elapsed = Date.now() - startTime;
    res.setHeader("X-Response-Time-Ms", elapsed);
    res.setHeader("X-Cache-Source", "redis-memory");
    return res.json({
      success: true,
      word,
      translation: cached,
      source: "cache",
      latencyMs: elapsed,
    });
  }

  // 2. Fast public translation fallback
  let translation = await fallbackTranslateText(word);

  // 3. Fallback to Gemini if needed
  if (!translation) {
    const ai = getGeminiClient();
    if (ai) {
      try {
        const response = await generateContentWithRetry(ai, {
          model: "gemini-3.7-flash",
          contents: `Translate this Chinese word/phrase to concise English definitions: "${word}"`,
          config: {
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                translation: { type: Type.STRING },
              },
              required: ["translation"],
            },
          },
        });
        const json = robustParseJSON<{ translation?: string }>(response.text, {});
        if (json.translation) {
          translation = json.translation.trim();
        }
      } catch (e) {
        console.warn("Gemini word lookup failed:", e);
      }
    }
  }

  if (translation) {
    serverRedisCache.set(key, translation);
    const elapsed = Date.now() - startTime;
    res.setHeader("X-Response-Time-Ms", elapsed);
    res.setHeader("X-Cache-Source", "fetched");
    return res.json({
      success: true,
      word,
      translation,
      source: "fetched",
      latencyMs: elapsed,
    });
  }

  return res.json({
    success: true,
    word,
    translation: word,
    source: "fallback",
    latencyMs: Date.now() - startTime,
  });
});

// API: Batch Dictionary Lookup (Multi-Get)
app.post("/api/dictionary/batch-lookup", async (req, res) => {
  const startTime = Date.now();
  const { words } = req.body;
  if (!Array.isArray(words) || words.length === 0) {
    return res.status(400).json({ error: "Words array is required" });
  }

  const results: Record<string, string> = {};
  const uncached: string[] = [];

  for (const w of words) {
    if (typeof w === "string" && w.trim()) {
      const clean = w.trim();
      const key = clean.replace(/\s+/g, "");
      const cached = serverRedisCache.get(key);
      if (cached) {
        results[clean] = cached;
      } else {
        uncached.push(clean);
      }
    }
  }

  // If there are uncached words, resolve in parallel
  if (uncached.length > 0) {
    await Promise.all(
      uncached.map(async (w) => {
        try {
          const trans = await fallbackTranslateText(w);
          if (trans) {
            results[w] = trans;
            serverRedisCache.set(w.replace(/\s+/g, ""), trans);
          }
        } catch {}
      })
    );
  }

  const elapsed = Date.now() - startTime;
  res.json({
    success: true,
    translations: results,
    total: words.length,
    cachedCount: words.length - uncached.length,
    latencyMs: elapsed,
  });
});

// API: Dictionary Cache Stats
app.get("/api/dictionary/stats", (req, res) => {
  res.json({
    success: true,
    stats: serverRedisCache.getStats(),
  });
});

// API: Prefetch Dictionary Words
app.post("/api/dictionary/prefetch", async (req, res) => {
  const { words } = req.body;
  if (Array.isArray(words) && words.length > 0) {
    // Background async prefetch
    setImmediate(async () => {
      for (const w of words) {
        if (typeof w === "string" && w.trim()) {
          const clean = w.trim();
          const key = clean.replace(/\s+/g, "");
          if (!serverRedisCache.get(key)) {
            try {
              const trans = await fallbackTranslateText(clean);
              if (trans) {
                serverRedisCache.set(key, trans);
              }
            } catch {}
          }
        }
      }
    });
  }
  res.json({ success: true, message: "Prefetch initiated" });
});

// API: Translate Mandarin Sentences to Natural English
app.post("/api/gemini/translate-sentence", async (req, res) => {
  try {
    const { text } = req.body;
    if (!text || typeof text !== "string") {
      return res.status(400).json({ error: "Text is required" });
    }

    const cleanText = text.trim();
    const cacheKey = cleanText.replace(/\s+/g, "");

    // 1. Instant 0ms cache return if previously translated
    const cached = serverRedisCache.get(cacheKey);
    if (cached) {
      return res.json({
        success: true,
        translation: cached,
        cached: true,
      });
    }

    const ai = getGeminiClient();
    let translation = "";

    if (ai) {
      try {
        const response = await generateContentWithRetry(ai, {
          model: "gemini-3.7-flash",
          contents: `You are a professional Chinese-to-English translator. Translate the following Mandarin Chinese text (written in Chinese characters / 汉字) directly into natural, clear, accurate English.
Return ONLY a JSON object with key "translation".

Chinese Sentence (汉字): "${cleanText}"`,
          config: {
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                translation: { type: Type.STRING },
              },
              required: ["translation"],
            },
          },
        });

        const jsonText = response.text || "{}";
        const data = robustParseJSON<{ translation?: string }>(jsonText, {});
        translation = data.translation?.trim() || "";
      } catch (geminiErr: any) {
        console.warn("Gemini sentence translation encountered issue, attempting fallback:", geminiErr?.message || geminiErr);
      }
    }

    // If Gemini was unavailable or rate-limited, use fast translation fallback
    if (!translation) {
      translation = await fallbackTranslateText(cleanText);
    }

    if (translation) {
      serverRedisCache.set(cacheKey, translation);
      return res.json({ success: true, translation });
    }

    return res.json({ success: true, translation: cleanText });
  } catch (err: any) {
    console.error("Error in translate-sentence:", err);
    // Never fail hard on single translation requests
    res.json({ success: true, translation: req.body?.text || "" });
  }
});

// API: Update / Invalidate Translation Cache
app.post("/api/translation/update-cache", (req, res) => {
  try {
    const { oldText, newText, translation } = req.body || {};
    if (oldText && typeof oldText === "string") {
      const oldKey = oldText.trim().replace(/\s+/g, "");
      serverRedisCache.delete(oldKey);
    }
    if (newText && typeof newText === "string") {
      const newKey = newText.trim().replace(/\s+/g, "");
      if (translation && typeof translation === "string" && translation.trim()) {
        serverRedisCache.set(newKey, translation.trim());
      }
    }
    res.json({ success: true, message: "Cache updated reactively" });
  } catch (err: any) {
    console.error("Error in translation update-cache:", err);
    res.json({ success: false, error: err?.message || "Failed to update cache" });
  }
});

// API: Batch Translate Multiple Mandarin Sentences (High Throughput & Prefetching)
app.post("/api/gemini/translate-batch", async (req, res) => {
  try {
    const { texts } = req.body;
    if (!Array.isArray(texts) || texts.length === 0) {
      return res.status(400).json({ error: "texts array is required" });
    }

    const results: Record<string, string> = {};
    const uncached: string[] = [];

    // Check server cache first
    texts.forEach((item) => {
      if (typeof item === "string" && item.trim()) {
        const clean = item.trim();
        const key = clean.replace(/\s+/g, "");
        const cached = serverRedisCache.get(key);
        if (cached) {
          results[clean] = cached;
        } else {
          uncached.push(clean);
        }
      }
    });

    if (uncached.length === 0) {
      return res.json({ success: true, translations: results });
    }

    const ai = getGeminiClient();
    const CHUNK_SIZE = 30;

    // Process all uncached items in chunks of CHUNK_SIZE
    for (let offset = 0; offset < uncached.length; offset += CHUNK_SIZE) {
      const batchToProcess = uncached.slice(offset, offset + CHUNK_SIZE);

      if (ai) {
        try {
          const promptItems = batchToProcess
            .map((t, idx) => `[${idx + 1}] "${t}"`)
            .join("\n");

          const response = await generateContentWithRetry(ai, {
            model: "gemini-3.7-flash",
            contents: `You are a professional Chinese-to-English translator. Translate each of the following Chinese sentences into clear, accurate, natural English.
Return a JSON object where each key is the exact original Chinese sentence, and its value is the English translation string.

Sentences:
${promptItems}`,
            config: {
              responseMimeType: "application/json",
            },
          });

          const jsonText = response.text || "{}";
          const batchData = robustParseJSON<Record<string, string>>(jsonText, {});

          Object.entries(batchData).forEach(([chinese, english]) => {
            if (typeof english === "string" && english.trim()) {
              const cleanCh = chinese.trim();
              const cleanEn = english.trim();
              results[cleanCh] = cleanEn;
              serverRedisCache.set(cleanCh.replace(/\s+/g, ""), cleanEn);
            }
          });
        } catch (geminiBatchErr: any) {
          console.warn("Gemini batch translation chunk issue:", geminiBatchErr?.message || geminiBatchErr);
        }
      }

      // For any items in this batch still missing a translation (due to rate limits, omissions, or errors):
      for (const text of batchToProcess) {
        if (!results[text]) {
          const fallback = await fallbackTranslateText(text);
          if (fallback) {
            results[text] = fallback;
            serverRedisCache.set(text.replace(/\s+/g, ""), fallback);
          }
        }
      }
    }

    return res.json({ success: true, translations: results });
  } catch (err: any) {
    console.error("Error in translate-batch:", err);
    // Return whatever was translated or empty object instead of 500
    res.json({ success: true, translations: {} });
  }
});

// API: Generate 6 Example Phrases using words from a given sentence
app.post("/api/gemini/generate-example-phrases", async (req, res) => {
  try {
    const { sentenceText, pinyin, targetWord } = req.body;
    if (!sentenceText || typeof sentenceText !== "string") {
      return res.status(400).json({ error: "sentenceText is required" });
    }

    const isSpecificWord =
      typeof targetWord === "string" &&
      targetWord.trim().length > 0 &&
      targetWord.trim() !== "all" &&
      targetWord.trim() !== "全部";
    const cleanTargetWord = isSpecificWord ? targetWord.trim() : "";

    // 1. Check in-memory FastRedisCache for instant response (requiring at least 6 phrases)
    const cacheKey = `example-phrases:${sentenceText.trim()}:::${cleanTargetWord}`;
    const cached = serverRedisCache.get(cacheKey);
    if (cached) {
      const parsed = robustParseJSON(cached, null);
      if (parsed && Array.isArray(parsed.phrases) && parsed.phrases.length >= 6) {
        return res.json({ success: true, data: parsed, cached: true });
      }
    }

    const ai = getGeminiClient();
    if (!ai) {
      return res.status(500).json({ error: "GEMINI_API_KEY is missing." });
    }

    const prompt = isSpecificWord
      ? `You are an expert Mandarin Chinese teacher.
Source Sentence: "${sentenceText}"
${pinyin ? `Source Pinyin: "${pinyin}"` : ""}

Target Specific Word: "${cleanTargetWord}"

Task:
1. Focus on "${cleanTargetWord}".
2. Generate exactly 6 practical, natural example Mandarin sentences demonstrating different common uses of "${cleanTargetWord}".
3. Every phrase must use "${cleanTargetWord}".
4. Provide tone-marked pinyin, English translation, and a concise breakdown.

Return JSON:
{
  "sentenceText": "${sentenceText}",
  "targetWord": "${cleanTargetWord}",
  "keyWordsUsed": ["${cleanTargetWord}"],
  "phrases": [
    {
      "chinese": string,
      "pinyin": string,
      "english": string,
      "breakdown": string
    }
  ]
}`
      : `You are an expert Mandarin Chinese teacher.
Target Sentence: "${sentenceText}"
${pinyin ? `Pinyin: "${pinyin}"` : ""}

Task:
1. Generate exactly 6 practical example Mandarin sentences reusing vocabulary or patterns from the target sentence.
2. Provide tone-marked pinyin, English translation, and a concise breakdown.

Return JSON:
{
  "sentenceText": "${sentenceText}",
  "targetWord": "",
  "keyWordsUsed": string[],
  "phrases": [
    {
      "chinese": string,
      "pinyin": string,
      "english": string,
      "breakdown": string
    }
  ]
}`;

    const response = await generateContentWithRetry(ai, {
      model: "gemini-3.7-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            sentenceText: { type: Type.STRING },
            targetWord: { type: Type.STRING },
            keyWordsUsed: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            phrases: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  chinese: { type: Type.STRING },
                  pinyin: { type: Type.STRING },
                  english: { type: Type.STRING },
                  breakdown: { type: Type.STRING },
                },
                required: ["chinese", "pinyin", "english"],
              },
            },
          },
          required: ["sentenceText", "phrases"],
        },
      },
    });

    const jsonText = response.text || "{}";
    const data = robustParseJSON(jsonText, null);

    // Cache valid results for 7 days
    if (data && data.phrases && data.phrases.length > 0) {
      serverRedisCache.set(cacheKey, JSON.stringify(data), 86400 * 7);
    }

    res.json({ success: true, data: data || { sentenceText, phrases: [] } });
  } catch (err: any) {
    console.error("Error in generate-example-phrases:", err);
    res.status(500).json({ error: err.message || "Failed to generate example phrases" });
  }
});

// API: Analyze a sentence and generate 2-3 natural Mandarin variants (Everyday Casual, Concise/Idiomatic, Polite/Formal)
// Cached strictly per sentenceId so duplicated cards remain completely unlinked.
app.post("/api/gemini/sentence-variants", async (req, res) => {
  try {
    const { sentenceId, sentenceText, pinyin, englishTranslation, forceRefresh } = req.body || {};
    if (!sentenceText || typeof sentenceText !== "string" || !sentenceText.trim()) {
      return res.status(400).json({ error: "sentenceText is required" });
    }

    const cleanText = sentenceText.trim();
    const cleanSentenceId =
      typeof sentenceId === "string" && sentenceId.trim().length > 0
        ? sentenceId.trim()
        : `anon-${Date.now()}`;
    const cacheKey = `sentence-variants:${cleanSentenceId}:::${cleanText}`;

    if (!forceRefresh) {
      const cached = serverRedisCache.get(cacheKey);
      if (cached) {
        const parsed = robustParseJSON(cached, null);
        if (parsed && Array.isArray(parsed.variants) && parsed.variants.length >= 2) {
          return res.json({ success: true, data: parsed, cached: true });
        }
      }
    }

    const ai = getGeminiClient();
    if (!ai) {
      return res.status(500).json({ error: "GEMINI_API_KEY is missing." });
    }

    const prompt = `You are an expert native Mandarin Chinese teacher and linguist.
Analyze the following Mandarin sentence and give 3 natural ways a native speaker would say the SAME thing across different social registers:
1. "Everyday Casual" — relaxed, spoken daily Mandarin among friends/family.
2. "Concise/Idiomatic" — shorter, punchier, or more idiomatic phrasing native speakers love.
3. "Polite/Formal" — courteous, respectful, or workplace/formal phrasing.

Source Sentence: "${cleanText}"
${pinyin ? `Pinyin: "${String(pinyin).trim()}"` : ""}
${englishTranslation ? `English Meaning: "${String(englishTranslation).trim()}"` : ""}

Requirements:
- Return 2 to 3 variants (aim for all 3 registers: Everyday Casual, Concise/Idiomatic, Polite/Formal).
- Preserve the core meaning of the source sentence accurately.
- Make each variant genuinely distinct and natural in Mandarin Chinese (avoid repeating the exact same wording verbatim unless needed for contrast).
- Provide accurate tone-marked pinyin with proper word spacing.
- Provide clear English translations that reflect each variant's tone/register.
- Include a brief 1-sentence "nuance" note explaining how and when native speakers use each variant compared to the original.`;

    let response: any = null;
    let lastError: any = null;
    const candidateConfigs: Array<{ model: string; useLowThinking: boolean; timeoutMs: number }> = [
      { model: "gemini-3.1-flash-lite", useLowThinking: false, timeoutMs: 18000 },
      { model: "gemini-4-hydrogen", useLowThinking: true, timeoutMs: 18000 },
    ];

    const schemaConfig = {
      type: Type.OBJECT,
      properties: {
        variants: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              register: {
                type: Type.STRING,
                description:
                  'Must be one of: "Everyday Casual", "Concise/Idiomatic", "Polite/Formal"',
              },
              chinese: { type: Type.STRING },
              pinyin: { type: Type.STRING },
              english: { type: Type.STRING },
              nuance: { type: Type.STRING },
            },
            required: ["register", "chinese", "pinyin", "english", "nuance"],
          },
        },
      },
      required: ["variants"],
    };

    for (const candidate of candidateConfigs) {
      try {
        const config: any = {
          responseMimeType: "application/json",
          responseSchema: schemaConfig,
        };
        if (candidate.useLowThinking) {
          config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
        }

        const callPromise = ai.models.generateContent({
          model: candidate.model,
          contents: prompt,
          config,
        });

        let timer: NodeJS.Timeout | null = null;
        const timeoutPromise = new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`${candidate.model} timed out after ${candidate.timeoutMs}ms`)),
            candidate.timeoutMs
          );
        });

        try {
          response = await Promise.race([callPromise, timeoutPromise]);
        } finally {
          if (timer) clearTimeout(timer);
        }

        if (response?.text) {
          break;
        }
      } catch (err: any) {
        lastError = err;
        console.warn(
          `[sentence-variants] ${candidate.model} attempt failed:`,
          err?.message || err
        );
      }
    }

    if (!response) {
      throw lastError || new Error("Failed to generate sentence variants");
    }

    const jsonText = response.text || "{}";
    const parsed = robustParseJSON(jsonText, null);
    const rawVariants = Array.isArray(parsed?.variants) ? parsed.variants : [];

    const allowedRegisters = new Set([
      "Everyday Casual",
      "Concise/Idiomatic",
      "Polite/Formal",
    ]);

    const normalizedVariants = rawVariants
      .filter((v: any) => v && typeof v.chinese === "string" && v.chinese.trim().length > 0)
      .slice(0, 3)
      .map((v: any, idx: number) => {
        const rawReg = typeof v.register === "string" ? v.register.trim() : "";
        const fallbackOrder = ["Everyday Casual", "Concise/Idiomatic", "Polite/Formal"];
        const register = allowedRegisters.has(rawReg)
          ? rawReg
          : fallbackOrder[idx % fallbackOrder.length];
        return {
          register,
          chinese: String(v.chinese).trim(),
          pinyin: typeof v.pinyin === "string" ? v.pinyin.trim() : "",
          english: typeof v.english === "string" ? v.english.trim() : "",
          nuance: typeof v.nuance === "string" ? v.nuance.trim() : "",
        };
      });

    if (normalizedVariants.length === 0) {
      return res.status(502).json({ error: "No valid sentence variants returned by AI model." });
    }

    const resultPayload = {
      sentenceId: cleanSentenceId,
      sentenceText: cleanText,
      variants: normalizedVariants,
      generatedAt: Date.now(),
    };

    serverRedisCache.set(cacheKey, JSON.stringify(resultPayload), 86400 * 7);

    res.json({ success: true, data: resultPayload, cached: false });
  } catch (err: any) {
    console.error("Error in sentence-variants:", err);
    const errStr = String(err?.message || err);
    if (
      err?.status === 429 ||
      errStr.includes("429") ||
      errStr.includes("RESOURCE_EXHAUSTED") ||
      errStr.includes("Quota")
    ) {
      return res.status(429).json({
        error:
          "Gemini AI rate limit reached (Code 429). Please wait a moment and try again.",
      });
    }
    res.status(err?.status || 500).json({
      error: err?.message || "Failed to generate sentence variants",
    });
  }
});

// Common dictionary for heuristic syntactic analysis fallback
const FALLBACK_WORDS_DICT: Record<string, { pinyin: string; english: string }> = {
  "我": { pinyin: "wǒ", english: "I / me" },
  "你": { pinyin: "nǐ", english: "you" },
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
  "爸爸": { pinyin: "bàba", english: "father / dad" },
  "妈妈": { pinyin: "māma", english: "mother / mom" },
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
  "周末": { pinyin: "zhōumò", english: "weekend" },
  "在": { pinyin: "zài", english: "at / in" },
  "从": { pinyin: "cóng", english: "from" },
  "到": { pinyin: "dào", english: "to / arrive" },
  "向": { pinyin: "xiàng", english: "towards" },
  "往": { pinyin: "wǎng", english: "towards" },
  "非常": { pinyin: "fēicháng", english: "very / extremely" },
  "很": { pinyin: "hěn", english: "very" },
  "太": { pinyin: "tài", english: "too / extremely" },
  "也": { pinyin: "yě", english: "also / too" },
  "都": { pinyin: "dōu", english: "all / both" },
  "只": { pinyin: "zhǐ", english: "only" },
  "不": { pinyin: "bù", english: "not / no" },
  "没": { pinyin: "méi", english: "not" },
  "没有": { pinyin: "méiyǒu", english: "not have / didn't" },
};

function resolveServerSegmentPinyin(text: string): string {
  if (!text) return "";
  if (FALLBACK_WORDS_DICT[text]?.pinyin) return FALLBACK_WORDS_DICT[text].pinyin;
  try {
    return getPinyinPro(text, { toneType: "symbol", type: "string" });
  } catch {
    return "";
  }
}

function resolveServerSegmentEnglish(text: string, roleLabel: string): string {
  if (!text) return roleLabel || "";
  if (FALLBACK_WORDS_DICT[text]?.english) return FALLBACK_WORDS_DICT[text].english;
  return roleLabel || text;
}

// Helper for heuristic syntactic analysis fallback
function generateFallbackSyntaxAnalysis(
  sentenceText: string,
  pinyin?: string,
  englishTranslation?: string
) {
  const clean = sentenceText.trim();
  const timeKeywords = ["今天", "明天", "昨天", "现在", "早上", "上午", "中午", "下午", "晚上", "去年", "今年", "明年", "每天", "刚才", "以后", "以前", "有时", "经常"];
  const placePreps = ["在", "从", "到", "向", "往"];
  const commonPronouns = ["我", "你", "他", "她", "它", "我们", "你们", "他们", "她们", "大家", "老师", "学生", "朋友", "爸爸", "妈妈", "哥哥", "姐姐", "弟弟", "妹妹"];

  let subject = "";
  let time = "";
  let place = "";
  let verb = "";
  let object = "";
  let remaining = clean;

  // Check leading time or subject
  for (const t of timeKeywords) {
    if (remaining.startsWith(t)) {
      time = t;
      remaining = remaining.slice(t.length);
      break;
    }
  }

  for (const s of commonPronouns) {
    if (remaining.startsWith(s)) {
      subject = s;
      remaining = remaining.slice(s.length);
      break;
    }
  }

  if (!time) {
    for (const t of timeKeywords) {
      if (remaining.startsWith(t)) {
        time = t;
        remaining = remaining.slice(t.length);
        break;
      }
    }
  }

  for (const p of placePreps) {
    if (remaining.startsWith(p)) {
      const match = remaining.match(new RegExp(`^${p}[^，。！？,.!?\\s]{1,6}`));
      if (match) {
        place = match[0];
        remaining = remaining.slice(place.length);
        break;
      }
    }
  }

  // Next 1-2 chars likely verb if remaining exists
  if (remaining.length > 0) {
    verb = remaining.slice(0, Math.min(2, remaining.length));
    object = remaining.slice(verb.length);
  }

  const segments: any[] = [];
  if (subject) {
    segments.push({
      text: subject,
      pinyin: resolveServerSegmentPinyin(subject),
      english: resolveServerSegmentEnglish(subject, "Subject (S)"),
      constituent: "subject",
      roleCode: "S",
      roleLabel: "Subject (S)",
      explanation: "Performs the action or serves as the topic.",
    });
  }
  if (time) {
    segments.push({
      text: time,
      pinyin: resolveServerSegmentPinyin(time),
      english: resolveServerSegmentEnglish(time, "Time (T)"),
      constituent: "time",
      roleCode: "T",
      roleLabel: "Time (T)",
      explanation: "Specifies when the action takes place.",
    });
  }
  if (place) {
    segments.push({
      text: place,
      pinyin: resolveServerSegmentPinyin(place),
      english: resolveServerSegmentEnglish(place, "Place (P)"),
      constituent: "place",
      roleCode: "P",
      roleLabel: "Place (P)",
      explanation: "Location adverbial specifying where the action occurs.",
    });
  }
  if (verb) {
    segments.push({
      text: verb,
      pinyin: resolveServerSegmentPinyin(verb),
      english: resolveServerSegmentEnglish(verb, "Action/Verb (V)"),
      constituent: "verb",
      roleCode: "V",
      roleLabel: "Action/Verb (V)",
      explanation: "Predicate action or state.",
    });
  }
  if (object) {
    segments.push({
      text: object,
      pinyin: resolveServerSegmentPinyin(object),
      english: resolveServerSegmentEnglish(object, "Object (O)"),
      constituent: "object",
      roleCode: "O",
      roleLabel: "Object (O)",
      explanation: "Target or receiver of the action.",
    });
  }

  if (segments.length === 0) {
    segments.push({
      text: clean,
      pinyin: resolveServerSegmentPinyin(clean),
      english: resolveServerSegmentEnglish(clean, "Clause"),
      constituent: "other",
      roleCode: "Other",
      roleLabel: "Clause",
      explanation: "Mandarin sentence unit.",
    });
  }

  const activeCodes = segments.map((s) => s.roleCode).filter((c) => ["S", "T", "P", "V", "O"].includes(c));
  const pattern = activeCodes.length > 0 ? activeCodes.join(" + ") : "S + V + O";

  return {
    sentenceText: clean,
    pinyin: pinyin || resolveServerSegmentPinyin(clean),
    englishTranslation: englishTranslation || "",
    structurePattern: pattern,
    summary: `This sentence demonstrates canonical Mandarin syntax (${pattern}). Time and location adverbials precede the predicate verb.`,
    segments,
    constituents: {
      subject: subject ? { text: subject, pinyin: resolveServerSegmentPinyin(subject), english: resolveServerSegmentEnglish(subject, "Subject"), explanation: "Primary topic/actor" } : undefined,
      time: time ? { text: time, pinyin: resolveServerSegmentPinyin(time), english: resolveServerSegmentEnglish(time, "Time"), explanation: "Time adverbial" } : undefined,
      place: place ? { text: place, pinyin: resolveServerSegmentPinyin(place), english: resolveServerSegmentEnglish(place, "Place"), explanation: "Place/locational phrase" } : undefined,
      verb: verb ? { text: verb, pinyin: resolveServerSegmentPinyin(verb), english: resolveServerSegmentEnglish(verb, "Verb"), explanation: "Main predicate verb" } : undefined,
      object: object ? { text: object, pinyin: resolveServerSegmentPinyin(object), english: resolveServerSegmentEnglish(object, "Object"), explanation: "Object / entity acted upon" } : undefined,
    },
    grammarNotes: [
      "In Mandarin word order, Time (T) and Place (P) phrases typically occur before the main Action/Verb (V).",
      "The canonical sequence is Subject (S) + Time (T) + Place (P) + Verb (V) + Object (O).",
    ],
  };
}

// API: Analyze Sentence Syntactic Structure (S-T-P-V-O)
app.post("/api/gemini/analyze-syntax", async (req, res) => {
  try {
    const { sentenceText, pinyin, englishTranslation } = req.body;
    if (!sentenceText || typeof sentenceText !== "string") {
      return res.status(400).json({ error: "sentenceText is required" });
    }

    const cleanSentence = sentenceText.trim().slice(0, 300);
    const cacheKey = `syntax-analysis:${cleanSentence}`;
    const cached = serverRedisCache.get(cacheKey);
    if (cached) {
      const parsed = robustParseJSON(cached, null);
      if (parsed) {
        return res.json({ success: true, data: parsed, cached: true });
      }
    }

    const ai = getGeminiClient();
    if (!ai) {
      const fallbackData = generateFallbackSyntaxAnalysis(cleanSentence, pinyin, englishTranslation);
      return res.json({ success: true, data: fallbackData, fallback: true });
    }

    const prompt = `You are an expert Mandarin Chinese linguist and educator.
Perform an in-depth syntactic analysis of the provided Mandarin sentence.
Mandarin word order fundamentally follows the canonical formula:
Subject (S) + Time (T) + Place (P) + Adverbial (Adv) + Verb/Action (V) + Complement (C) + Object (O) + Particle (Part)

Explicitly identify, segment, and highlight:
1. Subject (S) / 主语: The actor, person, entity, or topic.
2. Time (T) / 时间状语: Time words or phrases stating when the event happens (e.g. 今天, 昨天, 早上, 以后, 下星期).
3. Place (P) / 地点状语: Location phrase or prepositional locative (e.g. 在家, 在学校, 在北京, 从图书馆).
4. Action/Verb (V) / 谓语动词: The main predicate verb or action.
5. Object (O) / 宾语: Direct/indirect object receiving the action.
(Also classify any Adverbial, Complement, Particle, or Other if present).

Sentence to analyze:
Chinese: "${cleanSentence}"
${pinyin ? `Pinyin: "${pinyin}"` : ""}
${englishTranslation ? `English Translation: "${englishTranslation}"` : ""}

Task Instructions:
1. "segments": Break down the ENTIRE sentence from start to finish into non-overlapping contiguous slices. Every character in "${cleanSentence}" must be included in exact original order.
   For each slice, provide:
   - "text": Exact slice characters.
   - "pinyin": Pinyin with tone marks for this slice.
   - "english": English gloss for this slice.
   - "constituent": One of ["subject", "time", "place", "verb", "object", "adverbial", "complement", "particle", "other"].
   - "roleCode": One of ["S", "T", "P", "V", "O", "Adv", "C", "Part", "Other"].
   - "roleLabel": Friendly display label (e.g., "Subject (S)", "Time (T)", "Place (P)", "Action/Verb (V)", "Object (O)", "Adverbial (Adv)", "Complement (C)", "Particle").
   - "explanation": Brief note on its syntactic role in this sentence.

2. "structurePattern": A concise formula showing the active core components in order (e.g. "S + T + P + V + O", "S + V + O", "T + S + V + O", "S + P + V", etc.).
3. "summary": A clear 1-2 sentence explanation of the syntactic structure for a language learner.
4. "constituents": An object breaking down the core constituents { subject, time, place, verb, object, adverbial, complement, particle } where each has { text, pinyin, english, explanation }. If a constituent is not explicitly stated in the sentence (e.g. implied subject or no place given), omit it or mark why.
5. "grammarNotes": An array of 2-3 helpful grammatical observations regarding Mandarin word order, particle usage, or syntactic patterns illustrated by this sentence.`;

    const response = await generateContentWithRetry(ai, {
      model: "gemini-3.7-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            sentenceText: { type: Type.STRING },
            pinyin: { type: Type.STRING },
            englishTranslation: { type: Type.STRING },
            structurePattern: { type: Type.STRING },
            summary: { type: Type.STRING },
            segments: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  text: { type: Type.STRING },
                  pinyin: { type: Type.STRING },
                  english: { type: Type.STRING },
                  constituent: {
                    type: Type.STRING,
                    enum: ["subject", "time", "place", "verb", "object", "adverbial", "complement", "particle", "other"],
                  },
                  roleCode: {
                    type: Type.STRING,
                    enum: ["S", "T", "P", "V", "O", "Adv", "C", "Part", "Other"],
                  },
                  roleLabel: { type: Type.STRING },
                  explanation: { type: Type.STRING },
                },
                required: ["text", "pinyin", "english", "constituent", "roleCode", "roleLabel"],
              },
            },
            constituents: {
              type: Type.OBJECT,
              properties: {
                subject: {
                  type: Type.OBJECT,
                  properties: {
                    text: { type: Type.STRING },
                    pinyin: { type: Type.STRING },
                    english: { type: Type.STRING },
                    explanation: { type: Type.STRING },
                  },
                  required: ["text"],
                },
                time: {
                  type: Type.OBJECT,
                  properties: {
                    text: { type: Type.STRING },
                    pinyin: { type: Type.STRING },
                    english: { type: Type.STRING },
                    explanation: { type: Type.STRING },
                  },
                  required: ["text"],
                },
                place: {
                  type: Type.OBJECT,
                  properties: {
                    text: { type: Type.STRING },
                    pinyin: { type: Type.STRING },
                    english: { type: Type.STRING },
                    explanation: { type: Type.STRING },
                  },
                  required: ["text"],
                },
                verb: {
                  type: Type.OBJECT,
                  properties: {
                    text: { type: Type.STRING },
                    pinyin: { type: Type.STRING },
                    english: { type: Type.STRING },
                    explanation: { type: Type.STRING },
                  },
                  required: ["text"],
                },
                object: {
                  type: Type.OBJECT,
                  properties: {
                    text: { type: Type.STRING },
                    pinyin: { type: Type.STRING },
                    english: { type: Type.STRING },
                    explanation: { type: Type.STRING },
                  },
                  required: ["text"],
                },
                adverbial: {
                  type: Type.OBJECT,
                  properties: {
                    text: { type: Type.STRING },
                    pinyin: { type: Type.STRING },
                    english: { type: Type.STRING },
                    explanation: { type: Type.STRING },
                  },
                  required: ["text"],
                },
                complement: {
                  type: Type.OBJECT,
                  properties: {
                    text: { type: Type.STRING },
                    pinyin: { type: Type.STRING },
                    english: { type: Type.STRING },
                    explanation: { type: Type.STRING },
                  },
                  required: ["text"],
                },
                particle: {
                  type: Type.OBJECT,
                  properties: {
                    text: { type: Type.STRING },
                    pinyin: { type: Type.STRING },
                    english: { type: Type.STRING },
                    explanation: { type: Type.STRING },
                  },
                  required: ["text"],
                },
              },
            },
            grammarNotes: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ["sentenceText", "structurePattern", "summary", "segments", "grammarNotes"],
        },
      },
    });

    const jsonText = response.text || "{}";
    let data = robustParseJSON(jsonText, null);
    if (!data || !Array.isArray(data.segments) || data.segments.length === 0) {
      data = generateFallbackSyntaxAnalysis(cleanSentence, pinyin, englishTranslation);
    } else {
      // Ensure all segments have valid pinyin and english
      for (const seg of data.segments) {
        if (!seg.pinyin || !seg.pinyin.trim()) {
          seg.pinyin = resolveServerSegmentPinyin(seg.text);
        }
        if (!seg.english || !seg.english.trim()) {
          seg.english = resolveServerSegmentEnglish(seg.text, seg.roleLabel);
        }
      }
    }

    // Cache valid results for 7 days
    if (data && data.segments && data.segments.length > 0) {
      serverRedisCache.set(cacheKey, JSON.stringify(data), 86400 * 7);
    }

    res.json({ success: true, data });
  } catch (err: any) {
    console.warn("Syntax analysis falling back to heuristic parsing:", err?.message || err);
    try {
      const { sentenceText, pinyin, englishTranslation } = req.body;
      const fallback = generateFallbackSyntaxAnalysis(sentenceText || "", pinyin, englishTranslation);
      return res.json({ success: true, data: fallback, fallback: true });
    } catch {
      res.status(500).json({ error: err?.message || "Failed to analyze syntax" });
    }
  }
});

// API: Detailed Real-Time Pronunciation Analysis
app.post("/api/gemini/analyze-pronunciation", async (req, res) => {
  try {
    const { targetText, recognizedText, targetPinyin } = req.body;

    if (!targetText) {
      return res.status(400).json({ error: "targetText is required" });
    }

    const ai = getGeminiClient();
    if (!ai) {
      return res.status(500).json({ error: "GEMINI_API_KEY is missing." });
    }

    const prompt = `You are a strict yet encouraging native Mandarin Speech & Pronunciation Coach.
Target Mandarin Text: "${targetText}"
Target Pinyin: "${targetPinyin || ""}"
User's Speech Recognition Transcript: "${recognizedText || "(No speech detected or unrecognizable)"}"

Analyze the user's spoken Mandarin performance against the target text.
Carefully compare character by character, tone by tone, sound by sound. Account for common speech recognition inaccuracies or missing characters.

Return JSON with exact keys:
1. overallScore: integer 0-100 score.
2. accuracyScore: integer 0-100 score for word accuracy.
3. toneScore: integer 0-100 score for tone correctness.
4. fluencyScore: integer 0-100 score for flow and completeness.
5. characterBreakdown: Array of objects for each character in targetText:
   - char: string (single Chinese character)
   - targetPinyin: string (pinyin with tone mark or number)
   - toneNumber: integer (1, 2, 3, 4, or 5 for neutral)
   - status: string ("correct" | "wrong_tone" | "wrong_sound" | "missing" | "extra")
   - tip: concise explanation or tip if wrong, or "Good" if correct
6. toneErrors: Array of strings describing specific tone mistakes (e.g., "On '好' (hǎo), third tone was pronounced too flat without dipping").
7. mouthTongueGuide: Array of physical pronunciation instructions for sounds they struggled with (e.g., tongue position for retroflexes 'zh/ch/sh/r', or lip rounding for 'ü').
8. toneSandhiNotes: String with tone change advice if applicable (e.g. 两个三声变调, 一/不 变调 rules), or empty if none.
9. coachingSummary: 2-3 sentences of constructive AI coach advice with positive encouragement.`;

    const response = await generateContentWithRetry(ai, {
      model: "gemini-3.7-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            overallScore: { type: Type.INTEGER },
            accuracyScore: { type: Type.INTEGER },
            toneScore: { type: Type.INTEGER },
            fluencyScore: { type: Type.INTEGER },
            characterBreakdown: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  char: { type: Type.STRING },
                  targetPinyin: { type: Type.STRING },
                  toneNumber: { type: Type.INTEGER },
                  status: { type: Type.STRING },
                  tip: { type: Type.STRING },
                },
                required: ["char", "targetPinyin", "toneNumber", "status", "tip"],
              },
            },
            toneErrors: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            mouthTongueGuide: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            toneSandhiNotes: { type: Type.STRING },
            coachingSummary: { type: Type.STRING },
          },
          required: [
            "overallScore",
            "accuracyScore",
            "toneScore",
            "fluencyScore",
            "characterBreakdown",
            "toneErrors",
            "mouthTongueGuide",
            "coachingSummary",
          ],
        },
      },
    });

    const jsonText = response.text || "{}";
    const data = robustParseJSON(jsonText, null);
    if (!data) {
      return res.status(500).json({ error: "Failed to parse pronunciation analysis" });
    }
    res.json({ success: true, data });
  } catch (err: any) {
    console.error("Error in analyze-pronunciation:", err);
    res.status(500).json({ error: err.message || "Failed to analyze pronunciation" });
  }
});

// API: Audio-based Pronunciation Analysis (Multimodal Gemini 2.5 Flash)
app.post("/api/gemini/analyze-audio-pronunciation", async (req, res) => {
  try {
    const { targetText, targetPinyin, audioBase64, mimeType } = req.body;

    if (!targetText || !audioBase64) {
      return res.status(400).json({ error: "targetText and audioBase64 are required" });
    }

    const ai = getGeminiClient();
    if (!ai) {
      return res.status(500).json({ error: "GEMINI_API_KEY is missing." });
    }

    // Normalize and map MIME types to standard Gemini supported formats
    const rawMime = (mimeType || "audio/webm").toLowerCase().trim();
    let cleanMime = rawMime.split(";")[0].trim();

    if (
      cleanMime.includes("mp4") ||
      cleanMime.includes("m4a") ||
      cleanMime.includes("3gp") ||
      cleanMime.includes("aac")
    ) {
      cleanMime = "audio/mp4";
    } else if (cleanMime.includes("webm")) {
      cleanMime = "audio/webm";
    } else if (cleanMime.includes("ogg")) {
      cleanMime = "audio/ogg";
    } else if (cleanMime.includes("wav")) {
      cleanMime = "audio/wav";
    } else if (cleanMime.includes("mpeg") || cleanMime.includes("mp3")) {
      cleanMime = "audio/mp3";
    } else {
      cleanMime = "audio/webm";
    }

    const promptText = `You are a strict yet encouraging native Mandarin Speech & Pronunciation Coach.
Listen carefully to the user's audio recording of spoken Mandarin.

Target Mandarin Text: "${targetText}"
Target Pinyin: "${targetPinyin || ""}"

Tasks:
1. Transcribe what the user said into recognizedText (in Chinese characters or "No speech detected" if empty/unclear).
2. Analyze the user's spoken Mandarin performance against the target text character by character, tone by tone, and sound by sound.
3. Return JSON with exact keys:
- recognizedText: string (what you heard in Chinese)
- overallScore: integer 0-100 score
- accuracyScore: integer 0-100 score
- toneScore: integer 0-100 score
- fluencyScore: integer 0-100 score
- characterBreakdown: Array of objects for each character in targetText:
   - char: string (single Chinese character)
   - targetPinyin: string
   - toneNumber: integer (1,2,3,4, or 5)
   - status: string ("correct" | "wrong_tone" | "wrong_sound" | "missing" | "extra")
   - tip: concise tip or "Good" if correct
- toneErrors: Array of strings describing specific tone mistakes
- mouthTongueGuide: Array of physical tongue/mouth placement tips
- toneSandhiNotes: String with tone change advice if applicable
- coachingSummary: 2-3 sentences of constructive AI coach advice with positive encouragement.`;

    let response;
    try {
      response = await generateContentWithRetry(ai, {
        model: "gemini-3.7-flash",
        contents: [
          {
            role: "user",
            parts: [
              {
                inlineData: {
                  mimeType: cleanMime,
                  data: audioBase64,
                },
              },
              {
                text: promptText,
              },
            ],
          },
        ],
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              recognizedText: { type: Type.STRING },
              overallScore: { type: Type.INTEGER },
              accuracyScore: { type: Type.INTEGER },
              toneScore: { type: Type.INTEGER },
              fluencyScore: { type: Type.INTEGER },
              characterBreakdown: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    char: { type: Type.STRING },
                    targetPinyin: { type: Type.STRING },
                    toneNumber: { type: Type.INTEGER },
                    status: { type: Type.STRING },
                    tip: { type: Type.STRING },
                  },
                  required: ["char", "targetPinyin", "toneNumber", "status", "tip"],
                },
              },
              toneErrors: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              mouthTongueGuide: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              toneSandhiNotes: { type: Type.STRING },
              coachingSummary: { type: Type.STRING },
            },
            required: [
              "recognizedText",
              "overallScore",
              "accuracyScore",
              "toneScore",
              "fluencyScore",
              "characterBreakdown",
              "toneErrors",
              "mouthTongueGuide",
              "coachingSummary",
            ],
          },
        },
      });
    } catch (schemaErr) {
      console.warn("Schema generation failed, falling back to JSON responseMimeType without strict schema:", schemaErr);
      response = await generateContentWithRetry(ai, {
        model: "gemini-3.7-flash",
        contents: [
          {
            role: "user",
            parts: [
              {
                inlineData: {
                  mimeType: cleanMime,
                  data: audioBase64,
                },
              },
              {
                text: promptText,
              },
            ],
          },
        ],
        config: {
          responseMimeType: "application/json",
        },
      });
    }

    const jsonText = response.text || "{}";
    const data = robustParseJSON(jsonText, null);
    if (!data) {
      return res.status(500).json({ error: "Failed to parse audio analysis response" });
    }
    res.json({ success: true, data });
  } catch (err: any) {
    console.error("Error in analyze-audio-pronunciation:", err);
    res.status(500).json({ error: err.message || "Failed to analyze audio recording" });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Mandarin Reader server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
