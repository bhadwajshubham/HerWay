import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';

const RAZORPAY_ORDERS_URL = 'https://api.razorpay.com/v1/orders';

const CreateOrderBodySchema = z
  .object({
    rideId: z.string().trim().min(1).max(128),
    amountInr: z.number().min(1).max(50_000)
  })
  .strict();

const VerifyPaymentBodySchema = z
  .object({
    rideId: z.string().trim().min(1).max(128),
    razorpayOrderId: z.string().trim().min(6).max(80),
    razorpayPaymentId: z.string().trim().min(6).max(80),
    razorpaySignature: z
      .string()
      .trim()
      .regex(/^[a-fA-F0-9]{64}$/, 'Invalid Razorpay signature format')
  })
  .strict();

const UpiSandboxIntentBodySchema = z
  .object({
    rideId: z.string().trim().min(1).max(128),
    amountInr: z.number().min(1).max(50_000),
    app: z.enum(['GPAY', 'PHONEPE', 'PAYTM', 'BHIM', 'CARD']).default('GPAY'),
    vpa: z
      .string()
      .trim()
      .regex(/^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9]{2,32}$/, 'Enter a valid UPI ID (e.g. name@okicici)')
      .optional()
  })
  .strict();

const UpiSandboxConfirmBodySchema = z
  .object({
    rideId: z.string().trim().min(1).max(128),
    orderId: z.string().trim().min(6).max(80),
    app: z.enum(['GPAY', 'PHONEPE', 'PAYTM', 'BHIM', 'CARD']).default('GPAY')
  })
  .strict();

const RazorpayOrderResponseSchema = z.object({
  id: z.string().min(1),
  amount: z.number().int().positive(),
  currency: z.string().min(1),
  receipt: z.string().optional(),
  status: z.string().optional()
});

export interface RazorpayCredentials {
  keyId: string;
  keySecret: string;
}

const idempotentResponses = new Map<
  string,
  { statusCode: number; body: unknown; requestHash: string }
>();

function readTestCredentials(
  override?: () => RazorpayCredentials | null
): RazorpayCredentials | null {
  if (override) return override();
  const keyId = config.RAZORPAY_KEY_ID?.trim() ?? '';
  const keySecret = config.RAZORPAY_KEY_SECRET?.trim() ?? '';
  if (!keyId || !keySecret || !keyId.startsWith('rzp_test_')) {
    return null;
  }
  return { keyId, keySecret };
}

function requireIdempotencyKey(request: FastifyRequest, reply: FastifyReply): string | null {
  const raw = request.headers['idempotency-key'];
  const key = typeof raw === 'string' ? raw.trim().slice(0, 128) : '';
  if (key.length < 8) {
    reply.status(400).send({
      error: {
        code: 'IDEMPOTENCY_KEY_REQUIRED',
        message: 'Idempotency-Key header is required',
        requestId: request.id
      }
    });
    return null;
  }
  return key;
}

function hashPayload(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export function verifyRazorpaySignatureHex(
  orderId: string,
  paymentId: string,
  signature: string,
  keySecret: string
): boolean {
  const expected = createHmac('sha256', keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signature.toLowerCase(), 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function registerRazorpayDemoRoutes(
  app: FastifyInstance,
  options?: { getCredentials?: () => RazorpayCredentials | null }
): void {
  app.get('/api/v1/demo/payments/razorpay/status', async () => {
    const creds = readTestCredentials(options?.getCredentials);
    if (!creds) {
      return {
        enabled: false,
        mode: 'test' as const
      };
    }
    return {
      enabled: true,
      mode: 'test' as const,
      keyId: creds.keyId
    };
  });

  app.post('/api/v1/demo/payments/razorpay/order', async (request, reply) => {
    const idempotencyKey = requireIdempotencyKey(request, reply);
    if (!idempotencyKey) return reply;

    const creds = readTestCredentials(options?.getCredentials);
    if (!creds) {
      return reply.status(503).send({
        error: {
          code: 'RAZORPAY_TEST_NOT_CONFIGURED',
          message: 'Razorpay Test Mode keys (rzp_test_...) are not configured on the server yet.',
          requestId: request.id
        }
      });
    }

    const parsed = CreateOrderBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Invalid Razorpay order payload',
          requestId: request.id
        }
      });
    }

    const cacheKey = `rzp-order|${idempotencyKey}`;
    const payloadHash = hashPayload(parsed.data);
    const cached = idempotentResponses.get(cacheKey);
    if (cached) {
      if (cached.requestHash !== payloadHash) {
        return reply.status(409).send({
          error: {
            code: 'IDEMPOTENCY_CONFLICT',
            message: 'Idempotency-Key reused with different order parameters',
            requestId: request.id
          }
        });
      }
      return reply.status(cached.statusCode).send(cached.body);
    }

    const amountPaise = Math.max(100, Math.round(parsed.data.amountInr * 100));
    const receipt = `hw_${parsed.data.rideId.replace(/[^a-zA-Z0-9_-]/g, '').slice(-24)}_${Date.now().toString(36)}`.slice(
      0,
      40
    );
    const basicAuth = Buffer.from(`${creds.keyId}:${creds.keySecret}`).toString('base64');

    let upstreamRes: Response;
    try {
      upstreamRes = await fetch(RAZORPAY_ORDERS_URL, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: 'INR',
          receipt,
          notes: {
            rideId: parsed.data.rideId,
            herwayMode: 'demo_test'
          }
        }),
        signal: AbortSignal.timeout(10_000)
      });
    } catch {
      return reply.status(502).send({
        error: {
          code: 'RAZORPAY_UPSTREAM_ERROR',
          message: 'Unable to reach Razorpay Test API. Please retry.',
          requestId: request.id
        }
      });
    }

    const rawJson: unknown = await upstreamRes.json().catch(() => null);
    if (!upstreamRes.ok) {
      request.log.warn(
        { status: upstreamRes.status, requestId: request.id },
        'Razorpay Test order creation rejected by upstream'
      );
      return reply.status(502).send({
        error: {
          code: 'RAZORPAY_ORDER_REJECTED',
          message: 'Razorpay Test API rejected the order request. Check test keys.',
          requestId: request.id
        }
      });
    }

    const order = RazorpayOrderResponseSchema.safeParse(rawJson);
    if (!order.success) {
      return reply.status(502).send({
        error: {
          code: 'RAZORPAY_INVALID_RESPONSE',
          message: 'Unexpected response from Razorpay Test API',
          requestId: request.id
        }
      });
    }

    const responseBody = {
      testMode: true as const,
      keyId: creds.keyId,
      orderId: order.data.id,
      amountPaise: order.data.amount,
      currency: order.data.currency,
      receipt: order.data.receipt ?? receipt
    };
    idempotentResponses.set(cacheKey, {
      statusCode: 201,
      body: responseBody,
      requestHash: payloadHash
    });
    return reply.status(201).send(responseBody);
  });

  app.post('/api/v1/demo/payments/razorpay/verify', async (request, reply) => {
    const idempotencyKey = requireIdempotencyKey(request, reply);
    if (!idempotencyKey) return reply;

    const creds = readTestCredentials(options?.getCredentials);
    if (!creds) {
      return reply.status(503).send({
        error: {
          code: 'RAZORPAY_TEST_NOT_CONFIGURED',
          message: 'Razorpay Test Mode keys (rzp_test_...) are not configured on the server yet.',
          requestId: request.id
        }
      });
    }

    const parsed = VerifyPaymentBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Invalid verification payload',
          requestId: request.id
        }
      });
    }

    const cacheKey = `rzp-verify|${idempotencyKey}`;
    const payloadHash = hashPayload(parsed.data);
    const cached = idempotentResponses.get(cacheKey);
    if (cached) {
      if (cached.requestHash !== payloadHash) {
        return reply.status(409).send({
          error: {
            code: 'IDEMPOTENCY_CONFLICT',
            message: 'Idempotency-Key reused with different verification payload',
            requestId: request.id
          }
        });
      }
      return reply.status(cached.statusCode).send(cached.body);
    }

    const valid = verifyRazorpaySignatureHex(
      parsed.data.razorpayOrderId,
      parsed.data.razorpayPaymentId,
      parsed.data.razorpaySignature,
      creds.keySecret
    );

    if (!valid) {
      return reply.status(400).send({
        error: {
          code: 'INVALID_PAYMENT_SIGNATURE',
          message: 'Razorpay Test payment signature verification failed.',
          requestId: request.id
        }
      });
    }

    const responseBody = {
      verified: true as const,
      testMode: true as const,
      rideId: parsed.data.rideId,
      orderId: parsed.data.razorpayOrderId,
      paymentId: parsed.data.razorpayPaymentId
    };
    idempotentResponses.set(cacheKey, {
      statusCode: 200,
      body: responseBody,
      requestHash: payloadHash
    });
    return reply.status(200).send(responseBody);
  });

  app.post('/api/v1/demo/payments/upi-sandbox/intent', async (request, reply) => {
    const idempotencyKey = requireIdempotencyKey(request, reply);
    if (!idempotencyKey) return reply;

    const parsed = UpiSandboxIntentBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Invalid UPI sandbox payload',
          requestId: request.id
        }
      });
    }

    const cacheKey = `upi-intent|${idempotencyKey}`;
    const payloadHash = hashPayload(parsed.data);
    const cached = idempotentResponses.get(cacheKey);
    if (cached) {
      if (cached.requestHash !== payloadHash) {
        return reply.status(409).send({
          error: {
            code: 'IDEMPOTENCY_CONFLICT',
            message: 'Idempotency-Key reused with different UPI parameters',
            requestId: request.id
          }
        });
      }
      return reply.status(cached.statusCode).send(cached.body);
    }

    const amountPaise = Math.max(100, Math.round(parsed.data.amountInr * 100));
    const orderId = `order_upi_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const defaultVpaMap = {
      GPAY: 'rider.demo@okicici',
      PHONEPE: 'rider.demo@ybl',
      PAYTM: 'rider.demo@paytm',
      BHIM: 'rider.demo@upi',
      CARD: 'visa-4242@demo'
    } as const;

    const responseBody = {
      testMode: true as const,
      orderId,
      amountPaise,
      currency: 'INR',
      app: parsed.data.app,
      payerVpa: parsed.data.vpa ?? defaultVpaMap[parsed.data.app],
      merchantVpa: 'herway.demo@okicici'
    };
    idempotentResponses.set(cacheKey, {
      statusCode: 201,
      body: responseBody,
      requestHash: payloadHash
    });
    return reply.status(201).send(responseBody);
  });

  app.post('/api/v1/demo/payments/upi-sandbox/confirm', async (request, reply) => {
    const idempotencyKey = requireIdempotencyKey(request, reply);
    if (!idempotencyKey) return reply;

    const parsed = UpiSandboxConfirmBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Invalid UPI confirm payload',
          requestId: request.id
        }
      });
    }

    const cacheKey = `upi-confirm|${idempotencyKey}`;
    const payloadHash = hashPayload(parsed.data);
    const cached = idempotentResponses.get(cacheKey);
    if (cached) {
      if (cached.requestHash !== payloadHash) {
        return reply.status(409).send({
          error: {
            code: 'IDEMPOTENCY_CONFLICT',
            message: 'Idempotency-Key reused with different UPI confirmation payload',
            requestId: request.id
          }
        });
      }
      return reply.status(cached.statusCode).send(cached.body);
    }

    const suffix = Date.now().toString().slice(-8);
    const paymentId = `pay_upi_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const utr = `4${suffix}${Math.floor(100 + Math.random() * 899)}`;

    const responseBody = {
      verified: true as const,
      testMode: true as const,
      rideId: parsed.data.rideId,
      orderId: parsed.data.orderId,
      paymentId,
      utr,
      app: parsed.data.app
    };
    idempotentResponses.set(cacheKey, {
      statusCode: 200,
      body: responseBody,
      requestHash: payloadHash
    });
    return reply.status(200).send(responseBody);
  });
}
