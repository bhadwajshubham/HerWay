import {
  addDoc,
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  type Unsubscribe
} from 'firebase/firestore';
import {
  canTransitionRideStatus,
  FareQuoteSchema,
  hashRideStartPin,
  nextRideStatus,
  type Captain,
  type CabinVibe,
  type FareQuote,
  type RideChatMessage,
  type RidePaymentMethod,
  type RidePaymentStatus,
  type RideRequest,
  type RideRequestCreate,
  type RideStatus
} from '@herway/shared';
import { getFirestoreDb } from './client';
import { getActiveRidePin, setActiveRideId, setActiveRidePin } from './activeRide';

const RIDES = 'rideRequests';
const CHAT = 'messages';
const RIDER_SECRET = 'riderSecret';
const DEMO_RIDES_KEY = 'herway_demo_rides_v1';

const demoRideMap = new Map<string, RideWithPin>();
const demoChatMap = new Map<string, RideChatMessage[]>();
const demoListeners = new Set<() => void>();

export function isDemoRideId(rideId: string): boolean {
  return rideId.startsWith('demo-ride-');
}

function isPermissionDeniedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const record = err as { code?: unknown; message?: unknown };
  const code = typeof record.code === 'string' ? record.code.toLowerCase() : '';
  const msg = typeof record.message === 'string' ? record.message.toLowerCase() : '';
  return code.includes('permission-denied') || msg.includes('missing or insufficient permissions');
}

function loadDemoRidesFromStorage(): void {
  if (demoRideMap.size > 0 || typeof window === 'undefined' || !window.localStorage) return;
  try {
    const raw = window.localStorage.getItem(DEMO_RIDES_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return;
    for (const item of parsed) {
      if (item && typeof item === 'object' && typeof (item as RideWithPin).rideId === 'string') {
        demoRideMap.set((item as RideWithPin).rideId, item as RideWithPin);
      }
    }
  } catch {
    // Ignore storage read failures
  }
}

function persistDemoRides(): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(DEMO_RIDES_KEY, JSON.stringify([...demoRideMap.values()]));
    } catch {
      // Ignore storage write failures
    }
  }
  for (const listener of demoListeners) {
    listener();
  }
}

export interface RideActor {
  uid: string;
  displayName: string;
}

export interface CreateRideInput extends RideRequestCreate {
  riderName: string;
  riderPhotoURL?: string | null;
}

export type RideWithPin = RideRequest & {
  startPin: string;
};

function generateStartPin(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

function toMillis(value: unknown): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === 'number') return value;
  return 0;
}

function parseFareQuote(value: unknown): FareQuote | undefined {
  const parsed = FareQuoteSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

function parsePaymentMethod(value: unknown): RidePaymentMethod | undefined {
  return value === 'UPI' || value === 'CASH' ? value : undefined;
}

function parsePaymentStatus(value: unknown): RidePaymentStatus | undefined {
  return value === 'UNPAID' || value === 'PENDING_CONFIRMATION' || value === 'PAID'
    ? value
    : undefined;
}

function mapRide(id: string, data: Record<string, unknown>): RideWithPin {
  const rawPin = typeof data.startPin === 'string' ? data.startPin.trim() : '';
  return {
    rideId: id,
    riderUid: String(data.riderUid ?? ''),
    riderName: String(data.riderName ?? ''),
    riderPhotoURL: typeof data.riderPhotoURL === 'string' ? data.riderPhotoURL : undefined,
    pickup: String(data.pickup ?? ''),
    dropoff: String(data.dropoff ?? ''),
    pickupPoint: (data.pickupPoint as RideRequest['pickupPoint']) ?? { lat: 0, lng: 0 },
    dropoffPoint: (data.dropoffPoint as RideRequest['dropoffPoint']) ?? { lat: 0, lng: 0 },
    rideCategory: (data.rideCategory as RideRequest['rideCategory']) ?? 'standard',
    seats: Number(data.seats ?? 1),
    womenOnly: true,
    safeStepWait: typeof data.safeStepWait === 'boolean' ? data.safeStepWait : undefined,
    privacyDrop: typeof data.privacyDrop === 'boolean' ? data.privacyDrop : undefined,
    vibePreset:
      data.vibePreset === 'quiet' || data.vibePreset === 'cool' || data.vibePreset === 'calm'
        ? (data.vibePreset as CabinVibe)
        : undefined,
    notifyFamily: typeof data.notifyFamily === 'boolean' ? data.notifyFamily : undefined,
    note: typeof data.note === 'string' ? data.note : undefined,
    status: (data.status as RideStatus) ?? 'SEARCHING',
    captain: (data.captain as Captain | null) ?? null,
    fareQuote: parseFareQuote(data.fareQuote),
    startPinHash: typeof data.startPinHash === 'string' ? data.startPinHash : undefined,
    paymentMethod: parsePaymentMethod(data.paymentMethod),
    paymentStatus: parsePaymentStatus(data.paymentStatus),
    paidAt: typeof data.paidAt === 'number' ? data.paidAt : undefined,
    startPin: /^[0-9]{4}$/.test(rawPin) ? rawPin : '',
    createdAt: toMillis(data.createdAt),
    updatedAt: toMillis(data.updatedAt)
  };
}

export async function createRide(
  actor: RideActor,
  input: CreateRideInput
): Promise<string> {
  const db = getFirestoreDb();
  const ref = doc(collection(db, RIDES));
  const secretRef = doc(db, RIDES, ref.id, RIDER_SECRET, 'pin');
  const startPin = generateStartPin();
  const startPinHash = hashRideStartPin(ref.id, startPin);

  try {
    await setDoc(ref, {
      riderUid: actor.uid,
      riderName: input.riderName,
      riderPhotoURL: input.riderPhotoURL ?? null,
      pickup: input.pickup,
      dropoff: input.dropoff,
      pickupPoint: input.pickupPoint,
      dropoffPoint: input.dropoffPoint,
      rideCategory: input.rideCategory,
      seats: input.seats,
      womenOnly: true,
      safeStepWait: Boolean(input.safeStepWait),
      privacyDrop: Boolean(input.privacyDrop),
      vibePreset: input.vibePreset ?? 'calm',
      notifyFamily: Boolean(input.notifyFamily),
      note: input.note ?? null,
      fareQuote: input.fareQuote ?? null,
      status: 'SEARCHING',
      captain: null,
      startPinHash,
      paymentStatus: 'UNPAID',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    await setActiveRidePin(ref.id, startPin);
    try {
      await setDoc(secretRef, {
        riderUid: actor.uid,
        pin: startPin,
        createdAt: serverTimestamp()
      });
    } catch {
      // Subcollection rules fallback: PIN remains cached locally for this rider session
    }
    await setActiveRideId(ref.id);
    return ref.id;
  } catch (err) {
    if (!isPermissionDeniedError(err)) {
      throw err;
    }
    // Honest stakeholder demo fallback when Firestore client write rules are not deployed yet
    loadDemoRidesFromStorage();
    const demoId = `demo-ride-${Date.now().toString(36)}`;
    const now = Date.now();
    const demoRide: RideWithPin = {
      rideId: demoId,
      riderUid: actor.uid,
      riderName: input.riderName,
      riderPhotoURL: input.riderPhotoURL ?? undefined,
      pickup: input.pickup,
      dropoff: input.dropoff,
      pickupPoint: input.pickupPoint,
      dropoffPoint: input.dropoffPoint,
      rideCategory: input.rideCategory,
      seats: input.seats,
      womenOnly: true,
      safeStepWait: Boolean(input.safeStepWait),
      privacyDrop: Boolean(input.privacyDrop),
      vibePreset: input.vibePreset ?? 'calm',
      notifyFamily: Boolean(input.notifyFamily),
      note: input.note ?? undefined,
      fareQuote: input.fareQuote ?? undefined,
      status: 'SEARCHING',
      captain: null,
      startPinHash: hashRideStartPin(demoId, startPin),
      paymentStatus: 'UNPAID',
      startPin,
      createdAt: now,
      updatedAt: now
    };
    demoRideMap.set(demoId, demoRide);
    persistDemoRides();
    await setActiveRidePin(demoId, startPin);
    await setActiveRideId(demoId);
    return demoId;
  }
}

export async function advanceDemoRide(rideId: string): Promise<RideStatus | null> {
  if (!isDemoRideId(rideId)) return null;
  loadDemoRidesFromStorage();
  const current = demoRideMap.get(rideId);
  if (!current) return null;

  let nextStatus: RideStatus | null = null;
  let captain = current.captain;
  if (current.status === 'SEARCHING') {
    nextStatus = 'DRIVER_ACCEPTED';
    captain = captain ?? {
      uid: 'demo-captain-ananya',
      displayName: 'Ananya Sharma',
      vehicle: 'White Swift Dzire EV',
      plate: 'TS09 EW 615M',
      rating: 4.96,
      womenCaptain: true
    };
  } else {
    nextStatus = nextRideStatus(current.status);
  }
  if (!nextStatus) return null;

  const updated: RideWithPin = {
    ...current,
    status: nextStatus,
    captain,
    paymentStatus: nextStatus === 'COMPLETED' ? 'UNPAID' : current.paymentStatus,
    updatedAt: Date.now()
  };
  demoRideMap.set(rideId, updated);
  persistDemoRides();
  if (nextStatus === 'COMPLETED') {
    await setActiveRideId(null);
  }
  return nextStatus;
}

export function subscribeRiderPin(
  rideId: string,
  onChange: (pin: string) => void
): Unsubscribe {
  const cached = getActiveRidePin(rideId);
  if (cached) {
    onChange(cached);
  }
  if (isDemoRideId(rideId)) {
    loadDemoRidesFromStorage();
    const demo = demoRideMap.get(rideId);
    onChange(demo?.startPin || cached || '');
    return () => undefined;
  }
  const db = getFirestoreDb();
  return onSnapshot(
    doc(db, RIDES, rideId, RIDER_SECRET, 'pin'),
    (snapshot) => {
      if (!snapshot.exists()) {
        onChange(getActiveRidePin(rideId) || '');
        return;
      }
      const raw = snapshot.data().pin;
      const resolved = typeof raw === 'string' && /^[0-9]{4}$/.test(raw.trim()) ? raw.trim() : '';
      onChange(resolved || getActiveRidePin(rideId) || '');
    },
    () => onChange(getActiveRidePin(rideId) || '')
  );
}

export function subscribeOpenRides(
  onChange: (rides: RideWithPin[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  loadDemoRidesFromStorage();
  let firestoreRides: RideWithPin[] = [];
  const mergeAndEmit = () => {
    const demoOpen = [...demoRideMap.values()].filter((r) => r.status === 'SEARCHING');
    const seen = new Set<string>();
    const merged = [...demoOpen, ...firestoreRides].filter((r) => {
      if (seen.has(r.rideId)) return false;
      seen.add(r.rideId);
      return true;
    });
    merged.sort((a, b) => b.createdAt - a.createdAt);
    onChange(merged);
  };
  mergeAndEmit();
  demoListeners.add(mergeAndEmit);

  const db = getFirestoreDb();
  const q = query(
    collection(db, RIDES),
    where('status', '==', 'SEARCHING'),
    orderBy('createdAt', 'desc'),
    limit(25)
  );
  const unsub = onSnapshot(
    q,
    (snapshot) => {
      firestoreRides = snapshot.docs.map((entry) => mapRide(entry.id, entry.data()));
      mergeAndEmit();
    },
    (error) => {
      mergeAndEmit();
      if (!isPermissionDeniedError(error)) {
        onError?.(error);
      }
    }
  );
  return () => {
    demoListeners.delete(mergeAndEmit);
    unsub();
  };
}

export function subscribeRide(
  rideId: string,
  onChange: (ride: RideWithPin | null) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  if (isDemoRideId(rideId)) {
    loadDemoRidesFromStorage();
    const emit = () => onChange(demoRideMap.get(rideId) ?? null);
    emit();
    demoListeners.add(emit);
    return () => {
      demoListeners.delete(emit);
    };
  }
  const db = getFirestoreDb();
  return onSnapshot(
    doc(db, RIDES, rideId),
    (snapshot) => {
      onChange(snapshot.exists() ? mapRide(snapshot.id, snapshot.data()) : null);
    },
    (error) => onError?.(error)
  );
}

export function subscribeMyRides(
  uid: string,
  onChange: (rides: RideWithPin[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  loadDemoRidesFromStorage();
  let firestoreRides: RideWithPin[] = [];
  const mergeAndEmit = () => {
    const demoList = [...demoRideMap.values()].filter((r) => r.riderUid === uid);
    const merged = [...demoList, ...firestoreRides].sort((a, b) => b.createdAt - a.createdAt);
    onChange(merged);
  };
  demoListeners.add(mergeAndEmit);

  const db = getFirestoreDb();
  const q = query(
    collection(db, RIDES),
    where('riderUid', '==', uid),
    orderBy('createdAt', 'desc'),
    limit(15)
  );
  const unsub = onSnapshot(
    q,
    (snapshot) => {
      firestoreRides = snapshot.docs.map((entry) => mapRide(entry.id, entry.data()));
      mergeAndEmit();
    },
    (error) => {
      if (demoRideMap.size > 0) {
        mergeAndEmit();
      } else {
        onError?.(error);
      }
    }
  );
  return () => {
    demoListeners.delete(mergeAndEmit);
    unsub();
  };
}

export function subscribeCaptainRides(
  captainUid: string,
  onChange: (rides: RideWithPin[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  loadDemoRidesFromStorage();
  let firestoreRides: RideWithPin[] = [];
  const mergeAndEmit = () => {
    const demoMine = [...demoRideMap.values()].filter((r) => r.captain?.uid === captainUid);
    const seen = new Set<string>();
    const merged = [...demoMine, ...firestoreRides].filter((r) => {
      if (seen.has(r.rideId)) return false;
      seen.add(r.rideId);
      return true;
    });
    merged.sort((a, b) => b.updatedAt - a.updatedAt);
    onChange(merged);
  };
  mergeAndEmit();
  demoListeners.add(mergeAndEmit);

  const db = getFirestoreDb();
  const q = query(
    collection(db, RIDES),
    where('captain.uid', '==', captainUid),
    limit(20)
  );
  const unsub = onSnapshot(
    q,
    (snapshot) => {
      firestoreRides = snapshot.docs.map((entry) => mapRide(entry.id, entry.data()));
      mergeAndEmit();
    },
    (error) => {
      mergeAndEmit();
      if (!isPermissionDeniedError(error)) {
        onError?.(error);
      }
    }
  );
  return () => {
    demoListeners.delete(mergeAndEmit);
    unsub();
  };
}

export async function acceptRide(
  rideId: string,
  captain: Captain
): Promise<void> {
  if (isDemoRideId(rideId)) {
    loadDemoRidesFromStorage();
    const demo = demoRideMap.get(rideId);
    if (!demo) throw new Error('Ride no longer exists');
    if (demo.status !== 'SEARCHING') throw new Error('Ride was already accepted');
    demoRideMap.set(rideId, {
      ...demo,
      status: 'DRIVER_ACCEPTED',
      captain,
      updatedAt: Date.now()
    });
    persistDemoRides();
    return;
  }
  const db = getFirestoreDb();
  await runTransaction(db, async (transaction) => {
    const ref = doc(db, RIDES, rideId);
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) throw new Error('Ride no longer exists');
    const data = snapshot.data();
    const status = data.status as RideStatus;
    if (status !== 'SEARCHING') throw new Error('Ride was already accepted');
    if (data.riderUid === captain.uid) {
      throw new Error('You cannot accept your own customer ride request.');
    }
    transaction.update(ref, {
      status: 'DRIVER_ACCEPTED',
      captain,
      updatedAt: serverTimestamp()
    });
  });
}

export async function advanceRide(
  rideId: string,
  from: RideStatus,
  actorUid: string,
  enteredPin?: string
): Promise<RideStatus> {
  const target = nextRideStatus(from);
  if (!target) throw new Error('Ride cannot advance from its current status');
  if (!canTransitionRideStatus(from, target)) throw new Error('Illegal ride transition');

  if (isDemoRideId(rideId)) {
    loadDemoRidesFromStorage();
    const demo = demoRideMap.get(rideId);
    if (!demo) throw new Error('Ride no longer exists');
    if (demo.status !== from) throw new Error('Ride status changed; refresh');
    if (demo.captain?.uid !== actorUid) {
      throw new Error('Only the assigned captain can advance this ride');
    }
    if (from === 'ARRIVED' && target === 'IN_TRANSIT') {
      const cleanPin = (enteredPin ?? '').replace(/\D/g, '');
      if (cleanPin.length !== 4) {
        throw new Error('Enter the 4-digit Start PIN from the rider.');
      }
      const verifiedPinHash = hashRideStartPin(rideId, cleanPin);
      if (!demo.startPinHash && !demo.startPin) {
        throw new Error('Start PIN unavailable for this ride. Please rebook.');
      }
      if (demo.startPinHash && verifiedPinHash !== demo.startPinHash) {
        throw new Error('Invalid 4-digit Start PIN. Ask the rider for her code.');
      }
      if (!demo.startPinHash && demo.startPin && cleanPin !== demo.startPin) {
        throw new Error('Invalid 4-digit Start PIN. Ask the rider for her code.');
      }
    }
    demoRideMap.set(rideId, {
      ...demo,
      status: target,
      paymentStatus: target === 'COMPLETED' ? 'UNPAID' : demo.paymentStatus,
      updatedAt: Date.now()
    });
    persistDemoRides();
    if (target === 'COMPLETED') {
      await setActiveRideId(null);
    }
    return target;
  }

  const db = getFirestoreDb();
  await runTransaction(db, async (transaction) => {
    const ref = doc(db, RIDES, rideId);
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) throw new Error('Ride no longer exists');
    const data = snapshot.data();
    if (data.status !== from) throw new Error('Ride status changed; refresh');
    const captain = data.captain as Captain | null;
    if (captain?.uid !== actorUid) throw new Error('Only the assigned captain can advance this ride');

    if (from === 'ARRIVED' && target === 'IN_TRANSIT') {
      const cleanPin = (enteredPin ?? '').replace(/\D/g, '');
      if (cleanPin.length !== 4) {
        throw new Error('Enter the 4-digit Start PIN from the rider.');
      }
      const verifiedPinHash = hashRideStartPin(rideId, cleanPin);
      const expectedHash = typeof data.startPinHash === 'string' ? data.startPinHash : '';
      const legacyPin = typeof data.startPin === 'string' ? data.startPin.trim() : '';
      if (!expectedHash && !legacyPin) {
        throw new Error('Start PIN unavailable for this ride. Ask the rider to rebook.');
      }
      if (expectedHash && verifiedPinHash !== expectedHash) {
        throw new Error('Invalid 4-digit Start PIN. Ask the rider for her code.');
      }
      if (!expectedHash && legacyPin && cleanPin !== legacyPin) {
        throw new Error('Invalid 4-digit Start PIN. Ask the rider for her code.');
      }
      transaction.update(ref, {
        status: target,
        verifiedPinHash,
        updatedAt: serverTimestamp()
      });
      return;
    }

    if (target === 'COMPLETED') {
      transaction.update(ref, {
        status: target,
        paymentStatus: 'UNPAID',
        updatedAt: serverTimestamp()
      });
      return;
    }

    transaction.update(ref, { status: target, updatedAt: serverTimestamp() });
  });
  if (target === 'COMPLETED') {
    await setActiveRideId(null);
  }
  return target;
}

export async function selectRidePayment(
  rideId: string,
  riderUid: string,
  method: RidePaymentMethod
): Promise<void> {
  if (isDemoRideId(rideId)) {
    loadDemoRidesFromStorage();
    const demo = demoRideMap.get(rideId);
    if (!demo) throw new Error('Ride no longer exists');
    if (demo.riderUid !== riderUid) throw new Error('Only the customer can submit payment.');
    if (demo.status !== 'COMPLETED') throw new Error('Complete the ride before paying.');
    demoRideMap.set(rideId, {
      ...demo,
      paymentMethod: method,
      paymentStatus: 'PAID',
      paidAt: Date.now(),
      updatedAt: Date.now()
    });
    persistDemoRides();
    return;
  }
  const db = getFirestoreDb();
  await runTransaction(db, async (transaction) => {
    const ref = doc(db, RIDES, rideId);
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) throw new Error('Ride no longer exists');
    const data = snapshot.data();
    if (data.riderUid !== riderUid) throw new Error('Only the customer can submit payment.');
    if (data.status !== 'COMPLETED') throw new Error('Complete the ride before paying.');
    if (data.paymentStatus === 'PAID') return;
    transaction.update(ref, {
      paymentMethod: method,
      paymentStatus: 'PENDING_CONFIRMATION',
      updatedAt: serverTimestamp()
    });
  });
}

export async function confirmRidePayment(
  rideId: string,
  captainUid: string
): Promise<void> {
  if (isDemoRideId(rideId)) {
    loadDemoRidesFromStorage();
    const demo = demoRideMap.get(rideId);
    if (!demo) throw new Error('Ride no longer exists');
    if (demo.captain?.uid !== captainUid) {
      throw new Error('Only the assigned captain can confirm payment.');
    }
    if (demo.status !== 'COMPLETED') throw new Error('Ride must be completed first.');
    demoRideMap.set(rideId, {
      ...demo,
      paymentStatus: 'PAID',
      paidAt: Date.now(),
      updatedAt: Date.now()
    });
    persistDemoRides();
    return;
  }
  const db = getFirestoreDb();
  await runTransaction(db, async (transaction) => {
    const ref = doc(db, RIDES, rideId);
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) throw new Error('Ride no longer exists');
    const data = snapshot.data();
    const captain = data.captain as Captain | null;
    if (captain?.uid !== captainUid) throw new Error('Only the assigned captain can confirm payment.');
    if (data.status !== 'COMPLETED') throw new Error('Ride must be completed first.');
    transaction.update(ref, {
      paymentStatus: 'PAID',
      paidAt: Date.now(),
      updatedAt: serverTimestamp()
    });
  });
}

export async function cancelRide(rideId: string, actorUid: string): Promise<void> {
  if (isDemoRideId(rideId)) {
    loadDemoRidesFromStorage();
    const demo = demoRideMap.get(rideId);
    if (!demo) throw new Error('Ride no longer exists');
    if (demo.status === 'COMPLETED' || demo.status === 'CANCELLED') {
      throw new Error('Ride is already closed');
    }
    demoRideMap.set(rideId, {
      ...demo,
      status: 'CANCELLED',
      updatedAt: Date.now()
    });
    persistDemoRides();
    await setActiveRideId(null);
    return;
  }
  const db = getFirestoreDb();
  await runTransaction(db, async (transaction) => {
    const ref = doc(db, RIDES, rideId);
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) throw new Error('Ride no longer exists');
    const data = snapshot.data();
    const status = data.status as RideStatus;
    if (status === 'COMPLETED' || status === 'CANCELLED') {
      throw new Error('Ride is already closed');
    }
    const captain = data.captain as Captain | null;
    if (data.riderUid !== actorUid && captain?.uid !== actorUid) {
      throw new Error('You are not part of this ride');
    }
    transaction.update(ref, { status: 'CANCELLED', updatedAt: serverTimestamp() });
  });
  await setActiveRideId(null);
}

export async function sendRideMessage(
  rideId: string,
  actor: RideActor,
  body: string
): Promise<void> {
  if (isDemoRideId(rideId)) {
    const existing = demoChatMap.get(rideId) ?? [];
    demoChatMap.set(rideId, [
      ...existing,
      {
        messageId: `demo-msg-${Date.now().toString(36)}`,
        rideId,
        senderUid: actor.uid,
        senderName: actor.displayName,
        body: body.trim(),
        createdAt: Date.now()
      }
    ]);
    persistDemoRides();
    return;
  }
  const db = getFirestoreDb();
  await addDoc(collection(db, RIDES, rideId, CHAT), {
    senderUid: actor.uid,
    senderName: actor.displayName,
    body: body.trim(),
    createdAt: serverTimestamp()
  });
}

export function subscribeRideMessages(
  rideId: string,
  onChange: (messages: RideChatMessage[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  if (isDemoRideId(rideId)) {
    const emit = () => onChange(demoChatMap.get(rideId) ?? []);
    emit();
    demoListeners.add(emit);
    return () => {
      demoListeners.delete(emit);
    };
  }
  const db = getFirestoreDb();
  const q = query(collection(db, RIDES, rideId, CHAT), orderBy('createdAt', 'asc'), limit(50));
  return onSnapshot(
    q,
    (snapshot) => {
      onChange(
        snapshot.docs.map((entry) => {
          const data = entry.data();
          return {
            messageId: entry.id,
            rideId,
            senderUid: String(data.senderUid ?? ''),
            senderName: String(data.senderName ?? ''),
            body: String(data.body ?? ''),
            createdAt: toMillis(data.createdAt)
          };
        })
      );
    },
    (error) => onError?.(error)
  );
}
