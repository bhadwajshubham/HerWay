import Fastify from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerStripeDemoRoutes } from './stripeDemo.js';

describe('stripe test-mode checkout demo routes', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports disabled status and returns 503 when sk_test key is missing', async () => {
    const app = Fastify({ logger: false });
    registerStripeDemoRoutes(app, { getCredentials: () => null });

    const status = await app.inject({ method: 'GET', url: '/api/v1/demo/payments/stripe/status' });
    expect(status.statusCode).toBe(200);
    expect(status.json()).toEqual({ enabled: false, mode: 'test' });

    const session = await app.inject({
      method: 'POST',
      url: '/api/v1/demo/payments/stripe/checkout-session',
      headers: { 'idempotency-key': 'stripe-missing-key-01' },
      payload: {
        rideId: 'ride-123',
        amountInr: 180,
        successUrl: 'https://herway-demo.vercel.app/trip-live?rideId=ride-123',
        cancelUrl: 'https://herway-demo.vercel.app/trip-live?rideId=ride-123'
      }
    });
    expect(session.statusCode).toBe(503);
    expect(session.json()).toMatchObject({ error: { code: 'STRIPE_TEST_NOT_CONFIGURED' } });
    await app.close();
  });

  it('creates an idempotent Stripe checkout session and verifies paid session safely', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'cs_test_a1b2c3d4',
            url: 'https://checkout.stripe.com/c/pay/cs_test_a1b2c3d4',
            amount_total: 19500,
            currency: 'inr'
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'cs_test_a1b2c3d4',
            payment_status: 'paid',
            payment_intent: 'pi_test_999',
            amount_total: 19500,
            currency: 'inr',
            metadata: { rideId: 'ride-123' }
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'cs_test_unpaid',
            payment_status: 'unpaid',
            metadata: { rideId: 'ride-123' }
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      );
    vi.stubGlobal('fetch', fetchMock);

    const app = Fastify({ logger: false });
    registerStripeDemoRoutes(app, {
      getCredentials: () => ({
        publishableKey: 'pk_test_demo123',
        secretKey: 'sk_test_demo123'
      })
    });

    const create = await app.inject({
      method: 'POST',
      url: '/api/v1/demo/payments/stripe/checkout-session',
      headers: { 'idempotency-key': 'stripe-sess-001' },
      payload: {
        rideId: 'ride-123',
        amountInr: 195,
        routeSummary: 'Mindspace -> HITEC',
        successUrl: 'https://herway-demo.vercel.app/trip-live?rideId=ride-123&stripe_session_id={CHECKOUT_SESSION_ID}',
        cancelUrl: 'https://herway-demo.vercel.app/trip-live?rideId=ride-123'
      }
    });
    expect(create.statusCode).toBe(201);
    expect(create.json()).toMatchObject({
      testMode: true,
      sessionId: 'cs_test_a1b2c3d4',
      checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_a1b2c3d4',
      amountPaise: 19500
    });

    // Idempotent replay does not hit Stripe again
    const replay = await app.inject({
      method: 'POST',
      url: '/api/v1/demo/payments/stripe/checkout-session',
      headers: { 'idempotency-key': 'stripe-sess-001' },
      payload: {
        rideId: 'ride-123',
        amountInr: 195,
        routeSummary: 'Mindspace -> HITEC',
        successUrl: 'https://herway-demo.vercel.app/trip-live?rideId=ride-123&stripe_session_id={CHECKOUT_SESSION_ID}',
        cancelUrl: 'https://herway-demo.vercel.app/trip-live?rideId=ride-123'
      }
    });
    expect(replay.statusCode).toBe(201);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const verifyPaid = await app.inject({
      method: 'POST',
      url: '/api/v1/demo/payments/stripe/verify',
      headers: { 'idempotency-key': 'stripe-verify-001' },
      payload: { rideId: 'ride-123', sessionId: 'cs_test_a1b2c3d4' }
    });
    expect(verifyPaid.statusCode).toBe(200);
    expect(verifyPaid.json()).toEqual({
      verified: true,
      testMode: true,
      rideId: 'ride-123',
      sessionId: 'cs_test_a1b2c3d4',
      paymentIntentId: 'pi_test_999',
      amountTotalPaise: 19500,
      currency: 'INR'
    });

    const verifyUnpaid = await app.inject({
      method: 'POST',
      url: '/api/v1/demo/payments/stripe/verify',
      headers: { 'idempotency-key': 'stripe-verify-002' },
      payload: { rideId: 'ride-123', sessionId: 'cs_test_unpaid' }
    });
    expect(verifyUnpaid.statusCode).toBe(400);
    expect(verifyUnpaid.json()).toMatchObject({ error: { code: 'STRIPE_PAYMENT_UNPAID' } });
    await app.close();
  });

  it('rejects unsafe redirect URLs in checkout-session input', async () => {
    const app = Fastify({ logger: false });
    registerStripeDemoRoutes(app, {
      getCredentials: () => ({ secretKey: 'sk_test_demo123' })
    });

    const bad = await app.inject({
      method: 'POST',
      url: '/api/v1/demo/payments/stripe/checkout-session',
      headers: { 'idempotency-key': 'stripe-bad-url-01' },
      payload: {
        rideId: 'ride-123',
        amountInr: 180,
        successUrl: 'javascript:alert(1)',
        cancelUrl: 'https://herway-demo.vercel.app/trip-live'
      }
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
    await app.close();
  });
});
