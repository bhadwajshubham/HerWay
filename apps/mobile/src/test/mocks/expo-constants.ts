// expo-constants mock for testing
const extra: Record<string, unknown> = {
  firebaseWebApiKey: 'test-api-key',
  firebaseAuthDomain: 'test-project.firebaseapp.com',
  firebaseProjectId: 'test-project',
  firebaseAppId: '1:123456789:web:abcdef',
  apiUrl: undefined
};

export const expoConfig: { extra: Record<string, unknown>; hostUri?: string } = { extra };
export default { expoConfig };