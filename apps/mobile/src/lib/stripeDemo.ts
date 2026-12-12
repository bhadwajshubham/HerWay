import { Platform } from 'react-native';
import { getApiUrl } from '../config/apiUrl';

export type StripeLaunchOutcome =
  | { status: 'redirect'; checkoutUrl: string; sessionId: string }
  | { status: 'fallback_sandbox' };

function createIdempotencyKey(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function startStripeTestCheckout(params: {
  rideId: string;
  amountInr: number;
  routeSummary: string;
}): Promise<StripeLaunchOutcome> {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.location?.origin) {
    return { status: 'fallback_sandbox' };
  }

  const origin = window.location.origin;
  const encodedRide = encodeURIComponent(params.rideId);
  const successUrl = `${origin}/trip-live?rideId=${encodedRide}&stripe_session_id={CHECKOUT_SESSION_ID}`;
  const cancelUrl = `${origin}/trip-live?rideId=${encodedRide}&stripe_cancelled=1`;

  let res: Response;
  try {
    res = await fetch(`${getApiUrl()}/api/v1/demo/payments/stripe/checkout-session`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': createIdempotencyKey('strp-chk')
      },
      body: JSON.stringify({
        rideId: params.rideId,
        amountInr: params.amountInr,
        routeSummary: params.routeSummary,
        successUrl,
        cancelUrl
      })
    });
  } catch {
    return { status: 'fallback_sandbox' };
  }

  if (res.status === 503 || res.status === 404) {
    return { status: 'fallback_sandbox' };
  }

  const body = (await res.json().catch(() => null)) as {
    checkoutUrl?: string;
    sessionId?: string;
    error?: { message?: string };
  } | null;

  if (!res.ok || !body?.checkoutUrl || !body.sessionId) {
    throw new Error(body?.error?.message ?? 'Could not create Stripe Test Checkout session.');
  }

  return {
    status: 'redirect',
    checkoutUrl: body.checkoutUrl,
    sessionId: body.sessionId
  };
}

export async function verifyStripeTestSession(params: {
  rideId: string;
  sessionId: string;
}): Promise<{ verified: true; paymentIntentId: string; sessionId: string }> {
  const res = await fetch(`${getApiUrl()}/api/v1/demo/payments/stripe/verify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': createIdempotencyKey('strp-ver')
    },
    body: JSON.stringify(params)
  });

  const body = (await res.json().catch(() => null)) as {
    verified?: boolean;
    paymentIntentId?: string;
    sessionId?: string;
    error?: { message?: string };
  } | null;

  if (!res.ok || !body?.verified || !body.paymentIntentId || !body.sessionId) {
    throw new Error(body?.error?.message ?? 'Could not verify Stripe Test payment.');
  }

  return {
    verified: true,
    paymentIntentId: body.paymentIntentId,
    sessionId: body.sessionId
  };
}
