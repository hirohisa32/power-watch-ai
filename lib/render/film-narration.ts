import { buildNarrationScript, type NarrationAlignmentData } from "@/lib/audio/timing";
import type { FinalRenderInput } from "./types";

export type FilmSpeechEdit = { startMs: number; endMs: number; atMs: number };

/** Split only inside a provider-measured gap. A doubtful match requires review. */
export function planFilmSpeech(
  input: FinalRenderInput, alignment: NarrationAlignmentData, audioMs: number,
): FilmSpeechEdit[] | null {
  if (alignment.source !== "provider" || input.scenes.some((scene) => scene.dialogue?.length)) return null;
  const visible = alignment.characters.flatMap((character, index) =>
    /^\s*$/u.test(character) ? [] : [{ character, index }]);
  const expected = input.scenes.map((scene) => buildNarrationScript([{
    id: scene.sceneId, duration: scene.duration, narration: scene.narration, subtitle: scene.subtitle,
  }], input.language).replace(/\s/gu, ""));
  if (visible.map(({ character }) => character).join("") !== expected.join("")) return null;

  let offset = 0;
  let cursorMs = 0;
  const groups = input.scenes.flatMap((scene, i) => {
    const atMs = cursorMs;
    cursorMs += Math.round(scene.duration * 1000);
    const size = Array.from(expected[i]).length;
    if (!size) return [];
    const first = visible[offset].index;
    const last = visible[offset + size - 1].index;
    offset += size;
    return [{
      atMs, limitMs: cursorMs,
      speechStart: Math.round(alignment.characterStartTimesSeconds[first] * 1000),
      speechEnd: Math.round(alignment.characterEndTimesSeconds[last] * 1000),
    }];
  });
  if (!groups.length || groups.some((group, i) => !Number.isFinite(group.speechStart + group.speechEnd) ||
    group.speechStart < 0 || group.speechEnd < group.speechStart || group.speechEnd > audioMs ||
    (i > 0 && group.speechStart - groups[i - 1].speechEnd < 100))) return null;
  const cuts = [0, ...groups.slice(1).map((group, i) => Math.round(
    (group.speechStart + groups[i].speechEnd) / 2,
  )), audioMs];
  const edits = groups.map(({ atMs }, i) => ({ atMs, startMs: cuts[i], endMs: cuts[i + 1] }));
  return edits.some((edit, i) => edit.atMs + edit.endMs - edit.startMs > groups[i].limitMs) ? null : edits;
}
