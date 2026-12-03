import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { VIDEO_REVIEW_POSITIONS } from "@/lib/image/illustration-review";
import { probeDurationMs } from "@/lib/render/ffmpeg";

const run = promisify(execFile);
export const reviewFrameKey = (videoKey: string, index: number) =>
  `${videoKey}.review-${index}.jpg`;

export async function extractFilmEndpoint(bytes: Uint8Array, usedDuration: number) {
  const folder = await mkdtemp(path.join(tmpdir(), "watch-film-endpoint-"));
  const source = path.join(folder, "source.mp4");
  const target = path.join(folder, "endpoint.jpg");
  const executable =
    process.env.FFMPEG_PATH || path.join(process.cwd(), ".vercel-build-assets", "ffmpeg");
  try {
    await writeFile(source, bytes);
    const sourceDurationMs = await probeDurationMs(source);
    if (!sourceDurationMs || !Number.isFinite(usedDuration) || usedDuration <= 0)
      throw new Error("CONTINUITY_SOURCE_DURATION_UNAVAILABLE");
    const endpoint = Math.min(sourceDurationMs / 1000, usedDuration);
    await run(executable, [
      "-nostdin", "-v", "error", "-ss", Math.max(0, endpoint - 0.084).toFixed(3), "-i", source,
      "-frames:v", "1", "-vf", "scale=720:-2", "-q:v", "3", target,
    ], { timeout: 25_000, windowsHide: true });
    return await readFile(target);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

export async function extractReviewFrames(bytes: Uint8Array, requestedDuration: number) {
  const folder = await mkdtemp(path.join(tmpdir(), "watch-review-"));
  const source = path.join(folder, "source.mp4");
  const executable =
    process.env.FFMPEG_PATH || path.join(process.cwd(), ".vercel-build-assets", "ffmpeg");
  try {
    await writeFile(source, bytes);
    const frames = await Promise.allSettled(
      VIDEO_REVIEW_POSITIONS.map(async (position, index) => {
        const target = path.join(folder, `frame-${index}.jpg`);
        await run(
          executable,
          [
            "-nostdin",
            "-v",
            "error",
            "-ss",
            (requestedDuration * position).toFixed(3),
            "-i",
            source,
            "-frames:v",
            "1",
            "-vf",
            "scale=540:-2",
            "-q:v",
            "3",
            target,
          ],
          { timeout: 25_000, windowsHide: true },
        );
        return readFile(target);
      }),
    );
    return frames.map((frame) => {
      if (frame.status === "rejected") throw frame.reason;
      return frame.value;
    });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
