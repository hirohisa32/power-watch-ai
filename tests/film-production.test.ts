import { describe, expect, it } from "vitest";
import { ILLUSTRATION_STAGE } from "@/lib/image/illustration-review";
import { filmHandoff, readyIllustrationScenes } from "@/lib/video/film-sequence";
import { planFilmSpeech } from "@/lib/render/film-narration";
import type { FilmContinuity } from "@/lib/storyboard/film-continuity";
import type { FinalRenderInput } from "@/lib/render/types";

function scene(id: string, order: number, filmContinuity?: Partial<FilmContinuity>) {
  return {
    id, order, preset: "HistoricalEvent", watchReference: false,
    selectedGenerationId: null as string | null,
    filmContinuity: filmContinuity as FilmContinuity,
    characterId: null as string | null,
  };
}

describe("film production from the storyboard", () => {
  const entry = { ...scene("one", 1, { outgoingCue: "eyeline" }), selectedGenerationId: "clip-one" };
  const connected = scene("two", 2, { entryMode: "continuous", incomingCue: "eyeline" });
  const clip = { id: "clip-one", sceneId: entry.id, status: "completed", outputObjectKey: "one.mp4",
    pipelineStage: ILLUSTRATION_STAGE.videoApproved };

  it("waits for the selected, approved predecessor before including a continuous keyframe", () => {
    const pending = { ...clip, pipelineStage: ILLUSTRATION_STAGE.videoReview };
    expect(filmHandoff(connected, [entry], [pending], true)).toBeNull();
    expect(readyIllustrationScenes([entry, connected], [pending])).toEqual([]);
    expect(readyIllustrationScenes([entry, connected], [clip])).toEqual([connected]);
  });

  it("excludes product, failed attempts and concurrent shots of the same recurring character", () => {
    const first = { ...scene("one", 1), characterId: "visitor" };
    const next = { ...scene("next", 2), characterId: "visitor" };
    const product = { ...scene("product", 3), watchReference: true };
    const retry = scene("retry", 4);
    expect(readyIllustrationScenes([next, first, product, retry], [{ ...clip, sceneId: retry.id, status: "failed" }]))
      .toEqual([first]);
  });
});

describe("film narration timing", () => {
  const input = { language: "ja", scenes: [
    { sceneId: "one", duration: 2, narration: "時計。", subtitle: "" },
    { sceneId: "two", duration: 1.5, narration: "", subtitle: "" },
    { sceneId: "three", duration: 2, narration: "作品。", subtitle: "" },
  ] } as FinalRenderInput;
  const alignment = {
    source: "provider" as const,
    characters: [..."時計。\n作品。"],
    characterStartTimesSeconds: [0.1, 0.2, 0.3, 0.35, 0.7, 0.8, 0.9],
    characterEndTimesSeconds: [0.2, 0.3, 0.35, 0.7, 0.8, 0.9, 1.0],
  };
  it("keeps the approved cut duration and leaves the intentional silent shot undisturbed", () => {
    expect(planFilmSpeech(input, alignment, 1200)).toEqual([
      { startMs: 0, endMs: 525, atMs: 0 },
      { startMs: 525, endMs: 1200, atMs: 3500 },
    ]);
  });
  it("does not guess when timing cannot be matched without cutting the narration", () => {
    expect(planFilmSpeech(input, { ...alignment, source: "duration_fallback" }, 1200)).toBeNull();
    expect(planFilmSpeech(input, { ...alignment, characters: [..."時計。\n別物。"] }, 1200)).toBeNull();
    expect(planFilmSpeech(input, alignment, 4500)).toBeNull();
  });
});
