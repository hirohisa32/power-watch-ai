import type { BillingLine } from "@/lib/billing/breakdown";
import { summarizeBillingLines } from "@/lib/billing/breakdown";
import type { VoiceContract } from "@/lib/billing/elevenlabs";
import { languageLabels, videoLanguages, type VideoLanguage } from "@/lib/video/languages";

const yen = new Intl.NumberFormat("ja-JP", { style: "currency", currency: "JPY" });
export const billingUsd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});
const categoryLabels = {
  image: "画像生成",
  runway: "動画生成",
  translation: "翻訳",
  review: "翻訳レビュー",
  narration: "ナレーション",
  dubbing: "吹き替え",
  other: "その他の対象処理",
};

type LanguageCounts = Record<VideoLanguage, number>;
type CreditSummary = {
  knownUnits: number;
  includedUnits: number;
  knownExtraCashUsd: number;
  unknownFunding: number;
  unknownUnits: number;
  rows: number;
};
type Account = {
  tier: string;
  remaining: number;
  limit: number;
  extension?: number | "unlimited" | null;
};

export function BillingOverview({
  monthLabel,
  totalJpy,
  closed,
  counts,
  lines,
  undistributedUsd,
  credits,
  unpricedCount,
  contract,
  account,
}: {
  monthLabel: string;
  totalJpy: number;
  closed: boolean;
  counts: LanguageCounts;
  lines: BillingLine[];
  undistributedUsd: number;
  credits: CreditSummary;
  contract: VoiceContract | null;
  unpricedCount: number;
  account: Account | null;
}) {
  const { providers, localizationUsd } = summarizeBillingLines(lines);
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  return (
    <section className="panel admin-section" aria-label="言語別制作と費用">
      <div className="billing-section-head">
        <div>
          <p className="eyebrow">{monthLabel}</p>
          <h2>言語別の制作と費用</h2>
        </div>
        <span>
          {closed ? "月次請求確定" : "精算済み分の請求予定額"}{" "}
          <strong>{yen.format(totalJpy)}</strong>
        </span>
      </div>
      <div className="admin-summary billing-language-counts">
        <div>
          <span>完成動画</span>
          <strong>{total}本</strong>
        </div>
        {videoLanguages.map((language) => (
          <div key={language}>
            <span>{languageLabels[language]}版</span>
            <strong>{counts[language]}本</strong>
          </div>
        ))}
      </div>
      <p className="hint">
        本数は完成日基準で、別言語版と再制作の完成版を含みます。請求は精算月基準です。
      </p>
      {unpricedCount > 0 && (
        <p className="hint">使用量または単価を確認中の利用が{unpricedCount}件あります。</p>
      )}
      <details className="billing-disclosure">
        <summary>サービス別原価とクレジット内訳</summary>
        <div className="admin-table">
          {(["OpenAI", "Runway", "ElevenLabs"] as const).map((name) => (
            <div key={name}>
              <span>{name}利用原価</span>
              <span>{billingUsd.format(providers[name.toLowerCase()] ?? 0)}</span>
            </div>
          ))}
          <div>
            <span>うち多言語版の追加制作原価</span>
            <span>{billingUsd.format(localizationUsd)}</span>
          </div>
          {undistributedUsd > 0 && (
            <div>
              <span>旧記録の内訳未保存額</span>
              <span>{billingUsd.format(undistributedUsd)}</span>
            </div>
          )}
          <div>
            <span>ElevenLabsの契約単価設定</span>
            <span>
              {contract
                ? `${billingUsd.format(contract.monthlyUsd)} ÷ ${contract.monthlyCredits.toLocaleString()} credits`
                : "配賦設定待ち（従来の単価を適用）"}
            </span>
          </div>
          <div>
            <span>ElevenLabsの接続先残高</span>
            <span>
              {account
                ? `${account.tier} · ${account.remaining.toLocaleString()} / ${account.limit.toLocaleString()} credits`
                : "契約の読取情報なし"}
            </span>
          </div>
          {account?.extension != null && (
            <div>
              <span>従量超過の上限</span>
              <span>
                {account.extension === "unlimited"
                  ? "上限なし"
                  : account.extension === 0
                    ? "無効"
                    : `${account.extension.toLocaleString()} credits`}
              </span>
            </div>
          )}
          <div>
            <span>当月の実測クレジット</span>
            <span>
              {credits.rows ? `${credits.knownUnits.toLocaleString()} credits` : "記録なし"}
              {credits.unknownUnits > 0 && <small>使用量未照合 {credits.unknownUnits}件</small>}
            </span>
          </div>
          <div>
            <span>うち契約内クレジット</span>
            <span>
              {credits.rows
                ? `${credits.includedUnits.toLocaleString()} credits（確認済み分）`
                : "記録なし"}
            </span>
          </div>
          <div>
            <span>Luzzuの追加支払額（確認済み分）</span>
            <span>
              {credits.rows && credits.unknownFunding < credits.rows
                ? billingUsd.format(credits.knownExtraCashUsd)
                : "未確認"}
              {credits.unknownFunding > 0 && (
                <small>入金・請求の照合待ち {credits.unknownFunding}件</small>
              )}
            </span>
          </div>
        </div>
        <p className="hint">
          契約残高は接続先全体。配賦と請求にはWATCH STORY STUDIOで記録した利用分を使います。
        </p>
      </details>
    </section>
  );
}

export function BillingLineDetails({
  lines,
  renderId,
  language,
}: {
  lines: BillingLine[] | null;
  renderId: string;
  language: VideoLanguage;
}) {
  if (!lines) return <small>旧記録のため費用の内訳は未保存</small>;
  if (!lines.length) return <small>追加対象費用なし</small>;
  return (
    <details className="billing-disclosure">
      <summary>費用内訳</summary>
      <dl className="billing-version-lines">
        {lines.map((line) => (
          <div key={JSON.stringify(line)}>
            <dt>
              {languageLabels[line.language ?? language]}版 · {categoryLabels[line.category]}
              {line.renderId && line.renderId !== renderId && <small>前回までの未精算利用</small>}
            </dt>
            <dd>{billingUsd.format(line.usd)}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
