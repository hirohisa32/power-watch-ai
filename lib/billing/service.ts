import "server-only";
import { and, desc, eq, gt, isNull, lt, lte, ne, notLike, or, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import {
  apiUsage,
  finalRenders,
  monthlyBillingSettlements,
  projectCostSettlements,
} from "@/lib/db/schema";
import {
  applyIncrementalCost,
  assertBillingMonth,
  billingMonthRangeJst,
  jstBillingMonth,
  nextBillingMonth,
  roundUsd,
} from "./calculations";
import { EcbExchangeRateProvider, type ExchangeRateProvider } from "./exchange-rate";

import { captureBillingLines } from "./breakdown";
import { confirmedVoiceCreditRate, elevenLabsContract, pricePendingVoiceUsage } from "./elevenlabs";

export async function settleCompletedRender(
  renderId: string,
  exchange: ExchangeRateProvider = new EcbExchangeRateProvider(),
) {
  const db = getDb();
  const [render] = await db
    .select()
    .from(finalRenders)
    .where(and(eq(finalRenders.id, renderId), eq(finalRenders.status, "completed")))
    .limit(1);
  if (!render?.completedAt) throw new Error("完成済みRenderが見つかりません");
  if ((render.renderInput as import("@/lib/render/types").FinalRenderInput | null)?.localization?.developmentValidation)
    throw new Error("開発検証版はクライアント請求の対象外です");
  const completedAt = render.completedAt;
  const pending = await db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`billing-project:${render.projectId}`}))`,
    );
    const [existing] = await tx
      .select()
      .from(projectCostSettlements)
      .where(eq(projectCostSettlements.renderId, renderId))
      .limit(1);
    if (existing) return existing;
    const [previous] = await tx
      .select()
      .from(projectCostSettlements)
      .where(eq(projectCostSettlements.projectId, render.projectId))
      .orderBy(desc(projectCostSettlements.costThrough), desc(projectCostSettlements.createdAt))
      .limit(1);
    const rows = await tx
      .select({
        id: apiUsage.id,
        units: apiUsage.units,
        renderId: apiUsage.renderId,
        language: apiUsage.language,
        provider: apiUsage.provider,
        operation: apiUsage.operation,
        estimatedCost: apiUsage.estimatedCost,
        voiceAccounting: apiUsage.voiceAccounting,
      })
      .from(apiUsage)
      .where(
        and(
          eq(apiUsage.projectId, render.projectId),
          previous ? gt(apiUsage.createdAt, previous.costThrough) : undefined,
          lte(apiUsage.createdAt, completedAt),
          ne(apiUsage.operation, "video_generation_submit"),
          notLike(apiUsage.operation, "development:%"),
        ),
      );
    const voiceContract = elevenLabsContract();
    const voiceRate = confirmedVoiceCreditRate();
    for (const row of rows) {
      if (row.estimatedCost != null || !row.voiceAccounting) continue;
      const priced = pricePendingVoiceUsage(row.voiceAccounting, row.units, voiceContract, voiceRate);
      if (!priced) continue;
      await tx.update(apiUsage).set(priced).where(eq(apiUsage.id, row.id));
      row.estimatedCost = priced.estimatedCost;
    }
    if (
      rows.some(
        (row) =>
          row.estimatedCost == null &&
          (row.voiceAccounting != null || row.operation.startsWith("localization_")),
      )
    )
      throw new Error("この動画の翻訳・音声費用に未照合の利用があります");
    const previousTotalCostUsd = previous?.totalCostUsd ?? 0;
    const incrementalCostUsd = roundUsd(
      rows.reduce((sum, row) => sum + (row.estimatedCost ?? 0), 0),
    );
    const [created] = await tx
      .insert(projectCostSettlements)
      .values({
        projectId: render.projectId,
        renderId,
        totalCostUsd: roundUsd(previousTotalCostUsd + incrementalCostUsd),
        previousTotalCostUsd,
        incrementalCostUsd,
        costThrough: completedAt,
        breakdown: captureBillingLines(rows),
      })
      .returning();
    return created;
  });
  return pending.status === "fixed" ? pending : finalizePendingSettlement(pending.id, exchange);
}

export async function finalizePendingSettlement(
  settlementId: string,
  exchange: ExchangeRateProvider = new EcbExchangeRateProvider(),
) {
  const db = getDb();
  const [pending] = await db
    .select()
    .from(projectCostSettlements)
    .where(eq(projectCostSettlements.id, settlementId))
    .limit(1);
  if (!pending) throw new Error("コスト確定データが見つかりません");
  if (pending.status === "fixed") return pending;
  const quote = await exchange.getUsdJpy();
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`billing-project:${pending.projectId}`}))`,
    );
    const [latest] = await tx
      .select()
      .from(projectCostSettlements)
      .where(eq(projectCostSettlements.id, settlementId));
    if (latest?.status === "fixed") return latest;
    const fixedAt = new Date();
    let billingMonth = jstBillingMonth(fixedAt);
    while (true) {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`billing:${billingMonth}`}))`);
      const [month] = await tx
        .select({ status: monthlyBillingSettlements.status })
        .from(monthlyBillingSettlements)
        .where(eq(monthlyBillingSettlements.billingMonth, billingMonth))
        .limit(1);
      if (month?.status !== "closed") break;
      billingMonth = nextBillingMonth(billingMonth);
    }
    const [previousFixed] = await tx
      .select({
        totalCostJpy: sql<number>`coalesce(sum(${projectCostSettlements.incrementalCostJpy}), 0)::integer`,
      })
      .from(projectCostSettlements)
      .where(
        and(
          eq(projectCostSettlements.projectId, pending.projectId),
          eq(projectCostSettlements.status, "fixed"),
          lte(projectCostSettlements.costThrough, pending.costThrough),
        ),
      );
    const converted = applyIncrementalCost({
      previousTotalUsd: pending.previousTotalCostUsd,
      currentTotalUsd: pending.totalCostUsd,
      previousTotalJpy: previousFixed.totalCostJpy,
      usdJpyRate: quote.rate,
    });
    await tx
      .insert(monthlyBillingSettlements)
      .values({ billingMonth })
      .onConflictDoNothing({ target: monthlyBillingSettlements.billingMonth });
    const [fixed] = await tx
      .update(projectCostSettlements)
      .set({
        incrementalCostJpy: converted.incrementalJpy,
        exchangeRateUsdJpy: quote.rate,
        totalCostJpy: converted.totalJpy,
        exchangeRateSource: quote.source,
        ratePublishedAt: quote.publishedAt,
        fixedAt,
        billingMonth,
        status: "fixed",
        updatedAt: fixedAt,
      })
      .where(
        and(
          eq(projectCostSettlements.id, settlementId),
          eq(projectCostSettlements.status, "pending_rate"),
        ),
      )
      .returning();
    return fixed ?? pending;
  });
}

export async function closeBillingMonth(month: string, closedAt = new Date()) {
  assertBillingMonth(month);
  const db = getDb();
  return db.transaction(async (transaction) => {
    await transaction.execute(sql`select pg_advisory_xact_lock(hashtext(${`billing:${month}`}))`);
    const [existing] = await transaction
      .select()
      .from(monthlyBillingSettlements)
      .where(eq(monthlyBillingSettlements.billingMonth, month))
      .limit(1);
    if (existing?.status === "closed") return existing;
    const [pending] = await transaction
      .select({ value: sql<number>`count(*)::integer` })
      .from(projectCostSettlements)
      .where(eq(projectCostSettlements.status, "pending_rate"));
    if (pending.value > 0)
      throw new Error("為替レート未確定の動画があります。確定後に月締めしてください");
    const { endExclusive } = billingMonthRangeJst(month);
    const [unpriced] = await transaction
      .select({ id: apiUsage.id })
      .from(apiUsage)
      .where(
        and(
          isNull(apiUsage.estimatedCost),
          notLike(apiUsage.operation, "development:%"),
          lt(apiUsage.createdAt, endExclusive),
          or(
            sql`${apiUsage.voiceAccounting} is not null`,
            sql`${apiUsage.operation} like 'localization_%'`,
          ),
          sql`exists (select 1 from ${finalRenders} where ${finalRenders.projectId} = ${apiUsage.projectId}
        and ${finalRenders.status} = 'completed' and ${finalRenders.completedAt} >= ${apiUsage.createdAt})`,
        ),
      )
      .limit(1);
    if (unpriced)
      throw new Error("使用量または単価を確認中の動画があります。照合後に月締めしてください");
    const [monthly] = existing
      ? [existing]
      : await transaction
          .insert(monthlyBillingSettlements)
          .values({ billingMonth: month })
          .returning();
    const [totals] = await transaction
      .select({
        totalJpy: sql<number>`coalesce(sum(${projectCostSettlements.incrementalCostJpy}), 0)::integer`,
        projectCount: sql<number>`count(distinct ${projectCostSettlements.projectId})::integer`,
      })
      .from(projectCostSettlements)
      .where(
        and(
          eq(projectCostSettlements.billingMonth, month),
          eq(projectCostSettlements.status, "fixed"),
          isNull(projectCostSettlements.monthlyBillingSettlementId),
        ),
      );
    await transaction
      .update(projectCostSettlements)
      .set({ monthlyBillingSettlementId: monthly.id, updatedAt: closedAt })
      .where(
        and(
          eq(projectCostSettlements.billingMonth, month),
          eq(projectCostSettlements.status, "fixed"),
          isNull(projectCostSettlements.monthlyBillingSettlementId),
        ),
      );
    const [closed] = await transaction
      .update(monthlyBillingSettlements)
      .set({
        totalJpy: totals.totalJpy,
        projectCount: totals.projectCount,
        status: "closed",
        closedAt,
        updatedAt: closedAt,
      })
      .where(eq(monthlyBillingSettlements.id, monthly.id))
      .returning();
    return closed;
  });
}
