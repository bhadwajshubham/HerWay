import { useCallback, useEffect, useState } from 'react';
import { SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  ArrowRight,
  CarFront,
  KeyRound,
  MapPin,
  MessageCircle,
  Navigation,
  ShieldCheck,
  Star
} from 'lucide-react-native';
import type { RideRequest } from '@herway/shared';
import { theme } from '../src/theme';
import { SpringPressable } from '../src/components/SpringPressable';
import { StickyBottomNavigation } from '../src/components/StickyBottomNavigation';
import { ScreenHeader } from '../src/components/ScreenHeader';
import { FadeIn, PopIn } from '../src/components/motion';
import {
  acceptRide,
  advanceRide,
  subscribeOpenRides,
  subscribeRide,
  type RideWithPin
} from '../src/firebase/rides';
import { ensureCaptainProfile, getCaptainProfile } from '../src/firebase/captains';
import { publishLiveLocation, watchDeviceLocation } from '../src/firebase/liveLocation';
import { useIdentity } from '../src/firebase/useIdentity';

const NEXT_ACTION: Partial<Record<RideRequest['status'], string>> = {
  DRIVER_ACCEPTED: 'Mark arrived',
  ARRIVED: 'Verify PIN & Start trip',
  IN_TRANSIT: 'Complete trip'
};

export default function CaptainScreen() {
  const router = useRouter();
  const identity = useIdentity();

  const [rides, setRides] = useState<RideWithPin[]>([]);
  const [loadingRides, setLoadingRides] = useState(true);
  const [active, setActive] = useState<RideWithPin | null>(null);
  const [vehicle, setVehicle] = useState('Maruti Swift Dzire');
  const [plate, setPlate] = useState('TS 09 HW 2026');
  const [pinInput, setPinInput] = useState('');
  const [gpsLive, setGpsLive] = useState(false);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  const activeRideId = active?.rideId ?? '';
  const activeStatus = active?.status;

  useEffect(() => {
    if (!identity.ready || !identity.uid) return;
    void getCaptainProfile(identity.uid).then((profile) => {
      if (!profile) return;
      if (profile.vehicle) setVehicle(profile.vehicle);
      if (profile.plate) setPlate(profile.plate);
    });
  }, [identity.ready, identity.uid]);

  useEffect(() => {
    if (!identity.ready) {
      setLoadingRides(false);
      return;
    }
    setLoadingRides(true);
    return subscribeOpenRides(
      (next) => {
        setRides(next);
        setLoadingRides(false);
      },
      (error) => {
        setStatus(error.message);
        setLoadingRides(false);
      }
    );
  }, [identity.ready]);

  useEffect(() => {
    if (!activeRideId) return;
    return subscribeRide(
      activeRideId,
      (next) => {
        if (!next || next.status === 'COMPLETED' || next.status === 'CANCELLED') {
          setActive(null);
          setPinInput('');
        } else {
          setActive(next);
        }
      },
      (error) => setStatus(error.message)
    );
  }, [activeRideId]);

  useEffect(() => {
    if (
      !activeRideId ||
      !activeStatus ||
      activeStatus === 'COMPLETED' ||
      activeStatus === 'CANCELLED'
    ) {
      setGpsLive(false);
      return;
    }
    const stop = watchDeviceLocation(
      (point) => {
        setGpsLive(true);
        void publishLiveLocation(activeRideId, point).catch(() => undefined);
      },
      () => setGpsLive(false)
    );
    return () => {
      setGpsLive(false);
      stop();
    };
  }, [activeRideId, activeStatus]);

  const onAccept = useCallback(
    async (ride: RideWithPin) => {
      if (busy || !identity.ready) {
        setStatus('Sign in to accept rides as a verified captain.');
        return;
      }
      if (vehicle.trim().length < 2 || plate.trim().length < 3) {
        setStatus('Enter your vehicle model and license plate before accepting.');
        return;
      }
      setBusy(true);
      setStatus('');
      try {
        const captain = await ensureCaptainProfile(identity.uid, {
          displayName: identity.displayName,
          vehicle,
          plate
        });
        await acceptRide(ride.rideId, captain);
        setActive({ ...ride, status: 'DRIVER_ACCEPTED', captain });
        setPinInput('');
      } catch (error) {
        setStatus(error instanceof Error ? error.message : 'Could not accept the ride.');
      } finally {
        setBusy(false);
      }
    },
    [busy, identity, plate, vehicle]
  );

  const onAdvance = useCallback(async () => {
    if (!active || busy || !identity.uid) return;

    if (active.status === 'ARRIVED') {
      const cleanPin = pinInput.replace(/\D/g, '');
      if (cleanPin.length !== 4) {
        setStatus("Enter the rider's 4-digit Start PIN before starting the trip.");
        return;
      }
      if (active.startPin && cleanPin !== active.startPin) {
        setStatus('Incorrect Start PIN. Ask the rider to verify her 4-digit code.');
        return;
      }
    }

    setBusy(true);
    setStatus('');
    try {
      const verifiedPin = active.status === 'ARRIVED' ? pinInput.replace(/\D/g, '') : undefined;
      await advanceRide(active.rideId, active.status, identity.uid, verifiedPin);
      if (active.status === 'ARRIVED') {
        setPinInput('');
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not update the ride.');
    } finally {
      setBusy(false);
    }
  }, [active, busy, identity.uid, pinInput]);

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader badge="CAPTAIN CONSOLE" tone="safe" />

        <FadeIn delay={30}>
          <Text accessibilityRole="header" style={styles.title}>
            Rides near you
          </Text>
          <Text style={styles.subtitle}>
            Accept women-only ride requests in Hyderabad, broadcast live GPS, and verify the
            4-digit Start PIN.
          </Text>
        </FadeIn>

        {/* Vehicle & Plate Setup */}
        <FadeIn delay={60}>
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.microLabel}>CAPTAIN VEHICLE</Text>
              <View style={styles.womenTag}>
                <ShieldCheck size={12} color={theme.color.safe} />
                <Text style={styles.womenTagText}>Online</Text>
              </View>
            </View>
            <View style={styles.vehicleInputsRow}>
              <TextInput
                value={vehicle}
                onChangeText={setVehicle}
                placeholder="Vehicle model"
                placeholderTextColor={theme.color.muted}
                accessibilityLabel="Captain vehicle model"
                style={[styles.inputField, styles.inputFlex]}
              />
              <TextInput
                value={plate}
                onChangeText={setPlate}
                autoCapitalize="characters"
                placeholder="TS 09..."
                placeholderTextColor={theme.color.muted}
                accessibilityLabel="Vehicle license plate"
                style={[styles.inputField, styles.plateInput]}
              />
            </View>
          </View>
        </FadeIn>

        {/* Active Ride Controls */}
        {active && NEXT_ACTION[active.status] ? (
          <PopIn delay={50}>
            <View style={styles.activeCard}>
              <View style={styles.cardHeaderRow}>
                <Text style={styles.activeTitle}>
                  Active ride • {active.status.replace('_', ' ')}
                </Text>
                <View style={styles.gpsBadge}>
                  <Navigation size={11} color={gpsLive ? theme.color.safe : theme.color.muted} />
                  <Text style={[styles.gpsText, gpsLive && styles.gpsTextLive]}>
                    {gpsLive ? 'GPS Live' : 'GPS Ready'}
                  </Text>
                </View>
              </View>

              <Text style={styles.activeRoute}>
                {active.pickup} → {active.dropoff}
              </Text>
              <Text style={styles.riderSub}>
                Rider: {active.riderName} • {active.seats} {active.seats === 1 ? 'seat' : 'seats'}
              </Text>

              {active.status === 'ARRIVED' ? (
                <View style={styles.pinWrap}>
                  <KeyRound size={17} color={theme.color.primary} />
                  <TextInput
                    value={pinInput}
                    onChangeText={setPinInput}
                    keyboardType="number-pad"
                    maxLength={4}
                    placeholder="Enter rider 4-digit PIN"
                    placeholderTextColor={theme.color.muted}
                    accessibilityLabel="Rider 4-digit start PIN"
                    style={styles.pinField}
                  />
                </View>
              ) : null}

              <View style={styles.activeActionsRow}>
                <SpringPressable
                  onPress={() =>
                    router.push({ pathname: '/ride-chat', params: { rideId: active.rideId } })
                  }
                  accessibilityRole="button"
                  style={styles.chatBtn}
                >
                  <MessageCircle size={16} color={theme.color.primary} />
                  <Text style={styles.chatBtnText}>Chat</Text>
                </SpringPressable>

                <SpringPressable
                  onPress={() => void onAdvance()}
                  disabled={busy}
                  accessibilityRole="button"
                  style={[styles.advanceBtn, busy && styles.disabled]}
                >
                  <Text style={styles.primaryBtnText}>{NEXT_ACTION[active.status]}</Text>
                </SpringPressable>
              </View>
            </View>
          </PopIn>
        ) : null}

        {/* Open Ride Queue */}
        <View style={styles.list}>
          {loadingRides ? (
            <View style={styles.skeletonCard} />
          ) : rides.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>Waiting for ride requests</Text>
              <Text style={styles.emptyText}>
                Open women-only requests across Hyderabad appear here automatically in real time.
              </Text>
            </View>
          ) : (
            rides.map((ride, index) => (
              <FadeIn key={ride.rideId} delay={index * 40}>
                <View style={styles.card}>
                  <View style={styles.rideHeader}>
                    <CarFront size={18} color={theme.color.primary} />
                    <Text style={styles.riderName}>{ride.riderName}</Text>
                    {ride.fareQuote ? (
                      <Text style={styles.fareChip}>₹{Math.round(ride.fareQuote.amount)}</Text>
                    ) : null}
                    <View style={styles.womenTag}>
                      <Star size={11} color={theme.color.safe} />
                      <Text style={styles.womenTagText}>Women-only</Text>
                    </View>
                  </View>

                  <View style={styles.routeLine}>
                    <MapPin size={15} color={theme.color.safe} />
                    <Text style={styles.routeText} numberOfLines={1}>
                      {ride.pickup}
                    </Text>
                  </View>
                  <View style={styles.routeLine}>
                    <MapPin size={15} color={theme.color.blush} />
                    <Text style={styles.routeText} numberOfLines={1}>
                      {ride.dropoff}
                    </Text>
                  </View>

                  <SpringPressable
                    onPress={() => void onAccept(ride)}
                    disabled={busy}
                    accessibilityRole="button"
                    style={[styles.primaryBtn, busy && styles.disabled]}
                  >
                    <ShieldCheck size={17} color={theme.color.textOnAccent} />
                    <Text style={styles.primaryBtnText}>Accept ride</Text>
                    <ArrowRight size={16} color={theme.color.textOnAccent} />
                  </SpringPressable>
                </View>
              </FadeIn>
            ))
          )}
        </View>

        {status ? (
          <View accessibilityRole="alert" style={styles.errorBox}>
            <Text style={styles.errorText}>{status}</Text>
          </View>
        ) : null}
      </ScrollView>
      <StickyBottomNavigation />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.surface },
  content: {
    width: '100%',
    paddingHorizontal: theme.layout.screenPadding,
    paddingTop: 14,
    paddingBottom: 112
  },
  title: {
    color: theme.color.white,
    fontSize: 28,
    fontFamily: theme.font.bold,
    letterSpacing: -0.5,
    marginTop: 16
  },
  subtitle: {
    color: theme.color.muted,
    fontSize: 13,
    lineHeight: 19,
    fontFamily: theme.font.regular,
    marginTop: 6
  },
  card: {
    marginTop: 14,
    borderRadius: theme.radius.xl,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surfaceRaised,
    padding: 16
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8
  },
  microLabel: {
    color: theme.color.muted,
    fontSize: 11,
    fontFamily: theme.font.bold,
    letterSpacing: 0.8
  },
  vehicleInputsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10
  },
  inputField: {
    minHeight: 44,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surfaceElevated,
    color: theme.color.white,
    paddingHorizontal: 12,
    fontSize: 13,
    fontFamily: theme.font.semibold
  },
  inputFlex: { flex: 1 },
  plateInput: { width: 126 },
  activeCard: {
    marginTop: 14,
    borderRadius: theme.radius.xl,
    backgroundColor: theme.color.primarySoft,
    borderWidth: 1,
    borderColor: theme.color.primaryBorder,
    padding: 16
  },
  activeTitle: {
    color: theme.color.primary,
    fontFamily: theme.font.bold,
    fontSize: 15
  },
  gpsBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.surfaceRaised
  },
  gpsText: {
    color: theme.color.muted,
    fontSize: 10,
    fontFamily: theme.font.bold
  },
  gpsTextLive: { color: theme.color.safe },
  activeRoute: {
    color: theme.color.white,
    fontSize: 14,
    fontFamily: theme.font.bold,
    marginTop: 8
  },
  riderSub: {
    color: theme.color.textSecondary,
    fontSize: 12,
    fontFamily: theme.font.regular,
    marginTop: 3
  },
  pinWrap: {
    marginTop: 12,
    height: 48,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.primaryBorder,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    gap: 10
  },
  pinField: {
    flex: 1,
    color: theme.color.white,
    fontSize: 16,
    fontFamily: theme.font.bold,
    fontVariant: ['tabular-nums'],
    letterSpacing: 4
  },
  activeActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14
  },
  chatBtn: {
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.primaryBorder,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6
  },
  chatBtnText: {
    color: theme.color.primary,
    fontSize: 13,
    fontFamily: theme.font.bold
  },
  advanceBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.primary,
    alignItems: 'center',
    justifyContent: 'center'
  },
  primaryBtn: {
    marginTop: 14,
    minHeight: 48,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8
  },
  primaryBtnText: {
    color: theme.color.textOnAccent,
    fontSize: 14,
    fontFamily: theme.font.bold
  },
  disabled: { opacity: 0.6 },
  list: { marginTop: 6 },
  skeletonCard: {
    marginTop: 14,
    height: 120,
    borderRadius: theme.radius.xl,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border
  },
  emptyCard: {
    marginTop: 14,
    borderRadius: theme.radius.xl,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surfaceRaised,
    padding: 20,
    alignItems: 'center',
    gap: 6
  },
  emptyTitle: {
    color: theme.color.white,
    fontSize: 15,
    fontFamily: theme.font.bold
  },
  emptyText: {
    color: theme.color.muted,
    textAlign: 'center',
    fontSize: 13,
    lineHeight: 19,
    fontFamily: theme.font.regular
  },
  rideHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  riderName: {
    color: theme.color.white,
    fontSize: 15,
    fontFamily: theme.font.bold,
    flex: 1
  },
  fareChip: {
    color: theme.color.primary,
    fontSize: 14,
    fontFamily: theme.font.bold,
    fontVariant: ['tabular-nums']
  },
  womenTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.safeSoft
  },
  womenTagText: {
    color: theme.color.safe,
    fontSize: 10,
    fontFamily: theme.font.bold
  },
  routeLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10
  },
  routeText: {
    color: theme.color.textSecondary,
    fontSize: 13,
    fontFamily: theme.font.regular,
    flex: 1
  },
  errorBox: {
    marginTop: 14,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.sosSoft,
    borderWidth: 1,
    borderColor: theme.color.sosBorder,
    padding: 12
  },
  errorText: {
    color: theme.color.sosSubtext,
    fontSize: 13,
    fontFamily: theme.font.semibold
  }
});
