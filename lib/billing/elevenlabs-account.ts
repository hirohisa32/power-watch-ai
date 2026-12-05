import "server-only";
import { z } from "zod";

const subscription = z.object({
  tier: z.string(),
  character_count: z.number().int().nonnegative(),
  character_limit: z.number().int().nonnegative(),
  max_credit_limit_extension: z.union([z.number(), z.literal("unlimited")]).nullish(),
  next_character_count_reset_unix: z.number().nullish(),
  current_overage: z.object({ amount: z.string(), currency: z.string() }).nullish(),
});

export async function getElevenLabsBillingAccount(fetcher = fetch) {
  const key = process.env.ELEVENLABS_BILLING_READ_API_KEY || process.env.ELEVENLABS_API_KEY;
  if (!key) return null;
  try {
    const response = await fetcher("https://api.elevenlabs.io/v1/user/subscription", {
      headers: { "xi-api-key": key },
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });
    if (!response.ok) return null;
    const result = subscription.parse(await response.json());
    return {
      tier: result.tier,
      used: result.character_count,
      limit: result.character_limit,
      remaining: Math.max(0, result.character_limit - result.character_count),
      extension: result.max_credit_limit_extension,
      resetsAt: result.next_character_count_reset_unix ?? null,
      workspaceOverage: result.current_overage ?? null,
    };
  } catch {
    return null;
  }
}
