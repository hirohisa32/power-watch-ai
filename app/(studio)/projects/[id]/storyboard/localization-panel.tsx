"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { languageLabels, type VideoLanguage } from "@/lib/video/languages";

type Quote = {
  language: VideoLanguage;
  totalUsd: number | null;
  draftUsd: number | null;
  reviewUsd: number | null;
  narrationUsd: number;
  estimatedCredits: number;
};
type Version = {
  id: string;
  sourceRenderId: string;
  sourceVersion?: number;
  language: VideoLanguage;
  targetSeconds: number;
  developmentValidation?: true;
  status: "queued" | "rendering" | "completed" | "failed";
  durationMs: number | null;
  errorMessage: string | null;
  translationUsd?: number | null;
  narrationUsd?: number;
};

export function LocalizationPanel({
  projectId,
  sourceId,
  targetSeconds,
  quotes,
  versions,
}: {
  projectId: string;
  sourceId?: string;
  targetSeconds: number;
  quotes: Quote[];
  versions: Version[];
}) {
  const router = useRouter();
  const [language, setLanguage] = useState<VideoLanguage | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [started, setStarted] = useState<string | null>(null);
  const quote = quotes.find((item) => item.language === language) ?? quotes[0];
  const selected = versions.find(
    (version) =>
      !version.developmentValidation &&
      version.language === quote?.language &&
      version.sourceRenderId === sourceId &&
      version.targetSeconds === targetSeconds,
  );
  const active = versions.some(
    (version) => version.status === "queued" || version.status === "rendering",
  );
  useEffect(() => {
    if (!active && (!started || versions.some((item) => item.id === started))) return;
    const timer = window.setTimeout(() => router.refresh(), 5_000);
    return () => window.clearTimeout(timer);
  }, [active, router, started, versions]);

  async function start() {
    if (!sourceId || !quote || pending) return;
    setPending(true);
    setError("");
    try {
      const response = await fetch(`/api/projects/${projectId}/localizations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceRenderId: sourceId, language: quote.language }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "別言語版の作成を開始できませんでした。");
      setStarted(result.renderId);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "別言語版の作成状況を確認してください。");
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="panel localization-panel" id="alternate-language" aria-label="別言語版">
      <h2>別言語版を作る</h2>
      <p className="hint">
        採用済みの映像・写真・BGM・オープニング・締め動画を使い、元の完成版を保持します。
      </p>
      {!sourceId && (
        <p className="hint">この完成版にはシーン素材の記録がなく、別言語版を作成できません。</p>
      )}
      {quote && (
        <>
          <div className="localization-controls">
            <label>
              完成動画の言語
              <select
                value={quote.language}
                disabled={pending}
                onChange={(event) => setLanguage(event.target.value as VideoLanguage)}
              >
                {quotes.map((item) => (
                  <option key={item.language} value={item.language}>
                    {languageLabels[item.language]}
                  </option>
                ))}
              </select>
            </label>
            <p className="hint">
              目標 {targetSeconds}秒 · 追加利用料の見積もり
              {quote.totalUsd == null
                ? ` 未確定（音声の目安 $ ${quote.narrationUsd.toFixed(3)}）`
                : ` 約 $ ${quote.totalUsd.toFixed(3)}`}
              <br />
              翻訳 {quote.draftUsd == null ? "未確定" : `$ ${quote.draftUsd.toFixed(3)}`}
              {" · "}翻訳レビュー {quote.reviewUsd == null ? "未確定" : `$ ${quote.reviewUsd.toFixed(3)}`}
              {" · "}音声 約{quote.estimatedCredits.toLocaleString()}文字相当（$ {quote.narrationUsd.toFixed(3)}）
              <br />
              画像・動画生成 $0。レンダー基盤の原価は見積もりに含みません。
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={
              pending ||
              Boolean(started && !versions.some((item) => item.id === started)) ||
              (active && selected?.status !== "queued") ||
              Boolean(selected && selected.status !== "queued")
            }
            onClick={() => void start()}
          >
            {pending
              ? "受け付けています…"
              : selected?.status === "queued"
                ? "受付状況を確認"
                : selected
                  ? "作成履歴に表示中"
                  : `${languageLabels[quote.language]}版を作成`}
          </button>
        </>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {(pending || active || (started && !versions.some((item) => item.id === started))) && (
        <p role="status" className="hint">
          別言語版を準備しています。元の完成動画は引き続き再生できます。
        </p>
      )}
      {versions.map((version) => (
        <article key={version.id} className="localization-version">
          <h3>
            {languageLabels[version.language]}版 · {Number(version.targetSeconds.toFixed(2))}秒
          </h3>
          {version.developmentValidation && <p className="hint">開発検証版・請求対象外</p>}
          {version.sourceVersion != null && <p className="hint">元の完成版 · バージョン {version.sourceVersion}</p>}
          <p className="hint">
            {version.status === "completed"
              ? `完成 · ${((version.durationMs ?? 0) / 1000).toFixed(1)}秒`
              : version.status === "failed"
                ? (version.errorMessage ?? "要確認")
                : version.status === "queued"
                  ? "受付中"
                  : "翻訳・音声・編集処理中"}
          </p>
          {(version.translationUsd !== undefined || version.narrationUsd !== undefined) && (
            <p className="hint">
              翻訳{" "}
              {version.translationUsd == null ? "未確定" : `$ ${version.translationUsd.toFixed(3)}`}{" "}
              · 音声{" "}
              {version.narrationUsd == null ? "未確定" : `$ ${version.narrationUsd.toFixed(3)}`} ·
              共有映像 $0
            </p>
          )}
          {version.status === "completed" && (
            <div className="nav-actions">
              <a
                className="btn"
                href={`/api/renders/${version.id}/video`}
                target="_blank"
                rel="noreferrer"
              >
                動画を再生
              </a>
              <a className="btn" href={`/api/renders/${version.id}/download`}>
                MP4をダウンロード
              </a>
            </div>
          )}
        </article>
      ))}
    </section>
  );
}
