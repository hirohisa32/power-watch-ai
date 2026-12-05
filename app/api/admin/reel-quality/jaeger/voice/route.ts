import { and, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { saveElevenLabsGenerationAudit } from "@/lib/audio/audit";
import { narrationConfig } from "@/lib/audio/config";
import { ElevenLabsNarrationProvider } from "@/lib/audio/elevenlabs";
import { jaegerLanguageQa } from "@/lib/audio/jaeger-language-qa";
import { accountForVoiceUsage } from "@/lib/billing/elevenlabs";
import { getDb } from "@/lib/db";
import { apiUsage, audioRecords, finalRenders, projects } from "@/lib/db/schema";
import { apiError } from "@/lib/http";
import { assertSameOrigin } from "@/lib/security";
import { createReadUrl, uploadPrivateObject } from "@/lib/storage";
import { HAYASHI_VOICE } from "@/lib/system-media/config";
import { isAdminEmail } from "@/lib/ui/presentation";

const languageSchema = z.enum(["en", "zh"]);
const { projectId, sourceRenderId, scripts } = jaegerLanguageQa;

function sampleMatch(language: keyof typeof scripts) {
  return and(eq(audioRecords.projectId, projectId), eq(audioRecords.language, language),
    eq(audioRecords.script, scripts[language]), eq(audioRecords.voiceId, HAYASHI_VOICE.voiceId),
    eq(audioRecords.model, HAYASHI_VOICE.model));
}

export async function GET(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user || !isAdminEmail(user.email)) return new NextResponse(null, { status: 403 });
    const language = languageSchema.parse(new URL(request.url).searchParams.get("language"));
    const [sample] = await getDb().select({ key: audioRecords.objectKey }).from(audioRecords)
      .where(and(sampleMatch(language), eq(audioRecords.status, "completed"))).limit(1);
    if (!sample?.key) return new NextResponse(null, { status: 404 });
    const disposition = new URL(request.url).searchParams.has("download")
      ? `attachment; filename="jaeger-v20-voice-${language}.mp3"` : "inline";
    return NextResponse.redirect(await createReadUrl(sample.key, 300, disposition));
  } catch (error) {
    return apiError(error, "試聴音声を取得できませんでした");
  }
}

export async function POST(request: Request) {
  try {
    await assertSameOrigin(request);
    const user = await getCurrentUser();
    if (!user || !isAdminEmail(user.email)) return new NextResponse(null, { status: 403 });
    const { language } = z.object({ language: languageSchema }).strict().parse(await request.json());
    const db = getDb();
    const [source] = await db.select({ storyboardId: finalRenders.storyboardId }).from(finalRenders)
      .innerJoin(projects, eq(finalRenders.projectId, projects.id))
      .where(and(eq(finalRenders.id, sourceRenderId), eq(projects.id, projectId),
        eq(projects.userId, user.id), eq(finalRenders.status, "completed"))).limit(1);
    if (!source) return NextResponse.json({ error: "元の完成版がありません" }, { status: 404 });
    const script = scripts[language];
    const sample = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`voice-qa:${sourceRenderId}:${language}`}))`);
      const [existing] = await tx.select().from(audioRecords).where(sampleMatch(language)).limit(1);
      if (existing) return { id: existing.id, status: existing.status, reused: true };
      const [created] = await tx.insert(audioRecords).values({
        projectId, storyboardId: source.storyboardId, provider: "elevenlabs", language, script,
        voiceId: HAYASHI_VOICE.voiceId, model: HAYASHI_VOICE.model, characterCount: Array.from(script).length,
      }).returning({ id: audioRecords.id, status: audioRecords.status });
      return { ...created, reused: false };
    });
    if (sample.reused) return NextResponse.json({ status: sample.status, reused: true });

    try {
      const started = Date.now();
      const generated = await new ElevenLabsNarrationProvider().generateWithTimestamps({
        text: script, speed: 1, language, voiceId: HAYASHI_VOICE.voiceId, model: HAYASHI_VOICE.model,
      });
      const { contract, legacyRate } = narrationConfig();
      const charge = accountForVoiceUsage({ contract, legacyRate, providerUnits: generated.billedCredits ?? null,
        estimatedUnits: generated.characterCost });
      await db.insert(apiUsage).values({
        ...charge, projectId, provider: "elevenlabs", model: HAYASHI_VOICE.model, language,
        operation: `development:localization_narration_sample_${language}`, requestId: generated.requestId ?? sample.id,
        durationMs: Date.now() - started,
      });
      if (generated.audit) await saveElevenLabsGenerationAudit({
        audit: generated.audit, purpose: "voice_preview", projectId, storyboardId: source.storyboardId,
        audioRecordId: sample.id, videoId: sourceRenderId, requestId: generated.requestId,
        characterCost: charge.units ?? undefined,
      });
      const key = `projects/${projectId}/language-qa/${sample.id}.mp3`;
      await uploadPrivateObject(key, generated.bytes, "audio/mpeg");
      await db.update(audioRecords).set({
        status: "completed", objectKey: key, mimeType: "audio/mpeg", estimatedCost: charge.estimatedCost,
        completedAt: new Date(), updatedAt: new Date(),
      }).where(eq(audioRecords.id, sample.id));
      return NextResponse.json({ status: "completed", reused: false, units: charge.units });
    } catch (error) {
      await db.update(audioRecords).set({ status: "failed", errorCode: "VOICE_QA_FAILED", updatedAt: new Date() })
        .where(eq(audioRecords.id, sample.id));
      throw error;
    }
  } catch (error) {
    return apiError(error, "試聴音声を生成できませんでした");
  }
}
