import { describe, expect, it } from 'vitest';
import { isClientRideWritesEnabled } from './rideWritePolicy';

describe('ride mutation gate', () => {
  it('allows live Firestore ride, pool, and SOS mutations by default', () => {
    expect(isClientRideWritesEnabled('live')).toBe(true);
  });
});
