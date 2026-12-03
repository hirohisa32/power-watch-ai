import { expect, it } from "vitest";
import { buildEditorialMotionArgs } from "@/lib/video/editorial-motion";
import { estimateSceneBatch } from "@/lib/video/project-settings";
import { sceneVisualMethod } from "@/lib/video/scene-visual-method";
import { characterKeyForScene } from "@/lib/image/prompt";

it("preserves product photos and distinguishes story motion from observing an environment", () => {
  const scene = { watchReference: false, duration: 4 };
  const street = { ...scene, preset: "CityEraEstablishing", visualDescription: "1968年の街の観察的な風景" };
  const workbench = { ...scene, preset: "HistoricalEvent", visualPrompt: "A quiet precision-workbench still life" };
  const actors = { ...scene, preset: "HistoricalEvent", visualPrompt: "Anonymous adults of different generations quietly sharing a contemporary interior" };
  expect(sceneVisualMethod(street, "animation")).toBe("editorial_establishing");
  expect(sceneVisualMethod(workbench, "animation")).toBe("editorial_detail");
  expect(sceneVisualMethod(actors, "animation")).toBe("runway");
  expect(sceneVisualMethod({ ...workbench, visualDescription: "職人が工具を持つ" }, "animation")).toBe("runway");
  expect(sceneVisualMethod({ ...street, watchReference: true }, "animation")).toBe("product_photo");
  expect(sceneVisualMethod(street, "cinematic_real")).toBe("runway");
  expect(estimateSceneBatch([street, workbench, actors], "gen4.5", 0.01, "animation").credits).toBe(60);
});

it("builds a frame-exact portrait render from one still and differentiates camera profiles", () => {
  const establishing = buildEditorialMotionArgs("approved.jpg", "out.mp4", 4, "establishing");
  const detail = buildEditorialMotionArgs("approved.jpg", "out.mp4", 4, "detail");
  expect(establishing.filter((part) => part === "-i")).toHaveLength(1);
  expect(establishing[establishing.indexOf("-frames:v") + 1]).toBe("120");
  expect(establishing[establishing.indexOf("-filter_complex") + 1]).toContain("d=120:s=1080x1920:fps=30");
  expect(detail[detail.indexOf("-filter_complex") + 1]).toContain("zoompan=z='1.045'");
});

it("does not attach a recurring character to an anonymous portrait comparison", () => {
  expect(characterKeyForScene({
    preset: "HistoricalCharacter",
    title: "サイズの変化",
    visualDescription: "二人の人物を別々の肖像として対比する",
    visualPrompt: "A match cut between an anonymous man and an anonymous contemporary adult.",
    characterId: null,
  })).toBeNull();
});
