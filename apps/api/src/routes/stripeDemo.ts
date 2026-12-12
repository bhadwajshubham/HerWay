import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';

const STRIPE_SESSIONS_URL = 'https://api.stripe.com/v1/checkout/sessions';

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const CreateStripeSessionBodySchema = z
  .object({
    rideId: z.string().trim().min(1).max(128),
    amountInr: z.number().min(50).max(50_000),
    routeSummary: z.string().trim().min(1).max(140).default('HerWay Demo Ride'),
    successUrl: z.string().trim().refine(isSafeHttpUrl, 'Invalid successUrl'),
    cancelUrl: z.string().trim().refine(isSafeHttpUrl, 'Invalid cancelUrl')
  })
  .strict();

const VerifyStripeSessionBodySchema = z
  .object({
    rideId: z.string().trim().min(1).max(128),
    sessionId: z.string().trim().min(8).max(160)
  })
  .strict();

const StripeSessionResponseSchema = z.object({
  id: z.string().min(1),
  url: z.string().url().nullable().optional(),
  payment_status: z.string().optional(),
  payment_intent: z.union([z.string(), z.object({ id: z.string() })]).nullable().optional(),
  amount_total: z.number().int().nonnegative().nullable().optional(),
  currency: z.string().nullable().optional(),
  client_reference_id: z.string().nullable().optional(),
  metadata: z.record(z.string(), z.string()).nullable().optional()
});

export interface StripeCredentials {
  publishableKey?: string;
  secretKey: string;
}

const idempotentResponses = new Map<
  string,
  { statusCode: number; body: unknown; requestHash: string }
>();

function readTestCredentials(
  override?: () => StripeCredentials | null
): StripeCredentials | null {
  if (override) return override();
  const secretKey = config.STRIPE_SECRET_KEY?.trim() ?? '';
  const publishableKey = config.STRIPE_PUBLISHABLE_KEY?.trim() || undefined;
  if (!secretKey || !secretKey.startsWith('sk_test_')) {
    return null;
  }
  if (publishableKey && !publishableKey.startsWith('pk_test_')) {
    return null;
  }
  return { publishableKey, secretKey };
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

export function registerStripeDemoRoutes(
  app: FastifyInstance,
  options?: { getCredentials?: () => StripeCredentials | null }
): void {
  app.get('/api/v1/demo/payments/stripe/status', async () => {
    const creds = readTestCredentials(options?.getCredentials);
    if (!creds) {
      return { enabled: false, mode: 'test' as const };
    }
    return {
      enabled: true,
      mode: 'test' as const,
      ...(creds.publishableKey ? { publishableKey: creds.publishableKey } : {})
    };
  });

  app.post('/api/v1/demo/payments/stripe/checkout-session', async (request, reply) => {
    const idempotencyKey = requireIdempotencyKey(request, reply);
    if (!idempotencyKey) return reply;

    const creds = readTestCredentials(options?.getCredentials);
    if (!creds) {
      return reply.status(503).send({
        error: {
          code: 'STRIPE_TEST_NOT_CONFIGURED',
          message: 'Stripe Test Mode secret key (sk_test_...) is not configured yet.',
          requestId: request.id
        }
      });
    }

    const parsed = CreateStripeSessionBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Invalid Stripe checkout session request',
          requestId: request.id
        }
      });
    }

    const cacheKey = `stripe-create|${idempotencyKey}`;
    const payloadHash = hashPayload(parsed.data);
    const cached = idempotentResponses.get(cacheKey);
    if (cached) {
      if (cached.requestHash !== payloadHash) {
        return reply.status(409).send({
          error: {
            code: 'IDEMPOTENCY_CONFLICT',
            message: 'Idempotency-Key reused with different Stripe checkout payload',
            requestId: request.id
          }
        });
      }
      return reply.status(cached.statusCode).send(cached.body);
    }

    const amountPaise = Math.round(parsed.data.amountInr * 100);
    const form = new URLSearchParams({
      mode: 'payment',
      success_url: parsed.data.successUrl,
      cancel_url: parsed.data.cancelUrl,
      client_reference_id: parsed.data.rideId,
      'line_items[0][price_data][currency]': 'inr',
      'line_items[0][price_data][unit_amount]': String(amountPaise),
      'line_items[0][price_data][product_data][name]': `HerWay Demo Ride · ${parsed.data.routeSummary}`.slice(
        0,
        120
      ),
      'line_items[0][quantity]': '1',
      'metadata[rideId]': parsed.data.rideId,
      'metadata[herwayMode]': 'demo_test'
    });

    let upstreamRes: Response;
    try {
      upstreamRes = await fetch(STRIPE_SESSIONS_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${creds.secretKey}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          'Idempotency-Key': idempotencyKey
        },
        body: form.toString(),
        signal: AbortSignal.timeout(10_000)
      });
    } catch {
      return reply.status(502).send({
        error: {
          code: 'STRIPE_UPSTREAM_ERROR',
          message: 'Unable to reach Stripe Test API. Please retry.',
          requestId: request.id
        }
      });
    }

    const rawJson: unknown = await upstreamRes.json().catch(() => null);
    if (!upstreamRes.ok) {
      request.log.warn(
        { status: upstreamRes.status, requestId: request.id },
        'Stripe Test checkout session creation rejected'
      );
      return reply.status(502).send({
        error: {
          code: 'STRIPE_SESSION_REJECTED',
          message: 'Stripe Test API rejected the session request. Check sk_test_ key.',
          requestId: request.id
        }
      });
    }

    const session = StripeSessionResponseSchema.safeParse(rawJson);
    if (!session.success || !session.data.url) {
      return reply.status(502).send({
        error: {
          code: 'STRIPE_INVALID_RESPONSE',
          message: 'Stripe Test API did not return a valid checkout URL',
          requestId: request.id
        }
      });
    }

    const responseBody = {
      testMode: true as const,
      sessionId: session.data.id,
      checkoutUrl: session.data.url,
      amountPaise,
      currency: 'INR'
    };
    idempotentResponses.set(cacheKey, {
      statusCode: 201,
      body: responseBody,
      requestHash: payloadHash
    });
    return reply.status(201).send(responseBody);
  });

  app.post('/api/v1/demo/payments/stripe/verify', async (request, reply) => {
    const idempotencyKey = requireIdempotencyKey(request, reply);
    if (!idempotencyKey) return reply;

    const creds = readTestCredentials(options?.getCredentials);
    if (!creds) {
      return reply.status(503).send({
        error: {
          code: 'STRIPE_TEST_NOT_CONFIGURED',
          message: 'Stripe Test Mode secret key (sk_test_...) is not configured yet.',
          requestId: request.id
        }
      });
    }

    const parsed = VerifyStripeSessionBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? 'Invalid Stripe verification request',
          requestId: request.id
        }
      });
    }

    const cacheKey = `stripe-verify|${idempotencyKey}`;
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

    let upstreamRes: Response;
    try {
      upstreamRes = await fetch(
        `${STRIPE_SESSIONS_URL}/${encodeURIComponent(parsed.data.sessionId)}`,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${creds.secretKey}` },
          signal: AbortSignal.timeout(10_000)
        }
      );
    } catch {
      return reply.status(502).send({
        error: {
          code: 'STRIPE_UPSTREAM_ERROR',
          message: 'Unable to verify Stripe Test session right now.',
          requestId: request.id
        }
      });
    }

    const rawJson: unknown = await upstreamRes.json().catch(() => null);
    const session = StripeSessionResponseSchema.safeParse(rawJson);
    if (!upstreamRes.ok || !session.success) {
      return reply.status(502).send({
        error: {
          code: 'STRIPE_SESSION_FETCH_FAILED',
          message: 'Could not retrieve Stripe Test session.',
          requestId: request.id
        }
      });
    }

    const boundRideId = session.data.metadata?.rideId ?? session.data.client_reference_id;
    if (boundRideId && boundRideId !== parsed.data.rideId) {
      return reply.status(403).send({
        error: {
          code: 'RIDE_MISMATCH',
          message: 'Stripe session does not match this ride.',
          requestId: request.id
        }
      });
    }

    if (session.data.payment_status !== 'paid') {
      return reply.status(400).send({
        error: {
          code: 'STRIPE_PAYMENT_UNPAID',
          message: 'Stripe Test Checkout payment has not completed yet.',
          requestId: request.id
        }
      });
    }

    const paymentIntentId =
      typeof session.data.payment_intent === 'string'
        ? session.data.payment_intent
        : session.data.payment_intent?.id ?? session.data.id;

    const responseBody = {
      verified: true as const,
      testMode: true as const,
      rideId: parsed.data.rideId,
      sessionId: session.data.id,
      paymentIntentId,
      amountTotalPaise: session.data.amount_total ?? 0,
      currency: (session.data.currency ?? 'inr').toUpperCase()
    };
    idempotentResponses.set(cacheKey, {
      statusCode: 200,
      body: responseBody,
      requestHash: payloadHash
    });
    return reply.status(200).send(responseBody);
  });
}
