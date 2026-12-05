import { describe, expect, it } from "vitest";
import { jaegerLanguageQa } from "@/lib/audio/jaeger-language-qa";
import { jaegerV20ReviewDraft } from "@/lib/render/jaeger-v20-translation";
import { applyLocalizedScript, buildLocalizationInput } from "@/lib/render/localization";
import { buildFinalRenderInput } from "@/lib/render/plan";
import { planLocalizedSpeech } from "@/lib/render/film-narration";
import { buildNarrationScript } from "@/lib/audio/timing";

const approvedScenes = [
  ["9ac9f7e8-bc24-44ef-a30a-2f79379ca138",0.9227118644067797,"","",null,null],
  ["2ea559af-2a44-42a0-9c79-631de64e141f",5.536271186440678,"1945年、戦後の時計史に、ルクルトが生んだひとつの名機、キャリバー478。","1945  /  CALIBRE 478","1945年",null],
  ["791797ce-edb9-408c-9326-f2e8fd16f01d",6.458983050847458,"その源流には、精度を極めた450があります。機械の美は、後の名機にも受け継がれました。","CALIBRE 450  →  478",null,null],
  ["774a8a35-2039-4ba9-8dc9-a8458bbab98e",3.6908474576271186,"スワンネック緩急針、金のシャトン。","SWAN-NECK  /  GOLD CHATON",null,null],
  ["b529b151-a7af-4e18-b10f-b31680325e61",4.613559322033899,"この一本は、18金のフレンチケースをまといます。","18K PINK GOLD  /  FRENCH CASE",null,"フランス"],
  ["e5b0a7db-1195-4cba-8f20-fe63b924f0c0",6.458983050847458,"フランス市場では、輸入時計に原産国表示を求める独自の決まりがありました。","FRENCH MARKET","1940年代","フランス"],
  ["6497347c-4ba3-41ec-8a6a-f347edab7085",3.6908474576271186,"ケースの刻印も、その出自を語ります。","FRENCH HALLMARK",null,null],
  ["e34461d3-2859-4648-aea7-530336b61bdf",6.458983050847458,"フランスからジュネーブへ渡った職人たち。その歴史は、スイス時計産業の礎となりました。","FRANCE  →  GENEVA","16世紀末","フランスからジュネーブ"],
  ["89c0eaf6-472d-4bbe-9b52-895ee5372262",4.613559322033899,"FAB SUISSEは、フランスへ届けられた証です。","FAB SUISSE",null,null],
  ["c82e1d2b-5dca-44c7-ae73-8eeb805229ce",3.6908474576271186,"光を受けて表情を変える、クールド・パリ。","CLOUS DE PARIS",null,null],
  ["f270e179-b739-4a18-94ce-630bac60b7f3",3.6908474576271186,"名機478、フレンチケース、二国の歴史。","JAEGER-LECOULTRE",null,null],
  ["4611714e-bd4f-431c-8e6c-53a81c6602f7",4.613559322033886,"そのすべてを宿す、特別なジャガー・ルクルトです。","A PIECE OF HISTORY",null,null],
] as const;

const source = buildFinalRenderInput({
  language: "ja",
  bgmKey: "approved-bgm",
  totalSceneCount: approvedScenes.length,
  openingAsset: {
    id: "opening", key: "opening", storagePath: "opening.mp4", duration: 15.072,
    width: 1080, height: 1920, fps: 30, hasAudio: true,
  },
  endingAsset: {
    id: "ending", key: "ending", storagePath: "ending.mp4", duration: 5, recommendedDuration: 3.5,
    width: 1080, height: 1920, fps: 30, hasAudio: true,
  },
  scenes: approvedScenes.map(([sceneId, duration, narration, subtitle, year, location], index) => ({
    sceneId, duration, narration, subtitle, year, location,
    generationId: `original-${index}`, order: index + 1, preset: "HistoricalEvent",
    objectKey: `projects/approved/scenes/${index}.mp4`,
  })),
});

describe("Jaeger V20 prepared development translation", () => {
  it.each(["en", "zh"] as const)("passes the existing fact gate for %s", (language) => {
    const request = buildLocalizationInput(source, jaegerLanguageQa.sourceRenderId, language, 73.012, true);
    request.localization!.translationGateRevision = 3;
    const prepared = jaegerV20ReviewDraft(request);
    expect(prepared).toBeDefined();
    const result = applyLocalizedScript(request, prepared!);
    expect(result.totalDuration).toBe(73.012);
    expect(result.scenes.map((scene) => scene.objectKey)).toEqual(source.scenes.map((scene) => scene.objectKey));
    expect(result.bgmKey).toBe(source.bgmKey);
    expect(result.openingAsset).toEqual(source.openingAsset);
    expect(result.endingAsset).toEqual(source.endingAsset);
  });

  it("never supplies the prepared draft to a normal client render", () => {
    const request = buildLocalizationInput(source, jaegerLanguageQa.sourceRenderId, "en", 60);
    request.localization!.translationGateRevision = 3;
    expect(jaegerV20ReviewDraft(request)).toBeUndefined();
  });

  it("keeps the Chinese review corrections for the hallmark and the achieved precision of Calibre 450", () => {
    const request = buildLocalizationInput(source, jaegerLanguageQa.sourceRenderId, "zh", 73.012, true);
    request.localization!.translationGateRevision = 5;
    const prepared = jaegerV20ReviewDraft(request)!;
    expect(prepared.scenes[2].narration).toContain("将精度做到极致的450机芯");
    expect(prepared.scenes[6].subtitle).toBe("法国鉴定印记");
    expect(applyLocalizedScript(request, prepared).totalDuration).toBe(73.012);
  });

  it("fits the measured V20 English speech boundaries without altering the total or clipping the file", () => {
    const request = buildLocalizationInput(source, jaegerLanguageQa.sourceRenderId, "en", 73.012, true);
    request.localization!.translationGateRevision = 4;
    const translated = applyLocalizedScript(request, jaegerV20ReviewDraft(request)!);
    const boundaries = [
      [0, 7.68], [7.8, 14.56], [14.64, 17.84], [17.96, 21.44], [21.52, 26.24], [26.32, 29.36],
      [29.52, 35.52], [35.6, 38.56], [38.64, 42.48], [42.56, 48.16], [48.24, 51.52],
    ];
    const timed = translated.scenes.filter((scene) => scene.narration).flatMap((scene, i) => {
      const text = buildNarrationScript([{ ...scene, id: scene.sceneId }], "en").replace(/\s/gu, "");
      const [start, end] = boundaries[i];
      return [...text].map((character, j) => ({
        character, start: start + (j / text.length) * (end - start),
        end: start + ((j + 1) / text.length) * (end - start),
      }));
    });
    const result = planLocalizedSpeech(translated, {
      characters: timed.map((entry) => entry.character),
      characterStartTimesSeconds: timed.map((entry) => entry.start),
      characterEndTimesSeconds: timed.map((entry) => entry.end), source: "provider",
    }, 51490);
    expect(result.input.totalDuration).toBe(73.012);
    expect(result.edits).toHaveLength(11);
    expect(result.edits.at(-1)?.endMs).toBe(51490);
    expect(result.input.scenes.map((scene) => scene.objectKey)).toEqual(source.scenes.map((scene) => scene.objectKey));
  });
});
