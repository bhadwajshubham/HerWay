import { useCallback, useEffect, useState } from 'react';
import {
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ViewStyle
} from 'react-native';
import {
  ArrowUpRight,
  AudioLines,
  Briefcase,
  CarFront,
  Check,
  ChevronDown,
  ChevronRight,
  Clock3,
  EyeOff,
  Headphones,
  Home as HomeIcon,
  KeyRound,
  Lightbulb,
  MapPin,
  Navigation,
  PhoneCall,
  Search,
  ShieldCheck,
  TrainFront,
  Users
} from 'lucide-react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SAFE_STEP_GUARDIAN_BONUS_INR, type CabinVibe } from '@herway/shared';
import { useTheme } from '../../src/context/ThemeContext';
import { useConciergeSheet } from '../../src/context/ConciergeSheetContext';
import { AppleBottomSheet } from '../../src/components/AppleBottomSheet';
import { BreathingDot, FadeIn, Pulse } from '../../src/components/motion';
import { SosShieldButton } from '../../src/components/SosShieldButton';
import { SpringPressable } from '../../src/components/SpringPressable';
import { UserAvatar } from '../../src/components/UserAvatar';
import { getActiveRideId, subscribeActiveRideId } from '../../src/firebase/activeRide';
import { subscribeRide, subscribeRiderPin, type RideWithPin } from '../../src/firebase/rides';
import { useIdentity } from '../../src/firebase/useIdentity';
import { useUserRole } from '../../src/auth/userRole';
import { hapticLight, hapticSelection } from '../../src/lib/haptics';

interface VerifiedGate {
  id: string;
  label: string;
  safetyNote: string;
  etaText: string;
  lat: number;
  lon: number;
}

const VERIFIED_PICKUP_GATES: readonly VerifiedGate[] = [
  {
    id: 'mindspace-4',
    label: 'Mindspace Gate 4',
    safetyNote: 'Well-lit security booth · 24/7 guard',
    etaText: '~3 min',
    lat: 17.4435,
    lon: 78.3772
  },
  {
    id: 'cyber-towers',
    label: 'Cyber Towers Porch',
    safetyNote: 'Main drop bay · CCTV & traffic marshals',
    etaText: '~4 min',
    lat: 17.4504,
    lon: 78.3811
  },
  {
    id: 'durgam-metro',
    label: 'Durgam Cheruvu Metro A',
    safetyNote: 'Illuminated station concourse entrance',
    etaText: '~5 min',
    lat: 17.4426,
    lon: 78.3879
  },
  {
    id: 'raheja-plaza',
    label: 'Raheja Plaza Lobby',
    safetyNote: 'Covered corporate pickup shelter',
    etaText: '~3 min',
    lat: 17.4412,
    lon: 78.3788
  }
];

const SAVED_PLACES = [
  {
    id: 'home',
    label: 'Home',
    subtitle: 'Kondapur Botanical Garden Rd',
    etaLabel: '12 min',
    lat: 17.4601,
    lon: 78.3665,
    tier: 'calm',
    Icon: HomeIcon
  },
  {
    id: 'office',
    label: 'Office',
    subtitle: 'Raheja Mindspace IT Park',
    etaLabel: '6 min',
    lat: 17.4412,
    lon: 78.3788,
    tier: 'peer',
    Icon: Briefcase
  },
  {
    id: 'metro',
    label: 'Durgam Metro A',
    subtitle: 'Station Concourse Gate',
    etaLabel: '9 min',
    lat: 17.4426,
    lon: 78.3879,
    tier: 'peer',
    Icon: TrainFront
  }
] as const;

const DEPARTURE_WINDOWS = [
  { id: 'now', chip: 'Now', title: 'Leave now', sub: 'Immediate verified pickup dispatch' },
  { id: '30m', chip: '+30m', title: 'In 30 minutes', sub: 'Reserve a calm pickup window ahead' },
  { id: 'evening', chip: '6:30 PM', title: 'Today · 6:30 PM', sub: 'Peak tech-park departure slot' }
] as const;

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function HomeScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const { openConcierge } = useConciergeSheet();
  const identity = useIdentity();
  const activeRole = useUserRole(identity.uid);

  const [activeRideId, setActiveRideId] = useState('');
  const [activeRide, setActiveRide] = useState<RideWithPin | null>(null);
  const [activePin, setActivePin] = useState('');

  const [selectedGate, setSelectedGate] = useState<VerifiedGate>(VERIFIED_PICKUP_GATES[0]!);
  const [selectedWindow, setSelectedWindow] =
    useState<(typeof DEPARTURE_WINDOWS)[number]>(DEPARTURE_WINDOWS[0]);
  const [privacyDropEnabled, setPrivacyDropEnabled] = useState(true);
  const [safeStepEnabled, setSafeStepEnabled] = useState(
    () => new Date().getHours() >= 19 || new Date().getHours() < 6
  );
  const [vibePreset, setVibePreset] = useState<CabinVibe>('quiet');
  const [notifyFamilyEnabled, setNotifyFamilyEnabled] = useState(
    () => new Date().getHours() >= 20 || new Date().getHours() < 6
  );

  const [gateSheetOpen, setGateSheetOpen] = useState(false);
  const [timeSheetOpen, setTimeSheetOpen] = useState(false);
  const [shieldSheetOpen, setShieldSheetOpen] = useState(false);
  const [familySheetOpen, setFamilySheetOpen] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let mounted = true;
      void getActiveRideId().then((storedId) => {
        if (mounted) setActiveRideId(storedId ?? '');
      });
      const unsubId = subscribeActiveRideId((nextId) => {
        if (mounted) setActiveRideId(nextId ?? '');
      });
      return () => {
        mounted = false;
        unsubId();
      };
    }, [])
  );

  useEffect(() => {
    if (!activeRideId) {
      setActiveRide(null);
      setActivePin('');
      return;
    }
    const unsubRide = subscribeRide(
      activeRideId,
      (next) => {
        if (next && next.status !== 'COMPLETED' && next.status !== 'CANCELLED') {
          setActiveRide(next);
        } else {
          setActiveRide(null);
        }
      },
      () => setActiveRide(null)
    );
    const unsubPin = subscribeRiderPin(activeRideId, setActivePin);
    return () => {
      unsubRide();
      unsubPin();
    };
  }, [activeRideId]);

  const fullName =
    identity.ready && identity.displayName !== 'Guest' && identity.displayName !== 'HerWay member'
      ? identity.displayName
      : 'Verified Commuter';

  const resolvedActivePin = activePin || activeRide?.startPin || '';
  const showPinOnHome = Boolean(
    activeRide &&
      resolvedActivePin &&
      (activeRide.status === 'DRIVER_ACCEPTED' || activeRide.status === 'ARRIVED')
  );

  const privacyNoteParam = undefined;

  const openDestinationSearch = (preferredTier?: 'calm' | 'peer' | 'comfort') => {
    router.push({
      pathname: '/destination',
      params: {
        pickupLabel: selectedGate.label,
        pickupLat: String(selectedGate.lat),
        pickupLon: String(selectedGate.lon),
        pickupMode: 'hitec',
        safeStep: safeStepEnabled ? '1' : '0',
        privacyDrop: privacyDropEnabled ? '1' : '0',
        vibe: vibePreset,
        notifyFamily: notifyFamilyEnabled ? '1' : '0',
        ...(preferredTier ? { tier: preferredTier } : {}),
        ...(privacyNoteParam ? { note: privacyNoteParam } : {})
      }
    });
  };

  const openDirectOptions = (dest: string, lat: number, lon: number, tier = 'calm') => {
    router.push({
      pathname: '/ride-options',
      params: {
        destination: dest,
        lat: String(lat),
        lon: String(lon),
        pickupLabel: selectedGate.label,
        pickupLat: String(selectedGate.lat),
        pickupLon: String(selectedGate.lon),
        pickupMode: 'hitec',
        tier,
        safeStep: safeStepEnabled ? '1' : '0',
        privacyDrop: privacyDropEnabled ? '1' : '0',
        vibe: vibePreset,
        notifyFamily: notifyFamilyEnabled ? '1' : '0',
        ...(privacyNoteParam ? { note: privacyNoteParam } : {})
      }
    });
  };

  const cycleVibe = () => {
    setVibePreset((prev) => (prev === 'quiet' ? 'cool' : prev === 'cool' ? 'calm' : 'quiet'));
  };

  const vibeLabel =
    vibePreset === 'quiet' ? 'Quiet Cabin' : vibePreset === 'cool' ? 'AC High' : 'Calm Ride';

  const activeShieldParts = [
    safeStepEnabled ? 'Safe-Step 90s' : null,
    privacyDropEnabled ? 'Privacy Drop' : null,
    notifyFamilyEnabled ? 'Family Live' : null
  ].filter(Boolean) as string[];

  const cardShadow =
    theme.mode === 'light'
      ? Platform.select<ViewStyle>({
          ios: {
            shadowColor: '#121210',
            shadowOffset: { width: 0, height: 10 },
            shadowOpacity: 0.06,
            shadowRadius: 22
          },
          android: { elevation: 3 },
          default: {
            boxShadow: '0 10px 28px rgba(18, 18, 16, 0.06)'
          } as unknown as ViewStyle
        })
      : undefined;

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.color.surface }]}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* 1. Editorial Unobstructed Full-Name Header */}
        <View style={styles.headerRow}>
          <SpringPressable
            haptic="light"
            onPress={() => router.push('/profile')}
            accessibilityRole="button"
            accessibilityLabel={`Signed in as ${fullName}. Open profile`}
            style={styles.headerLeft}
          >
            <Text style={[styles.greetingEyebrow, { color: theme.color.textSecondary }]}>
              {getTimeGreeting()}
            </Text>
            <Text
              numberOfLines={2}
              style={[
                styles.greetingName,
                { color: theme.color.ink, fontFamily: theme.font.bold }
              ]}
            >
              {fullName}
            </Text>
          </SpringPressable>

          <View style={styles.headerRight}>
            <SpringPressable
              haptic="selection"
              onPress={() => router.push(activeRole === 'captain' ? '/captain' : '/profile')}
              accessibilityRole="button"
              accessibilityLabel={`Active role: ${activeRole === 'captain' ? 'Captain' : 'Rider'}`}
              style={[
                styles.roleHeaderPill,
                {
                  backgroundColor:
                    activeRole === 'captain' ? theme.color.safeSoft : theme.color.surfaceRaised,
                  borderColor:
                    activeRole === 'captain' ? theme.color.safeBorder : theme.color.border
                }
              ]}
            >
              <Text
                style={[
                  styles.roleHeaderPillText,
                  {
                    color: activeRole === 'captain' ? theme.color.safe : theme.color.textSecondary,
                    fontFamily: theme.font.bold
                  }
                ]}
              >
                {activeRole === 'captain' ? 'CAPTAIN' : 'RIDER'}
              </Text>
            </SpringPressable>
            <SpringPressable
              haptic="light"
              onPress={() => router.push('/profile')}
              accessibilityRole="button"
              accessibilityLabel="Open profile"
              style={[styles.avatarRing, { borderColor: theme.color.glassSpecular }]}
            >
              <UserAvatar uri={identity.photoURL} name={fullName} size={38} />
            </SpringPressable>
            <SosShieldButton compact />
          </View>
        </View>

        {/* Active Live Trip Strip (only shown mid-trip) */}
        {activeRide ? (
          <FadeIn delay={0} translateY={6}>
            <SpringPressable
              haptic="light"
              onPress={() =>
                router.push({ pathname: '/trip-live', params: { rideId: activeRide.rideId } })
              }
              accessibilityRole="button"
              style={[
                styles.activeTripCard,
                {
                  backgroundColor: theme.color.surfaceElevated,
                  borderColor: theme.color.safeBorder,
                  borderTopColor: theme.color.glassSpecular
                },
                cardShadow
              ]}
            >
              <View style={styles.activeTopRow}>
                <View style={styles.activeStatusWrap}>
                  <BreathingDot color={theme.color.safe} size={7} />
                  <Text
                    style={[
                      styles.activeStatusLabel,
                      { color: theme.color.safe, fontFamily: theme.font.bold }
                    ]}
                  >
                    {activeRide.status.replace('_', ' ')}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.activeOpenLabel,
                    { color: theme.color.ink, fontFamily: theme.font.semibold }
                  ]}
                >
                  Open trip →
                </Text>
              </View>
              <Text
                numberOfLines={1}
                style={[
                  styles.activeRouteLabel,
                  { color: theme.color.ink, fontFamily: theme.font.semibold }
                ]}
              >
                {activeRide.pickup} → {activeRide.dropoff}
              </Text>
              {showPinOnHome ? (
                <Text
                  style={[
                    styles.activePinLine,
                    { color: theme.color.safe, fontFamily: theme.font.bold }
                  ]}
                >
                  Start PIN {resolvedActivePin}
                </Text>
              ) : null}
            </SpringPressable>
          </FadeIn>
        ) : null}

        {/* 2. Flagship Specular Hero Search Stage */}
        <FadeIn delay={20} translateY={8}>
          <View
            style={[
              styles.heroStage,
              {
                backgroundColor: theme.color.surfaceElevated,
                borderColor: theme.color.border,
                borderTopColor: theme.color.glassSpecular
              },
              cardShadow
            ]}
          >
            {/* Pickup Gate + Trust Line */}
            <View style={styles.heroTopRow}>
              <SpringPressable
                haptic="light"
                onPress={() => setGateSheetOpen(true)}
                accessibilityRole="button"
                accessibilityLabel={`Pickup gate ${selectedGate.label}. Tap to switch`}
                style={styles.gateInlineTrigger}
              >
                <BreathingDot color={theme.color.safe} size={7} />
                <Text
                  numberOfLines={1}
                  style={[
                    styles.gateInlineText,
                    { color: theme.color.ink, fontFamily: theme.font.semibold }
                  ]}
                >
                  {selectedGate.label} · {selectedGate.etaText}
                </Text>
                <ChevronDown size={13} color={theme.color.muted} />
              </SpringPressable>

              <Text style={[styles.verifiedMicro, { color: theme.color.safe, fontFamily: theme.font.semibold }]}>
                Women-Verified
              </Text>
            </View>

            {/* Recessed Search Pill + Voice AI Orb */}
            <View
              style={[
                styles.searchWell,
                {
                  backgroundColor: theme.color.surfaceRaised,
                  borderColor: theme.color.border
                }
              ]}
            >
              <SpringPressable
                haptic="light"
                onPress={() => openDestinationSearch()}
                accessibilityRole="button"
                accessibilityLabel="Where to?"
                style={styles.searchMainTrigger}
              >
                <Search size={18} strokeWidth={2.2} color={theme.color.ink} />
                <Text
                  numberOfLines={1}
                  style={[
                    styles.wherePlaceholder,
                    { color: theme.color.ink, fontFamily: theme.font.bold }
                  ]}
                >
                  Where to?
                </Text>
              </SpringPressable>

              <SpringPressable
                haptic="selection"
                onPress={() => setTimeSheetOpen(true)}
                accessibilityRole="button"
                accessibilityLabel={`Departure window: ${selectedWindow.chip}`}
                style={[
                  styles.nowPill,
                  {
                    backgroundColor: theme.color.surfaceElevated,
                    borderColor: theme.color.border
                  }
                ]}
              >
                <Text
                  style={[
                    styles.nowPillText,
                    { color: theme.color.ink, fontFamily: theme.font.semibold }
                  ]}
                >
                  {selectedWindow.chip}
                </Text>
                <ChevronDown size={12} color={theme.color.muted} />
              </SpringPressable>

              <SpringPressable
                haptic="light"
                onPress={() =>
                  openConcierge({
                    pickupLabel: selectedGate.label,
                    modeHint: 'solo'
                  })
                }
                accessibilityRole="button"
                accessibilityLabel="Call or message Mila ride buddy"
                style={[
                  styles.saathiOrbBtn,
                  {
                    backgroundColor: theme.color.ctaBg
                  }
                ]}
              >
                <Pulse>
                  <AudioLines size={17} color={theme.color.ctaText} />
                </Pulse>
              </SpringPressable>
            </View>
          </View>
        </FadeIn>

        {/* 3. High-Contrast 2-Up Ride Modes + Reserve Action */}
        <FadeIn delay={40} translateY={8}>
          <View style={styles.modesGrid}>
            <View style={styles.primaryPairRow}>
              <SpringPressable
                haptic="light"
                onPress={() => openDestinationSearch('calm')}
                accessibilityRole="button"
                style={[
                  styles.primaryRideCard,
                  { backgroundColor: theme.color.ctaBg },
                  cardShadow
                ]}
              >
                <View style={styles.cardTopRow}>
                  <View style={styles.darkIconBadge}>
                    <CarFront size={19} color={theme.color.ctaText} strokeWidth={2} />
                  </View>
                  <ArrowUpRight size={17} color={theme.color.ctaText} style={{ opacity: 0.7 }} />
                </View>
                <View style={styles.cardBottomCopy}>
                  <Text
                    style={[
                      styles.primaryCardTitle,
                      { color: theme.color.ctaText, fontFamily: theme.font.bold }
                    ]}
                  >
                    Women Cab
                  </Text>
                  <Text
                    style={[
                      styles.primaryCardSub,
                      { color: theme.color.ctaText, opacity: 0.72 }
                    ]}
                  >
                    Captain EV · ~3 min
                  </Text>
                </View>
              </SpringPressable>

              <SpringPressable
                haptic="light"
                onPress={() => openDestinationSearch('peer')}
                accessibilityRole="button"
                style={[
                  styles.secondaryRideCard,
                  {
                    backgroundColor: theme.color.surfaceRaised,
                    borderColor: theme.color.border,
                    borderTopColor: theme.color.glassSpecular
                  },
                  cardShadow
                ]}
              >
                <View style={styles.cardTopRow}>
                  <View
                    style={[
                      styles.softIconBadge,
                      { backgroundColor: theme.color.primarySoft }
                    ]}
                  >
                    <Users size={19} color={theme.color.ink} strokeWidth={1.9} />
                  </View>
                  <Text style={[styles.peerFareBadge, { color: theme.color.safe, fontFamily: theme.font.bold }]}>
                    From ₹150
                  </Text>
                </View>
                <View style={styles.cardBottomCopy}>
                  <Text
                    style={[
                      styles.secondaryCardTitle,
                      { color: theme.color.ink, fontFamily: theme.font.bold }
                    ]}
                  >
                    Peer Lift
                  </Text>
                  <Text style={[styles.secondaryCardSub, { color: theme.color.textSecondary }]}>
                    Verified woman rider
                  </Text>
                </View>
              </SpringPressable>
            </View>

            <SpringPressable
              haptic="light"
              onPress={() => router.push('/schedule-ride')}
              accessibilityRole="button"
              style={[
                styles.reserveBar,
                {
                  backgroundColor: theme.color.surfaceRaised,
                  borderColor: theme.color.border,
                  borderTopColor: theme.color.glassSpecular
                }
              ]}
            >
              <Clock3 size={15} color={theme.color.terracotta} />
              <Text
                numberOfLines={1}
                style={[styles.reserveText, { color: theme.color.ink, fontFamily: theme.font.semibold }]}
              >
                Reserve ahead · Scheduled night or airport pickup
              </Text>
              <ChevronRight size={15} color={theme.color.muted} />
            </SpringPressable>
          </View>
        </FadeIn>

        {/* 4. Hairline Quick Places with Tabular ETAs */}
        <FadeIn delay={60} translateY={8}>
          <View style={styles.placesList}>
            {SAVED_PLACES.map((place, index) => {
              const Icon = place.Icon;
              const isLast = index === SAVED_PLACES.length - 1;
              return (
                <SpringPressable
                  key={place.id}
                  haptic="light"
                  onPress={() => openDirectOptions(place.subtitle, place.lat, place.lon, place.tier)}
                  accessibilityRole="button"
                  accessibilityLabel={`Quick ride to ${place.label}: ${place.subtitle}`}
                  style={[
                    styles.placeRow,
                    !isLast && { borderBottomWidth: 1, borderBottomColor: theme.color.borderSubtle }
                  ]}
                >
                  <View style={[styles.placeIcon, { backgroundColor: theme.color.surfaceRaised }]}>
                    <Icon size={16} color={theme.color.textSecondary} strokeWidth={1.9} />
                  </View>
                  <View style={styles.placeCopy}>
                    <Text
                      numberOfLines={1}
                      style={[styles.placeTitle, { color: theme.color.ink, fontFamily: theme.font.semibold }]}
                    >
                      {place.label}
                    </Text>
                    <Text numberOfLines={1} style={[styles.placeSub, { color: theme.color.muted }]}>
                      {place.subtitle}
                    </Text>
                  </View>
                  <View style={[styles.etaChip, { backgroundColor: theme.color.surfaceRaised }]}>
                    <Text style={[styles.etaChipText, { color: theme.color.textSecondary, fontFamily: theme.font.semibold }]}>
                      {place.etaLabel}
                    </Text>
                  </View>
                </SpringPressable>
              );
            })}
          </View>
        </FadeIn>

        {/* 5. Apple-Wallet Style Night Shield Active Pass */}
        <FadeIn delay={80} translateY={8}>
          <SpringPressable
            haptic="light"
            onPress={() => setShieldSheetOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Customize Night Shield settings"
            style={[
              styles.nightShieldPass,
              {
                backgroundColor: theme.color.surfaceRaised,
                borderColor: theme.color.border,
                borderTopColor: theme.color.glassSpecular
              }
            ]}
          >
            <View style={[styles.shieldIconBadge, { backgroundColor: theme.color.safeSoft }]}>
              <ShieldCheck size={16} color={theme.color.safe} />
            </View>
            <View style={styles.shieldPassCopy}>
              <Text
                numberOfLines={1}
                style={[styles.shieldPassTitle, { color: theme.color.ink, fontFamily: theme.font.bold }]}
              >
                Night Shield {activeShieldParts.length > 0 ? 'Active' : 'Ready'}
              </Text>
              <Text
                numberOfLines={1}
                style={[styles.shieldPassSub, { color: theme.color.textSecondary }]}
              >
                {activeShieldParts.length > 0 ? activeShieldParts.join(' · ') : 'Custom'} · {vibeLabel}
              </Text>
            </View>
            <Text style={[styles.tuneLabel, { color: theme.color.muted, fontFamily: theme.font.semibold }]}>
              Tune ›
            </Text>
          </SpringPressable>
        </FadeIn>
      </ScrollView>

      {/* Night Shield & Verification Sheet */}
      <AppleBottomSheet visible={shieldSheetOpen} onClose={() => setShieldSheetOpen(false)}>
        <View style={styles.sheetHeader}>
          <View style={[styles.sheetBadge, { backgroundColor: theme.color.safeSoft }]}>
            <ShieldCheck size={17} color={theme.color.safe} />
          </View>
          <View style={styles.sheetHeaderCopy}>
            <Text style={[styles.sheetTitle, { color: theme.color.ink, fontFamily: theme.font.bold }]}>
              Night Shield &amp; Cabin Controls
            </Text>
            <Text style={[styles.sheetSub, { color: theme.color.textSecondary }]}>
              Gov-ID + Selfie verified women-only rides with zero-penalty mismatch exit
            </Text>
          </View>
        </View>

        <View style={styles.sheetList}>
          <SpringPressable
            haptic="selection"
            onPress={() => setSafeStepEnabled((prev) => !prev)}
            accessibilityRole="button"
            style={[
              styles.sheetOption,
              {
                backgroundColor: safeStepEnabled ? theme.color.surfaceElevated : theme.color.surfaceRaised,
                borderColor: safeStepEnabled ? theme.color.borderAccent : theme.color.border
              }
            ]}
          >
            <Lightbulb size={16} color={safeStepEnabled ? theme.color.terracotta : theme.color.textSecondary} />
            <View style={styles.sheetOptionCopy}>
              <Text style={[styles.sheetOptionTitle, { color: theme.color.ink, fontFamily: theme.font.semibold }]}>
                Safe-Step 90s Headlight Wait (+₹{SAFE_STEP_GUARDIAN_BONUS_INR})
              </Text>
              <Text style={[styles.sheetOptionSub, { color: theme.color.textSecondary }]}>
                Driver waits with headlights illuminating your path until you tap I&apos;m Inside.
              </Text>
            </View>
            {safeStepEnabled ? <Check size={16} color={theme.color.safe} /> : null}
          </SpringPressable>

          <SpringPressable
            haptic="selection"
            onPress={() => setPrivacyDropEnabled((prev) => !prev)}
            accessibilityRole="button"
            style={[
              styles.sheetOption,
              {
                backgroundColor: privacyDropEnabled ? theme.color.surfaceElevated : theme.color.surfaceRaised,
                borderColor: privacyDropEnabled ? theme.color.safeBorder : theme.color.border
              }
            ]}
          >
            <EyeOff size={16} color={privacyDropEnabled ? theme.color.safe : theme.color.textSecondary} />
            <View style={styles.sheetOptionCopy}>
              <Text style={[styles.sheetOptionTitle, { color: theme.color.ink, fontFamily: theme.font.semibold }]}>
                Privacy Drop (±80m Gate Offset)
              </Text>
              <Text style={[styles.sheetOptionSub, { color: theme.color.textSecondary }]}>
                Stops on a lit corner ~80m before your entrance so your exact home stays private.
              </Text>
            </View>
            {privacyDropEnabled ? <Check size={16} color={theme.color.safe} /> : null}
          </SpringPressable>

          <SpringPressable
            haptic="selection"
            onPress={cycleVibe}
            accessibilityRole="button"
            style={[
              styles.sheetOption,
              { backgroundColor: theme.color.surfaceRaised, borderColor: theme.color.border }
            ]}
          >
            <Headphones size={16} color={theme.color.ink} />
            <View style={styles.sheetOptionCopy}>
              <Text style={[styles.sheetOptionTitle, { color: theme.color.ink, fontFamily: theme.font.semibold }]}>
                Cabin Vibe: {vibeLabel}
              </Text>
              <Text style={[styles.sheetOptionSub, { color: theme.color.textSecondary }]}>
                Tap to cycle Quiet Cabin, AC High, or Calm Ride.
              </Text>
            </View>
          </SpringPressable>

          <SpringPressable
            haptic="light"
            onPress={() => {
              setShieldSheetOpen(false);
              setFamilySheetOpen(true);
            }}
            accessibilityRole="button"
            style={[
              styles.sheetOption,
              {
                backgroundColor: notifyFamilyEnabled ? theme.color.surfaceElevated : theme.color.surfaceRaised,
                borderColor: notifyFamilyEnabled ? theme.color.safeBorder : theme.color.border
              }
            ]}
          >
            <Users size={16} color={notifyFamilyEnabled ? theme.color.safe : theme.color.textSecondary} />
            <View style={styles.sheetOptionCopy}>
              <Text style={[styles.sheetOptionTitle, { color: theme.color.ink, fontFamily: theme.font.semibold }]}>
                Family Live-Widget ({notifyFamilyEnabled ? 'Active after 8PM' : 'Off'})
              </Text>
              <Text style={[styles.sheetOptionSub, { color: theme.color.textSecondary }]}>
                PIN + Plate Lock verification · Preview live family status card
              </Text>
            </View>
            <ChevronRight size={15} color={theme.color.muted} />
          </SpringPressable>

          <View
            style={[
              styles.sheetOption,
              { backgroundColor: theme.color.surfaceRaised, borderColor: theme.color.border }
            ]}
          >
            <KeyRound size={16} color={theme.color.safe} />
            <View style={styles.sheetOptionCopy}>
              <Text style={[styles.sheetOptionTitle, { color: theme.color.ink, fontFamily: theme.font.semibold }]}>
                Zero-Penalty Mismatch Exit
              </Text>
              <Text style={[styles.sheetOptionSub, { color: theme.color.textSecondary }]}>
                Cancel instantly at ₹0 fee if driver or vehicle plate does not match.
              </Text>
            </View>
          </View>
        </View>
      </AppleBottomSheet>

      {/* Verified Pickup Gate Sheet */}
      <AppleBottomSheet visible={gateSheetOpen} onClose={() => setGateSheetOpen(false)}>
        <View style={styles.sheetHeader}>
          <View style={[styles.sheetBadge, { backgroundColor: theme.color.safeSoft }]}>
            <ShieldCheck size={17} color={theme.color.safe} />
          </View>
          <View style={styles.sheetHeaderCopy}>
            <Text style={[styles.sheetTitle, { color: theme.color.ink, fontFamily: theme.font.bold }]}>
              Verified Pickup Gates
            </Text>
            <Text style={[styles.sheetSub, { color: theme.color.textSecondary }]}>
              Well-lit, guarded checkpoints near HITEC City
            </Text>
          </View>
        </View>

        <View style={styles.sheetList}>
          {VERIFIED_PICKUP_GATES.map((gate) => {
            const active = gate.id === selectedGate.id;
            return (
              <SpringPressable
                key={gate.id}
                haptic="selection"
                onPress={() => {
                  setSelectedGate(gate);
                  hapticLight();
                  setGateSheetOpen(false);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[
                  styles.sheetOption,
                  {
                    backgroundColor: active
                      ? theme.color.surfaceElevated
                      : theme.color.surfaceRaised,
                    borderColor: active ? theme.color.borderDark : theme.color.border
                  }
                ]}
              >
                <MapPin size={16} color={active ? theme.color.safe : theme.color.textSecondary} />
                <View style={styles.sheetOptionCopy}>
                  <Text
                    style={[
                      styles.sheetOptionTitle,
                      { color: theme.color.ink, fontFamily: theme.font.semibold }
                    ]}
                  >
                    {gate.label}
                  </Text>
                  <Text style={[styles.sheetOptionSub, { color: theme.color.textSecondary }]}>
                    {gate.safetyNote} · {gate.etaText}
                  </Text>
                </View>
                {active ? <Check size={16} color={theme.color.safe} /> : null}
              </SpringPressable>
            );
          })}
        </View>
      </AppleBottomSheet>

      {/* Departure Window Sheet */}
      <AppleBottomSheet visible={timeSheetOpen} onClose={() => setTimeSheetOpen(false)}>
        <View style={styles.sheetHeader}>
          <View style={[styles.sheetBadge, { backgroundColor: theme.color.primarySoft }]}>
            <Clock3 size={17} color={theme.color.ink} />
          </View>
          <View style={styles.sheetHeaderCopy}>
            <Text style={[styles.sheetTitle, { color: theme.color.ink, fontFamily: theme.font.bold }]}>
              Departure Window
            </Text>
            <Text style={[styles.sheetSub, { color: theme.color.textSecondary }]}>
              Leave immediately or reserve a scheduled ride
            </Text>
          </View>
        </View>

        <View style={styles.sheetList}>
          {DEPARTURE_WINDOWS.map((win) => {
            const active = win.id === selectedWindow.id;
            return (
              <SpringPressable
                key={win.id}
                haptic="selection"
                onPress={() => {
                  hapticSelection();
                  setSelectedWindow(win);
                  setTimeSheetOpen(false);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[
                  styles.sheetOption,
                  {
                    backgroundColor: active
                      ? theme.color.surfaceElevated
                      : theme.color.surfaceRaised,
                    borderColor: active ? theme.color.borderDark : theme.color.border
                  }
                ]}
              >
                <Navigation
                  size={16}
                  color={active ? theme.color.ink : theme.color.textSecondary}
                />
                <View style={styles.sheetOptionCopy}>
                  <Text
                    style={[
                      styles.sheetOptionTitle,
                      { color: theme.color.ink, fontFamily: theme.font.semibold }
                    ]}
                  >
                    {win.title}
                  </Text>
                  <Text style={[styles.sheetOptionSub, { color: theme.color.textSecondary }]}>
                    {win.sub}
                  </Text>
                </View>
                {active ? <Check size={16} color={theme.color.safe} /> : null}
              </SpringPressable>
            );
          })}
        </View>

        <SpringPressable
          haptic="light"
          onPress={() => {
            setTimeSheetOpen(false);
            router.push('/schedule-ride');
          }}
          accessibilityRole="button"
          style={[
            styles.scheduleLinkBtn,
            {
              backgroundColor: theme.color.surfaceElevated,
              borderColor: theme.color.border
            }
          ]}
        >
          <Text
            style={[
              styles.scheduleLinkText,
              { color: theme.color.ink, fontFamily: theme.font.semibold }
            ]}
          >
            Pick custom date &amp; time →
          </Text>
        </SpringPressable>
      </AppleBottomSheet>

      {/* Mom / Family Live-Widget Sheet */}
      <AppleBottomSheet visible={familySheetOpen} onClose={() => setFamilySheetOpen(false)}>
        <View style={styles.sheetHeader}>
          <View style={[styles.sheetBadge, { backgroundColor: theme.color.safeSoft }]}>
            <Users size={17} color={theme.color.safe} />
          </View>
          <View style={styles.sheetHeaderCopy}>
            <Text style={[styles.sheetTitle, { color: theme.color.ink, fontFamily: theme.font.bold }]}>
              Mom / Family Live-Widget
            </Text>
            <Text style={[styles.sheetSub, { color: theme.color.textSecondary }]}>
              Zero-app WhatsApp status card for rides booked after 8:00 PM
            </Text>
          </View>
        </View>

        <View
          style={[
            styles.familyPreviewCard,
            { backgroundColor: theme.color.surfaceElevated, borderColor: theme.color.borderDark }
          ]}
        >
          <View style={styles.familyPreviewHeader}>
            <Text style={[styles.familySender, { color: theme.color.safe, fontFamily: theme.font.bold }]}>
              HERWAY LIVE PASS · HYD-615M
            </Text>
            <Text style={[styles.familyEtaTag, { color: theme.color.ink, fontFamily: theme.font.bold }]}>
              12 min away
            </Text>
          </View>

          <View style={[styles.etaTrack, { backgroundColor: theme.color.surfaceRaised }]}>
            <View style={[styles.etaFill, { backgroundColor: theme.color.safe }]} />
          </View>

          <Text style={[styles.familyCardBody, { color: theme.color.ink, fontFamily: theme.font.semibold }]}>
            {fullName} is with verified Captain Rekha M. · {selectedGate.label} → Home
          </Text>
          <Text style={[styles.familyCardMeta, { color: theme.color.textSecondary }]}>
            Auto-sends &ldquo;{fullName} reached home safely&rdquo; once Safe-Step 90s completes.
          </Text>

          <View style={styles.familyActionsRow}>
            <View
              style={[
                styles.familyActionBtn,
                { backgroundColor: theme.color.surfaceRaised, borderColor: theme.color.border }
              ]}
            >
              <PhoneCall size={13} color={theme.color.ink} />
              <Text style={[styles.familyActionText, { color: theme.color.ink, fontFamily: theme.font.semibold }]}>
                Call Driver
              </Text>
            </View>
            <View
              style={[
                styles.familyActionBtn,
                { backgroundColor: theme.color.surfaceRaised, borderColor: theme.color.border }
              ]}
            >
              <PhoneCall size={13} color={theme.color.safe} />
              <Text style={[styles.familyActionText, { color: theme.color.ink, fontFamily: theme.font.semibold }]}>
                Call Rider
              </Text>
            </View>
          </View>
        </View>

        <SpringPressable
          haptic="selection"
          onPress={() => {
            setNotifyFamilyEnabled((prev) => !prev);
            setFamilySheetOpen(false);
          }}
          style={[styles.primaryActionBtn, { backgroundColor: theme.color.ctaBg }]}
        >
          <Text style={[styles.primaryActionText, { color: theme.color.ctaText, fontFamily: theme.font.bold }]}>
            {notifyFamilyEnabled ? 'Keep Auto-Notify Active (Tap to disable)' : 'Enable Auto-Notify after 8:00 PM'}
          </Text>
        </SpringPressable>
      </AppleBottomSheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { width: '100%' },
  content: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 112,
    gap: 18
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12
  },
  headerLeft: {
    flex: 1,
    minWidth: 0,
    gap: 2
  },
  greetingEyebrow: {
    fontSize: 12.5,
    letterSpacing: 0.2
  },
  greetingName: {
    fontSize: 27,
    lineHeight: 32,
    letterSpacing: -0.6
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 4,
    flexShrink: 0
  },
  roleHeaderPill: {
    height: 28,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  roleHeaderPillText: {
    fontSize: 10,
    letterSpacing: 0.6
  },
  avatarRing: {
    borderRadius: 21,
    borderWidth: 1,
    padding: 1
  },
  activeTripCard: {
    borderRadius: 22,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 6
  },
  activeTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  activeStatusWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7
  },
  activeStatusLabel: {
    fontSize: 11,
    letterSpacing: 0.6
  },
  activeOpenLabel: {
    fontSize: 12
  },
  activeRouteLabel: {
    fontSize: 15,
    letterSpacing: -0.2
  },
  activePinLine: {
    fontSize: 12.5,
    marginTop: 2
  },
  heroStage: {
    borderRadius: 26,
    borderWidth: 1,
    padding: 12,
    gap: 11
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
    paddingTop: 2,
    gap: 8
  },
  gateInlineTrigger: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7
  },
  gateInlineText: {
    fontSize: 13,
    flexShrink: 1
  },
  verifiedMicro: {
    fontSize: 11.5,
    flexShrink: 0
  },
  searchWell: {
    height: 58,
    borderRadius: 29,
    borderWidth: 1,
    paddingLeft: 16,
    paddingRight: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  searchMainTrigger: {
    flex: 1,
    minWidth: 0,
    height: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11
  },
  wherePlaceholder: {
    fontSize: 17,
    letterSpacing: -0.25,
    flexShrink: 1
  },
  nowPill: {
    height: 36,
    paddingHorizontal: 11,
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0
  },
  nowPillText: {
    fontSize: 12.5
  },
  saathiOrbBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  modesGrid: {
    gap: 10
  },
  primaryPairRow: {
    flexDirection: 'row',
    gap: 10
  },
  primaryRideCard: {
    flex: 1,
    minWidth: 0,
    borderRadius: 22,
    padding: 15,
    justifyContent: 'space-between',
    minHeight: 114
  },
  secondaryRideCard: {
    flex: 1,
    minWidth: 0,
    borderRadius: 22,
    borderWidth: 1,
    padding: 15,
    justifyContent: 'space-between',
    minHeight: 114
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6
  },
  darkIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: 'rgba(11, 11, 13, 0.08)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  softIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center'
  },
  peerFareBadge: {
    fontSize: 11.5,
    fontVariant: ['tabular-nums']
  },
  cardBottomCopy: {
    gap: 2
  },
  primaryCardTitle: {
    fontSize: 16,
    letterSpacing: -0.3
  },
  primaryCardSub: {
    fontSize: 12
  },
  secondaryCardTitle: {
    fontSize: 16,
    letterSpacing: -0.3
  },
  secondaryCardSub: {
    fontSize: 12
  },
  reserveBar: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9
  },
  reserveText: {
    flex: 1,
    fontSize: 12.5
  },
  placesList: {
    marginTop: 2
  },
  placeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    gap: 12
  },
  placeIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  placeCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2
  },
  placeTitle: {
    fontSize: 15,
    letterSpacing: -0.2
  },
  placeSub: {
    fontSize: 12.5
  },
  etaChip: {
    borderRadius: 10,
    paddingHorizontal: 9,
    paddingVertical: 5,
    flexShrink: 0
  },
  etaChipText: {
    fontSize: 11.5,
    fontVariant: ['tabular-nums']
  },
  nightShieldPass: {
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11
  },
  shieldIconBadge: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  shieldPassCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2
  },
  shieldPassTitle: {
    fontSize: 13.5
  },
  shieldPassSub: {
    fontSize: 12
  },
  tuneLabel: {
    fontSize: 12.5,
    flexShrink: 0
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  sheetBadge: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center'
  },
  sheetHeaderCopy: {
    flex: 1,
    gap: 2
  },
  sheetTitle: {
    fontSize: 18,
    letterSpacing: -0.3
  },
  sheetSub: {
    fontSize: 12
  },
  sheetList: {
    gap: 8,
    marginTop: 6
  },
  sheetOption: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12
  },
  sheetOptionCopy: {
    flex: 1,
    gap: 2
  },
  sheetOptionTitle: {
    fontSize: 14
  },
  sheetOptionSub: {
    fontSize: 12
  },
  scheduleLinkBtn: {
    marginTop: 4,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  scheduleLinkText: {
    fontSize: 13
  },
  familyPreviewCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    gap: 10,
    marginTop: 4
  },
  familyPreviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  familySender: {
    fontSize: 10,
    letterSpacing: 0.8
  },
  familyEtaTag: {
    fontSize: 12,
    fontVariant: ['tabular-nums']
  },
  etaTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden'
  },
  etaFill: {
    width: '68%',
    height: '100%',
    borderRadius: 3
  },
  familyCardBody: {
    fontSize: 13,
    lineHeight: 18
  },
  familyCardMeta: {
    fontSize: 11,
    lineHeight: 16
  },
  familyActionsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 2
  },
  familyActionBtn: {
    flex: 1,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6
  },
  familyActionText: {
    fontSize: 12
  },
  primaryActionBtn: {
    marginTop: 4,
    height: 48,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center'
  },
  primaryActionText: {
    fontSize: 14
  }
});
