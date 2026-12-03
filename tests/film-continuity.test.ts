import { describe, expect, it } from "vitest";
import { filmContinuityIssues, type FilmContinuity } from "@/lib/storyboard/film-continuity";
import { sceneVisualMethod } from "@/lib/video/scene-visual-method";

const first: FilmContinuity = {
  purpose: "Connect the visitor to a discovery",
  incomingCue: null,
  outgoingCue: "amber-light",
  entryMode: "new_sequence",
  startsWith: "Visitor approaches the window",
  endsWith: "Amber light falls on the visitor",
  action: "Slow a step",
  emotionIn: "Distracted",
  emotionOut: "Curious",
  characterLook: "Man in a navy coat",
  productRelationship: "The object remains off screen",
  transition: "Cut on the glance",
  soundBridge: "Shop room tone",
  depiction: "illustrative",
  motionIntent: "subject_action",
};
const next: FilmContinuity = {
  ...first, incomingCue: "amber-light", outgoingCue: null, entryMode: "continuous",
};
const scene = (filmContinuity: FilmContinuity, watchReference = false) => ({
  characterId: "visitor", watchReference, filmContinuity,
});

describe("short film continuity", () => {
  it("accepts matching visual handoffs and a stable recurring character", () => {
    expect(filmContinuityIssues([scene(first), scene(next)])).toEqual([]);
    expect(filmContinuityIssues([{ watchReference: false }])).toEqual([]);
  });

  it("flags mismatching continuity cues and wardrobe drift", () => {
    expect(filmContinuityIssues([
      scene(first), scene({ ...next, incomingCue: "daylight", characterLook: "Man in a white suit" }),
    ])).toHaveLength(2);
  });

  it("never allows the real product shot to become a generative continuity reference", () => {
    const evidence = { ...first, depiction: "product_evidence", motionIntent: "product_evidence" } as const;
    expect(filmContinuityIssues([scene(evidence, true), scene(next)])).toHaveLength(1);
    expect(sceneVisualMethod(scene(evidence, true), "animation")).toBe("product_photo");
  });

  it("chooses subject animation over the legacy archive or street keywords", () => {
    expect(sceneVisualMethod({ ...scene(first), preset: "CityEraEstablishing" }, "animation")).toBe("runway");
    expect(sceneVisualMethod(scene({ ...first, motionIntent: "detail" }), "animation")).toBe("editorial_detail");
    expect(sceneVisualMethod(scene({ ...first, motionIntent: "detail" }), "cinematic_real")).toBe("runway");
  });
});
