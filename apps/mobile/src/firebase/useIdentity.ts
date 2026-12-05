import { useEffect, useState } from 'react';
import { getStoredDisplayName, subscribeStoredDisplayName } from '../auth/firebaseClient';
import { useAuth } from './useAuth';

export interface Identity {
  uid: string;
  displayName: string;
  email: string | null;
  photoURL: string | null;
  ready: boolean;
  error: string | null;
}

export function formatNameFromEmail(email: string): string {
  const local = email.split('@')[0]?.trim() ?? '';
  if (!local) return 'HerWay member';
  const words = local
    .split(/[._-]+/)
    .map((part) => part.replace(/\d+/g, '').trim())
    .filter(Boolean);
  if (words.length === 0) return local;
  return words
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

export function resolveFullDisplayName(
  user: {
    uid?: string;
    displayName?: string | null;
    email?: string | null;
    phoneNumber?: string | null;
  } | null,
  storedOverride = ''
): string {
  if (!user) return 'Guest';
  const cleanedOverride = storedOverride.trim().replace(/\s+/g, ' ');
  if (cleanedOverride.length >= 2) return cleanedOverride;
  if (user.displayName && user.displayName.trim().length > 0) {
    return user.displayName.trim().replace(/\s+/g, ' ');
  }
  if (user.email) {
    return formatNameFromEmail(user.email);
  }
  if (user.phoneNumber && user.phoneNumber.trim().length > 0) {
    return user.phoneNumber.trim();
  }
  return 'HerWay member';
}

export function useIdentity(): Identity {
  const { user, loading, error } = useAuth();
  const [, setVersion] = useState(0);

  useEffect(() => {
    return subscribeStoredDisplayName(() => setVersion((v) => v + 1));
  }, []);

  const storedOverride = getStoredDisplayName(user?.uid);

  return {
    uid: user?.uid ?? '',
    displayName: resolveFullDisplayName(user, storedOverride),
    email: user?.email ?? null,
    photoURL: user?.photoURL ?? null,
    ready: !loading && Boolean(user),
    error
  };
}
