import { z } from "zod";

export const IMAGE_REVIEW_CHECKS = {
  style: "手描きのイラストに見える",
  linework: "輪郭線の太さ・省略に意図がある",
  shading: "陰影が絵具の面と筆触で表現されている",
  medium: "実写・安価なアニメ・ゲームCGに見えない",
  craft: "配色・光・余白が上品にまとまっている",
  story: "物語・年代・場所に合う",
  anatomy: "人物・手・建物の形が自然",
  continuity: "再登場する人物は参照画像と顔・衣服・画風が一致",
} as const;

export const VIDEO_REVIEW_CHECKS = {
  style: "開始・中間・終了で元画像のイラスト画風を保持",
  anatomy: "顔や手の形が変形していない",
  linework: "輪郭線・描画面が消えていない",
  background: "背景の構造と時代背景を維持",
  medium: "実写化・過度な3DCG化がない",
  motion: "全編再生で動き・カメラが自然",
} as const;

export const ILLUSTRATION_STAGE = {
  imageOnly: "illustration_image_only",
  imageReview: "illustration_image_review",
  videoOnly: "illustration_video_only",
  videoReview: "illustration_video_review",
  videoApproved: "illustration_video_approved",
  videoRejected: "illustration_video_rejected",
} as const;

export const VIDEO_REVIEW_POSITIONS = [0.12, 0.5, 0.86] as const;

export const visualReviewSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  checks: z.record(z.string(), z.boolean()),
  reason: z.string().trim().min(5).max(1200),
});

export function visualReviewPasses(
  checklist: Record<string, string>,
  review: z.infer<typeof visualReviewSchema>,
) {
  return (
    review.decision === "approved" &&
    Object.keys(checklist).every((key) => review.checks[key] === true)
  );
}

export function approvedIllustrationImage(qualityGate: Record<string, unknown>) {
  const review = visualReviewSchema.safeParse(qualityGate.visualReview);
  return (
    qualityGate.pass === true &&
    review.success &&
    visualReviewPasses(IMAGE_REVIEW_CHECKS, review.data)
  );
}
