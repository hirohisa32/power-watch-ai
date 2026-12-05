import type { BillingLine } from "@/lib/billing/breakdown";
import { summarizeBillingLines } from "@/lib/billing/breakdown";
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
  unknownUnits: number;
  rows: number;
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
}: {
  monthLabel: string;
  totalJpy: number;
  closed: boolean;
  counts: LanguageCounts;
  lines: BillingLine[];
  undistributedUsd: number;
  credits: CreditSummary;
  unpricedCount: number;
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
            <span>記録済みのナレーション使用量</span>
            <span>
              {credits.rows ? `${credits.knownUnits.toLocaleString()} credits` : "記録なし"}
              {credits.unknownUnits > 0 && <small>使用量未照合 {credits.unknownUnits}件</small>}
            </span>
          </div>
        </div>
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
