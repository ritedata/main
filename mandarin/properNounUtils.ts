import { CHINESE_SURNAMES, TITLE_SUFFIXES } from "./mandarinDictionary";
import { Sentence, StarredSentence } from "../types";

/**
 * Checks if a sentence is marked as muted.
 * Muted sentences are completely barred and disqualified universally across all quiz modes.
 */
export function isSentenceMuted(sentence?: Sentence | StarredSentence | any): boolean {
  if (!sentence) return false;
  return Boolean(
    sentence.isMuted === true ||
    sentence.isMuted === "true" ||
    sentence.is_muted === true ||
    sentence.is_muted === "true" ||
    sentence.muted === true ||
    sentence.muted === "true"
  );
}

/**
 * Filters out all muted sentences from a sentence list.
 */
export function filterUnmutedSentences<T extends Sentence | StarredSentence | any>(sentences: T[]): T[] {
  if (!Array.isArray(sentences)) return [];
  return sentences.filter((s) => !isSentenceMuted(s));
}

/**
 * Checks if a sentence is flagged to be excluded from sentence quizzes.
 * Flagged sentences remain accessible for normal reading and MP3 playback on the Main screen,
 * but must not participate in any sentence quiz mode.
 */
export function isSentenceExcludedFromQuiz(sentence?: Sentence | StarredSentence | any): boolean {
  if (!sentence) return false;
  return Boolean(
    sentence.excludeFromQuiz === true ||
    sentence.excludeFromQuiz === "true" ||
    sentence.exclude_from_quiz === true ||
    sentence.exclude_from_quiz === "true" ||
    sentence.isQuizExcluded === true ||
    sentence.isQuizExcluded === "true"
  );
}

/**
 * Filters out both muted sentences and quiz-excluded sentences from a list.
 */
export function filterQuizEligibleSentences<T extends Sentence | StarredSentence | any>(sentences: T[]): T[] {
  if (!Array.isArray(sentences)) return [];
  return sentences.filter((s) => !isSentenceMuted(s) && !isSentenceExcludedFromQuiz(s));
}

// ============================================================================
// PROPER NOUNS: PEOPLE'S NAMES & PLACE NAMES EXCLUSION ENGINE
// ============================================================================

/**
 * Common Western & foreign transliterated personal names in Chinese.
 */
export const TRANSLITERATED_PERSON_NAMES = new Set([
  "大卫", "玛丽", "约翰", "保罗", "汤姆", "安娜", "杰克", "彼得", "麦克", "艾米",
  "丽莎", "威廉", "理查德", "爱丽丝", "查理", "露西", "海伦", "山姆", "鲍勃", "马克",
  "凯文", "乔治", "亨利", "哈利", "史密斯", "约翰逊", "布朗", "戴维斯", "米勒", "威尔逊",
  "泰勒", "安德森", "托马斯", "马丁", "怀特", "哈里斯", "克拉克", "刘易斯", "罗宾逊", "沃克",
  "霍尔", "艾伦", "赖特", "斯科特", "格林", "贝克", "亚当斯", "纳尔逊", "卡特", "米歇尔",
  "莎士比亚", "爱因斯坦", "牛顿", "达芬奇", "贝多芬", "莫扎特", "爱迪生", "达尔文", "高斯",
  "丘吉尔", "林肯", "华盛顿", "罗斯福", "拿破仑", "凯撒", "亚历山大", "亚里士多德", "柏拉图", "苏格拉底",
]);

/**
 * Common Chinese personal names frequently appearing in Mandarin language learning materials.
 */
export const CHINESE_PERSON_NAMES = new Set([
  "李明", "王芳", "张伟", "李伟", "王秀英", "李秀英", "张秀英", "王伟", "李强", "张敏",
  "李敏", "王静", "刘伟", "王磊", "李军", "张磊", "李娜", "王勇", "李勇", "张强",
  "王平", "李平", "张平", "小明", "小红", "小华", "小强", "小刚", "丁力", "丁云",
  "李友", "白英爱", "高文中", "王朋", "高小音", "张天明", "柯林", "林雪梅", "丽莎",
  "孔子", "老子", "庄子", "孟子", "孙子", "秦始皇", "汉武帝", "唐太宗", "康熙", "乾隆",
  "李白", "杜甫", "白居易", "苏轼", "苏东坡", "王维", "李清照", "辛弃疾", "陆游", "曹雪芹",
  "鲁迅", "老舍", "巴金", "茅盾", "朱自清", "冰心", "钱钟书",
]);

/**
 * Countries, sovereign states, and international territories.
 */
export const COUNTRY_NAMES = new Set([
  "中国", "美国", "英国", "法国", "德国", "日本", "韩国", "加拿大", "澳大利亚", "俄罗斯",
  "意大利", "西班牙", "新加坡", "马来西亚", "泰国", "越南", "印度", "巴西", "墨西哥", "阿根廷",
  "埃及", "南非", "新西兰", "荷兰", "瑞士", "瑞典", "挪威", "芬兰", "丹麦", "希腊",
  "葡萄牙", "爱尔兰", "奥地利", "比利时", "波兰", "土耳其", "菲律宾", "印度尼西亚", "朝鲜", "蒙古",
  "缅甸", "柬埔寨", "老挝", "巴基斯坦", "沙特阿拉伯", "阿联酋", "伊朗", "伊拉克", "乌克兰", "古巴",
  "智利", "秘鲁", "哥伦比亚", "委内瑞拉", "匈牙利", "捷克", "罗马尼亚", "保加利亚", "克罗地亚",
  "塞尔维亚", "斯洛伐克", "冰岛", "摩纳哥", "卢森堡", "以色列", "约旦", "黎巴嫩", "叙利亚", "卡塔尔",
  "科威特", "阿曼", "摩洛哥", "阿尔及利亚", "肯尼亚", "埃塞俄比亚", "尼日利亚", "加纳", "坦桑尼亚",
]);

/**
 * Major Chinese cities, provincial capitals, municipalities, and special administrative regions.
 */
export const CHINESE_CITIES_REGIONS = new Set([
  "北京", "上海", "广州", "深圳", "天津", "重庆", "香港", "澳门", "台湾", "南京",
  "杭州", "成都", "武汉", "西安", "苏州", "厦门", "青岛", "台北", "高雄", "沈阳",
  "大连", "哈尔滨", "长春", "济南", "郑州", "长沙", "福州", "南昌", "合肥", "昆明",
  "贵阳", "南宁", "海口", "三亚", "兰州", "西宁", "银川", "乌鲁木齐", "拉萨", "呼和浩特",
  "桂林", "洛阳", "开封", "扬州", "无锡", "宁波", "温州", "绍兴", "烟台", "威海",
  "珠海", "汕头", "佛山", "东莞", "中山", "大理", "丽江", "敦煌", "曲阜", "承德",
  "西双版纳", "张家界", "九寨沟", "黄山", "泰山", "华山", "衡山", "恒山", "嵩山", "峨眉山",
]);

/**
 * Chinese provinces and autonomous regions.
 */
export const CHINESE_PROVINCES = new Set([
  "广东", "江苏", "浙江", "四川", "山东", "河南", "河北", "湖南", "湖北", "福建",
  "云南", "陕西", "新疆", "西藏", "内蒙古", "广西", "宁夏", "青海", "甘肃", "贵州",
  "江西", "安徽", "山西", "辽宁", "吉林", "黑龙江", "海南", "台湾",
  "广东省", "江苏省", "浙江省", "四川省", "山东省", "河南省", "河北省", "湖南省", "湖北省", "福建省",
  "云南省", "陕西省", "新疆维吾尔自治区", "西藏自治区", "内蒙古自治区", "广西壮族自治区", "宁夏回族自治区",
  "青海省", "甘肃省", "贵州省", "江西省", "安徽省", "山西省", "辽宁省", "吉林省", "黑龙江省", "海南省",
]);

/**
 * Major international cities, world capitals, and world regions/continents.
 */
export const WORLD_PLACES = new Set([
  "伦敦", "巴黎", "纽约", "华盛顿", "东京", "首尔", "柏林", "悉尼", "莫斯科", "罗马",
  "马德里", "洛杉矶", "旧金山", "芝加哥", "温哥华", "多伦多", "墨尔本", "曼谷", "吉隆坡", "迪拜",
  "开罗", "新加坡", "新德里", "雅加达", "马尼拉", "孟买", "首尔", "大阪", "京都", "釜山",
  "日内瓦", "苏黎世", "维也纳", "布鲁塞尔", "阿姆斯特丹", "哥本哈根", "斯德哥尔摩", "奥斯陆", "赫尔辛基",
  "亚洲", "欧洲", "美洲", "非洲", "大洋洲", "北美洲", "南美洲", "南极洲",
  "太平洋", "大西洋", "印度洋", "北冰洋",
]);

/**
 * Geographic suffix characters indicating a specific place/locale.
 */
export const PLACE_SUFFIXES = ["国", "省", "市", "县", "区", "镇", "村", "路", "街", "道", "州", "海", "洋", "河", "江", "山", "岛"];

/**
 * Checks whether a vocabulary item is a Proper Noun (People's Name or Place Name).
 * Proper nouns are strictly barred from being tested as vocabulary cards across all quiz modes.
 *
 * @param word The Chinese Hanzi word/compound to test
 * @param meaning Optional English translation / definition
 * @param notes Optional notes, category, or tags
 * @param pinyin Optional pinyin representation
 * @returns boolean true if the item is identified as a Person's Name or Place Name
 */
export function isProperNoun(
  word: string,
  meaning?: string,
  notes?: string,
  pinyin?: string
): boolean {
  if (!word) return false;
  const cleanWord = word.trim();
  if (cleanWord.length === 0) return false;

  // 1. Direct match against known People's Names
  if (TRANSLITERATED_PERSON_NAMES.has(cleanWord) || CHINESE_PERSON_NAMES.has(cleanWord)) {
    return true;
  }

  // 2. Direct match against known Place Names
  if (
    COUNTRY_NAMES.has(cleanWord) ||
    CHINESE_CITIES_REGIONS.has(cleanWord) ||
    CHINESE_PROVINCES.has(cleanWord) ||
    WORLD_PLACES.has(cleanWord)
  ) {
    return true;
  }

  // 3. Prefix + Chinese Surname (e.g., 老王, 小李, 大张, 老陈, 小林)
  if (
    cleanWord.length === 2 &&
    (cleanWord[0] === "老" || cleanWord[0] === "小" || cleanWord[0] === "大") &&
    CHINESE_SURNAMES.has(cleanWord[1])
  ) {
    return true;
  }

  // 4. Surname + Title Suffix (e.g., 王老师, 李医生, 张总, 赵师傅, 钱校长, 陈经理, 孙教授)
  if (cleanWord.length >= 2 && cleanWord.length <= 5) {
    for (const surname of CHINESE_SURNAMES) {
      if (cleanWord.startsWith(surname)) {
        const rest = cleanWord.slice(surname.length);
        if (TITLE_SUFFIXES.includes(rest)) {
          return true;
        }
      }
    }
  }

  // 5. Notes / Category Tag Inspection
  const cleanNotes = (notes || "").toLowerCase();
  if (
    cleanNotes.includes("name") ||
    cleanNotes.includes("person") ||
    cleanNotes.includes("people") ||
    cleanNotes.includes("place") ||
    cleanNotes.includes("location") ||
    cleanNotes.includes("city") ||
    cleanNotes.includes("country") ||
    cleanNotes.includes("province") ||
    cleanNotes.includes("capital") ||
    cleanNotes.includes("人名") ||
    cleanNotes.includes("姓名") ||
    cleanNotes.includes("姓氏") ||
    cleanNotes.includes("地名") ||
    cleanNotes.includes("国家") ||
    cleanNotes.includes("城市") ||
    cleanNotes.includes("省份")
  ) {
    return true;
  }

  // 6. Definition / Meaning Inspection (English keywords indicating proper names or places)
  const cleanMeaning = (meaning || "").toLowerCase();
  if (
    /\b(person's name|name of a person|surname|given name|chinese name|family name|transliteration of|city in|province in|capital of|country in|place name|county in|district in|prefecture in|island in|mountain in|river in|state in)\b/i.test(
      cleanMeaning
    ) ||
    cleanMeaning.startsWith("name ") ||
    cleanMeaning.startsWith("name:") ||
    cleanMeaning.includes("人名") ||
    cleanMeaning.includes("地名")
  ) {
    return true;
  }

  // 7. Place name suffix with geographic indication (e.g. 某某市, 某某省, 某某国)
  if (cleanWord.length >= 2 && cleanWord.length <= 5) {
    const lastChar = cleanWord[cleanWord.length - 1];
    if (PLACE_SUFFIXES.includes(lastChar)) {
      if (
        cleanMeaning.includes("city") ||
        cleanMeaning.includes("province") ||
        cleanMeaning.includes("country") ||
        cleanMeaning.includes("district") ||
        cleanMeaning.includes("county") ||
        cleanMeaning.includes("mountain") ||
        cleanMeaning.includes("river") ||
        cleanMeaning.includes("island")
      ) {
        return true;
      }
    }
  }

  // 8. Pinyin capitalization heuristic (Proper nouns in standard pinyin begin with a capital letter)
  if (pinyin) {
    const trimmedPinyin = pinyin.trim();
    if (
      trimmedPinyin.length > 0 &&
      /^[A-ZĀÁǍÀĒÉĚÈĪÍǏÌŌÓǑÒŪÚǓÙÜǗǙǛ]/.test(trimmedPinyin)
    ) {
      // If pinyin is capitalized and meaning/character points to name or geography, classify as proper noun
      if (
        cleanMeaning.includes("name") ||
        cleanMeaning.includes("city") ||
        cleanMeaning.includes("country") ||
        cleanMeaning.includes("province") ||
        cleanMeaning.includes("state") ||
        cleanMeaning.includes("river") ||
        cleanMeaning.includes("mountain") ||
        CHINESE_SURNAMES.has(cleanWord[0]) ||
        cleanWord.length >= 2
      ) {
        return true;
      }
    }
  }

  return false;
}
