import { describe, expect, it } from 'vitest';
import {
  getClientRideWriteDisabledMessage,
  isClientRideWritesEnabled
} from './rideWritePolicy';

describe('rideWritePolicy', () => {
  it('enables client writes in live and default builds', () => {
    expect(isClientRideWritesEnabled('live')).toBe(true);
    expect(isClientRideWritesEnabled(undefined)).toBe(true);
  });

  it('blocks client writes only when APP_MODE is explicitly demo', () => {
    expect(isClientRideWritesEnabled('demo')).toBe(false);
    expect(getClientRideWriteDisabledMessage('demo')).toMatch(/demo/i);
  });
});
