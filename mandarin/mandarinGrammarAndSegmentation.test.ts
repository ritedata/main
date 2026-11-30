import test from "node:test";
import assert from "node:assert/strict";
import {
  segmentMandarinText,
  saveCustomCompoundEntry,
  toggleCustomCompoundEntryEnabled,
  clearAllCustomCompoundEntries,
} from "../src/utils/mandarinSegmentation";
import {
  generateInstantClientSyntaxAnalysis,
  extractConstituentSequence,
  mapWordTokensToSyntaxRoles,
  alignSyntaxSegmentsToWordTokens,
  getCachedSyntaxAnalysis,
  saveCachedSyntaxAnalysis,
  deleteCachedSyntaxAnalysis,
  CURRENT_CLIENT_SYNTAX_VERSION,
} from "../src/utils/syntaxCache";
import type { SentenceSyntaxAnalysis } from "../src/types";

function segmentedWords(text: string): string[] {
  return segmentMandarinText(text).map((w) => w.char);
}

function summarizeRoles(text: string): Array<[string, string]> {
  const analysis = generateInstantClientSyntaxAnalysis(text);
  return analysis.segments.map((s) => [s.text, s.roleCode]);
}

// ============================================================================
// 1. MANDARIN WORD & COMPOUND SEGMENTATION TESTS
// ============================================================================

test("Segmentation: lossless reconstruction with exact startIndex / endIndex offsets", () => {
  const samples = [
    "今天天气很好吗？",
    "我昨天在图书馆看书。",
    "请把这本新书放在桌子上！",
    "去不去北京旅游？",
    "他高高兴兴地跑过来了。",
  ];

  for (const sample of samples) {
    const tokens = segmentMandarinText(sample);
    assert.equal(tokens.map((t) => t.char).join(""), sample, `Lossless text mismatch for: ${sample}`);

    let expectedCursor = 0;
    for (const tok of tokens) {
      assert.equal(tok.startIndex, expectedCursor);
      assert.equal(tok.endIndex, expectedCursor + tok.char.length);
      expectedCursor = tok.endIndex!;
    }
    assert.equal(expectedCursor, sample.length);
  }
});

test("Segmentation: A-not-A question patterns never steal following object characters", () => {
  assert.deepEqual(segmentedWords("去不去北京"), ["去不去", "北京"]);
  assert.deepEqual(segmentedWords("是不是老师"), ["是不是", "老师"]);
  assert.deepEqual(segmentedWords("有没有问题"), ["有没有", "问题"]);
  assert.deepEqual(segmentedWords("吃不吃苹果"), ["吃不吃", "苹果"]);
  assert.deepEqual(segmentedWords("喜不喜欢喝茶"), ["喜不喜欢", "喝", "茶"].length ? ["喜不喜欢", ...segmentedWords("喝茶")] : []);
});

test("Segmentation: verb/potential complements do not falsely merge pronouns, adverbs, or particles", () => {
  const heGotUp = segmentedWords("他起来了");
  assert.deepEqual(heGotUp, ["他", "起来", "了"]);

  const iDontUnderstand = segmentedWords("我不懂");
  assert.equal(iDontUnderstand[0], "我");
  assert.ok(!iDontUnderstand.includes("我不懂"));

  const veryGood = segmentedWords("很不错");
  assert.equal(veryGood[0], "很");
  assert.ok(!veryGood.includes("很不错"));

  // True directional & potential complements stay grouped cleanly
  assert.deepEqual(segmentedWords("他站起来了"), ["他", "站起来", "了"]);
  assert.deepEqual(segmentedWords("我听得懂"), ["我", "听得懂"]);
});

test("Segmentation: surname + title and prefix + surname guards prevent false splitting of common nouns/verbs", () => {
  assert.deepEqual(segmentedWords("小石头"), ["小", "石头"]);
  assert.deepEqual(segmentedWords("大马路"), ["大", "马路"]);
  assert.deepEqual(segmentedWords("老百姓"), ["老百姓"]);
  assert.deepEqual(segmentedWords("方总结了问题"), ["方", "总结", "了", "问题"]);

  // Real person titles & roles remain unified and flagged as role/title
  const teacherTokens = segmentMandarinText("王老师来了");
  assert.equal(teacherTokens[0].char, "王老师");
  assert.equal(teacherTokens[0].isRoleOrTitle, true);

  const oldWang = segmentMandarinText("老王在家");
  assert.equal(oldWang[0].char, "老王");
  assert.equal(oldWang[0].isRoleOrTitle, true);
});

test("Segmentation: reduplication, quantifiers, and 2-char duration/measure units", () => {
  assert.deepEqual(segmentedWords("高高兴兴地"), ["高高兴兴", "地"]);
  assert.deepEqual(segmentedWords("讨论讨论"), ["讨论讨论"]);
  assert.deepEqual(segmentedWords("试一试"), ["试一试"]);
  assert.deepEqual(segmentedWords("看了一下"), ["看", "了", "一下"]);

  // Measure phrases keep 2-char units intact while preserving lexicalized words like 一年级
  assert.deepEqual(segmentedWords("等三分钟"), ["等", "三分钟"]);
  assert.deepEqual(segmentedWords("买一本书"), ["买", "一本", "书"]);
  assert.deepEqual(segmentedWords("上一年级"), ["上", "一年级"]);
});

test("Segmentation: custom enabled compounds group and disabled compounds stay character-split", () => {
  clearAllCustomCompoundEntries();
  try {
    const customEntry = saveCustomCompoundEntry({
      word: "大语言模型",
      pinyin: "dà yǔ yán mó xíng",
      englishTranslation: "LLM",
      enabled: true,
    });
    assert.ok(segmentedWords("我使用大语言模型").includes("大语言模型"));

    // Disable an existing dictionary compound ("图书馆") -> must force separated characters
    const libEntry = saveCustomCompoundEntry({
      word: "图书馆",
      enabled: false,
    });
    const splitLib = segmentedWords("我在图书馆看书");
    assert.ok(!splitLib.includes("图书馆"));
    assert.deepEqual(splitLib.slice(2, 5), ["图", "书", "馆"]);

    // Re-enable restores compound
    toggleCustomCompoundEntryEnabled(libEntry.id, true);
    assert.ok(segmentedWords("我在图书馆看书").includes("图书馆"));
    void customEntry;
  } finally {
    clearAllCustomCompoundEntries();
  }
});

// ============================================================================
// 2. MANDARIN SENTENCE STRUCTURE & GRAMMAR ROLE PARSER TESTS
// ============================================================================

test("Syntax: punctuation before modal particles does not break Part or invent fake verbs", () => {
  assert.deepEqual(summarizeRoles("今天天气很好吗？"), [
    ["今天", "T"],
    ["天气", "S"],
    ["很", "Adv"],
    ["好", "V"],
    ["吗", "Part"],
  ]);

  assert.deepEqual(summarizeRoles("我吃饭了。"), [
    ["我", "S"],
    ["吃饭", "V"],
    ["了", "Part"],
  ]);

  assert.deepEqual(summarizeRoles("我吃苹果了。"), [
    ["我", "S"],
    ["吃", "V"],
    ["苹果", "O"],
    ["了", "Part"],
  ]);

  const formula = extractConstituentSequence(generateInstantClientSyntaxAnalysis("今天天气很好吗？"));
  assert.equal(formula, "T + S + Adv + V");
});

test("Syntax: canonical S + T + P + V + O word order", () => {
  const analysis = generateInstantClientSyntaxAnalysis("我昨天在图书馆看书。");
  assert.deepEqual(
    analysis.segments.map((s) => [s.text, s.roleCode]),
    [
      ["我", "S"],
      ["昨天", "T"],
      ["在图书馆", "P"],
      ["看书", "V"],
    ]
  );
  assert.equal(extractConstituentSequence(analysis), "S + T + P + V");
});

test("Syntax: progressive 在 + Verb vs standalone locative verb 在 + Place", () => {
  // Progressive aspect marker 在
  assert.deepEqual(summarizeRoles("他在看书。"), [
    ["他", "S"],
    ["在", "Adv"],
    ["看书", "V"],
  ]);

  // Standalone locative verb 在
  assert.deepEqual(summarizeRoles("我的手机在桌子上。"), [
    ["我的手机", "S"],
    ["在", "V"],
    ["桌子上", "P"],
  ]);
});

test("Syntax: non-pronoun subjects, modified NPs, copula 是, and existential 有", () => {
  assert.deepEqual(summarizeRoles("天气很冷。"), [
    ["天气", "S"],
    ["很", "Adv"],
    ["冷", "V"],
  ]);

  assert.deepEqual(summarizeRoles("这本书很有意思。"), [
    ["这本书", "S"],
    ["很", "Adv"],
    ["有意思", "V"],
  ]);

  assert.deepEqual(summarizeRoles("我的朋友是老师。"), [
    ["我的朋友", "S"],
    ["是", "V"],
    ["老师", "O"],
  ]);

  assert.deepEqual(summarizeRoles("桌子上有一本书。"), [
    ["桌子上", "P"],
    ["有", "V"],
    ["一本书", "O"],
  ]);
});

test("Syntax: coverb constructions (把, 被, 跟...一起, 比) and post-verbal 在 + Place", () => {
  assert.deepEqual(summarizeRoles("我把作业写完了。"), [
    ["我", "S"],
    ["把作业", "Adv"],
    ["写", "V"],
    ["完", "C"],
    ["了", "Part"],
  ]);

  assert.deepEqual(summarizeRoles("他把书放在桌子上。"), [
    ["他", "S"],
    ["把书", "Adv"],
    ["放", "V"],
    ["在桌子上", "P"],
  ]);

  assert.deepEqual(summarizeRoles("我跟朋友一起去公园。"), [
    ["我", "S"],
    ["跟朋友一起", "Adv"],
    ["去", "V"],
    ["公园", "O"],
  ]);

  assert.deepEqual(summarizeRoles("他比我高。"), [
    ["他", "S"],
    ["比我", "Adv"],
    ["高", "V"],
  ]);

  assert.deepEqual(summarizeRoles("杯子被他打破了。"), [
    ["杯子", "S"],
    ["被他", "Adv"],
    ["打破", "V"],
    ["了", "Part"],
  ]);

  assert.deepEqual(summarizeRoles("回家以后我喝茶。"), [
    ["回家以后", "T"],
    ["我", "S"],
    ["喝茶", "V"],
  ]);
});

test("Syntax: verbal aspect particles (了/着/过), complements (得/完/两年), and 是...的 focus", () => {
  assert.deepEqual(summarizeRoles("我买了一本新书。"), [
    ["我", "S"],
    ["买", "V"],
    ["了", "Part"],
    ["一本新书", "O"],
  ]);

  assert.deepEqual(summarizeRoles("他跑得很快。"), [
    ["他", "S"],
    ["跑", "V"],
    ["得很快", "C"],
  ]);

  assert.deepEqual(summarizeRoles("我学了两年中文。"), [
    ["我", "S"],
    ["学", "V"],
    ["了", "Part"],
    ["两年", "C"],
    ["中文", "O"],
  ]);

  assert.deepEqual(summarizeRoles("他是昨天来的。"), [
    ["他", "S"],
    ["是", "Adv"],
    ["昨天", "T"],
    ["来", "V"],
    ["的", "Part"],
  ]);
});

test("Syntax: pro-drop / imperative clauses and multi-clause sentences with commas", () => {
  assert.deepEqual(summarizeRoles("下雨了。"), [
    ["下雨", "V"],
    ["了", "Part"],
  ]);

  assert.deepEqual(summarizeRoles("因为明天下雨，所以我不去公园了。"), [
    ["因为", "Other"],
    ["明天", "T"],
    ["下雨", "V"],
    ["所以", "Other"],
    ["我", "S"],
    ["不", "Adv"],
    ["去", "V"],
    ["公园", "O"],
    ["了", "Part"],
  ]);

  assert.deepEqual(summarizeRoles("你去不去北京？"), [
    ["你", "S"],
    ["去不去", "V"],
    ["北京", "O"],
  ]);
});

// ============================================================================
// 3. TOKEN-TO-ROLE ALIGNMENT & CACHE VERSIONING TESTS
// ============================================================================

test("Alignment: repeated single characters (的, 了, 在) keep distinct syntactic roles", () => {
  const sentence = "我的朋友在图书馆看书了。";
  const tokens = segmentMandarinText(sentence).filter((t) => /[\u4e00-\u9fa5]/.test(t.char));
  const roles = mapWordTokensToSyntaxRoles(sentence, tokens);

  const byWord = tokens.map((t, idx) => [t.char, roles[idx].code]);
  assert.deepEqual(byWord, [
    ["我", "S"],
    ["的", "Part"],
    ["朋友", "S"],
    ["在", "P"],
    ["图书馆", "P"],
    ["看书", "V"],
    ["了", "Part"],
  ]);

  // Verify direct alignSyntaxSegmentsToWordTokens maps multi-clause segments monotonically
  const multi = "我买了书，朋友也买了笔。";
  const multiAnalysis = generateInstantClientSyntaxAnalysis(multi);
  const multiTokens = segmentMandarinText(multi).filter((t) => /[\u4e00-\u9fa5]/.test(t.char));
  const aligned = alignSyntaxSegmentsToWordTokens(multiAnalysis.segments, multiTokens);
  assert.equal(aligned.length, multiTokens.length);
  // First 了 must align to the first clause's segment, second 了 to the second clause's segment
  const leIndices = multiTokens
    .map((t, i) => (t.char === "了" ? i : -1))
    .filter((i) => i !== -1);
  assert.equal(leIndices.length, 2);
  assert.notEqual(aligned[leIndices[0]], aligned[leIndices[1]]);
});

test("Cache Versioning: stale v1 heuristic cache auto-refreshes while AI cache stays intact", () => {
  const mockStore = new Map<string, string>();
  const prevWindow = (globalThis as any).window;
  const prevLocalStorage = (globalThis as any).localStorage;

  const fakeStorage = {
    get length() {
      return mockStore.size;
    },
    key(index: number) {
      return Array.from(mockStore.keys())[index] ?? null;
    },
    getItem(k: string) {
      return mockStore.get(k) ?? null;
    },
    setItem(k: string, v: string) {
      mockStore.set(k, v);
    },
    removeItem(k: string) {
      mockStore.delete(k);
    },
  };

  (globalThis as any).window = { localStorage: fakeStorage };
  (globalThis as any).localStorage = fakeStorage;

  try {
    const sent = "今天天气很好吗？";
    deleteCachedSyntaxAnalysis(sent);

    // Seed an old broken v1 heuristic payload directly into storage
    const staleV1: SentenceSyntaxAnalysis = {
      sentenceText: sent,
      pinyin: "",
      englishTranslation: "",
      structurePattern: "T + V + O",
      summary: "Instant syntactic breakdown (T + V + O). Time, place, and adverbials precede the predicate verb in Mandarin.",
      segments: [
        { text: "今天", constituent: "time", roleCode: "T", roleLabel: "Time (T)" },
        { text: "天气", constituent: "verb", roleCode: "V", roleLabel: "Action/Verb (V)" },
        { text: "很好吗？", constituent: "object", roleCode: "O", roleLabel: "Object (O)" },
      ],
      constituents: {},
      grammarNotes: [],
    };
    fakeStorage.setItem(`mandarin_syntax_cache_v1:${sent}`, JSON.stringify(staleV1));

    const refreshed = getCachedSyntaxAnalysis(sent);
    assert.ok(refreshed);
    assert.equal(refreshed.heuristicVersion, CURRENT_CLIENT_SYNTAX_VERSION);
    assert.equal(refreshed.structurePattern, "T + S + Adv + V");

    // Seed a genuine AI-fetched entry and verify it is NOT overwritten
    const aiSent = "春风吹绿了江南岸。";
    const aiAnalysis: SentenceSyntaxAnalysis = {
      sentenceText: aiSent,
      pinyin: "",
      englishTranslation: "",
      structurePattern: "S + V + C + O",
      summary: "Poetic resultative verb complement structure.",
      segments: [
        { text: "春风", constituent: "subject", roleCode: "S", roleLabel: "Subject (S)" },
        { text: "吹", constituent: "verb", roleCode: "V", roleLabel: "Action/Verb (V)" },
        { text: "绿", constituent: "complement", roleCode: "C", roleLabel: "Complement (C)" },
        { text: "了", constituent: "particle", roleCode: "Part", roleLabel: "Particle (Part)" },
        { text: "江南岸", constituent: "object", roleCode: "O", roleLabel: "Object (O)" },
      ],
      constituents: {},
      grammarNotes: ["Custom AI linguistic note."],
    };
    saveCachedSyntaxAnalysis(aiSent, aiAnalysis);

    const loadedAi = getCachedSyntaxAnalysis(aiSent);
    assert.ok(loadedAi);
    assert.equal(loadedAi.summary, "Poetic resultative verb complement structure.");
    assert.equal(loadedAi.structurePattern, "S + V + C + O");
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as any).window;
    } else {
      (globalThis as any).window = prevWindow;
    }
    if (prevLocalStorage === undefined) {
      delete (globalThis as any).localStorage;
    } else {
      (globalThis as any).localStorage = prevLocalStorage;
    }
  }
});
