import JaegerReelClient from "./client";
import { requireUser } from "@/lib/auth";
import { isAdminEmail } from "@/lib/ui/presentation";
import { notFound } from "next/navigation";
import { JaegerLanguageQa } from "./language-qa";

export default async function JaegerReelPage() {
  const user = await requireUser();
  if (!isAdminEmail(user.email)) notFound();
  return (
    <main className="studio-page">
      <section className="panel">
        <p className="eyebrow">PRODUCTION REEL QUALITY</p>
        <h1>Jaeger-LeCoultre 最終再編集</h1>
        <p>5章構成、実物写真の役割分離、Narration字幕OFF、Story Quality Gateを一度に適用します。</p>
      </section>
      <JaegerReelClient />
      <JaegerLanguageQa />
    </main>
  );
}
