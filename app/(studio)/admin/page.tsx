import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq, gte, isNotNull, isNull, like, lt, notLike, or, sql } from "drizzle-orm";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { billingMonthRangeJst, jstBillingMonth, roundUsd } from "@/lib/billing/calculations";
import { getDb } from "@/lib/db";
import {
  apiUsage,
  finalRenders,
  monthlyBillingSettlements,
  projectCostSettlements,
  projects,
  renderJobs,
  videoGenerations,
} from "@/lib/db/schema";
import { isAdminEmail } from "@/lib/ui/presentation";
import { BillingActions } from "./billing-actions";
import { runwayBalanceWarning } from "@/lib/video/balance";
import { getRunwayAccountStatus } from "@/lib/video/runway";
import { languageLabels, type VideoLanguage } from "@/lib/video/languages";
import { BillingLineDetails, BillingOverview } from "./billing-overview";
import { VoiceReconciliation } from "./voice-reconciliation";

export const metadata: Metadata = { title: "管理" };
export const dynamic = "force-dynamic";

const yen = new Intl.NumberFormat("ja-JP", { style: "currency", currency: "JPY" });
const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});
const jstDate = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const user = await requireUser();
  if (!isAdminEmail(user.email)) notFound();
  const db = getDb();
  const currentMonth = jstBillingMonth(new Date());
  const requested = (await searchParams).month;
  const selectedMonth =
    requested && /^\d{4}-(0[1-9]|1[0-2])$/.test(requested) ? requested : currentMonth;
  const period = billingMonthRangeJst(selectedMonth);
  const renderLanguage = sql<VideoLanguage>`case when ${finalRenders.renderInput}->>'language' in ('ja','en','zh')
    then ${finalRenders.renderInput}->>'language' else ${projects.language}::text end`;
  const countRenders = (key: string) => {
    const range = billingMonthRangeJst(key);
    return db.select({ language: renderLanguage, count: sql<number>`count(*)::integer` })
      .from(finalRenders).innerJoin(projects, eq(projects.id, finalRenders.projectId))
      .where(and(eq(finalRenders.status, "completed"), gte(finalRenders.completedAt, range.start),
        sql`coalesce(${finalRenders.renderInput}->'localization'->>'developmentValidation', 'false') = 'false'`,
        lt(finalRenders.completedAt, range.endExclusive))).groupBy(renderLanguage);
  };
  const [
    providerCosts, generations, jobs, [projectCount], costs, monthly, runwayAccount,
    selectedCounts, currentCounts, [credits], voiceRows, [unpriced], developmentUsage,
  ] = await Promise.all([
    db
      .select({ provider: apiUsage.provider, total: sql<number>`coalesce(sum(${apiUsage.estimatedCost}), 0)::double precision` })
      .from(apiUsage)
      .where(notLike(apiUsage.operation, "development:%"))
      .groupBy(apiUsage.provider),
    db.select().from(videoGenerations).orderBy(desc(videoGenerations.createdAt)).limit(50),
    db.select().from(renderJobs).orderBy(desc(renderJobs.createdAt)).limit(50),
    db.select({ value: sql<number>`count(*)` }).from(projects),
    db
      .select({
        id: projectCostSettlements.id,
        projectId: projectCostSettlements.projectId,
        title: projects.title,
        renderId: finalRenders.id,
        version: finalRenders.version,
        language: renderLanguage,
        breakdown: projectCostSettlements.breakdown,
        totalCostUsd: projectCostSettlements.totalCostUsd,
        incrementalCostUsd: projectCostSettlements.incrementalCostUsd,
        exchangeRateUsdJpy: projectCostSettlements.exchangeRateUsdJpy,
        totalCostJpy: projectCostSettlements.totalCostJpy,
        incrementalCostJpy: projectCostSettlements.incrementalCostJpy,
        exchangeRateSource: projectCostSettlements.exchangeRateSource,
        fixedAt: projectCostSettlements.fixedAt,
        billingMonth: projectCostSettlements.billingMonth,
        status: projectCostSettlements.status,
      })
      .from(projectCostSettlements)
      .innerJoin(projects, eq(projects.id, projectCostSettlements.projectId))
      .innerJoin(finalRenders, eq(finalRenders.id, projectCostSettlements.renderId))
      .orderBy(desc(projectCostSettlements.createdAt)),
    db
      .select()
      .from(monthlyBillingSettlements)
      .orderBy(desc(monthlyBillingSettlements.billingMonth)),
    getRunwayAccountStatus().catch(() => null),
    countRenders(selectedMonth),
    selectedMonth === currentMonth ? Promise.resolve(null) : countRenders(currentMonth),
    db.select({
      knownUnits: sql<number>`coalesce(sum(${apiUsage.units}) filter (where ${apiUsage.voiceAccounting}->>'creditSource' <> 'estimated'), 0)::double precision`,
      unknownUnits: sql<number>`count(*) filter (where ${apiUsage.voiceAccounting}->>'creditSource' = 'estimated')::integer`,
      rows: sql<number>`count(*)::integer`,
    }).from(apiUsage).where(and(isNotNull(apiUsage.voiceAccounting), notLike(apiUsage.operation, "development:%"), gte(apiUsage.createdAt, period.start),
      lt(apiUsage.createdAt, period.endExclusive))),
    db.select({ id: apiUsage.id, title: projects.title, language: apiUsage.language, units: apiUsage.units,
      completedRenderId: finalRenders.id,
      requestId: apiUsage.requestId, accounting: apiUsage.voiceAccounting, usd: apiUsage.estimatedCost,
    }).from(apiUsage).innerJoin(projects, eq(projects.id, apiUsage.projectId))
      .leftJoin(finalRenders, and(eq(finalRenders.id, apiUsage.renderId), eq(finalRenders.status, "completed"))).where(and(
      isNotNull(apiUsage.voiceAccounting),
      notLike(apiUsage.operation, "development:%"),
      gte(apiUsage.createdAt, period.start), lt(apiUsage.createdAt, period.endExclusive),
    )).orderBy(sql`(${apiUsage.voiceAccounting}->>'extraCashUsd' is null) desc`, desc(apiUsage.createdAt)).limit(50),
    db.select({ count: sql<number>`count(*)::integer` }).from(apiUsage).where(and(
      isNull(apiUsage.estimatedCost), gte(apiUsage.createdAt, period.start), lt(apiUsage.createdAt, period.endExclusive),
      notLike(apiUsage.operation, "development:%"),
      or(isNotNull(apiUsage.voiceAccounting), sql`${apiUsage.operation} like 'localization_%'`),
    )),
    db.select({
      language: apiUsage.language, provider: apiUsage.provider, operation: apiUsage.operation,
      count: sql<number>`count(*)::integer`,
      inputTokens: sql<number>`coalesce(sum(${apiUsage.inputTokens}), 0)::integer`,
      outputTokens: sql<number>`coalesce(sum(${apiUsage.outputTokens}), 0)::integer`,
      units: sql<number | null>`sum(${apiUsage.units})::integer`,
      cost: sql<number | null>`case when count(*) filter (where ${apiUsage.estimatedCost} is null) = 0 then sum(${apiUsage.estimatedCost})::double precision end`,
    }).from(apiUsage).where(and(like(apiUsage.operation, "development:%"), gte(apiUsage.createdAt, period.start),
      lt(apiUsage.createdAt, period.endExclusive))).groupBy(apiUsage.language, apiUsage.provider, apiUsage.operation),
  ]);
  const providerTotals = Object.fromEntries(providerCosts.map((row) => [row.provider, row.total]));
  const total = Object.values(providerTotals).reduce((sum, value) => sum + value, 0);
  const runwayStatus = runwayAccount ? runwayBalanceWarning(runwayAccount.creditBalance) : null;
  const monthKeys = Array.from(
    new Set([
      currentMonth,
      ...monthly.map((row) => row.billingMonth),
      ...costs.flatMap((row) => (row.billingMonth ? [row.billingMonth] : [])),
    ]),
  )
    .sort()
    .reverse();
  const selectedCosts = costs.filter(
    (row) => row.billingMonth === selectedMonth && row.status === "fixed",
  );
  const pendingRates = costs.filter((row) => row.status === "pending_rate");
  const selectedClosed = monthly.find(
    (row) => row.billingMonth === selectedMonth && row.status === "closed",
  );
  const selectedTotal =
    selectedClosed?.totalJpy ??
    selectedCosts.reduce((sum, row) => sum + (row.incrementalCostJpy ?? 0), 0);
  const selectedProjects =
    selectedClosed?.projectCount ?? new Set(selectedCosts.map((row) => row.projectId)).size;
  const currentClosed = monthly.find(
    (row) => row.billingMonth === currentMonth && row.status === "closed",
  );
  const currentCosts = costs.filter(
    (row) => row.billingMonth === currentMonth && row.status === "fixed",
  );
  const currentTotal =
    currentClosed?.totalJpy ??
    currentCosts.reduce((sum, row) => sum + (row.incrementalCostJpy ?? 0), 0);
  const currentVideos = (currentCounts ?? selectedCounts).reduce((sum, row) => sum + row.count, 0);
  const counts = { ja: 0, en: 0, zh: 0 };
  for (const row of selectedCounts) counts[row.language] = row.count;
  const lines = selectedCosts.flatMap((row) => row.breakdown ?? []);
  const pendingVoiceRenders = new Map<string, string>();
  for (const row of voiceRows) {
    if (row.completedRenderId && row.usd == null && row.units != null)
      pendingVoiceRenders.set(row.completedRenderId,
        `${row.title} · ${row.language ? languageLabels[row.language] : "言語未記録"}`);
  }
  const undistributedUsd = roundUsd(selectedCosts.filter((row) => !row.breakdown)
    .reduce((sum, row) => sum + row.incrementalCostUsd, 0));
  const [year, month] = currentMonth.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();

  return (
    <main className="content">
      <div className="page-head">
        <div>
          <p className="eyebrow">管理者専用</p>
          <h1>運用状況</h1>
          <p className="lead">API利用量、生成実費、処理状況、エラーを確認できます。</p>
        </div>
        <div><Link href="/admin/narration-quality" className="btn">Narration品質</Link> <Link href="/admin/bgm" className="btn">BGMライブラリ</Link></div>
      </div>
      <section className="billing-hero">
        <div>
          <p className="eyebrow">今月の請求予定額</p>
          <strong>{yen.format(currentTotal)}</strong>
          <p>
            {year}年{month}月1日〜{month}月{lastDay}日（JST）
          </p>
        </div>
        <div>
          <span>今月の完成動画</span>
          <strong>{currentVideos}本</strong>
        </div>
        <div>
          <span>1本あたり平均</span>
          <strong>
            {yen.format(currentVideos ? Math.round(currentTotal / currentVideos) : 0)}
          </strong>
        </div>
        <div>
          <span>状態</span>
          <strong className="billing-status">{currentClosed ? "締め済み" : "未締め"}</strong>
        </div>
      </section>
      <BillingOverview monthLabel={formatMonth(selectedMonth)} totalJpy={selectedTotal} closed={Boolean(selectedClosed)}
        counts={counts} lines={lines} undistributedUsd={undistributedUsd} credits={credits} unpricedCount={unpriced.count} />
      {developmentUsage.length > 0 && <details className="panel admin-section billing-disclosure">
        <summary>開発検証の利用実績（請求対象外）</summary>
        <div className="admin-table">
          {developmentUsage.map((row) => <div key={row.operation}>
            <span>{row.language ? languageLabels[row.language] : "言語未記録"} · {
              row.operation.includes("_sample_") ? "試聴音声" :
                row.operation.includes("_translation_") ? "翻訳" :
                  row.operation.includes("_review_") ? "翻訳レビュー" :
                    row.provider === "elevenlabs" ? "ナレーション" : "動画出力"
            }<small>{row.count}件 · {row.provider === "openai" ? `入力 ${row.inputTokens} / 出力 ${row.outputTokens} tokens`
              : row.provider === "elevenlabs" ? `${row.units ?? "未照合"} credits` : "既存素材"}</small></span>
            <span>{row.cost == null ? "原価未確定" : usd.format(row.cost)}</span>
          </div>)}
        </div>
      </details>}
      {pendingVoiceRenders.size > 0 && <div className="panel admin-section">
        <h2>音声費用の精算待ち</h2>
        {[...pendingVoiceRenders].map(([renderId, title]) => (
          <div className="billing-voice-row" key={renderId}>
            <span>{title}</span>
            <BillingActions renderId={renderId} />
          </div>
        ))}
      </div>}
      {voiceRows.length > 0 && <details className="panel admin-section billing-disclosure">
        <summary>ElevenLabs利用記録と請求書の照合（最大50件）</summary>
        <p className="hint">該当リクエスト分だけを記録します。ワークスペース全体の支払額は転記しません。</p>
        {voiceRows.map((item) => <div className="billing-voice-row" key={item.id}>
          <strong>{item.title} · {item.language ? languageLabels[item.language] : "言語未記録"}</strong>
          <small>{item.requestId} · {item.usd == null ? "請求額の確定待ち" : usd.format(item.usd)}</small>
          <small>使用量 {item.units ?? "未照合"} · 契約内 {item.accounting?.includedCredits ?? "未確認"}
            {" · "}追加支払 {item.accounting?.extraCashUsd == null ? "未確認" : usd.format(item.accounting.extraCashUsd)}</small>
          {item.accounting?.extraCashUsd == null && <VoiceReconciliation
            id={item.id} units={item.accounting?.creditSource === "estimated" ? null : item.units} />}
        </div>)}
      </details>}
      {runwayAccount && (
        <section className={`panel admin-section ${runwayStatus?.low ? "warning-panel" : ""}`}>
          <h2>Runway残高</h2>
          <div className="admin-table">
            <div><span>現在の残高</span><span>{runwayAccount.creditBalance.toLocaleString()} credits</span></div>
            <div><span>5秒Scene換算</span><span>約{Math.floor(runwayAccount.creditBalance / 60)} Scene</span></div>
            <div><span>状態</span><span>{runwayStatus?.low ? "残高が少なくなっています" : "十分な残高があります"}</span></div>
          </div>
          {runwayStatus?.low && <p className="hint">Runway管理画面で自動補充設定と請求方法を確認してください。</p>}
        </section>
      )}
      {pendingRates.length > 0 && (
        <section className="panel admin-section billing-warning">
          <h2>為替レート未確定</h2>
          <p>
            為替レートを取得できませんでした。動画のUSD実費は保持されています。再取得すると請求額を確定します。
          </p>
          <div className="billing-list">
            {pendingRates.map((item) => (
              <div key={item.id}>
                <span>
                  <strong>{item.title}</strong>
                  <small>{usd.format(item.totalCostUsd)}</small>
                </span>
                <BillingActions settlementId={item.id} />
              </div>
            ))}
          </div>
        </section>
      )}
      <section className="panel admin-section">
        <div className="billing-section-head">
          <div>
            <p className="eyebrow">請求管理</p>
            <h2>月別請求額</h2>
          </div>
          {!selectedClosed && <BillingActions month={selectedMonth} />}
        </div>
        <div className="billing-months">
          {monthKeys.map((key) => {
            const closed = monthly.find(
              (row) => row.billingMonth === key && row.status === "closed",
            );
            const rows = costs.filter((row) => row.billingMonth === key && row.status === "fixed");
            const amount =
              closed?.totalJpy ?? rows.reduce((sum, row) => sum + (row.incrementalCostJpy ?? 0), 0);
            const count = closed?.projectCount ?? new Set(rows.map((row) => row.projectId)).size;
            return (
              <Link
                key={key}
                className={key === selectedMonth ? "active" : ""}
                href={`/admin?month=${key}`}
              >
                <strong>{formatMonth(key)}</strong>
                <span>
                  {yen.format(amount)} · {count}案件 · {closed ? "締め済み" : "未締め"}
                </span>
              </Link>
            );
          })}
        </div>
        <div className="billing-selected-summary">
          <strong>{formatMonth(selectedMonth)}</strong>
          <span>
            {yen.format(selectedTotal)} · {selectedProjects}案件
          </span>
        </div>
        <div className="billing-table" role="table" aria-label="動画別請求内訳">
          <div className="billing-table-head" role="row">
            <span>動画タイトル</span>
            <span>完成日</span>
            <span>USD実費</span>
            <span>確定USD/JPY</span>
            <span>確定日本円</span>
            <span>状態</span>
          </div>
          {selectedCosts.map((item) => (
            <div key={item.id} role="row">
              <span>
                <strong>{item.title}</strong>
                <small>{languageLabels[item.language]}版 · v{item.version}</small>
                <BillingLineDetails lines={item.breakdown} language={item.language} renderId={item.renderId} />
                {item.incrementalCostUsd !== item.totalCostUsd && (
                  <small>追加費用（累計 {usd.format(item.totalCostUsd)}）</small>
                )}
              </span>
              <span>{item.fixedAt ? jstDate.format(item.fixedAt) : "—"}</span>
              <span>{usd.format(item.incrementalCostUsd)}</span>
              <span>
                {item.exchangeRateUsdJpy?.toFixed(4)}円<small>{item.exchangeRateSource}</small>
              </span>
              <span>
                {yen.format(item.incrementalCostJpy ?? 0)}
                {item.incrementalCostJpy !== item.totalCostJpy && (
                  <small>動画累計 {yen.format(item.totalCostJpy ?? 0)}</small>
                )}
              </span>
              <span className="billing-fixed">確定</span>
            </div>
          ))}
          {selectedCosts.length === 0 && (
            <p className="empty-state">この月の確定費用はまだありません。</p>
          )}
        </div>
      </section>
      <section className="admin-summary">
        <div>
          <span>動画数</span>
          <strong>{projectCount.value}</strong>
        </div>
        <div>
          <span>記録済み生成実費</span>
          <strong>${total.toFixed(2)}</strong>
        </div>
        <div>
          <span>処理中Job</span>
          <strong>
            {jobs.filter((job) => ["queued", "processing"].includes(job.status)).length}
          </strong>
        </div>
        <div>
          <span>要確認</span>
          <strong>
            {jobs.filter((job) => job.status === "failed").length +
              generations.filter((item) => item.status === "failed").length}
          </strong>
        </div>
      </section>
      <section className="panel admin-section">
        <h2>サービス別利用原価（累計）</h2>
        <div className="admin-table">
          {Object.entries(providerTotals).map(([provider, amount]) => (
            <div key={provider}>
              <span>{provider}</span>
              <span>${amount.toFixed(4)}</span>
            </div>
          ))}
        </div>
      </section>
      <section className="panel admin-section">
        <h2>映像生成履歴</h2>
        <div className="admin-table">
          {generations.map((item) => (
            <div key={item.id}>
              <span>
                {item.provider} / {item.model} / v{item.version}
              </span>
              <span>
                {item.status}
                {item.errorCode ? ` · ${item.errorCode}` : ""}
              </span>
            </div>
          ))}
        </div>
      </section>
      <section className="panel admin-section">
        <h2>最終動画Job</h2>
        <div className="admin-table">
          {jobs.map((job) => (
            <div key={job.id}>
              <span>{job.id}</span>
              <span>
                {job.status}
                {job.errorCode ? ` · ${job.errorCode}` : ""}
              </span>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}

function formatMonth(month: string) {
  const [year, value] = month.split("-");
  return `${year}年${Number(value)}月`;
}
