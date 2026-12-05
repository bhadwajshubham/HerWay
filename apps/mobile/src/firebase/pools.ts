import {
  addDoc,
  arrayUnion,
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  where,
  type Unsubscribe
} from 'firebase/firestore';
import {
  canJoinPool,
  canRequestPoolSeat,
  poolStatusAfterJoin,
  type Pool,
  type PoolChatMessage,
  type PoolCreate,
  type PoolJoinRequest,
  type PoolMember,
  type PoolStatus
} from '@herway/shared';
import { getFirestoreDb } from './client';
import { assertClientRideWritesDisabled } from './rideWritePolicy';

const POOLS = 'ridePools';
const POOL_CHAT = 'messages';

function toMillis(value: unknown): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === 'number') return value;
  return 0;
}

function mapPool(id: string, data: Record<string, unknown>): Pool {
  const members = Array.isArray(data.members) ? (data.members as PoolMember[]) : [];
  const memberUids = Array.isArray(data.memberUids)
    ? (data.memberUids as string[])
    : members.map((m) => m.uid);
  const pendingRequests = Array.isArray(data.pendingRequests)
    ? (data.pendingRequests as PoolJoinRequest[])
    : [];

  return {
    poolId: id,
    hostUid: String(data.hostUid ?? ''),
    hostName: String(data.hostName ?? ''),
    hostPhotoURL: typeof data.hostPhotoURL === 'string' ? data.hostPhotoURL : undefined,
    origin: String(data.origin ?? ''),
    destination: String(data.destination ?? ''),
    originPoint: (data.originPoint as Pool['originPoint']) ?? { lat: 0, lng: 0 },
    destinationPoint: (data.destinationPoint as Pool['destinationPoint']) ?? { lat: 0, lng: 0 },
    departureAt: toMillis(data.departureAt),
    seatsTotal: Number(data.seatsTotal ?? 2),
    fareShareInr: Number(data.fareShareInr ?? 0),
    note: typeof data.note === 'string' ? data.note : undefined,
    womenOnly: true,
    status: (data.status as PoolStatus) ?? 'OPEN',
    members,
    memberUids,
    pendingRequests,
    createdAt: toMillis(data.createdAt)
  };
}

export async function createPool(
  host: { uid: string; displayName: string; photoURL?: string | null },
  input: PoolCreate
): Promise<string> {
  assertClientRideWritesDisabled();
  const db = getFirestoreDb();
  const members: PoolMember[] = [
    {
      uid: host.uid,
      displayName: host.displayName,
      ...(host.photoURL ? { photoURL: host.photoURL } : {}),
      joinedAt: Date.now()
    }
  ];
  const ref = await addDoc(collection(db, POOLS), {
    hostUid: host.uid,
    hostName: host.displayName,
    ...(host.photoURL ? { hostPhotoURL: host.photoURL } : {}),
    origin: input.origin,
    destination: input.destination,
    originPoint: input.originPoint,
    destinationPoint: input.destinationPoint,
    departureAt: Timestamp.fromMillis(input.departureAt),
    seatsTotal: input.seatsTotal,
    fareShareInr: input.fareShareInr,
    note: input.note ?? null,
    womenOnly: true,
    status: 'OPEN',
    members,
    memberUids: [host.uid],
    pendingRequests: [],
    createdAt: serverTimestamp()
  });
  return ref.id;
}

export function subscribeOpenPools(
  onChange: (pools: Pool[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const db = getFirestoreDb();
  const q = query(
    collection(db, POOLS),
    where('status', 'in', ['OPEN', 'FULL']),
    orderBy('departureAt', 'asc'),
    limit(25)
  );
  return onSnapshot(
    q,
    (snapshot) => onChange(snapshot.docs.map((entry) => mapPool(entry.id, entry.data()))),
    (error) => onError?.(error)
  );
}

export function subscribeOpenPoolsWithDailyStatus(
  onChange: (
    pools: Pool[],
    dailyStatusByPool: Record<string, Record<string, PoolDailyStatusValue>>
  ) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const db = getFirestoreDb();
  const q = query(
    collection(db, POOLS),
    where('status', 'in', ['OPEN', 'FULL']),
    orderBy('departureAt', 'asc'),
    limit(25)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const mappedPools: Pool[] = [];
      const dailyMap: Record<string, Record<string, PoolDailyStatusValue>> = {};
      for (const entry of snapshot.docs) {
        const data = entry.data();
        mappedPools.push(mapPool(entry.id, data));
        dailyMap[entry.id] = extractPoolDailyStatuses(data);
      }
      onChange(mappedPools, dailyMap);
    },
    (error) => onError?.(error)
  );
}

export async function requestPoolSeat(
  poolId: string,
  requester: { uid: string; displayName: string; photoURL?: string | null; pickupNote?: string }
): Promise<void> {
  assertClientRideWritesDisabled();
  const db = getFirestoreDb();
  await runTransaction(db, async (transaction) => {
    const ref = doc(db, POOLS, poolId);
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) throw new Error('Pool no longer exists');
    const pool = mapPool(snapshot.id, snapshot.data());
    const check = canRequestPoolSeat(pool, requester.uid);
    if (!check.ok) {
      if (check.reason === 'already_requested') {
        throw new Error('Your seat request is already pending host approval.');
      }
      throw new Error(`Cannot request seat: ${check.reason}`);
    }
    const nextRequest: PoolJoinRequest = {
      uid: requester.uid,
      displayName: requester.displayName,
      ...(requester.photoURL ? { photoURL: requester.photoURL } : {}),
      ...(requester.pickupNote?.trim() ? { pickupNote: requester.pickupNote.trim() } : {}),
      requestedAt: Date.now()
    };
    const nextPending = [...(pool.pendingRequests ?? []), nextRequest];
    transaction.update(ref, {
      pendingRequests: nextPending,
      updatedAt: serverTimestamp()
    });
  });
}

export async function cancelPoolSeatRequest(poolId: string, uid: string): Promise<void> {
  assertClientRideWritesDisabled();
  const db = getFirestoreDb();
  await runTransaction(db, async (transaction) => {
    const ref = doc(db, POOLS, poolId);
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) throw new Error('Pool no longer exists');
    const pool = mapPool(snapshot.id, snapshot.data());
    const nextPending = (pool.pendingRequests ?? []).filter((req) => req.uid !== uid);
    transaction.update(ref, {
      pendingRequests: nextPending,
      updatedAt: serverTimestamp()
    });
  });
}

export async function approvePoolRequest(
  poolId: string,
  hostUid: string,
  requesterUid: string
): Promise<void> {
  assertClientRideWritesDisabled();
  const db = getFirestoreDb();
  await runTransaction(db, async (transaction) => {
    const ref = doc(db, POOLS, poolId);
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) throw new Error('Pool no longer exists');
    const pool = mapPool(snapshot.id, snapshot.data());
    if (pool.hostUid !== hostUid) throw new Error('Only the pool host can approve seats.');
    if (pool.status !== 'OPEN') throw new Error('Pool is no longer open for new riders.');
    const req = (pool.pendingRequests ?? []).find((entry) => entry.uid === requesterUid);
    if (!req) throw new Error('Seat request was withdrawn or already handled.');
    const alreadyIn = pool.members.some((m) => m.uid === requesterUid);
    if (alreadyIn) {
      transaction.update(ref, {
        pendingRequests: (pool.pendingRequests ?? []).filter((entry) => entry.uid !== requesterUid),
        updatedAt: serverTimestamp()
      });
      return;
    }
    if (pool.members.length >= pool.seatsTotal) {
      throw new Error('Pool is already at full capacity.');
    }
    const nextMembers: PoolMember[] = [
      ...pool.members,
      {
        uid: req.uid,
        displayName: req.displayName,
        ...(req.photoURL ? { photoURL: req.photoURL } : {}),
        joinedAt: Date.now()
      }
    ];
    const nextMemberUids = nextMembers.map((m) => m.uid);
    const nextPending = (pool.pendingRequests ?? []).filter((entry) => entry.uid !== requesterUid);
    transaction.update(ref, {
      members: nextMembers,
      memberUids: nextMemberUids,
      pendingRequests: nextPending,
      status: poolStatusAfterJoin(pool.seatsTotal, nextMembers.length),
      updatedAt: serverTimestamp()
    });
  });
}

export async function declinePoolRequest(
  poolId: string,
  hostUid: string,
  requesterUid: string
): Promise<void> {
  assertClientRideWritesDisabled();
  const db = getFirestoreDb();
  await runTransaction(db, async (transaction) => {
    const ref = doc(db, POOLS, poolId);
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) throw new Error('Pool no longer exists');
    const pool = mapPool(snapshot.id, snapshot.data());
    if (pool.hostUid !== hostUid) throw new Error('Only the pool host can decline seats.');
    const nextPending = (pool.pendingRequests ?? []).filter((entry) => entry.uid !== requesterUid);
    transaction.update(ref, {
      pendingRequests: nextPending,
      updatedAt: serverTimestamp()
    });
  });
}

export async function joinPool(
  poolId: string,
  member: { uid: string; displayName: string; photoURL?: string | null }
): Promise<void> {
  assertClientRideWritesDisabled();
  const db = getFirestoreDb();
  await runTransaction(db, async (transaction) => {
    const ref = doc(db, POOLS, poolId);
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) throw new Error('Pool no longer exists');
    const pool = mapPool(snapshot.id, snapshot.data());
    const check = canJoinPool(pool, member.uid);
    if (!check.ok) throw new Error(`Cannot join pool: ${check.reason}`);
    const newMember: PoolMember = {
      uid: member.uid,
      displayName: member.displayName,
      ...(member.photoURL ? { photoURL: member.photoURL } : {}),
      joinedAt: Date.now()
    };
    const nextMembers = [...pool.members, newMember];
    const nextMemberUids = nextMembers.map((m) => m.uid);
    transaction.update(ref, {
      members: arrayUnion(newMember),
      memberUids: nextMemberUids,
      status: poolStatusAfterJoin(pool.seatsTotal, nextMembers.length),
      updatedAt: serverTimestamp()
    });
  });
}

export async function leavePool(poolId: string, uid: string): Promise<void> {
  assertClientRideWritesDisabled();
  const db = getFirestoreDb();
  await runTransaction(db, async (transaction) => {
    const ref = doc(db, POOLS, poolId);
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) throw new Error('Pool no longer exists');
    const pool = mapPool(snapshot.id, snapshot.data());
    if (pool.hostUid === uid) throw new Error('Host cannot leave; close the pool instead');
    const remaining = pool.members.filter((entry) => entry.uid !== uid);
    if (remaining.length === pool.members.length) throw new Error('You are not in this pool');
    transaction.update(ref, {
      members: remaining,
      memberUids: remaining.map((m) => m.uid),
      status: 'OPEN',
      updatedAt: serverTimestamp()
    });
  });
}

export type PoolDailyStatusValue = 'riding' | 'wfh' | 'delayed';

export async function closePool(poolId: string, hostUid: string): Promise<void> {
  assertClientRideWritesDisabled();
  const db = getFirestoreDb();
  await runTransaction(db, async (transaction) => {
    const ref = doc(db, POOLS, poolId);
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) throw new Error('Pool no longer exists');
    const pool = mapPool(snapshot.id, snapshot.data());
    if (pool.hostUid !== hostUid) throw new Error('Only the host can close this pool');
    transaction.update(ref, { status: 'CLOSED', updatedAt: serverTimestamp() });
  });
}

export async function completePool(poolId: string, hostUid: string): Promise<void> {
  assertClientRideWritesDisabled();
  const db = getFirestoreDb();
  await runTransaction(db, async (transaction) => {
    const ref = doc(db, POOLS, poolId);
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) throw new Error('Pool no longer exists');
    const pool = mapPool(snapshot.id, snapshot.data());
    if (pool.hostUid !== hostUid) throw new Error('Only the host can complete this pool');
    transaction.update(ref, { status: 'COMPLETED', updatedAt: serverTimestamp() });
  });
}

export async function setPoolDailyStatus(
  poolId: string,
  uid: string,
  status: PoolDailyStatusValue
): Promise<void> {
  assertClientRideWritesDisabled();
  const db = getFirestoreDb();
  const ref = doc(db, POOLS, poolId);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) throw new Error('Pool no longer exists');
    const data = snapshot.data();
    const hostUid = String(data.hostUid ?? '');
    const members = Array.isArray(data.members) ? (data.members as PoolMember[]) : [];
    const isParticipant = hostUid === uid || members.some((entry) => entry.uid === uid);
    if (!isParticipant) {
      throw new Error('Only pool participants can update today’s commute status');
    }
    transaction.update(ref, {
      [`dailyStatus.${uid}`]: {
        status,
        updatedAt: Date.now()
      },
      updatedAt: serverTimestamp()
    });
  });
}

export async function sendPoolMessage(
  poolId: string,
  actor: { uid: string; displayName: string },
  body: string
): Promise<void> {
  assertClientRideWritesDisabled();
  const trimmed = body.trim();
  if (!trimmed) return;
  const db = getFirestoreDb();
  await addDoc(collection(db, POOLS, poolId, POOL_CHAT), {
    senderUid: actor.uid,
    senderName: actor.displayName,
    body: trimmed,
    createdAt: serverTimestamp()
  });
}

export function subscribePoolMessages(
  poolId: string,
  onChange: (messages: PoolChatMessage[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const db = getFirestoreDb();
  const q = query(collection(db, POOLS, poolId, POOL_CHAT), orderBy('createdAt', 'asc'), limit(50));
  return onSnapshot(
    q,
    (snapshot) => {
      onChange(
        snapshot.docs.map((entry) => {
          const data = entry.data();
          return {
            messageId: entry.id,
            poolId,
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

export function extractPoolDailyStatuses(
  rawData: Record<string, unknown>
): Record<string, PoolDailyStatusValue> {
  const daily = rawData.dailyStatus;
  if (typeof daily !== 'object' || daily === null) return {};
  const result: Record<string, PoolDailyStatusValue> = {};
  for (const [uid, entry] of Object.entries(daily as Record<string, unknown>)) {
    if (typeof entry === 'object' && entry !== null && 'status' in entry) {
      const val = (entry as { status?: unknown }).status;
      if (val === 'riding' || val === 'wfh' || val === 'delayed') {
        result[uid] = val;
      }
    }
  }
  return result;
}
