import { doc, onSnapshot, setDoc, type Unsubscribe } from 'firebase/firestore';
import type { GeoPoint } from '@herway/shared';
import { getFirestoreDb } from './client';
import { assertClientRideWritesDisabled } from './rideWritePolicy';

const LIVE = 'liveLocation';
const CURRENT = 'current';

export interface LiveFix {
  point: GeoPoint;
  updatedAt: number;
}

const DEMO_LOCATION_KEY = 'herway_demo_location_v1';
const demoLocationMap = new Map<string, LiveFix>();
const demoLocationListeners = new Set<() => void>();

function loadDemoLocations(): void {
  if (demoLocationMap.size > 0 || typeof window === 'undefined' || !window.localStorage) return;
  try {
    const raw = window.localStorage.getItem(DEMO_LOCATION_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, LiveFix>;
    if (!parsed || typeof parsed !== 'object') return;
    for (const [id, fix] of Object.entries(parsed)) {
      if (fix?.point && typeof fix.updatedAt === 'number') {
        demoLocationMap.set(id, fix);
      }
    }
  } catch {
    // Ignore storage read errors
  }
}

function saveDemoLocations(): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const serialized = Object.fromEntries(demoLocationMap.entries());
      window.localStorage.setItem(DEMO_LOCATION_KEY, JSON.stringify(serialized));
    } catch {
      // Ignore storage write errors
    }
  }
  for (const listener of demoLocationListeners) {
    listener();
  }
}

export async function publishLiveLocation(rideId: string, point: GeoPoint): Promise<void> {
  assertClientRideWritesDisabled();
  if (rideId.startsWith('demo-ride-')) {
    loadDemoLocations();
    demoLocationMap.set(rideId, { point, updatedAt: Date.now() });
    saveDemoLocations();
    return;
  }
  const db = getFirestoreDb();
  await setDoc(doc(db, 'rideRequests', rideId, LIVE, CURRENT), {
    lat: point.lat,
    lng: point.lng,
    updatedAt: Date.now()
  });
}

export function subscribeLiveLocation(
  rideId: string,
  onChange: (fix: LiveFix | null) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  if (rideId.startsWith('demo-ride-')) {
    loadDemoLocations();
    const emit = () => onChange(demoLocationMap.get(rideId) ?? null);
    emit();
    demoLocationListeners.add(emit);
    return () => {
      demoLocationListeners.delete(emit);
    };
  }
  const db = getFirestoreDb();
  return onSnapshot(
    doc(db, 'rideRequests', rideId, LIVE, CURRENT),
    (snapshot) => {
      if (!snapshot.exists()) {
        onChange(null);
        return;
      }
      const data = snapshot.data();
      onChange({
        point: { lat: Number(data.lat), lng: Number(data.lng) },
        updatedAt: Number(data.updatedAt)
      });
    },
    (error) => onError?.(error)
  );
}

export function watchDeviceLocation(
  onPoint: (point: GeoPoint) => void,
  onError?: (message: string) => void
): () => void {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    onError?.('Live location is not available on this device.');
    return () => undefined;
  }
  const watchId = navigator.geolocation.watchPosition(
    (position) => {
      onPoint({ lat: position.coords.latitude, lng: position.coords.longitude });
    },
    () => onError?.('Location permission was denied.'),
    { enableHighAccuracy: true, maximumAge: 2000, timeout: 10000 }
  );
  return () => navigator.geolocation.clearWatch(watchId);
}
