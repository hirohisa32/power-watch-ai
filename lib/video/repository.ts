import "server-only";
import { and, desc, eq, inArray, max, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import {
  assets,
  imageGenerationAudits,
  projects,
  scenes,
  storyboards,
  videoGenerations,
  videoJobs,
} from "@/lib/db/schema";
import { buildVideoPrompt } from "./prompt";
import { estimateVideoCost, providerDurationForScene } from "./cost";
import { modelForStyle, videoConfig } from "./config";
import { pickReferenceAssetIds } from "./orchestration";
import { isFixedOpeningScene } from "@/lib/opening/policy";
import { PRODUCT_EVIDENCE_MODEL, PRODUCT_EVIDENCE_PROVIDER } from "./product-photo";
import { approvedIllustrationImage, ILLUSTRATION_STAGE } from "@/lib/image/illustration-review";
import { matchesIllustrationKeyframePrompt } from "@/lib/image/prompt";
import { EDITORIAL_MOTION_PROVIDER, editorialMotionModel, sceneVisualMethod } from "./scene-visual-method";
import { filmHandoff } from "./film-sequence";

export class GenerationRequestError extends Error {
  name = "GenerationRequestError";
}

export async function createGenerationJob(input: {
  projectId: string;
  sceneId: string;
  userId: string;
  regenerationInstruction?: string;
  expectedStyle?: "cinematic_real" | "animation";
  illustrationStep?: "image" | "video";
  imageId?: string;
  motionOverride?: "runway";
  firstAttemptOnly?: boolean;
}) {
  const db = getDb();
  return db.transaction(async (transaction) => {
    await transaction.execute(sql`select pg_advisory_xact_lock(hashtext(${input.projectId}))`);
    await transaction.execute(sql`select pg_advisory_xact_lock(hashtext(${input.sceneId}))`);
    const [owned] = await transaction
      .select({ scene: scenes, project: projects })
      .from(scenes)
      .innerJoin(projects, eq(projects.id, scenes.projectId))
      .innerJoin(storyboards, eq(storyboards.id, scenes.storyboardId))
      .where(
        and(
          eq(scenes.id, input.sceneId),
          eq(scenes.projectId, input.projectId),
          eq(projects.userId, input.userId),
          eq(storyboards.isActive, true),
        ),
      )
      .limit(1);
    if (!owned) throw new GenerationRequestError("Sceneが見つかりません");
    if (input.expectedStyle && owned.project.style !== input.expectedStyle)
      throw new GenerationRequestError("画風が変更されました。画面を更新して生成条件を確認してください");
    if (isFixedOpeningScene(owned.scene))
      throw new GenerationRequestError("Openingは固定System Assetのため生成できません");
    if (
      owned.scene.visualRelevanceStatus === "ng" ||
      (owned.scene.visualRelevanceScore != null && owned.scene.visualRelevanceScore < 70)
    )
      throw new GenerationRequestError(
        "Narrationと映像内容の一致度が不足しています。Visual Intentを修正してください",
      );
    if (owned.scene.visualRelevanceStatus === "review")
      throw new GenerationRequestError(
        "Narrationと映像内容の一致をHuman Reviewしてから生成してください",
      );
    const active = await transaction
      .select({ id: videoGenerations.id })
      .from(videoGenerations)
      .where(
        and(
          eq(videoGenerations.sceneId, input.sceneId),
          inArray(videoGenerations.status, ["queued", "generating"]),
        ),
      )
      .limit(1);
    if (active.length) throw new GenerationRequestError("このSceneは生成処理中です");

    if (input.illustrationStep === "image" && owned.scene.filmContinuity && owned.scene.characterId) {
      const [sameCharacterJob] = await transaction.select({ id: videoGenerations.id })
        .from(videoGenerations).innerJoin(scenes, eq(scenes.id, videoGenerations.sceneId))
        .where(and(
          eq(scenes.storyboardId, owned.scene.storyboardId),
          eq(scenes.characterId, owned.scene.characterId),
          inArray(videoGenerations.status, ["queued", "generating"]),
        )).limit(1);
      if (sameCharacterJob)
        throw new GenerationRequestError("同じ人物の参照画像を準備中です。先に開始した画像の作成後に続けてください");
    }

    const illustration = !owned.scene.watchReference && owned.project.style === "animation";
    let handoffKey: string | null | undefined;
    if (owned.scene.filmContinuity?.entryMode === "continuous" && !owned.scene.watchReference) {
      const [prior] = await transaction.select({ scene: scenes, generation: videoGenerations })
        .from(scenes).innerJoin(videoGenerations, eq(videoGenerations.id, scenes.selectedGenerationId))
        .where(and(
          eq(scenes.storyboardId, owned.scene.storyboardId),
          eq(scenes.order, owned.scene.order - 1),
          eq(videoGenerations.projectId, input.projectId),
        )).limit(1);
      handoffKey = prior && filmHandoff(owned.scene, [prior.scene], [prior.generation], illustration)?.outputObjectKey;
      if (!handoffKey)
        throw new GenerationRequestError("先に直前のシーンの映像を確定してください。確定した映像の最後からこのシーンを作成します");
    }

    const matchingAssets = owned.scene.watchReference
      ? await transaction
          .select()
          .from(assets)
          .where(
            and(
              eq(assets.projectId, input.projectId),
              owned.scene.productPhotoId ? eq(assets.id, owned.scene.productPhotoId)
                : owned.scene.preferredAssetLabels.length ? inArray(assets.label, owned.scene.preferredAssetLabels)
                : undefined,
            ),
          )
      : [];
    const referenceAssetIds = owned.scene.productPhotoId
      ? matchingAssets.map((asset) => asset.id)
      : pickReferenceAssetIds(matchingAssets, owned.scene.preferredAssetLabels, owned.scene.preset);
    const [latest] = await transaction
      .select({ version: max(videoGenerations.version) })
      .from(videoGenerations)
      .where(eq(videoGenerations.sceneId, input.sceneId));
    if (input.firstAttemptOnly && latest.version != null)
      throw new GenerationRequestError("このシーンはすでに作成を開始しています");
    const version = (latest.version ?? 0) + 1;
    const productEvidence = owned.scene.watchReference;
    if (illustration !== Boolean(input.illustrationStep))
      throw new GenerationRequestError("イラスト調はシーンごとに画像を作成・承認してから動画を作成してください");
    let keyframeImageId: string | undefined;
    if (illustration && input.illustrationStep === "video") {
      if (!input.imageId) throw new GenerationRequestError("承認済みの画像を選択してください");
      const [image] = await transaction.select().from(imageGenerationAudits).where(and(
        eq(imageGenerationAudits.id, input.imageId), eq(imageGenerationAudits.projectId, input.projectId),
        eq(imageGenerationAudits.sceneId, input.sceneId), eq(imageGenerationAudits.status, "completed"),
      )).limit(1);
      if (!image?.outputObjectKey || image.purpose === "character_reference" ||
        !approvedIllustrationImage(image.qualityGate) ||
        (handoffKey && !image.referenceObjectKeys.includes(handoffKey)) ||
        !matchesIllustrationKeyframePrompt(image.prompt, owned.scene, owned.project))
        throw new GenerationRequestError("このシーンの承認済み画像を選択してください");
      keyframeImageId = image.id;
    }
    if (productEvidence && !referenceAssetIds.length)
      throw new GenerationRequestError("時計を表示するSceneに元の商品写真がありません");
    const method = sceneVisualMethod(owned.scene, owned.project.style);
    const localProfile = input.illustrationStep === "video" && !input.motionOverride
      ? method === "editorial_establishing" ? "establishing" : method === "editorial_detail" ? "detail" : null
      : null;
    const model = productEvidence ? PRODUCT_EVIDENCE_MODEL
      : localProfile ? editorialMotionModel(localProfile)
      : modelForStyle(owned.project.style);
    const providerDuration = localProfile ? owned.scene.duration : providerDurationForScene(owned.scene.duration);
    const prompt = buildVideoPrompt(
      {
        ...owned.scene,
        duration: providerDuration,
        referenceAvailable: referenceAssetIds.length > 0,
      },
      owned.project.style,
      input.regenerationInstruction,
    );
    const estimate = productEvidence || localProfile || input.illustrationStep === "image"
      ? { credits: 0, usd: 0 }
      : estimateVideoCost(model, providerDuration, videoConfig().creditCostUsd);
    const [generation] = await transaction
      .insert(videoGenerations)
      .values({
        projectId: input.projectId,
        sceneId: input.sceneId,
        version,
        provider: productEvidence ? PRODUCT_EVIDENCE_PROVIDER : localProfile ? EDITORIAL_MOTION_PROVIDER : "runway",
        model,
        prompt,
        keyframeImageId,
        pipelineStage: input.illustrationStep === "image" ? ILLUSTRATION_STAGE.imageOnly : input.illustrationStep === "video" ? ILLUSTRATION_STAGE.videoOnly : "preparing",
        storyBeatId: owned.scene.narrationSegmentId,
        historicalPeriod: owned.scene.historicalPeriod,
        location: owned.scene.location,
        characterId: owned.scene.characterId,
        visualIntent: owned.scene.visualIntent,
        regenerationInstruction: input.regenerationInstruction,
        referenceAssetIds,
        requestedDuration: providerDuration,
        estimatedCostCredits: estimate.credits,
        estimatedCostUsd: estimate.usd,
      })
      .returning();
    const [job] = await transaction
      .insert(videoJobs)
      .values({
        projectId: input.projectId,
        sceneId: input.sceneId,
        generationId: generation.id,
      })
      .returning();
    await transaction
      .update(projects)
      .set({ status: "generating", updatedAt: new Date() })
      .where(eq(projects.id, input.projectId));
    return { generation, job };
  });
}

export async function markEnqueueFailed(jobId: string, message: string) {
  const db = getDb();
  const [job] = await db
    .update(videoJobs)
    .set({
      status: "failed",
      errorCode: "QUEUE_SEND_FAILED",
      errorMessage: message,
      completedAt: new Date(),
    })
    .where(eq(videoJobs.id, jobId))
    .returning({ generationId: videoJobs.generationId });
  if (job)
    await db
      .update(videoGenerations)
      .set({
        status: "failed",
        errorCode: "QUEUE_SEND_FAILED",
        errorMessage: message,
        updatedAt: new Date(),
      })
      .where(eq(videoGenerations.id, job.generationId));
}

export async function listSceneGenerations(projectId: string) {
  return getDb()
    .select()
    .from(videoGenerations)
    .where(eq(videoGenerations.projectId, projectId))
    .orderBy(videoGenerations.sceneId, desc(videoGenerations.version));
}

export async function selectGeneration(input: {
  projectId: string;
  sceneId: string;
  generationId: string;
  userId: string;
}) {
  const db = getDb();
  const [generation] = await db
    .select({ id: videoGenerations.id })
    .from(videoGenerations)
    .innerJoin(projects, eq(projects.id, videoGenerations.projectId))
    .where(
      and(
        eq(videoGenerations.id, input.generationId),
        eq(videoGenerations.sceneId, input.sceneId),
        eq(videoGenerations.projectId, input.projectId),
        eq(videoGenerations.status, "completed"),
        sql`${videoGenerations.outputObjectKey} is not null`,
        sql`${videoGenerations.pipelineStage} not in (${ILLUSTRATION_STAGE.videoReview}, ${ILLUSTRATION_STAGE.videoRejected})`,
        sql`(${projects.style} <> 'animation' or ${videoGenerations.provider} = ${PRODUCT_EVIDENCE_PROVIDER} or ${videoGenerations.pipelineStage} = ${ILLUSTRATION_STAGE.videoApproved})`,
        eq(projects.userId, input.userId),
      ),
    )
    .limit(1);
  if (!generation) throw new GenerationRequestError("選択可能なGenerationが見つかりません");
  await db
    .update(scenes)
    .set({ selectedGenerationId: generation.id, updatedAt: new Date() })
    .where(and(eq(scenes.id, input.sceneId), eq(scenes.projectId, input.projectId)));
}
