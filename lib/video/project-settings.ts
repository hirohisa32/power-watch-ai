import { z } from "zod";
import { estimateVideoCost, providerDurationForScene } from "./cost";
import { sceneVisualMethod, type SceneVisualContext, type SceneVisualMethod } from "./scene-visual-method";

export const videoSettingsSchema = z
  .object({
    style: z.enum(["cinematic_real", "animation"]),
    targetDuration: z.union([z.literal(60), z.literal(90)]),
    openingAssetId: z.uuid().nullable(),
    endingAssetId: z.uuid().nullable(),
    bgmKey: z.string().min(1).max(300),
    narrationSubtitlesEnabled: z.boolean().optional(),
  })
  .strict();

export function retimeBody(durations: number[], target: number) {
  if (durations.reduce((sum, duration) => sum + duration, 0) === target) return durations;
  if (target < 3 * durations.length || target > 8 * durations.length) return null;
  const total = durations.reduce((sum, duration) => sum + duration, 0);
  const exact = durations.map((duration) => (duration * target) / total);
  const result = exact.map((duration) => Math.min(8, Math.max(3, Math.floor(duration))));
  let remainder = target - result.reduce((sum, duration) => sum + duration, 0);
  while (remainder !== 0) {
    const step = Math.sign(remainder);
    const candidates = result
      .map((duration, index) => ({ duration, index }))
      .filter(({ duration }) => (step > 0 ? duration < 8 : duration > 3))
      .sort((a, b) => step * (exact[b.index] - b.duration - (exact[a.index] - a.duration)));
    result[candidates[0].index] += step;
    remainder -= step;
  }
  return result;
}

export function estimateSceneBatch(
  scenes: (SceneVisualContext & { duration: number; animationMethod?: SceneVisualMethod })[],
  model: string,
  creditCostUsd: number,
  style: "cinematic_real" | "animation" = "cinematic_real",
) {
  const story = scenes.filter((scene) => !scene.watchReference);
  const estimates = story.filter((scene) => style !== "animation" ||
    (scene.animationMethod ?? sceneVisualMethod(scene, style)) === "runway")
    .map((scene) => estimateVideoCost(model, providerDurationForScene(scene.duration), creditCostUsd));
  return {
    storyCount: story.length,
    photoSceneCount: scenes.length - story.length,
    credits: estimates.some((item) => item.credits === null)
      ? null
      : estimates.reduce((sum, item) => sum + (item.credits ?? 0), 0),
    runwayUsd: estimates.some((item) => item.usd === null)
      ? null
      : estimates.reduce((sum, item) => sum + (item.usd ?? 0), 0),
  };
}
