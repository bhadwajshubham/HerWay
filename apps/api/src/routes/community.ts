import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { z } from 'zod';
import {
  AvailableCirclesResponseSchema,
  MembershipRequestResponseSchema
} from '@herway/shared';
import {
  FirebaseAuthUnavailableError,
  createFirebaseTokenVerifier
} from '../auth/firebase.js';
import { firestore } from '../repositories/firestore.js';

export const CircleParamsSchema = z.object({
  circleId: z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/)
}).strict();

export const MembershipRequestBodySchema = z.object({}).strict();

const PUBLIC_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'yahoo.com',
  'icloud.com',
  'aol.com',
  'proton.me',
  'protonmail.com'
]);

export function isVerifiedOrganizationEmail(
  email: string,
  emailVerified: boolean,
  organizationDomain: string
): boolean {
  if (!emailVerified) return false;
  const normalized = email.trim().toLowerCase();
  const domain = organizationDomain.trim().toLowerCase();
  if (!domain || domain.startsWith('.') || domain.endsWith('.')) return false;
  if (PUBLIC_EMAIL_DOMAINS.has(domain) || domain.startsWith('mail.')) return false;
  const at = normalized.lastIndexOf('@');
  if (at <= 0 || at !== normalized.indexOf('@')) return false;
  return normalized.slice(at + 1) === domain;
}

interface CommunityIdentity {
  firebaseUid: string;
  email: string | null;
  emailVerified: boolean;
}

async function authenticate(request: FastifyRequest): Promise<CommunityIdentity> {
  const authorization = request.headers.authorization;
  if (!authorization?.startsWith('Bearer ')) {
    throw Object.assign(new Error('Authentication required'), {
      statusCode: 401,
      code: 'UNAUTHORIZED'
    });
  }

  let decoded: DecodedIdToken;
  try {
    decoded = await createFirebaseTokenVerifier().verifyIdToken(
      authorization.slice('Bearer '.length)
    );
  } catch (error) {
    if (error instanceof FirebaseAuthUnavailableError) {
      throw Object.assign(error, { statusCode: 503, code: 'AUTH_UNAVAILABLE' });
    }
    throw Object.assign(new Error('Invalid or expired Firebase token'), {
      statusCode: 401,
      code: 'UNAUTHORIZED'
    });
  }

  return {
    firebaseUid: decoded.uid,
    email: decoded.email ?? null,
    emailVerified: decoded.email_verified === true
  };
}

function requireIdempotency(request: FastifyRequest): string {
  const value = request.headers['idempotency-key'];
  if (typeof value !== 'string') return '';
  const key = value.trim();
  if (key.length < 8 || key.length > 128) return '';
  return key;
}

function idempotencyDocumentId(actorId: string, request: FastifyRequest, key: string): string {
  return createHash('sha256')
    .update(`${actorId}|${request.method}|${request.url}|${key}`)
    .digest('hex');
}

function validationError(request: FastifyRequest, message: string) {
  return {
    error: {
      code: 'VALIDATION_ERROR',
      message,
      requestId: request.id
    }
  };
}

export function registerCommunityRoutes(app: FastifyInstance): void {
  app.post(
    '/api/v1/circles/:circleId/membership-requests',
    async (request, reply) => {
      const identity = await authenticate(request);
      const key = requireIdempotency(request);
      if (!key) {
        return reply.status(400).send(validationError(request, 'Idempotency-Key header is required'));
      }
      const params = CircleParamsSchema.safeParse(request.params);
      const body = MembershipRequestBodySchema.safeParse(request.body ?? {});
      if (!params.success || !body.success) {
        return reply.status(400).send(validationError(request, 'Invalid membership request'));
      }

      const db = firestore();
      const circleReference = db.collection('circles').doc(params.data.circleId);
      const idempotencyReference = db
        .collection('idempotency')
        .doc(idempotencyDocumentId(identity.firebaseUid, request, key));
      const auditReference = db.collection('audit').doc();
      const now = new Date();

      const result = await db.runTransaction(async (transaction) => {
        const prior = await transaction.get(idempotencyReference);
        if (prior.exists) {
          const record = prior.data();
          if (record?.state === 'completed') {
            return {
              status: record.responseStatus as number,
              body: record.responseBody as unknown
            };
          }
          throw Object.assign(new Error('The idempotent operation is already in progress'), {
            statusCode: 409,
            code: 'IDEMPOTENCY_IN_PROGRESS'
          });
        }

        const circle = await transaction.get(circleReference);
        if (!circle.exists || circle.get('status') !== 'approved') {
          throw Object.assign(new Error('Circle not found'), {
            statusCode: 404,
            code: 'CIRCLE_NOT_FOUND'
          });
        }
        const domain = circle.get('organizationDomain');
        if (
          typeof domain !== 'string' ||
          !identity.email ||
          !isVerifiedOrganizationEmail(identity.email, identity.emailVerified, domain)
        ) {
          throw Object.assign(new Error('A verified organization email is required'), {
            statusCode: 403,
            code: 'CIRCLE_DOMAIN_NOT_VERIFIED'
          });
        }

        const membershipQuery = db
          .collection('circleMemberships')
          .where('circleId', '==', params.data.circleId)
          .where('firebaseUid', '==', identity.firebaseUid)
          .limit(1);
        const existing = await transaction.get(membershipQuery);
        const existingMembership = existing.docs[0];
        if (existingMembership && existingMembership.get('status') !== 'rejected') {
          throw Object.assign(new Error('Membership already requested'), {
            statusCode: 409,
            code: 'MEMBERSHIP_ALREADY_REQUESTED'
          });
        }

        const membershipReference = existingMembership?.ref ?? db.collection('circleMemberships').doc();
        const responseBody = MembershipRequestResponseSchema.parse({
          circleId: params.data.circleId,
          status: 'pending',
          message: 'Membership request submitted for operator review.'
        });

        if (existingMembership) {
          transaction.update(membershipReference, {
            status: 'pending',
            verificationSource: 'org_email',
            updatedAt: now
          });
        } else {
          transaction.create(membershipReference, {
            circleId: params.data.circleId,
            firebaseUid: identity.firebaseUid,
            role: 'member',
            verificationSource: 'org_email',
            status: 'pending',
            createdAt: now,
            updatedAt: now
          });
        }
        transaction.create(idempotencyReference, {
          actorId: identity.firebaseUid,
          method: request.method,
          path: request.url,
          key,
          state: 'completed',
          responseStatus: 202,
          responseBody,
          createdAt: now,
          completedAt: now
        });
        transaction.create(auditReference, {
          actorId: identity.firebaseUid,
          action: 'circle.membership_request',
          targetType: 'circle_membership',
          targetId: membershipReference.id,
          requestId: request.id,
          idempotencyKey: key,
          outcome: 'success',
          createdAt: now
        });
        return { status: 202, body: responseBody as unknown };
      });

      return reply.status(result.status).send(result.body);
    }
  );

  app.get('/api/v1/circles/:circleId/membership-status', async (request, reply) => {
    const identity = await authenticate(request);
    const params = CircleParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply.status(400).send(validationError(request, 'Invalid Circle ID'));
    }

    const snapshot = await firestore()
      .collection('circleMemberships')
      .where('circleId', '==', params.data.circleId)
      .where('firebaseUid', '==', identity.firebaseUid)
      .limit(1)
      .get();
    const membership = snapshot.docs[0];
    return {
      circleId: params.data.circleId,
      status: membership?.get('status') ?? 'not_requested'
    };
  });

  app.get('/api/v1/circles/available', async (request) => {
    const identity = await authenticate(request);
    const db = firestore();
    const circles = await db
      .collection('circles')
      .where('status', '==', 'approved')
      .limit(20)
      .get();

    const memberships = await db
      .collection('circleMemberships')
      .where('firebaseUid', '==', identity.firebaseUid)
      .limit(100)
      .get();
    const statusByCircle = new Map<string, string>();
    for (const membership of memberships.docs) {
      const circleId = String(membership.get('circleId'));
      const status = String(membership.get('status'));
      const current = statusByCircle.get(circleId);
      if (!current || status === 'approved' || status === 'pending') {
        statusByCircle.set(circleId, status);
      }
    }

    const available = circles.docs.flatMap((circle) => {
      const domain = circle.get('organizationDomain');
      if (
        typeof domain !== 'string' ||
        !identity.email ||
        !isVerifiedOrganizationEmail(identity.email, identity.emailVerified, domain)
      ) {
        return [];
      }
      return [{
        circleId: circle.id,
        name: String(circle.get('name') ?? ''),
        membershipStatus: statusByCircle.get(circle.id) ?? 'not_requested'
      }];
    });

    return AvailableCirclesResponseSchema.parse({ circles: available });
  });
}
