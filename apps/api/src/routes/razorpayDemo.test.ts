import { createHmac } from 'node:crypto';
import Fastify from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerRazorpayDemoRoutes, verifyRazorpaySignatureHex } from './razorpayDemo.js';

describe('razorpay test-mode demo routes', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports disabled status and returns 503 when test keys are missing or non-test', async () => {
    const app = Fastify({ logger: false });
    registerRazorpayDemoRoutes(app, { getCredentials: () => null });

    const status = await app.inject({ method: 'GET', url: '/api/v1/demo/payments/razorpay/status' });
    expect(status.statusCode).toBe(200);
    expect(status.json()).toEqual({ enabled: false, mode: 'test' });

    const order = await app.inject({
      method: 'POST',
      url: '/api/v1/demo/payments/razorpay/order',
      headers: { 'idempotency-key': 'rzp-test-key-001' },
      payload: { rideId: 'ride-123', amountInr: 195 }
    });
    expect(order.statusCode).toBe(503);
    expect(order.json()).toMatchObject({ error: { code: 'RAZORPAY_TEST_NOT_CONFIGURED' } });
    await app.close();
  });

  it('creates an idempotent Razorpay test order and verifies HMAC signature safely', async () => {
    const keyId = 'rzp_test_1234567890abcd';
    const keySecret = 'rzp_test_secret_abcdef123456';
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'order_TestOrder001',
          amount: 19500,
          currency: 'INR',
          receipt: 'hw_ride123',
          status: 'created'
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const app = Fastify({ logger: false });
    registerRazorpayDemoRoutes(app, {
      getCredentials: () => ({ keyId, keySecret })
    });

    const status = await app.inject({ method: 'GET', url: '/api/v1/demo/payments/razorpay/status' });
    expect(status.statusCode).toBe(200);
    expect(status.json()).toEqual({ enabled: true, mode: 'test', keyId });

    const orderRes = await app.inject({
      method: 'POST',
      url: '/api/v1/demo/payments/razorpay/order',
      headers: { 'idempotency-key': 'rzp-order-idemp-01' },
      payload: { rideId: 'ride-123', amountInr: 195 }
    });
    expect(orderRes.statusCode).toBe(201);
    expect(orderRes.json()).toMatchObject({
      testMode: true,
      keyId,
      orderId: 'order_TestOrder001',
      amountPaise: 19500,
      currency: 'INR'
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Identical replay returns cached order without calling Razorpay again
    const replay = await app.inject({
      method: 'POST',
      url: '/api/v1/demo/payments/razorpay/order',
      headers: { 'idempotency-key': 'rzp-order-idemp-01' },
      payload: { rideId: 'ride-123', amountInr: 195 }
    });
    expect(replay.statusCode).toBe(201);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Mismatched replay payload with same idempotency key conflicts
    const conflict = await app.inject({
      method: 'POST',
      url: '/api/v1/demo/payments/razorpay/order',
      headers: { 'idempotency-key': 'rzp-order-idemp-01' },
      payload: { rideId: 'ride-123', amountInr: 250 }
    });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json()).toMatchObject({ error: { code: 'IDEMPOTENCY_CONFLICT' } });

    const paymentId = 'pay_TestPayment001';
    const validSignature = createHmac('sha256', keySecret)
      .update(`order_TestOrder001|${paymentId}`)
      .digest('hex');

    const verifyOk = await app.inject({
      method: 'POST',
      url: '/api/v1/demo/payments/razorpay/verify',
      headers: { 'idempotency-key': 'rzp-verify-idemp-01' },
      payload: {
        rideId: 'ride-123',
        razorpayOrderId: 'order_TestOrder001',
        razorpayPaymentId: paymentId,
        razorpaySignature: validSignature
      }
    });
    expect(verifyOk.statusCode).toBe(200);
    expect(verifyOk.json()).toEqual({
      verified: true,
      testMode: true,
      rideId: 'ride-123',
      orderId: 'order_TestOrder001',
      paymentId
    });

    const tamperedSignature = '0'.repeat(64);
    const verifyBad = await app.inject({
      method: 'POST',
      url: '/api/v1/demo/payments/razorpay/verify',
      headers: { 'idempotency-key': 'rzp-verify-idemp-02' },
      payload: {
        rideId: 'ride-123',
        razorpayOrderId: 'order_TestOrder001',
        razorpayPaymentId: paymentId,
        razorpaySignature: tamperedSignature
      }
    });
    expect(verifyBad.statusCode).toBe(400);
    expect(verifyBad.json()).toMatchObject({ error: { code: 'INVALID_PAYMENT_SIGNATURE' } });
    expect(verifyRazorpaySignatureHex('order_TestOrder001', paymentId, validSignature, keySecret)).toBe(true);
    await app.close();
  });

  it('handles upstream Razorpay failure gracefully with 502', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network timeout')));
    const app = Fastify({ logger: false });
    registerRazorpayDemoRoutes(app, {
      getCredentials: () => ({ keyId: 'rzp_test_abc', keySecret: 'secret_abc' })
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/demo/payments/razorpay/order',
      headers: { 'idempotency-key': 'rzp-upstream-fail-01' },
      payload: { rideId: 'ride-999', amountInr: 180 }
    });
    expect(res.statusCode).toBe(502);
    expect(res.json()).toMatchObject({ error: { code: 'RAZORPAY_UPSTREAM_ERROR' } });
    await app.close();
  });

  it('creates and confirms UPI sandbox intent with live backend fetch and UTR (no KYC required)', async () => {
    const app = Fastify({ logger: false });
    registerRazorpayDemoRoutes(app, { getCredentials: () => null });

    const badVpa = await app.inject({
      method: 'POST',
      url: '/api/v1/demo/payments/upi-sandbox/intent',
      headers: { 'idempotency-key': 'upi-bad-vpa-01' },
      payload: { rideId: 'ride-101', amountInr: 180, app: 'GPAY', vpa: 'not-a-vpa' }
    });
    expect(badVpa.statusCode).toBe(400);

    const intent = await app.inject({
      method: 'POST',
      url: '/api/v1/demo/payments/upi-sandbox/intent',
      headers: { 'idempotency-key': 'upi-intent-ok-01' },
      payload: { rideId: 'ride-101', amountInr: 195, app: 'PHONEPE', vpa: 'asha@ybl' }
    });
    expect(intent.statusCode).toBe(201);
    const intentJson = intent.json();
    expect(intentJson).toMatchObject({
      testMode: true,
      amountPaise: 19500,
      currency: 'INR',
      app: 'PHONEPE',
      payerVpa: 'asha@ybl',
      merchantVpa: 'herway.demo@okicici'
    });

    const confirm = await app.inject({
      method: 'POST',
      url: '/api/v1/demo/payments/upi-sandbox/confirm',
      headers: { 'idempotency-key': 'upi-confirm-ok-01' },
      payload: { rideId: 'ride-101', orderId: intentJson.orderId, app: 'PHONEPE' }
    });
    expect(confirm.statusCode).toBe(200);
    expect(confirm.json()).toMatchObject({
      verified: true,
      testMode: true,
      rideId: 'ride-101',
      orderId: intentJson.orderId,
      app: 'PHONEPE'
    });
    expect(String(confirm.json().utr)).toMatch(/^4\d{10,12}$/);
    await app.close();
  });
});
