import { HAYASHI_VOICE } from "@/lib/system-media/config";
import { confirmedVoiceCreditRate, elevenLabsContract, voiceCreditRate } from "@/lib/billing/elevenlabs";

export function narrationConfig() {
  const contract = elevenLabsContract();
  const legacyRate = confirmedVoiceCreditRate();
  return {
    apiKey: process.env.ELEVENLABS_API_KEY,
    // Production narration is intentionally immutable. If this voice is unavailable,
    // the render must safe-stop instead of silently changing the client's brand voice.
    defaultVoiceId: HAYASHI_VOICE.voiceId,
    model: HAYASHI_VOICE.model,
    contract,
    legacyRate,
    pricePerThousandCharacters: voiceCreditRate(contract, legacyRate ?? 0.1),
    timeoutMs: boundedInt(process.env.ELEVENLABS_TIMEOUT_MS, 90_000, 5_000, 180_000),
  };
}

function boundedInt(raw: string | undefined, fallback: number, min: number, max: number) {
  const value = Number.parseInt(raw || "", 10);
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}
