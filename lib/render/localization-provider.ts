import "server-only";
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { z } from "zod";
import {
  defaultLocalizationModel,
  getLocalizationPrompt,
  getTranslationReviewPrompt,
  localizedScriptSchema,
  translationReviewSchema,
  type LocalizedScript,
} from "./localization";
import type { FinalRenderInput } from "./types";

export function localizationModel() {
  return (
    process.env.OPENAI_LOCALIZATION_MODEL ?? process.env.OPENAI_MODEL ?? defaultLocalizationModel
  );
}

export async function translateRender(input: FinalRenderInput) {
  const { instruction, source } = getLocalizationPrompt(input);
  return requestLocalizedText(instruction, source, localizedScriptSchema, "localized_video", 8_000);
}

export async function reviewTranslation(input: FinalRenderInput, localized: LocalizedScript) {
  const { instruction, ...comparison } = getTranslationReviewPrompt(input, localized);
  return requestLocalizedText(
    instruction,
    comparison,
    translationReviewSchema,
    "translation_review",
    2_000,
  );
}

async function requestLocalizedText<Schema extends z.ZodType>(
  instruction: string,
  content: unknown,
  schema: Schema,
  name: string,
  maxOutput: number,
) {
  const model = localizationModel();
  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: 60_000, maxRetries: 0 });
  const startedAt = Date.now();
  // Read usage even for a refused or truncated response.
  const { data, request_id: requestId } = await openai.responses
    .create({
      model,
      store: false,
      input: [
        { role: "developer", content: instruction },
        { role: "user", content: JSON.stringify(content) },
      ],
      text: { format: zodTextFormat(schema, name) },
      max_output_tokens: maxOutput,
    })
    .withResponse();
  let output: z.infer<Schema> | null = null;
  try {
    if (data.status === "completed") output = schema.parse(JSON.parse(data.output_text));
  } catch {
    // The caller records provider usage before stopping at the quality gate.
  }
  return {
    output,
    usage: {
      model: data.model ?? model,
      inputTokens: data.usage?.input_tokens ?? null,
      cachedInputTokens: data.usage?.input_tokens_details?.cached_tokens ?? null,
      outputTokens: data.usage?.output_tokens ?? null,
      requestId: requestId ?? null,
      durationMs: Date.now() - startedAt,
    },
  };
}
