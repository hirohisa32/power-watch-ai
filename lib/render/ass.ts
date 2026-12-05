import type { FinalRenderInput } from "./types";

export function createAssSubtitles(input: FinalRenderInput) {
  const font = input.language === "zh" ? "Noto Sans S Chinese Bold" : "Noto Sans JP";
  const header = `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Subtitle,${font},54,&H00FFFFFF,&H00FFFFFF,&HCC000000,&H9F000000,-1,0,0,0,100,100,1,0,3,2.4,0,2,112,112,370,1
Style: Meta,${font},60,&H007A9CBF,&H007A9CBF,&HAA000000,&H66000000,-1,0,0,0,100,100,3,0,1,3,0,7,96,96,220,1
Style: Brand,${font},82,&H00F2E8D6,&H00F2E8D6,&HAA000000,&H22000000,-1,0,0,0,100,100,10,0,1,2,0,5,96,96,0,1
Style: Evidence,${font},58,&H00FFFFFF,&H00FFFFFF,&H99000000,&H33000000,-1,0,0,0,100,100,4,0,1,2,0,2,110,110,300,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text`;
  const events: string[] = [];
  for (const cue of input.subtitles) {
    events.push(
      `Dialogue: 10,${assTime(cue.startMs)},${assTime(cue.endMs)},Subtitle,,0,0,0,,{\\fad(140,160)}${escapeAss(cue.text, input.language)}`,
    );
  }
  for (const overlay of input.overlays) {
    const style =
      overlay.kind === "brand" ? "Brand" : overlay.kind === "evidence" ? "Evidence" : "Meta";
    const text = [overlay.primary, overlay.secondary].filter(Boolean).map((line) => escapeAss(line, input.language)).join("\\N");
    events.push(
      `Dialogue: 20,${assTime(overlay.startMs)},${assTime(overlay.endMs)},${style},,0,0,0,,{\\fad(180,220)}${text}`,
    );
  }
  return `${header}\n${events.join("\n")}\n`;
}

function assTime(ms: number) {
  const centiseconds = Math.max(0, Math.round(ms / 10));
  const hours = Math.floor(centiseconds / 360000);
  const minutes = Math.floor((centiseconds % 360000) / 6000);
  const seconds = Math.floor((centiseconds % 6000) / 100);
  const fraction = centiseconds % 100;
  return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(fraction).padStart(2, "0")}`;
}

function escapeAss(text: string | undefined, language: FinalRenderInput["language"]) {
  if (language === "zh") text = wrapChinese(text ?? "");
  const escaped = (text || "")
    .replace(/\\/g, "\\\\")
    .replace(/{/g, "\\{")
    .replace(/}/g, "\\}")
    .replace(/\r?\n/g, "\\N")
    .trim();
  if (language === "zh" || escaped.includes("\\N") || [...escaped].length <= 22) return escaped;
  const midpoint = Math.floor([...escaped].length / 2);
  const breakpoints = [...escaped]
    .map((character, index) => ({ character, index }))
    .filter(({ character }) => /[、。！？,.!? ]/.test(character));
  const splitAt = breakpoints.sort(
    (a, b) => Math.abs(a.index - midpoint) - Math.abs(b.index - midpoint),
  )[0]?.index;
  if (!splitAt || splitAt < 8 || splitAt > [...escaped].length - 8) return escaped;
  return `${[...escaped].slice(0, splitAt + 1).join("")}\\N${[...escaped]
    .slice(splitAt + 1)
    .join("")}`;
}

function wrapChinese(text: string) {
  const tokens = text.match(/[\x21-\x7E]+|[^\x21-\x7E]/gu) ?? [];
  let width = 0;
  return tokens.map((token) => {
    const next = /^[\x00-\x7F]+$/u.test(token) ? token.length * 0.56 : 1;
    const lineBreak = width + next > 14 && !/^[，。；：、！？）》”」,.;!?]/u.test(token);
    width = lineBreak ? next : width + next;
    return lineBreak ? `\n${token.trimStart()}` : token;
  }).join("");
}
