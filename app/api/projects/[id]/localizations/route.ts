import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { apiError } from "@/lib/http";
import { assertSameOrigin } from "@/lib/security";
import { videoLanguages } from "@/lib/video/languages";
import { createLocalizedRenderJob } from "@/lib/render/localization-repository";
import { VercelFinalRenderJobQueue } from "@/lib/render/queue";

const requestSchema = z
  .object({ sourceRenderId: z.uuid(), language: z.enum(videoLanguages) })
  .strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await assertSameOrigin(request);
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "ログインが必要です" }, { status: 401 });
    const { id } = await params;
    const input = requestSchema.parse(await request.json());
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
