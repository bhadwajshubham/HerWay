import {
  FareQuoteSchema,
  SAFE_STEP_GUARDIAN_BONUS_INR,
  type FareQuote,
  type FareTier
} from '@herway/shared';
import { estimateFallbackRoute, type OsrmRouteResult, type RoutePoint } from './osrm';

export interface FareTierConfig {
  id: FareTier;
  base: number;
  perKm: number;
  perMin: number;
  minimum: number;
}

export const FARE_TIERS: Record<FareTier, FareTierConfig> = {
  calm: { id: 'calm', base: 60, perKm: 4, perMin: 0.4, minimum: 180 },
  comfort: { id: 'comfort', base: 90, perKm: 5, perMin: 0.5, minimum: 245 },
  quick: { id: 'quick', base: 40, perKm: 3.5, perMin: 0.3, minimum: 150 }
};

function roundInr(value: number): number {
  return Math.round(value * 100) / 100;
}

export function quoteFare(
  tier: FareTier,
  route: Pick<OsrmRouteResult, 'distanceKm' | 'durationMin' | 'source'>,
  quotedAt: number = Date.now()
): FareQuote {
  const config = FARE_TIERS[tier];
  const distanceKm = roundInr(Math.max(0, route.distanceKm));
  const durationMin = roundInr(Math.max(0, route.durationMin));
  const raw = config.base + config.perKm * distanceKm + config.perMin * durationMin;
  const amount = roundInr(Math.max(config.minimum, raw));
  const source = amount === config.minimum && raw < config.minimum ? 'minimum' : route.source;

  return FareQuoteSchema.parse({
    amount,
    base: config.base,
    perKm: config.perKm,
    perMin: config.perMin,
    distanceKm,
    durationMin,
    minimum: config.minimum,
    tier,
    source,
    quotedAt
  });
}

export function quoteFareForRoute(
  tier: FareTier,
  route: OsrmRouteResult | null,
  pickup: RoutePoint,
  dropoff: RoutePoint,
  quotedAt: number = Date.now()
): FareQuote {
  return quoteFare(tier, route ?? estimateFallbackRoute(pickup, dropoff), quotedAt);
}

export interface FareReceiptBreakdown {
  baseFormulaText: string;
  formulaText: string;
  formulaRawInr: number;
  baseRideFareInr: number;
  minimumApplied: boolean;
  safeStepFeeInr: number;
  totalInr: number;
}

export function resolveFareReceipt(
  quote: FareQuote,
  options?: { safeStepEnabled?: boolean }
): FareReceiptBreakdown {
  const distanceCost = quote.perKm * quote.distanceKm;
  const durationCost = quote.perMin * quote.durationMin;
  const formulaRawInr = roundInr(quote.base + distanceCost + durationCost);
  const safeStepFeeInr = options?.safeStepEnabled ? SAFE_STEP_GUARDIAN_BONUS_INR : 0;

  const expectedCalculatedBase = roundInr(Math.max(quote.minimum, formulaRawInr));
  const amountMatchesWithBonus =
    safeStepFeeInr > 0 &&
    roundInr(quote.amount) === roundInr(expectedCalculatedBase + safeStepFeeInr);
  const amountMatchesBaseOnly = roundInr(quote.amount) === expectedCalculatedBase;

  let baseRideFareInr: number;
  if (safeStepFeeInr === 0) {
    baseRideFareInr = roundInr(quote.amount);
  } else if (amountMatchesWithBonus || amountMatchesBaseOnly) {
    baseRideFareInr = expectedCalculatedBase;
  } else {
    baseRideFareInr = roundInr(Math.max(0, quote.amount - safeStepFeeInr));
  }

  const totalInr = roundInr(baseRideFareInr + safeStepFeeInr);
  const minimumApplied =
    quote.source === 'minimum' ||
    (formulaRawInr < quote.minimum && baseRideFareInr === quote.minimum);

  const formula = `₹${quote.base} base + ₹${quote.perKm}/km × ${quote.distanceKm} km + ₹${quote.perMin}/min × ${quote.durationMin} min`;
  const baseFormulaText = minimumApplied
    ? `${formula} = ₹${formulaRawInr.toFixed(2)}; minimum ₹${quote.minimum} applied`
    : `${formula} = ₹${baseRideFareInr.toFixed(2)}`;
  const formulaText =
    safeStepFeeInr > 0
      ? `${baseFormulaText} + ₹${safeStepFeeInr} Safe-Step = ₹${totalInr.toFixed(2)}`
      : baseFormulaText;

  return {
    baseFormulaText,
    formulaText,
    formulaRawInr,
    baseRideFareInr,
    minimumApplied,
    safeStepFeeInr,
    totalInr
  };
}

export function formatFareBreakdown(
  quote: FareQuote,
  options?: { safeStepEnabled?: boolean }
): string {
  return resolveFareReceipt(quote, options).formulaText;
}
