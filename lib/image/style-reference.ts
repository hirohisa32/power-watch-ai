import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

// Original vector study authored for WATCH STORY STUDIO. No external artwork,
// brand content, product photos, or prior-project character is included.
const techniqueStudy = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 480" width="768" height="768">
<defs>
  <filter id="paper"><feTurbulence type="fractalNoise" baseFrequency=".57" numOctaves="3" seed="14"/></filter>
</defs>
<path fill="#dfd1b8" d="M0 0h480v480H0z"/>
<path fill="#ada890" d="M43 94l158-28 198 71-19 275-337-15z"/>
<path fill="#8f5746" d="M75 340l104-151 128 14 97 147-150 44z"/>
<path fill="#d0976d" d="M75 340l103-151 82 88-4 117z"/>
<path fill="#654c46" d="M178 189l129 14 97 147-147-73z"/>
<path fill="#d6c59d" d="M113 294l66-105 20 23-58 73z"/>
<path fill="#404b48" d="M247 141l59-40 71 29-7 54-75 15-55-22z"/>
<path fill="#6e826f" d="M247 141l59-40 71 29-84 24z"/>
<path fill="#56645b" d="M293 154l84-24-7 54-75 15z"/>
<g stroke="#302f2a" fill="none" stroke-linecap="round">
  <path stroke-width="4" d="M81 330l97-140 78 87-2 111m54-184l93 143m-156-207l60-37 70 26m-129 9l-5 39 49 21"/>
  <path stroke-width="2" d="M140 286l45-58m109-72l2 35m13 11l53 82m-249 52l23-37m123-18l51 23m-40-28l52 26"/>
  <path stroke-width="1.5" d="M233 356l15-15m-17 25l16-16m-15 25l16-16m38-177l-13 6m14 0l-7 4m-73 8l19 22m-14-23l14 15"/>
</g>
<path fill="#e3b988" opacity=".6" d="M82 337l18-25 9-5-10 19zm77-83l17-29 8-10-12 28z"/>
<rect width="480" height="480" filter="url(#paper)" opacity=".12"/>
</svg>`;

export async function createTechniqueStudyReference() {
  const bytes = await sharp(Buffer.from(techniqueStudy)).png().toBuffer();
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return {
    id: `studio-style:ink-gouache-study-v1:sha256:${sha256}`,
    reference: { bytes, mimeType: "image/png", name: "studio-ink-gouache-study.png" },
  };
}

const SOURCE = "classic-four-scenes-v1";
const PANELS = {
  archive: { image: "archive.png", input: "archive.png", label: "歴史・資料・書斎" },
  street: { image: "street.png", input: "street.png", label: "街並み・人物・時代背景" },
  workshop: { image: "workshop.png", input: "workshop.png", label: "職人・工房・技術" },
  metals: { image: "metals.png", input: "metal-texture.png", label: "金属・素材の描画" },
} as const;
const PREVIEW_FILES = new Set<string>(["master.png", ...Object.values(PANELS).map((panel) => panel.input)]);

type Scene = {
  preset?: string;
  title?: string;
  visualDescription?: string;
  visualPrompt?: string;
  watchReference: boolean;
};

export function selectIllustrationStylePanel(scene: Scene): keyof typeof PANELS | null {
  if (scene.watchReference) return null;
  const content = [scene.title, scene.visualDescription, scene.visualPrompt].filter(Boolean).join(" ");
  if (/工房|職人|作業台|技師|\bworkshop\b|\bworkbench\b|\bcrafts(?:man|people|person|men)\b|\bwatchmaker\b/iu.test(content))
    return "workshop";
  if (/街並|街路|歩行者|街角|街の|通り|市街|都市|\bstreetscape\b|\bstreet\b|\bpedestrians?\b|\burban\b/iu.test(content))
    return "street";
  if (/金属素材|地金|金属板|真鍮|研磨面|\bmetal(?:work|working| texture| swatch| material)\b|\bbrass\b/iu.test(content))
    return "metals";
  if (/書斎|資料|書簡|史料|書庫|古書|\barchive\b|\blibrary\b|\bmanuscript\b|\bstudy room\b/iu.test(content))
    return "archive";
  return scene.preset === "City" || scene.preset === "YearLocation" || scene.preset === "HistoricalCharacter"
    ? "street"
    : "archive";
}

export function illustrationStyleReferencePreview(scenes: Scene[]) {
  const panels = new Set(scenes.map(selectIllustrationStylePanel).filter((panel) => panel !== null));
  if (!panels.size) return null;
  const [panel] = panels;
  const previewPath = "/api/illustration-style/";
  if (panels.size > 1) return { src: `${previewPath}master.png`, label: "画風見本一覧 · シーンごとに使用パネルを選択" };
  return { src: `${previewPath}${PANELS[panel].input}`, label: PANELS[panel].label };
}

export function readIllustrationStylePreview(filename: string) {
  if (!PREVIEW_FILES.has(filename)) return null;
  return readFile(path.join(process.cwd(), "assets", "style-references", SOURCE, filename));
}

export async function createIllustrationStyleReference(scene: Scene) {
  const panel = selectIllustrationStylePanel(scene);
  if (!panel) return null;
  const filename = PANELS[panel].input;
  const bytes = await readIllustrationStylePreview(filename);
  if (!bytes) throw new Error("Style reference is not registered");
  return {
    id: `studio-style:${SOURCE}:${panel}:sha256:${createHash("sha256").update(bytes).digest("hex")}`,
    reference: { bytes, mimeType: "image/png", name: filename },
  };
}
