// Project-specific model names remain literal in the prompt. This shared glossary
// catches substitutions for common brands, materials and movement terminology.
const glossary = [
  ["Patek Philippe", "パテック[・ ]?フィリップ", "百达翡丽", "百達翡麗"],
  ["Golden Ellipse", "ゴールデン[・ ]?エリプス", "金椭圆", "金橢圓"],
  ["Jaeger[- ]LeCoultre", "ジャガー[・ ]?ルクルト", "积家", "積家"],
  ["Rolex", "ロレックス", "劳力士", "勞力士"],
  ["Omega", "オメガ", "欧米茄", "歐米茄"],
  ["Vacheron Constantin", "ヴァシュロン[・ ]?コンスタンタン", "江诗丹顿", "江詩丹頓"],
  ["Audemars Piguet", "オーデマ[・ ]?ピゲ", "爱彼", "愛彼"],
  ["white gold", "ホワイトゴールド", "白[色]?金", "白K金"],
  ["yellow gold", "イエローゴールド", "黄金", "黃金"],
  ["rose gold", "pink gold", "ローズゴールド", "ピンクゴールド", "玫瑰金"],
  ["stainless steel", "ステンレス(?:スチール)?", "不锈钢", "不鏽鋼"],
  ["platinum", "プラチナ", "铂金", "鉑金"],
  ["titanium", "チタン", "钛(?:金属)?", "鈦(?:金屬)?"],
  ["quartz", "クォーツ", "石英"],
  ["(?:manual|hand)[- ](?:winding|wound)", "手巻き", "手动上链", "手動上鏈"],
  ["automatic(?: winding)?", "self[- ]winding", "自動巻き", "自动上链", "自動上鏈"],
  ["tourbillon", "トゥールビヨン", "陀飞轮", "陀飛輪"],
  ["perpetual calendar", "永久カレンダー", "万年历", "萬年曆"],
  ["Clous de Paris", "クルー?ド[・ ]?パリ", "巴黎钉纹", "巴黎釘紋"],
];

export const WATCH_FACT_INSTRUCTION =
  "Preserve brand and model proper names, exact reference and calibre identifiers, years and decades, sizes and units, metal and movement types, and watchmaking terminology. Keep digits and identifier punctuation as written; use digits for cited numbers. Do not add, substitute or infer any product claims. Shorten descriptive connective language first; do not omit protected product facts to fit the duration.";

const normalize = (value: string) => value.normalize("NFKC").replace(/[‐‑‒–]/gu, "-");

function numberFacts(value: string) {
  const normalized = normalize(value).replace(/\b(\d+)(?:st|nd|rd|th)(?=\s+centur(?:y|ies)\b)/giu, "$1");
  // Retain the identifier suffix, decimal part, and each joined identifier component.
  return new Set(
    (normalized.match(/\d+(?:,\d{3}(?!\d))*(?:\.\d+)?[A-Za-z]*(?:[-/]\d+[A-Za-z]*)*/gu) ?? [])
      .map((token) => token.replace(/(?<=\d),(?=\d{3}(?:\D|$))/gu, "").toLowerCase())
      .map((token) =>
        token.replace(/^(\d{4})s$/u, "$1").replace(/^(\d+(?:\.\d+)?)(?:mm|cm|k|ct)$/iu, "$1"),
      ),
  );
}

function termFacts(value: string) {
  return new Set(
    glossary.flatMap((aliases, index) => {
      const expression = aliases
        .map((alias) => (/^[a-z]/iu.test(alias) ? `\\b(?:${alias})\\b` : alias))
        .join("|");
      return new RegExp(expression, "iu").test(normalize(value)) ? [String(index)] : [];
    }),
  );
}

const units = [
  ["mm", "millimet(?:er|re)s?", "ミリ(?:メートル)?", "毫米"],
  ["cm", "centimet(?:er|re)s?", "センチ(?:メートル)?", "厘米"],
  ["k", "kt", "karats?", "carats?", "金", "开金", "開金"],
];

function measuredFacts(value: string) {
  const canonical = normalize(value);
  return new Set(
    units.flatMap((aliases, index) =>
      Array.from(
        canonical.matchAll(
          new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(?:-\\s*)?(?:${aliases.join("|")})(?![a-z0-9])`, "giu"),
        ),
        ([, amount]) => `${amount}:${index}`,
      ),
    ),
  );
}

function decadeFacts(value: string) {
  return new Set(
    Array.from(normalize(value).matchAll(/(\d{4})\s*(?:年代|s\b)/giu), ([, year]) => year),
  );
}

export function compareWatchFacts(source: string, output: string, allowOmissions = false) {
  const groups = [
    [numberFacts(source), numberFacts(output)],
    [measuredFacts(source), measuredFacts(output)],
    [termFacts(source), termFacts(output)],
    [decadeFacts(source), decadeFacts(output)],
  ];
  const changed = groups.some(([, actual], i) =>
    [...actual].some((fact) => !groups[i][0].has(fact)),
  );
  const omitted = groups.some(([original, actual]) =>
    [...original].some((fact) => !actual.has(fact)),
  );
  if (changed) return "changed" as const;
  if (omitted && !allowOmissions) return "omitted" as const;
  return "match" as const;
}

export function isOutputLanguage(text: string, language: "ja" | "en" | "zh") {
  const kana = /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text);
  const han = /\p{Script=Han}/u.test(text);
  if (language === "en") return /[a-z]/iu.test(text) && !kana && !han;
  if (language === "zh") return han && !kana;
  return kana || han;
}
