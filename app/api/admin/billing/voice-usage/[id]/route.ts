import { and, desc, eq, gte, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { reconcileVoiceUsage } from "@/lib/billing/elevenlabs";
import { roundUsd } from "@/lib/billing/calculations";
import { settleCompletedRender } from "@/lib/billing/service";
import { getDb } from "@/lib/db";
import { apiUsage, finalRenders, projectCostSettlements } from "@/lib/db/schema";
import { apiError } from "@/lib/http";
import { assertSameOrigin } from "@/lib/security";
import { isAdminEmail } from "@/lib/ui/presentation";

const reconciliation = z
  .object({
    credits: z.number().int().min(0).max(10_000_000),
    includedCredits: z.number().int().min(0).max(10_000_000),
    extraCashUsd: z.number().min(0).max(100_000),
    reference: z.string().trim().min(1).max(160),
  })
  .strict();

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await assertSameOrigin(request);
    const user = await getCurrentUser();
    if (!user || !isAdminEmail(user.email))
      return NextResponse.json({ error: "管理者権限が必要です" }, { status: 403 });
    const id = z.uuid().parse((await params).id);
    const input = reconciliation.parse(await request.json());
    const db = getDb();
    const [source] = await db
      .select({ projectId: apiUsage.projectId })
      .from(apiUsage)
      .where(eq(apiUsage.id, id));
    if (!source) return NextResponse.json({ error: "利用記録が見つかりません" }, { status: 404 });
    const result = await db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${`billing-project:${source.projectId}`}))`,
      );
      const [voice] = await tx
        .select()
        .from(apiUsage)
        .where(and(eq(apiUsage.id, id), eq(apiUsage.provider, "elevenlabs")));
      if (!voice?.voiceAccounting || voice.voiceAccounting.reconciliation) return null;
      let accounting;
      try {
        accounting = reconcileVoiceUsage(voice.voiceAccounting, voice.units, {
          ...input,
          confirmedBy: user.id,
        });
      } catch {
        return null;
      }
      const [covered] = await tx
        .select({ id: projectCostSettlements.id })
        .from(projectCostSettlements)
        .where(
          and(
            eq(projectCostSettlements.projectId, source.projectId),
            gte(projectCostSettlements.costThrough, voice.createdAt),
          ),
        )
        .limit(1);
      if (covered && voice.estimatedCost == null) return null;
      const canCorrectEstimate = !covered && voice.voiceAccounting.creditSource === "estimated";
      await tx
        .update(apiUsage)
        .set({
          voiceAccounting: accounting,
          units: input.credits,
          // The provider invoice can confirm cash after close; never reprice a posted charge.
          estimatedCost: canCorrectEstimate
            ? roundUsd((input.credits * accounting.usdPer1000) / 1000)
            : voice.estimatedCost,
        })
        .where(eq(apiUsage.id, id));
      return { retry: canCorrectEstimate };
    });
    if (!result)
      return NextResponse.json(
        { error: "使用量を照合できません。入力値と記録の状態を確認してください。" },
        { status: 409 },
      );
    if (result.retry) {
      const [render] = await db
        .select({ id: finalRenders.id })
        .from(finalRenders)
        .where(
          and(eq(finalRenders.projectId, source.projectId), eq(finalRenders.status, "completed")),
        )
        .orderBy(desc(finalRenders.completedAt))
        .limit(1);
      if (render) {
        try {
          await settleCompletedRender(render.id);
        } catch {
          return NextResponse.json({ saved: true, settlementPending: true });
        }
      }
    }
    return NextResponse.json({ saved: true });
  } catch (error) {
    return apiError(error, "利用記録の照合に失敗しました");
  }
}
