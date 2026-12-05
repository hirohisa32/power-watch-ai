import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { apiError } from "@/lib/http";
import { assertSameOrigin } from "@/lib/security";
import { videoLanguages } from "@/lib/video/languages";
import { createLocalizedRenderJob } from "@/lib/render/localization-repository";
import { VercelFinalRenderJobQueue } from "@/lib/render/queue";
import { isAdminEmail } from "@/lib/ui/presentation";
import { jaegerLanguageQa } from "@/lib/audio/jaeger-language-qa";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { audioRecords } from "@/lib/db/schema";
import { HAYASHI_VOICE } from "@/lib/system-media/config";

const requestSchema = z
  .object({ sourceRenderId: z.uuid(), language: z.enum(videoLanguages), developmentValidation: z.literal(true).optional() })
  .strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await assertSameOrigin(request);
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "ログインが必要です" }, { status: 401 });
    const { id } = await params;
    const input = requestSchema.parse(await request.json());
    if (input.developmentValidation && !isAdminEmail(user.email))
      return NextResponse.json({ error: "管理者権限が必要です" }, { status: 403 });
    if (input.developmentValidation) {
      if (id !== jaegerLanguageQa.projectId ||
        input.sourceRenderId !== jaegerLanguageQa.sourceRenderId || input.language === "ja")
        return NextResponse.json({ error: "検証対象として指定されていない動画です" }, { status: 400 });
      const [sample] = await getDb().select({ id: audioRecords.id }).from(audioRecords)
        .where(and(eq(audioRecords.projectId, id), eq(audioRecords.language, input.language),
          eq(audioRecords.script, jaegerLanguageQa.scripts[input.language]), eq(audioRecords.status, "completed"),
          eq(audioRecords.voiceId, HAYASHI_VOICE.voiceId), eq(audioRecords.model, HAYASHI_VOICE.model))).limit(1);
      if (!sample) return NextResponse.json({ error: "先に試聴音声を作成してください" }, { status: 409 });
    }
    const { render, job } = await createLocalizedRenderJob({
      ...input,
      projectId: id,
      userId: user.id,
    });
    // Retrying dispatch after a lost response uses the exact same message key.
    if (job.status === "queued") await new VercelFinalRenderJobQueue().enqueue({ jobId: job.id });
    return NextResponse.json({ renderId: render.id, status: job.status }, { status: 202 });
  } catch (error) {
    return apiError(error, "別言語版を開始できませんでした");
  }
}
