import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { ElevenLabsNarrationProvider } from "../lib/audio/elevenlabs";
import { HAYASHI_VOICE } from "../lib/system-media/config";

const samples = {
  en: "In 1968, Patek Philippe introduced the Golden Ellipse. This Reference 3548 pairs an eighteen-karat gold case with Calibre 23-300 PM.",
  zh: "一九六八年，百达翡丽推出了 Golden Ellipse 系列。这枚三五四八型号腕表，采用十八克拉金表壳，搭载二三三零零 P M 机芯。",
} as const;

async function generateMultilingualSamples(directory: string) {
  if (!process.env.ELEVENLABS_API_KEY) throw new Error("サーバー側のElevenLabs接続設定が必要です");

  // Reserve a fresh output directory before calling the provider. A failure is
  // left for inspection, and rerunning against this directory spends no credits.
  await mkdir(directory);
  const provider = new ElevenLabsNarrationProvider();
  for (const language of ["en", "zh"] as const) {
    const text = samples[language];
    const result = await provider.generateWithTimestamps({ text, language, speed: 1,
      voiceId: HAYASHI_VOICE.voiceId, model: HAYASHI_VOICE.model });
    const report = { language, text, model: HAYASHI_VOICE.model, voiceId: HAYASHI_VOICE.voiceId,
      requestId: result.requestId, billedCredits: result.billedCredits };
    await writeFile(path.join(directory, `${language}.mp3`), result.bytes, { flag: "wx" });
    await writeFile(path.join(directory, `${language}.json`), JSON.stringify(report, null, 2), { flag: "wx" });
    console.log(`${language}: 音声と使用記録を保存しました`);
  }
}

async function main() {
  if (process.argv[2] === "--multilingual") {
    if (!process.argv[3]) throw new Error("新規の出力先ディレクトリを指定してください");
    await generateMultilingualSamples(path.resolve(process.argv[3]));
    return;
  }
  if (!process.env.ELEVENLABS_API_KEY || !process.env.ELEVENLABS_DEFAULT_VOICE_ID) {
    console.log("ELEVENLABS_API_KEY / ELEVENLABS_DEFAULT_VOICE_ID が未設定のためスキップしました");
    return;
  }
  const text = "時間は、受け継がれていく。";
  const result = await new ElevenLabsNarrationProvider().generate({
    text,
    speed: 1,
    voiceId: process.env.ELEVENLABS_DEFAULT_VOICE_ID,
  });
  console.log(
    JSON.stringify({ bytes: result.bytes.length, characterCost: result.characterCost, ok: true }),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "ElevenLabs integration test failed");
  process.exitCode = 1;
});
