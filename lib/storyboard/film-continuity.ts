import { z } from "zod";

const direction = z.string().trim().min(2).max(380);
const cue = z.string().regex(/^[a-z0-9-]{1,48}$/);

export const filmContinuitySchema = z.object({
  purpose: direction,
  incomingCue: cue.nullable(),
  outgoingCue: cue.nullable(),
  entryMode: z.enum(["continuous", "editorial_cut", "new_sequence"]),
  startsWith: direction,
  endsWith: direction,
  action: direction,
  emotionIn: direction,
  emotionOut: direction,
  characterLook: direction.nullable(),
  productRelationship: direction,
  transition: direction,
  soundBridge: direction.nullable(),
  depiction: z.enum(["documented", "illustrative", "product_evidence"]),
  motionIntent: z.enum(["subject_action", "establishing", "detail", "product_evidence"]),
}).strict();

export type FilmContinuity = z.infer<typeof filmContinuitySchema>;

export function filmContinuityIssues(
  scenes: readonly { characterId?: string | null; watchReference: boolean; filmContinuity?: FilmContinuity | null }[],
) {
  const looks = new Map<string, string>();
  const issues: string[] = [];
  scenes.forEach((scene, index) => {
    const film = scene.filmContinuity;
    if (!film) return;
    const before = scenes[index - 1];
    if (film.incomingCue !== (before?.filmContinuity?.outgoingCue ?? null))
      issues.push(`Scene ${index + 1}: 前シーンとつながる合図が一致しません`);
    if (!scenes[index + 1] && film.outgoingCue)
      issues.push(`Scene ${index + 1}: 最終シーンの送り先は本編外です`);
    if (scenes[index + 1] && !film.outgoingCue)
      issues.push(`Scene ${index + 1}: 次シーンへの合図がありません`);
    if (film.entryMode === "continuous" && (!before || scene.watchReference || before.watchReference))
      issues.push(`Scene ${index + 1}: 実物写真を生成動画の連続参照には使えません`);
    if ((film.depiction === "product_evidence") !== scene.watchReference)
      issues.push(`Scene ${index + 1}: 実物写真と演出の指定が一致しません`);
    if ((film.motionIntent === "product_evidence") !== scene.watchReference ||
      (film.entryMode === "continuous" && film.motionIntent !== "subject_action"))
      issues.push(`Scene ${index + 1}: シーンの接続と映像化方式が一致しません`);
    if (scene.characterId) {
      const known = looks.get(scene.characterId);
      if (!film.characterLook || (known && known !== film.characterLook))
        issues.push(`Scene ${index + 1}: 同一人物の外見を揃えてください`);
      if (film.characterLook) looks.set(scene.characterId, film.characterLook);
    }
  });
  return issues;
}

export function filmKeyframeDirection(film: FilmContinuity | null | undefined) {
  if (!film) return "";
  return [
    `Narrative purpose: ${film.purpose}`,
    `Opening pose and blocking: ${film.startsWith}`,
    `Emotion at opening: ${film.emotionIn}`,
    `Product relationship: ${film.productRelationship}`,
    film.depiction === "illustrative" ? "Illustrative dramatization; do not imply an archival recording." : "",
  ].filter(Boolean).join(". ");
}
