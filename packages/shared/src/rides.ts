import { z } from 'zod';
import { canTransitionRide, type RideState } from './ride-state.js';

export const GeoPointSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180)
});
export type GeoPoint = z.infer<typeof GeoPointSchema>;

export const FareTierSchema = z.enum(['calm', 'comfort', 'quick']);
export type FareTier = z.infer<typeof FareTierSchema>;

export const FareQuoteSchema = z.object({
  amount: z.number().nonnegative(),
  base: z.number().nonnegative(),
  perKm: z.number().nonnegative(),
  perMin: z.number().nonnegative(),
  distanceKm: z.number().nonnegative(),
  durationMin: z.number().nonnegative(),
  minimum: z.number().positive(),
  tier: FareTierSchema,
  source: z.enum(['osrm', 'estimate', 'minimum']),
  quotedAt: z.number().int().nonnegative()
});
export type FareQuote = z.infer<typeof FareQuoteSchema>;

export const RidePaymentMethodSchema = z.enum(['UPI', 'CASH']);
export type RidePaymentMethod = z.infer<typeof RidePaymentMethodSchema>;

export const RidePaymentStatusSchema = z.enum(['UNPAID', 'PENDING_CONFIRMATION', 'PAID']);
export type RidePaymentStatus = z.infer<typeof RidePaymentStatusSchema>;

export const CabinVibeSchema = z.enum(['quiet', 'cool', 'calm']);
export type CabinVibe = z.infer<typeof CabinVibeSchema>;

export const SAFE_STEP_GUARDIAN_BONUS_INR = 15;

export const RideRequestCreateSchema = z
  .object({
    pickup: z.string().trim().min(3).max(240),
    dropoff: z.string().trim().min(3).max(240),
    pickupPoint: GeoPointSchema,
    dropoffPoint: GeoPointSchema,
    rideCategory: z.enum(['standard', 'premium', 'accessible']).default('standard'),
    seats: z.number().int().min(1).max(4).default(1),
    womenOnly: z.literal(true).default(true),
    safeStepWait: z.boolean().optional(),
    privacyDrop: z.boolean().optional(),
    vibePreset: CabinVibeSchema.optional(),
    notifyFamily: z.boolean().optional(),
    note: z.string().trim().max(240).optional(),
    fareQuote: FareQuoteSchema.optional()
  })
  .strict()
  .refine((value) => value.pickup.toLowerCase() !== value.dropoff.toLowerCase(), {
    message: 'Pickup and dropoff must differ'
  });
export type RideRequestCreate = z.infer<typeof RideRequestCreateSchema>;

export const RideStatusSchema = z.enum([
  'SEARCHING',
  'DRIVER_ACCEPTED',
  'ARRIVED',
  'IN_TRANSIT',
  'COMPLETED',
  'CANCELLED'
]);
export type RideStatus = z.infer<typeof RideStatusSchema>;

export const CaptainSchema = z.object({
  uid: z.string().min(1).max(128),
  displayName: z.string().trim().min(1).max(80),
  photoURL: z.string().trim().max(500).optional(),
  vehicle: z.string().trim().min(1).max(80),
  plate: z.string().trim().min(3).max(16),
  rating: z.number().min(0).max(5),
  womenCaptain: z.literal(true)
});
export type Captain = z.infer<typeof CaptainSchema>;

export const CaptainApprovalClaimsSchema = z
  .object({
    captainApproved: z.literal(true),
    womenCaptain: z.literal(true)
  })
  .passthrough();

export const RideRequestSchema = z.object({
  rideId: z.string().min(1).max(128),
  riderUid: z.string().min(1).max(128),
  riderName: z.string().trim().min(1).max(80),
  riderPhotoURL: z.string().trim().max(500).optional(),
  pickup: z.string().trim().min(3).max(240),
  dropoff: z.string().trim().min(3).max(240),
  pickupPoint: GeoPointSchema,
  dropoffPoint: GeoPointSchema,
  rideCategory: z.enum(['standard', 'premium', 'accessible']),
  seats: z.number().int().min(1).max(4),
  womenOnly: z.literal(true),
  safeStepWait: z.boolean().optional(),
  privacyDrop: z.boolean().optional(),
  vibePreset: CabinVibeSchema.optional(),
  notifyFamily: z.boolean().optional(),
  note: z.string().trim().max(240).optional(),
  fareQuote: FareQuoteSchema.optional(),
  status: RideStatusSchema,
  captain: CaptainSchema.nullable(),
  startPinHash: z.string().max(128).optional(),
  paymentMethod: RidePaymentMethodSchema.optional(),
  paymentStatus: RidePaymentStatusSchema.optional(),
  paidAt: z.number().int().nonnegative().optional(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative()
});
export type RideRequest = z.infer<typeof RideRequestSchema>;

const RideStatusTransitions: Record<RideStatus, readonly RideStatus[]> = {
  SEARCHING: ['DRIVER_ACCEPTED', 'CANCELLED'],
  DRIVER_ACCEPTED: ['ARRIVED', 'CANCELLED'],
  ARRIVED: ['IN_TRANSIT', 'CANCELLED'],
  IN_TRANSIT: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: []
};

export function canTransitionRideStatus(from: RideStatus, to: RideStatus): boolean {
  return RideStatusTransitions[from]?.includes(to) ?? false;
}

export const RideTransitionRequestSchema = z
  .object({
    to: RideStatusSchema
  })
  .strict();
export type RideTransitionRequest = z.infer<typeof RideTransitionRequestSchema>;

export function nextRideStatus(current: RideStatus): RideStatus | null {
  switch (current) {
    case 'SEARCHING':
      return 'DRIVER_ACCEPTED';
    case 'DRIVER_ACCEPTED':
      return 'ARRIVED';
    case 'ARRIVED':
      return 'IN_TRANSIT';
    case 'IN_TRANSIT':
      return 'COMPLETED';
    default:
      return null;
  }
}

export function rideStateToStatus(state: RideState): RideStatus | null {
  switch (state) {
    case 'SEARCHING':
    case 'DRIVER_ACCEPTED':
    case 'ARRIVED':
    case 'IN_TRANSIT':
    case 'COMPLETED':
    case 'CANCELLED':
      return state;
    case 'IDLE':
    case 'MATCH_PROPOSED':
    case 'EXPIRED':
      return null;
    default:
      return null;
  }
}

export function canAdvanceRideState(from: RideState, to: RideState): boolean {
  return canTransitionRide(from, to);
}

export const RideChatMessageCreateSchema = z
  .object({
    body: z.string().trim().min(1).max(500)
  })
  .strict();
export type RideChatMessageCreate = z.infer<typeof RideChatMessageCreateSchema>;

export const RideChatMessageSchema = z.object({
  messageId: z.string().min(1).max(128),
  rideId: z.string().min(1).max(128),
  senderUid: z.string().min(1).max(128),
  senderName: z.string().trim().min(1).max(80),
  body: z.string().trim().min(1).max(500),
  createdAt: z.number().int().nonnegative()
});
export type RideChatMessage = z.infer<typeof RideChatMessageSchema>;

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
] as const;

function rotr(n: number, bits: number): number {
  return (n >>> bits) | (n << (32 - bits));
}

function encodeUtf8(str: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i += 1) {
    let code = str.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i += 1;
        bytes.push(
          0xf0 | (code >> 18),
          0x80 | ((code >> 12) & 0x3f),
          0x80 | ((code >> 6) & 0x3f),
          0x80 | (code & 0x3f)
        );
      }
    } else {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  return bytes;
}

/** Computes a deterministic SHA-256 hex digest for ride Start PIN verification across runtimes. */
export function hashRideStartPin(rideId: string, pin: string): string {
  const input = `${rideId.trim()}:${pin.trim()}`;
  const bytes = encodeUtf8(input);
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while ((bytes.length + 8) % 64 !== 0) {
    bytes.push(0);
  }
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  bytes.push((hi >>> 24) & 0xff, (hi >>> 16) & 0xff, (hi >>> 8) & 0xff, hi & 0xff);
  bytes.push((lo >>> 24) & 0xff, (lo >>> 16) & 0xff, (lo >>> 8) & 0xff, lo & 0xff);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Array<number>(64).fill(0);
  for (let offset = 0; offset < bytes.length; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      const idx = offset + i * 4;
      w[i] =
        ((bytes[idx] ?? 0) << 24) |
        ((bytes[idx + 1] ?? 0) << 16) |
        ((bytes[idx + 2] ?? 0) << 8) |
        (bytes[idx + 3] ?? 0);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15] ?? 0, 7) ^ rotr(w[i - 15] ?? 0, 18) ^ ((w[i - 15] ?? 0) >>> 3);
      const s1 = rotr(w[i - 2] ?? 0, 17) ^ rotr(w[i - 2] ?? 0, 19) ^ ((w[i - 2] ?? 0) >>> 10);
      w[i] = ((w[i - 16] ?? 0) + s0 + (w[i - 7] ?? 0) + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + (SHA256_K[i] ?? 0) + (w[i] ?? 0)) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((word) => word.toString(16).padStart(8, '0'))
    .join('');
}
