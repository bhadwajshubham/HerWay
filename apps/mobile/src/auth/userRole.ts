import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import type { UserRole } from '@herway/shared';

const ROLE_KEY_GLOBAL = 'herway:user_role:active';
const ROLE_KEY_PREFIX = 'herway:user_role:';
const roleListeners = new Set<() => void>();

function readRoleFromStorage(uid?: string): UserRole {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.localStorage) {
    return 'rider';
  }
  try {
    if (uid) {
      const scoped = window.localStorage.getItem(`${ROLE_KEY_PREFIX}${uid}`);
      if (scoped === 'captain' || scoped === 'rider') return scoped;
    }
    const active = window.localStorage.getItem(ROLE_KEY_GLOBAL);
    return active === 'captain' ? 'captain' : 'rider';
  } catch {
    return 'rider';
  }
}

export function getStoredUserRole(uid?: string): UserRole {
  return readRoleFromStorage(uid);
}

export function setStoredUserRole(role: UserRole, uid?: string): void {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(ROLE_KEY_GLOBAL, role);
      if (uid) {
        window.localStorage.setItem(`${ROLE_KEY_PREFIX}${uid}`, role);
      }
    } catch {
      // Ignore storage failures safely
    }
  }
  for (const listener of roleListeners) {
    listener();
  }
}

export function useUserRole(uid?: string): UserRole {
  const [role, setRole] = useState<UserRole>(() => readRoleFromStorage(uid));

  useEffect(() => {
    setRole(readRoleFromStorage(uid));
    const onUpdate = () => setRole(readRoleFromStorage(uid));
    roleListeners.add(onUpdate);
    return () => {
      roleListeners.delete(onUpdate);
    };
  }, [uid]);

  return role;
}
