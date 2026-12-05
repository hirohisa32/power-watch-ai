import type { VideoLanguage } from "@/lib/video/languages";
import { roundUsd } from "./calculations";

export const billingCategories = [
  "image",
  "runway",
  "translation",
  "review",
  "narration",
  "dubbing",
  "other",
] as const;
export type BillingCategory = (typeof billingCategories)[number];
export type BillingLine = {
  renderId: string | null;
  language: VideoLanguage | null;
  category: BillingCategory;
  localization: boolean;
  provider: string;
  usd: number;
};
export type BillableUsage = {
  renderId: string | null;
  language: VideoLanguage | null;
  operation: string;
  provider: string;
  estimatedCost: number | null;
};

function usageCategory({ operation, provider }: BillableUsage): BillingCategory {
  if (operation.startsWith("localization_translation_")) return "translation";
  if (operation.startsWith("localization_review_")) return "review";
  if (provider === "elevenlabs" && operation.includes("dubbing")) return "dubbing";
  if (provider === "elevenlabs" && operation.includes("narration")) return "narration";
  if (provider === "runway") return "runway";
  if (provider === "openai" && operation.startsWith("image_generation")) return "image";
  return "other";
}

export function captureBillingLines(rows: BillableUsage[]) {
  const lines = new Map<string, BillingLine>();
  for (const row of rows) {
    if (row.operation === "video_generation_submit" || !row.estimatedCost) continue;
    const category = usageCategory(row);
    const localization = row.operation.startsWith("localization_") || category === "dubbing";
    const key = JSON.stringify([row.renderId, row.language, row.provider, category, localization]);
    const current = lines.get(key);
    if (current) current.usd += row.estimatedCost;
    else
      lines.set(key, {
        renderId: row.renderId,
        language: row.language,
        provider: row.provider,
        category,
        localization,
        usd: row.estimatedCost,
      });
  }
  return [...lines.values()].map((item) => ({ ...item, usd: roundUsd(item.usd) }));
}

export function summarizeBillingLines(lines: BillingLine[]) {
  const providers: Record<string, number> = {};
  let localization = 0;
  for (const line of lines) {
    providers[line.provider] = (providers[line.provider] ?? 0) + line.usd;
    if (line.localization) localization += line.usd;
  }
  return { providers, localizationUsd: localization };
}
