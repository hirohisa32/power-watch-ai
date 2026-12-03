import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { projects, scenes, storyboards, videoGenerations } from "@/lib/db/schema";
import { apiError } from "@/lib/http";
import { assertSameOrigin } from "@/lib/security";
import { VercelVideoJobQueue } from "@/lib/video/queue";
import { createGenerationJob, markEnqueueFailed } from "@/lib/video/repository";
import { isFixedOpeningScene } from "@/lib/opening/policy";
import { ensureRunwayCredits } from "@/lib/video/balance";
import { estimateSceneBatch } from "@/lib/video/project-settings";
import { modelForStyle, videoConfig } from "@/lib/video/config";
import { z } from "zod";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await assertSameOrigin(request);
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "ログインが必要です" }, { status: 401 });
    const { id } = await params;
    const { expectedStyle } = z.object({ expectedStyle: z.enum(["cinematic_real", "animation"]).optional() }).parse(await request.json().catch(() => ({})));
    const db = getDb();
    const candidates = await db
      .select({
        id: scenes.id,
        preset: scenes.preset,
        storyPhase: scenes.storyPhase,
        duration: scenes.duration,
        watchReference: scenes.watchReference,
        selectedGenerationId: scenes.selectedGenerationId,
        style: projects.style,
      })
      .from(scenes)
      .innerJoin(projects, eq(projects.id, scenes.projectId))
      .innerJoin(storyboards, eq(storyboards.id, scenes.storyboardId))
      .where(
        and(eq(scenes.projectId, id), eq(projects.userId, user.id), eq(storyboards.isActive, true)),
      );
    if (!candidates.length)
      return NextResponse.json({ error: "Storyboardが見つかりません" }, { status: 404 });
    if (expectedStyle && candidates[0].style !== expectedStyle)
      return NextResponse.json({ error: "画風が変更されました。画面を更新して生成条件を確認してください" }, { status: 409 });
    const existing = await db
      .select({
        id: videoGenerations.id,
        sceneId: videoGenerations.sceneId,
        status: videoGenerations.status,
      })
      .from(videoGenerations)
      .where(eq(videoGenerations.projectId, id));
    const activeSceneIds = new Set(
      existing
        .filter((item) => ["queued", "generating"].includes(item.status))
        .map((item) => item.sceneId),
    );
    const completedGenerationIds = new Set(
      existing.filter((item) => item.status === "completed").map((item) => item.id),
    );
    const queue = new VercelVideoJobQueue();
    const queued: string[] = [];
    const targets = candidates.filter(
      (item) =>
        (item.style !== "animation" || item.watchReference) &&
        !isFixedOpeningScene(item) &&
        !activeSceneIds.has(item.id) &&
        (!item.selectedGenerationId || !completedGenerationIds.has(item.selectedGenerationId)),
    );
    const requiredCredits = estimateSceneBatch(targets, modelForStyle(candidates[0].style), videoConfig().creditCostUsd).credits;
    if (requiredCredits === null) return NextResponse.json({ error: "生成費用を確認できませんでした" }, { status: 409 });
    await ensureRunwayCredits(requiredCredits);
    for (const scene of targets) {
      const created = await createGenerationJob({
        projectId: id,
        sceneId: scene.id,
        userId: user.id,
        expectedStyle: candidates[0].style,
      });
      try {
        await queue.enqueue({ jobId: created.job.id, cycle: 0 });
        queued.push(created.generation.id);
      } catch (error) {
        await markEnqueueFailed(
          created.job.id,
          error instanceof Error ? error.message : "Queue send failed",
        );
      }
    }
    return NextResponse.json(
      { queued: queued.length, generationIds: queued, requiredCredits },
      { status: 202 },
    );
  } catch (error) {
    return apiError(error, "未生成Sceneの一括生成を開始できませんでした");
  }
}
