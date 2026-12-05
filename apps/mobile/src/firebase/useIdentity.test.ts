import { describe, expect, it } from 'vitest';
import { formatNameFromEmail, resolveFullDisplayName } from './useIdentity';

describe('full identity name resolution', () => {
  it('preserves full multi-word names instead of truncating to first name', () => {
    expect(
      resolveFullDisplayName({
        uid: 'u1',
        displayName: 'Ananya   Lakshmi   Sharma',
        email: 'ananya@herway.in'
      })
    ).toBe('Ananya Lakshmi Sharma');
  });

  it('prefers saved user display-name override over stale Firebase profile fields', () => {
    expect(
      resolveFullDisplayName(
        { uid: 'u1', displayName: 'Shubham', email: 's@herway.in' },
        'Shubham Kumar Verma'
      )
    ).toBe('Shubham Kumar Verma');
  });

  it('formats multi-part email handles completely without dropping middle/last names', () => {
    expect(formatNameFromEmail('priya.ramanathan.rao42@company.com')).toBe(
      'Priya Ramanathan Rao'
    );
  });
});
