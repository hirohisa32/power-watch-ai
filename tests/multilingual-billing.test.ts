import { describe, expect, it, vi } from "vitest";
import {
  accountForVoiceUsage,
  elevenLabsContract,
  reconcileVoiceUsage,
  voiceCreditRate,
} from "@/lib/billing/elevenlabs";
import {
  captureBillingLines,
  summarizeBillingLines,
  type BillableUsage,
} from "@/lib/billing/breakdown";
import { applyIncrementalCost } from "@/lib/billing/calculations";
import { getElevenLabsBillingAccount } from "@/lib/billing/elevenlabs-account";

vi.mock("server-only", () => ({}));

const contract = { monthlyUsd: 99, monthlyCredits: 600_000, funding: "included_only" } as const;

describe("subscription allocation", () => {
  it("allocates only this project's measured credits even when marginal cash is zero", () => {
    expect(voiceCreditRate(contract, 0.1)).toBe(0.165);
    expect(
      accountForVoiceUsage({ contract, providerUnits: 533, estimatedUnits: 700, legacyRate: 0.1 }),
    ).toMatchObject({
      units: 533,
      estimatedCost: 0.087945,
      voiceAccounting: {
        creditSource: "provider",
        includedCredits: 533,
        extraCashUsd: 0,
      },
    });
  });

  it("retains a reported zero and leaves missing provider usage open for reconciliation", () => {
    expect(
      accountForVoiceUsage({ contract, providerUnits: 0, estimatedUnits: 400, legacyRate: 0.1 })
        .units,
    ).toBe(0);
    expect(
      accountForVoiceUsage({ contract, providerUnits: null, estimatedUnits: 400, legacyRate: 0.1 }),
    ).toMatchObject({
      units: null,
      estimatedCost: null,
      voiceAccounting: {
        includedCredits: null,
        extraCashUsd: null,
      },
    });
  });

  it("does not guess an extra cash payment for mixed funding", () => {
    const entry = accountForVoiceUsage({
      contract: { ...contract, funding: "mixed" },
      providerUnits: 500,
      estimatedUnits: 520,
      legacyRate: 0.1,
    });
    const input = {
      credits: 500,
      includedCredits: 450,
      extraCashUsd: 0.012,
      reference: "fixture-partial",
      confirmedBy: "owner",
    };
    expect(entry.voiceAccounting.extraCashUsd).toBeNull();
    expect(reconcileVoiceUsage(entry.voiceAccounting, entry.units, input)).toMatchObject({
      creditSource: "reconciled",
      includedCredits: 450,
      extraCashUsd: 0.012,
      usdPer1000: 0.165,
    });
    expect(() =>
      reconcileVoiceUsage(entry.voiceAccounting, entry.units, { ...input, credits: 900 }),
    ).toThrow();
    expect(() =>
      reconcileVoiceUsage(entry.voiceAccounting, entry.units, { ...input, includedCredits: 500 }),
    ).toThrow();
    expect(entry.estimatedCost).toBe(0.0825);
  });

  it("uses the existing pricing rule until a complete contract has been confirmed", () => {
    expect(elevenLabsContract({ ELEVENLABS_MONTHLY_SUBSCRIPTION_USD: "99" })).toBeNull();
    expect(
      accountForVoiceUsage({
        contract: null,
        providerUnits: null,
        estimatedUnits: 400,
        legacyRate: 0.1,
      }),
    ).toMatchObject({
      units: null,
      estimatedCost: null,
      voiceAccounting: { basis: "legacy", creditSource: "estimated", estimatedUnits: 400 },
    });
    expect(
      accountForVoiceUsage({
        contract: null,
        providerUnits: 400,
        estimatedUnits: 500,
        legacyRate: 0.1,
      }).estimatedCost,
    ).toBe(0.04);
  });
});

it("keeps original image/Runway charges once and separately records each localized operation", () => {
  const rows: BillableUsage[] = [
    {
      provider: "openai",
      operation: "image_generation:scene",
      estimatedCost: 0.2,
      renderId: null,
      language: null,
    },
    {
      provider: "runway",
      operation: "video_generation_submit",
      estimatedCost: 0.6,
      renderId: null,
      language: null,
    },
    {
      provider: "runway",
      operation: "video_generation_complete",
      estimatedCost: 0.6,
      renderId: null,
      language: null,
    },
    {
      provider: "elevenlabs",
      operation: "narration_generation",
      estimatedCost: 0.04125,
      renderId: "ja",
      language: "ja",
    },
    {
      provider: "openai",
      operation: "localization_translation_en",
      estimatedCost: 0.01,
      renderId: "en",
      language: "en",
    },
    {
      provider: "openai",
      operation: "localization_review_en",
      estimatedCost: 0.006,
      renderId: "en",
      language: "en",
    },
    {
      provider: "elevenlabs",
      operation: "localization_narration_en",
      estimatedCost: 0.087945,
      renderId: "en",
      language: "en",
    },
    {
      provider: "elevenlabs",
      operation: "localization_narration_zh",
      estimatedCost: 0.03729,
      renderId: "zh",
      language: "zh",
    },
  ];
  const snapshot = captureBillingLines(rows);
  expect(snapshot.filter((row) => row.renderId === "en").map((row) => row.category)).toEqual([
    "translation",
    "review",
    "narration",
  ]);
  expect(snapshot.filter((row) => row.renderId === "zh").map((row) => row.category)).toEqual([
    "narration",
  ]);
  expect(summarizeBillingLines(snapshot)).toEqual({
    providers: { openai: expect.closeTo(0.216), runway: 0.6, elevenlabs: expect.closeTo(0.166485) },
    localizationUsd: expect.closeTo(0.141235),
  });
  expect(
    applyIncrementalCost({
      previousTotalUsd: 0.84125,
      currentTotalUsd: 0.982485,
      previousTotalJpy: 121,
      usdJpyRate: 150,
    }),
  ).toMatchObject({ incrementalUsd: 0.141235, incrementalJpy: 21, totalJpy: 142 });
});

it("reads only the subscription endpoint and keeps workspace overage separate", async () => {
  vi.stubEnv("ELEVENLABS_BILLING_READ_API_KEY", "fixture");
  try {
    const fetcher = vi.fn().mockResolvedValue(
      Response.json({
        tier: "pro",
        character_count: 100_000,
        character_limit: 600_000,
        max_credit_limit_extension: 0,
        current_overage: { amount: "12", currency: "usd" },
      }),
    );
    await expect(getElevenLabsBillingAccount(fetcher)).resolves.toMatchObject({
      tier: "pro",
      remaining: 500_000,
      extension: 0,
      workspaceOverage: { amount: "12" },
    });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0][0]).toBe("https://api.elevenlabs.io/v1/user/subscription");
    expect(fetcher.mock.calls[0][1]).not.toHaveProperty("method");
  } finally {
    vi.unstubAllEnvs();
  }
});
