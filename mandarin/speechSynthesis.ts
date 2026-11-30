export interface SpeechSynthesisOptions {
  rate?: number;
  pitch?: number;
  preservePitch?: boolean;
  volume?: number;
  voiceName?: string;
  gender?: "auto" | "female" | "male";
  lang?: string;
  onStart?: () => void;
  onEnd?: () => void;
  onBoundary?: (charIndex: number, charLength: number) => void;
  onError?: (error: string) => void;
}

export type VoiceGender = "female" | "male" | "neutral";

export interface CategorizedVoice {
  voice: SpeechSynthesisVoice;
  name: string;
  lang: string;
  gender: VoiceGender;
  isOnlineOrNatural?: boolean;
}

/**
 * Infer gender from voice name, identifier, and characteristics
 */
export function detectVoiceGender(voice: SpeechSynthesisVoice): VoiceGender {
  const name = (voice.name || "").toLowerCase();
  const uri = (voice.voiceURI || "").toLowerCase();
  const lang = (voice.lang || "").toLowerCase();
  const fullText = `${name} ${uri} ${lang}`;

  // Explicit URI / Name gender flags
  if (
    uri.includes("#male") ||
    uri.includes("-male") ||
    uri.includes("_male") ||
    uri.includes(":male") ||
    name.includes(" male") ||
    name.includes("(male)") ||
    name.includes("[male]") ||
    name.includes("男声") ||
    name.includes("男音") ||
    name.includes("男")
  ) {
    if (!name.includes("female") && !uri.includes("female") && !name.includes("女")) {
      return "male";
    }
  }

  if (
    uri.includes("#female") ||
    uri.includes("-female") ||
    uri.includes("_female") ||
    uri.includes(":female") ||
    name.includes(" female") ||
    name.includes("(female)") ||
    name.includes("[female]") ||
    name.includes("女声") ||
    name.includes("女音") ||
    name.includes("女")
  ) {
    return "female";
  }

  // Chinese & English explicit male keywords
  const maleKeywords = [
    "kangkang",
    "kang-kang",
    "康康",
    "yunxi",
    "云希",
    "雲希",
    "yunyang",
    "云扬",
    "雲揚",
    "yunjian",
    "云健",
    "雲健",
    "yunfeng",
    "云枫",
    "雲楓",
    "yunhao",
    "云浩",
    "雲浩",
    "yunze",
    "云泽",
    "雲澤",
    "yunye",
    "云野",
    "雲野",
    "yunxia",
    "云夏",
    "yunbiao",
    "云标",
    "yunjhe",
    "yun-jhe",
    "云哲",
    "zhiwei",
    "智伟",
    "智偉",
    "danny",
    "丹尼",
    "wanlung",
    "wan-lung",
    "雲龍",
    "云龙",
    "limu",
    "li-mu",
    "力姆",
    "立木",
    "guoliang",
    "国良",
    "國良",
    "chao",
    "超",
    "qiang",
    "强",
    "強",
    "male",
    "siri_zh-cn_male",
    "siri_zh-tw_male",
    "siri_zh-hk_male",
    "siri_en_male",
    "guy",
    "david",
    "mark",
    "george",
    "daniel",
    "alex",
    "fred",
    "oliver",
    "brian",
    "arthur",
    "ryan",
    "thomas",
    "christopher",
    "eric",
    "steffan",
    "liam",
    "noah",
    "james",
    "lucas",
    "william",
    "henry",
    "benjamin",
    "wavenet-b",
    "wavenet-d",
    "wavenet-j",
    "neural2-b",
    "neural2-d",
    "neural2-j",
    "standard-b",
    "standard-d",
    "standard-j",
    "voice 1",
    "voice 3",
  ];

  // Chinese & English explicit female keywords
  const femaleKeywords = [
    "xiaoxiao",
    "晓晓",
    "曉曉",
    "xiaoyi",
    "晓伊",
    "曉伊",
    "xiaoni",
    "晓妮",
    "曉妮",
    "xiaohan",
    "晓涵",
    "曉涵",
    "xiaomo",
    "晓墨",
    "曉墨",
    "xiaorui",
    "晓睿",
    "曉睿",
    "xiaoxuan",
    "晓萱",
    "曉萱",
    "xiaoyan",
    "晓颜",
    "曉顏",
    "xiaoyou",
    "晓悠",
    "曉悠",
    "xiaozhen",
    "晓甄",
    "曉甄",
    "huihui",
    "慧慧",
    "yaoyao",
    "瑶瑶",
    "瑤瑤",
    "ting-ting",
    "tingting",
    "婷婷",
    "meijia",
    "mei-jia",
    "美佳",
    "sinji",
    "sin-ji",
    "善怡",
    "meilin",
    "美林",
    "zhiyu",
    "智宇",
    "hanhan",
    "涵涵",
    "yating",
    "雅婷",
    "hsiaochen",
    "晓臻",
    "hsiaoyu",
    "晓雨",
    "hiumaan",
    "晓曼",
    "hiugaai",
    "晓佳",
    "yushu",
    "玉舒",
    "lili",
    "丽丽",
    "莉莉",
    "female",
    "siri_zh-cn_female",
    "siri_zh-tw_female",
    "siri_zh-hk_female",
    "siri_en_female",
    "samantha",
    "victoria",
    "karen",
    "moira",
    "fiona",
    "tessa",
    "veena",
    "jenny",
    "aria",
    "sonia",
    "libby",
    "natasha",
    "ava",
    "emma",
    "olivia",
    "susan",
    "zari",
    "cora",
    "amber",
    "hazel",
    "serena",
    "joana",
    "eva",
    "anna",
    "linda",
    "mary",
    "helen",
    "sarah",
    "clara",
    "alice",
    "wavenet-a",
    "wavenet-c",
    "wavenet-e",
    "wavenet-f",
    "neural2-a",
    "neural2-c",
    "neural2-e",
    "neural2-f",
    "standard-a",
    "standard-c",
    "standard-e",
    "standard-f",
    "voice 2",
    "voice 4",
  ];

  // Check male match
  for (const m of maleKeywords) {
    if (fullText.includes(m.toLowerCase())) {
      return "male";
    }
  }

  // Check female match
  for (const f of femaleKeywords) {
    if (fullText.includes(f.toLowerCase())) {
      return "female";
    }
  }

  return "female"; // Default standard TTS voice bias if undetermined
}

class MandarinSpeechSynthesizer {
  private synth: SpeechSynthesis | null = null;
  private currentUtterance: SpeechSynthesisUtterance | null = null;
  private voices: SpeechSynthesisVoice[] = [];

  constructor() {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      this.synth = window.speechSynthesis;
      this.loadVoices();
      if (this.synth.onvoiceschanged !== undefined) {
        this.synth.onvoiceschanged = () => this.loadVoices();
      }
    }
  }

  private loadVoices() {
    if (!this.synth) return;
    this.voices = this.synth.getVoices();
  }

  public getMandarinVoices(): SpeechSynthesisVoice[] {
    if (!this.synth) return [];
    const all = this.synth.getVoices();
    // Filter for Chinese / Mandarin voices (zh-CN, zh-TW, zh-HK, zh, cmn, yue)
    const zhVoices = all.filter(
      (v) =>
        v.lang.toLowerCase().includes("zh") ||
        v.lang.toLowerCase().includes("cmn") ||
        v.lang.toLowerCase().includes("yue") ||
        v.name.toLowerCase().includes("chinese") ||
        v.name.toLowerCase().includes("mandarin") ||
        v.name.includes("普通话") ||
        v.name.includes("國語") ||
        v.name.includes("中文")
    );

    if (zhVoices.length > 0) return zhVoices;
    return all; // Fallback to all if browser returns empty initial list
  }

  public getEnglishVoices(): SpeechSynthesisVoice[] {
    if (!this.synth) return [];
    const all = this.synth.getVoices();
    // Filter for English voices (en-US, en-GB, en-AU, etc.)
    const enVoices = all.filter(
      (v) =>
        v.lang.toLowerCase().startsWith("en") ||
        v.name.toLowerCase().includes("english") ||
        v.name.toLowerCase().includes("us") ||
        v.name.toLowerCase().includes("uk") ||
        v.name.toLowerCase().includes("samantha") ||
        v.name.toLowerCase().includes("daniel") ||
        v.name.toLowerCase().includes("alex") ||
        v.name.toLowerCase().includes("david") ||
        v.name.toLowerCase().includes("zira") ||
        v.name.toLowerCase().includes("jenny") ||
        v.name.toLowerCase().includes("guy")
    );

    if (enVoices.length > 0) return enVoices;
    return all;
  }

  /**
   * Find the best voice matching language, optional specific voice name, and gender preference
   */
  public selectBestVoice(
    lang: "zh" | "en",
    voiceName?: string,
    gender: "auto" | "female" | "male" = "auto"
  ): SpeechSynthesisVoice | null {
    const available = lang === "zh" ? this.getMandarinVoices() : this.getEnglishVoices();
    if (!available || available.length === 0) return null;

    // 1. If explicit voice name requested, find it
    if (voiceName) {
      const exact = available.find((v) => v.name === voiceName);
      if (exact) return exact;
    }

    // 2. If specific gender requested (male / female), filter by detected gender
    if (gender && gender !== "auto") {
      const genderMatches = available.filter((v) => detectVoiceGender(v) === gender);
      if (genderMatches.length > 0) {
        // Prefer natural / online or standard localized voices
        const preferred = genderMatches.find(
          (v) =>
            v.name.toLowerCase().includes("natural") ||
            v.name.toLowerCase().includes("neural") ||
            (lang === "zh"
              ? v.lang.toLowerCase() === "zh-cn" || v.lang.toLowerCase().startsWith("zh_cn")
              : v.lang.toLowerCase() === "en-us" || v.lang.toLowerCase().startsWith("en_us"))
        );
        return preferred || genderMatches[0];
      }
    }

    // 3. General default preference
    if (lang === "zh") {
      const zhCN = available.find(
        (v) => v.lang.toLowerCase() === "zh-cn" || v.lang.toLowerCase().startsWith("zh_cn")
      );
      return zhCN || available[0];
    } else {
      const enUS = available.find(
        (v) =>
          v.lang.toLowerCase() === "en-us" ||
          v.lang.toLowerCase().startsWith("en_us") ||
          v.lang.toLowerCase().startsWith("en-gb") ||
          v.lang.toLowerCase().startsWith("en")
      );
      return enUS || available[0];
    }
  }

  public speak(text: string, options: SpeechSynthesisOptions = {}) {
    if (!this.synth) {
      options.onError?.("Speech synthesis is not supported in this browser.");
      return;
    }

    try {
      if (this.synth.speaking || this.synth.pending) {
        this.synth.cancel();
      }
      if (this.synth.paused) {
        this.synth.resume();
      }
    } catch {
      // Ignore cleanup error
    }

    const cleanText = text ? text.trim() : "";
    if (!cleanText) {
      options.onEnd?.();
      return;
    }

    const utterance = new SpeechSynthesisUtterance(cleanText);
    const chosenGender = options.gender || "auto";

    // Pick chosen or best Mandarin voice
    const matchedVoice = this.selectBestVoice("zh", options.voiceName, chosenGender);
    if (matchedVoice) {
      utterance.voice = matchedVoice;
      utterance.lang = matchedVoice.lang || "zh-CN";
    } else {
      utterance.lang = "zh-CN";
    }

    // Compute effective pitch and rate for male / female / auto
    const basePitch = options.pitch ?? 1.0;
    const baseRate = options.rate ?? 1.0;

    const isNativeMale = matchedVoice ? detectVoiceGender(matchedVoice) === "male" : false;
    const isNativeFemale = matchedVoice ? detectVoiceGender(matchedVoice) === "female" : true;

    if (chosenGender === "male") {
      if (isNativeMale) {
        // Native male voice present
        utterance.pitch = Math.max(0.6, basePitch * 0.95);
        utterance.rate = baseRate;
      } else {
        // Fallback acoustic formant shifting to produce a distinct, resonant male voice
        utterance.pitch = Math.max(0.4, basePitch * 0.68);
        utterance.rate = Math.max(0.5, baseRate * 0.94);
      }
    } else if (chosenGender === "female") {
      if (isNativeFemale) {
        utterance.pitch = Math.min(1.4, basePitch * 1.05);
        utterance.rate = baseRate;
      } else {
        utterance.pitch = Math.min(1.5, basePitch * 1.18);
        utterance.rate = baseRate;
      }
    } else {
      // Auto
      utterance.pitch = basePitch;
      utterance.rate = baseRate;
    }

    // Pitch Preservation for half-speed playback (rate <= 0.5x) or when preservePitch is enabled
    // Maintains natural acoustic pitch and Mandarin tone contours (1st–4th tones), preventing
    // unnatural pitch sag, sub-harmonic distortion, or muddy bass drop at 0.5x speed.
    const shouldPreservePitch = options.preservePitch ?? true;
    if (shouldPreservePitch && baseRate <= 0.55) {
      if (chosenGender === "male") {
        utterance.pitch = Math.max(0.85, Math.min(1.05, utterance.pitch * 1.15));
      } else if (chosenGender === "female") {
        utterance.pitch = Math.max(1.0, Math.min(1.2, utterance.pitch));
      } else {
        utterance.pitch = Math.max(1.0, basePitch);
      }
    }

    utterance.volume = options.volume ?? 1.0;

    let hasCompleted = false;
    utterance.onstart = () => {
      if (this.currentUtterance !== utterance) return;
      options.onStart?.();
    };

    utterance.onend = () => {
      if (hasCompleted || this.currentUtterance !== utterance) return;
      hasCompleted = true;
      this.currentUtterance = null;
      options.onEnd?.();
    };

    utterance.onerror = (e) => {
      if (hasCompleted || this.currentUtterance !== utterance) return;
      hasCompleted = true;
      this.currentUtterance = null;
      if (e.error === "canceled" || e.error === "interrupted") return;
      options.onError?.(e.error || "Speech synthesis error occurred.");
    };

    utterance.onboundary = (e) => {
      if (this.currentUtterance !== utterance) return;
      options.onBoundary?.(e.charIndex, e.charLength || 1);
    };

    this.currentUtterance = utterance;
    try {
      this.synth.speak(utterance);
      if (this.synth.paused) {
        this.synth.resume();
      }
    } catch (e: any) {
      options.onError?.(e?.message || "Speech synthesis failed");
    }
  }

  public speakEnglish(text: string, options: SpeechSynthesisOptions = {}) {
    if (!this.synth) {
      options.onError?.("Speech synthesis is not supported in this browser.");
      return;
    }

    try {
      if (this.synth.speaking || this.synth.pending) {
        this.synth.cancel();
      }
      if (this.synth.paused) {
        this.synth.resume();
      }
    } catch {
      // Ignore cleanup error
    }

    const cleanText = text ? text.trim() : "";
    if (!cleanText) {
      options.onEnd?.();
      return;
    }

    const utterance = new SpeechSynthesisUtterance(cleanText);
    const chosenGender = options.gender || "auto";

    // Pick chosen or best English voice
    const matchedVoice = this.selectBestVoice("en", options.voiceName, chosenGender);
    if (matchedVoice) {
      utterance.voice = matchedVoice;
      utterance.lang = matchedVoice.lang || "en-US";
    } else {
      utterance.lang = "en-US";
    }

    // Compute effective pitch and rate (defaults to 1.0x standard natural speed unless explicitly requested)
    const basePitch = options.pitch ?? 1.0;
    utterance.rate =
      typeof options.rate === "number" && Number.isFinite(options.rate)
        ? Math.max(0.5, Math.min(2.0, options.rate))
        : 1.0;

    const isNativeMale = matchedVoice ? detectVoiceGender(matchedVoice) === "male" : false;
    const isNativeFemale = matchedVoice ? detectVoiceGender(matchedVoice) === "female" : true;

    if (chosenGender === "male") {
      if (isNativeMale) {
        utterance.pitch = Math.max(0.6, basePitch * 0.95);
      } else {
        utterance.pitch = Math.max(0.4, basePitch * 0.70);
      }
    } else if (chosenGender === "female") {
      if (isNativeFemale) {
        utterance.pitch = Math.min(1.4, basePitch * 1.05);
      } else {
        utterance.pitch = Math.min(1.5, basePitch * 1.18);
      }
    } else {
      utterance.pitch = basePitch;
    }

    utterance.volume = options.volume ?? 1.0;

    let hasCompleted = false;
    utterance.onstart = () => {
      if (this.currentUtterance !== utterance) return;
      options.onStart?.();
    };

    utterance.onend = () => {
      if (hasCompleted || this.currentUtterance !== utterance) return;
      hasCompleted = true;
      this.currentUtterance = null;
      options.onEnd?.();
    };

    utterance.onerror = (e) => {
      if (hasCompleted || this.currentUtterance !== utterance) return;
      hasCompleted = true;
      this.currentUtterance = null;
      if (e.error === "canceled" || e.error === "interrupted") return;
      options.onError?.(e.error || "Speech synthesis error occurred.");
    };

    utterance.onboundary = (e) => {
      if (this.currentUtterance !== utterance) return;
      options.onBoundary?.(e.charIndex, e.charLength || 1);
    };

    this.currentUtterance = utterance;
    try {
      this.synth.speak(utterance);
      if (this.synth.paused) {
        this.synth.resume();
      }
    } catch (e: any) {
      options.onError?.(e?.message || "Speech synthesis failed");
    }
  }

  public pause() {
    if (this.synth && this.synth.speaking) {
      this.synth.pause();
    }
  }

  public resume() {
    if (this.synth && this.synth.paused) {
      this.synth.resume();
    }
  }

  public stop() {
    if (this.synth) {
      try {
        this.synth.cancel();
        if (this.synth.paused) {
          this.synth.resume();
        }
      } catch {
        // Ignore
      }
      this.currentUtterance = null;
    }
  }

  public isSpeaking(): boolean {
    return !!(this.synth && this.synth.speaking);
  }

  public isPaused(): boolean {
    return !!(this.synth && this.synth.paused);
  }
}

export const ttsEngine = new MandarinSpeechSynthesizer();
