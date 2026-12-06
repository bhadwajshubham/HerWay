import { beforeEach, describe, expect, it, vi } from 'vitest';

const setDocMock = vi.fn();

vi.mock('./client', () => ({
  getFirestoreDb: () => ({ mocked: true })
}));

vi.mock('firebase/firestore', () => ({
  addDoc: vi.fn(),
  collection: vi.fn((_db, name) => ({ path: name })),
  doc: vi.fn((colOrDb, ...segments) => ({
    id: `mock-doc-${Math.random().toString(36).slice(2, 8)}`,
    segments
  })),
  limit: vi.fn(),
  onSnapshot: vi.fn(() => () => undefined),
  orderBy: vi.fn(),
  query: vi.fn(),
  runTransaction: vi.fn(),
  serverTimestamp: vi.fn(() => Date.now()),
  setDoc: (...args: unknown[]) => setDocMock(...args),
  Timestamp: class MockTimestamp {
    toMillis() {
      return Date.now();
    }
  },
  where: vi.fn()
}));

import {
  acceptRide,
  advanceRide,
  cancelRide,
  confirmRidePayment,
  createRide,
  selectRidePayment,
  subscribeCaptainRides,
  subscribeOpenRides,
  subscribeRiderPin,
  type RideWithPin
} from './rides';
import { publishLiveLocation, subscribeLiveLocation, type LiveFix } from './liveLocation';

describe('ride booking, captain accept, PIN, GPS & payment edge cases (demo fallback)', () => {
  beforeEach(() => {
    setDocMock.mockReset();
    setDocMock.mockRejectedValue(
      Object.assign(new Error('Missing or insufficient permissions'), {
        code: 'permission-denied'
      })
    );
  });

  it('runs the full Rider -> Captain -> PIN -> GPS -> Complete -> Pay lifecycle', async () => {
    const rideId = await createRide(
      { uid: 'rider-1', displayName: 'Meera Nair' },
      {
        riderName: 'Meera Nair',
        pickup: 'Mindspace Gate 4',
        dropoff: 'RGIA Airport',
        pickupPoint: { lat: 17.4435, lng: 78.3772 },
        dropoffPoint: { lat: 17.2403, lng: 78.4294 },
        rideCategory: 'standard',
        seats: 1,
        womenOnly: true,
        safeStepWait: true,
        privacyDrop: false,
        vibePreset: 'quiet',
        notifyFamily: true
      }
    );

    expect(rideId.startsWith('demo-ride-')).toBe(true);

    let capturedPin = '';
    const unsubPin = subscribeRiderPin(rideId, (pin) => {
      capturedPin = pin;
    });
    expect(capturedPin).toMatch(/^\d{4}$/);

    let openList: RideWithPin[] = [];
    const unsubOpen = subscribeOpenRides((rides) => {
      openList = rides;
    });
    expect(openList.some((r) => r.rideId === rideId && r.status === 'SEARCHING')).toBe(true);

    const captain = {
      uid: 'captain-1',
      displayName: 'Ananya Sharma',
      vehicle: 'White Swift Dzire',
      plate: 'TS09 EW 615M',
      rating: 4.95,
      womenCaptain: true as const
    };
    await acceptRide(rideId, captain);

    // Double accept is blocked
    await expect(acceptRide(rideId, captain)).rejects.toThrow(/already accepted/i);

    let captainList: RideWithPin[] = [];
    const unsubCap = subscribeCaptainRides('captain-1', (rides) => {
      captainList = rides;
    });
    expect(captainList.some((r) => r.rideId === rideId && r.status === 'DRIVER_ACCEPTED')).toBe(true);

    // Unauthorized actor cannot advance
    await expect(advanceRide(rideId, 'DRIVER_ACCEPTED', 'other-cap')).rejects.toThrow(
      /Only the assigned captain/i
    );

    // Mark arrived
    const arrivedStatus = await advanceRide(rideId, 'DRIVER_ACCEPTED', 'captain-1');
    expect(arrivedStatus).toBe('ARRIVED');

    // Short / invalid PIN rejected before IN_TRANSIT
    await expect(advanceRide(rideId, 'ARRIVED', 'captain-1', '12')).rejects.toThrow(/4-digit Start PIN/i);
    const wrongPin = capturedPin === '9999' ? '1111' : '9999';
    await expect(advanceRide(rideId, 'ARRIVED', 'captain-1', wrongPin)).rejects.toThrow(
      /Invalid 4-digit Start PIN/i
    );

    // Valid PIN starts trip
    const transitStatus = await advanceRide(rideId, 'ARRIVED', 'captain-1', capturedPin);
    expect(transitStatus).toBe('IN_TRANSIT');

    // Live GPS broadcast works on demo rides without Firestore errors
    let latestFix: LiveFix | null = null;
    const unsubGps = subscribeLiveLocation(rideId, (fix) => {
      latestFix = fix;
    });
    await publishLiveLocation(rideId, { lat: 17.41, lng: 78.39 });
    expect(latestFix).not.toBeNull();
    expect((latestFix as LiveFix | null)?.point.lat).toBeCloseTo(17.41);

    // Complete trip
    const completedStatus = await advanceRide(rideId, 'IN_TRANSIT', 'captain-1');
    expect(completedStatus).toBe('COMPLETED');

    // Cannot cancel after completion
    await expect(cancelRide(rideId, 'rider-1')).rejects.toThrow(/already closed/i);

    // Payment flow + wrong captain check
    await expect(confirmRidePayment(rideId, 'other-cap')).rejects.toThrow(
      /Only the assigned captain/i
    );
    await selectRidePayment(rideId, 'rider-1', 'UPI');
    await confirmRidePayment(rideId, 'captain-1');
    expect(captainList.find((r) => r.rideId === rideId)?.paymentStatus).toBe('PAID');

    unsubPin();
    unsubOpen();
    unsubCap();
    unsubGps();
  });
});
