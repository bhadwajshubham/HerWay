import { useCallback, useMemo, useState } from 'react';
import {
  Alert,
  Linking,
  Platform,
  SafeAreaView,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import {
  CheckCircle2,
  MapPin,
  PhoneCall,
  Share2,
  ShieldCheck,
  Siren,
  TriangleAlert
} from 'lucide-react-native';
import { useTheme } from '../src/context/ThemeContext';
import type { AppTheme } from '../src/theme';
import { ScreenHeader } from '../src/components/ScreenHeader';
import { SpringPressable } from '../src/components/SpringPressable';
import { StickyBottomNavigation } from '../src/components/StickyBottomNavigation';
import { createSOSCase, resolveSOSCase } from '../src/firebase/sos';
import { useIdentity } from '../src/firebase/useIdentity';

export default function SafetyScreen() {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const identity = useIdentity();
  const [sosNote, setSosNote] = useState('');
  const [activeCaseId, setActiveCaseId] = useState<string | null>(null);
  const [sosStatus, setSosStatus] = useState('');
  const [sosStatusIsSafe, setSosStatusIsSafe] = useState(false);
  const [checkInLabel, setCheckInLabel] = useState('Standby — tap to confirm you are safe');
  const [checkedIn, setCheckedIn] = useState(false);
  const [busy, setBusy] = useState(false);

  const raiseSOS = useCallback(async () => {
    if (busy) return;
    if (!identity.ready || !identity.uid) {
      setSosStatusIsSafe(false);
      setSosStatus('Sign in to record an SOS case.');
      return;
    }
    setBusy(true);
    try {
      const caseId = await createSOSCase({
        userId: identity.uid,
        note: sosNote.trim() || 'Manual SOS triggered from Safety screen'
      });
      setActiveCaseId(caseId);
      setSosStatusIsSafe(false);
      setSosStatus(`SOS recorded (Case ${caseId.slice(0, 6)}). Call 112 for immediate help.`);
    } catch {
      setSosStatusIsSafe(false);
      setSosStatus('Could not record the SOS online. Call 112 directly.');
    } finally {
      setBusy(false);
    }
  }, [busy, identity, sosNote]);

  const resolveActiveSOS = useCallback(async () => {
    if (!activeCaseId || busy) return;
    setBusy(true);
    try {
      await resolveSOSCase(activeCaseId);
      setActiveCaseId(null);
      setSosStatusIsSafe(true);
      setSosStatus('Active SOS case marked as resolved.');
    } catch {
      setSosStatusIsSafe(false);
      setSosStatus('Could not mark the SOS case resolved. Try again.');
    } finally {
      setBusy(false);
    }
  }, [activeCaseId, busy]);

  const confirmDial = (number: string, title: string, description: string) => {
    const dial = () => {
      void Linking.openURL(`tel:${number}`).catch(() =>
        Alert.alert('Call unavailable', `Dial ${number} directly from your phone dialer.`)
      );
    };

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      if (window.confirm(`${title}\n\n${description}`)) {
        dial();
      }
      return;
    }

    Alert.alert(title, description, [
      { text: 'Cancel', style: 'cancel' },
      { text: `Call ${number}`, style: 'destructive', onPress: dial }
    ]);
  };

  const shareCheckIn = async (mode: 'trip' | 'circle') => {
    const shareOrigin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'https://herway-demo.vercel.app';
    const message =
      mode === 'trip'
        ? `HerWay Live Safety Check-In: I am on a verified women-only commute and sharing my route status.\nTrack: ${shareOrigin}/trip-live`
        : 'HerWay Trusted Circle Check-In: I am commuting safely and will confirm on arrival.';
    if (Platform.OS === 'web' && typeof navigator !== 'undefined') {
      try {
        if (typeof navigator.share === 'function') {
          await navigator.share({
            title: mode === 'trip' ? 'HerWay live trip sharing' : 'HerWay trusted circle',
            text: message
          });
          setSosStatusIsSafe(true);
          setSosStatus('Safety check-in shared.');
          return;
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
      }
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(message);
          setSosStatusIsSafe(true);
          setSosStatus('Check-in link copied to clipboard.');
          return;
        }
      } catch {
        // Fallback below
      }
    }
    try {
      await Share.share({
        title: mode === 'trip' ? 'HerWay live trip sharing' : 'HerWay trusted circle',
        message
      });
    } catch {
      Alert.alert('Share unavailable', 'Could not open the share sheet on this device.');
    }
  };

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader
          badge={activeCaseId ? 'SOS ACTIVE' : 'SAFETY SHIELD'}
          tone={activeCaseId ? 'sos' : 'safe'}
        />

        <View style={styles.heroHeader}>
          <Text accessibilityRole="header" style={styles.title}>
            Safety &amp; support
          </Text>
          <Text style={styles.subtitle}>
            Immediate 112 emergency dialer, live auditable SOS logging, and trusted circle
            check-ins.
          </Text>
        </View>

        <View style={styles.noticeCard}>
          <TriangleAlert size={18} color={theme.color.warning} />
          <Text style={styles.noticeText}>
            Raising an SOS logs an auditable case tied to your account. Always call 112 for
            immediate emergency response.
          </Text>
        </View>

        <SpringPressable
          onPress={() =>
            confirmDial(
              '112',
              'Call 112 emergency services?',
              'Opens your phone dialer to call 112. Your SOS case history remains recorded.'
            )
          }
          accessibilityRole="button"
          style={({ pressed }) => [styles.callCard, pressed && styles.pressed]}
        >
          <View style={styles.callIconWrap}>
            <Siren size={22} color={theme.color.textOnSos} />
          </View>
          <View style={styles.callCopy}>
            <Text style={styles.callTitle}>Call 112 Emergency</Text>
            <Text style={styles.callSubtitle}>
              National Emergency Response (Police, Ambulance, Fire)
            </Text>
          </View>
        </SpringPressable>

        <View accessibilityRole="alert" style={styles.sosCard}>
          <View style={styles.sosHeaderRow}>
            <Text style={styles.sosTitle}>Raise SOS alert</Text>
            {activeCaseId ? (
              <View style={styles.activeCasePill}>
                <Text style={styles.activeCaseText}>ACTIVE</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.sosBody}>
            Records an active SOS case in Firestore with your landmark or situation note.
          </Text>

          <TextInput
            value={sosNote}
            onChangeText={setSosNote}
            maxLength={200}
            placeholder="Optional landmark (e.g. Mindspace Gate 3, off route)"
            placeholderTextColor={theme.color.muted}
            accessibilityLabel="SOS situation note"
            style={styles.sosInput}
          />

          <SpringPressable
            onPress={() => void raiseSOS()}
            disabled={busy}
            accessibilityRole="button"
            style={({ pressed }) => [styles.sosBtn, (pressed || busy) && styles.pressed]}
          >
            <Text style={styles.sosBtnText}>{busy ? 'Recording SOS...' : 'Raise SOS'}</Text>
          </SpringPressable>

          {activeCaseId ? (
            <SpringPressable
              onPress={() => void resolveActiveSOS()}
              disabled={busy}
              accessibilityRole="button"
              style={({ pressed }) => [styles.resolveBtn, (pressed || busy) && styles.pressed]}
            >
              <CheckCircle2 size={16} color={theme.color.safe} />
              <Text style={styles.resolveBtnText}>Mark SOS resolved</Text>
            </SpringPressable>
          ) : null}

          {sosStatus ? (
            <View style={[styles.statusPill, sosStatusIsSafe && styles.statusPillSafe]}>
              <Text
                accessibilityRole="alert"
                style={[styles.sosStatus, sosStatusIsSafe && styles.sosStatusSafe]}
              >
                {sosStatus}
              </Text>
            </View>
          ) : null}
        </View>

        <Text style={styles.sectionTitle}>Verified safety tools</Text>

        <View style={styles.toolsList}>
          <SpringPressable
            onPress={() => void shareCheckIn('trip')}
            accessibilityRole="button"
            style={({ pressed }) => [styles.toolCard, pressed && styles.pressed]}
          >
            <View style={styles.toolIconWrap}>
              <MapPin size={19} color={theme.color.safe} />
            </View>
            <View style={styles.toolCopy}>
              <Text style={styles.toolTitle}>Live trip sharing</Text>
              <Text style={styles.toolDetail}>Share active route details with a trusted contact</Text>
            </View>
          </SpringPressable>

          <SpringPressable
            onPress={() => void shareCheckIn('circle')}
            accessibilityRole="button"
            style={({ pressed }) => [styles.toolCard, pressed && styles.pressed]}
          >
            <View style={styles.toolIconWrap}>
              <Share2 size={19} color={theme.color.safe} />
            </View>
            <View style={styles.toolCopy}>
              <Text style={styles.toolTitle}>Trusted circle check-in</Text>
              <Text style={styles.toolDetail}>Send a quick arrival update to family or friends</Text>
            </View>
          </SpringPressable>

          <SpringPressable
            onPress={() =>
              confirmDial(
                '181',
                'Call 181 Women Helpline?',
                'Opens your phone dialer for the 24x7 Women Helpline.'
              )
            }
            accessibilityRole="button"
            style={({ pressed }) => [styles.toolCard, pressed && styles.pressed]}
          >
            <View style={styles.toolIconWrap}>
              <PhoneCall size={19} color={theme.color.safe} />
            </View>
            <View style={styles.toolCopy}>
              <Text style={styles.toolTitle}>Women Helpline (181 • 112)</Text>
              <Text style={styles.toolDetail}>Direct 24x7 women &amp; emergency helpline dialer</Text>
            </View>
          </SpringPressable>

          <SpringPressable
            onPress={() => {
              setCheckedIn(true);
              setCheckInLabel(
                `Checked in safe at ${new Date().toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit'
                })}`
              );
            }}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.toolCard,
              checkedIn && styles.toolCardVerified,
              pressed && styles.pressed
            ]}
          >
            <View style={styles.toolIconWrap}>
              <ShieldCheck size={19} color={theme.color.safe} />
            </View>
            <View style={styles.toolCopy}>
              <Text style={styles.toolTitle}>Safety check</Text>
              <Text style={[styles.toolDetail, checkedIn && styles.toolDetailSafe]}>
                {checkInLabel}
              </Text>
            </View>
          </SpringPressable>
        </View>
      </ScrollView>
      <StickyBottomNavigation />
    </SafeAreaView>
  );
}

function createStyles(theme: AppTheme) {
  return StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.surface },
  scroll: { width: '100%' },
  content: {
    width: '100%',
    paddingHorizontal: theme.layout.screenPadding,
    paddingTop: theme.spacing.lg,
    paddingBottom: 112
  },
  heroHeader: { marginTop: theme.spacing.lg },
  title: {
    color: theme.color.white,
    fontSize: 28,
    lineHeight: 34,
    fontFamily: theme.font.bold,
    letterSpacing: -0.5
  },
  subtitle: {
    color: theme.color.muted,
    fontSize: 13,
    lineHeight: 19,
    fontFamily: theme.font.regular,
    marginTop: theme.spacing.xs
  },
  noticeCard: {
    marginTop: theme.spacing.lg,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.warningSoft,
    borderWidth: 1,
    borderColor: theme.color.warningBorder,
    padding: theme.spacing.md,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing.md
  },
  noticeText: {
    flex: 1,
    color: theme.color.textSecondary,
    fontSize: 12,
    lineHeight: 18,
    fontFamily: theme.font.regular
  },
  callCard: {
    minHeight: 74,
    marginTop: theme.spacing.md,
    borderRadius: theme.radius.xl,
    backgroundColor: theme.color.sos,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
    gap: theme.spacing.md
  },
  callIconWrap: {
    width: 44,
    height: 44,
    borderRadius: theme.radius.md,
    backgroundColor: theme.color.sosScrim,
    alignItems: 'center',
    justifyContent: 'center'
  },
  callCopy: { flex: 1 },
  callTitle: {
    color: theme.color.textOnSos,
    fontSize: 17,
    fontFamily: theme.font.bold
  },
  callSubtitle: {
    color: theme.color.textOnSos,
    fontSize: 12,
    lineHeight: 17,
    fontFamily: theme.font.regular,
    marginTop: 2,
    opacity: 0.92
  },
  sosCard: {
    marginTop: theme.spacing.md,
    borderRadius: theme.radius.xl,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.sosBorder,
    padding: theme.spacing.lg
  },
  sosHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  sosTitle: {
    color: theme.color.sos,
    fontSize: 16,
    fontFamily: theme.font.bold
  },
  activeCasePill: {
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 3,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.sosSoft,
    borderWidth: 1,
    borderColor: theme.color.sosBorder
  },
  activeCaseText: {
    color: theme.color.sos,
    fontSize: 10,
    fontFamily: theme.font.bold,
    letterSpacing: 0.6
  },
  sosBody: {
    color: theme.color.muted,
    fontSize: 13,
    lineHeight: 19,
    fontFamily: theme.font.regular,
    marginTop: theme.spacing.xs
  },
  sosInput: {
    marginTop: theme.spacing.md,
    minHeight: theme.touchTarget,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surfaceElevated,
    color: theme.color.white,
    paddingHorizontal: theme.spacing.md,
    fontSize: 13,
    fontFamily: theme.font.regular
  },
  sosBtn: {
    marginTop: theme.spacing.md,
    minHeight: theme.touchTarget,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.sos,
    alignItems: 'center',
    justifyContent: 'center'
  },
  sosBtnText: {
    color: theme.color.textOnSos,
    fontSize: 15,
    fontFamily: theme.font.bold
  },
  resolveBtn: {
    marginTop: theme.spacing.sm,
    minHeight: 44,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.color.safeBorder,
    backgroundColor: theme.color.safeSoft,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm
  },
  resolveBtnText: {
    color: theme.color.safe,
    fontSize: 13,
    fontFamily: theme.font.bold
  },
  statusPill: {
    marginTop: theme.spacing.md,
    borderRadius: theme.radius.md,
    backgroundColor: theme.color.sosSoft,
    borderWidth: 1,
    borderColor: theme.color.sosBorder,
    padding: theme.spacing.sm
  },
  statusPillSafe: {
    backgroundColor: theme.color.safeSoft,
    borderColor: theme.color.safeBorder
  },
  sosStatus: {
    color: theme.color.sosSubtext,
    fontSize: 12,
    lineHeight: 18,
    fontFamily: theme.font.semibold
  },
  sosStatusSafe: { color: theme.color.safe },
  sectionTitle: {
    color: theme.color.white,
    fontSize: 15,
    fontFamily: theme.font.bold,
    marginTop: theme.spacing.xl,
    marginBottom: theme.spacing.md
  },
  toolsList: { gap: theme.layout.cardGap },
  toolCard: {
    minHeight: 68,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surfaceRaised,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.md,
    gap: theme.spacing.md
  },
  toolCardVerified: { borderColor: theme.color.safeBorder },
  toolIconWrap: {
    width: 42,
    height: 42,
    borderRadius: theme.radius.md,
    backgroundColor: theme.color.safeSoft,
    borderWidth: 1,
    borderColor: theme.color.safeBorder,
    alignItems: 'center',
    justifyContent: 'center'
  },
  toolCopy: { flex: 1 },
  toolTitle: {
    color: theme.color.white,
    fontSize: 14,
    fontFamily: theme.font.bold
  },
  toolDetail: {
    color: theme.color.muted,
    fontSize: 12,
    fontFamily: theme.font.regular,
    marginTop: 2
  },
  toolDetailSafe: {
    color: theme.color.safe,
    fontFamily: theme.font.semibold
  },
  pressed: { opacity: 0.86 }
  });
}
