import { useEffect, useState } from 'react';
import { SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  ArrowRight,
  CarFront,
  KeyRound,
  MapPin,
  ShieldCheck,
  UserRound
} from 'lucide-react-native';
import { SpringPressable } from '../src/components/SpringPressable';
import { StickyBottomNavigation } from '../src/components/StickyBottomNavigation';
import { subscribeMyRides, type RideWithPin } from '../src/firebase/rides';
import { useIdentity } from '../src/firebase/useIdentity';
import { theme } from '../src/theme';

function formatRideDate(ms: number): string {
  if (!ms) return 'Recent';
  try {
    return new Date(ms).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return 'Recent';
  }
}

function statusMeta(status: RideWithPin['status']) {
  switch (status) {
    case 'COMPLETED':
      return { label: 'Completed', color: theme.color.safe, bg: theme.color.safeSoft };
    case 'CANCELLED':
      return { label: 'Cancelled', color: theme.color.sos, bg: theme.color.sosSoft };
    case 'IN_TRANSIT':
      return { label: 'In transit', color: theme.color.safe, bg: theme.color.safeSoft };
    case 'ARRIVED':
      return { label: 'Arrived', color: theme.color.safe, bg: theme.color.safeSoft };
    case 'DRIVER_ACCEPTED':
      return { label: 'Captain en route', color: theme.color.primary, bg: theme.color.primarySoft };
    default:
      return { label: 'Searching', color: theme.color.warning, bg: theme.color.warningSoft };
  }
}

export default function ActivityScreen() {
  const router = useRouter();
  const identity = useIdentity();
  const [rides, setRides] = useState<RideWithPin[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!identity.ready || !identity.uid) {
      setRides([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    return subscribeMyRides(
      identity.uid,
      (next) => {
        setRides(next);
        setLoading(false);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      }
    );
  }, [identity.ready, identity.uid]);

  const activeRides = rides.filter(
    (r) => r.status !== 'COMPLETED' && r.status !== 'CANCELLED'
  );
  const pastRides = rides.filter(
    (r) => r.status === 'COMPLETED' || r.status === 'CANCELLED'
  );

  const firstLetter = identity.ready
    ? identity.displayName.trim().charAt(0).toUpperCase() || 'H'
    : '';

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* Top Bar with Profile Avatar */}
        <View style={styles.topRow}>
          <View>
            <Text style={styles.eyebrow}>YOUR JOURNEYS</Text>
            <Text accessibilityRole="header" style={styles.title}>
              Activity
            </Text>
          </View>
          <SpringPressable
            onPress={() => router.push('/profile')}
            accessibilityRole="button"
            accessibilityLabel="Open profile"
            style={styles.avatarBtn}
          >
            {firstLetter ? (
              <Text style={styles.avatarLetter}>{firstLetter}</Text>
            ) : (
              <UserRound size={17} color={theme.color.blush} />
            )}
          </SpringPressable>
        </View>

        {loading ? (
          <View style={styles.skeletonList}>
            <View style={styles.skeletonCard} />
            <View style={styles.skeletonCard} />
            <View style={styles.skeletonCard} />
          </View>
        ) : error ? (
          <View accessibilityRole="alert" style={styles.errorCard}>
            <Text style={styles.errorTitle}>Could not load trip activity</Text>
            <Text style={styles.errorBody}>{error}</Text>
          </View>
        ) : rides.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconWrap}>
              <ShieldCheck size={24} color={theme.color.safe} />
            </View>
            <Text style={styles.emptyTitle}>No trips yet</Text>
            <Text style={styles.emptyBody}>
              Your active rides, 4-digit Start PINs, and completed Hyderabad receipts will appear
              here.
            </Text>
            <SpringPressable
              onPress={() => router.push('/destination')}
              accessibilityRole="button"
              style={styles.primaryCta}
            >
              <CarFront size={17} color={theme.color.textOnAccent} />
              <Text style={styles.primaryCtaText}>Book women-only ride</Text>
              <ArrowRight size={16} color={theme.color.textOnAccent} />
            </SpringPressable>
          </View>
        ) : (
          <>
            {activeRides.length > 0 ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Active right now</Text>
                {activeRides.map((ride) => {
                  const meta = statusMeta(ride.status);
                  const showPin =
                    ride.status === 'DRIVER_ACCEPTED' || ride.status === 'ARRIVED';
                  return (
                    <SpringPressable
                      key={ride.rideId}
                      onPress={() =>
                        router.push({ pathname: '/trip-live', params: { rideId: ride.rideId } })
                      }
                      accessibilityRole="button"
                      style={styles.activeCard}
                    >
                      <View style={styles.cardTopRow}>
                        <View style={[styles.statusPill, { backgroundColor: meta.bg }]}>
                          <Text style={[styles.statusPillText, { color: meta.color }]}>
                            {meta.label}
                          </Text>
                        </View>
                        <Text style={styles.openLiveText}>Open live trip →</Text>
                      </View>

                      <Text numberOfLines={1} style={styles.routeTitle}>
                        {ride.pickup} → {ride.dropoff}
                      </Text>

                      {showPin ? (
                        <View style={styles.pinPill}>
                          <KeyRound size={14} color={theme.color.safe} />
                          <Text style={styles.pinPillText}>Start PIN {ride.startPin}</Text>
                        </View>
                      ) : null}
                    </SpringPressable>
                  );
                })}
              </View>
            ) : null}

            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Past trips</Text>
              {pastRides.length === 0 ? (
                <View style={styles.subtleEmpty}>
                  <Text style={styles.subtleEmptyText}>
                    Completed and cancelled rides will appear here.
                  </Text>
                </View>
              ) : (
                pastRides.map((ride) => {
                  const meta = statusMeta(ride.status);
                  return (
                    <SpringPressable
                      key={ride.rideId}
                      onPress={() =>
                        router.push({ pathname: '/trip-live', params: { rideId: ride.rideId } })
                      }
                      accessibilityRole="button"
                      style={styles.rideCard}
                    >
                      <View style={styles.cardTopRow}>
                        <View style={[styles.statusPill, { backgroundColor: meta.bg }]}>
                          <Text style={[styles.statusPillText, { color: meta.color }]}>
                            {meta.label}
                          </Text>
                        </View>
                        {ride.fareQuote ? (
                          <Text style={styles.fareText}>
                            ₹{Math.round(ride.fareQuote.amount)}
                          </Text>
                        ) : null}
                      </View>

                      <View style={styles.routeLine}>
                        <MapPin size={14} color={theme.color.primary} />
                        <Text numberOfLines={1} style={styles.routeText}>
                          {ride.dropoff}
                        </Text>
                      </View>

                      <Text style={styles.metaText}>
                        From {ride.pickup} • {formatRideDate(ride.createdAt)}
                      </Text>
                    </SpringPressable>
                  );
                })
              )}
            </View>
          </>
        )}
      </ScrollView>
      <StickyBottomNavigation />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.surface },
  scroll: { width: '100%' },
  content: {
    paddingHorizontal: theme.layout.screenPadding,
    paddingTop: theme.spacing.lg,
    paddingBottom: 112,
    gap: theme.spacing.lg
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  eyebrow: {
    color: theme.color.muted,
    fontSize: 10,
    fontFamily: theme.font.bold,
    letterSpacing: 0.9
  },
  title: {
    color: theme.color.white,
    fontSize: 28,
    lineHeight: 34,
    fontFamily: theme.font.serif,
    fontWeight: '700',
    marginTop: 2
  },
  avatarBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.color.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.color.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center'
  },
  avatarLetter: {
    color: theme.color.blush,
    fontSize: 15,
    fontFamily: theme.font.serif,
    fontWeight: '700'
  },
  skeletonList: { gap: theme.spacing.md },
  skeletonCard: {
    height: 104,
    borderRadius: theme.radius.xl,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border
  },
  errorCard: {
    borderRadius: theme.radius.xl,
    backgroundColor: theme.color.sosSoft,
    borderWidth: 1,
    borderColor: theme.color.sosBorder,
    padding: theme.spacing.lg,
    gap: 4
  },
  errorTitle: {
    color: theme.color.white,
    fontSize: 15,
    fontFamily: theme.font.bold
  },
  errorBody: {
    color: theme.color.sosSubtext,
    fontSize: 12,
    fontFamily: theme.font.regular
  },
  emptyCard: {
    borderRadius: theme.radius.xxl,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border,
    padding: theme.spacing.xl,
    alignItems: 'center',
    gap: theme.spacing.sm
  },
  emptyIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: theme.color.safeSoft,
    borderWidth: 1,
    borderColor: theme.color.safeBorder,
    alignItems: 'center',
    justifyContent: 'center'
  },
  emptyTitle: {
    color: theme.color.white,
    fontSize: 18,
    fontFamily: theme.font.bold,
    marginTop: 4
  },
  emptyBody: {
    color: theme.color.muted,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    fontFamily: theme.font.regular
  },
  primaryCta: {
    marginTop: theme.spacing.sm,
    minHeight: theme.touchTarget,
    paddingHorizontal: theme.spacing.xl,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm
  },
  primaryCtaText: {
    color: theme.color.textOnAccent,
    fontSize: 14,
    fontFamily: theme.font.bold
  },
  section: { gap: theme.spacing.md },
  sectionTitle: {
    color: theme.color.white,
    fontSize: 15,
    fontFamily: theme.font.bold
  },
  activeCard: {
    borderRadius: theme.radius.xl,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.primary,
    padding: theme.spacing.lg,
    gap: theme.spacing.sm
  },
  rideCard: {
    borderRadius: theme.radius.xl,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border,
    padding: theme.spacing.lg,
    gap: theme.spacing.sm
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.sm
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: theme.radius.pill
  },
  statusPillText: {
    fontSize: 11,
    fontFamily: theme.font.bold
  },
  openLiveText: {
    color: theme.color.primary,
    fontSize: 12,
    fontFamily: theme.font.bold
  },
  routeTitle: {
    color: theme.color.white,
    fontSize: 15,
    fontFamily: theme.font.bold
  },
  pinPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.safeSoft,
    borderWidth: 1,
    borderColor: theme.color.safeBorder
  },
  pinPillText: {
    color: theme.color.safe,
    fontSize: 12,
    fontFamily: theme.font.bold,
    fontVariant: ['tabular-nums']
  },
  fareText: {
    color: theme.color.blush,
    fontSize: 16,
    fontFamily: theme.font.bold,
    fontVariant: ['tabular-nums']
  },
  routeLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7
  },
  routeText: {
    flex: 1,
    color: theme.color.white,
    fontSize: 14,
    fontFamily: theme.font.bold
  },
  metaText: {
    color: theme.color.muted,
    fontSize: 12,
    fontFamily: theme.font.regular
  },
  subtleEmpty: {
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border,
    padding: theme.spacing.lg
  },
  subtleEmptyText: {
    color: theme.color.muted,
    fontSize: 13,
    fontFamily: theme.font.regular
  }
});
