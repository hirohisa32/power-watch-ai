import { describe, expect, it, vi } from "vitest";
import { buildNarrationScript } from "@/lib/audio/timing";
import { createAssSubtitles } from "@/lib/render/ass";
import { planLocalizedSpeech } from "@/lib/render/film-narration";
import {
  applyLocalizedScript,
  buildLocalizationInput,
  estimateLocalization,
} from "@/lib/render/localization";
import { buildFinalRenderInput } from "@/lib/render/plan";
import { compareWatchFacts } from "@/lib/storyboard/watch-facts";
import { generateAndSaveStoryboard } from "@/lib/storyboard/service";
import { evaluateStoryQuality } from "@/lib/storyboard/story-quality";
import { storyboardFixture } from "./fixtures/storyboard";

const source = buildFinalRenderInput({
  language: "ja",
  bgmKey: "approved",
  totalSceneCount: 2,
  openingAsset: {
    id: "opening",
    key: "brand",
    storagePath: "opening.mp4",
    duration: 15.072,
    width: 1080,
    height: 1920,
    fps: 30,
    hasAudio: true,
  },
  endingAsset: {
    id: "ending",
    key: "brand",
    storagePath: "ending.mp4",
    duration: 5,
    width: 1080,
    height: 1920,
    fps: 30,
    hasAudio: true,
    recommendedDuration: 4,
  },
  scenes: [
    {
      sceneId: "s1",
      generationId: "original-1",
      order: 1,
      duration: 24,
      preset: "HistoricalEvent",
      narration: "1968年のジュネーブ。時代は静かに動いていました。",
      subtitle: "1968年のジュネーブ。",
      year: "1968",
      location: "ジュネーブ",
      objectKey: "projects/source/scenes/street.mp4",
    },
    {
      sceneId: "s2",
      generationId: "original-2",
      order: 2,
      duration: 20,
      preset: "Ending",
      narration: "パテック・フィリップ Ref.3548、18金、35.5mm、Cal.23-300PM、手巻き。",
      subtitle: "Ref.3548 · Cal.23-300PM",
      year: null,
      location: null,
      objectKey: "projects/source/scenes/product.mp4",
      productPhotoId: "original-photo",
    },
  ],
});

const drafts = {
  en: [
    {
      sceneId: "s1",
      narration: "Geneva, 1968.",
      subtitle: "Geneva, 1968.",
      year: "1968",
      location: "Geneva",
      dialogue: [],
      omittedExcerpts: ["時代は静かに動いていました。"],
    },
    {
      sceneId: "s2",
      narration: "Patek Philippe Ref.3548, 18K, 35.5 mm, hand-wound Cal.23-300PM.",
      subtitle: "Ref.3548 · Cal.23-300PM",
      year: null,
      location: null,
      dialogue: [],
      omittedExcerpts: [],
    },
  ],
  zh: [
    {
      sceneId: "s1",
      narration: "1968年的日内瓦。",
      subtitle: "1968年的日内瓦。",
      year: "1968",
      location: "日内瓦",
      dialogue: [],
      omittedExcerpts: [],
    },
    {
      sceneId: "s2",
      narration: "百达翡丽 Ref.3548，18K金，35.5毫米，手动上链 Cal.23-300PM。",
      subtitle: "百达翡丽手动上链机芯与表壳的规格细节 Ref.3548",
      year: null,
      location: null,
      dialogue: [],
      omittedExcerpts: [],
    },
  ],
};

describe("localized versions of an approved film", () => {
  it("accepts a translated ordinal century without accepting a different century", () => {
    expect(compareWatchFacts("16世紀末", "Late 16th century")).toBe("match");
    expect(compareWatchFacts("16世紀末", "Late 17th century")).toBe("changed");
    expect(compareWatchFacts("キャリバー16TH", "Calibre 16")).toBe("changed");
  });

  it("checks Jaeger material claims against the same scene's approved title card", () => {
    const request = buildLocalizationInput(source, "jaeger-example", "zh", 73.012, true);
    request.scenes[1] = {
      ...request.scenes[1],
      narration: "この一本は、18金のフレンチケースをまといます。",
      subtitle: "18K PINK GOLD  /  FRENCH CASE",
      location: "フランス",
    };
    const translated = {
      ...drafts.zh[1],
      narration: "这枚腕表配有18K玫瑰金法国表壳。",
      subtitle: "18K玫瑰金｜法国表壳",
      location: "法国",
    };
    expect(applyLocalizedScript(request, { scenes: [drafts.zh[0], translated] }).scenes[1].narration)
      .toContain("18K玫瑰金");
    expect(() => applyLocalizedScript(request, {
      scenes: [drafts.zh[0], { ...translated, narration: translated.narration.replace("18K", "14K") }],
    })).toThrow("LOCALIZATION_FACTS_CHANGED");
  });

  it.each(["en", "zh"] as const)("preserves a legacy film's measured duration for %s QA", (language) => {
    const request = buildLocalizationInput(source, "legacy-v20", language, 73.012, true);
    const variant = applyLocalizedScript(request, { scenes: drafts[language] });
    expect(variant.totalDuration).toBe(73.012);
    expect(variant.requestedDuration).toBeUndefined();
    expect(variant.localization).toMatchObject({ developmentValidation: true, sourceRenderId: "legacy-v20" });
    expect(variant.scenes.map((scene) => scene.objectKey)).toEqual(source.scenes.map((scene) => scene.objectKey));
    expect(variant.endingAsset?.storagePath).toBe(source.endingAsset?.storagePath);
  });
  it.each([
    ["en", 60],
    ["en", 90],
    ["zh", 60],
    ["zh", 90],
  ] as const)(
    "uses the Japanese source assets and measured speech for %s at %i seconds",
    (language, target) => {
      const request = buildLocalizationInput(source, "base-render", language, target);
      const variant = applyLocalizedScript(request, { scenes: drafts[language] });
      expect(
        variant.scenes.map(({ objectKey, generationId, productPhotoId }) => [
          objectKey,
          generationId,
          productPhotoId,
        ]),
      ).toEqual(
        source.scenes.map(({ objectKey, generationId, productPhotoId }) => [
          objectKey,
          generationId,
          productPhotoId,
        ]),
      );
      expect(variant).toMatchObject({
        language,
        bgmKey: "approved",
        openingAsset: source.openingAsset,
        endingAsset: source.endingAsset,
        localization: {
          sourceRenderId: "base-render",
          sourceLanguage: "ja",
          targetSeconds: target,
        },
      });
      expect(
        variant.overlays.some((overlay) => overlay.secondary === drafts[language][0].location),
      ).toBe(true);
      const spoken = buildNarrationScript(
        variant.scenes.map((scene) => ({ ...scene, id: scene.sceneId })),
        language,
      );
      let timestamp = 0;
      const characters = Array.from(spoken);
      const starts = characters.map((character) => {
        timestamp += character === "\n" ? 0.35 : 0.065;
        return timestamp;
      });
      const timed = planLocalizedSpeech(
        variant,
        {
          characters,
          characterStartTimesSeconds: starts,
          characterEndTimesSeconds: starts.map((time) => time + 0.05),
          source: "provider",
        },
        Math.ceil((timestamp + 0.1) * 1000),
      );
      const body = timed.input.scenes.reduce((sum, scene) => sum + scene.duration, 0);
      expect(body + 15.072 + 4).toBeCloseTo(target, 6);
      expect(timed.subtitles.map((cue) => cue.text).join(" ")).toContain(
        language === "en" ? "Cal.23-300PM" : "Ref.3548",
      );
      const ass = createAssSubtitles({ ...timed.input, subtitles: timed.subtitles });
      if (language === "zh") {
        expect(ass).toContain("Noto Sans S Chinese");
        expect(ass).toContain("日内瓦");
        expect(ass).toContain("铭记时光");
        expect(ass).toContain("\\N");
      }
      expect(estimateLocalization(request, "gpt-6-sol", 0.1).totalUsd).toBeGreaterThan(0);
      expect(source.scenes[0].narration).toContain("ジュネーブ");
    },
  );

  it("distinguishes harmless compression, protected omission and mutation", () => {
    const request = buildLocalizationInput(source, "base-render", "en", 60);
    expect(
      applyLocalizedScript(request, { scenes: drafts.en }).localization.omittedDetails,
    ).toEqual([{ sceneId: "s1", sourceExcerpt: "時代は静かに動いていました。" }]);
    const change = (narration: string) => ({
      scenes: [drafts.en[0], { ...drafts.en[1], narration }],
    });
    expect(() =>
      applyLocalizedScript(request, change(drafts.en[1].narration.replace("3548", "3549"))),
    ).toThrow("LOCALIZATION_FACTS_CHANGED");
    expect(() =>
      applyLocalizedScript(request, change(drafts.en[1].narration.replace("35.5 mm, ", ""))),
    ).toThrow("LOCALIZATION_FACTS_OMITTED");
    expect(compareWatchFacts("手巻き、35.5mm、18金", "automatic, 35.5 cm, 18K")).toBe("changed");
  });

  it("stops when timestamps cannot fit the film without cutting speech", () => {
    const variant = applyLocalizedScript(buildLocalizationInput(source, "base-render", "en", 60), {
      scenes: drafts.en,
    });
    expect(() =>
      planLocalizedSpeech(
        variant,
        {
          source: "duration_fallback",
          characters: [],
          characterStartTimesSeconds: [],
          characterEndTimesSeconds: [],
        },
        65_000,
      ),
    ).toThrow("LOCALIZATION_NARRATION_TIMING");
  });

  it("scores equivalent story structure consistently across languages", () => {
    const phases = ["hook", "context", "reason", "evidence", "reveal", "payoff"];
    const scores = ["何が違う？", "What is different?", "有何不同？"].map((narration) =>
      evaluateStoryQuality(
        phases.map((phase, i) => ({
          storyPhase: phase,
          narration,
          watchReference: i >= 3,
          productPhotoRole: ["front", "movement", "hero"][i - 3],
        })),
      ),
    );
    expect(scores[0]).toEqual(scores[1]);
    expect(scores[1]).toEqual(scores[2]);
  });
});

it.each(["en", "zh"] as const)(
  "requests and validates a %s storyboard from a Japanese script using a mocked provider",
  async (language) => {
    const script = "1968年、パテック・フィリップ Ref.3548。";
    const fixture = storyboardFixture(60);
    fixture.scenes.forEach((scene, i) => {
      const letter = String.fromCharCode(65 + i);
      scene.narration =
        i === 0
          ? language === "en"
            ? "Patek Philippe Ref.3548 in 1968."
            : "1968年的百达翡丽 Ref.3548。"
          : language === "en"
            ? `A new chapter unfolds ${letter}.`
            : `新的篇章徐徐展开 ${letter}。`;
      scene.visualIntent = `Depict the narrated subject: ${scene.narration}`;
    });
    const generate = vi.fn(async () => ({
      storyboard: fixture,
      usage: {
        model: "mock",
        inputTokens: 10,
        cachedInputTokens: 0,
        outputTokens: 10,
        durationMs: 2,
        requestId: "mock",
      },
    }));
    const replace = vi.fn(async () => ({ storyboardId: "localized", version: 1 }));
    await generateAndSaveStoryboard(
      {
        projectId: "source",
        script,
        style: "animation",
        language,
        targetDuration: 60,
        assetLabels: [],
      },
      { generate },
      { recordUsage: vi.fn(), replace },
    );
    expect(generate).toHaveBeenCalledWith(
      expect.objectContaining({
        user: expect.stringContaining(script),
        system: expect.stringContaining(language === "en" ? "English" : "Simplified Chinese"),
      }),
    );
    expect(replace).toHaveBeenCalledOnce();
  },
);
