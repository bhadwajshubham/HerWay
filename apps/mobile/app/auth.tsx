import { useState } from 'react';
import { Platform, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ArrowRight, Check, Lock, Mail, Phone, ShieldCheck, UserRound } from 'lucide-react-native';
import {
  createEmailAccount,
  createFirebaseGoogleProvider,
  createFirebaseOtpProvider,
  firebaseAuthErrorDetail,
  firebaseAuthFailureMessage,
  signInWithEmailAccount
} from '../src/auth/firebaseClient';
import { PhoneE164Schema } from '@herway/shared';
import { theme } from '../src/theme';
import { SpringPressable } from '../src/components/SpringPressable';
import { StickyBottomNavigation } from '../src/components/StickyBottomNavigation';
import { ScreenHeader } from '../src/components/ScreenHeader';
import { saveFirebaseIdToken } from '../src/auth/session';
import { getApiUrl } from '../src/config/apiUrl';
import { useAuth } from '../src/firebase/useAuth';
import { useIdentity } from '../src/firebase/useIdentity';

function makeIdempotencyKey(): string {
  return `auth-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export default function AuthScreen() {
  const router = useRouter();
  const { signOutUser } = useAuth();
  const identity = useIdentity();

  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('+91');
  const [otp, setOtp] = useState('');
  const [status, setStatus] = useState('');
  const [isErrorStatus, setIsErrorStatus] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState<{
    confirm(code: string): Promise<{ user: { getIdToken(): Promise<string> } }>;
  } | null>(null);

  const verifyWithApiBestEffort = async (idToken: string): Promise<void> => {
    const apiUrl = getApiUrl();
    if (Platform.OS !== 'web' && (apiUrl.includes('127.0.0.1') || apiUrl.includes('localhost'))) {
      return;
    }
    try {
      const response = await fetch(`${apiUrl}/api/v1/auth/firebase/verify`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': makeIdempotencyKey() },
        body: JSON.stringify({ idToken })
      });
      if (response.status === 401 || response.status === 403) {
        throw Object.assign(new Error('Server denied the Firebase identity'), {
          code: 'auth/unauthorized-domain'
        });
      }
    } catch (error) {
      const code =
        typeof (error as { code?: unknown })?.code === 'string'
          ? (error as { code: string }).code
          : '';
      if (code === 'auth/unauthorized-domain') throw error;
    }
  };

  const completeSession = async (idToken: string): Promise<void> => {
    await saveFirebaseIdToken(idToken);
    await verifyWithApiBestEffort(idToken);
    setIsErrorStatus(false);
    setStatus('Signed in securely.');
    router.replace('/');
  };

  const submitEmailAuth = async () => {
    if (busy) return;
    if (!email.trim().includes('@') || password.length < 6) {
      setIsErrorStatus(true);
      setStatus('Enter a valid email and a password of at least 6 characters.');
      return;
    }
    if (mode === 'signup' && name.trim().length < 2) {
      setIsErrorStatus(true);
      setStatus('Enter your name to create your HerWay account.');
      return;
    }
    setStatus('');
    setIsErrorStatus(false);
    setBusy(true);
    try {
      const credential =
        mode === 'signup'
          ? await createEmailAccount(email, password, name)
          : await signInWithEmailAccount(email, password);
      const idToken = await credential.user.getIdToken();
      await completeSession(idToken);
    } catch (error) {
      setIsErrorStatus(true);
      setStatus(firebaseAuthErrorDetail(error));
    } finally {
      setBusy(false);
    }
  };

  const signInWithGoogle = async () => {
    if (busy) return;
    setStatus('');
    setIsErrorStatus(false);
    setBusy(true);
    try {
      const credential = await createFirebaseGoogleProvider().signIn();
      const idToken = await credential.user.getIdToken();
      await completeSession(idToken);
    } catch (error) {
      setIsErrorStatus(true);
      setStatus(firebaseAuthErrorDetail(error));
    } finally {
      setBusy(false);
    }
  };

  const sendOtp = async () => {
    if (busy) return;
    const phoneResult = PhoneE164Schema.safeParse(phone);
    if (!phoneResult.success) {
      setIsErrorStatus(true);
      setStatus(firebaseAuthFailureMessage('invalid'));
      return;
    }
    setStatus('');
    setIsErrorStatus(false);
    setBusy(true);
    try {
      const result = await createFirebaseOtpProvider('herway-recaptcha').sendOtp(phoneResult.data);
      setConfirmation(result);
      setIsErrorStatus(false);
      setStatus('Code sent securely');
    } catch (error) {
      setIsErrorStatus(true);
      setStatus(firebaseAuthErrorDetail(error));
    } finally {
      setBusy(false);
    }
  };

  const verifyOtp = async () => {
    if (!confirmation || busy) return;
    if (!/^[0-9]{6}$/.test(otp)) {
      setIsErrorStatus(true);
      setStatus(firebaseAuthFailureMessage('invalid'));
      return;
    }
    setStatus('Verifying...');
    setIsErrorStatus(false);
    setBusy(true);
    try {
      const credential = await confirmation.confirm(otp);
      const idToken = await credential.user.getIdToken();
      await completeSession(idToken);
    } catch (error) {
      setIsErrorStatus(true);
      setStatus(firebaseAuthErrorDetail(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        bounces={false}
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader badge="SIGN IN" tone="teal" />

        <View style={styles.heroBlock}>
          <View style={styles.brandRow}>
            <View style={styles.brandIcon}>
              <ShieldCheck size={20} color={theme.color.textOnAccent} strokeWidth={2.2} />
            </View>
            <Text style={styles.brandName}>HerWay</Text>
          </View>

          <Text style={styles.eyebrow}>WELCOME</Text>
          <Text style={styles.heroTitle}>
            Move with{`\n`}confidence.
          </Text>
        </View>

        {identity.ready ? (
          <View style={styles.signedInCard}>
            <Text style={styles.signedInTitle}>Signed in as {identity.displayName}</Text>
            <Text style={styles.signedInSub}>
              Verified session active for rides, captain dispatch, and SOS.
            </Text>
            <View style={styles.signedInActions}>
              <SpringPressable
                onPress={() => router.replace('/')}
                accessibilityRole="button"
                style={styles.primaryCtaInline}
              >
                <Text style={styles.primaryCtaText}>Continue to Home</Text>
              </SpringPressable>
              <SpringPressable
                onPress={() => void signOutUser()}
                accessibilityRole="button"
                style={styles.signOutBtn}
              >
                <Text style={styles.signOutText}>Sign out</Text>
              </SpringPressable>
            </View>
          </View>
        ) : null}

        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <Text accessibilityRole="header" style={styles.cardTitle}>
              {mode === 'signin' ? 'Sign in securely' : 'Create account'}
            </Text>
            <View style={styles.privatePill}>
              <Check size={13} color={theme.color.teal} strokeWidth={2.6} />
              <Text style={styles.privateText}>Private</Text>
            </View>
          </View>

          <View style={styles.modeRow}>
            <SpringPressable
              onPress={() => setMode('signin')}
              accessibilityRole="button"
              style={[styles.modeChip, mode === 'signin' && styles.modeChipActive]}
            >
              <Text style={[styles.modeText, mode === 'signin' && styles.modeTextActive]}>
                Sign in
              </Text>
            </SpringPressable>
            <SpringPressable
              onPress={() => setMode('signup')}
              accessibilityRole="button"
              style={[styles.modeChip, mode === 'signup' && styles.modeChipActive]}
            >
              <Text style={[styles.modeText, mode === 'signup' && styles.modeTextActive]}>
                Create account
              </Text>
            </SpringPressable>
          </View>

          {mode === 'signup' ? (
            <>
              <Text style={styles.fieldLabel}>FULL NAME</Text>
              <View style={styles.inputWrap}>
                <UserRound size={18} color={theme.color.teal} strokeWidth={2} />
                <TextInput
                  value={name}
                  onChangeText={setName}
                  placeholder="e.g. Ananya Sharma"
                  placeholderTextColor={theme.color.muted}
                  accessibilityLabel="Full name"
                  style={styles.inputField}
                />
              </View>
            </>
          ) : null}

          <Text style={[styles.fieldLabel, styles.fieldGap]}>EMAIL</Text>
          <View style={styles.inputWrap}>
            <Mail size={18} color={theme.color.teal} strokeWidth={2} />
            <TextInput
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="name@herway.app"
              placeholderTextColor={theme.color.muted}
              accessibilityLabel="Email address"
              style={styles.inputField}
            />
          </View>

          <Text style={[styles.fieldLabel, styles.fieldGap]}>PASSWORD</Text>
          <View style={styles.inputWrap}>
            <Lock size={18} color={theme.color.teal} strokeWidth={2} />
            <TextInput
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              placeholder="Minimum 6 characters"
              placeholderTextColor={theme.color.muted}
              accessibilityLabel="Password"
              style={styles.inputField}
            />
          </View>

          <SpringPressable
            onPress={() => void submitEmailAuth()}
            disabled={busy}
            accessibilityRole="button"
            style={({ pressed }) => [styles.primaryCta, (pressed || busy) && styles.pressed]}
          >
            <Text style={styles.primaryCtaText}>
              {busy
                ? 'Please wait...'
                : mode === 'signup'
                  ? 'Create verified account'
                  : 'Sign in with email'}
            </Text>
            <ArrowRight size={18} color={theme.color.textOnAccent} strokeWidth={2.2} />
          </SpringPressable>

          {Platform.OS === 'web' ? (
            <>
              <View style={styles.dividerRow}>
                <View style={styles.dividerLine} />
                <Text style={styles.dividerText}>or continue with</Text>
                <View style={styles.dividerLine} />
              </View>

              <SpringPressable
                onPress={() => void signInWithGoogle()}
                disabled={busy}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.googleBtn,
                  (pressed || busy) && styles.pressed,
                  pressed && styles.googleBtnPressed
                ]}
              >
                <View style={styles.googleBadge}>
                  <Text style={styles.googleBadgeText}>G</Text>
                </View>
                <Text style={styles.googleBtnText}>Continue with Google</Text>
              </SpringPressable>

              <Text style={[styles.fieldLabel, styles.fieldGap]}>MOBILE NUMBER (OTP)</Text>
              <View style={styles.inputWrap}>
                <Phone size={18} color={theme.color.teal} strokeWidth={2} />
                <TextInput
                  value={phone}
                  onChangeText={setPhone}
                  keyboardType="phone-pad"
                  placeholder="+91 98765 43210"
                  placeholderTextColor={theme.color.muted}
                  accessibilityLabel="Phone number in international format"
                  style={styles.inputField}
                />
              </View>

              {confirmation ? (
                <>
                  <Text style={[styles.fieldLabel, styles.fieldGap]}>6-DIGIT CODE</Text>
                  <TextInput
                    value={otp}
                    onChangeText={setOtp}
                    keyboardType="number-pad"
                    maxLength={6}
                    placeholder="••••••"
                    placeholderTextColor={theme.color.muted}
                    accessibilityLabel="One-time password"
                    style={styles.otpInput}
                  />
                </>
              ) : null}

              <SpringPressable
                onPress={() => void (confirmation ? verifyOtp() : sendOtp())}
                disabled={busy}
                accessibilityRole="button"
                style={({ pressed }) => [styles.secondaryCta, (pressed || busy) && styles.pressed]}
              >
                <Text style={styles.secondaryCtaText}>
                  {confirmation ? 'Verify OTP code' : 'Send OTP code'}
                </Text>
              </SpringPressable>
            </>
          ) : null}

          {status ? (
            <Text
              accessibilityRole="alert"
              style={[styles.statusText, isErrorStatus && styles.statusError]}
            >
              {status}
            </Text>
          ) : null}
        </View>
      </ScrollView>
      <StickyBottomNavigation />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.surface },
  scroll: { width: '100%' },
  content: {
    flexGrow: 1,
    paddingHorizontal: theme.layout.screenPadding,
    paddingTop: 16,
    paddingBottom: 112
  },
  heroBlock: { marginTop: 20, marginBottom: 18 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandIcon: {
    width: 38,
    height: 38,
    borderRadius: theme.radius.md,
    backgroundColor: theme.color.teal,
    alignItems: 'center',
    justifyContent: 'center'
  },
  brandName: {
    color: theme.color.white,
    fontSize: 20,
    fontFamily: theme.font.bold,
    letterSpacing: -0.3
  },
  eyebrow: {
    color: theme.color.teal,
    fontSize: 12,
    fontFamily: theme.font.bold,
    letterSpacing: 1,
    marginTop: 18
  },
  heroTitle: {
    color: theme.color.white,
    fontSize: 30,
    lineHeight: 36,
    fontFamily: theme.font.bold,
    letterSpacing: -0.6,
    marginTop: 6
  },
  signedInCard: {
    marginBottom: 14,
    borderRadius: theme.radius.xl,
    backgroundColor: theme.color.tealSoft,
    borderWidth: 1,
    borderColor: 'rgba(45, 212, 191, 0.35)',
    padding: 16
  },
  signedInTitle: { color: theme.color.white, fontSize: 16, fontFamily: theme.font.bold },
  signedInSub: {
    color: theme.color.muted,
    fontSize: 12,
    fontFamily: theme.font.regular,
    marginTop: 4
  },
  signedInActions: { flexDirection: 'row', gap: 10, marginTop: 12 },
  primaryCtaInline: {
    flex: 1,
    minHeight: 44,
    borderRadius: theme.radius.md,
    backgroundColor: theme.color.teal,
    alignItems: 'center',
    justifyContent: 'center'
  },
  signOutBtn: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surface,
    alignItems: 'center',
    justifyContent: 'center'
  },
  signOutText: { color: theme.color.white, fontSize: 13, fontFamily: theme.font.semibold },
  card: {
    borderRadius: theme.radius.xxl,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border,
    padding: 18
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10
  },
  cardTitle: {
    color: theme.color.white,
    fontSize: 20,
    fontFamily: theme.font.bold,
    letterSpacing: -0.3
  },
  privatePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.tealSoft,
    borderWidth: 1,
    borderColor: 'rgba(45, 212, 191, 0.35)',
    paddingHorizontal: 10,
    paddingVertical: 5
  },
  privateText: { color: theme.color.teal, fontSize: 12, fontFamily: theme.font.bold },
  modeRow: { flexDirection: 'row', gap: 8, marginTop: 14, marginBottom: 14 },
  modeChip: {
    flex: 1,
    minHeight: 40,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surface,
    alignItems: 'center',
    justifyContent: 'center'
  },
  modeChipActive: { borderColor: theme.color.teal, backgroundColor: theme.color.tealSoft },
  modeText: { color: theme.color.muted, fontSize: 13, fontFamily: theme.font.semibold },
  modeTextActive: { color: theme.color.teal, fontFamily: theme.font.bold },
  fieldLabel: {
    color: theme.color.muted,
    fontSize: 11,
    fontFamily: theme.font.bold,
    letterSpacing: 0.5,
    marginBottom: 6
  },
  fieldGap: { marginTop: 12 },
  inputWrap: {
    height: 52,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surface,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    gap: 10
  },
  inputField: {
    flex: 1,
    height: '100%',
    color: theme.color.white,
    fontSize: 15,
    fontFamily: theme.font.semibold
  },
  otpInput: {
    height: 52,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surface,
    color: theme.color.white,
    textAlign: 'center',
    fontSize: 20,
    letterSpacing: 8,
    fontFamily: theme.font.bold
  },
  primaryCta: {
    height: 54,
    marginTop: 16,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.teal,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8
  },
  primaryCtaText: {
    color: theme.color.textOnAccent,
    fontSize: 15,
    fontFamily: theme.font.bold
  },
  dividerRow: { flexDirection: 'row', alignItems: 'center', marginVertical: 16, gap: 12 },
  dividerLine: { flex: 1, height: 1, backgroundColor: theme.color.border },
  dividerText: { color: theme.color.muted, fontSize: 12, fontFamily: theme.font.semibold },
  googleBtn: {
    height: 50,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10
  },
  googleBtnPressed: { borderColor: theme.color.teal },
  googleBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: theme.color.muted,
    alignItems: 'center',
    justifyContent: 'center'
  },
  googleBadgeText: { color: theme.color.white, fontSize: 12, fontFamily: theme.font.bold },
  googleBtnText: { color: theme.color.white, fontSize: 14, fontFamily: theme.font.semibold },
  secondaryCta: {
    height: 48,
    marginTop: 12,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.color.teal,
    backgroundColor: theme.color.surface,
    alignItems: 'center',
    justifyContent: 'center'
  },
  secondaryCtaText: { color: theme.color.teal, fontSize: 14, fontFamily: theme.font.bold },
  statusText: {
    color: theme.color.teal,
    textAlign: 'center',
    fontSize: 13,
    lineHeight: 19,
    fontFamily: theme.font.semibold,
    marginTop: 12
  },
  statusError: { color: theme.color.danger },
  pressed: { opacity: 0.88 }
});