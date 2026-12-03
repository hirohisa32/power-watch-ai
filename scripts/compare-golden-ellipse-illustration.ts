import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { imageGenerationConfig } from "../lib/image/config";
import { estimateOpenAiImageCost } from "../lib/image/cost";
import { OpenAIImageGenerationProvider } from "../lib/image/openai";
import { buildAnimationKeyframePrompt } from "../lib/image/prompt";
import { createTechniqueStudyReference } from "../lib/image/style-reference";
import { ImageGenerationProviderError } from "../lib/image/types";

// Saved storyboard v1, scene 1. This experiment writes no production data.
const projectId = "4c1c18b9-5dfa-4779-b925-ce005bc117d6";
const sceneId = "74fdfb87-269c-4b8a-b035-51089dd5b44e";
const scene = {
  order: 1,
  preset: "YearLocation",
  title: "誕生した時代",
  visualDescription: "地名を特定しない、1968年の街の観察的な風景。時計は映さない。",
  visualPrompt: "A late-1960s urban streetscape with period-appropriate pedestrians and traffic, no identifiable landmarks or watches. Center-safe wide composition, measured street-level track, soft daylight, subtle natural movement, muted amber and charcoal, restrained cinematic historical documentary.",
  camera: "ゆっくりとした街路沿いの移動",
  shotType: "ワイド",
  lighting: "柔らかな自然光",
  colorMood: "琥珀色とチャコール",
  year: "1968",
  location: null,
};

async function main() {
  const execute = process.argv.slice(2).includes("--execute");
  if (execute && !process.env.OPENAI_API_KEY?.trim()) {
    throw new Error("OPENAI_API_KEYが未設定のため、API送信は0件です。");
  }
  const root = path.resolve("artifacts");
  const out = path.join(root, execute ? "golden-ellipse-scene1-abc" : "golden-ellipse-scene1-abc-plan");
  const { model, quality, size } = imageGenerationConfig();
  if (!model.startsWith("gpt-image-")) throw new Error("GPT Imageの編集対応モデルを設定してください。");
  const study = await createTechniqueStudyReference();
  await mkdir(root, { recursive: true });
  // The charged experiment has one fixed directory. An interrupted run cannot
  // be repeated without deliberately resolving its existing attempt receipts.
  await mkdir(out, { recursive: !execute });
  await writeFile(path.join(out, study.reference.name), study.reference.bytes);

  const variants = [
    { id: "A", styleReference: false, explicitTechnique: false },
    { id: "B", styleReference: true, explicitTechnique: false },
    { id: "C", styleReference: true, explicitTechnique: true },
  ] as const;
  const provider = new OpenAIImageGenerationProvider({ maxRetries: 0 });
  const project = { title: "Patek Philippe Golden Ellipse Ref.3548", script: "" };
  for (const variant of variants) {
    const prompt = buildAnimationKeyframePrompt(scene, null, project, "animation", { ...variant, previousReferencePolicy: true });
    const references = variant.styleReference ? [study.reference] : [];
    const receipt = {
      projectId, sceneId, variant: variant.id, model, size, quality, prompt,
      endpoint: references.length ? "/v1/images/edits" : "/v1/images/generations",
      referenceCount: references.length,
      referenceIds: references.length ? [study.id] : [],
      characterReferenceCount: 0,
    };
    const report = path.join(out, `${variant.id}.json`);
    await writeFile(report, JSON.stringify({ ...receipt, status: execute ? "attempted" : "planned" }, null, 2));
    if (!execute) continue;
    try {
      const { bytes, ...usage } = await provider.generate({ prompt, purpose: "environment", references });
      await writeFile(report, JSON.stringify({ ...receipt, ...usage, status: "generated", costUsd: estimateOpenAiImageCost(usage) }, null, 2));
      await writeFile(path.join(out, `${variant.id}.jpg`), bytes);
    } catch (error) {
      const errorCode = error instanceof ImageGenerationProviderError ? error.code : "LOCAL_ERROR";
      await writeFile(report, JSON.stringify({ ...receipt, status: "failed", errorCode }, null, 2));
      throw new Error(`${variant.id}を中断しました。${errorCode}。追加送信は行いません。`);
    }
  }
  if (execute) {
    const cards = ["A · 共通Style Bible", "B · ＋技法見本", "C · ＋技法見本と具体的な描画指示"]
      .map((label, index) => `<figure><figcaption>${label}</figcaption><img src="${variants[index].id}.jpg" alt="${label}"></figure>`)
      .join("");
    await writeFile(path.join(out, "comparison.html"), `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Golden Ellipse Scene 1比較</title><style>body{margin:2rem;background:#161413;color:#eee;font:16px system-ui}main{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:1rem}figure{margin:0}img{width:100%;height:auto;display:block;margin-top:.5rem}</style><h1>Golden Ellipse Scene 1</h1><main>${cards}</main></html>`);
  }
  console.log(out);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "比較を中断しました。");
  process.exitCode = 1;
});
