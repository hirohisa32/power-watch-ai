import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import type { EditorialMotionProfile } from "./scene-visual-method";

const run = promisify(execFile);
const FPS = 30;

export function buildEditorialMotionArgs(
  input: string,
  output: string,
  duration: number,
  profile: EditorialMotionProfile,
  preset = "medium",
) {
  if (!Number.isFinite(duration) || duration <= 0 || duration > 30) throw new Error("Invalid editorial motion duration");
  const frames = Math.max(2, Math.round(duration * FPS));
  const progress = `(1-cos(PI*on/${frames - 1}))/2`;
  const establishing = profile === "establishing";
  const zoom = establishing ? `1.012+0.049*${progress}` : "1.045";
  const alpha = `(7+3*sin(PI*T/${duration}))*max(0,1-2.9*((X/W-0.39-0.19*T/${duration})^2+(Y/H-0.42)^2))`;
  // Crop to the delivery aspect ratio, then move one rigid picture at
  // supersampled resolution. The light change affects brightness only.
  const filters = [
    "scale=w=iw*3:h=ih*3:flags=lanczos",
    "crop=w='min(iw,ih*9/16)':h='min(ih,iw*16/9)':x='(iw-ow)*0.35':y='(ih-oh)/2'",
    "format=yuv420p",
    `zoompan=z='${zoom}':x='(iw-iw/zoom)*(0.20+0.60*${progress})':y='(ih-ih/zoom)*0.44':d=${frames}:s=1080x1920:fps=${FPS}`,
  ];
  const light = `color=c=white:s=180x320:r=${FPS}:d=${duration},format=yuva420p,geq=lum=235:cb=128:cr=128:a='${alpha}',scale=1080:1920:flags=bicubic`;
  const graph = `[0:v]${filters.join(",")}[base];${light}[light];[base][light]overlay=shortest=1,format=yuv420p[out]`;
  return [
    "-nostdin", "-y", "-hide_banner", "-v", "error", "-filter_complex_threads", "2", "-i", input,
    "-an", "-filter_complex", graph, "-map", "[out]", "-frames:v", String(frames),
    "-c:v", "libx264", "-threads", "4", "-preset", preset, "-crf", "17",
    "-movflags", "+faststart", output,
  ];
}

export async function renderEditorialMotion(
  input: string,
  output: string,
  duration: number,
  profile: EditorialMotionProfile,
) {
  const executable = process.env.FFMPEG_PATH || path.join(process.cwd(), ".vercel-build-assets", "ffmpeg");
  await run(executable, buildEditorialMotionArgs(input, output, duration, profile), {
    timeout: 120_000,
    windowsHide: true,
  });
}
