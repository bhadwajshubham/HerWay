import { useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextStyle
} from 'react-native';
import { useRouter } from 'expo-router';
import { ArrowRight, Lock, Mail, Moon, Phone, Sun } from 'lucide-react-native';
import { EmailAuthSchema, PhoneE164Schema } from '@herway/shared';
import {
  completeWebGoogleRedirect,
  createEmailAccount,
  createFirebaseGoogleProvider,
  createFirebaseOtpProvider,
  firebaseAuthErrorDetail,
  firebaseAuthFailureMessage,
  GoogleRedirectStartedError,
  signInWithEmailAccount,
  updateAuthDisplayName,
  type PhoneOtpSession
} from '../src/auth/firebaseClient';
import { saveFirebaseIdToken } from '../src/auth/session';
import { SlidingSegmentedControl } from '../src/components/SlidingSegmentedControl';
import { SpringPressable } from '../src/components/SpringPressable';
import { useTheme } from '../src/context/ThemeContext';
import type { AppTheme } from '../src/theme';

type AuthChannel = 'phone' | 'email';
type EmailIntent = 'signin' | 'signup';
type FocusField = 'phone' | 'otp' | 'name' | 'email' | 'password' | null;

const WEB_INPUT_RESET: TextStyle | undefined =
  Platform.OS === 'web' ? ({ outlineStyle: 'none', outlineWidth: 0 } as unknown as TextStyle) : undefined;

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
  const { theme, resolvedMode, setPreference } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const [channel, setChannel] = useState<AuthChannel>('phone');
  const [emailIntent, setEmailIntent] = useState<EmailIntent>('signin');
  const [focusedField, setFocusedField] = useState<FocusField>(null);

  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [confirmation, setConfirmation] = useState<PhoneOtpSession | null>(null);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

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

  const switchChannel = (next: AuthChannel) => {
    if (busy || next === channel) return;
    setChannel(next);
    setStatus('');
    setIsErrorStatus(false);
    setFocusedField(null);
  };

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
      if (fullName.trim().length >= 2) {
        await updateAuthDisplayName(fullName.trim()).catch(() => undefined);
      }
      const idToken = await credential.user.getIdToken();
      await completeSession(idToken);
    } catch (error) {
      setIsErrorStatus(true);
      setStatus(firebaseAuthErrorDetail(error));
    } finally {
      setBusy(false);
    }
  };

  const submitEmailAuth = async () => {
    if (busy) return;
    const parsed = EmailAuthSchema.safeParse({ email, password });
    if (!parsed.success) {
      setIsErrorStatus(true);
      setStatus(parsed.error.issues[0]?.message ?? 'Check your email and password.');
      return;
    }
    if (emailIntent === 'signup' && fullName.trim().length < 2) {
      setIsErrorStatus(true);
      setStatus('Enter your full name to create an account.');
      return;
    }
    setStatus('');
    setIsErrorStatus(false);
    setBusy(true);
    try {
      const credential =
        emailIntent === 'signup'
          ? await createEmailAccount(parsed.data.email, parsed.data.password, fullName.trim())
          : await signInWithEmailAccount(parsed.data.email, parsed.data.password);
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

  const isDark = resolvedMode === 'dark';

  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          bounces={false}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.mainColumn}>
            {/* Top Utility Row */}
            <View style={styles.topBar}>
              <View style={styles.brandWordmarkRow}>
                <Text accessibilityRole="header" style={styles.brandWordmark}>
                  HerWay
                </Text>
                <View style={styles.brandDot} />
              </View>

              <SpringPressable
                onPress={() => setPreference(isDark ? 'light' : 'dark')}
                haptic="selection"
                accessibilityRole="button"
                accessibilityLabel={isDark ? 'Switch to light appearance' : 'Switch to dark appearance'}
                style={styles.themeToggleBtn}
              >
                {isDark ? (
                  <Sun size={15} color={theme.color.textSecondary} strokeWidth={1.9} />
                ) : (
                  <Moon size={15} color={theme.color.textSecondary} strokeWidth={1.9} />
                )}
              </SpringPressable>
            </View>

            {/* Editorial Title */}
            <View style={styles.headerBlock}>
              <Text style={styles.heroTitle}>Commute on your terms</Text>
              <Text style={styles.heroSubtitle}>
                Verified women-only rides and daily office pools in Hyderabad.
              </Text>
            </View>

            {/* Tonal Surface Form */}
            <View style={styles.card}>
              <SlidingSegmentedControl
                value={channel}
                onChange={switchChannel}
                variant="elevated"
                height={42}
                style={styles.channelSlider}
                options={[
                  {
                    id: 'phone',
                    label: 'Mobile OTP',
                    renderIcon: (active) => (
                      <Phone
                        size={13}
                        color={active ? theme.color.ink : theme.color.textSecondary}
                        strokeWidth={2}
                      />
                    )
                  },
                  {
                    id: 'email',
                    label: 'Email',
                    renderIcon: (active) => (
                      <Mail
                        size={13}
                        color={active ? theme.color.ink : theme.color.textSecondary}
                        strokeWidth={2}
                      />
                    )
                  }
                ]}
              />

              {channel === 'phone' ? (
                <>
                  <View
                    style={[
                      styles.inputRow,
                      focusedField === 'phone' && styles.inputRowFocused
                    ]}
                  >
                    <View style={styles.countryChip}>
                      <Text style={styles.countryText}>+91</Text>
                    </View>
                    <TextInput
                      value={phone}
                      onChangeText={setPhone}
                      onFocus={() => setFocusedField('phone')}
                      onBlur={() => setFocusedField((f) => (f === 'phone' ? null : f))}
                      keyboardType="phone-pad"
                      editable={!busy}
                      placeholder="98765 43210"
                      placeholderTextColor={theme.color.muted}
                      accessibilityLabel="Mobile phone number"
                      style={[styles.textField, WEB_INPUT_RESET]}
                    />
                    <Lock size={14} color={theme.color.muted} />
                  </View>

                  {confirmation ? (
                    <View style={styles.otpSection}>
                      <View style={styles.otpHeaderRow}>
                        <Text style={styles.fieldLabel}>6-DIGIT PASSCODE</Text>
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
                        onFocus={() => setFocusedField('otp')}
                        onBlur={() => setFocusedField((f) => (f === 'otp' ? null : f))}
                        keyboardType="number-pad"
                        maxLength={6}
                        placeholder="• • • • • •"
                        placeholderTextColor={theme.color.muted}
                        accessibilityLabel="One-time password"
                        style={[
                          styles.otpInput,
                          focusedField === 'otp' && styles.inputRowFocused,
                          WEB_INPUT_RESET
                        ]}
                      />
                      <View
                        style={[
                          styles.inputRow,
                          focusedField === 'name' && styles.inputRowFocused
                        ]}
                      >
                        <TextInput
                          value={fullName}
                          onChangeText={setFullName}
                          onFocus={() => setFocusedField('name')}
                          onBlur={() => setFocusedField((f) => (f === 'name' ? null : f))}
                          editable={!busy}
                          placeholder="Full name (shown to captain)"
                          placeholderTextColor={theme.color.muted}
                          accessibilityLabel="Full name"
                          style={[styles.textField, WEB_INPUT_RESET]}
                        />
                      </View>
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
                    <ArrowRight size={16} color={theme.color.ctaText} strokeWidth={2.2} />
                  </SpringPressable>

                  <Text style={styles.helperCaption}>
                    We send a one-time SMS passcode to verify your number.
                  </Text>
                </>
              ) : (
                <>
                  <View style={styles.emailHeaderRow}>
                    <Text style={styles.fieldLabel}>
                      {emailIntent === 'signup' ? 'CREATE ACCOUNT' : 'EMAIL SIGN-IN'}
                    </Text>
                    <SpringPressable
                      onPress={() => {
                        setEmailIntent((prev) => (prev === 'signin' ? 'signup' : 'signin'));
                        setStatus('');
                        setIsErrorStatus(false);
                      }}
                      accessibilityRole="button"
                    >
                      <Text style={styles.changeLink}>
                        {emailIntent === 'signup' ? 'Already registered?' : 'New to HerWay?'}
                      </Text>
                    </SpringPressable>
                  </View>

                  {emailIntent === 'signup' ? (
                    <View
                      style={[
                        styles.inputRow,
                        styles.fieldSpacing,
                        focusedField === 'name' && styles.inputRowFocused
                      ]}
                    >
                      <TextInput
                        value={fullName}
                        onChangeText={setFullName}
                        onFocus={() => setFocusedField('name')}
                        onBlur={() => setFocusedField((f) => (f === 'name' ? null : f))}
                        editable={!busy}
                        placeholder="Full name"
                        placeholderTextColor={theme.color.muted}
                        accessibilityLabel="Full name"
                        style={[styles.textField, WEB_INPUT_RESET]}
                      />
                    </View>
                  ) : null}

                  <View
                    style={[
                      styles.inputRow,
                      styles.fieldSpacing,
                      focusedField === 'email' && styles.inputRowFocused
                    ]}
                  >
                    <TextInput
                      value={email}
                      onChangeText={setEmail}
                      onFocus={() => setFocusedField('email')}
                      onBlur={() => setFocusedField((f) => (f === 'email' ? null : f))}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoCorrect={false}
                      editable={!busy}
                      placeholder="name@company.com"
                      placeholderTextColor={theme.color.muted}
                      accessibilityLabel="Email address"
                      style={[styles.textField, WEB_INPUT_RESET]}
                    />
                  </View>

                  <View
                    style={[
                      styles.inputRow,
                      focusedField === 'password' && styles.inputRowFocused
                    ]}
                  >
                    <TextInput
                      value={password}
                      onChangeText={setPassword}
                      onFocus={() => setFocusedField('password')}
                      onBlur={() => setFocusedField((f) => (f === 'password' ? null : f))}
                      secureTextEntry
                      editable={!busy}
                      placeholder="Password (min. 6 characters)"
                      placeholderTextColor={theme.color.muted}
                      accessibilityLabel="Password"
                      style={[styles.textField, WEB_INPUT_RESET]}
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
                        : emailIntent === 'signup'
                          ? 'Create Account'
                          : 'Sign In'}
                    </Text>
                    <ArrowRight size={16} color={theme.color.ctaText} strokeWidth={2.2} />
                  </SpringPressable>
                </>
              )}
            </View>

            {/* Quiet Divider */}
            <View style={styles.dividerRow}>
              <View style={styles.dividerLine} />
              <Text style={styles.dividerText}>OR</Text>
              <View style={styles.dividerLine} />
            </View>

            {/* Google Provider Button */}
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
              <ArrowRight size={15} color={theme.color.muted} />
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

            {Platform.OS === 'web' ? <View nativeID="herway-recaptcha" style={styles.recaptchaAnchor} /> : null}
          </View>

          {/* Subtle Single-Line Privacy Footer */}
          <View style={styles.footerRow}>
            <Lock size={11} color={theme.color.muted} />
            <Text style={styles.footerText}>
              Verified access only · Phone numbers & trip logs remain private
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function createStyles(theme: AppTheme) {
  return StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: theme.color.surface
    },
    flex: {
      flex: 1
    },
    scroll: {
      flex: 1
    },
    content: {
      flexGrow: 1,
      justifyContent: 'space-between',
      paddingHorizontal: 20,
      paddingTop: 18,
      paddingBottom: 24
    },
    mainColumn: {
      width: '100%'
    },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 26
    },
    brandWordmarkRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5
    },
    brandWordmark: {
      color: theme.color.ink,
      fontSize: 22,
      lineHeight: 26,
      fontFamily: theme.font.bold,
      letterSpacing: -0.4
    },
    brandDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: theme.color.primary,
      marginTop: 2
    },
    themeToggleBtn: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: theme.color.surfaceRaised,
      borderWidth: 1,
      borderColor: theme.color.border,
      alignItems: 'center',
      justifyContent: 'center'
    },
    headerBlock: {
      marginBottom: 22,
      gap: 6
    },
    heroTitle: {
      color: theme.color.ink,
      fontSize: 28,
      lineHeight: 33,
      fontFamily: theme.font.bold,
      letterSpacing: -0.7
    },
    heroSubtitle: {
      color: theme.color.textSecondary,
      fontSize: 14,
      lineHeight: 20,
      fontFamily: theme.font.regular,
      maxWidth: 320
    },
    card: {
      borderRadius: 22,
      backgroundColor: theme.color.surfaceRaised,
      borderWidth: 1,
      borderColor: theme.color.border,
      padding: 16
    },
    channelSlider: {
      backgroundColor: theme.color.surface,
      marginBottom: 14
    },
    inputRow: {
      height: 52,
      borderRadius: 14,
      backgroundColor: theme.color.surfaceElevated,
      borderWidth: 1,
      borderColor: theme.color.borderSubtle,
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 12,
      gap: 10
    },
    inputRowFocused: {
      borderColor: theme.color.borderDark
    },
    fieldSpacing: {
      marginBottom: 10
    },
    countryChip: {
      height: 30,
      paddingHorizontal: 9,
      borderRadius: 8,
      backgroundColor: theme.color.surfaceRaised,
      alignItems: 'center',
      justifyContent: 'center'
    },
    countryText: {
      color: theme.color.ink,
      fontSize: 12,
      fontFamily: theme.font.bold
    },
    textField: {
      flex: 1,
      height: '100%',
      color: theme.color.ink,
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
      marginBottom: 8
    },
    emailHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 10
    },
    fieldLabel: {
      color: theme.color.textSecondary,
      fontSize: 10,
      fontFamily: theme.font.bold,
      letterSpacing: 0.8
    },
    changeLink: {
      color: theme.color.primary,
      fontSize: 12,
      fontFamily: theme.font.semibold
    },
    otpInput: {
      height: 52,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: theme.color.border,
      backgroundColor: theme.color.surfaceElevated,
      color: theme.color.ink,
      textAlign: 'center',
      fontSize: 20,
      letterSpacing: 8,
      fontFamily: theme.font.bold
    },
    primaryCta: {
      height: 50,
      marginTop: 14,
      borderRadius: 14,
      backgroundColor: theme.color.ctaBg,
      alignItems: 'center',
      justifyContent: 'center',
      flexDirection: 'row',
      gap: 8
    },
    primaryCtaText: {
      color: theme.color.ctaText,
      fontSize: 14,
      fontFamily: theme.font.bold,
      letterSpacing: -0.1
    },
    helperCaption: {
      color: theme.color.muted,
      fontSize: 11,
      lineHeight: 16,
      fontFamily: theme.font.regular,
      textAlign: 'center',
      marginTop: 11
    },
    dividerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginVertical: 16,
      gap: 12
    },
    dividerLine: {
      flex: 1,
      height: 1,
      backgroundColor: theme.color.borderSubtle
    },
    dividerText: {
      color: theme.color.muted,
      fontSize: 10,
      fontFamily: theme.font.bold,
      letterSpacing: 1
    },
    providerBtn: {
      height: 50,
      borderRadius: 14,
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
      gap: 11
    },
    googleBadge: {
      width: 26,
      height: 26,
      borderRadius: 13,
      backgroundColor: theme.color.surfaceElevated,
      alignItems: 'center',
      justifyContent: 'center'
    },
    googleBadgeText: {
      color: theme.color.ink,
      fontSize: 12,
      fontFamily: theme.font.bold
    },
    providerBtnText: {
      color: theme.color.ink,
      fontSize: 14,
      fontFamily: theme.font.semibold
    },
    statusBox: {
      marginTop: 14,
      borderRadius: 14,
      backgroundColor: theme.color.surfaceElevated,
      borderWidth: 1,
      borderColor: theme.color.border,
      padding: 12
    },
    statusBoxError: {
      backgroundColor: theme.color.sosSoft,
      borderColor: theme.color.sosBorder
    },
    statusText: {
      color: theme.color.ink,
      textAlign: 'center',
      fontSize: 12,
      lineHeight: 18,
      fontFamily: theme.font.semibold
    },
    statusError: {
      color: theme.color.sosSubtext
    },
    recaptchaAnchor: {
      height: 0,
      overflow: 'hidden'
    },
    footerRow: {
      marginTop: 22,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6
    },
    footerText: {
      color: theme.color.muted,
      fontSize: 11,
      fontFamily: theme.font.regular
    },
    pressed: {
      opacity: 0.84
    }
  });
}
