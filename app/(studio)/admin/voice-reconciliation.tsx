"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function VoiceReconciliation({ id, units }: { id: string; units: number | null }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  return (
    <details className="billing-disclosure">
      <summary>請求書と照合する</summary>
      <form
        className="voice-reconciliation"
        onSubmit={async (event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          setPending(true);
          setMessage("");
          try {
            const response = await fetch(`/api/admin/billing/voice-usage/${id}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                credits: Number(data.get("credits")),
                includedCredits: Number(data.get("included")),
                extraCashUsd: Number(data.get("cash")),
                reference: data.get("reference"),
              }),
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error ?? "照合に失敗しました");
            setMessage(
              result.settlementPending
                ? "照合済み。請求の確定には残りの確認が必要です。"
                : "照合しました",
            );
            router.refresh();
          } catch (error) {
            setMessage(error instanceof Error ? error.message : "照合に失敗しました");
          } finally {
            setPending(false);
          }
        }}
      >
        <label>
          総消費クレジット
          <input name="credits" type="number" defaultValue={units ?? undefined} min="0" required />
        </label>
        <label>
          契約内クレジット
          <input name="included" type="number" min="0" required />
        </label>
        <label>
          追加支払額（USD）
          <input name="cash" type="number" min="0" step="0.000001" required />
        </label>
        <label>
          請求明細の参照番号
          <input name="reference" maxLength={160} required />
        </label>
        <button type="submit" className="btn" disabled={pending}>
          {pending ? "保存中…" : "照合結果を保存"}
        </button>
        {message && <p role="status">{message}</p>}
      </form>
    </details>
  );
}
