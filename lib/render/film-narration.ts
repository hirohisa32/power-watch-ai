import { buildAlignedSubtitleCues, buildNarrationScript, type NarrationAlignmentData } from "@/lib/audio/timing";
import type { FinalRenderInput } from "./types";
import { buildFinalRenderInput } from "./plan";
import { jaegerLanguageQa } from "@/lib/audio/jaeger-language-qa";

export type FilmSpeechEdit = { startMs: number; endMs: number; atMs: number };

/** Split only inside a provider-measured gap. A doubtful match requires review. */
export function planFilmSpeech(
  input: FinalRenderInput, alignment: NarrationAlignmentData, audioMs: number, allowRetiming = false,
  minimumGapMs = 100, terminalToleranceMs = 0,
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
    group.speechStart < 0 || group.speechEnd < group.speechStart ||
    group.speechEnd > audioMs + (i === groups.length - 1 ? terminalToleranceMs : 0) ||
    (i > 0 && group.speechStart - groups[i - 1].speechEnd < minimumGapMs))) return null;
  const cuts = [0, ...groups.slice(1).map((group, i) => Math.round(
    (group.speechStart + groups[i].speechEnd) / 2,
  )), audioMs];
  const edits = groups.map(({ atMs }, i) => ({ atMs, startMs: cuts[i], endMs: cuts[i + 1] }));
  return !allowRetiming && edits.some((edit, i) => edit.atMs + edit.endMs - edit.startMs > groups[i].limitMs) ? null : edits;
}

export function planLocalizedSpeech(input: FinalRenderInput, alignment: NarrationAlignmentData, audioMs: number) {
  const v20Recovery = input.localization?.developmentValidation &&
    input.localization.sourceRenderId === jaegerLanguageQa.sourceRenderId &&
    [4, 5].includes(input.localization.translationGateRevision ?? 0);
  const minimumGapMs = v20Recovery ? 40 : 100;
  // Provider alignment can round the last boundary slightly beyond the encoded
  // MP3. Keep the physical endpoint and cut all earlier segments within gaps.
  const terminalToleranceMs = v20Recovery ? 40 : 0;
  const measured = audioMs > 0 ? planFilmSpeech(input, alignment, audioMs, true, minimumGapMs, terminalToleranceMs) : null;
  if (!measured) throw new Error("LOCALIZATION_NARRATION_TIMING");
  const planned = input.scenes.map((scene) => scene.duration);
  const bodySeconds = planned.reduce((sum, duration) => sum + duration, 0);
  let speechIndex = 0;
  const minimum = input.scenes.map((scene) => {
    const edit = scene.narration.trim() ? measured[speechIndex++] : null;
    return Math.max(scene.duration * 0.75, edit ? (edit.endMs - edit.startMs + 34) / 1000 : 0);
  });
  const totalMinimum = minimum.reduce((sum, duration) => sum + duration, 0);
  if (totalMinimum > bodySeconds) throw new Error("LOCALIZATION_NARRATION_TIMING");
  // Shift existing cuts only where a spoken line requires more time. Split the
  // remaining runtime using the original scene preferences.
  const preferred = planned.map((duration, i) => Math.max(0, duration - minimum[i]));
  const totalPreferred = preferred.reduce((sum, seconds) => sum + seconds, 0);
  const scenes = input.scenes.map((scene, i) => ({
    ...scene,
    duration: minimum[i] + (bodySeconds - totalMinimum) * (totalPreferred > 0
      ? preferred[i] / totalPreferred : scene.duration / bodySeconds),
  }));
  if (scenes.some((scene, i) => scene.duration > planned[i] * (v20Recovery ? 1.6 : 1.4)))
    throw new Error("LOCALIZATION_NARRATION_TIMING");
  const timedInput = { ...input, ...buildFinalRenderInput({ ...input, scenes, totalSceneCount: scenes.length }),
    totalDuration: input.totalDuration };
  const edits = planFilmSpeech(timedInput, alignment, audioMs, false, minimumGapMs, terminalToleranceMs);
  if (!edits) throw new Error("LOCALIZATION_NARRATION_TIMING");
  if (input.narrationSubtitlesEnabled === false) return { edits, subtitles: [], input: timedInput };
  const spoken = scenes.filter((scene) => scene.narration.trim()).map((scene) => ({
    ...scene, id: scene.sceneId,
  }));
  const byScene = new Map(spoken.map(({ id }, index) => [id, edits[index]]));
  const subtitles = buildAlignedSubtitleCues(spoken, alignment, 0, input.language).flatMap((cue) => {
    const edit = byScene.get(cue.sceneId);
    if (!edit) return [];
    const start = Math.max(edit.startMs, cue.startMs);
    const end = Math.min(edit.endMs, cue.endMs);
    if (end <= start) return [];
    return [{ ...cue, startMs: start - edit.startMs + edit.atMs, endMs: end - edit.startMs + edit.atMs }];
  });
  return { edits, subtitles, input: timedInput };
}
