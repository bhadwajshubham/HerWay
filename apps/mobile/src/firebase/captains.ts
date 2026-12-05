import { doc, getDoc, setDoc } from 'firebase/firestore';
import type { Captain } from '@herway/shared';
import { getFirestoreDb } from './client';

const PROFILES = 'captainProfiles';

export interface CaptainProfileInput {
  displayName: string;
  photoURL?: string | null;
  vehicle: string;
  plate: string;
}

export async function ensureCaptainProfile(
  uid: string,
  input: CaptainProfileInput
): Promise<Captain> {
  const db = getFirestoreDb();
  const ref = doc(db, PROFILES, uid);
  const captain: Captain = {
    uid,
    displayName: input.displayName.trim(),
    ...(input.photoURL ? { photoURL: input.photoURL.trim() } : {}),
    vehicle: input.vehicle.trim(),
    plate: input.plate.trim().toUpperCase(),
    rating: 5,
    womenCaptain: true
  };
  await setDoc(ref, { ...captain, updatedAt: Date.now() }, { merge: true });
  return captain;
}

export async function getCaptainProfile(uid: string): Promise<Captain | null> {
  const db = getFirestoreDb();
  const snapshot = await getDoc(doc(db, PROFILES, uid));
  if (!snapshot.exists()) return null;
  const data = snapshot.data();
  return {
    uid,
    displayName: String(data.displayName ?? ''),
    ...(typeof data.photoURL === 'string' && data.photoURL ? { photoURL: data.photoURL } : {}),
    vehicle: String(data.vehicle ?? ''),
    plate: String(data.plate ?? ''),
    rating: Number(data.rating ?? 5),
    womenCaptain: true
  };
}
