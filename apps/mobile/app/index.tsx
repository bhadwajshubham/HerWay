import { useCallback, useEffect, useState } from 'react';
import { SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  Building2,
  ChevronRight,
  Home,
  KeyRound,
  MapPin,
  Search,
  ShieldCheck,
  Siren,
  Star,
  UserRound
} from 'lucide-react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { theme } from '../src/theme';
import { SpringPressable } from '../src/components/SpringPressable';
import { StickyBottomNavigation } from '../src/components/StickyBottomNavigation';
import { OpenStreetMap } from '../src/components/OpenStreetMap';
import { getActiveRideId } from '../src/firebase/activeRide';
import { subscribeRide, type RideWithPin } from '../src/firebase/rides';
import { useIdentity } from '../src/firebase/useIdentity';

const SAVED_SANCTUARIES = [
  {
    id: 'gachibowli',
    title: 'Gachibowli Office',
    subtitle: 'DLF / Financial District, Hyderabad',
    lat: 17.4401,
    lon: 78.3489,
    Icon: Building2
  },
  {
    id: 'madhapur',
    title: 'Madhapur Home',
    subtitle: 'Ayyappa Society / Metro Corridor',
    lat: 17.4486,
    lon: 78.3908,
    Icon: Home
  },
  {
    id: 'jubilee',
    title: 'Jubilee Hills',
    subtitle: 'Road No. 36 / Check Post',
    lat: 17.4326,
    lon: 78.4071,
    Icon: MapPin
  },
  {
    id: 'rgia',
    title: 'RGIA Airport',
    subtitle: 'Shamshabad Terminal Drop',
    lat: 17.2403,
    lon: 78.4294,
    Icon: Star
  }
] as const;

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function Index() {
  const router = useRouter();
  const identity = useIdentity();
  const [activeRideId, setActiveRideId] = useState('');
  const [activeRide, setActiveRide] = useState<RideWithPin | null>(null);

  useFocusEffect(
    useCallback(() => {
      let mounted = true;
      void getActiveRideId().then((storedId) => {
        if (mounted) setActiveRideId(storedId ?? '');
      });
      return () => {
        mounted = false;
      };
    }, [])
  );

  useEffect(() => {
    if (!activeRideId) {
      setActiveRide(null);
      return;
    }
    return subscribeRide(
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
  }, [activeRideId]);

  const firstName = identity.ready
    ? identity.displayName.trim().split(/\s+/)[0] || 'Commuter'
    : '';
  const avatarInitial = firstName ? firstName.charAt(0).toUpperCase() : '';

  const showPinOnHome = Boolean(
    activeRide && (activeRide.status === 'DRIVER_ACCEPTED' || activeRide.status === 'ARRIVED')
  );

  const openOneTapRide = (place: (typeof SAVED_SANCTUARIES)[number]) => {
    router.push({
      pathname: '/ride-options',
      params: {
        destination: place.title,
        lat: String(place.lat),
        lon: String(place.lon),
        pickupMode: 'hitec',
        tier: 'calm'
      }
    });
  };

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* 1. Minimal Concierge Header */}
        <View style={styles.topHeader}>
          <View style={styles.brandRow}>
            <Text accessibilityRole="header" style={styles.brandWordmark}>
              HerWay
            </Text>
            <View style={styles.locationPill}>
              <View style={styles.liveDot} />
              <Text style={styles.locationText}>HITEC City, Hyd</Text>
            </View>
          </View>

          <View style={styles.headerRight}>
            <SpringPressable
              onPress={() => router.push('/safety')}
              accessibilityRole="button"
              accessibilityLabel="Open Safety SOS"
              style={({ pressed }) => [styles.sosPill, pressed && styles.pressed]}
            >
              <Siren size={13} color={theme.color.sos} />
              <Text style={styles.sosText}>SOS</Text>
            </SpringPressable>

            <SpringPressable
              onPress={() => router.push(identity.ready ? '/profile' : '/auth')}
              accessibilityRole="button"
              accessibilityLabel={identity.ready ? 'Open profile' : 'Sign in'}
              style={({ pressed }) => [styles.avatarButton, pressed && styles.pressed]}
            >
              {avatarInitial ? (
                <Text style={styles.avatarLetter}>{avatarInitial}</Text>
              ) : (
                <UserRound size={17} color={theme.color.blush} />
              )}
              {identity.ready ? <View style={styles.avatarVerifiedDot} /> : null}
            </SpringPressable>
          </View>
        </View>

        {/* 2. Calm Editorial Greeting */}
        <View style={styles.greetingBlock}>
          <Text numberOfLines={1} style={styles.greetingTitle}>
            {getTimeGreeting()}
            {firstName ? `, ${firstName}` : ''}
          </Text>
          <View style={styles.statusSubRow}>
            <View style={styles.amberDot} />
            <Text style={styles.statusSubText}>
              Preview mode · Live captain dispatch is not enabled
            </Text>
          </View>
        </View>

        <View style={styles.mapHero}>
          <OpenStreetMap
            height={210}
            latitude={17.4435}
            longitude={78.3772}
            label="HITEC City map preview"
          />
          <View style={styles.mapLocationBadge}>
            <MapPin size={15} color={theme.color.primary} />
            <View>
              <Text style={styles.mapLocationTitle}>HYDERABAD</Text>
              <Text style={styles.mapLocationSubtitle}>HITEC City · Preview area</Text>
            </View>
          </View>
          <View style={styles.mapStatusBadge}>
            <View style={styles.mapStatusDot} />
            <Text style={styles.mapStatusText}>Map preview · no live driver availability</Text>
          </View>
        </View>

        {/* 3. Active demo ride card */}
        {activeRide ? (
          <SpringPressable
            onPress={() =>
              router.push({ pathname: '/trip-live', params: { rideId: activeRide.rideId } })
            }
            accessibilityRole="button"
            style={({ pressed }) => [styles.activeRideCard, pressed && styles.pressed]}
          >
            <View style={styles.activeRideTop}>
              <View style={styles.activeBadge}>
                <View style={styles.liveDot} />
                <Text style={styles.activeBadgeText}>
                  {activeRide.status.replace('_', ' ')}
                </Text>
              </View>
              <Text style={styles.activeOpenText}>Open demo trip →</Text>
            </View>
            <Text numberOfLines={1} style={styles.activeRouteText}>
              {activeRide.pickup} → {activeRide.dropoff}
            </Text>
            {showPinOnHome ? (
              <View style={styles.activePinPill}>
                <KeyRound size={13} color={theme.color.safe} />
                <Text style={styles.activePinText}>Start PIN {activeRide.startPin}</Text>
              </View>
            ) : null}
          </SpringPressable>
        ) : null}

        {/* 4. Hero Destination Trigger Card */}
        <SpringPressable
          onPress={() => router.push('/destination')}
          accessibilityRole="button"
          accessibilityLabel="Where to"
          style={({ pressed }) => [styles.heroSearchCard, pressed && styles.pressed]}
        >
          <View style={styles.heroSearchIcon}>
            <Search size={20} color={theme.color.primary} />
          </View>
          <View style={styles.heroSearchCopy}>
            <Text style={styles.heroSearchTitle}>Where to?</Text>
            <Text style={styles.heroSearchSub}>Choose destination & book women-only ride</Text>
          </View>
          <View style={styles.heroArrowBtn}>
            <ChevronRight size={18} color={theme.color.primary} />
          </View>
        </SpringPressable>

        {/* 5. Frequent destinations */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionEyebrow}>FREQUENT DESTINATIONS</Text>
          <Text style={styles.sectionHint}>1-Tap Ride</Text>
        </View>

        <View style={styles.sanctuaryList}>
          {SAVED_SANCTUARIES.map((place) => {
            const Icon = place.Icon;
            return (
              <SpringPressable
                key={place.id}
                onPress={() => openOneTapRide(place)}
                accessibilityRole="button"
                style={({ pressed }) => [styles.sanctuaryCard, pressed && styles.pressed]}
              >
                <View style={styles.sanctuaryIconWrap}>
                  <Icon size={18} color={theme.color.primary} />
                </View>
                <View style={styles.sanctuaryCopy}>
                  <Text numberOfLines={1} style={styles.sanctuaryTitle}>
                    {place.title}
                  </Text>
                  <Text numberOfLines={1} style={styles.sanctuarySub}>
                    {place.subtitle}
                  </Text>
                </View>
                <ChevronRight size={16} color={theme.color.muted} />
              </SpringPressable>
            );
          })}
        </View>

        {/* 6. Safety information */}
        <View style={styles.shieldCard}>
          <View style={styles.shieldRow}>
            <View style={styles.shieldIconSafe}>
              <KeyRound size={17} color={theme.color.safe} />
            </View>
            <View style={styles.shieldCopy}>
              <Text style={styles.shieldTitle}>4-Digit Start PIN</Text>
              <Text style={styles.shieldSub}>Trip starts only after your PIN matches</Text>
            </View>
            <View style={styles.safePill}>
              <Text style={styles.safePillText}>Active</Text>
            </View>
          </View>

          <View style={styles.shieldDivider} />

          <View style={styles.shieldRow}>
            <View style={styles.shieldIconBrand}>
              <ShieldCheck size={17} color={theme.color.blush} />
            </View>
            <View style={styles.shieldCopy}>
              <Text style={styles.shieldTitle}>Verified Women Captains</Text>
              <Text style={styles.shieldSub}>100% women-only fleet ? 0% commission</Text>
            </View>
            <Text style={styles.guaranteedText}>Enforced</Text>
          </View>
        </View>
      </ScrollView>

      <StickyBottomNavigation />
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
    paddingHorizontal: theme.layout.screenPadding,
    paddingTop: 14,
    paddingBottom: 108,
    gap: 20
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  brandWordmark: {
    color: theme.color.white,
    fontSize: 22,
    fontFamily: theme.font.bold,
    letterSpacing: -0.6
  },
  locationPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.surfaceRaised
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: theme.color.safe
  },
  locationText: {
    color: theme.color.textSecondary,
    fontSize: 11,
    fontFamily: theme.font.semibold
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  sosPill: {
    height: 36,
    paddingHorizontal: 12,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.sosSoft,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5
  },
  sosText: {
    color: theme.color.sos,
    fontSize: 11,
    fontFamily: theme.font.bold,
    letterSpacing: 0.5
  },
  avatarButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: theme.color.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center'
  },
  avatarLetter: {
    color: theme.color.blush,
    fontSize: 15,
    fontFamily: theme.font.bold
  },
  avatarVerifiedDot: {
    position: 'absolute',
    right: -1,
    bottom: -1,
    width: 11,
    height: 11,
    borderRadius: 5.5,
    backgroundColor: theme.color.safe,
    borderWidth: 2,
    borderColor: theme.color.surface
  },
  greetingBlock: {
    gap: 6
  },
  greetingTitle: {
    color: theme.color.white,
    fontSize: 28,
    lineHeight: 34,
    fontFamily: theme.font.bold,
    letterSpacing: -0.7
  },
  mapHero: {
    position: 'relative',
    borderRadius: theme.radius.xl,
    overflow: 'hidden'
  },
  mapLocationBadge: {
    position: 'absolute',
    top: 12,
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    paddingHorizontal: 10,
    paddingVertical: 8
  },
  mapLocationTitle: {
    color: theme.color.primary,
    fontSize: 9,
    fontFamily: theme.font.bold,
    letterSpacing: 0.8
  },
  mapLocationSubtitle: {
    color: theme.color.ink,
    fontSize: 12,
    fontFamily: theme.font.semibold,
    marginTop: 1
  },
  mapStatusBadge: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    right: 104,
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderRadius: theme.radius.pill,
    backgroundColor: 'rgba(29, 41, 37, 0.88)',
    paddingHorizontal: 10,
    paddingVertical: 6
  },
  mapStatusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: theme.color.warning
  },
  mapStatusText: {
    flexShrink: 1,
    color: theme.color.textOnSos,
    fontSize: 10,
    fontFamily: theme.font.semibold
  },
  statusSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7
  },
  amberDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: theme.color.primary
  },
  statusSubText: {
    color: theme.color.textSecondary,
    fontSize: 13,
    fontFamily: theme.font.regular,
    flex: 1
  },
  activeRideCard: {
    borderRadius: theme.radius.xl,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.primaryBorder,
    padding: 16,
    gap: 8,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.08,
    shadowRadius: 18,
    elevation: 3
  },
  activeRideTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  activeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.safeSoft
  },
  activeBadgeText: {
    color: theme.color.safe,
    fontSize: 11,
    fontFamily: theme.font.bold
  },
  activeOpenText: {
    color: theme.color.primary,
    fontSize: 12,
    fontFamily: theme.font.bold
  },
  activeRouteText: {
    color: theme.color.white,
    fontSize: 15,
    fontFamily: theme.font.bold
  },
  activePinPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.surfaceElevated
  },
  activePinText: {
    color: theme.color.safe,
    fontSize: 12,
    fontFamily: theme.font.bold,
    fontVariant: ['tabular-nums']
  },
  heroSearchCard: {
    borderRadius: theme.radius.xl,
    backgroundColor: theme.color.surfaceRaised,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.08,
    shadowRadius: 20,
    elevation: 4
  },
  heroSearchIcon: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: theme.color.primarySoft,
    alignItems: 'center',
    justifyContent: 'center'
  },
  heroSearchCopy: {
    flex: 1
  },
  heroSearchTitle: {
    color: theme.color.white,
    fontSize: 17,
    fontFamily: theme.font.bold,
    letterSpacing: -0.3
  },
  heroSearchSub: {
    color: theme.color.muted,
    fontSize: 12,
    fontFamily: theme.font.regular,
    marginTop: 2
  },
  heroArrowBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: theme.color.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center'
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    paddingHorizontal: 2
  },
  sectionEyebrow: {
    color: theme.color.textSecondary,
    fontSize: 11,
    fontFamily: theme.font.bold,
    letterSpacing: 1
  },
  sectionHint: {
    color: theme.color.primary,
    fontSize: 11,
    fontFamily: theme.font.bold
  },
  sanctuaryList: {
    gap: 10
  },
  sanctuaryCard: {
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.surfaceRaised,
    paddingHorizontal: 14,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13
  },
  sanctuaryIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.color.primarySoft,
    alignItems: 'center',
    justifyContent: 'center'
  },
  sanctuaryCopy: {
    flex: 1
  },
  sanctuaryTitle: {
    color: theme.color.white,
    fontSize: 15,
    fontFamily: theme.font.semibold
  },
  sanctuarySub: {
    color: theme.color.muted,
    fontSize: 12,
    fontFamily: theme.font.regular,
    marginTop: 2
  },
  shieldCard: {
    borderRadius: theme.radius.xl,
    backgroundColor: theme.color.surfaceRaised,
    padding: 16,
    gap: 14
  },
  shieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12
  },
  shieldIconSafe: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: theme.color.safeSoft,
    alignItems: 'center',
    justifyContent: 'center'
  },
  shieldIconBrand: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: theme.color.primarySoft,
    alignItems: 'center',
    justifyContent: 'center'
  },
  shieldCopy: {
    flex: 1
  },
  shieldTitle: {
    color: theme.color.white,
    fontSize: 14,
    fontFamily: theme.font.semibold
  },
  shieldSub: {
    color: theme.color.muted,
    fontSize: 12,
    fontFamily: theme.font.regular,
    marginTop: 1
  },
  shieldDivider: {
    height: 1,
    backgroundColor: theme.color.borderSubtle
  },
  safePill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.safeSoft
  },
  safePillText: {
    color: theme.color.safe,
    fontSize: 11,
    fontFamily: theme.font.bold
  },
  guaranteedText: {
    color: theme.color.blush,
    fontSize: 11,
    fontFamily: theme.font.semibold
  },
  pressed: {
    opacity: 0.85
  }
});
