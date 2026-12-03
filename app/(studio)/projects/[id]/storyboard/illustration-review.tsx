"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  IMAGE_REVIEW_CHECKS,
  VIDEO_REVIEW_CHECKS,
  VIDEO_REVIEW_POSITIONS,
  ILLUSTRATION_STAGE,
} from "@/lib/image/illustration-review";

export type IllustrationImage = {
  id: string;
  sceneId: string;
  decision: string;
  reason: string;
  approved: boolean;
  characterImages: string[];
};
type Video = { id: string; stage: string; frameError: boolean; imageId: string | null };

export function IllustrationReview({
  projectId,
  sceneId,
  images,
  video,
  busy,
  allowRunwayOverride,
  start,
}: {
  projectId: string;
  sceneId: string;
  images: IllustrationImage[];
  video?: Video;
  busy: boolean;
  allowRunwayOverride: boolean;
  start: (step: "image" | "video", imageId?: string, instruction?: string, motionOverride?: "runway") => void;
}) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [instruction, setInstruction] = useState("");
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const pendingVideo = video?.stage === ILLUSTRATION_STAGE.videoReview ? video : null;
  const latestImage = images[0];
  const candidate = pendingVideo
    ? images.find((image) => image.id === pendingVideo.imageId)
    : latestImage;
  const approved = images.filter((image) => image.approved);
  const [selected, setSelected] = useState("");
  const [useRunway, setUseRunway] = useState(false);
  const imageId = approved.some((image) => image.id === selected) ? selected : approved[0]?.id;
  const reviewing = pendingVideo ? "video" : candidate?.decision === "pending" ? "image" : null;
  const rubric = reviewing === "video" ? VIDEO_REVIEW_CHECKS : IMAGE_REVIEW_CHECKS;
  const mediaRoute = `/api/projects/${projectId}/scenes/${sceneId}/visual-review`;
  const imageUrl = (id: string) => `${mediaRoute}?media=image&item=${id}`;

  async function review(decision: "approved" | "rejected") {
    const item = pendingVideo?.id ?? candidate?.id;
    if (!item || !reviewing) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch(mediaRoute, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ item, media: reviewing, checks, reason, decision }),
      });
      if (!response.ok)
        throw new Error(
          (await response.json().catch(() => ({}))).error ?? "確認結果を保存できませんでした",
        );
      setChecks({});
      setReason("");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "確認結果を保存できませんでした");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="illustration-review" aria-label="イラスト品質確認">
      <strong>イラストの品質確認</strong>
      {candidate && (
        <div className="illustration-review-frames">
          {[
            { id: candidate.id, label: "元画像" },
            ...candidate.characterImages.map((id) => ({ id, label: "人物の参照画像" })),
          ].map(({ id, label }) => (
            <figure key={id}>
              {/* Authenticated media uses a short-lived, same-project link. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imageUrl(id)} alt={label} loading="lazy" />
              <figcaption>
                <a href={imageUrl(id)} target="_blank" rel="noreferrer">
                  {label}
                </a>
              </figcaption>
            </figure>
          ))}
          {pendingVideo &&
            !pendingVideo.frameError &&
            VIDEO_REVIEW_POSITIONS.map((position, index) => (
              <figure key={position}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`${mediaRoute}?media=frame&item=${pendingVideo.id}&index=${index}`}
                  alt={`動画の${["序盤", "中盤", "終盤"][index]}`}
                  loading="lazy"
                />
                <figcaption>{["序盤", "中盤", "終盤"][index]}</figcaption>
              </figure>
            ))}
        </div>
      )}
      {pendingVideo && (
        <p>
          <a href={`/api/generations/${pendingVideo.id}/video`} target="_blank" rel="noreferrer">
            全編を再生して確認
          </a>
          {pendingVideo.frameError && "（比較フレームが取得できないため承認不可）"}
        </p>
      )}
      {candidate && !pendingVideo && (
        <p>
          {candidate.decision === "pending"
            ? "画像の承認待ち"
            : candidate.approved
              ? "画像承認済み"
              : "画像不合格"}
          {candidate.reason && ` · ${candidate.reason}`}
        </p>
      )}
      {reviewing && (
        <fieldset disabled={busy || saving}>
          <legend>
            {reviewing === "image" ? "画像を目視確認" : "元画像と動画の3フレーム・全編を目視確認"}
          </legend>
          {Object.entries(rubric).map(([key, label]) => (
            <label className="check-label" key={key}>
              <input
                type="checkbox"
                checked={checks[key] === true}
                onChange={(event) => setChecks({ ...checks, [key]: event.target.checked })}
              />
              {label}
            </label>
          ))}
          <label>
            判定理由
            <textarea
              maxLength={1200}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          <div className="card-actions">
            <button
              className="btn"
              disabled={reason.trim().length < 5}
              onClick={() => void review("rejected")}
            >
              不合格にする
            </button>
            <button
              className="btn btn-primary"
              disabled={
                reason.trim().length < 5 ||
                Object.keys(rubric).some((key) => !checks[key]) ||
                Boolean(pendingVideo?.frameError)
              }
              onClick={() => void review("approved")}
            >
              承認する
            </button>
          </div>
        </fieldset>
      )}
      {!reviewing && (
        <>
          <label>
            修正指示（任意）
            <textarea
              value={instruction}
              maxLength={500}
              onChange={(event) => setInstruction(event.target.value)}
            />
          </label>
          <div className="card-actions">
            <button
              className="btn"
              disabled={busy || saving}
              onClick={() => start("image", undefined, instruction)}
            >
              {" "}
              {latestImage ? "画像だけ作り直す" : "画像を作成"}
            </button>
            {approved.length > 1 && (
              <label>
                動画に使う承認済み画像
                <select value={imageId} onChange={(event) => setSelected(event.target.value)}>
                  {approved.map((image, index) => (
                    <option key={image.id} value={image.id}>
                      承認済み画像 {approved.length - index}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button
              className="btn btn-primary"
              disabled={busy || saving || !imageId}
              onClick={() => start("video", imageId, instruction, allowRunwayOverride && useRunway ? "runway" : undefined)}
            >
              {video ? "承認済み画像で動画だけ作り直す" : "承認済み画像から動画を作成"}
            </button>
            {allowRunwayOverride && imageId && (
              <label className="check-label">
                <input type="checkbox" checked={useRunway} onChange={(event) => setUseRunway(event.target.checked)} />
                カメラ移動の代わりに動作を動画生成する
              </label>
            )}
          </div>
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
