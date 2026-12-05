import "server-only";
import { and, desc, eq, max, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { finalRenders, projects, renderJobs } from "@/lib/db/schema";
import { buildLocalizationInput, canLocalize } from "./localization";
import type { VideoLanguage } from "@/lib/video/languages";
import { RenderRequestError } from "./repository";
import type { FinalRenderInput } from "./types";
import { jaegerLanguageQa } from "@/lib/audio/jaeger-language-qa";

export async function createLocalizedRenderJob(input: {
  projectId: string;
  userId: string;
  sourceRenderId: string;
  language: VideoLanguage;
  developmentValidation?: true;
}) {
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${input.projectId}))`);
    const [source] = await tx
      .select({ render: finalRenders, targetSeconds: projects.targetDuration })
      .from(finalRenders)
      .innerJoin(projects, eq(projects.id, finalRenders.projectId))
      .where(
        and(
          eq(projects.id, input.projectId),
          eq(projects.userId, input.userId),
          eq(finalRenders.id, input.sourceRenderId),
          eq(finalRenders.status, "completed"),
        ),
      )
      .limit(1);
    const snapshot = source?.render.renderInput as FinalRenderInput | null;
    const targetSeconds = input.developmentValidation
      ? (source?.render.durationMs ?? 0) / 1000
      : source?.targetSeconds;
    if (
      !source?.render.outputObjectKey ||
      !canLocalize(snapshot) ||
      snapshot?.language === input.language ||
      !targetSeconds ||
      (input.developmentValidation
        ? targetSeconds < 15 || targetSeconds > 120
        : targetSeconds !== 60 && targetSeconds !== 90)
    )
      throw new RenderRequestError("この完成版から指定の言語版を作成できません");

    // Reopen only a development draft stopped by the original text validator.
    // Queue retries, in-flight attempts and ambiguous provider failures are reused.
    const [existing] = await tx
      .select({ render: finalRenders, job: renderJobs })
      .from(finalRenders)
      .innerJoin(renderJobs, eq(renderJobs.renderId, finalRenders.id))
      .where(
        and(
          eq(finalRenders.projectId, input.projectId),
          sql`${finalRenders.renderInput}->'localization'->>'sourceRenderId' = ${input.sourceRenderId}`,
          sql`${finalRenders.renderInput}->>'language' = ${input.language}`,
          sql`${finalRenders.renderInput}->'localization'->>'targetSeconds' = ${String(targetSeconds)}`,
          sql`coalesce(${finalRenders.renderInput}->'localization'->>'developmentValidation', 'false') = ${String(Boolean(input.developmentValidation))}`,
        ),
      )
      .orderBy(desc(finalRenders.version))
      .limit(1);
    const previousRevision =
      (existing?.render.renderInput as FinalRenderInput | null)?.localization?.translationGateRevision;
    const textGateFailed = input.developmentValidation && existing?.render.status === "failed" &&
      existing.job.status === "failed" && (existing.render.errorCode === "LOCALIZATION_OVERLAY_MISMATCH" ||
        existing.render.errorCode === "LOCALIZATION_FACTS_CHANGED");
    const usePreparedDraft = textGateFailed && previousRevision === 2 &&
      input.sourceRenderId === jaegerLanguageQa.sourceRenderId && input.language !== "ja";
    if (existing && !(textGateFailed && previousRevision == null) && !usePreparedDraft) return existing;

    const [active] = await tx
      .select({ id: renderJobs.id })
      .from(renderJobs)
      .where(
        and(
          eq(renderJobs.projectId, input.projectId),
          sql`(${renderJobs.status} = 'queued' or
          (${renderJobs.status} = 'rendering' and ${renderJobs.updatedAt} > now() - interval '16 minutes'))`,
        ),
      )
      .limit(1);
    if (active) throw new RenderRequestError("別の完成動画を作成中です。完了後に操作してください");

    const renderInput = buildLocalizationInput(
      snapshot!,
      source.render.id,
      input.language,
      targetSeconds,
      input.developmentValidation,
    );
    if (input.developmentValidation && renderInput.localization)
      renderInput.localization.translationGateRevision = usePreparedDraft ? 3 : 2;
    const [latest] = await tx
      .select({ version: max(finalRenders.version) })
      .from(finalRenders)
      .where(eq(finalRenders.projectId, input.projectId));
    const [render] = await tx
      .insert(finalRenders)
      .values({
        projectId: input.projectId,
        storyboardId: source.render.storyboardId,
        version: (latest.version ?? 0) + 1,
        bgmKey: source.render.bgmKey,
        renderInput,
      })
      .returning();
    const [job] = await tx
      .insert(renderJobs)
      .values({ projectId: input.projectId, renderId: render.id })
      .returning();
    return { render, job };
  });
}
