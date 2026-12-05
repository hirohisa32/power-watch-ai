import type { SubtitleCue } from "@/lib/audio/timing";
import type { DialogueLine, VoiceAssignment } from "@/lib/audio/voices";
import type { FilmContinuity } from "@/lib/storyboard/film-continuity";

export type RenderScene = {
  sceneId: string;
  generationId: string;
  order: number;
  preset: string;
  storyPhase?: string | null;
  transition?: string;
  filmContinuity?: FilmContinuity | null;
  duration: number;
  narration: string;
  narrationSegmentId?: string | null;
  narrationTone?: string;
  dialogue?: DialogueLine[];
  subtitle: string;
  visualIntent?: string | null;
  visualSubject?: string | null;
  historicalPeriod?: string | null;
  characterId?: string | null;
  productPhotoId?: string | null;
  productPhotoRole?: string | null;
  visualType?: string | null;
  visualRelevanceScore?: number | null;
  visualRelevanceStatus?: string | null;
  year: string | null;
  location: string | null;
  objectKey: string;
};

export type TextOverlay = {
  kind: "brand" | "year-location" | "evidence";
  startMs: number;
  endMs: number;
  primary: string;
  secondary?: string;
};

export type RenderSystemAsset = {
  id: string;
  key: string;
  storagePath: string;
  duration: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  recommendedStart?: number;
  recommendedEnd?: number;
  recommendedDuration?: number;
};

export type FinalRenderInput = {
  width: 1080;
  height: 1920;
  fps: 30;
  language: "ja" | "en" | "zh";
  bgmKey: string;
  narrationSubtitlesEnabled?: boolean;
  totalDuration: number;
  requestedDuration?: 60 | 90;
  missingSceneCount: number;
  scenes: RenderScene[];
  subtitles: SubtitleCue[];
  overlays: TextOverlay[];
  voiceAssignments: VoiceAssignment[];
  openingAsset: RenderSystemAsset | null;
  endingAsset: RenderSystemAsset | null;
  alignment?: import("@/lib/audio/timing").NarrationAlignmentData | null;
  filmNarrationTiming?: "scene_aligned" | "review";
  localization?: {
    sourceRenderId: string;
    sourceLanguage: "ja" | "en" | "zh";
    targetSeconds: number;
    developmentValidation?: true;
    translationGateRevision?: number;
    reviewedTextFromRenderId?: string;
    translationUsd?: number | null;
    narrationUsd?: number;
    omittedDetails?: Array<{ sceneId: string; sourceExcerpt: string }>;
    translationIssues?: Array<{ sceneId: string; kind: string; explanation: string }>;
  };
  assetReview?: Array<{
    sceneId: string;
    storyBeatId: string | null;
    narration: string;
    visualIntent: string;
    finalAsset: string;
    status: "pass" | "review" | "ng";
  }>;
};
