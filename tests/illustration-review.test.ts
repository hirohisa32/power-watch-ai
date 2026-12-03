import { describe, expect, it } from "vitest";
import {
  approvedIllustrationImage,
  IMAGE_REVIEW_CHECKS,
  VIDEO_REVIEW_CHECKS,
  visualReviewPasses,
} from "@/lib/image/illustration-review";
import { buildVideoPrompt } from "@/lib/video/prompt";

const all = (rubric: Record<string, string>) =>
  Object.fromEntries(Object.keys(rubric).map((key) => [key, true]));

describe("illustration approval", () => {
  it("treats a technical PASS on an existing image as unreviewed", () => {
    expect(approvedIllustrationImage({ pass: true, checks: { styleReferenceApplied: true } })).toBe(
      false,
    );
  });

  it("does not approve a same-size scene judged too photographic", () => {
    const visualReview = {
      decision: "rejected",
      reason: "人物の肌と建物が写真に見える",
      checks: { ...all(IMAGE_REVIEW_CHECKS), medium: false, linework: false },
    };
    expect(approvedIllustrationImage({ pass: true, visualReview })).toBe(false);
    expect(
      approvedIllustrationImage({
        pass: true,
        visualReview: { ...visualReview, decision: "approved" },
      }),
    ).toBe(false);
  });

  it("requires every human check, a reason and technical pass to reuse the image", () => {
    const visualReview = {
      decision: "approved",
      reason: "輪郭線とマットな陰影を確認した",
      checks: all(IMAGE_REVIEW_CHECKS),
    };
    expect(approvedIllustrationImage({ pass: true, visualReview })).toBe(true);
    expect(approvedIllustrationImage({ pass: false, visualReview })).toBe(false);
    expect(
      approvedIllustrationImage({ pass: true, visualReview: { ...visualReview, reason: "" } }),
    ).toBe(false);
  });

  it("rejects animation drift even if all other aspects of the clip pass", () => {
    expect(
      visualReviewPasses(VIDEO_REVIEW_CHECKS, {
        decision: "approved",
        reason: "終盤だけ輪郭線が消えた",
        checks: { ...all(VIDEO_REVIEW_CHECKS), linework: false },
      }),
    ).toBe(false);
  });

  it("prioritizes drawn detail in animation but keeps the real and product paths", () => {
    const scene = {
      visualPrompt: "Period street with pedestrians",
      camera: "dolly",
      shotType: "wide",
      lighting: "warm",
      motion: "subtle",
      colorMood: "muted",
      duration: 5,
      preferredAssetLabels: ["front"],
      watchReference: false,
    };
    expect(buildVideoPrompt(scene, "animation").indexOf("ink contours")).toBeLessThan(
      buildVideoPrompt(scene, "animation").indexOf(scene.visualPrompt),
    );
    expect(buildVideoPrompt(scene, "cinematic_real")).toContain("Photorealistic premium cinema");
    expect(buildVideoPrompt({ ...scene, watchReference: true }, "animation")).toContain(
      "non-generative product-photo pipeline",
    );
  });
});
