import { and, eq, inArray, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  bgmAssets,
  finalRenders,
  projects,
  scenes,
  storyboards,
  systemVideoAssets,
  videoGenerations,
} from "@/lib/db/schema";
import { apiError } from "@/lib/http";
import { assertSameOrigin } from "@/lib/security";
import { calculateStoryBodyDuration } from "@/lib/storyboard/duration";
import { isFixedOpeningScene } from "@/lib/opening/policy";
import { retimeBody, videoSettingsSchema } from "@/lib/video/project-settings";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await assertSameOrigin(request);
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "ログインが必要です" }, { status: 401 });
    const { id } = await params;
    const input = videoSettingsSchema.parse(await request.json());
    return await getDb().transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${id}))`);
      const [project] = await tx
        .select()
        .from(projects)
        .where(and(eq(projects.id, id), eq(projects.userId, user.id)));
      if (!project) return NextResponse.json({ error: "動画が見つかりません" }, { status: 404 });
      const [active] = await tx
        .select()
        .from(storyboards)
        .where(and(eq(storyboards.projectId, id), eq(storyboards.isActive, true)));
      const body = active
        ? (
            await tx
              .select()
              .from(scenes)
              .where(eq(scenes.storyboardId, active.id))
              .orderBy(scenes.order)
          ).filter((scene) => !isFixedOpeningScene(scene))
        : [];
      const [activeScene] = body.length
        ? await tx
            .select({ id: videoGenerations.id })
            .from(videoGenerations)
            .where(
              and(
                inArray(
                  videoGenerations.sceneId,
                  body.map((scene) => scene.id),
                ),
                inArray(videoGenerations.status, ["queued", "generating"]),
              ),
            )
            .limit(1)
        : [];
      const [activeRender] = await tx
        .select({ id: finalRenders.id })
        .from(finalRenders)
        .where(
          and(
            eq(finalRenders.projectId, id),
            inArray(finalRenders.status, ["queued", "rendering"]),
          ),
        )
        .limit(1);
      if (activeScene || activeRender)
        return NextResponse.json(
          { error: "処理中の映像があるため、完了後に設定を変更してください" },
          { status: 409 },
        );
      const media = await tx
        .select()
        .from(systemVideoAssets)
        .where(eq(systemVideoAssets.active, true));
      const opening =
        media.find((item) => item.id === input.openingAssetId && item.type === "opening") ?? null;
      const ending =
        media.find((item) => item.id === input.endingAssetId && item.type === "ending") ?? null;
      const [bgm] = await tx
        .select({ id: bgmAssets.id })
        .from(bgmAssets)
        .where(and(eq(bgmAssets.key, input.bgmKey), eq(bgmAssets.active, true)))
        .limit(1);
      if (
        (input.openingAssetId && !opening) ||
        (input.endingAssetId && !ending) ||
        (!bgm && input.bgmKey !== project.bgmKey)
      ) {
        return NextResponse.json({ error: "利用可能な素材を選んでください" }, { status: 400 });
      }
      const timelineChanged =
        input.targetDuration !== project.targetDuration ||
        input.openingAssetId !== project.openingAssetId ||
        input.endingAssetId !== project.endingAssetId;
      const target = calculateStoryBodyDuration(input.targetDuration, opening, ending);
      const durations =
        timelineChanged && body.length
          ? retimeBody(
              body.map((item) => item.duration),
              target,
            )
          : body.map((item) => item.duration);
      if (!durations)
        return NextResponse.json(
          {
            error:
              "現在のシーン数では選択した尺に収まりません。動画構成でシーン数を調整してください",
          },
          { status: 409 },
        );
      const now = new Date();
      for (const [index, scene] of body.entries()) {
        const duration = durations[index];
        const invalidate =
          (input.style !== project.style && !scene.watchReference) || duration !== scene.duration;
        if (invalidate)
          await tx
            .update(scenes)
            .set({ duration, selectedGenerationId: null, updatedAt: now })
            .where(eq(scenes.id, scene.id));
      }
      if (active && body.length && timelineChanged)
        await tx
          .update(storyboards)
          .set({ totalDuration: durations.reduce((sum, duration) => sum + duration, 0) })
          .where(eq(storyboards.id, active.id));
      await tx
        .update(projects)
        .set({ ...input, updatedAt: now })
        .where(eq(projects.id, id));
      return NextResponse.json({ ok: true });
    });
  } catch (error) {
    return apiError(error, "動画設定を保存できませんでした");
  }
}
