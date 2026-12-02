import { useEffect, useState } from 'react';
import { SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ArrowRight, Lock, Phone, ShieldCheck } from 'lucide-react-native';
import { PhoneE164Schema } from '@herway/shared';
import {
  completeWebGoogleRedirect,
  createFirebaseGoogleProvider,
  createFirebaseOtpProvider,
  firebaseAuthErrorDetail,
  firebaseAuthFailureMessage,
  GoogleRedirectStartedError,
  type PhoneOtpSession
} from '../src/auth/firebaseClient';
import { saveFirebaseIdToken } from '../src/auth/session';
import { SpringPressable } from '../src/components/SpringPressable';
import { theme } from '../src/theme';

function normalizeIndianPhone(raw: string): string {
  const cleaned = raw.replace(/[\s()-]/g, '').trim();
  if (!cleaned) return '';
  if (cleaned.startsWith('+')) return cleaned;
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  return `+${digits}`;
}

export default function AuthScreen() {
  const router = useRouter();
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [confirmation, setConfirmation] = useState<PhoneOtpSession | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [isErrorStatus, setIsErrorStatus] = useState(false);

  const completeSession = async (idToken: string): Promise<void> => {
    await saveFirebaseIdToken(idToken);
    router.replace('/');
  };

  useEffect(() => {
    let active = true;
    void completeWebGoogleRedirect().then(async (result) => {
      if (!active || !result) return;
      try {
        const idToken = await result.user.getIdToken();
        await completeSession(idToken);
      } catch (error) {
        if (!active) return;
        setIsErrorStatus(true);
        setStatus(firebaseAuthErrorDetail(error));
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const sendOtp = async () => {
    if (busy) return;
    const normalized = normalizeIndianPhone(phone);
    const phoneResult = PhoneE164Schema.safeParse(normalized);
    if (!phoneResult.success) {
      setIsErrorStatus(true);
      setStatus('Enter a valid 10-digit mobile number (e.g. 9876543210).');
      return;
    }
    setStatus('');
    setIsErrorStatus(false);
    setBusy(true);
    try {
      const result = await createFirebaseOtpProvider('herway-recaptcha').sendOtp(phoneResult.data);
      setConfirmation(result);
      setIsErrorStatus(false);
      setStatus(`6-digit OTP sent to ${phoneResult.data}`);
    } catch (error) {
      setIsErrorStatus(true);
      setStatus(firebaseAuthErrorDetail(error));
    } finally {
      setBusy(false);
    }
  };

  const verifyOtp = async () => {
    if (!confirmation || busy) return;
    const cleanOtp = otp.replace(/\D/g, '');
    if (!/^[0-9]{6}$/.test(cleanOtp)) {
      setIsErrorStatus(true);
      setStatus(firebaseAuthFailureMessage('invalid'));
      return;
    }
    setStatus('Verifying code...');
    setIsErrorStatus(false);
    setBusy(true);
    try {
      const credential = await confirmation.confirm(cleanOtp);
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
      if (error instanceof GoogleRedirectStartedError) {
        setIsErrorStatus(false);
        setStatus('Redirecting to Google sign-in...');
        return;
      }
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
        <View style={styles.heroCenter}>
          <View style={styles.emblemOuter}>
            <View style={styles.emblemInner}>
              <ShieldCheck size={24} color={theme.color.primary} strokeWidth={2.2} />
            </View>
          </View>

          <View style={styles.brandWordmarkRow}>
            <Text accessibilityRole="header" style={styles.brandWordmark}>
              HerWay
            </Text>
            <View style={styles.brandDot} />
          </View>

          <Text style={styles.heroTitle}>Welcome to Sanctuary</Text>
          <Text style={styles.heroSubtitle}>
            Private, verified transit designed for women in Hyderabad.
          </Text>

          <View style={styles.vettedPill}>
            <ShieldCheck size={12} color={theme.color.verified} />
            <Text style={styles.vettedText}>WOMEN-ONLY • VERIFIED COMMUNITY</Text>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardHeading}>Mobile Phone Verification</Text>

          <View style={styles.phoneInputRow}>
            <View style={styles.countryChip}>
              <Text style={styles.countryText}>IN +91</Text>
            </View>
            <TextInput
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              editable={!busy}
              placeholder="98765 43210"
              placeholderTextColor={theme.color.muted}
              accessibilityLabel="Mobile phone number"
              style={styles.phoneField}
            />
            <Lock size={15} color={theme.color.primary} />
          </View>

          {confirmation ? (
            <View style={styles.otpSection}>
              <View style={styles.otpHeaderRow}>
                <Text style={styles.fieldLabel}>6-DIGIT SMS PASSCODE</Text>
                <SpringPressable
                  onPress={() => {
                    setConfirmation(null);
                    setOtp('');
                    setStatus('');
                  }}
                  accessibilityRole="button"
                >
                  <Text style={styles.changeLink}>Change number</Text>
                </SpringPressable>
              </View>
              <TextInput
                value={otp}
                onChangeText={setOtp}
                keyboardType="number-pad"
                maxLength={6}
                placeholder="• • • • • •"
                placeholderTextColor={theme.color.muted}
                accessibilityLabel="One-time password"
                style={styles.otpInput}
              />
            </View>
          ) : null}

          <SpringPressable
            onPress={() => void (confirmation ? verifyOtp() : sendOtp())}
            disabled={busy}
            accessibilityRole="button"
            style={({ pressed }) => [styles.primaryCta, (pressed || busy) && styles.pressed]}
          >
            <Text style={styles.primaryCtaText}>
              {busy
                ? 'Please wait...'
                : confirmation
                  ? 'Verify & Continue'
                  : 'Continue with Mobile'}
            </Text>
            <ArrowRight size={17} color={theme.color.textOnAccent} strokeWidth={2.4} />
          </SpringPressable>

          <View style={styles.smsHintRow}>
            <Phone size={12} color={theme.color.muted} />
            <Text style={styles.smsHintText}>
              We send a 6-digit SMS passcode to verify your account.
            </Text>
          </View>
        </View>

        <View style={styles.dividerRow}>
          <View style={styles.dividerLine} />
          <Text style={styles.dividerText}>OR CONTINUE WITH</Text>
          <View style={styles.dividerLine} />
        </View>

        <SpringPressable
          onPress={() => void signInWithGoogle()}
          disabled={busy}
          accessibilityRole="button"
          style={({ pressed }) => [styles.providerBtn, (pressed || busy) && styles.pressed]}
        >
          <View style={styles.providerLeft}>
            <View style={styles.googleBadge}>
              <Text style={styles.googleBadgeText}>G</Text>
            </View>
            <Text style={styles.providerBtnText}>Continue with Google</Text>
          </View>
          <ArrowRight size={16} color={theme.color.muted} />
        </SpringPressable>

        {status ? (
          <View style={[styles.statusBox, isErrorStatus && styles.statusBoxError]}>
            <Text
              accessibilityRole="alert"
              style={[styles.statusText, isErrorStatus && styles.statusError]}
            >
              {status}
            </Text>
          </View>
        ) : null}

        <View style={styles.trustFooter}>
          <View style={styles.trustIconWrap}>
            <ShieldCheck size={16} color={theme.color.verified} />
          </View>
          <View style={styles.trustCopy}>
            <Text style={styles.trustTitle}>HerWay Safety Promise</Text>
            <Text style={styles.trustBody}>
              Verified phone and Google sign-in. We never share your personal number or trip logs
              with third parties.
            </Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: theme.color.surface
  },
  scroll: {
    width: '100%'
  },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: theme.layout.screenPadding,
    paddingVertical: 28
  },
  heroCenter: {
    alignItems: 'center',
    marginBottom: 24
  },
  emblemOuter: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border,
    alignItems: 'center',
    justifyContent: 'center'
  },
  emblemInner: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: theme.color.primarySoft,
    borderWidth: 1,
    borderColor: theme.color.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center'
  },
  brandWordmarkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 14
  },
  brandWordmark: {
    color: theme.color.blush,
    fontSize: 28,
    lineHeight: 32,
    fontFamily: theme.font.serif,
    fontWeight: '700',
    letterSpacing: -0.3
  },
  brandDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: theme.color.primary,
    marginTop: 4
  },
  heroTitle: {
    color: theme.color.white,
    fontSize: 24,
    lineHeight: 30,
    fontFamily: theme.font.serif,
    fontWeight: '600',
    marginTop: 4,
    textAlign: 'center'
  },
  heroSubtitle: {
    color: theme.color.muted,
    fontSize: 13,
    lineHeight: 19,
    fontFamily: theme.font.regular,
    textAlign: 'center',
    marginTop: 6,
    maxWidth: 280
  },
  vettedPill: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border,
    borderRadius: theme.radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 6
  },
  vettedText: {
    color: theme.color.textSecondary,
    fontSize: 10,
    fontFamily: theme.font.bold,
    letterSpacing: 0.8
  },
  card: {
    borderRadius: theme.radius.xxl,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.borderAccent,
    padding: 16
  },
  cardHeading: {
    color: theme.color.white,
    fontSize: 14,
    fontFamily: theme.font.bold,
    marginBottom: 12
  },
  phoneInputRow: {
    height: 54,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.color.border,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    gap: 10
  },
  countryChip: {
    height: 36,
    paddingHorizontal: 10,
    borderRadius: theme.radius.md,
    backgroundColor: theme.color.surface,
    borderWidth: 1,
    borderColor: theme.color.border,
    alignItems: 'center',
    justifyContent: 'center'
  },
  countryText: {
    color: theme.color.white,
    fontSize: 12,
    fontFamily: theme.font.bold
  },
  phoneField: {
    flex: 1,
    height: '100%',
    color: theme.color.white,
    fontSize: 15,
    fontFamily: theme.font.semibold
  },
  otpSection: {
    marginTop: 12
  },
  otpHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6
  },
  fieldLabel: {
    color: theme.color.muted,
    fontSize: 11,
    fontFamily: theme.font.bold,
    letterSpacing: 0.6
  },
  changeLink: {
    color: theme.color.primary,
    fontSize: 12,
    fontFamily: theme.font.semibold
  },
  otpInput: {
    height: 52,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.color.primaryBorder,
    backgroundColor: theme.color.surface,
    color: theme.color.white,
    textAlign: 'center',
    fontSize: 20,
    letterSpacing: 8,
    fontFamily: theme.font.bold
  },
  primaryCta: {
    height: 52,
    marginTop: 14,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.primary,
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
  smsHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    justifyContent: 'center'
  },
  smsHintText: {
    color: theme.color.muted,
    fontSize: 11,
    fontFamily: theme.font.regular
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 18,
    gap: 12
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: theme.color.border
  },
  dividerText: {
    color: theme.color.muted,
    fontSize: 11,
    fontFamily: theme.font.bold,
    letterSpacing: 0.8
  },
  providerBtn: {
    height: 54,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surfaceRaised,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14
  },
  providerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12
  },
  googleBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: theme.color.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.color.border,
    alignItems: 'center',
    justifyContent: 'center'
  },
  googleBadgeText: {
    color: theme.color.white,
    fontSize: 13,
    fontFamily: theme.font.bold
  },
  providerBtnText: {
    color: theme.color.white,
    fontSize: 14,
    fontFamily: theme.font.semibold
  },
  statusBox: {
    marginTop: 14,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.primarySoft,
    borderWidth: 1,
    borderColor: theme.color.primaryBorder,
    padding: 12
  },
  statusBoxError: {
    backgroundColor: theme.color.dangerSoft,
    borderColor: theme.color.sosBorder
  },
  statusText: {
    color: theme.color.blush,
    textAlign: 'center',
    fontSize: 12,
    lineHeight: 18,
    fontFamily: theme.font.semibold
  },
  statusError: {
    color: theme.color.sosSubtext
  },
  trustFooter: {
    marginTop: 22,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingHorizontal: 6
  },
  trustIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border,
    alignItems: 'center',
    justifyContent: 'center'
  },
  trustCopy: {
    flex: 1
  },
  trustTitle: {
    color: theme.color.white,
    fontSize: 12,
    fontFamily: theme.font.bold
  },
  trustBody: {
    color: theme.color.muted,
    fontSize: 11,
    lineHeight: 16,
    fontFamily: theme.font.regular,
    marginTop: 2
  },
  pressed: {
    opacity: 0.86
  }
});
