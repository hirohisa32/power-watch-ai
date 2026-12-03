"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { calculateStoryBodyDuration } from "@/lib/storyboard/duration";
import { estimateSceneBatch, retimeBody } from "@/lib/video/project-settings";
import type { SceneVisualMethod } from "@/lib/video/scene-visual-method";

type Settings = {
  style: "cinematic_real" | "animation";
  targetDuration: 60 | 90;
  openingAssetId: string | null;
  endingAssetId: string | null;
  bgmKey: string;
  narrationSubtitlesEnabled: boolean;
};
type Media = Parameters<typeof calculateStoryBodyDuration>[1] & {
  id: string;
  type: string;
  displayName: string;
};

export function VideoSettingsForm({
  projectId,
  initial,
  media,
  music,
  scenes,
  runway,
}: {
  projectId: string;
  initial: Settings;
  media: Media[];
  music: { key: string; name: string }[];
  scenes: { duration: number; watchReference: boolean; selectedGenerationId: string | null; animationMethod: SceneVisualMethod }[];
  runway: { models: Record<Settings["style"], string>; creditCostUsd: number };
}) {
  const router = useRouter();
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const changed = Object.keys(saved).some(
    (key) => draft[key as keyof Settings] !== saved[key as keyof Settings],
  );
  const retime =
    draft.targetDuration !== saved.targetDuration ||
    draft.openingAssetId !== saved.openingAssetId ||
    draft.endingAssetId !== saved.endingAssetId;
  const duration = calculateStoryBodyDuration(
    draft.targetDuration,
    media.find((item) => item.id === draft.openingAssetId) ?? null,
    media.find((item) => item.id === draft.endingAssetId) ?? null,
  );
  const durations =
    retime && scenes.length
      ? retimeBody(
          scenes.map((scene) => scene.duration),
          duration,
        )
      : scenes.map((scene) => scene.duration);
  const affected = scenes.flatMap((scene, index) =>
    scene.selectedGenerationId &&
    ((draft.style !== saved.style && !scene.watchReference) ||
      (durations && durations[index] !== scene.duration))
      ? [{ ...scene, duration: durations?.[index] ?? scene.duration, number: index + 1 }]
      : [],
  );
  const estimate = estimateSceneBatch(affected, runway.models[draft.style], runway.creditCostUsd, draft.style);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/projects/${projectId}/settings`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(draft),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "保存できませんでした");
      setSaved(draft);
      setNotice("設定を保存しました。次の制作は動画構成から進められます。");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "保存できませんでした");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="stack" onSubmit={save}>
      <label>
        動画スタイル
        <select
          value={draft.style}
          onChange={(event) =>
            setDraft({ ...draft, style: event.target.value as Settings["style"] })
          }
        >
          <option value="cinematic_real">実写調</option>
          <option value="animation">イラスト調（アニメーション）</option>
        </select>
      </label>
      <label>
        完成動画の長さ
        <select
          value={draft.targetDuration}
          onChange={(event) =>
            setDraft({ ...draft, targetDuration: Number(event.target.value) as 60 | 90 })
          }
        >
          <option value="60">60秒</option>
          <option value="90">90秒</option>
        </select>
      </label>
      {(["opening", "ending"] as const).map((kind) => {
        const key = `${kind}AssetId` as const;
        return (
          <label key={kind}>
            {kind === "opening" ? "オープニング" : "エンディング"}
            <select
              value={draft[key] ?? ""}
              onChange={(event) => setDraft({ ...draft, [key]: event.target.value || null })}
            >
              <option value="">なし</option>
              {media
                .filter((item) => item.type === kind)
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.displayName}
                  </option>
                ))}
            </select>
          </label>
        );
      })}
      <label>
        BGM
        <select
          value={draft.bgmKey}
          onChange={(event) => setDraft({ ...draft, bgmKey: event.target.value })}
        >
          {!music.some((item) => item.key === saved.bgmKey) && (
            <option value={saved.bgmKey}>現在のBGM</option>
          )}
          {music.map((item) => (
            <option key={item.key} value={item.key}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <label className="check-label">
        <input
          type="checkbox"
          checked={draft.narrationSubtitlesEnabled}
          onChange={(event) =>
            setDraft({ ...draft, narrationSubtitlesEnabled: event.target.checked })
          }
        />{" "}
        ナレーション字幕を表示
      </label>
      {changed && (
        <div className="settings-regeneration-note" role="status">
          <p>保存時の生成費用は $0。既存の映像と完成動画は履歴に残ります。</p>
          <p>
            {affected.length
              ? `再制作が必要なシーン：${affected.map((scene) => scene.number).join("、")}`
              : "作り直しが必要な生成済みシーンはありません。"}
          </p>
          <p>
            対象の映像作り直し：Runway {estimate.credits ?? "要確認"} credits
            {estimate.runwayUsd !== null && `（約 $${estimate.runwayUsd.toFixed(2)}）`}。
            {estimate.storyCount > 0 &&
              `画像は最低 ${estimate.storyCount} 枚。画像原価は使用量に応じて加算されます。`}
          </p>
          <p>
            新しい設定を反映した完成動画には、最終動画の作成が必要です。ナレーションの新規生成が必要な場合は音声原価が加算されます。
          </p>
          {!durations && <p>選択した尺に合わせるには、動画構成のシーン数を調整してください。</p>}
        </div>
      )}
      <button className="btn btn-primary" disabled={!changed || pending || !durations}>
        {pending ? "保存中…" : "設定を保存"}
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
    </form>
  );
}
