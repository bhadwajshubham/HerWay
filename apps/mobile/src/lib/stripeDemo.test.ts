import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({
  Platform: { OS: 'web' }
}));

vi.mock('../config/apiUrl', () => ({
  getApiUrl: () => 'http://127.0.0.1:3000'
}));

import { startStripeTestCheckout, verifyStripeTestSession } from './stripeDemo';

describe('stripeDemo client helper', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('falls back smoothly to local sandbox when Stripe test key is not configured (503)', async () => {
    vi.stubGlobal('window', { location: { origin: 'https://herway-demo.vercel.app' } });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: { code: 'STRIPE_TEST_NOT_CONFIGURED' } }), {
          status: 503
        })
      )
    );

    const outcome = await startStripeTestCheckout({
      rideId: 'ride-123',
      amountInr: 180,
      routeSummary: 'Mindspace -> HITEC'
    });
    expect(outcome).toEqual({ status: 'fallback_sandbox' });
  });

  it('returns redirect checkoutUrl when configured and verifies returned session', async () => {
    vi.stubGlobal('window', { location: { origin: 'https://herway-demo.vercel.app' } });
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              testMode: true,
              sessionId: 'cs_test_123',
              checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_123'
            }),
            { status: 201 }
          )
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              verified: true,
              sessionId: 'cs_test_123',
              paymentIntentId: 'pi_test_123'
            }),
            { status: 200 }
          )
        )
    );

    const launch = await startStripeTestCheckout({
      rideId: 'ride-123',
      amountInr: 195,
      routeSummary: 'Mindspace -> HITEC'
    });
    expect(launch).toEqual({
      status: 'redirect',
      checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_123',
      sessionId: 'cs_test_123'
    });

    const verified = await verifyStripeTestSession({
      rideId: 'ride-123',
      sessionId: 'cs_test_123'
    });
    expect(verified).toEqual({
      verified: true,
      paymentIntentId: 'pi_test_123',
      sessionId: 'cs_test_123'
    });
  });
});
