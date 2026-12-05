import type { StoryboardDirector } from "@/lib/storyboard/director";
import type { StoryboardPersistence } from "@/lib/storyboard/repository";
import { buildStoryboardPrompt } from "@/lib/storyboard/prompt";
import { StoryboardValidationError, validateStoryboard } from "@/lib/storyboard/schema";
import { compareWatchFacts, isOutputLanguage } from "./watch-facts";

export type GenerateStoryboardInput = {
  projectId: string;
  script: string;
  style: "cinematic_real" | "animation";
  language: "ja" | "en" | "zh";
  targetDuration: number;
  finalDuration?: 60 | 90;
  assetLabels: string[];
  openingSelected?: boolean;
  endingSelected?: boolean;
};

export async function generateAndSaveStoryboard(
  input: GenerateStoryboardInput,
  director: StoryboardDirector,
  persistence: StoryboardPersistence,
) {
  const prompt = buildStoryboardPrompt(input);
  const generated = await director.generate(prompt);
  let storyboard;
  try {
    storyboard = validateStoryboard(generated.storyboard, input.targetDuration, input.assetLabels);
    if (input.language !== "ja" && /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(input.script)) {
      const speech = storyboard.scenes
        .flatMap((scene) => [scene.narration, ...scene.dialogue.map((line) => line.text)])
        .join(" ");
      if (!isOutputLanguage(speech, input.language))
        throw new StoryboardValidationError("選択言語のナレーションを確認できません", "translation_language");
      const comparison = compareWatchFacts(input.script, speech);
      if (comparison !== "match")
        throw new StoryboardValidationError("翻訳で商品情報が変わったか、省略されています",
          comparison === "changed" ? "translation_facts_changed" : "translation_facts_omitted");
      const metadata = storyboard.scenes.map((scene) => [scene.year, scene.location].filter(Boolean).join(" ")).join(" ");
      if (compareWatchFacts(input.script, metadata, true) !== "match")
        throw new StoryboardValidationError("画面表示の商品情報が原稿と異なります", "translation_facts_changed");
    }
  } catch (error) {
    const validationCode =
      error instanceof StoryboardValidationError ? error.code : "invalid_schema";
    await persistence.recordUsage({
      projectId: input.projectId,
      operation: `storyboard_generation_failed:${validationCode}`,
      usage: generated.usage,
    });
    throw error;
  }
  const saved = await persistence.replace({
    projectId: input.projectId,
    storyboard,
    usage: generated.usage,
  });
  return { ...saved, totalDuration: input.targetDuration, sceneCount: storyboard.scenes.length };
}
