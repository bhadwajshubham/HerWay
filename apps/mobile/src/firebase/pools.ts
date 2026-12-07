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
import { encodeCommutePoolNote } from '../domain/commutePool';
import { getFirestoreDb } from './client';
import { isClientRideWritesEnabled } from './rideWritePolicy';

const POOLS = 'ridePools';
const POOL_CHAT = 'messages';
const DEMO_POOLS_KEY = 'herway_demo_pools_v1';
const DEMO_POOL_DAILY_KEY = 'herway_demo_pool_daily_v1';
const DEMO_POOL_CHATS_KEY = 'herway_demo_pool_chats_v1';

export type PoolDailyStatusValue = 'riding' | 'wfh' | 'delayed';

const demoPoolMap = new Map<string, Pool>();
const demoDailyMap = new Map<string, Record<string, PoolDailyStatusValue>>();
const demoChatMap = new Map<string, PoolChatMessage[]>();
const demoPoolListeners = new Set<() => void>();

export function isDemoPoolId(poolId: string): boolean {
  return poolId.startsWith('demo-pool-');
}

function isPoolFallbackError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const record = err as { code?: unknown; message?: unknown };
  const code = typeof record.code === 'string' ? record.code.toLowerCase() : '';
  const msg = typeof record.message === 'string' ? record.message.toLowerCase() : '';
  return (
    code.includes('permission-denied') ||
    code.includes('failed-precondition') ||
    msg.includes('missing or insufficient permissions') ||
    msg.includes('app_mode is set to demo') ||
    msg.includes('requires an index')
  );
}

function loadDemoPoolsFromStorage(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (demoPoolMap.size === 0) {
      const rawPools = window.localStorage.getItem(DEMO_POOLS_KEY);
      if (rawPools) {
        const parsed = JSON.parse(rawPools) as unknown;
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (item && typeof item === 'object' && typeof (item as Pool).poolId === 'string') {
              demoPoolMap.set((item as Pool).poolId, item as Pool);
            }
          }
        }
      }
    }
    if (demoDailyMap.size === 0) {
      const rawDaily = window.localStorage.getItem(DEMO_POOL_DAILY_KEY);
      if (rawDaily) {
        const parsed = JSON.parse(rawDaily) as unknown;
        if (parsed && typeof parsed === 'object') {
          for (const [poolId, statuses] of Object.entries(parsed as Record<string, unknown>)) {
            if (statuses && typeof statuses === 'object') {
              demoDailyMap.set(poolId, statuses as Record<string, PoolDailyStatusValue>);
            }
          }
        }
      }
    }
    if (demoChatMap.size === 0) {
      const rawChats = window.localStorage.getItem(DEMO_POOL_CHATS_KEY);
      if (rawChats) {
        const parsed = JSON.parse(rawChats) as unknown;
        if (parsed && typeof parsed === 'object') {
          for (const [poolId, msgs] of Object.entries(parsed as Record<string, unknown>)) {
            if (Array.isArray(msgs)) {
              demoChatMap.set(poolId, msgs as PoolChatMessage[]);
            }
          }
        }
      }
    }
  } catch {
    // Ignore storage read failures
  }
}

function persistDemoPools(): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(DEMO_POOLS_KEY, JSON.stringify([...demoPoolMap.values()]));
      window.localStorage.setItem(
        DEMO_POOL_DAILY_KEY,
        JSON.stringify(Object.fromEntries(demoDailyMap.entries()))
      );
      window.localStorage.setItem(
        DEMO_POOL_CHATS_KEY,
        JSON.stringify(Object.fromEntries(demoChatMap.entries()))
      );
    } catch {
      // Ignore storage write failures
    }
  }
  for (const listener of demoPoolListeners) {
    listener();
  }
}

function ensureSeededDemoPools(): void {
  loadDemoPoolsFromStorage();
  if (demoPoolMap.size > 0) return;

  const baseNow = Date.now();
  const samplePools: Pool[] = [
    {
      poolId: 'demo-pool-mindspace-pm',
      hostUid: 'demo-host-ananya',
      hostName: 'Ananya Rao',
      origin: 'Ayyappa Society, Madhapur',
      destination: 'Mindspace IT Park · Gate 4',
      originPoint: { lat: 17.4486, lng: 78.3908 },
      destinationPoint: { lat: 17.4435, lng: 78.3772 },
      departureAt: baseNow + 25 * 60 * 1000,
      seatsTotal: 3,
      fareShareInr: 60,
      note: encodeCommutePoolNote({
        vehicleMode: 'carpool',
        vehicleModel: 'White Swift',
        logoutWindow: '6:15–6:45 PM',
        activeDays: ['Mon', 'Wed', 'Fri'],
        fareShareInr: 60,
        noteText: 'Sample demo corridor · Near Meridian Bakery'
      }),
      womenOnly: true,
      status: 'OPEN',
      members: [
        { uid: 'demo-host-ananya', displayName: 'Ananya Rao', joinedAt: baseNow - 3600000 }
      ],
      memberUids: ['demo-host-ananya'],
      pendingRequests: [],
      createdAt: baseNow - 3600000
    },
    {
      poolId: 'demo-pool-gachibowli-scooty',
      hostUid: 'demo-host-divya',
      hostName: 'Divya Reddy',
      origin: 'Kondapur · Botanical Garden Rd',
      destination: 'Gachibowli Financial District',
      originPoint: { lat: 17.4601, lng: 78.3596 },
      destinationPoint: { lat: 17.4241, lng: 78.3474 },
      departureAt: baseNow + 40 * 60 * 1000,
      seatsTotal: 2,
      fareShareInr: 45,
      note: encodeCommutePoolNote({
        vehicleMode: 'scooty_pool',
        vehicleModel: 'Honda Activa 6G',
        logoutWindow: '7:30–8:00 PM',
        activeDays: ['Mon', 'Tue', 'Thu'],
        fareShareInr: 45,
        noteText: 'Sample demo corridor · Spare ISI helmet available'
      }),
      womenOnly: true,
      status: 'OPEN',
      members: [
        { uid: 'demo-host-divya', displayName: 'Divya Reddy', joinedAt: baseNow - 1800000 }
      ],
      memberUids: ['demo-host-divya'],
      pendingRequests: [],
      createdAt: baseNow - 1800000
    }
  ];

  for (const pool of samplePools) {
    demoPoolMap.set(pool.poolId, pool);
    demoDailyMap.set(pool.poolId, { [pool.hostUid]: 'riding' });
  }
  persistDemoPools();
}

function getDemoPoolOrThrow(poolId: string): Pool {
  loadDemoPoolsFromStorage();
  const pool = demoPoolMap.get(poolId);
  if (!pool) throw new Error('Pool no longer exists');
  return pool;
}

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

function createLocalDemoPool(
  host: { uid: string; displayName: string; photoURL?: string | null },
  input: PoolCreate
): string {
  loadDemoPoolsFromStorage();
  const now = Date.now();
  const poolId = `demo-pool-${now.toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  const members: PoolMember[] = [
    {
      uid: host.uid,
      displayName: host.displayName,
      ...(host.photoURL ? { photoURL: host.photoURL } : {}),
      joinedAt: now
    }
  ];
  const pool: Pool = {
    poolId,
    hostUid: host.uid,
    hostName: host.displayName,
    ...(host.photoURL ? { hostPhotoURL: host.photoURL } : {}),
    origin: input.origin,
    destination: input.destination,
    originPoint: input.originPoint,
    destinationPoint: input.destinationPoint,
    departureAt: input.departureAt,
    seatsTotal: input.seatsTotal,
    fareShareInr: input.fareShareInr,
    note: input.note,
    womenOnly: true,
    status: 'OPEN',
    members,
    memberUids: [host.uid],
    pendingRequests: [],
    createdAt: now
  };
  demoPoolMap.set(poolId, pool);
  demoDailyMap.set(poolId, { [host.uid]: 'riding' });
  persistDemoPools();
  return poolId;
}

export async function createPool(
  host: { uid: string; displayName: string; photoURL?: string | null },
  input: PoolCreate
): Promise<string> {
  if (!isClientRideWritesEnabled()) {
    return createLocalDemoPool(host, input);
  }
  try {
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
  } catch (err) {
    if (!isPoolFallbackError(err)) throw err;
    return createLocalDemoPool(host, input);
  }
}

export function subscribeOpenPools(
  onChange: (pools: Pool[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  return subscribeOpenPoolsWithDailyStatus((pools) => onChange(pools), onError);
}

export function subscribeOpenPoolsWithDailyStatus(
  onChange: (
    pools: Pool[],
    dailyStatusByPool: Record<string, Record<string, PoolDailyStatusValue>>
  ) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  loadDemoPoolsFromStorage();
  let firestorePools: Pool[] = [];
  let firestoreDaily: Record<string, Record<string, PoolDailyStatusValue>> = {};
  let firestoreErrored = false;

  const emitCombined = () => {
    loadDemoPoolsFromStorage();
    if (firestoreErrored || (firestorePools.length === 0 && demoPoolMap.size === 0)) {
      ensureSeededDemoPools();
    }
    const openDemoPools = [...demoPoolMap.values()]
      .filter((pool) => pool.status === 'OPEN' || pool.status === 'FULL')
      .sort((a, b) => b.createdAt - a.createdAt);

    const seenIds = new Set<string>();
    const combinedPools: Pool[] = [];
    for (const pool of openDemoPools) {
      seenIds.add(pool.poolId);
      combinedPools.push(pool);
    }
    for (const pool of firestorePools) {
      if (!seenIds.has(pool.poolId)) {
        combinedPools.push(pool);
      }
    }

    const combinedDaily: Record<string, Record<string, PoolDailyStatusValue>> = {
      ...firestoreDaily
    };
    for (const [poolId, byUser] of demoDailyMap.entries()) {
      combinedDaily[poolId] = { ...byUser };
    }
    onChange(combinedPools, combinedDaily);
  };

  demoPoolListeners.add(emitCombined);

  if (!isClientRideWritesEnabled()) {
    firestoreErrored = true;
    emitCombined();
    return () => {
      demoPoolListeners.delete(emitCombined);
    };
  }

  try {
    const db = getFirestoreDb();
    const q = query(
      collection(db, POOLS),
      where('status', 'in', ['OPEN', 'FULL']),
      orderBy('departureAt', 'asc'),
      limit(25)
    );
    const unsubFirestore = onSnapshot(
      q,
      (snapshot) => {
        firestoreErrored = false;
        const mappedPools: Pool[] = [];
        const dailyMap: Record<string, Record<string, PoolDailyStatusValue>> = {};
        for (const entry of snapshot.docs) {
          const data = entry.data();
          mappedPools.push(mapPool(entry.id, data));
          dailyMap[entry.id] = extractPoolDailyStatuses(data);
        }
        firestorePools = mappedPools;
        firestoreDaily = dailyMap;
        emitCombined();
      },
      (error) => {
        if (isPoolFallbackError(error)) {
          firestoreErrored = true;
          emitCombined();
          return;
        }
        onError?.(error);
      }
    );

    return () => {
      demoPoolListeners.delete(emitCombined);
      unsubFirestore();
    };
  } catch (err) {
    if (isPoolFallbackError(err)) {
      firestoreErrored = true;
      emitCombined();
      return () => {
        demoPoolListeners.delete(emitCombined);
      };
    }
    demoPoolListeners.delete(emitCombined);
    onError?.(err instanceof Error ? err : new Error('Failed to load pools'));
    return () => undefined;
  }
}

export async function requestPoolSeat(
  poolId: string,
  requester: { uid: string; displayName: string; photoURL?: string | null; pickupNote?: string }
): Promise<void> {
  if (isDemoPoolId(poolId) || !isClientRideWritesEnabled()) {
    const pool = getDemoPoolOrThrow(poolId);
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
    demoPoolMap.set(poolId, {
      ...pool,
      pendingRequests: [...(pool.pendingRequests ?? []), nextRequest]
    });
    persistDemoPools();
    return;
  }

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
  if (isDemoPoolId(poolId) || !isClientRideWritesEnabled()) {
    const pool = getDemoPoolOrThrow(poolId);
    demoPoolMap.set(poolId, {
      ...pool,
      pendingRequests: (pool.pendingRequests ?? []).filter((req) => req.uid !== uid)
    });
    persistDemoPools();
    return;
  }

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
  if (isDemoPoolId(poolId) || !isClientRideWritesEnabled()) {
    const pool = getDemoPoolOrThrow(poolId);
    if (pool.hostUid !== hostUid) throw new Error('Only the pool host can approve seats.');
    if (pool.status !== 'OPEN') throw new Error('Pool is no longer open for new riders.');
    const req = (pool.pendingRequests ?? []).find((entry) => entry.uid === requesterUid);
    if (!req) throw new Error('Seat request was withdrawn or already handled.');
    const alreadyIn = pool.members.some((m) => m.uid === requesterUid);
    if (alreadyIn) {
      demoPoolMap.set(poolId, {
        ...pool,
        pendingRequests: (pool.pendingRequests ?? []).filter((entry) => entry.uid !== requesterUid)
      });
      persistDemoPools();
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
    demoPoolMap.set(poolId, {
      ...pool,
      members: nextMembers,
      memberUids: nextMembers.map((m) => m.uid),
      pendingRequests: (pool.pendingRequests ?? []).filter((entry) => entry.uid !== requesterUid),
      status: poolStatusAfterJoin(pool.seatsTotal, nextMembers.length)
    });
    persistDemoPools();
    return;
  }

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
  if (isDemoPoolId(poolId) || !isClientRideWritesEnabled()) {
    const pool = getDemoPoolOrThrow(poolId);
    if (pool.hostUid !== hostUid) throw new Error('Only the pool host can decline seats.');
    demoPoolMap.set(poolId, {
      ...pool,
      pendingRequests: (pool.pendingRequests ?? []).filter((entry) => entry.uid !== requesterUid)
    });
    persistDemoPools();
    return;
  }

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
  if (isDemoPoolId(poolId) || !isClientRideWritesEnabled()) {
    const pool = getDemoPoolOrThrow(poolId);
    const check = canJoinPool(pool, member.uid);
    if (!check.ok) throw new Error(`Cannot join pool: ${check.reason}`);
    const newMember: PoolMember = {
      uid: member.uid,
      displayName: member.displayName,
      ...(member.photoURL ? { photoURL: member.photoURL } : {}),
      joinedAt: Date.now()
    };
    const nextMembers = [...pool.members, newMember];
    demoPoolMap.set(poolId, {
      ...pool,
      members: nextMembers,
      memberUids: nextMembers.map((m) => m.uid),
      status: poolStatusAfterJoin(pool.seatsTotal, nextMembers.length)
    });
    persistDemoPools();
    return;
  }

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
  if (isDemoPoolId(poolId) || !isClientRideWritesEnabled()) {
    const pool = getDemoPoolOrThrow(poolId);
    if (pool.hostUid === uid) throw new Error('Host cannot leave; close the pool instead');
    const remaining = pool.members.filter((entry) => entry.uid !== uid);
    if (remaining.length === pool.members.length) throw new Error('You are not in this pool');
    demoPoolMap.set(poolId, {
      ...pool,
      members: remaining,
      memberUids: remaining.map((m) => m.uid),
      status: 'OPEN'
    });
    persistDemoPools();
    return;
  }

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

export async function closePool(poolId: string, hostUid: string): Promise<void> {
  if (isDemoPoolId(poolId) || !isClientRideWritesEnabled()) {
    const pool = getDemoPoolOrThrow(poolId);
    if (pool.hostUid !== hostUid) throw new Error('Only the host can close this pool');
    demoPoolMap.set(poolId, { ...pool, status: 'CLOSED' });
    persistDemoPools();
    return;
  }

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
  if (isDemoPoolId(poolId) || !isClientRideWritesEnabled()) {
    const pool = getDemoPoolOrThrow(poolId);
    if (pool.hostUid !== hostUid) throw new Error('Only the host can complete this pool');
    demoPoolMap.set(poolId, { ...pool, status: 'COMPLETED' });
    persistDemoPools();
    return;
  }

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
  if (isDemoPoolId(poolId) || !isClientRideWritesEnabled()) {
    const pool = getDemoPoolOrThrow(poolId);
    const isParticipant = pool.hostUid === uid || pool.members.some((entry) => entry.uid === uid);
    if (!isParticipant) {
      throw new Error('Only pool participants can update today’s commute status');
    }
    const existing = demoDailyMap.get(poolId) ?? {};
    demoDailyMap.set(poolId, { ...existing, [uid]: status });
    persistDemoPools();
    return;
  }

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
  const trimmed = body.trim();
  if (!trimmed) return;

  if (isDemoPoolId(poolId) || !isClientRideWritesEnabled()) {
    const existing = demoChatMap.get(poolId) ?? [];
    demoChatMap.set(poolId, [
      ...existing,
      {
        messageId: `demo-pmsg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        poolId,
        senderUid: actor.uid,
        senderName: actor.displayName,
        body: trimmed,
        createdAt: Date.now()
      }
    ]);
    persistDemoPools();
    return;
  }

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
  if (isDemoPoolId(poolId) || !isClientRideWritesEnabled()) {
    loadDemoPoolsFromStorage();
    const emit = () => onChange(demoChatMap.get(poolId) ?? []);
    emit();
    demoPoolListeners.add(emit);
    return () => {
      demoPoolListeners.delete(emit);
    };
  }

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
