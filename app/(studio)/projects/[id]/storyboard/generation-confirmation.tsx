"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";

type Preview = {
  style: "cinematic_real" | "animation";
  illustrationReferencePreview: { src: string; label: string } | null;
  usesIllustrationReference: boolean;
  sceneVisualMethod: string | null;
  finalDuration: number;
  bodyCount: number;
  targetCount: number;
  targetIds: string[];
  photos: number;
  opening: string;
  ending: string;
  narrator: string;
  credits: number | null;
  balance: number | null;
  runwayUsd: number | null;
  imageUsd: number | null;
  narrationUsd: number;
};

export function GenerationConfirmation({
  projectId,
  sceneId,
  step,
  motionOverride,
  close,
  confirm,
}: {
  projectId: string;
  sceneId?: string;
  step?: "image" | "video";
  motionOverride?: "runway";
  close: () => void;
  confirm: (style: Preview["style"], targetIds: string[]) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    dialog.current?.showModal();
    const controller = new AbortController();
    const query = new URLSearchParams();
    if (sceneId) query.set("sceneId", sceneId);
    if (step) query.set("step", step);
    if (motionOverride) query.set("motion", motionOverride);
    fetch(`/api/projects/${projectId}/generation-preview?${query}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        setPreview(data);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setError(cause.message);
      });
    return () => controller.abort();
  }, [projectId, sceneId, step, motionOverride]);
  const canStart =
    preview &&
    (preview.credits === 0 ||
      (preview.credits !== null && preview.balance !== null && preview.balance >= preview.credits));
  const usd = (amount: number | null) =>
    amount === null ? "見積もり未確定" : `約 $${amount.toFixed(2)}`;
  return (
    <dialog
      ref={dialog}
      className="generation-confirmation panel"
      onCancel={close}
      aria-labelledby="generation-confirmation-title"
    >
      <h2 id="generation-confirmation-title">生成前の最終確認</h2>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!preview && !error && <p role="status">生成条件と見積もりを確認中…</p>}
      {preview && (
        <>
          <figure>
            <Image
              src={preview.illustrationReferencePreview?.src ?? "/production-tests/gold-khanjar/1.jpg"}
              unoptimized={Boolean(preview.illustrationReferencePreview)}
              width={168}
              height={144}
              alt="選択中の画風の参考素材"
              style={{ objectFit: "contain" }}
            />
            <figcaption>
              {preview.usesIllustrationReference
                ? `イラスト調 · ${preview.illustrationReferencePreview?.label}`
                : `画風の参考素材 · ${preview.style === "animation" ? "イラスト調" : "実写調"}`}
            </figcaption>
          </figure>
          <dl>
            {preview.sceneVisualMethod && (
              <>
                <dt>映像化方式</dt>
                <dd>{preview.sceneVisualMethod}</dd>
              </>
            )}
            <dt>完成目標・本編</dt>
            <dd>
              {preview.finalDuration}秒 · {preview.bodyCount}シーン（今回 {preview.targetCount}
              シーン）
            </dd>
            <dt>登録済み商品写真</dt>
            <dd>{preview.photos}枚</dd>
            <dt>オープニング / エンディング</dt>
            <dd>
              {preview.opening} / {preview.ending}
            </dd>
            <dt>ナレーション</dt>
            <dd>{preview.narrator}</dd>
            <dt>Runway 必要量 / 残高</dt>
            <dd>
              {preview.credits ?? "未確定"} /{" "}
              {preview.balance ??
                (preview.credits === 0 ? "今回Runway対象なし" : "取得できませんでした")}{" "}
              credits
            </dd>
            <dt>推定API費用</dt>
            <dd>
              Runway {usd(preview.runwayUsd)} · OpenAI画像 {usd(preview.imageUsd)} · 音声（後工程）
              {usd(preview.narrationUsd)}
            </dd>
          </dl>
          {!canStart && <p role="alert">Runwayの残高または必要量を確認してください。</p>}
        </>
      )}
      <div className="card-actions">
        <button className="btn" onClick={close}>
          戻る
        </button>
        <button
          className="btn btn-primary"
          disabled={!canStart}
          onClick={() => {
            if (preview && canStart) confirm(preview.style, preview.targetIds);
          }}
        >
          確認して生成する
        </button>
      </div>
    </dialog>
  );
}
