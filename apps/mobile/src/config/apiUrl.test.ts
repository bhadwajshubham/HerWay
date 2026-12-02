import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expoConfig } from '../test/mocks/expo-constants';
import { getApiUrl } from './apiUrl';

describe('getApiUrl', () => {
  beforeEach(() => {
    delete expoConfig.extra.apiUrl;
    delete expoConfig.hostUri;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses the explicitly configured API URL without trailing slashes', () => {
    expoConfig.extra.apiUrl = 'https://api.herway.example/';

    expect(getApiUrl()).toBe('https://api.herway.example');
  });

  it('derives the API host from Expo Go on a LAN address', () => {
    expoConfig.hostUri = '192.168.1.42:8081';
    vi.stubGlobal('window', undefined);

    expect(getApiUrl()).toBe('http://192.168.1.42:3000');
  });

  it('requires explicit configuration when no reachable host is available', () => {
    vi.stubGlobal('window', undefined);

    expect(() => getApiUrl()).toThrow('API_URL is not configured');
  });

  it('rejects non-HTTP API URLs', () => {
    expoConfig.extra.apiUrl = 'ftp://api.herway.example';

    expect(() => getApiUrl()).toThrow('API_URL must be an HTTP(S) origin');
  });

  it('rejects API URLs with a path that would duplicate API route prefixes', () => {
    expoConfig.extra.apiUrl = 'https://api.herway.example/v1';

    expect(() => getApiUrl()).toThrow('API_URL must be an HTTP(S) origin');
  });
});
