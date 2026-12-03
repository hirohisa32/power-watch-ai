import { describe, expect, it } from "vitest";
import { estimateSceneBatch, retimeBody, videoSettingsSchema } from "@/lib/video/project-settings";

describe("video settings", () => {
  it("keeps the existing Golden Ellipse cut when the timing is unchanged", () => {
    const durations = [4, 4, 4, 4, 3, 4, 3, 3, 4, 3, 5];
    expect(retimeBody(durations, 41)).toEqual(durations);
    const longer = retimeBody(durations, 71)!;
    expect(longer).toHaveLength(durations.length);
    expect(longer.reduce((sum, value) => sum + value, 0)).toBe(71);
    expect(Math.max(...longer)).toBeLessThanOrEqual(8);
    expect(retimeBody([4, 4], 41)).toBeNull();
  });

  it("quotes provider time and excludes non-generative product shots", () => {
    const story = Array.from({ length: 7 }, () => ({ duration: 4, watchReference: false }));
    const photos = Array.from({ length: 4 }, () => ({ duration: 7, watchReference: true }));
    expect(estimateSceneBatch([...story, ...photos], "gen4.5", 0.01)).toEqual({
      storyCount: 7,
      photoSceneCount: 4,
      credits: 420,
      runwayUsd: expect.closeTo(4.2),
    });
    expect(estimateSceneBatch(story, "unknown", 0.01).credits).toBeNull();
  });

  it("does not accept changes to the script through the video settings endpoint", () => {
    expect(
      videoSettingsSchema.safeParse({
        style: "animation",
        targetDuration: 60,
        openingAssetId: null,
        endingAssetId: null,
        bgmKey: "approved",
        script: "new",
      }).success,
    ).toBe(false);
  });
});
