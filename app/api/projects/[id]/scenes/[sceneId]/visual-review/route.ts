import { and, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  imageGenerationAudits,
  projects,
  scenes,
  storyboards,
  videoGenerations,
} from "@/lib/db/schema";
import { apiError } from "@/lib/http";
import { assertSameOrigin } from "@/lib/security";
import { createReadUrl } from "@/lib/storage";
import {
  IMAGE_REVIEW_CHECKS,
  VIDEO_REVIEW_CHECKS,
  ILLUSTRATION_STAGE,
  approvedIllustrationImage,
  visualReviewPasses,
  visualReviewSchema,
} from "@/lib/image/illustration-review";
import { reviewFrameKey } from "@/lib/video/review-frames";
import { buildAnimationKeyframePrompt, characterKeyForScene } from "@/lib/image/prompt";

type Context = { params: Promise<{ id: string; sceneId: string }> };
const filter = z.object({
  item: z.uuid(),
  media: z.enum(["image", "frame"]),
  index: z.coerce.number().int().min(0).max(2).optional(),
});

export async function GET(request: Request, { params }: Context) {
  try {
    const user = await getCurrentUser();
    if (!user) return new NextResponse(null, { status: 401 });
    const { id, sceneId } = await params;
    const query = filter.parse(Object.fromEntries(new URL(request.url).searchParams));
    const db = getDb();
    const [project] = await db
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.id, id), eq(projects.userId, user.id)))
      .limit(1);
    if (!project) return new NextResponse(null, { status: 404 });
    let objectKey: string | null = null;
    if (query.media === "image") {
      const [image] = await db
        .select({
          key: imageGenerationAudits.outputObjectKey,
          purpose: imageGenerationAudits.purpose,
          scene: imageGenerationAudits.sceneId,
        })
        .from(imageGenerationAudits)
        .where(
          and(eq(imageGenerationAudits.id, query.item), eq(imageGenerationAudits.projectId, id)),
        )
        .limit(1);
      if (image?.scene === sceneId || image?.purpose === "character_reference")
        objectKey = image.key;
    } else if (query.index !== undefined) {
      const [video] = await db
        .select({
          key: videoGenerations.outputObjectKey,
          stage: videoGenerations.pipelineStage,
          errorCode: videoGenerations.errorCode,
        })
        .from(videoGenerations)
        .where(
          and(
            eq(videoGenerations.id, query.item),
            eq(videoGenerations.projectId, id),
            eq(videoGenerations.sceneId, sceneId),
          ),
        )
        .limit(1);
      if (
        video?.key &&
        [
          ILLUSTRATION_STAGE.videoReview,
          ILLUSTRATION_STAGE.videoApproved,
          ILLUSTRATION_STAGE.videoRejected,
        ].some((stage) => stage === video.stage) &&
        video.errorCode !== "REVIEW_FRAMES_UNAVAILABLE"
      )
        objectKey = reviewFrameKey(video.key, query.index);
    }
    if (!objectKey) return new NextResponse(null, { status: 404 });
    return NextResponse.redirect(await createReadUrl(objectKey, 300, "inline"));
  } catch (error) {
    return apiError(error, "比較素材を開けませんでした");
  }
}

const reviewBody = visualReviewSchema.extend({ item: z.uuid(), media: z.enum(["image", "video"]) });

export async function POST(request: Request, { params }: Context) {
  try {
    await assertSameOrigin(request);
    const user = await getCurrentUser();
    if (!user) return new NextResponse(null, { status: 401 });
    const { id, sceneId } = await params;
    const input = reviewBody.parse(await request.json());
    const checklist = input.media === "image" ? IMAGE_REVIEW_CHECKS : VIDEO_REVIEW_CHECKS;
    if (input.decision === "approved" && !visualReviewPasses(checklist, input))
      return NextResponse.json({ error: "合格にはすべての項目の確認が必要です" }, { status: 400 });
    const review = {
      decision: input.decision,
      checks: Object.fromEntries(
        Object.keys(checklist).map((key) => [key, input.checks[key] === true]),
      ),
      reason: input.reason,
      reviewedAt: new Date().toISOString(),
      reviewerId: user.id,
    };
    return await getDb().transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${id}))`);
      const [context] = await tx
        .select({ scene: scenes, project: projects })
        .from(scenes)
        .innerJoin(projects, eq(projects.id, scenes.projectId))
        .innerJoin(storyboards, eq(storyboards.id, scenes.storyboardId))
        .where(
          and(
            eq(scenes.id, sceneId),
            eq(projects.id, id),
            eq(projects.userId, user.id),
            eq(projects.style, "animation"),
            eq(scenes.watchReference, false),
            eq(storyboards.isActive, true),
          ),
        )
        .limit(1);
      if (!context) return new NextResponse(null, { status: 404 });
      const [video] =
        input.media === "video"
          ? await tx
              .select()
              .from(videoGenerations)
              .where(
                and(
                  eq(videoGenerations.id, input.item),
                  eq(videoGenerations.projectId, id),
                  eq(videoGenerations.sceneId, sceneId),
                ),
              )
              .limit(1)
          : [];
      const target = input.media === "image" ? input.item : video?.keyframeImageId;
      if (!target) return new NextResponse(null, { status: 404 });
      const [image] = await tx
        .select({ image: imageGenerationAudits, generation: videoGenerations })
        .from(imageGenerationAudits)
        .innerJoin(videoGenerations, eq(videoGenerations.id, imageGenerationAudits.videoId))
        .where(
          and(
            eq(imageGenerationAudits.id, target),
            eq(imageGenerationAudits.projectId, id),
            eq(imageGenerationAudits.sceneId, sceneId),
            eq(imageGenerationAudits.status, "completed"),
          ),
        )
        .limit(1);
      if (
        !image?.image.outputObjectKey ||
        image.image.purpose === "character_reference" ||
        image.generation.pipelineStage !== ILLUSTRATION_STAGE.imageReview
      )
        return NextResponse.json({ error: "確認対象の画像がありません" }, { status: 409 });
      const currentPrompt = buildAnimationKeyframePrompt(
        context.scene,
        characterKeyForScene(context.scene),
        context.project,
        "animation",
      );
      if (
        input.decision === "approved" &&
        image.image.prompt !== currentPrompt &&
        !image.image.prompt.startsWith(`${currentPrompt}\nReview correction: `)
      )
        return NextResponse.json(
          { error: "映像指示が変更されました。変更後に作成した画像を確認してください" },
          { status: 409 },
        );
      if (input.media === "image") {
        if (image.image.qualityGate.visualReview)
          return NextResponse.json({ error: "この画像は確認済みです" }, { status: 409 });
        await tx
          .update(imageGenerationAudits)
          .set({
            qualityGate: { ...image.image.qualityGate, visualReview: review },
            updatedAt: new Date(),
          })
          .where(eq(imageGenerationAudits.id, target));
      } else {
        if (
          !video?.outputObjectKey ||
          video.pipelineStage !== ILLUSTRATION_STAGE.videoReview ||
          !approvedIllustrationImage(image.image.qualityGate) ||
          (input.decision === "approved" && video.errorCode === "REVIEW_FRAMES_UNAVAILABLE")
        )
          return NextResponse.json(
            { error: "確認に必要な元画像または比較用フレームがありません" },
            { status: 409 },
          );
        const reviews = image.image.qualityGate.videoReviews as Record<string, unknown> | undefined;
        await tx
          .update(imageGenerationAudits)
          .set({
            qualityGate: {
              ...image.image.qualityGate,
              videoReviews: { ...reviews, [video.id]: review },
            },
            updatedAt: new Date(),
          })
          .where(eq(imageGenerationAudits.id, target));
        await tx
          .update(videoGenerations)
          .set({
            pipelineStage:
              input.decision === "approved"
                ? ILLUSTRATION_STAGE.videoApproved
                : ILLUSTRATION_STAGE.videoRejected,
            updatedAt: new Date(),
          })
          .where(eq(videoGenerations.id, video.id));
        if (input.decision === "approved")
          await tx
            .update(scenes)
            .set({ selectedGenerationId: video.id, updatedAt: new Date() })
            .where(eq(scenes.id, sceneId));
      }
      return NextResponse.json({ ok: true });
    });
  } catch (error) {
    return apiError(error, "品質確認を保存できませんでした");
  }
}
