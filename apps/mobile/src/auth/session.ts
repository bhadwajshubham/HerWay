import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

const TOKEN_KEY = 'herway.firebase.idToken';

export async function saveFirebaseIdToken(idToken: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(TOKEN_KEY, idToken);
      }
    } catch {
      // Ignore storage quota / private-mode restrictions on web
    }
    return;
  }
  await SecureStore.setItemAsync(TOKEN_KEY, idToken);
}

export async function readFirebaseIdToken(): Promise<string | null> {
  if (Platform.OS === 'web') {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem(TOKEN_KEY);
      }
    } catch {
      return null;
    }
    return null;
  }
  return SecureStore.getItemAsync(TOKEN_KEY);
}

export async function clearFirebaseIdToken(): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(TOKEN_KEY);
      }
    } catch {
      // Ignore storage errors on web
    }
    return;
  }
  await SecureStore.deleteItemAsync(TOKEN_KEY);
}
