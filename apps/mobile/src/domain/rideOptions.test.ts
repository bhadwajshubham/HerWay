import { describe, expect, it } from 'vitest';
import { parseRidePoint, sortRideOptions } from './rideOptions';

const options = [
  { id: 'calm', title: 'Calm', detail: '4 min', price: 180, eta: 4 },
  { id: 'comfort', title: 'Comfort', detail: '6 min', price: 245, eta: 6 },
  { id: 'quick', title: 'Quick', detail: '8 min', price: 150, eta: 8 }
] as const;

describe('sortRideOptions', () => {
  it('keeps the recommended order', () => {
    expect(sortRideOptions(options, 'recommended').map((option) => option.id)).toEqual([
      'calm',
      'comfort',
      'quick'
    ]);
  });

  describe('parseRidePoint', () => {
    it('accepts valid coordinates from route parameters', () => {
      expect(parseRidePoint('17.4435', '78.3772')).toEqual({ lat: 17.4435, lng: 78.3772 });
    });

    it('rejects missing, non-numeric, and out-of-range coordinates', () => {
      expect(parseRidePoint('', '78.3772')).toBeNull();
      expect(parseRidePoint('not-a-latitude', '78.3772')).toBeNull();
      expect(parseRidePoint('91', '78.3772')).toBeNull();
    });
  });

  it('sorts by price', () => {
    expect(sortRideOptions(options, 'price').map((option) => option.id)).toEqual([
      'quick',
      'calm',
      'comfort'
    ]);
  });

  it('sorts by arrival', () => {
    expect(sortRideOptions(options, 'arrival').map((option) => option.id)).toEqual([
      'calm',
      'comfort',
      'quick'
    ]);
  });
});
