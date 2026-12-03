import { expect, it, vi } from "vitest";
import { OpenAIImageGenerationProvider } from "@/lib/image/openai";
import { buildAnimationKeyframePrompt, ILLUSTRATION_TECHNIQUE, matchesIllustrationKeyframePrompt, STYLE_REFERENCE_DIRECTION } from "@/lib/image/prompt";
import { createIllustrationStyleReference } from "@/lib/image/style-reference";
import { buildVideoPrompt } from "@/lib/video/prompt";

vi.mock("server-only", () => ({}));

it("keeps the same scene and separates the three illustration prompts", () => {
  const scene = {
    order: 1, preset: "YearLocation", title: "街",
    visualDescription: "1968年の街を実写調で描く。",
    visualPrompt: "Photorealistic footage of period pedestrians",
    camera: "dolly", shotType: "wide", lighting: "daylight", colorMood: "amber",
    year: "1968", location: null,
  };
  const project = { title: "Test", script: "" };
  const a = buildAnimationKeyframePrompt(scene, null, project, "animation", {});
  const b = buildAnimationKeyframePrompt(scene, null, project, "animation", { styleReference: true });
  const c = buildAnimationKeyframePrompt(scene, null, project, "animation", { styleReference: true, explicitTechnique: true });
  expect(b.replace(STYLE_REFERENCE_DIRECTION + ". ", "")).toBe(a);
  expect(c.replace(ILLUSTRATION_TECHNIQUE + ". ", "")).toBe(b);
  expect(a).toContain("Era: 1968");
  expect(a).toContain("period pedestrians");
  expect(a).not.toContain("Photorealistic footage");
  expect(a).not.toContain("実写調");
  const previousPrompt = buildAnimationKeyframePrompt(scene, null, project, "animation", { legacy: true });
  expect(matchesIllustrationKeyframePrompt(previousPrompt, scene, project)).toBe(true);
  expect(matchesIllustrationKeyframePrompt(b, scene, project)).toBe(true);
  expect(matchesIllustrationKeyframePrompt(previousPrompt, { ...scene, year: "1970" }, project)).toBe(false);
  expect(buildAnimationKeyframePrompt(scene, null, project, "cinematic_real")).toContain(scene.visualPrompt);

  const videoScene = { ...scene, motion: "slow", duration: 5, watchReference: false, preferredAssetLabels: [] };
  expect(buildVideoPrompt(videoScene, "animation")).not.toContain("Photorealistic footage");
  expect(buildVideoPrompt(videoScene, "cinematic_real")).toContain("Photorealistic footage");
  expect(buildVideoPrompt({ ...videoScene, watchReference: true }, "animation")).toContain("non-generative product-photo pipeline");
});

it("sends the reference bytes as multipart and uses the generation endpoint for text only", async () => {
  const study = await createIllustrationStyleReference();
  vi.stubEnv("OPENAI_API_KEY", "test-only-key");
  vi.stubEnv("OPENAI_IMAGE_MODEL", "gpt-image-2.5-sunburst");
  const requestHandler = vi.fn<typeof fetch>(async (input, init) => {
    const request = new Request(input, init);
    if (request.url === "data:,") return new Response();
    if (request.url.endsWith("/images/edits")) {
      const body = await request.formData();
      const images = body.getAll("image[]");
      expect(images).toHaveLength(1);
      expect(images[0]).toBeInstanceOf(File);
      expect((images[0] as File).name).toBe(study.reference.name);
      expect(Buffer.from(await (images[0] as File).arrayBuffer()).equals(study.reference.bytes)).toBe(true);
      expect(body.get("model")).toBe("gpt-image-2.5-sunburst");
      expect(body.get("n")).toBe("1");
    } else {
      expect(request.url.endsWith("/images/generations")).toBe(true);
      expect(await request.json()).toMatchObject({ n: 1, model: "gpt-image-2.5-sunburst", prompt: "A" });
    }
    return Response.json({ data: [{ b64_json: "AQID" }] });
  });
  try {
    const provider = new OpenAIImageGenerationProvider({ maxRetries: 0, fetch: requestHandler });
    await provider.generate({ prompt: "A", purpose: "environment" });
    await provider.generate({ prompt: "B", purpose: "environment", references: [study.reference] });
    const urls = requestHandler.mock.calls.map(([input]) => input instanceof Request ? input.url : String(input));
    expect(urls.filter((url) => url !== "data:,")).toEqual([
      "https://api.openai.com/v1/images/generations",
      "https://api.openai.com/v1/images/edits",
    ]);
  } finally {
    vi.unstubAllEnvs();
  }
}, 20_000);
