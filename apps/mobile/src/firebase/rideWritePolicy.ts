import Constants from 'expo-constants';

export function getClientRideWriteDisabledMessage(appMode: unknown): string {
  return appMode === 'demo'
    ? 'Ride and safety writes are disabled when APP_MODE is set to demo.'
    : 'Client ride writes are enabled.';
}

export function isClientRideWritesEnabled(appMode?: unknown): boolean {
  const mode =
    appMode !== undefined
      ? appMode
      : ((Constants.expoConfig?.extra ?? {}) as Record<string, unknown>).appMode;
  return mode !== 'demo';
}

export function assertClientRideWritesDisabled(): void {
  const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, unknown>;
  if (extra.appMode === 'demo') {
    throw new Error(getClientRideWriteDisabledMessage(extra.appMode));
  }
}
