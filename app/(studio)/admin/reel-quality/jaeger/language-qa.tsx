"use client";

import { useState } from "react";
import { jaegerLanguageQa } from "@/lib/audio/jaeger-language-qa";
import { languageLabels } from "@/lib/video/languages";

type Language = "en" | "zh";
const audioRoute = "/api/admin/reel-quality/jaeger/voice";

export function JaegerLanguageQa() {
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<Partial<Record<Language, string>>>({});
  const [samples, setSamples] = useState<Partial<Record<Language, boolean>>>({});
  const [versions, setVersions] = useState<Partial<Record<Language, string>>>({});

  async function run(language: Language, sample: boolean) {
    setBusy(true);
    setMessages((state) => ({ ...state, [language]: "受け付けています…" }));
    try {
      const response = await fetch(sample ? audioRoute : `/api/projects/${jaegerLanguageQa.projectId}/localizations`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify(sample ? { language } : {
          language, sourceRenderId: jaegerLanguageQa.sourceRenderId, developmentValidation: true,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "処理を開始できませんでした。");
      if (sample && result.status === "completed") setSamples((state) => ({ ...state, [language]: true }));
      if (!sample) setVersions((state) => ({ ...state, [language]: result.renderId }));
      const message = sample
        ? result.status === "completed" ? "試聴音声が完成しました。" :
          result.status === "failed" ? "試聴音声の生成に失敗しました。" : "すでに生成を受け付けています。"
        : "受付済み。動画構成画面で処理状況を確認できます。";
      setMessages((state) => ({ ...state, [language]: message }));
    } catch (error) {
      setMessages((state) => ({ ...state, [language]: error instanceof Error ? error.message : "処理に失敗しました。" }));
    } finally {
      setBusy(false);
    }
  }

  return <section className="panel">
    <h2>V20の英語・中国語版を検証</h2>
    <p>試聴後に完成版を作成します。元の完成版の実尺と素材を使用し、開発検証費として記録します。</p>
    {(["en", "zh"] as const).map((language) => <section key={language}>
      <h3>{languageLabels[language]}</h3>
      <div className="nav-actions">
        <button type="button" className="btn" disabled={busy} onClick={() => void run(language, true)}>
          {languageLabels[language]}の試聴音声を作成・取得
        </button>
        <button type="button" className="btn" disabled={busy || !samples[language]}
          onClick={() => void run(language, false)}>{languageLabels[language]}の検証版を作成</button>
      </div>
      {messages[language] && <p role="status">{messages[language]}</p>}
      {samples[language] && <>
        <audio controls preload="metadata" src={`${audioRoute}?language=${language}`} />
        <a className="btn" href={`${audioRoute}?language=${language}&download`}>MP3を保存</a>
      </>}
      {versions[language] && <a className="btn" href={`/projects/${jaegerLanguageQa.projectId}/storyboard#alternate-language`}>作成状況を見る</a>}
    </section>)}
  </section>;
}
