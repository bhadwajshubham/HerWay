import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({
  Platform: { OS: 'web' }
}));

vi.mock('../config/apiUrl', () => ({
  getApiUrl: () => 'http://127.0.0.1:3000'
}));

import { runRazorpayTestCheckout, runUpiSandboxFetchSettlement } from './razorpayDemo';

describe('runRazorpayTestCheckout', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('falls back cleanly to local sandbox when server test keys are not configured (503)', async () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: { code: 'RAZORPAY_TEST_NOT_CONFIGURED' } }), {
          status: 503
        })
      )
    );

    const outcome = await runRazorpayTestCheckout({
      rideId: 'ride-123',
      amountInr: 180,
      riderName: 'Asha',
      routeSummary: 'Mindspace → HITEC City'
    });
    expect(outcome).toEqual({ status: 'fallback_sandbox' });
  });

  it('opens Razorpay Checkout popup with order_id and verifies signature on handler callback', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            testMode: true,
            keyId: 'rzp_test_demo123',
            orderId: 'order_Demo01',
            amountPaise: 19500,
            currency: 'INR'
          }),
          { status: 201 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            verified: true,
            testMode: true,
            rideId: 'ride-123',
            orderId: 'order_Demo01',
            paymentId: 'pay_Demo01'
          }),
          { status: 200 }
        )
      );
    vi.stubGlobal('fetch', fetchMock);

    const openMock = vi.fn();
    let capturedOpts: Record<string, unknown> = {};
    vi.stubGlobal('window', {
      Razorpay: function MockRazorpay(opts: Record<string, unknown>) {
        capturedOpts = opts;
        return {
          open: () => {
            openMock();
            const handler = opts.handler as (res: Record<string, string>) => void;
            handler({
              razorpay_order_id: 'order_Demo01',
              razorpay_payment_id: 'pay_Demo01',
              razorpay_signature: 'a'.repeat(64)
            });
          }
        };
      }
    });

    const outcome = await runRazorpayTestCheckout({
      rideId: 'ride-123',
      amountInr: 195,
      riderName: 'Asha',
      routeSummary: 'Mindspace → HITEC City'
    });
    expect(openMock).toHaveBeenCalledTimes(1);
    expect(capturedOpts.order_id).toBe('order_Demo01');
    expect(capturedOpts.key).toBe('rzp_test_demo123');
    expect(outcome).toEqual({
      status: 'verified',
      paymentId: 'pay_Demo01',
      orderId: 'order_Demo01'
    });
  });

  it('fetches UPI sandbox order, progresses collect stages, and returns UTR', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            testMode: true,
            orderId: 'order_upi_test1',
            payerVpa: 'asha@okicici'
          }),
          { status: 201 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            verified: true,
            paymentId: 'pay_upi_test1',
            utr: '412345678901'
          }),
          { status: 200 }
        )
      );
    vi.stubGlobal('fetch', fetchMock);

    const stages: string[] = [];
    const result = await runUpiSandboxFetchSettlement({
      rideId: 'ride-777',
      amountInr: 180,
      app: 'GPAY',
      vpa: 'asha@okicici',
      onStageChange: (label) => stages.push(label)
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(stages.length).toBeGreaterThanOrEqual(3);
    expect(result).toEqual({
      orderId: 'order_upi_test1',
      paymentId: 'pay_upi_test1',
      utr: '412345678901',
      payerVpa: 'asha@okicici'
    });
  });
});
