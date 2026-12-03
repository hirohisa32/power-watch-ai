import { and, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { assets, imageGenerationAudits, projects } from "@/lib/db/schema";
import { narrationConfig } from "@/lib/audio/config";
import { HAYASHI_VOICE } from "@/lib/system-media/config";
import { resolveSystemVideoAssetSelection } from "@/lib/system-media/repository";
import { getActiveStoryboard } from "@/lib/storyboard/repository";
import { isFixedOpeningScene } from "@/lib/opening/policy";
import { estimateSceneBatch } from "@/lib/video/project-settings";
import { modelForStyle, videoConfig } from "@/lib/video/config";
import { getRunwayAccountStatus } from "@/lib/video/runway";
import { listSceneGenerations } from "@/lib/video/repository";
import { apiError } from "@/lib/http";
import { imageGenerationConfig } from "@/lib/image/config";
import { characterKeyForScene } from "@/lib/image/prompt";
import { illustrationStyleReferencePreview } from "@/lib/image/style-reference";
import { sceneVisualMethod, sceneVisualMethodLabel } from "@/lib/video/scene-visual-method";
import { filmHandoff, readyIllustrationScenes } from "@/lib/video/film-sequence";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "ログインが必要です" }, { status: 401 });
    const { id } = await params;
    const query = new URL(request.url).searchParams;
    const sceneId = z.uuid().nullable().parse(query.get("sceneId"));
    const step = z.enum(["image", "video"]).nullable().parse(query.get("step"));
    const useRunway = Boolean(sceneId && step === "video" && query.get("motion") === "runway");
    const db = getDb();
    const [project] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, id), eq(projects.userId, user.id)))
      .limit(1);
    if (!project) return NextResponse.json({ error: "動画が見つかりません" }, { status: 404 });
    const [active, generations, opening, ending, photos, imageStats] = await Promise.all([
      getActiveStoryboard(id),
      listSceneGenerations(id),
      resolveSystemVideoAssetSelection(project.openingAssetId, "opening"),
      resolveSystemVideoAssetSelection(project.endingAssetId, "ending"),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(assets)
        .where(eq(assets.projectId, id)),
      db
        .select({ average: sql<string | null>`avg(${imageGenerationAudits.costUsd})` })
        .from(imageGenerationAudits)
        .where(
          and(
            eq(imageGenerationAudits.projectId, id),
            eq(imageGenerationAudits.model, imageGenerationConfig().model),
            eq(imageGenerationAudits.status, "completed"),
          ),
        ),
    ]);
    const body = (active?.scenes ?? []).filter((scene) => !isFixedOpeningScene(scene));
    const batchImage = !sceneId && step === "image" && project.style === "animation";
    const targets = batchImage ? readyIllustrationScenes(body, generations) : body.filter((scene) => (sceneId || project.style !== "animation" || scene.watchReference) && (
      sceneId
        ? scene.id === sceneId
        : (scene.watchReference || scene.filmContinuity?.entryMode !== "continuous" ||
          Boolean(filmHandoff(scene, body, generations, project.style === "animation"))) && !generations.some(
            (generation) =>
              generation.sceneId === scene.id &&
              (["queued", "generating"].includes(generation.status) ||
                (generation.id === scene.selectedGenerationId &&
                  generation.status === "completed")),
          )),
    );
    if (!targets.length)
      return NextResponse.json({ error: "生成対象のシーンがありません" }, { status: 409 });
    const standardEstimate = estimateSceneBatch(
      targets,
      modelForStyle(project.style),
      videoConfig().creditCostUsd,
      useRunway ? "cinematic_real" : project.style,
    );
    const estimate = step === "image" ? { ...standardEstimate, credits: 0, runwayUsd: 0 } : standardEstimate;
    const balance = estimate.credits === 0 ? null : (await getRunwayAccountStatus().catch(() => null))?.creditBalance ?? null;
    const avg = imageStats[0]?.average == null ? null : Number(imageStats[0].average);
    const characters = new Set(
      targets
        .filter((scene) => !scene.watchReference)
        .map(characterKeyForScene).filter(Boolean),
    );
    const illustrationReferencePreview = project.style === "animation"
      ? illustrationStyleReferencePreview(targets)
      : null;
    return NextResponse.json({
      ...estimate,
      balance,
      style: project.style,
      sceneVisualMethod: targets.length === 1
        ? sceneVisualMethodLabel(sceneVisualMethod(targets[0], useRunway ? "cinematic_real" : project.style))
        : null,
      illustrationReferencePreview,
      usesIllustrationReference: Boolean(illustrationReferencePreview && step !== "video"),
      finalDuration: project.targetDuration,
      bodyCount: body.length,
      targetCount: targets.length,
      targetIds: targets.map((scene) => scene.id),
      photos: photos[0]?.count ?? 0,
      opening: opening?.displayName ?? "なし",
      ending: ending?.displayName ?? "なし",
      narrator: `${HAYASHI_VOICE.name} / ${HAYASHI_VOICE.model}`,
      imageUsd:
        estimate.storyCount === 0 || step === "video"
          ? 0
          : avg === null
            ? null
            : avg * (estimate.storyCount + characters.size),
      narrationUsd:
        (body.reduce(
          (sum, scene) =>
            sum +
            (scene.narration?.length ?? 0) +
            (scene.dialogue ?? []).reduce((count, line) => count + line.text.length, 0),
          0,
        ) *
          narrationConfig().pricePerThousandCharacters) /
        1000,
    });
  } catch (error) {
    return apiError(error, "生成前の確認情報を取得できませんでした");
  }
}
