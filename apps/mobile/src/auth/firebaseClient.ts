import { Platform } from 'react-native';
import Constants from 'expo-constants';
import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  GoogleAuthProvider as WebGoogleAuthProvider,
  RecaptchaVerifier,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signInWithPopup,
  signInWithRedirect,
  updateProfile,
  type UserCredential
} from 'firebase/auth';
import { getFirebaseAuth, isFirebaseConfigured } from '../firebase/client';

export interface PhoneOtpSession {
  confirm(code: string): Promise<{ user: { getIdToken(): Promise<string> } }>;
}

export interface PhoneOtpProvider {
  sendOtp(phoneE164: string): Promise<PhoneOtpSession | null>;
}

export interface GoogleAuthProvider {
  signIn(): Promise<{ user: { getIdToken(): Promise<string> } }>;
}

export class FirebaseOtpUnavailableError extends Error {
  constructor(message = 'Firebase sign-in is not configured for this build') {
    super(message);
    this.name = 'FirebaseOtpUnavailableError';
  }
}

export class GoogleRedirectStartedError extends Error {
  constructor() {
    super('Redirecting to Google sign-in...');
    this.name = 'GoogleRedirectStartedError';
  }
}

export type FirebaseAuthFailureKind =
  | 'unavailable'
  | 'denied'
  | 'expired'
  | 'network'
  | 'invalid'
  | 'retry';

export function classifyFirebaseAuthError(error: unknown): FirebaseAuthFailureKind {
  if (error instanceof FirebaseOtpUnavailableError) return 'unavailable';
  if (!(error instanceof Error) && typeof error !== 'object') return 'retry';

  const code =
    typeof (error as { code?: unknown }).code === 'string'
      ? (error as { code: string }).code
      : '';

  if (
    code.includes('network') ||
    code === 'auth/network-request-failed' ||
    code === 'auth/timeout' ||
    code === 'auth/too-many-requests'
  ) {
    return 'network';
  }
  if (
    error instanceof Error &&
    (error.message.toLowerCase().includes('network') ||
      error.message.toLowerCase().includes('fetch') ||
      error.message.toLowerCase().includes('failed to fetch'))
  ) {
    return 'network';
  }
  if (
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request' ||
    code === 'auth/user-cancelled' ||
    code === 'auth/unauthorized-domain' ||
    code === 'SIGN_IN_CANCELLED' ||
    code === '-5'
  ) {
    return 'denied';
  }
  if (
    code === 'auth/code-expired' ||
    code === 'auth/session-expired' ||
    code === 'auth/invalid-verification-code'
  ) {
    return 'expired';
  }
  if (
    code === 'auth/invalid-phone-number' ||
    code === 'auth/missing-phone-number' ||
    code === 'auth/captcha-check-failed' ||
    code === 'auth/invalid-recaptcha-token' ||
    code === 'auth/invalid-email' ||
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found' ||
    code === 'auth/weak-password'
  ) {
    return 'invalid';
  }
  return 'retry';
}

export function firebaseAuthFailureMessage(kind: FirebaseAuthFailureKind): string {
  switch (kind) {
    case 'unavailable':
      return 'Secure sign-in is not available for this build. Check Firebase provider configuration.';
    case 'denied':
      return 'Sign-in was denied or cancelled. Retry when you are ready.';
    case 'expired':
      return 'The code is invalid or expired. Request a new code.';
    case 'network':
      return 'Network error or rate limit reached. Check connection and retry.';
    case 'invalid':
      return 'Check your credentials or phone number and try again.';
    default:
      return 'Sign-in could not be completed. Please retry.';
  }
}

export function firebaseAuthErrorDetail(error: unknown): string {
  if (error instanceof FirebaseOtpUnavailableError) {
    return error.message;
  }
  const code =
    typeof (error as { code?: unknown })?.code === 'string'
      ? (error as { code: string }).code
      : '';
  const host =
    typeof window !== 'undefined' && window.location?.hostname
      ? window.location.hostname
      : 'this domain';

  switch (code) {
    case 'auth/unauthorized-domain':
      return `Domain "${host}" is not authorized in Firebase Console -> Authentication -> Settings -> Authorized domains.`;
    case 'auth/billing-not-enabled':
      return 'Phone SMS requires Firebase Blaze billing or a test phone number in Firebase Console -> Authentication -> Sign-in method -> Phone.';
    case 'auth/operation-not-allowed':
      return 'Enable this sign-in provider in Firebase Console -> Authentication -> Sign-in method.';
    case 'auth/captcha-check-failed':
    case 'auth/invalid-app-credential':
      return `reCAPTCHA check failed on "${host}". Add this domain to Firebase Authorized domains and retry.`;
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a minute or use a Firebase test phone number.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Switch to Sign in.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters.';
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Try again or create a new account.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in window was closed before completing.';
    case 'auth/invalid-phone-number':
      return 'Enter a valid 10-digit Indian mobile number (or full +country code).';
    case 'auth/invalid-verification-code':
      return 'That 6-digit OTP is incorrect. Check the code and try again.';
    default: {
      const base = firebaseAuthFailureMessage(classifyFirebaseAuthError(error));
      return code ? `${base} (${code})` : base;
    }
  }
}

export async function signInWithEmailAccount(
  email: string,
  password: string
): Promise<UserCredential> {
  if (!isFirebaseConfigured()) {
    throw new FirebaseOtpUnavailableError();
  }
  const auth = getFirebaseAuth();
  return signInWithEmailAndPassword(auth, email.trim(), password);
}

export async function createEmailAccount(
  email: string,
  password: string,
  displayName: string
): Promise<UserCredential> {
  if (!isFirebaseConfigured()) {
    throw new FirebaseOtpUnavailableError();
  }
  const auth = getFirebaseAuth();
  const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const cleanName = displayName.trim();
  if (cleanName.length > 0) {
    await updateProfile(credential.user, { displayName: cleanName });
  }
  return credential;
}

export async function completeWebGoogleRedirect(): Promise<UserCredential | null> {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || !isFirebaseConfigured()) {
    return null;
  }
  try {
    return await getRedirectResult(getFirebaseAuth());
  } catch {
    return null;
  }
}

function resolveWebClientId(): string | undefined {
  const extra = Constants.expoConfig?.extra as { firebaseWebClientId?: string } | undefined;
  const id = extra?.firebaseWebClientId?.trim();
  if (!id || id.startsWith('<YOUR_')) return undefined;
  return id;
}

export function createFirebaseGoogleProvider(): GoogleAuthProvider {
  return {
    async signIn(): Promise<{ user: { getIdToken(): Promise<string> } }> {
      if (!isFirebaseConfigured()) {
        throw new FirebaseOtpUnavailableError();
      }
      const auth = getFirebaseAuth();

      if (Platform.OS !== 'web') {
        try {
          const { GoogleSignin } = await import('@react-native-google-signin/google-signin');
          const webClientId = resolveWebClientId();
          GoogleSignin.configure(webClientId ? { webClientId } : undefined);
          await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
          const signInResponse = await GoogleSignin.signIn();
          const idToken = signInResponse.data?.idToken;
          if (!idToken) {
            throw Object.assign(new Error('Google sign-in did not return an ID token'), {
              code: 'auth/user-cancelled'
            });
          }
          return signInWithCredential(auth, WebGoogleAuthProvider.credential(idToken));
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          if (msg.includes('RNGoogleSignin') || msg.includes('TurboModule')) {
            throw new FirebaseOtpUnavailableError(
              'Google Sign-In requires the standalone Android APK or Web app (not Expo Go). Use Email sign-in here.'
            );
          }
          throw err;
        }
      }

      if (typeof window === 'undefined') {
        throw new FirebaseOtpUnavailableError();
      }

      const provider = new WebGoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });

      // Call signInWithPopup immediately inside the user click gesture (no prior await)
      try {
        return await signInWithPopup(auth, provider);
      } catch (error) {
        const code =
          typeof (error as { code?: unknown }).code === 'string'
            ? (error as { code: string }).code
            : '';
        if (
          code === 'auth/popup-blocked' ||
          code === 'auth/operation-not-supported-in-this-environment'
        ) {
          await signInWithRedirect(auth, provider);
          throw new GoogleRedirectStartedError();
        }
        throw error;
      }
    }
  };
}

let activeRecaptchaVerifier: RecaptchaVerifier | null = null;

function resetWebRecaptcha(containerId: string): void {
  if (activeRecaptchaVerifier) {
    try {
      activeRecaptchaVerifier.clear();
    } catch {
      // Ignore cleanup errors
    }
    activeRecaptchaVerifier = null;
  }
  if (typeof document !== 'undefined') {
    let container = document.getElementById(containerId);
    if (!container) {
      container = document.createElement('div');
      container.id = containerId;
      document.body.appendChild(container);
    } else {
      container.innerHTML = '';
    }
  }
}

export function createFirebaseOtpProvider(recaptchaContainerId?: string): PhoneOtpProvider {
  return {
    async sendOtp(phoneE164: string): Promise<PhoneOtpSession | null> {
      if (!isFirebaseConfigured()) {
        throw new FirebaseOtpUnavailableError();
      }

      if (Platform.OS !== 'web') {
        try {
          const nativeAuthModule = await import('@react-native-firebase/auth');
          const rnfbAuth =
            typeof nativeAuthModule.getAuth === 'function'
              ? nativeAuthModule.getAuth()
              : (
                  nativeAuthModule as unknown as {
                    default?: () => ReturnType<typeof nativeAuthModule.getAuth>;
                  }
                ).default?.();
          if (!rnfbAuth) {
            throw new FirebaseOtpUnavailableError(
              'Phone OTP requires the standalone Android APK or Web app (not Expo Go). Use Email sign-in here.'
            );
          }
          const confirmation = await nativeAuthModule.signInWithPhoneNumber(rnfbAuth, phoneE164);
          return {
            async confirm(code: string) {
              const cred = await confirmation.confirm(code);
              if (!cred?.user) {
                throw Object.assign(new Error('Phone code verification failed'), {
                  code: 'auth/invalid-verification-code'
                });
              }
              const idToken = await cred.user.getIdToken();
              return {
                user: {
                  getIdToken: async () => idToken
                }
              };
            }
          };
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          if (msg.includes('RNFB') || msg.includes('native module') || msg.includes('TurboModule')) {
            throw new FirebaseOtpUnavailableError(
              'Phone OTP requires the standalone Android APK or Web app (not Expo Go). Use Email sign-in here.'
            );
          }
          throw err;
        }
      }

      if (typeof window === 'undefined' || !recaptchaContainerId) {
        throw new FirebaseOtpUnavailableError();
      }
      const auth = getFirebaseAuth();
      resetWebRecaptcha(recaptchaContainerId);
      activeRecaptchaVerifier = new RecaptchaVerifier(auth, recaptchaContainerId, {
        size: 'invisible'
      });
      return signInWithPhoneNumber(auth, phoneE164, activeRecaptchaVerifier);
    }
  };
}
