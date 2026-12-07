import { Platform } from 'react-native';
import { getApiUrl } from '../config/apiUrl';

export interface RazorpaySuccessPayload {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayCheckoutInstance {
  open(): void;
  on?(event: string, handler: (response: { error?: { description?: string } }) => void): void;
}

interface RazorpayWindow extends Window {
  Razorpay?: new (options: Record<string, unknown>) => RazorpayCheckoutInstance;
}

export type RazorpayLaunchOutcome =
  | { status: 'verified'; paymentId: string; orderId: string }
  | { status: 'dismissed' }
  | { status: 'fallback_sandbox' };

let scriptPromise: Promise<boolean> | null = null;

function createIdempotencyKey(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

async function loadRazorpayCheckoutScript(): Promise<boolean> {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }
  const win = window as RazorpayWindow;
  if (typeof win.Razorpay === 'function') return true;
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(typeof win.Razorpay === 'function'), {
        once: true
      });
      existing.addEventListener('error', () => resolve(false), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(typeof win.Razorpay === 'function');
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  }).then((ok) => {
    if (!ok) scriptPromise = null;
    return ok;
  });

  return scriptPromise;
}

export async function runRazorpayTestCheckout(params: {
  rideId: string;
  amountInr: number;
  riderName: string;
  routeSummary: string;
}): Promise<RazorpayLaunchOutcome> {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    return { status: 'fallback_sandbox' };
  }

  const orderResponse = await fetch(`${getApiUrl()}/api/v1/demo/payments/razorpay/order`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': createIdempotencyKey('rzp-ord')
    },
    body: JSON.stringify({
      rideId: params.rideId,
      amountInr: params.amountInr
    })
  });

  if (orderResponse.status === 503 || orderResponse.status === 404) {
    return { status: 'fallback_sandbox' };
  }

  const orderBody = (await orderResponse.json().catch(() => null)) as {
    keyId?: string;
    orderId?: string;
    amountPaise?: number;
    currency?: string;
    error?: { message?: string };
  } | null;

  if (!orderResponse.ok || !orderBody?.keyId || !orderBody.orderId || !orderBody.amountPaise) {
    throw new Error(orderBody?.error?.message ?? 'Could not initialize Razorpay Test order.');
  }

  const loaded = await loadRazorpayCheckoutScript();
  const win = window as RazorpayWindow;
  if (!loaded || typeof win.Razorpay !== 'function') {
    return { status: 'fallback_sandbox' };
  }

  const paymentPayload = await new Promise<RazorpaySuccessPayload | null>((resolve, reject) => {
    const RazorpayCtor = win.Razorpay!;
    let settled = false;
    const rzp = new RazorpayCtor({
      key: orderBody.keyId,
      amount: orderBody.amountPaise,
      currency: orderBody.currency ?? 'INR',
      name: 'HerWay Women Mobility (Test)',
      description: `Demo Ride · ${params.routeSummary}`.slice(0, 120),
      order_id: orderBody.orderId,
      prefill: {
        name: params.riderName || 'HerWay Rider'
      },
      notes: {
        rideId: params.rideId,
        mode: 'demo_test'
      },
      theme: {
        color: '#C8A96B'
      },
      handler: (resp: RazorpaySuccessPayload) => {
        if (settled) return;
        settled = true;
        resolve(resp);
      },
      modal: {
        ondismiss: () => {
          if (settled) return;
          settled = true;
          resolve(null);
        }
      }
    });

    if (typeof rzp.on === 'function') {
      rzp.on('payment.failed', (failure) => {
        if (settled) return;
        settled = true;
        reject(new Error(failure?.error?.description ?? 'Razorpay Test payment failed.'));
      });
    }

    rzp.open();
  });

  if (!paymentPayload) {
    return { status: 'dismissed' };
  }

  const verifyResponse = await fetch(`${getApiUrl()}/api/v1/demo/payments/razorpay/verify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': createIdempotencyKey('rzp-ver')
    },
    body: JSON.stringify({
      rideId: params.rideId,
      razorpayOrderId: paymentPayload.razorpay_order_id,
      razorpayPaymentId: paymentPayload.razorpay_payment_id,
      razorpaySignature: paymentPayload.razorpay_signature
    })
  });

  const verifyBody = (await verifyResponse.json().catch(() => null)) as {
    verified?: boolean;
    paymentId?: string;
    orderId?: string;
    error?: { message?: string };
  } | null;

  if (!verifyResponse.ok || !verifyBody?.verified || !verifyBody.paymentId || !verifyBody.orderId) {
    throw new Error(verifyBody?.error?.message ?? 'Payment verification failed.');
  }

  return {
    status: 'verified',
    paymentId: verifyBody.paymentId,
    orderId: verifyBody.orderId
  };
}
