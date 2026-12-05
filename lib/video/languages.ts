export const videoLanguages = ["ja", "en", "zh"] as const;
export type VideoLanguage = (typeof videoLanguages)[number];
export const languageLabels = { ja: "日本語", en: "英語", zh: "中国語（簡体字）" };
