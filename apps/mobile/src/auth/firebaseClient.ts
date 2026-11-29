import { Platform } from 'react-native';
import Constants from 'expo-constants';
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider as WebGoogleAuthProvider,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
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
  const code =
    typeof (error as { code?: unknown })?.code === 'string'
      ? (error as { code: string }).code
      : '';
  switch (code) {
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
    case 'auth/operation-not-allowed':
      return 'Enable this provider in Firebase Console -> Authentication -> Sign-in method.';
    default:
      return firebaseAuthFailureMessage(classifyFirebaseAuthError(error));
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
      }

      if (typeof window === 'undefined') {
        throw new FirebaseOtpUnavailableError();
      }
      const { signInWithPopup, signInWithRedirect, getRedirectResult } = await import(
        'firebase/auth'
      );

      const redirectResult = await getRedirectResult(auth);
      if (redirectResult) return redirectResult;

      try {
        return await signInWithPopup(auth, new WebGoogleAuthProvider());
      } catch (error) {
        const code =
          typeof (error as { code?: unknown }).code === 'string'
            ? (error as { code: string }).code
            : '';
        if (code === 'auth/popup-blocked' || code === 'auth/cancelled-popup-request') {
          await signInWithRedirect(auth, new WebGoogleAuthProvider());
          throw new Error('Google sign-in redirect started');
        }
        throw error;
      }
    }
  };
}

export function createFirebaseOtpProvider(recaptchaContainerId?: string): PhoneOtpProvider {
  return {
    async sendOtp(phoneE164: string): Promise<PhoneOtpSession | null> {
      if (!isFirebaseConfigured()) {
        throw new FirebaseOtpUnavailableError();
      }

      if (Platform.OS !== 'web') {
        const nativeAuthModule = await import('@react-native-firebase/auth');
        const rnfbAuth =
          typeof nativeAuthModule.getAuth === 'function'
            ? nativeAuthModule.getAuth()
            : (nativeAuthModule as unknown as { default?: () => ReturnType<typeof nativeAuthModule.getAuth> }).default?.();
        if (!rnfbAuth) {
          throw new FirebaseOtpUnavailableError();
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
      }

      if (typeof window === 'undefined' || !recaptchaContainerId) {
        throw new FirebaseOtpUnavailableError();
      }
      const auth = getFirebaseAuth();
      const { RecaptchaVerifier } = await import('firebase/auth');
      if (typeof document !== 'undefined' && !document.getElementById(recaptchaContainerId)) {
        const container = document.createElement('div');
        container.id = recaptchaContainerId;
        document.body.appendChild(container);
      }
      const verifier = new RecaptchaVerifier(auth, recaptchaContainerId, { size: 'invisible' });
      return signInWithPhoneNumber(auth, phoneE164, verifier);
    }
  };
}