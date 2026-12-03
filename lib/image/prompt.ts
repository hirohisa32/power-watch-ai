import { filmKeyframeDirection, type FilmContinuity } from "@/lib/storyboard/film-continuity";

type KeyframeScene = {
  order: number;
  preset: string;
  title: string;
  visualDescription: string;
  visualPrompt: string;
  camera: string;
  shotType: string;
  lighting: string;
  colorMood: string;
  year: string | null;
  location: string | null;
  historicalPeriod?: string | null;
  characterId?: string | null;
  filmContinuity?: FilmContinuity | null;
};

type ProjectStoryContext = {
  title: string;
  script: string;
};

export const ANIMATION_STYLE_BIBLE = [
  "WATCH STORY STUDIO editorial illustration v2: hand-crafted editorial drawing in ink and matte gouache on lightly textured paper throughout the frame",
  "tapered charcoal contours on the foreground silhouette, thinner selective interior lines, sparse hatching at occlusion edges",
  "two to four distinct painted value planes with brushed transitions; colored shadows and a small graphic highlight, no photographic gradients",
  "realistically proportioned adult faces with simplified noses, eyes and knuckles; closed mouths; fabric folds described by broad paint shapes",
  "period-correct architecture drawn in perspective with simplified painted planes and reduced background contrast; silhouettes separated by depth",
  "restrained ivory, charcoal and scene-specific muted accent; one motivated warm or cool light with a readable shadow shape; editorial negative space in 9:16",
  "readable drawing at thumbnail size; no live action, camera-captured texture, photographic skin pores, ray-traced gloss, 3D CG, chibi or game art",
].join(", ");

export const ILLUSTRATION_TECHNIQUE = [
  "Draw foreground edges with broken tapered charcoal strokes; use thinner interior strokes and leave distant contours partly open",
  "Block each object into a matte gouache midtone, a warm-lit plane and a cool shadow plane; use short dry-brush overlaps instead of soft lens gradients",
  "Put sparse hatch marks only at overlaps; drag a near-dry brush over the paper for small irregular pigment gaps",
  "Build the same simplified planes into skin, cloth, pavement and architecture; retain readable adult proportions and believable perspective",
].join(". ");

const PREVIOUS_STYLE_REFERENCE_DIRECTION =
  "If a technique study is supplied, use it only for stroke, edge, pigment, paper and separation of values. Do not copy its subject, palette, location, lighting direction or composition.";

export const STYLE_REFERENCE_DIRECTION =
  "The style study supplies stroke, edges, paint, color relationships, brushwork and shadow planes only. Its patches are samples of materials and rendering. Ignore their layout, subjects, identity, hair, wardrobe, accessories, locations, objects and buildings. Draw a single scene from the storyboard, with its own staging and palette. A separate character reference, when supplied, alone controls the approved character identity.";

export function illustrationSceneDirection(value: string) {
  return value
    .replace(/\b(?:never pure |non[- ]|avoid |no )?(?:photo[- ]?realism|photo[- ]?realistic|camera[- ]captured|live[- ]action)(?:\s+(?:style|look|footage|texture))?\b/giu, "drawn editorial illustration")
    .replace(/\b(?:restrained )?(?:cinematic )?historical[- ]documentary(?:\s+(?:style|look|finish))?/giu, "restrained historical editorial illustration")
    .replace(/(?:フォトリアリスティック|フォトリアル|写真のような|実写風|実写調|実写映像)(?:を避ける|にしない|ではない)?/gu, "手描きイラスト");
}

export const CINEMATIC_REAL_STYLE_BIBLE = [
  "premium cinematic documentary still photographed for a luxury watch film",
  "photorealistic people and environments, natural skin and hands, restrained period-authentic production design",
  "motivated practical light, subtle film grain, elegant depth, sophisticated archival color, vertical 9:16 composition",
  "mature and understated, never glossy stock photography, cheap AI imagery, fantasy, cartoon, game CG, or excessive 3D",
].join(", ");

export const CHARACTER_BIBLES = {
  CHAR_01:
    "same Omani man, age 52, calm authoritative expression, neatly trimmed dark beard with subtle grey, cream dishdasha, dark gold-trimmed bisht, ivory-and-sand Omani turban, medium build, closed mouth",
  CHAR_02:
    "same British luxury jeweller, age 54, composed expression, swept dark-grey hair, clean-shaven, charcoal three-piece 1970s suit, white shirt, muted burgundy tie, medium build, closed mouth",
} as const;

export type CharacterKey = keyof typeof CHARACTER_BIBLES | `film:${string}`;

function isGoldKhanjarStory(project: ProjectStoryContext) {
  return /gold\s*khanjar|khanjar|カンジャル|オマーン|oman/iu.test(
    `${project.title} ${project.script}`,
  );
}

export function characterBibleForProject(
  characterKey: CharacterKey,
  project: ProjectStoryContext,
  scene?: Pick<KeyframeScene, "location" | "year" | "historicalPeriod" | "filmContinuity">,
) {
  if (characterKey.startsWith("film:") && scene?.filmContinuity?.characterLook)
    return scene.filmContinuity.characterLook;
  if ((characterKey === "CHAR_01" || characterKey === "CHAR_02") && isGoldKhanjarStory(project))
    return CHARACTER_BIBLES[characterKey];
  const era =
    scene?.historicalPeriod ||
    scene?.year ||
    "the historically accurate period stated by the story";
  const location = scene?.location || "the location stated by the story";
  if (characterKey === "CHAR_02")
    return `same supporting historical professional, age 48 to 58, composed closed-mouth expression, restrained era-authentic clothing for ${era} in ${location}, consistent face, hair, build and wardrobe, no culturally unrelated dress`;
  return `same central historical watchmaking character, age 48 to 58, calm focused closed-mouth expression, restrained era-authentic clothing for ${era} in ${location}, consistent face, hair, build and wardrobe, no culturally unrelated dress`;
}

export function characterKeyForScene(
  scene: Pick<KeyframeScene, "preset" | "title" | "visualDescription"> &
    Partial<Pick<KeyframeScene, "visualPrompt" | "characterId" | "filmContinuity">>,
): CharacterKey | null {
  if (scene.filmContinuity) {
    return scene.characterId && scene.filmContinuity.characterLook ? `film:${scene.characterId}` : null;
  }
  const value = `${scene.title} ${scene.visualDescription}`.toLowerCase();
  if (/(anonymous|unidentified|back view|rear view|無名|匿名|後ろ姿|顔を見せない)/iu.test(value))
    return null;
  if (!scene.characterId && /\b(?:an anonymous (?:man|woman|adult|person)|anonymous adults of different generations)\b/iu.test(scene.visualPrompt ?? ""))
    return null;
  if (
    !/(character|人物|功労|国王|外交|職人|jeweller|asprey|london|英国|ロンドン)/i.test(value) &&
    scene.preset !== "HistoricalCharacter"
  )
    return null;
  return /(asprey|london|英国|ロンドン|jeweller|workshop|工房)/i.test(value)
    ? "CHAR_02"
    : "CHAR_01";
}

export function buildCharacterReferencePrompt(
  characterKey: CharacterKey,
  project: ProjectStoryContext = { title: "Gold Khanjar", script: "Oman Gold Khanjar" },
  scene?: Pick<KeyframeScene, "location" | "year" | "historicalPeriod" | "filmContinuity">,
  style: "animation" | "cinematic_real" = "animation",
) {
  return [
    style === "animation" ? ANIMATION_STYLE_BIBLE : CINEMATIC_REAL_STYLE_BIBLE,
    characterBibleForProject(characterKey, project, scene),
    "waist-up neutral character reference in the established story world, three-quarter view, hands relaxed and mostly out of frame, no speaking, no readable text, no logo, no watch, no jewellery product, vertical 9:16",
  ].join(". ");
}

export function buildAnimationKeyframePrompt(
  scene: KeyframeScene,
  characterKey: CharacterKey | null,
  project: ProjectStoryContext = { title: "Gold Khanjar", script: "Oman Gold Khanjar" },
  style: "animation" | "cinematic_real" = "animation",
  illustration: { styleReference?: boolean; explicitTechnique?: boolean; legacy?: boolean; previousReferencePolicy?: boolean } = {
    styleReference: true,
    explicitTechnique: true,
  },
) {
  const useIllustration = style === "animation";
  const sceneDirection = (value: string) =>
    useIllustration && !illustration.legacy ? illustrationSceneDirection(value) : value;
  return [
    useIllustration ? ANIMATION_STYLE_BIBLE : CINEMATIC_REAL_STYLE_BIBLE,
    useIllustration && illustration.styleReference
      ? illustration.previousReferencePolicy ? PREVIOUS_STYLE_REFERENCE_DIRECTION : STYLE_REFERENCE_DIRECTION
      : "",
    useIllustration && illustration.explicitTechnique ? ILLUSTRATION_TECHNIQUE : "",
    characterKey
      ? `Preserve the supplied ${characterKey} reference exactly: ${characterBibleForProject(characterKey, project, scene)}`
      : "No new identifiable lead character unless the story explicitly requires one",
    `Project story boundary: ${project.title}. Never import characters, clothing, geography, architecture, symbols, or visual language from another project.`,
    `Story scene ${scene.order}: ${scene.title}`,
    sceneDirection(scene.visualDescription),
    sceneDirection(scene.visualPrompt),
    filmKeyframeDirection(scene.filmContinuity),
    scene.filmContinuity?.entryMode === "continuous"
      ? "Use the supplied preceding shot's approved last frame for pose, gaze, screen position, camera axis and light continuity."
      : "",
    style === "animation" ? "Interpret the shot and lighting notes as painting composition only. All subjects and backgrounds remain visibly drawn in ink and matte gouache; never simulate live-action footage." : "",
    `Camera: ${sceneDirection(scene.camera)}; shot: ${sceneDirection(scene.shotType)}; lighting: ${sceneDirection(scene.lighting)}; palette: ${sceneDirection(scene.colorMood)}`,
    scene.year ? `Era: ${scene.year}` : "",
    scene.location ? `Location: ${scene.location}` : "",
    "One shot, one clear action. Silent acting, closed mouth, restrained pose, natural hands. Leave safe margins for 9:16 social video.",
    "Do not show or invent a wristwatch, dial, hands, bezel, serial, engraving, movement, product evidence, readable brand, logo, crest, or readable text. Product imagery is composited separately from Human-provided originals.",
  ]
    .filter(Boolean)
    .join(". ");
}

export function matchesIllustrationKeyframePrompt(
  savedPrompt: string,
  scene: KeyframeScene,
  project: ProjectStoryContext,
) {
  const character = characterKeyForScene(scene);
  const matches = (prompt: string) =>
    savedPrompt === prompt || savedPrompt.startsWith(`${prompt}\nReview correction: `);
  return matches(buildAnimationKeyframePrompt(scene, character, project, "animation")) ||
    matches(buildAnimationKeyframePrompt(scene, character, project, "animation", { styleReference: true, explicitTechnique: true, previousReferencePolicy: true })) ||
    matches(buildAnimationKeyframePrompt(scene, character, project, "animation", { styleReference: true, previousReferencePolicy: true })) ||
    matches(buildAnimationKeyframePrompt(scene, character, project, "animation", { legacy: true }));
}
