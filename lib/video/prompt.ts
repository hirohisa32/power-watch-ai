import { illustrationSceneDirection } from "../image/prompt";
import type { FilmContinuity } from "../storyboard/film-continuity";

export type VideoPromptScene = {
  preset?: string;
  title?: string;
  visualDescription?: string;
  visualPrompt: string;
  camera: string;
  shotType: string;
  lighting: string;
  motion: string;
  colorMood: string;
  transition?: string;
  duration: number;
  watchReference: boolean;
  preferredAssetLabels: string[];
  referenceAvailable?: boolean;
  filmContinuity?: FilmContinuity | null;
};

const QUALITY_BY_PRESET: Record<string, string> = {
  Opening:
    "One deliberate reveal, tactile atmosphere, clean negative space for the POWER WATCH overlay.",
  HistoricalCharacter:
    "Keep one identifiable character, period-correct wardrobe and anatomy, with restrained documentary performance.",
  Racing:
    "One readable direction of travel, stable vehicle identity, controlled motion blur, period-correct track details.",
  WristShot:
    "Natural hand anatomy and one simple wrist gesture; keep the referenced watch face unobstructed and sharp.",
  WatchMacro:
    "Optically credible macro depth of field; preserve the referenced dial geometry and mechanical details without morphing.",
  ProductHero:
    "Immaculate luxury product composition, stable silhouette, accurate reflections, readable dial, no geometry drift.",
  Ending:
    "Confident final product hold with overlay-safe negative space and a restrained fade to black.",
};

export function buildVideoPrompt(
  scene: VideoPromptScene,
  style: "cinematic_real" | "animation",
  regenerationInstruction?: string,
) {
  const short = (value: string, max: number) => value.slice(0, max);
  const drawnScene = style === "animation" && !scene.watchReference;
  const sceneDirection = (value: string) => drawnScene ? illustrationSceneDirection(value) : value;
  const styleDirection =
    style === "animation" && !scene.watchReference
      ? "Preserve the approved drawing: tapered ink contours, matte gouache value planes, paper texture and simplified shapes in every frame. Move painted layers gently; no live-action texture, photorealism or 3D reconstruction."
      : style === "animation"
        ? "Premium cinematic animation; coherent materials and a restrained luxury finish."
        : "Photorealistic premium cinema; accurate materials and restrained luxury grading.";
  const productConstraint = scene.watchReference
    ? scene.referenceAvailable !== false
      ? `ORIGINAL PRODUCT EVIDENCE (${short(scene.preferredAssetLabels.join(", ") || "registered watch", 40)}). This scene is rendered by the non-generative product-photo pipeline. Never redraw, stylize, reconstruct, morph, fill, relabel or alter the watch.`
      : "No real watch reference is available. Do not invent a precise frontal watch or readable dial. Show only silhouette, partial detail, reflection, a dark reveal, a distant wrist, or environmental implication so product identity is not fabricated."
    : "Do not introduce readable logos, watermarks, captions, or interface text.";
  const presetQuality = scene.preset ? QUALITY_BY_PRESET[scene.preset] : undefined;
  const direction = [
    productConstraint,
    regenerationInstruction ? `Revision instruction: ${short(sceneDirection(regenerationInstruction), 100)}` : "",
    presetQuality,
    styleDirection,
    scene.filmContinuity && !scene.watchReference
      ? `Start: ${short(scene.filmContinuity.startsWith, 90)}. Action: ${short(scene.filmContinuity.action, 120)}. End: ${short(scene.filmContinuity.endsWith, 90)}. Emotion: ${short(scene.filmContinuity.emotionIn, 40)} to ${short(scene.filmContinuity.emotionOut, 40)}.`
      : "",
    `Camera: ${short(sceneDirection(scene.camera), 40)}; shot: ${short(sceneDirection(scene.shotType), 40)}; light: ${short(sceneDirection(scene.lighting), 40)}; motion: ${short(sceneDirection(scene.motion), 40)}; color: ${short(sceneDirection(scene.colorMood), 40)}; ${scene.duration} seconds.`,
    scene.transition ? `End transition: ${short(scene.transition, 48)}.` : "",
    scene.preset === "HistoricalCharacter"
      ? `Character key: ${short(`${scene.title ?? "recurring character"}; ${scene.visualDescription ?? ""}`, 80)}. Keep face, age, hair, build, wardrobe and palette identical.`
      : "",
    "Keep continuity. One controlled move; no flicker, warping, duplicate limbs, jump cuts, subtitles, title cards or scene labels.",
  ]
    .filter(Boolean)
    .join(" ");
  // Runway caps promptText at 1,000 UTF-16 units. Keep all control and product
  // identity clauses intact, then use the remaining budget for the visual prompt.
  const visualBudget = Math.max(0, 999 - direction.length);
  const visual = short(sceneDirection(scene.visualPrompt), visualBudget);
  if (style === "animation" && !scene.watchReference) return `${direction}${visual ? ` ${visual}` : ""}`.slice(0, 1000);
  return `${visual}${visual ? " " : ""}${direction}`.slice(0, 1000);
}
