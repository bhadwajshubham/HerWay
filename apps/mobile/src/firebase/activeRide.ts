import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

const ACTIVE_RIDE_KEY = 'herway_active_ride_id';
const ACTIVE_PIN_PREFIX = 'herway_active_pin_';
let memoryRideId: string | null = null;
const memoryPins = new Map<string, string>();
const activeRideListeners = new Set<(rideId: string | null) => void>();

export function subscribeActiveRideId(listener: (rideId: string | null) => void): () => void {
  activeRideListeners.add(listener);
  return () => {
    activeRideListeners.delete(listener);
  };
}

export async function setActiveRidePin(rideId: string, pin: string): Promise<void> {
  memoryPins.set(rideId, pin);
  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(`${ACTIVE_PIN_PREFIX}${rideId}`, pin);
    }
  } catch {
    // Ignore storage errors
  }
}

export function getActiveRidePin(rideId: string): string {
  const cached = memoryPins.get(rideId);
  if (cached) return cached;
  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
      const value = window.localStorage.getItem(`${ACTIVE_PIN_PREFIX}${rideId}`) ?? '';
      if (value) memoryPins.set(rideId, value);
      return value;
    }
  } catch {
    // Ignore storage errors
  }
  return '';
}

export async function setActiveRideId(rideId: string | null): Promise<void> {
  memoryRideId = rideId;
  for (const listener of activeRideListeners) {
    listener(rideId);
  }
  try {
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.localStorage) {
        if (rideId) {
          window.localStorage.setItem(ACTIVE_RIDE_KEY, rideId);
        } else {
          window.localStorage.removeItem(ACTIVE_RIDE_KEY);
        }
      }
      return;
    }
    if (rideId) {
      await SecureStore.setItemAsync(ACTIVE_RIDE_KEY, rideId);
    } else {
      await SecureStore.deleteItemAsync(ACTIVE_RIDE_KEY);
    }
  } catch {
    // Keep in-memory fallback if storage is unavailable
  }
}

export async function getActiveRideId(): Promise<string | null> {
  if (memoryRideId) return memoryRideId;
  try {
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.localStorage) {
        const value = window.localStorage.getItem(ACTIVE_RIDE_KEY);
        if (value) memoryRideId = value;
        return value;
      }
      return memoryRideId;
    }
    const stored = await SecureStore.getItemAsync(ACTIVE_RIDE_KEY);
    if (stored) memoryRideId = stored;
    return stored;
  } catch {
    return memoryRideId;
  }
}
