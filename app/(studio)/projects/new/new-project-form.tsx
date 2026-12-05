"use client";
/* eslint-disable @next/next/no-img-element */

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Clock3,
  ImagePlus,
  LoaderCircle,
  Star,
  X,
} from "lucide-react";
import {
  moveItem,
  restoreWizardDraft,
  serializeWizardDraft,
  validateScriptStep,
  type WizardDraft,
} from "@/lib/ui/wizard";
import { clearWizardFiles, loadWizardFiles, saveWizardFiles } from "@/lib/ui/wizard-storage";
import { HAYASHI_VOICE, SYSTEM_VIDEO_ASSET_IDS } from "@/lib/system-media/config";

type WatchFile = { file: File; label: string; preview: string };
type Draft = WizardDraft;
type SubmissionPhase = "idle" | "saving" | "saved" | "navigating";
type SystemVideoAsset = {
  id: string;
  type: "opening" | "ending";
  displayName: string;
  durationMs: number;
  previewUrl: string;
};
const STORAGE_KEY = "power-watch:new-video-draft";
const labels = [
  "正面",
  "斜め45度",
  "文字盤アップ",
  "側面",
  "裏蓋",
  "ムーブメント",
  "腕装着",
  "その他",
];
const initial: Draft = {
  title: "",
  script: "",
  style: "cinematic_real",
  language: "ja",
  targetDuration: 60,
  openingAssetId: SYSTEM_VIDEO_ASSET_IDS.openingPowerWatch,
  endingAssetId: SYSTEM_VIDEO_ASSET_IDS.endingPowerWatch,
  bgm: "auto",
  bgmKey: "",
};

export function NewProjectForm() {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState(1);
  const [draft, setDraft] = useState(initial);
  const [files, setFiles] = useState<WatchFile[]>([]);
  const [filesLoaded, setFilesLoaded] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [saveState, setSaveState] = useState<"saved" | "saving">("saved");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [submissionPhase, setSubmissionPhase] = useState<SubmissionPhase>("idle");
  const [submissionElapsed, setSubmissionElapsed] = useState(0);
  const [systemVideos, setSystemVideos] = useState<SystemVideoAsset[]>([]);
  const [bgms, setBgms] = useState<
    Array<{ key: string; name: string; genre: string; mood: string }>
  >([]);

  useEffect(() => {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    const value = restoreWizardDraft(saved, initial);
    window.setTimeout(() => setDraft(value), 0);
  }, []);
  useEffect(() => {
    let active = true;
    loadWizardFiles()
      .then((stored) => {
        if (active && stored.length)
          setFiles(stored.map((item) => ({ ...item, preview: URL.createObjectURL(item.file) })));
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setFilesLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      window.localStorage.setItem(STORAGE_KEY, serializeWizardDraft(draft));
      setSaveState("saved");
    }, 450);
    return () => window.clearTimeout(timer);
  }, [draft]);
  useEffect(() => {
    let active = true;
    fetch("/api/system-video-assets")
      .then((response) => (response.ok ? response.json() : { items: [] }))
      .then((body) => {
        if (active) setSystemVideos(body.items ?? []);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    let active = true;
    fetch("/api/bgm")
      .then((response) => (response.ok ? response.json() : { items: [] }))
      .then((body) => {
        if (active) setBgms(body.items ?? []);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!filesLoaded) return;
    const timer = window.setTimeout(() => {
      void saveWizardFiles(files.map(({ file, label }) => ({ file, label })));
    }, 450);
    return () => window.clearTimeout(timer);
  }, [files, filesLoaded]);
  useEffect(() => {
    if (!pending) return;
    const startedAt = Date.now() - submissionElapsed * 1000;
    const timer = window.setInterval(
      () => setSubmissionElapsed(Math.floor((Date.now() - startedAt) / 1000)),
      1_000,
    );
    return () => window.clearInterval(timer);
  }, [pending, submissionElapsed]);

  function update<K extends keyof Draft>(key: K, value: Draft[K]) {
    setSaveState("saving");
    setDraft((current) => ({ ...current, [key]: value }));
  }
  function addFiles(list: FileList | File[]) {
    const items = Array.from(list).filter((file) =>
      ["image/jpeg", "image/png", "image/webp"].includes(file.type),
    );
    setFiles((current) =>
      [
        ...current,
        ...items.map((file, index) => ({
          file,
          label: labels[current.length + index] ?? "その他",
          preview: URL.createObjectURL(file),
        })),
      ].slice(0, 10),
    );
    if (fileRef.current) fileRef.current.value = "";
  }
  function move(index: number, direction: -1 | 1) {
    setFiles((current) => moveItem(current, index, direction));
  }
  function next() {
    setError("");
    const validationError = validateScriptStep(draft);
    if (step === 1 && validationError) return (setError(validationError), undefined);
    if (step === 2 && files.length === 0)
      return (setError("時計画像を1枚以上追加してください。"), undefined);
    setStep((value) => Math.min(3, value + 1));
  }
  async function submit() {
    setPending(true);
    setSubmissionElapsed(0);
    setSubmissionPhase("saving");
    setError("");
    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: draft.title,
          script: draft.script,
          style: draft.style,
          language: draft.language,
          targetDuration: draft.targetDuration,
          openingAssetId: draft.openingAssetId === "none" ? null : draft.openingAssetId,
          endingAssetId: draft.endingAssetId === "none" ? null : draft.endingAssetId,
          bgmKey: draft.bgm === "manual" ? draft.bgmKey || undefined : undefined,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      for (const item of files) {
        const upload = new FormData();
        upload.append("file", item.file);
        upload.append("label", item.label);
        const uploaded = await fetch(`/api/projects/${result.id}/assets`, {
          method: "POST",
          body: upload,
        });
        if (!uploaded.ok)
          throw new Error("画像のアップロードに失敗しました。動画は下書きとして保存されています。");
      }
      setSubmissionPhase("saved");
      await new Promise((resolve) => window.setTimeout(resolve, 650));
      window.localStorage.removeItem(STORAGE_KEY);
      await clearWizardFiles();
      setSubmissionPhase("navigating");
      const storyboard = await fetch(`/api/projects/${result.id}/storyboard`, { method: "POST" });
      if (!storyboard.ok) {
        router.push(`/projects/${result.id}?storyboard=failed`);
        router.refresh();
        return;
      }
      router.push(`/projects/${result.id}/storyboard`);
      router.refresh();
    } catch (cause) {
      setSubmissionPhase("idle");
      setError(
        cause instanceof Error
          ? cause.message
          : "動画を保存できませんでした。もう一度お試しください。",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="wizard-shell">
      <ol className="wizard-steps" aria-label="作成手順">
        {["台本", "時計画像", "動画設定"].map((label, index) => (
          <li
            key={label}
            className={step === index + 1 ? "active" : step > index + 1 ? "done" : ""}
          >
            <span>{step > index + 1 ? <Check size={14} /> : index + 1}</span>
            {label}
          </li>
        ))}
      </ol>
      <div className="autosave" aria-live="polite">
        {saveState === "saving" ? "保存中…" : "保存済み"}
      </div>
      {step === 1 && (
        <section className="wizard-panel">
          <p className="step-label">ステップ 1 / 3</p>
          <h2>台本を入力</h2>
          <p className="hint">動画のタイトルと、ナレーションの元になる文章を入力します。</p>
          <div className="field">
            <label htmlFor="title">動画タイトル</label>
            <input
              id="title"
              value={draft.title}
              maxLength={120}
              onChange={(e) => update("title", e.target.value)}
              placeholder="例：ピアース キャリバー134の物語"
              autoFocus
            />
          </div>
          <div className="field">
            <label htmlFor="script">台本</label>
            <textarea
              id="script"
              value={draft.script}
              maxLength={30000}
              onChange={(e) => update("script", e.target.value)}
              placeholder="時計の歴史、人物、出来事などを入力してください。"
            />
            <span className="character-count">
              {draft.script.length.toLocaleString()} / 30,000文字
            </span>
          </div>
          <fieldset className="duration-selector">
            <legend>完成動画の長さ</legend>
            <p>
              オープニングと締め動画を含む、完成動画全体の長さです。固定オープニング約15秒を差し引いて本編を構成します。
            </p>
            <div>
              {(
                [
                  [60, "60秒", "SNS向け。テンポよく商品ストーリーを伝えます。"],
                  [90, "90秒", "歴史や背景まで、より深く紹介します。"],
                ] as const
              ).map(([value, label, description]) => (
                <label key={value} className={draft.targetDuration === value ? "selected" : ""}>
                  <input
                    type="radio"
                    name="完成動画の長さ"
                    value={value}
                    checked={draft.targetDuration === value}
                    onChange={() => update("targetDuration", value)}
                  />
                  <strong>{label}</strong>
                  <span>{description}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </section>
      )}
      {step === 2 && (
        <section className="wizard-panel">
          <p className="step-label">ステップ 2 / 3</p>
          <h2>時計画像を追加</h2>
          <p className="hint">
            一番上の画像がメイン画像です。複数の角度があると時計を正確に表現できます。
          </p>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            hidden
            onChange={(e) => e.target.files && addFiles(e.target.files)}
          />
          <button
            type="button"
            className={`drop-zone ${dragging ? "dragging" : ""}`}
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              addFiles(e.dataTransfer.files);
            }}
          >
            <ImagePlus size={28} />
            <strong>画像をドラッグ＆ドロップ</strong>
            <span>またはクリックして選択（最大10枚）</span>
          </button>
          <div className="image-upload-grid">
            {files.map((item, index) => (
              <article key={item.preview} className="image-upload-card">
                <div className="image-preview">
                  <img src={item.preview} alt={`${item.label}のプレビュー`} />
                  {index === 0 && (
                    <span className="main-image">
                      <Star size={12} />
                      メイン
                    </span>
                  )}
                </div>
                <select
                  aria-label={`${item.file.name}のラベル`}
                  value={item.label}
                  onChange={(e) =>
                    setFiles((all) =>
                      all.map((value, i) =>
                        i === index ? { ...value, label: e.target.value } : value,
                      ),
                    )
                  }
                >
                  {labels.map((label) => (
                    <option key={label}>{label}</option>
                  ))}
                </select>
                <div className="image-actions">
                  <button
                    type="button"
                    aria-label="前へ移動"
                    onClick={() => move(index, -1)}
                    disabled={index === 0}
                  >
                    <ChevronUp size={15} />
                  </button>
                  <button
                    type="button"
                    aria-label="後ろへ移動"
                    onClick={() => move(index, 1)}
                    disabled={index === files.length - 1}
                  >
                    <ChevronDown size={15} />
                  </button>
                  <button
                    type="button"
                    aria-label="画像を削除"
                    onClick={() => setFiles((all) => all.filter((_, i) => i !== index))}
                  >
                    <X size={15} />
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}
      {step === 3 && (
        <section className="wizard-panel">
          <p className="step-label">ステップ 3 / 3</p>
          <h2>動画設定</h2>
          <div className="choice-grid">
            <Choice
              title="動画スタイル"
              value={draft.style}
              onChange={(value) => update("style", value as Draft["style"])}
              options={[
                ["cinematic_real", "実写"],
                ["animation", "アニメーション"],
              ]}
            />
            <Choice
              title="完成動画の言語"
              value={draft.language}
              onChange={(value) => update("language", value as Draft["language"])}
              options={[
                ["ja", "日本語"],
                ["en", "英語"],
                ["zh", "中国語（簡体字）"],
              ]}
              description={
                <>
                  <span>台本は日本語で入力できます。英語・中国語を選択すると、動画構成の作成時に選択した言語へ自動翻訳します。</span>
                  <span>ナレーションは、すべての言語でMr Kenji Hayashiの声を使用します。</span>
                  <span>固定のオープニング・締め動画の文字は元の表記を維持します。</span>
                </>
              }
            />
            <Choice
              title="オープニング"
              value={draft.openingAssetId}
              onChange={(value) => update("openingAssetId", value)}
              options={mediaOptions(systemVideos, "opening")}
            />
            <Choice
              title="締め動画"
              value={draft.endingAssetId}
              onChange={(value) => update("endingAssetId", value)}
              options={mediaOptions(systemVideos, "ending")}
            />
            <Choice
              title="BGM"
              value={draft.bgm}
              onChange={(value) => update("bgm", value as Draft["bgm"])}
              options={[
                ["auto", "自動で選ぶ"],
                ["manual", "BGMを指定する"],
              ]}
            />
          </div>
          <div className="fixed-narration">
            <span>ナレーション</span>
            <strong>{HAYASHI_VOICE.name}</strong>
            <small>{HAYASHI_VOICE.model}／通常生成はこの声で固定されます</small>
          </div>
          <MediaPreview
            title="オープニングのプレビュー"
            id={draft.openingAssetId}
            assets={systemVideos}
          />
          <MediaPreview
            title="締め動画のプレビュー"
            id={draft.endingAssetId}
            assets={systemVideos}
          />
          {draft.bgm === "manual" && (
            <div className="field">
              <label htmlFor="bgm">BGM</label>
              <select
                id="bgm"
                value={draft.bgmKey}
                onChange={(e) => update("bgmKey", e.target.value)}
              >
                <option value="">自動で選ぶ</option>
                {bgms.map((bgm) => (
                  <option key={bgm.key} value={bgm.key}>
                    {bgm.name} — {bgm.genre} / {bgm.mood}
                  </option>
                ))}
              </select>
              {bgms.length === 0 && (
                <span className="hint">現在選べる承認済みBGMがありません。</span>
              )}
            </div>
          )}
        </section>
      )}
      {error && (
        <p className="error error-box" role="alert">
          {error}
        </p>
      )}
      <div className="wizard-actions">
        {step > 1 && (
          <button className="btn" onClick={() => setStep((value) => value - 1)}>
            <ArrowLeft size={15} />
            戻る
          </button>
        )}
        <span />
        {step < 3 ? (
          <button className="btn btn-primary" onClick={next}>
            次へ
            <ArrowRight size={15} />
          </button>
        ) : (
          <button className="btn btn-primary" disabled={pending} onClick={submit}>
            {pending ? "保存しています…" : "動画構成を作成"}
          </button>
        )}
      </div>
      {pending && (
        <div className="save-progress-backdrop" role="status" aria-live="polite">
          <section className="save-progress-card">
            <LoaderCircle className="save-progress-spinner" size={28} aria-hidden="true" />
            <div>
              <p className="eyebrow">新しい動画を準備中</p>
              <h2>
                {submissionPhase === "saving"
                  ? "設定を保存しています"
                  : submissionPhase === "saved"
                    ? "保存完了"
                    : "画像確認画面へ移動しています"}
              </h2>
              <p>
                {submissionPhase === "saving"
                  ? "設定と時計画像を安全に保存しています。"
                  : submissionPhase === "saved"
                    ? "設定と時計画像を保存しました。"
                    : "動画構成を準備しています。完了すると自動で移動します。"}
              </p>
            </div>
            <span className="save-progress-time">
              <Clock3 size={14} /> {Math.floor(submissionElapsed / 60)}:
              {String(submissionElapsed % 60).padStart(2, "0")}
            </span>
            {submissionElapsed >= 20 && (
              <p className="save-progress-slow">
                通常より時間がかかっています。このままお待ちください。エラーが表示された場合は、ページを再読み込みしてもう一度お試しください。
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function mediaOptions(assets: SystemVideoAsset[], type: "opening" | "ending") {
  const fallback =
    type === "opening"
      ? [
          [SYSTEM_VIDEO_ASSET_IDS.openingPowerWatch, "Power Watch"],
          [SYSTEM_VIDEO_ASSET_IDS.openingCoolVintageWatch, "Cool Vintage Watch"],
          [SYSTEM_VIDEO_ASSET_IDS.openingTrustWatch, "Trust Watch"],
        ]
      : [
          [SYSTEM_VIDEO_ASSET_IDS.endingPowerWatch, "Power Watch"],
          [SYSTEM_VIDEO_ASSET_IDS.endingCoolVintageWatch, "Cool Vintage Watch"],
          [SYSTEM_VIDEO_ASSET_IDS.endingTrustWatch, "Trust Watch"],
        ];
  const loaded = assets
    .filter((asset) => asset.type === type)
    .map((asset) => [asset.id, asset.displayName]);
  return [...(loaded.length ? loaded : fallback), ["none", "なし"]];
}

function MediaPreview({
  title,
  id,
  assets,
}: {
  title: string;
  id: string;
  assets: SystemVideoAsset[];
}) {
  if (id === "none")
    return (
      <div className="media-preview empty-preview">
        <strong>{title}</strong>
        <span>なし</span>
      </div>
    );
  const asset = assets.find((item) => item.id === id);
  return (
    <div className="media-preview">
      <div>
        <strong>{title}</strong>
        <span>{asset?.displayName ?? "読み込み中"}</span>
      </div>
      {asset && (
        <video key={asset.id} controls preload="metadata" playsInline src={asset.previewUrl} />
      )}
    </div>
  );
}

function Choice({
  title,
  value,
  options,
  onChange,
  description,
}: {
  title: string;
  value: string;
  options: string[][];
  onChange: (value: string) => void;
  description?: React.ReactNode;
}) {
  return (
    <fieldset className="choice-group">
      <legend>{title}</legend>
      {description && <div className="choice-description hint">{description}</div>}
      {options.map(([key, label]) => (
        <label key={key} className={value === key ? "selected" : ""}>
          <input
            type="radio"
            name={title}
            value={key}
            checked={value === key}
            onChange={(e) => onChange(e.target.value)}
          />
          {label}
        </label>
      ))}
    </fieldset>
  );
}
