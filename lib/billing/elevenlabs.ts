import { roundUsd } from "./calculations";

export type VoiceContract = {
  monthlyUsd: number;
  monthlyCredits: number;
  funding: "included_only" | "mixed";
};

export type VoiceUsageAccounting = {
  basis: "subscription" | "legacy" | "pending";
  monthlyUsd?: number;
  monthlyCredits?: number;
  usdPer1000: number | null;
  estimatedUnits?: number;
  funding: VoiceContract["funding"] | "unverified";
  creditSource: "provider" | "estimated" | "reconciled";
  includedCredits: number | null;
  extraCashUsd: number | null;
  reconciliation?: { reference: string; confirmedAt: string; confirmedBy: string };
};

export function elevenLabsContract(
  env: Record<string, string | undefined> = process.env,
): VoiceContract | null {
  const monthlyUsd = Number(env.ELEVENLABS_MONTHLY_SUBSCRIPTION_USD);
  const monthlyCredits = Number(env.ELEVENLABS_INCLUDED_MONTHLY_CREDITS);
  const funding = env.ELEVENLABS_CREDIT_FUNDING;
  if (
    !Number.isFinite(monthlyUsd) ||
    monthlyUsd <= 0 ||
    !Number.isSafeInteger(monthlyCredits) ||
    monthlyCredits <= 0 ||
    (funding !== "included_only" && funding !== "mixed")
  )
    return null;
  return { monthlyUsd, monthlyCredits, funding };
}

export function voiceCreditRate(contract: VoiceContract | null, legacyRate: number) {
  return contract ? (contract.monthlyUsd / contract.monthlyCredits) * 1000 : legacyRate;
}

export function confirmedVoiceCreditRate(raw = process.env.ELEVENLABS_PRICE_PER_1K_CHARACTERS) {
  const rate = Number(raw);
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}

export function priceVoiceCredits(units: number | null, accounting: VoiceUsageAccounting) {
  return units == null || accounting.usdPer1000 == null
    ? null
    : roundUsd((units * accounting.usdPer1000) / 1000);
}

export function accountForVoiceUsage(input: {
  providerUnits: number | null;
  estimatedUnits: number;
  contract: VoiceContract | null;
  legacyRate: number | null;
}) {
  const { contract, providerUnits } = input;
  const usdPer1000 = contract ? voiceCreditRate(contract, 0) : input.legacyRate;
  const units = providerUnits;
  const accounted: VoiceUsageAccounting = {
    basis: contract ? "subscription" : usdPer1000 == null ? "pending" : "legacy",
    monthlyUsd: contract?.monthlyUsd,
    monthlyCredits: contract?.monthlyCredits,
    funding: contract?.funding ?? "unverified",
    usdPer1000,
    estimatedUnits: providerUnits == null ? input.estimatedUnits : undefined,
    creditSource: providerUnits == null ? "estimated" : "provider",
    includedCredits: contract?.funding === "included_only" ? providerUnits : null,
    extraCashUsd: contract?.funding === "included_only" && providerUnits != null ? 0 : null,
  };
  return {
    units,
    estimatedCost: priceVoiceCredits(units, accounted),
    voiceAccounting: accounted,
  };
}

export function pricePendingVoiceUsage(
  accounting: VoiceUsageAccounting,
  units: number | null,
  contract: VoiceContract | null,
  legacyRate: number | null,
) {
  if (accounting.basis !== "pending" || units == null) return null;
  const priced = accountForVoiceUsage({ providerUnits: units, estimatedUnits: units, contract, legacyRate });
  if (priced.estimatedCost == null) return null;
  return {
    estimatedCost: priced.estimatedCost,
    voiceAccounting: {
      ...priced.voiceAccounting,
      creditSource: accounting.creditSource,
      ...(accounting.reconciliation ? {
        reconciliation: accounting.reconciliation,
        includedCredits: accounting.includedCredits,
        extraCashUsd: accounting.extraCashUsd,
      } : {}),
    },
  };
}

export function reconcileVoiceUsage(
  accounting: VoiceUsageAccounting,
  existingUnits: number | null,
  input: {
    credits: number;
    includedCredits: number;
    extraCashUsd: number;
    reference: string;
    confirmedBy: string;
  },
) {
  if (
    input.includedCredits > input.credits ||
    (existingUnits != null &&
      accounting.creditSource !== "estimated" &&
      existingUnits !== input.credits)
  )
    throw new Error("記録済みの使用量と照合結果が一致しません");
  if (input.includedCredits === input.credits && input.extraCashUsd !== 0)
    throw new Error("契約内クレジットだけを使用した場合の追加支払額は0です");
  return {
    ...accounting,
    includedCredits: input.includedCredits,
    extraCashUsd: input.extraCashUsd,
    creditSource: "reconciled" as const,
    reconciliation: {
      reference: input.reference,
      confirmedBy: input.confirmedBy,
      confirmedAt: new Date().toISOString(),
    },
  };
}
