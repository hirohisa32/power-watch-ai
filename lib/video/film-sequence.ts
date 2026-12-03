import { ILLUSTRATION_STAGE } from "@/lib/image/illustration-review";
import { isFixedOpeningScene } from "@/lib/opening/policy";
import type { FilmContinuity } from "@/lib/storyboard/film-continuity";

type FilmScene = Parameters<typeof isFixedOpeningScene>[0] & {
  id: string;
  order: number;
  watchReference: boolean;
  filmContinuity?: FilmContinuity | null;
  selectedGenerationId: string | null;
  visualRelevanceStatus?: string | null;
  visualRelevanceScore?: number | null;
  characterId?: string | null;
};
type Generation = {
  id: string;
  sceneId: string;
  status: string;
  pipelineStage: string;
  outputObjectKey?: string | null;
};

export function filmHandoff<T extends Generation>(
  scene: FilmScene, scenes: readonly FilmScene[], generations: readonly T[], illustration: boolean,
): T | null {
  const cue = scene.filmContinuity?.incomingCue;
  const previous = scenes.find((item) => item.order === scene.order - 1);
  if (!cue || !previous || previous.watchReference || previous.filmContinuity?.outgoingCue !== cue)
    return null;
  return generations.find((generation) => generation.id === previous.selectedGenerationId &&
    generation.sceneId === previous.id && generation.status === "completed" && generation.outputObjectKey &&
    (!illustration || generation.pipelineStage === ILLUSTRATION_STAGE.videoApproved)) ?? null;
}

export function readyIllustrationScenes<T extends FilmScene>(
  scenes: readonly T[], generations: readonly Generation[],
) {
  // An attempted scene remains visible in review, even after rejection or failure.
  // The batch button only starts first attempts.
  const attempted = new Set(generations.map((generation) => generation.sceneId));
  const active = new Set(generations.filter((generation) => ["queued", "generating"].includes(generation.status))
    .map((generation) => generation.sceneId));
  const occupiedCharacters = new Set(scenes.filter((scene) => active.has(scene.id)).map((scene) => scene.characterId));
  return [...scenes].sort((a, b) => a.order - b.order).filter((scene) => {
    if (scene.watchReference || isFixedOpeningScene(scene) || attempted.has(scene.id) ||
      ["review", "ng"].includes(scene.visualRelevanceStatus ?? "") ||
      (scene.visualRelevanceScore != null && scene.visualRelevanceScore < 70) ||
      (scene.characterId && occupiedCharacters.has(scene.characterId)) ||
      (scene.filmContinuity?.entryMode === "continuous" && !filmHandoff(scene, scenes, generations, true)))
      return false;
    if (scene.characterId) occupiedCharacters.add(scene.characterId);
    return true;
  });
}
