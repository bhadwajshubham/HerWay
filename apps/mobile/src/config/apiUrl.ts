import Constants from 'expo-constants';
import { Platform } from 'react-native';

function normalizeApiUrl(value: string): string {
  const url = new URL(value.trim());
  if (
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    url.username ||
    url.password
  ) {
    throw new Error('API_URL must be an HTTP(S) origin without credentials or a path');
  }
  return url.origin;
}

export function getApiUrl(): string {
  const configured = Constants.expoConfig?.extra?.apiUrl;
  if (typeof configured === 'string' && configured.trim().length > 0) {
    return normalizeApiUrl(configured);
  }
  if (
    typeof window !== 'undefined' &&
    window.location?.origin &&
    !window.location.origin.includes(':8081')
  ) {
    return normalizeApiUrl(window.location.origin);
  }

  const hostUri = Constants.expoConfig?.hostUri;
  if (typeof hostUri === 'string' && hostUri.trim().length > 0) {
    const hostUrl = new URL(hostUri.includes('://') ? hostUri : `http://${hostUri.trim()}`);
    const hostname = hostUrl.hostname.toLowerCase();
    if (
      Platform.OS !== 'web' &&
      (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]')
    ) {
      throw new Error(
        'API_URL must point to a host reachable from this device; localhost refers to the device itself'
      );
    }
    return `${hostUrl.protocol === 'https:' ? 'https:' : 'http:'}//${hostUrl.hostname}:3000`;
  }

  throw new Error('API_URL is not configured. Set API_URL to a reachable HerWay API base URL.');
}
