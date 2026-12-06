import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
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
import {
  ArrowLeft,
  CarFront,
  Check,
  ChevronRight,
  KeyRound,
  LogOut,
  MapPin,
  Pencil,
  PhoneCall,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Users,
  X
} from 'lucide-react-native';
import { ApiErrorResponseSchema, ProfileUpsertRequestSchema, type UserRole } from '@herway/shared';
import { getFreshFirebaseIdToken, updateAuthDisplayName } from '../src/auth/firebaseClient';
import { setStoredUserRole, useUserRole } from '../src/auth/userRole';
import { ensureCaptainProfile } from '../src/firebase/captains';
import { useIdentity } from '../src/firebase/useIdentity';
import { useAuth } from '../src/firebase/useAuth';
import { getApiUrl } from '../src/config/apiUrl';
import { useTheme, ThemeSwitchPill } from '../src/context/ThemeContext';
import { SlidingSegmentedControl } from '../src/components/SlidingSegmentedControl';
import { PwaInstallPill } from '../src/components/PwaInstallPill';
import { SosShieldButton } from '../src/components/SosShieldButton';
import { SpringPressable } from '../src/components/SpringPressable';
import { UserAvatar } from '../src/components/UserAvatar';
import { FadeIn } from '../src/components/motion';
import { hapticLight, hapticSelection, hapticSuccess } from '../src/lib/haptics';

interface LoadedProfile {
  displayName?: string;
  phoneE164?: string;
  email?: string;
  role?: UserRole;
}

type ProfileSection = 'account' | 'preferences';

const PROFILE_TABS: readonly { id: ProfileSection; label: string }[] = [
  { id: 'account', label: 'Account' },
  { id: 'preferences', label: 'Preferences' }
];

const WEB_INPUT_RESET: TextStyle | undefined =
  Platform.OS === 'web'
    ? ({ outlineStyle: 'none', outlineWidth: 0 } as unknown as TextStyle)
    : undefined;

export default function ProfileScreen() {
  const router = useRouter();
  const identity = useIdentity();
  const { user, signOutUser } = useAuth();
  const activeRole = useUserRole(identity.uid);
  const { theme, resolvedMode, preference } = useTheme();

  const [profile, setProfile] = useState<LoadedProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState<ProfileSection>('account');
  const [pinCheckEnabled, setPinCheckEnabled] = useState(true);
  const [quietRideEnabled, setQuietRideEnabled] = useState(true);
  const [signingOut, setSigningOut] = useState(false);

  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [nameFeedback, setNameFeedback] = useState('');

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const token = await getFreshFirebaseIdToken();
      if (!token) {
        setProfile(null);
        setLoading(false);
        return;
      }
      const response = await fetch(`${getApiUrl()}/api/v1/profile`, {
        headers: { authorization: `Bearer ${token}` }
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        if (response.status === 404) {
          setProfile(null);
          return;
        }
        const apiErr = ApiErrorResponseSchema.safeParse(body);
        throw new Error(
          apiErr.success
            ? apiErr.data.error.message ?? 'Could not load profile'
            : 'Could not load profile'
        );
      }
      if (typeof body === 'object' && body !== null) {
        const rec = body as Record<string, unknown>;
        const backendRole = rec.role === 'captain' || rec.role === 'rider' ? rec.role : undefined;
        if (backendRole && identity.uid) {
          setStoredUserRole(backendRole, identity.uid);
        }
        setProfile({
          displayName: typeof rec.displayName === 'string' ? rec.displayName : undefined,
          phoneE164: typeof rec.phoneE164 === 'string' ? rec.phoneE164 : undefined,
          email: typeof rec.email === 'string' ? rec.email : undefined,
          role: backendRole
        });
      }
    } catch {
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const resolvedDisplayName =
    identity.displayName !== 'HerWay member' && identity.displayName !== 'Guest'
      ? identity.displayName
      : profile?.displayName?.trim() || user?.displayName?.trim() || 'Verified Commuter';

  const contactLine =
    profile?.phoneE164 || profile?.email || user?.email || user?.phoneNumber || 'Verified HerWay Member';

  const startEditName = () => {
    hapticLight();
    setNameFeedback('');
    setNameDraft(resolvedDisplayName === 'Verified Commuter' ? '' : resolvedDisplayName);
    setEditingName(true);
  };

  const saveFullName = async () => {
    if (savingName) return;
    const cleaned = nameDraft.trim().replace(/\s+/g, ' ');
    const check = ProfileUpsertRequestSchema.safeParse({
      displayName: cleaned,
      preferredLanguage: 'en',
      accessibilityPreferences: []
    });
    if (!check.success) {
      setNameFeedback(check.error.issues[0]?.message ?? 'Enter your full name (2–80 characters).');
      return;
    }

    setSavingName(true);
    setNameFeedback('');
    try {
      const saved = await updateAuthDisplayName(cleaned);
      setProfile((prev) => ({ ...(prev ?? {}), displayName: saved }));
      const token = await getFreshFirebaseIdToken().catch(() => null);
      if (token) {
        await fetch(`${getApiUrl()}/api/v1/profile`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            authorization: `Bearer ${token}`,
            'Idempotency-Key': `profile-name-${Date.now()}`
          },
          body: JSON.stringify(check.data)
        }).catch(() => undefined);
      }
      hapticSuccess();
      setEditingName(false);
      setNameFeedback('Full name updated across HerWay');
    } catch (err) {
      setNameFeedback(err instanceof Error ? err.message : 'Unable to save full name.');
    } finally {
      setSavingName(false);
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOutUser();
      router.replace('/auth');
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.color.surface }]}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* Clean Stack Header with Back + Title + SOS */}
        <View style={styles.topRow}>
          <View style={styles.topLeft}>
            <SpringPressable
              haptic="light"
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
              accessibilityRole="button"
              accessibilityLabel="Go back"
              style={[
                styles.backCircle,
                {
                  backgroundColor: theme.color.surfaceRaised,
                  borderColor: theme.color.border,
                  borderTopColor: theme.color.glassSpecular
                }
              ]}
            >
              <ArrowLeft size={18} color={theme.color.ink} />
            </SpringPressable>
            <Text
              accessibilityRole="header"
              style={[styles.screenTitle, { color: theme.color.ink, fontFamily: theme.font.bold }]}
            >
              Profile
            </Text>
          </View>

          <SosShieldButton compact />
        </View>

        {loading ? (
          <View
            style={[
              styles.loadingBar,
              { backgroundColor: theme.color.surfaceRaised, borderColor: theme.color.border }
            ]}
          >
            <ActivityIndicator size="small" color={theme.color.ink} />
            <Text style={[styles.loadingText, { color: theme.color.textSecondary }]}>
              Syncing account...
            </Text>
          </View>
        ) : null}

        {error ? (
          <View
            style={[
              styles.card,
              { backgroundColor: theme.color.sosSoft, borderColor: theme.color.sosBorder }
            ]}
          >
            <Text style={[styles.errorText, { color: theme.color.sosSubtext }]}>{error}</Text>
          </View>
        ) : null}

        {/* Luminous Specular Hero Identity Card + Full Name Editor */}
        <FadeIn delay={15} translateY={6}>
          <View
            style={[
              styles.heroCard,
              {
                backgroundColor: theme.color.surfaceElevated,
                borderColor: theme.color.border,
                borderTopColor: theme.color.glassSpecular
              }
            ]}
          >
            <View style={styles.identityRow}>
              <View style={styles.avatarWrap}>
                <UserAvatar uri={user?.photoURL} name={resolvedDisplayName} size={60} />
                <View
                  style={[
                    styles.verifiedBadge,
                    { backgroundColor: theme.color.safe, borderColor: theme.color.surfaceElevated }
                  ]}
                >
                  <ShieldCheck size={12} color="#FFFFFF" />
                </View>
              </View>

              <View style={styles.identityCopy}>
                {editingName ? (
                  <View style={styles.nameEditRow}>
                    <TextInput
                      value={nameDraft}
                      onChangeText={setNameDraft}
                      placeholder="Enter your full name"
                      placeholderTextColor={theme.color.muted}
                      maxLength={80}
                      autoFocus
                      returnKeyType="done"
                      onSubmitEditing={() => void saveFullName()}
                      style={[
                        styles.nameInput,
                        {
                          backgroundColor: theme.color.surfaceRaised,
                          borderColor: theme.color.borderDark,
                          color: theme.color.ink,
                          fontFamily: theme.font.semibold
                        },
                        WEB_INPUT_RESET
                      ]}
                    />
                    <SpringPressable
                      onPress={() => void saveFullName()}
                      disabled={savingName}
                      accessibilityRole="button"
                      accessibilityLabel="Save full name"
                      style={[styles.nameIconBtn, { backgroundColor: theme.color.ctaBg }]}
                    >
                      <Check size={15} color={theme.color.ctaText} />
                    </SpringPressable>
                    <SpringPressable
                      onPress={() => setEditingName(false)}
                      accessibilityRole="button"
                      accessibilityLabel="Cancel editing name"
                      style={[
                        styles.nameIconBtn,
                        {
                          backgroundColor: theme.color.surfaceRaised,
                          borderColor: theme.color.border,
                          borderWidth: 1
                        }
                      ]}
                    >
                      <X size={15} color={theme.color.textSecondary} />
                    </SpringPressable>
                  </View>
                ) : (
                  <View style={styles.nameDisplayRow}>
                    <Text
                      numberOfLines={2}
                      style={[
                        styles.memberName,
                        { color: theme.color.ink, fontFamily: theme.font.bold }
                      ]}
                    >
                      {resolvedDisplayName}
                    </Text>
                    <SpringPressable
                      onPress={startEditName}
                      accessibilityRole="button"
                      accessibilityLabel="Edit full name"
                      style={[
                        styles.editPill,
                        {
                          backgroundColor: theme.color.surfaceRaised,
                          borderColor: theme.color.border
                        }
                      ]}
                    >
                      <Pencil size={11} color={theme.color.textSecondary} />
                      <Text
                        style={[
                          styles.editPillText,
                          { color: theme.color.textSecondary, fontFamily: theme.font.semibold }
                        ]}
                      >
                        Edit
                      </Text>
                    </SpringPressable>
                  </View>
                )}

                <Text
                  numberOfLines={1}
                  style={[
                    styles.memberSub,
                    { color: theme.color.textSecondary, fontFamily: theme.font.regular }
                  ]}
                >
                  {contactLine}
                </Text>

                <View style={styles.corridorLine}>
                  <MapPin size={12} color={theme.color.safe} />
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.corridorText,
                      { color: theme.color.muted, fontFamily: theme.font.semibold }
                    ]}
                  >
                    {activeRole === 'captain'
                      ? 'Verified Woman Captain · HITEC City, Hyderabad'
                      : 'Verified Rider · HITEC City, Hyderabad'}
                  </Text>
                </View>
              </View>
            </View>

            {nameFeedback ? (
              <Text
                style={[
                  styles.nameFeedback,
                  {
                    color: nameFeedback.includes('updated')
                      ? theme.color.safe
                      : theme.color.sosSubtext,
                    fontFamily: theme.font.semibold
                  }
                ]}
              >
                {nameFeedback}
              </Text>
            ) : null}
          </View>
        </FadeIn>

        {/* Appearance Card */}
        <FadeIn delay={35} translateY={6}>
          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.color.surfaceRaised,
                borderColor: theme.color.border,
                borderTopColor: theme.color.glassSpecular
              }
            ]}
          >
            <View style={styles.sectionHeaderRow}>
              <Text
                style={[styles.sectionTitle, { color: theme.color.ink, fontFamily: theme.font.bold }]}
              >
                Appearance
              </Text>
              <Text
                style={[
                  styles.modeCaption,
                  { color: theme.color.muted, fontFamily: theme.font.semibold }
                ]}
              >
                {preference === 'auto'
                  ? `Auto (${resolvedMode === 'dark' ? 'Dark' : 'Light'})`
                  : resolvedMode === 'dark'
                    ? 'Obsidian Dark'
                    : 'Porcelain Light'}
              </Text>
            </View>
            <ThemeSwitchPill />
          </View>
        </FadeIn>

        {/* UI-Thread Spring Segmented Tabs */}
        <SlidingSegmentedControl
          options={PROFILE_TABS}
          value={activeTab}
          onChange={setActiveTab}
          variant="elevated"
          height={42}
        />

        {activeTab === 'account' ? (
          <View style={styles.stack}>
            <View
              style={[
                styles.groupedList,
                {
                  backgroundColor: theme.color.surfaceRaised,
                  borderColor: theme.color.border,
                  borderTopColor: theme.color.glassSpecular
                }
              ]}
            >
              <SpringPressable
                onPress={() => router.push('/ride-share?tab=circles')}
                style={[
                  styles.groupedRow,
                  { borderBottomWidth: 1, borderBottomColor: theme.color.borderSubtle }
                ]}
              >
                <View style={[styles.rowIconWell, { backgroundColor: theme.color.primarySoft }]}>
                  <Users size={17} color={theme.color.ink} />
                </View>
                <View style={styles.rowCopy}>
                  <Text
                    numberOfLines={1}
                    style={[styles.rowTitle, { color: theme.color.ink, fontFamily: theme.font.semibold }]}
                  >
                    Corporate Circles
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[styles.rowSub, { color: theme.color.muted }]}
                  >
                    Verified workplace &amp; campus pools
                  </Text>
                </View>
                <ChevronRight size={17} color={theme.color.muted} />
              </SpringPressable>

              <SpringPressable
                onPress={() => router.push('/schedule-ride')}
                style={styles.groupedRow}
              >
                <View style={[styles.rowIconWell, { backgroundColor: theme.color.primarySoft }]}>
                  <PhoneCall size={17} color={theme.color.ink} />
                </View>
                <View style={styles.rowCopy}>
                  <Text
                    numberOfLines={1}
                    style={[styles.rowTitle, { color: theme.color.ink, fontFamily: theme.font.semibold }]}
                  >
                    Scheduled Rides
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[styles.rowSub, { color: theme.color.muted }]}
                  >
                    Plan recurring shifts &amp; airport slots
                  </Text>
                </View>
                <ChevronRight size={17} color={theme.color.muted} />
              </SpringPressable>
            </View>

            <SpringPressable
              onPress={() => {
                setStoredUserRole('captain', identity.uid);
                if (identity.uid) {
                  void ensureCaptainProfile(identity.uid, {
                    displayName: resolvedDisplayName,
                    photoURL: user?.photoURL ?? null,
                    vehicle: 'Maruti Swift Dzire',
                    plate: 'TS 09 HW 2026'
                  }).catch(() => undefined);
                }
                router.push('/captain');
              }}
              style={[styles.captainCard, { backgroundColor: theme.color.ctaBg }]}
            >
              <View style={[styles.rowIconWell, { backgroundColor: 'rgba(11, 11, 13, 0.08)' }]}>
                <CarFront size={18} color={theme.color.ctaText} />
              </View>
              <View style={styles.rowCopy}>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.captainTitle,
                    { color: theme.color.ctaText, fontFamily: theme.font.bold }
                  ]}
                >
                  Captain &amp; Peer Mode
                </Text>
                <Text
                  numberOfLines={1}
                  style={[styles.captainSub, { color: theme.color.ctaText, opacity: 0.72 }]}
                >
                  Accept verified pickups &amp; verify 4-digit Start PINs
                </Text>
              </View>
              <ChevronRight size={18} color={theme.color.ctaText} />
            </SpringPressable>
          </View>
        ) : (
          <View
            style={[
              styles.groupedList,
              {
                backgroundColor: theme.color.surfaceRaised,
                borderColor: theme.color.border,
                borderTopColor: theme.color.glassSpecular
              }
            ]}
          >
            <View
              style={[
                styles.groupedRow,
                { borderBottomWidth: 1, borderBottomColor: theme.color.borderSubtle }
              ]}
            >
              <View style={[styles.rowIconWell, { backgroundColor: theme.color.safeSoft }]}>
                <Sparkles size={16} color={theme.color.safe} />
              </View>
              <View style={styles.rowCopy}>
                <Text
                  numberOfLines={1}
                  style={[styles.rowTitle, { color: theme.color.ink, fontFamily: theme.font.semibold }]}
                >
                  Women-Only Commute
                </Text>
                <Text numberOfLines={1} style={[styles.rowSub, { color: theme.color.muted }]}>
                  Always enforced across HerWay rides &amp; pools
                </Text>
              </View>
              <View style={[styles.badgeGreen, { backgroundColor: theme.color.safeSoft }]}>
                <Text
                  style={[
                    styles.badgeGreenText,
                    { color: theme.color.safe, fontFamily: theme.font.bold }
                  ]}
                >
                  Active
                </Text>
              </View>
            </View>

            <SpringPressable
              onPress={() => {
                hapticSelection();
                setPinCheckEnabled((v) => !v);
              }}
              style={[
                styles.groupedRow,
                { borderBottomWidth: 1, borderBottomColor: theme.color.borderSubtle }
              ]}
            >
              <View style={[styles.rowIconWell, { backgroundColor: theme.color.primarySoft }]}>
                <KeyRound size={16} color={theme.color.ink} />
              </View>
              <View style={styles.rowCopy}>
                <Text
                  numberOfLines={1}
                  style={[styles.rowTitle, { color: theme.color.ink, fontFamily: theme.font.semibold }]}
                >
                  4-Digit Start PIN
                </Text>
                <Text numberOfLines={1} style={[styles.rowSub, { color: theme.color.muted }]}>
                  Confirm PIN before trip begins
                </Text>
              </View>
              <View
                style={[
                  styles.pillToggle,
                  {
                    backgroundColor: pinCheckEnabled
                      ? theme.color.safeSoft
                      : theme.color.surfaceElevated,
                    borderColor: pinCheckEnabled ? theme.color.safeBorder : theme.color.border
                  }
                ]}
              >
                <Text
                  style={[
                    styles.pillToggleText,
                    {
                      color: pinCheckEnabled ? theme.color.safe : theme.color.muted,
                      fontFamily: theme.font.bold
                    }
                  ]}
                >
                  {pinCheckEnabled ? 'On' : 'Off'}
                </Text>
              </View>
            </SpringPressable>

            <SpringPressable
              onPress={() => {
                hapticSelection();
                setQuietRideEnabled((v) => !v);
              }}
              style={styles.groupedRow}
            >
              <View style={[styles.rowIconWell, { backgroundColor: theme.color.primarySoft }]}>
                <ShieldCheck size={16} color={theme.color.ink} />
              </View>
              <View style={styles.rowCopy}>
                <Text
                  numberOfLines={1}
                  style={[styles.rowTitle, { color: theme.color.ink, fontFamily: theme.font.semibold }]}
                >
                  Quiet Cabin Default
                </Text>
                <Text numberOfLines={1} style={[styles.rowSub, { color: theme.color.muted }]}>
                  Low-noise commute preference
                </Text>
              </View>
              <View
                style={[
                  styles.pillToggle,
                  {
                    backgroundColor: quietRideEnabled
                      ? theme.color.safeSoft
                      : theme.color.surfaceElevated,
                    borderColor: quietRideEnabled ? theme.color.safeBorder : theme.color.border
                  }
                ]}
              >
                <Text
                  style={[
                    styles.pillToggleText,
                    {
                      color: quietRideEnabled ? theme.color.safe : theme.color.muted,
                      fontFamily: theme.font.bold
                    }
                  ]}
                >
                  {quietRideEnabled ? 'On' : 'Off'}
                </Text>
              </View>
            </SpringPressable>
          </View>
        )}

        <View style={styles.footerRow}>
          <SpringPressable
            onPress={() => void loadProfile()}
            style={[
              styles.footerBtn,
              { backgroundColor: theme.color.surfaceRaised, borderColor: theme.color.border }
            ]}
          >
            <RefreshCw size={15} color={theme.color.ink} />
            <Text style={[styles.footerBtnText, { color: theme.color.ink, fontFamily: theme.font.semibold }]}>
              Sync Profile
            </Text>
          </SpringPressable>

          <SpringPressable
            onPress={() => void handleSignOut()}
            disabled={signingOut}
            style={[
              styles.signOutBtn,
              { backgroundColor: theme.color.sosSoft, borderColor: theme.color.sosBorder }
            ]}
          >
            <LogOut size={15} color={theme.color.sosSubtext} />
            <Text
              style={[
                styles.signOutText,
                { color: theme.color.sosSubtext, fontFamily: theme.font.semibold }
              ]}
            >
              {signingOut ? 'Signing out...' : 'Sign out'}
            </Text>
          </SpringPressable>
        </View>
        <PwaInstallPill />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { width: '100%' },
  content: {
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 42,
    gap: 16
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12
  },
  topLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12
  },
  backCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  screenTitle: {
    fontSize: 25,
    letterSpacing: -0.5
  },
  loadingBar: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  loadingText: {
    fontSize: 12.5
  },
  heroCard: {
    borderRadius: 24,
    borderWidth: 1,
    padding: 16,
    gap: 10
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14
  },
  avatarWrap: {
    width: 60,
    height: 60,
    position: 'relative',
    flexShrink: 0
  },
  verifiedBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 21,
    height: 21,
    borderRadius: 10.5,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center'
  },
  identityCopy: {
    flex: 1,
    minWidth: 0,
    gap: 3
  },
  nameDisplayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8
  },
  memberName: {
    fontSize: 19,
    lineHeight: 23,
    letterSpacing: -0.35,
    flexShrink: 1
  },
  editPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    flexShrink: 0
  },
  editPillText: {
    fontSize: 11
  },
  nameEditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  nameInput: {
    flex: 1,
    minWidth: 0,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    fontSize: 14
  },
  nameIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  nameFeedback: {
    fontSize: 12
  },
  memberSub: {
    fontSize: 12.5
  },
  corridorLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 2
  },
  corridorText: {
    fontSize: 11.5,
    flexShrink: 1
  },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 15,
    gap: 10
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  sectionTitle: {
    fontSize: 14
  },
  modeCaption: {
    fontSize: 11.5
  },
  stack: {
    gap: 12
  },
  groupedList: {
    borderRadius: 22,
    borderWidth: 1,
    overflow: 'hidden'
  },
  groupedRow: {
    paddingHorizontal: 15,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12
  },
  rowIconWell: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  rowCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2
  },
  rowTitle: {
    fontSize: 14,
    letterSpacing: -0.15
  },
  rowSub: {
    fontSize: 12
  },
  captainCard: {
    borderRadius: 22,
    paddingHorizontal: 15,
    paddingVertical: 15,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12
  },
  captainTitle: {
    fontSize: 14.5,
    letterSpacing: -0.2
  },
  captainSub: {
    fontSize: 12
  },
  badgeGreen: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    flexShrink: 0
  },
  badgeGreenText: {
    fontSize: 11
  },
  pillToggle: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    flexShrink: 0
  },
  pillToggleText: {
    fontSize: 11
  },
  footerRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4
  },
  footerBtn: {
    flex: 1,
    height: 46,
    borderRadius: 15,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7
  },
  footerBtnText: {
    fontSize: 13
  },
  signOutBtn: {
    flex: 1,
    height: 46,
    borderRadius: 15,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7
  },
  signOutText: {
    fontSize: 13
  },
  errorText: {
    fontSize: 13
  }
});
