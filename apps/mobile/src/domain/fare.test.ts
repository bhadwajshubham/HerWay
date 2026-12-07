import { describe, expect, it } from 'vitest';
import { FareQuoteSchema, SAFE_STEP_GUARDIAN_BONUS_INR } from '@herway/shared';
import {
  FARE_TIERS,
  formatFareBreakdown,
  quoteFare,
  quoteFareForRoute,
  resolveFareReceipt
} from './fare';
import type { OsrmRouteResult } from './osrm';

const route: OsrmRouteResult = {
  coordinates: [],
  distanceKm: 30,
  durationMin: 60,
  source: 'osrm'
};

describe('fare quotes', () => {
  it('computes the tier formula from OSRM distance and duration', () => {
    const quote = quoteFare('calm', route, 1_700_000_000_000);
    expect(quote).toEqual({
      amount: 60 + 4 * 30 + 0.4 * 60,
      base: 60,
      perKm: 4,
      perMin: 0.4,
      distanceKm: 30,
      durationMin: 60,
      minimum: 180,
      tier: 'calm',
      source: 'osrm',
      quotedAt: 1_700_000_000_000
    });
    expect(FareQuoteSchema.safeParse(quote).success).toBe(true);
  });

  it('uses the tier minimum for short routes and marks the source', () => {
    const quote = quoteFare('comfort', { distanceKm: 1, durationMin: 2, source: 'osrm' });
    expect(quote.amount).toBe(FARE_TIERS.comfort.minimum);
    expect(quote.source).toBe('minimum');
    expect(formatFareBreakdown(quote)).toContain('minimum ₹245 applied');
  });

  it('falls back to an estimated route when OSRM has no result', () => {
    const pickup = { lat: 17.4435, lng: 78.3772 };
    const dropoff = { lat: 17.2403, lng: 78.4294 };
    const quote = quoteFareForRoute('quick', null, pickup, dropoff, 1);
    expect(quote.source).not.toBe('osrm');
    expect(quote.distanceKm).toBeGreaterThan(0);
    expect(quote.durationMin).toBeGreaterThan(0);
    expect(quote.amount).toBeGreaterThanOrEqual(FARE_TIERS.quick.minimum);
    expect(FareQuoteSchema.safeParse(quote).success).toBe(true);
  });

  it('keeps the estimate source when the formula exceeds the minimum', () => {
    const quote = quoteFare('quick', { distanceKm: 50, durationMin: 90, source: 'estimate' });
    expect(quote.source).toBe('estimate');
    expect(quote.amount).toBe(40 + 3.5 * 50 + 0.3 * 90);
  });

  it('prices Verified Peer Lift (quick) below Captain (calm) and Comfort tiers', () => {
    const sample = { distanceKm: 6, durationMin: 14, source: 'osrm' as const };
    const peer = quoteFare('quick', sample, 1);
    const calm = quoteFare('calm', sample, 1);
    const comfort = quoteFare('comfort', sample, 1);
    expect(peer.amount).toBeLessThan(calm.amount);
    expect(calm.amount).toBeLessThan(comfort.amount);
  });

  it('keeps formula subtotal, Safe-Step bonus, and total in exact agreement', () => {
    const baseQuote = quoteFare('calm', { distanceKm: 6.127, durationMin: 14.334, source: 'osrm' }, 1);
    const storedWithSafeStep = {
      ...baseQuote,
      amount: baseQuote.amount + SAFE_STEP_GUARDIAN_BONUS_INR
    };
    const breakdown = resolveFareReceipt(storedWithSafeStep, { safeStepEnabled: true });
    const recomputedFormula = Number(
      (
        baseQuote.base +
        baseQuote.perKm * baseQuote.distanceKm +
        baseQuote.perMin * baseQuote.durationMin
      ).toFixed(2)
    );
    expect(breakdown.formulaRawInr).toBe(recomputedFormula);
    expect(breakdown.baseRideFareInr).toBe(baseQuote.amount);
    expect(breakdown.safeStepFeeInr).toBe(SAFE_STEP_GUARDIAN_BONUS_INR);
    expect(breakdown.totalInr).toBe(
      Number((breakdown.baseRideFareInr + breakdown.safeStepFeeInr).toFixed(2))
    );
    expect(formatFareBreakdown(storedWithSafeStep, { safeStepEnabled: true })).toContain(
      `₹${breakdown.totalInr.toFixed(2)}`
    );
  });
});
