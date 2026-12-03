import { createHash } from "node:crypto";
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

export function illustrationStyleReferencePreview() {
  return `data:image/svg+xml;base64,${Buffer.from(techniqueStudy).toString("base64")}`;
}

export async function createIllustrationStyleReference() {
  const bytes = await sharp(Buffer.from(techniqueStudy)).png().toBuffer();
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return {
    id: `studio-style:ink-gouache-study-v1:sha256:${sha256}`,
    reference: { bytes, mimeType: "image/png", name: "studio-ink-gouache-study.png" },
  };
}
