import { useEffect, useState } from 'react';
import { SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { CarFront, KeyRound, MapPin } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import type { RideStatus } from '@herway/shared';
import { useTheme } from '../../src/context/ThemeContext';
import { SosShieldButton } from '../../src/components/SosShieldButton';
import { SpringPressable } from '../../src/components/SpringPressable';
import { subscribeMyRides, type RideWithPin } from '../../src/firebase/rides';
import { useIdentity } from '../../src/firebase/useIdentity';

function formatRideDate(ms: number): string {
  if (!ms) return 'Recent';
  const d = new Date(ms);
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export default function ActivityScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const identity = useIdentity();

  const [rides, setRides] = useState<RideWithPin[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!identity.ready) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg('');
    return subscribeMyRides(
      identity.uid,
      (next) => {
        setRides(next);
        setLoading(false);
      },
      (err) => {
        setErrorMsg(err.message);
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

  const getStatusStyle = (status: RideStatus) => {
    if (status === 'COMPLETED') {
      return { bg: theme.color.safeSoft, fg: theme.color.safe, label: 'Completed' };
    }
    if (status === 'CANCELLED') {
      return { bg: theme.color.sosSoft, fg: theme.color.sos, label: 'Cancelled' };
    }
    return {
      bg: theme.color.primarySoft,
      fg: theme.color.primary,
      label: status.replace('_', ' ')
    };
  };

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.color.surface }]}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.topRow}>
          <View>
            <Text
              accessibilityRole="header"
              style={[styles.screenTitle, { color: theme.color.ink, fontFamily: theme.font.bold }]}
            >
              Activity
            </Text>
            <Text style={[styles.screenSub, { color: theme.color.textSecondary }]}>
              Recent rides & active trip passes
            </Text>
          </View>

          <SosShieldButton compact />
        </View>

        {loading ? (
          <View
            style={[
              styles.card,
              { backgroundColor: theme.color.surfaceRaised, borderColor: theme.color.border }
            ]}
          >
            <Text style={[styles.mutedText, { color: theme.color.muted }]}>
              Loading your trips...
            </Text>
          </View>
        ) : errorMsg ? (
          <View
            style={[
              styles.card,
              { backgroundColor: theme.color.sosSoft, borderColor: theme.color.sosBorder }
            ]}
          >
            <Text style={[styles.errorText, { color: theme.color.sos }]}>{errorMsg}</Text>
          </View>
        ) : rides.length === 0 ? (
          <View
            style={[
              styles.emptyCard,
              { backgroundColor: theme.color.surfaceRaised, borderColor: theme.color.border }
            ]}
          >
            <View
              style={[styles.emptyIcon, { backgroundColor: theme.color.surfaceElevated }]}
            >
              <CarFront size={22} color={theme.color.primary} />
            </View>
            <Text
              style={[styles.emptyTitle, { color: theme.color.ink, fontFamily: theme.font.bold }]}
            >
              No trips yet
            </Text>
            <Text style={[styles.emptySub, { color: theme.color.textSecondary }]}>
              Book a ride or join a verified office pool to track trips here.
            </Text>
            <SpringPressable
              haptic="light"
              onPress={() => router.push('/destination')}
              style={[styles.ctaBtn, { backgroundColor: theme.color.ctaBg }]}
            >
              <Text
                style={[
                  styles.ctaText,
                  { color: theme.color.ctaText, fontFamily: theme.font.bold }
                ]}
              >
                Plan a ride
              </Text>
            </SpringPressable>
          </View>
        ) : (
          <View style={styles.sectionStack}>
            {activeRides.length > 0 ? (
              <View style={styles.group}>
                <Text
                  style={[
                    styles.eyebrow,
                    { color: theme.color.textSecondary, fontFamily: theme.font.bold }
                  ]}
                >
                  ACTIVE TRIP
                </Text>
                {activeRides.map((ride) => {
                  const badge = getStatusStyle(ride.status);
                  const showPin =
                    ride.status === 'DRIVER_ACCEPTED' || ride.status === 'ARRIVED';
                  return (
                    <SpringPressable
                      key={ride.rideId}
                      haptic="light"
                      onPress={() =>
                        router.push({
                          pathname: '/trip-live',
                          params: { rideId: ride.rideId }
                        })
                      }
                      style={[
                        styles.rideCard,
                        {
                          backgroundColor: theme.color.surfaceRaised,
                          borderColor: theme.color.border
                        }
                      ]}
                    >
                      <View style={styles.cardTop}>
                        <View style={[styles.pill, { backgroundColor: badge.bg }]}>
                          <Text
                            style={[
                              styles.pillText,
                              { color: badge.fg, fontFamily: theme.font.bold }
                            ]}
                          >
                            {badge.label}
                          </Text>
                        </View>
                        {ride.fareQuote ? (
                          <Text
                            style={[
                              styles.fareText,
                              { color: theme.color.ink, fontFamily: theme.font.bold }
                            ]}
                          >
                            ₹{Math.round(ride.fareQuote.amount)}
                          </Text>
                        ) : null}
                      </View>

                      <View style={styles.routeLine}>
                        <MapPin size={14} color={theme.color.primary} />
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.routeTitle,
                            { color: theme.color.ink, fontFamily: theme.font.bold }
                          ]}
                        >
                          {ride.dropoff}
                        </Text>
                      </View>

                      <Text style={[styles.metaText, { color: theme.color.textSecondary }]}>
                        From {ride.pickup} · {formatRideDate(ride.createdAt)}
                      </Text>

                      {showPin ? (
                        <View
                          style={[
                            styles.pinPill,
                            {
                              backgroundColor: theme.color.safeSoft,
                              borderColor: theme.color.safeBorder
                            }
                          ]}
                        >
                          <KeyRound size={12} color={theme.color.safe} />
                          <Text
                            style={[
                              styles.pinText,
                              { color: theme.color.safe, fontFamily: theme.font.bold }
                            ]}
                          >
                            Start PIN {ride.startPin}
                          </Text>
                        </View>
                      ) : null}
                    </SpringPressable>
                  );
                })}
              </View>
            ) : null}

            {pastRides.length > 0 ? (
              <View style={styles.group}>
                <Text
                  style={[
                    styles.eyebrow,
                    { color: theme.color.textSecondary, fontFamily: theme.font.bold }
                  ]}
                >
                  PAST TRIPS
                </Text>
                {pastRides.map((ride) => {
                  const badge = getStatusStyle(ride.status);
                  return (
                    <SpringPressable
                      key={ride.rideId}
                      haptic="light"
                      onPress={() =>
                        router.push({
                          pathname: '/trip-live',
                          params: { rideId: ride.rideId }
                        })
                      }
                      style={[
                        styles.rideCard,
                        {
                          backgroundColor: theme.color.surfaceRaised,
                          borderColor: theme.color.border
                        }
                      ]}
                    >
                      <View style={styles.cardTop}>
                        <View style={[styles.pill, { backgroundColor: badge.bg }]}>
                          <Text
                            style={[
                              styles.pillText,
                              { color: badge.fg, fontFamily: theme.font.bold }
                            ]}
                          >
                            {badge.label}
                          </Text>
                        </View>
                        {ride.fareQuote ? (
                          <Text
                            style={[
                              styles.fareText,
                              { color: theme.color.ink, fontFamily: theme.font.bold }
                            ]}
                          >
                            ₹{Math.round(ride.fareQuote.amount)}
                          </Text>
                        ) : null}
                      </View>

                      <View style={styles.routeLine}>
                        <MapPin size={14} color={theme.color.muted} />
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.routeTitle,
                            { color: theme.color.ink, fontFamily: theme.font.semibold }
                          ]}
                        >
                          {ride.dropoff}
                        </Text>
                      </View>

                      <Text style={[styles.metaText, { color: theme.color.textSecondary }]}>
                        From {ride.pickup} · {formatRideDate(ride.createdAt)}
                      </Text>
                    </SpringPressable>
                  );
                })}
              </View>
            ) : null}
          </View>
        )}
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
    paddingBottom: 108,
    gap: 16
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12
  },
  screenTitle: {
    fontSize: 25,
    letterSpacing: -0.45
  },
  screenSub: {
    fontSize: 13,
    marginTop: 2
  },
  sectionStack: {
    gap: 18
  },
  group: {
    gap: 10
  },
  eyebrow: {
    fontSize: 11,
    letterSpacing: 1.0
  },
  rideCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 15,
    gap: 8
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999
  },
  pillText: {
    fontSize: 11
  },
  fareText: {
    fontSize: 16,
    fontVariant: ['tabular-nums']
  },
  routeLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7
  },
  routeTitle: {
    fontSize: 15,
    flex: 1
  },
  metaText: {
    fontSize: 12
  },
  pinPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    marginTop: 2
  },
  pinText: {
    fontSize: 12,
    fontVariant: ['tabular-nums']
  },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
    gap: 10
  },
  emptyCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 24,
    alignItems: 'center',
    gap: 10
  },
  emptyIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center'
  },
  emptyTitle: {
    fontSize: 17
  },
  emptySub: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19
  },
  ctaBtn: {
    marginTop: 6,
    height: 46,
    paddingHorizontal: 20,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center'
  },
  ctaText: {
    fontSize: 14
  },
  mutedText: {
    fontSize: 13
  },
  errorText: {
    fontSize: 13
  }
});
