import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  approvePoolRequest,
  cancelPoolSeatRequest,
  completePool,
  createPool,
  declinePoolRequest,
  isDemoPoolId,
  leavePool,
  requestPoolSeat,
  sendPoolMessage,
  setPoolDailyStatus,
  subscribeOpenPoolsWithDailyStatus,
  subscribePoolMessages
} from './pools';

vi.mock('expo-constants', () => ({
  default: {
    expoConfig: {
      extra: {
        appMode: 'demo'
      }
    }
  }
}));

vi.mock('./client', () => ({
  getFirestoreDb: () => ({})
}));

describe('pools demo fallback workflow', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        }
      }
    });
  });

  it('seeds demo pools, creates a host pool, approves a rider, updates daily status & chat', async () => {
    let latestPools: { poolId: string; status: string; members: { uid: string }[]; pendingRequests?: { uid: string }[] }[] = [];
    let latestDaily: Record<string, Record<string, string>> = {};

    const unsub = subscribeOpenPoolsWithDailyStatus((pools, daily) => {
      latestPools = pools;
      latestDaily = daily;
    });

    expect(latestPools.length).toBeGreaterThanOrEqual(2);
    expect(latestPools.every((p) => isDemoPoolId(p.poolId))).toBe(true);

    const hostedId = await createPool(
      { uid: 'host-1', displayName: 'Meera Nair' },
      {
        origin: 'Madhapur',
        destination: 'Mindspace Gate 4',
        originPoint: { lat: 17.448, lng: 78.391 },
        destinationPoint: { lat: 17.443, lng: 78.377 },
        departureAt: Date.now() + 3_600_000,
        seatsTotal: 3,
        fareShareInr: 65,
        note: '[Carpool · Swift] Gate 4'
      }
    );
    expect(isDemoPoolId(hostedId)).toBe(true);

    await requestPoolSeat(hostedId, { uid: 'rider-1', displayName: 'Kavya Rao' });
    let target = latestPools.find((p) => p.poolId === hostedId);
    expect(target?.pendingRequests?.some((r) => r.uid === 'rider-1')).toBe(true);

    await cancelPoolSeatRequest(hostedId, 'rider-1');
    target = latestPools.find((p) => p.poolId === hostedId);
    expect(target?.pendingRequests?.length).toBe(0);

    await requestPoolSeat(hostedId, { uid: 'rider-2', displayName: 'Neha Verma' });
    await declinePoolRequest(hostedId, 'host-1', 'rider-2');
    target = latestPools.find((p) => p.poolId === hostedId);
    expect(target?.pendingRequests?.length).toBe(0);

    await requestPoolSeat(hostedId, { uid: 'rider-1', displayName: 'Kavya Rao' });
    await approvePoolRequest(hostedId, 'host-1', 'rider-1');
    target = latestPools.find((p) => p.poolId === hostedId);
    expect(target?.members.some((m) => m.uid === 'rider-1')).toBe(true);

    await setPoolDailyStatus(hostedId, 'rider-1', 'delayed');
    expect(latestDaily[hostedId]?.['rider-1']).toBe('delayed');

    let latestMessages: { body: string }[] = [];
    const unsubChat = subscribePoolMessages(hostedId, (msgs) => {
      latestMessages = msgs;
    });
    await sendPoolMessage(hostedId, { uid: 'rider-1', displayName: 'Kavya Rao' }, 'At Gate 4 now');
    expect(latestMessages).toHaveLength(1);
    expect(latestMessages[0]?.body).toBe('At Gate 4 now');
    unsubChat();

    await leavePool(hostedId, 'rider-1');
    target = latestPools.find((p) => p.poolId === hostedId);
    expect(target?.members.some((m) => m.uid === 'rider-1')).toBe(false);

    await completePool(hostedId, 'host-1');
    expect(latestPools.some((p) => p.poolId === hostedId)).toBe(false);

    unsub();
  });
});
