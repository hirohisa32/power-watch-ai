import { jaegerLanguageQa } from "@/lib/audio/jaeger-language-qa";
import type { LocalizedScript } from "./localization";
import type { FinalRenderInput } from "./types";

// Only for the approved V20 development run after its automated drafts
// failed factual validation. All entries still pass the same independent review.
const scenes = [
  ["9ac9f7e8-bc24-44ef-a30a-2f79379ca138", "", "", null, null, "", "", null, null],
  ["2ea559af-2a44-42a0-9c79-631de64e141f",
    "In 1945, LeCoultre created a landmark of postwar watchmaking: Calibre 478.",
    "1945 / CALIBRE 478", "1945", null,
    "1945年，勒库尔特打造了战后制表史上的一枚名作：478机芯。",
    "1945年／478机芯", "1945年", null],
  ["791797ce-edb9-408c-9326-f2e8fd16f01d",
    "Its roots lie in the precision of the 450. The beauty of its mechanics carried into the later calibre.",
    "CALIBRE 450 → 478", null, null,
    "它的源头，是追求精准的450机芯。机械之美延续到了后来的名作。",
    "450机芯 → 478机芯", null, null],
  ["774a8a35-2039-4ba9-8dc9-a8458bbab98e",
    "A swan-neck regulator. A gold chaton.", "SWAN-NECK / GOLD CHATON", null, null,
    "鹅颈微调，金质宝石套筒。", "鹅颈微调／金质宝石套筒", null, null],
  ["b529b151-a7af-4e18-b10f-b31680325e61",
    "This watch wears a French case in 18-karat gold.", "18K PINK GOLD / FRENCH CASE", null, "France",
    "这枚腕表配有18K金法国表壳。", "18K玫瑰金／法国表壳", null, "法国"],
  ["e5b0a7db-1195-4cba-8f20-fe63b924f0c0",
    "France had its own rule: imported watches had to show their country of origin.",
    "FRENCH MARKET", "1940s", "France",
    "法国市场有一项特别规定：进口腕表必须标明原产国。",
    "法国市场", "1940年代", "法国"],
  ["6497347c-4ba3-41ec-8a6a-f347edab7085",
    "The case hallmark also tells us where it came from.", "FRENCH HALLMARK", null, null,
    "表壳上的印记，也诉说着它的来处。", "法国鉴定印记", null, null],
  ["e34461d3-2859-4648-aea7-530336b61bdf",
    "Craftsmen moved from France to Geneva. Their story helped lay the foundations of Swiss watchmaking.",
    "FRANCE → GENEVA", "Late 16th century", "From France to Geneva",
    "工匠从法国来到日内瓦。他们的历史为瑞士制表业奠定了基础。",
    "法国 → 日内瓦", "16世纪末", "从法国到日内瓦"],
  ["89c0eaf6-472d-4bbe-9b52-895ee5372262",
    "FAB SUISSE marks a watch delivered to France.", "FAB SUISSE", null, null,
    "FAB SUISSE，是这枚腕表曾送往法国的印记。", "FAB SUISSE", null, null],
  ["c82e1d2b-5dca-44c7-ae73-8eeb805229ce",
    "Clous de Paris, shifting in character as it catches the light.", "CLOUS DE PARIS", null, null,
    "巴黎钉纹，随着光线而变幻。", "巴黎钉纹", null, null],
  ["f270e179-b739-4a18-94ce-630bac60b7f3",
    "Calibre 478. A French case. The history of two countries.", "JAEGER-LECOULTRE", null, null,
    "名作478机芯，法国表壳，两国的历史。", "积家", null, null],
  ["4611714e-bd4f-431c-8e6c-53a81c6602f7",
    "It all lives on in this remarkable Jaeger-LeCoultre.", "A PIECE OF HISTORY", null, null,
    "这一切，都凝结在这枚别具意义的积家腕表中。", "一段历史", null, null],
] as const;

export function jaegerV20ReviewDraft(input: FinalRenderInput): LocalizedScript | undefined {
  if (input.localization?.developmentValidation !== true ||
    (input.localization.translationGateRevision !== 3 && input.localization.translationGateRevision !== 4) ||
    input.localization.sourceRenderId !== jaegerLanguageQa.sourceRenderId ||
    input.language === "ja") return;
  if (input.scenes.length !== scenes.length ||
    input.scenes.some((scene, index) => scene.sceneId !== scenes[index][0] || scene.dialogue?.length))
    throw new Error("LOCALIZATION_SCENE_MISMATCH");
  return {
    scenes: scenes.map(([sceneId, enNarration, enSubtitle, enYear, enLocation, zhNarration, zhSubtitle, zhYear, zhLocation]) => {
      const [narration, subtitle, year, location] = input.language === "en"
        ? [enNarration, enSubtitle, enYear, enLocation]
        : [zhNarration, zhSubtitle, zhYear, zhLocation];
      return { sceneId, narration, subtitle, year, location, dialogue: [], omittedExcerpts: [] };
    }),
  };
}
