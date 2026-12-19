import { env } from "../config/env.js";

export interface NumberPriceQuote {
  upfrontCostUsd: number;
  monthlyCostUsd: number;
  totalUsd: number;
  fxRate: number;
  markupNgn: number;
  amountNgn: number;
  telnyxCurrency: string;
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function roundUsd(value: number): number {
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

export function calculateNumberNairaPrice(
  upfrontCost?: string | number | null,
  monthlyCost?: string | number | null,
  telnyxCurrency = "USD",
  fxRate = env.usdToNgnRate,
  markupNgn = env.numberMarkupNgn
): NumberPriceQuote {
  const upfront = Math.max(0, Number(upfrontCost ?? 0) || 0);
  const monthly = Math.max(0, Number(monthlyCost ?? 0) || 0);
  const totalUsd = roundUsd(upfront + monthly);

  // If Telnyx returned NGN directly (rare), keep it; otherwise convert USD -> NGN
  const baseNgn =
    telnyxCurrency.toUpperCase() === "NGN"
      ? totalUsd
      : totalUsd * fxRate;

  const amountNgn = roundMoney(baseNgn + Math.max(0, markupNgn));

  return {
    upfrontCostUsd: roundUsd(upfront),
    monthlyCostUsd: roundUsd(monthly),
    totalUsd,
    fxRate,
    markupNgn: roundMoney(Math.max(0, markupNgn)),
    amountNgn,
    telnyxCurrency: telnyxCurrency.toUpperCase(),
  };
}
