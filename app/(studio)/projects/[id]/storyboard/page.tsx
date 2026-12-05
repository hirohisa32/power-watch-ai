import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { assets, imageGenerationAudits, projects } from "@/lib/db/schema";
import { getActiveStoryboard } from "@/lib/storyboard/repository";
import { listSceneGenerations } from "@/lib/video/repository";
import { listProjectRenders } from "@/lib/render/repository";
import { isAdminEmail } from "@/lib/ui/presentation";
import { FinalRenderPanel } from "./final-render-panel";
import { StoryboardEditor } from "./storyboard-editor";
import { HAYASHI_VOICE } from "@/lib/system-media/config";
import { ProjectStepper } from "../project-stepper";
import { getProjectWorkflowStatus } from "@/lib/ui/project-workflow";
import { ProjectSubnav } from "../project-subnav";
import {
  calculateStoryBodyDuration,
  effectiveSystemAssetDurationSeconds,
} from "@/lib/storyboard/duration";
import { resolveSystemVideoAssetSelection } from "@/lib/system-media/repository";
import { isFixedOpeningScene } from "@/lib/opening/policy";
import { approvedIllustrationImage, ILLUSTRATION_STAGE, visualReviewSchema } from "@/lib/image/illustration-review";
import { matchesIllustrationKeyframePrompt } from "@/lib/image/prompt";
import { filmHandoff } from "@/lib/video/film-sequence";
import type { FinalRenderInput } from "@/lib/render/types";
import { buildLocalizationInput, canLocalize, estimateLocalization } from "@/lib/render/localization";
import { localizationModel } from "@/lib/render/localization-provider";
import { narrationConfig } from "@/lib/audio/config";
import { videoLanguages } from "@/lib/video/languages";
import { LocalizationPanel } from "./localization-panel";

export const metadata: Metadata = { title: "動画構成" };
export const dynamic = "force-dynamic";

export default async function StoryboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ section?: string }>;
}) {
  const { id } = await params;
  const { section } = await searchParams;
  const user = await requireUser();
  const isAdmin = isAdminEmail(user.email);
  const db = getDb();
  const [project] = await db
    .select()
    .from(projects)
    .where(and(eq(projects.id, id), eq(projects.userId, user.id)))
    .limit(1);
  if (!project) notFound();
  const active = await getActiveStoryboard(id);
  if (!active) notFound();
  const watchAssets = await db
    .select({ label: assets.label })
    .from(assets)
    .where(eq(assets.projectId, id));
  const [generations, allRenders, opening, ending] = await Promise.all([
    listSceneGenerations(id),
    listProjectRenders(id),
    resolveSystemVideoAssetSelection(project.openingAssetId, "opening"),
    resolveSystemVideoAssetSelection(project.endingAssetId, "ending"),
  ]);
  const renders = allRenders.filter((render) => !(render.renderInput as FinalRenderInput | null)?.localization);
  const latestCompleted = renders.find((render) => render.status === "completed");
  const sourceInput = latestCompleted?.renderInput as FinalRenderInput | null;
  const configuredTarget = project.targetDuration;
  const localizationSource = canLocalize(sourceInput) && (configuredTarget === 60 || configuredTarget === 90)
    ? latestCompleted : undefined;
  const estimates = localizationSource && sourceInput && (configuredTarget === 60 || configuredTarget === 90)
    ? videoLanguages.filter((language) => language !== sourceInput.language).map((language) => ({
        language,
        ...estimateLocalization(buildLocalizationInput(sourceInput, localizationSource.id, language, configuredTarget),
          localizationModel(), narrationConfig().pricePerThousandCharacters),
      })) : [];
  const languageVersions = allRenders.flatMap((render) => {
    const renderInput = render.renderInput as FinalRenderInput | null;
    if (!renderInput?.localization) return [];
    return [{
      id: render.id, status: render.status, language: renderInput.language, durationMs: render.durationMs,
      sourceVersion: renders.find((source) => source.id === renderInput.localization?.sourceRenderId)?.version,
      errorMessage: render.errorMessage,
      sourceRenderId: renderInput.localization.sourceRenderId,
      targetSeconds: renderInput.localization.targetSeconds,
      developmentValidation: renderInput.localization.developmentValidation,
      translationUsd: renderInput.localization.developmentValidation ? undefined : renderInput.localization.translationUsd,
      narrationUsd: renderInput.localization.developmentValidation ? undefined : renderInput.localization.narrationUsd,
    }];
  });
  const plannedBodyDuration = calculateStoryBodyDuration(
    project.targetDuration as 60 | 90,
    opening,
    ending,
  );
  const currentBodyDuration = active.scenes
    .filter((scene) => !isFixedOpeningScene(scene))
    .reduce((sum, scene) => sum + scene.duration, 0);
  const storyboardTargetDuration =
    currentBodyDuration === project.targetDuration ? project.targetDuration : plannedBodyDuration;
  const workflow = getProjectWorkflowStatus({
    hasStoryboard: true,
    scenes: active.scenes,
    generations,
    renders,
  });
  const auditImages = project.style === "animation" ? await db.select().from(imageGenerationAudits)
    .where(and(eq(imageGenerationAudits.projectId, id), eq(imageGenerationAudits.status, "completed")))
    .orderBy(desc(imageGenerationAudits.generatedAt)) : [];
  const illustrationImages = auditImages.flatMap((image) => {
    const scene = active.scenes.find((item) => item.id === image.sceneId);
    if (!scene || image.purpose === "character_reference" || !image.outputObjectKey ||
      !generations.some((generation) => generation.id === image.videoId && generation.pipelineStage === ILLUSTRATION_STAGE.imageReview)) return [];
    const review = visualReviewSchema.safeParse(image.qualityGate.visualReview);
    const handoff = scene.filmContinuity?.entryMode === "continuous"
      ? filmHandoff(scene, active.scenes, generations, true) : null;
    const matches = matchesIllustrationKeyframePrompt(image.prompt, scene, project) &&
      (scene.filmContinuity?.entryMode !== "continuous" ||
        Boolean(handoff?.outputObjectKey && image.referenceObjectKeys.includes(handoff.outputObjectKey)));
    return [{ id: image.id, sceneId: image.sceneId, decision: matches ? (review.data?.decision ?? "pending") : "stale",
      reason: matches ? (review.data?.reason ?? "") : "シーンの映像指示が更新されています",
      approved: matches && approvedIllustrationImage(image.qualityGate),
      characterImages: auditImages.filter((reference) => reference.purpose === "character_reference" && reference.outputObjectKey && image.referenceObjectKeys.includes(reference.outputObjectKey)).map((reference) => reference.id),
    }];
  });
  return (
    <main className="content storyboard-page">
      <div className="page-head project-page-head">
        <div>
          <Link href={`/projects/${id}`} className="hint">
            <ArrowLeft size={12} /> プロジェクト詳細
          </Link>
          <p className="eyebrow">動画構成 · バージョン {active.storyboard.version}</p>
          <h1>{project.title}</h1>
          <p className="lead">
            シーンごとの映像、ナレーション、字幕を確認し、気になる部分だけ修正できます。
          </p>
        </div>
      </div>
      <ProjectSubnav
        projectId={id}
        active={section === "completed" ? "completed" : "storyboard"}
        hasCompletedVideo={workflow.phase === "COMPLETED"}
      />
      <ProjectStepper
        currentStep={workflow.currentStep}
        processing={workflow.phase === "SCENES_GENERATING" || workflow.phase === "FINAL_RENDERING"}
        statusLabel={workflow.label}
      />
      <StoryboardEditor
        projectId={id}
        illustrationMode={project.style === "animation"}
        illustrationImages={illustrationImages}
        targetDuration={storyboardTargetDuration}
        finalDuration={project.targetDuration}
        hasCompletedRender={renders.some((render) => render.status === "completed")}
        latestCompletedRenderAt={renders.filter((render) => render.status === "completed")
          .reduce((latest, render) => Math.max(latest, (render.completedAt ?? render.createdAt).getTime()), 0)}
        assetLabels={watchAssets.map((asset) => asset.label)}
        initialScenes={active.scenes.map((scene) => ({
          ...scene,
          createdAt: scene.createdAt.toISOString(),
          updatedAt: scene.updatedAt.toISOString(),
        }))}
        initialGenerations={generations.map((generation) => ({
          ...generation,
          createdAt: generation.createdAt.toISOString(),
          updatedAt: generation.updatedAt.toISOString(),
          completedAt: generation.completedAt?.toISOString() ?? null,
        }))}
        systemMedia={{
          opening: opening
            ? {
                name: opening.displayName,
                duration: effectiveSystemAssetDurationSeconds(opening),
                sourceDuration: opening.durationMs / 1_000,
              }
            : null,
          ending: ending
            ? {
                name: ending.displayName,
                duration: effectiveSystemAssetDurationSeconds(ending),
                sourceDuration: ending.durationMs / 1_000,
              }
            : null,
        }}
        showTechnical={isAdmin}
      />
      <section className="panel fixed-narration-panel">
        <p className="eyebrow">ナレーション</p>
        <h2>{HAYASHI_VOICE.name}</h2>
        <p className="hint">
          {HAYASHI_VOICE.model}／通常生成ではこの声に固定されます。別の声への自動変更は行いません。
        </p>
      </section>
      <FinalRenderPanel
        projectId={id}
        renders={renders.map((render) => ({
          id: render.id,
          version: render.version,
          status: render.status,
          width: render.width,
          height: render.height,
          fps: render.fps,
          durationMs: render.durationMs,
          estimatedCost: render.estimatedCost,
          errorCode: render.errorCode,
          errorMessage: render.errorMessage,
          narrationTimingReview: (render.renderInput as FinalRenderInput | null)?.filmNarrationTiming === "review",
          createdAt: render.createdAt.toISOString(),
        }))}
        showTechnical={isAdmin}
        hasLocalization={estimates.length > 0}
      />
      {(latestCompleted || languageVersions.length > 0) && <LocalizationPanel
        projectId={id} sourceId={localizationSource?.id} targetSeconds={configuredTarget}
        quotes={estimates} versions={languageVersions}
      />}
    </main>
  );
}
