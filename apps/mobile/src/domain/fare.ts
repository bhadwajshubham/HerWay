import { FareQuoteSchema, type FareQuote, type FareTier } from '@herway/shared';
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
  const distanceKm = Math.max(0, route.distanceKm);
  const durationMin = Math.max(0, route.durationMin);
  const raw = config.base + config.perKm * distanceKm + config.perMin * durationMin;
  const amount = roundInr(Math.max(config.minimum, raw));
  const source = amount === config.minimum && raw < config.minimum ? 'minimum' : route.source;

  return FareQuoteSchema.parse({
    amount,
    base: config.base,
    perKm: config.perKm,
    perMin: config.perMin,
    distanceKm: roundInr(distanceKm),
    durationMin: roundInr(durationMin),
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

export function formatFareBreakdown(quote: FareQuote): string {
  const distance = quote.perKm * quote.distanceKm;
  const duration = quote.perMin * quote.durationMin;
  const formula = `₹${quote.base} base + ₹${quote.perKm}/km × ${quote.distanceKm} km + ₹${quote.perMin}/min × ${quote.durationMin} min`;
  return quote.source === 'minimum'
    ? `${formula} = ₹${roundInr(quote.base + distance + duration)}; minimum ₹${quote.minimum} applied`
    : `${formula} = ₹${quote.amount}`;
}
