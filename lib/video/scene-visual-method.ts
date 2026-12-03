import type { FilmContinuity } from "@/lib/storyboard/film-continuity";

export type EditorialMotionProfile = "establishing" | "detail";
export type SceneVisualMethod = "product_photo" | "editorial_establishing" | "editorial_detail" | "runway";

export type SceneVisualContext = {
  watchReference: boolean;
  preset?: string;
  title?: string;
  visualDescription?: string;
  visualPrompt?: string;
  filmContinuity?: FilmContinuity | null;
};

export const EDITORIAL_MOTION_PROVIDER = "internal-editorial-motion";
const EDITORIAL_MODEL_PREFIX = "editorial-motion-v1:";

export function editorialMotionModel(profile: EditorialMotionProfile) {
  return EDITORIAL_MODEL_PREFIX + profile;
}

export function editorialMotionProfile(model: string): EditorialMotionProfile | null {
  if (model === editorialMotionModel("establishing")) return "establishing";
  if (model === editorialMotionModel("detail")) return "detail";
  return null;
}

export function sceneVisualMethod(
  scene: SceneVisualContext,
  style: "animation" | "cinematic_real",
): SceneVisualMethod {
  if (scene.watchReference) return "product_photo";
  if (style !== "animation") return "runway";
  const intent = scene.filmContinuity?.motionIntent;
  if (intent === "subject_action") return "runway";
  if (intent === "establishing") return "editorial_establishing";
  if (intent === "detail") return "editorial_detail";
  if (scene.preset === "HistoricalCharacter") return "runway";

  const visual = [scene.title, scene.visualDescription, scene.visualPrompt].filter(Boolean).join(" ");
  if (/着席する|受け渡す|手渡す|工具を持つ|磨く手|手元の操作|人物の反応|年齢の異なる人々|\banonymous adults\b|\bhanding over\b|\boperates?\b|\bcharacter reacts\b/iu.test(visual))
    return "runway";
  if (scene.preset === "CityEraEstablishing" || /街並|街路|街の観察|\bstreetscape\b/iu.test(visual))
    return "editorial_establishing";
  if (scene.preset === "VintageRoom" || /道具と光だけ|道具と照明|楕円形の光|書斎|史料|古書|\barchive\b|\bmanuscript\b|\bstill life\b|tools? resting on a bench|oval patch of warm light/iu.test(visual))
    return "editorial_detail";
  return "runway";
}

export function sceneVisualMethodLabel(method: SceneVisualMethod) {
  switch (method) {
    case "editorial_establishing": return "風景のカメラ移動・光";
    case "editorial_detail": return "資料・環境のカメラ移動・光";
    case "product_photo": return "元の商品写真を映像化";
    case "runway": return "動作を動画生成";
  }
}
