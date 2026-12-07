import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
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
  ArrowRight,
  CheckCircle2,
  Headphones,
  IndianRupee,
  KeyRound,
  Lightbulb,
  MapPin,
  MessageCircle,
  Navigation,
  ShieldCheck,
  Star
} from 'lucide-react-native';
import { SAFE_STEP_GUARDIAN_BONUS_INR, type RideRequest } from '@herway/shared';
import { useTheme } from '../src/context/ThemeContext';
import { useConciergeSheet } from '../src/context/ConciergeSheetContext';
import { setStoredUserRole } from '../src/auth/userRole';
import type { AppTheme } from '../src/theme';
import { SpringPressable } from '../src/components/SpringPressable';
import { StickyBottomNavigation } from '../src/components/StickyBottomNavigation';
import { ScreenHeader } from '../src/components/ScreenHeader';
import { OpenStreetMap } from '../src/components/OpenStreetMap';
import { UserAvatar } from '../src/components/UserAvatar';
import { VehicleShowcase } from '../src/components/VehicleShowcase';
import { FadeIn, PopIn } from '../src/components/motion';
import { hapticLight, hapticSuccess } from '../src/lib/haptics';
import {
  fetchOsrmRoute,
  formatDistanceKm,
  formatEtaMinutes,
  type OsrmRouteResult
} from '../src/domain/osrm';
import {
  acceptRide,
  advanceRide,
  cancelRide,
  confirmRidePayment,
  subscribeCaptainRides,
  subscribeOpenRides,
  type RideWithPin
} from '../src/firebase/rides';
import { ensureCaptainProfile, getCaptainProfile } from '../src/firebase/captains';
import { publishLiveLocation, watchDeviceLocation } from '../src/firebase/liveLocation';
import { useIdentity } from '../src/firebase/useIdentity';

const WEB_INPUT_RESET: TextStyle | undefined =
  Platform.OS === 'web'
    ? ({ outlineStyle: 'none', outlineWidth: 0 } as unknown as TextStyle)
    : undefined;

const NEXT_ACTION: Partial<Record<RideRequest['status'], string>> = {
  DRIVER_ACCEPTED: 'Mark arrived',
  ARRIVED: 'Verify PIN & Start trip',
  IN_TRANSIT: 'Complete trip'
};

export default function CaptainScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const { openConcierge } = useConciergeSheet();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const identity = useIdentity();

  useEffect(() => {
    if (identity.uid) {
      setStoredUserRole('captain', identity.uid);
    }
  }, [identity.uid]);

  const [rides, setRides] = useState<RideWithPin[]>([]);
  const [captainRides, setCaptainRides] = useState<RideWithPin[]>([]);
  const [loadingRides, setLoadingRides] = useState(true);
  const [vehicle, setVehicle] = useState('Toyota Fortuner');
  const [plate, setPlate] = useState('TS 09 HW 2026');
  const [pinInput, setPinInput] = useState('');
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [gpsLive, setGpsLive] = useState(false);
  const [captainFix, setCaptainFix] = useState<{ lat: number; lng: number } | null>(null);
  const [activeRoute, setActiveRoute] = useState<OsrmRouteResult | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  const active = useMemo(
    () =>
      captainRides.find(
        (r) => r.status !== 'COMPLETED' && r.status !== 'CANCELLED'
      ) ?? null,
    [captainRides]
  );
  const unsettledRide = useMemo(
    () =>
      captainRides.find(
        (r) => r.status === 'COMPLETED' && r.paymentStatus !== 'PAID'
      ) ?? null,
    [captainRides]
  );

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
    if (!identity.ready || !identity.uid) {
      setCaptainRides([]);
      return;
    }
    return subscribeCaptainRides(
      identity.uid,
      (next) => setCaptainRides(next),
      (error) => setStatus(error.message)
    );
  }, [identity.ready, identity.uid]);

  useEffect(() => {
    if (
      !activeRideId ||
      !activeStatus ||
      activeStatus === 'COMPLETED' ||
      activeStatus === 'CANCELLED'
    ) {
      setGpsLive(false);
      setCaptainFix(null);
      return;
    }
    const stop = watchDeviceLocation(
      (point) => {
        setGpsLive(true);
        setCaptainFix(point);
        void publishLiveLocation(activeRideId, point).catch(() => undefined);
      },
      () => setGpsLive(false)
    );
    return () => {
      setGpsLive(false);
      stop();
    };
  }, [activeRideId, activeStatus]);

  useEffect(() => {
    if (!active) {
      setActiveRoute(null);
      return;
    }
    const pickupPt =
      active.pickupPoint.lat !== 0 && active.pickupPoint.lng !== 0
        ? active.pickupPoint
        : { lat: 17.4435, lng: 78.3772 };
    const dropoffPt =
      active.dropoffPoint.lat !== 0 && active.dropoffPoint.lng !== 0
        ? active.dropoffPoint
        : { lat: 17.4401, lng: 78.3489 };
    const controller = new AbortController();
    void fetchOsrmRoute(pickupPt, dropoffPt, controller.signal)
      .then((res) => setActiveRoute(res))
      .catch(() => setActiveRoute(null));
    return () => controller.abort();
  }, [
    active?.rideId,
    active?.pickupPoint.lat,
    active?.pickupPoint.lng,
    active?.dropoffPoint.lat,
    active?.dropoffPoint.lng
  ]);

  const onAccept = useCallback(
    async (ride: RideWithPin) => {
      if (busy || !identity.ready) {
        setStatus('Sign in to accept rides as a verified captain.');
        return;
      }
      if (active) {
        setStatus('Complete or cancel your active ride before accepting another.');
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
          photoURL: identity.photoURL,
          vehicle,
          plate
        });
        await acceptRide(ride.rideId, captain);
        hapticSuccess();
        setPinInput('');
      } catch (error) {
        setStatus(error instanceof Error ? error.message : 'Could not accept the ride.');
      } finally {
        setBusy(false);
      }
    },
    [active, busy, identity, plate, vehicle]
  );

  const onAdvance = useCallback(async () => {
    if (!active || busy || !identity.uid) return;

    if (active.status === 'ARRIVED') {
      const cleanPin = pinInput.replace(/\D/g, '');
      if (cleanPin.length !== 4) {
        setStatus("Enter the rider's 4-digit Start PIN before starting the trip.");
        return;
      }
    }

    setBusy(true);
    setStatus('');
    try {
      const verifiedPin = active.status === 'ARRIVED' ? pinInput.replace(/\D/g, '') : undefined;
      const nextState = await advanceRide(active.rideId, active.status, identity.uid, verifiedPin);
      hapticSuccess();
      if (active.status === 'ARRIVED' || nextState === 'COMPLETED') {
        setPinInput('');
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not update the ride.');
    } finally {
      setBusy(false);
    }
  }, [active, busy, identity.uid, pinInput]);

  const onCancelActive = useCallback(() => {
    if (!active || busy || !identity.uid) return;
    const runCancel = () => {
      setBusy(true);
      setStatus('');
      void cancelRide(active.rideId, identity.uid)
        .then(() => {
          hapticLight();
          setPinInput('');
        })
        .catch((err: unknown) =>
          setStatus(err instanceof Error ? err.message : 'Could not cancel ride.')
        )
        .finally(() => setBusy(false));
    };

    if (Platform.OS === 'web') {
      if (!confirmingCancel) {
        setConfirmingCancel(true);
        return;
      }
      setConfirmingCancel(false);
      runCancel();
      return;
    }

    Alert.alert('Cancel ride?', 'The customer will be notified immediately.', [
      { text: 'Keep ride', style: 'cancel' },
      { text: 'Cancel ride', style: 'destructive', onPress: runCancel }
    ]);
  }, [active, busy, confirmingCancel, identity.uid]);

  const onConfirmPayment = useCallback(
    async (ride: RideWithPin) => {
      if (busy || !identity.uid) return;
      setBusy(true);
      setStatus('');
      try {
        await confirmRidePayment(ride.rideId, identity.uid);
        hapticSuccess();
        setStatus(`Payment confirmed for ${ride.riderName}.`);
      } catch (err) {
        setStatus(err instanceof Error ? err.message : 'Could not confirm payment.');
      } finally {
        setBusy(false);
      }
    },
    [busy, identity.uid]
  );

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader badge="CAPTAIN CONSOLE" tone="safe" />

        <View style={styles.roleSwitchRow}>
          <SpringPressable
            onPress={() =>
              openConcierge({
                persona: 'captain',
                pickupLabel: 'Mindspace Gate 4, HITEC City'
              })
            }
            accessibilityRole="button"
            style={styles.captainBuddyBtn}
          >
            <Headphones size={14} color={theme.color.ctaText} />
            <Text style={styles.captainBuddyText}>Ask Mila (Captain)</Text>
          </SpringPressable>
          <SpringPressable
            onPress={() => {
              setStoredUserRole('rider', identity.uid);
              router.replace('/');
            }}
            accessibilityRole="button"
            style={styles.switchRiderBtn}
          >
            <Text style={styles.switchRiderText}>Switch to Rider →</Text>
          </SpringPressable>
        </View>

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
              <View style={styles.captainIdentityWrap}>
                <UserAvatar uri={identity.photoURL} name={identity.displayName} size={34} />
                <View>
                  <Text style={styles.microLabel}>CAPTAIN VEHICLE</Text>
                  <Text style={styles.captainProfileName}>{identity.displayName}</Text>
                </View>
              </View>
              <View style={styles.womenTag}>
                <ShieldCheck size={12} color={theme.color.safe} />
                <Text style={styles.womenTagText}>Online</Text>
              </View>
            </View>
            <VehicleShowcase
              variant="hero"
              vehicleName={vehicle}
              plate={plate}
              badgeText="Registered Vehicle"
            />
            <View style={styles.vehicleInputsRow}>
              <TextInput
                value={vehicle}
                onChangeText={setVehicle}
                placeholder="Vehicle model"
                placeholderTextColor={theme.color.muted}
                accessibilityLabel="Captain vehicle model"
                style={[styles.inputField, styles.inputFlex, WEB_INPUT_RESET]}
              />
              <TextInput
                value={plate}
                onChangeText={setPlate}
                autoCapitalize="characters"
                placeholder="TS 09..."
                placeholderTextColor={theme.color.muted}
                accessibilityLabel="Vehicle license plate"
                style={[styles.inputField, styles.plateInput, WEB_INPUT_RESET]}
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

              {active.safeStepWait || (active.vibePreset && active.vibePreset !== 'calm') ? (
                <View style={styles.captainPrefsRow}>
                  {active.safeStepWait ? (
                    <View style={styles.bonusChip}>
                      <Lightbulb size={12} color={theme.color.warning} />
                      <Text style={styles.bonusChipText}>
                        Safe-Step 90s · +₹{SAFE_STEP_GUARDIAN_BONUS_INR} Bonus
                      </Text>
                    </View>
                  ) : null}
                  {active.vibePreset && active.vibePreset !== 'calm' ? (
                    <View style={styles.vibeChip}>
                      <Headphones size={12} color={theme.color.ink} />
                      <Text style={styles.vibeChipText}>
                        {active.vibePreset === 'quiet' ? 'Quiet · No Small Talk' : 'AC High'}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}

              <View style={styles.activeMapBox}>
                <OpenStreetMap
                  height={168}
                  latitude={captainFix?.lat ?? (active.pickupPoint.lat || 17.4435)}
                  longitude={captainFix?.lng ?? (active.pickupPoint.lng || 78.3772)}
                  pickup={
                    active.pickupPoint.lat !== 0
                      ? active.pickupPoint
                      : { lat: 17.4435, lng: 78.3772 }
                  }
                  dropoff={
                    active.dropoffPoint.lat !== 0
                      ? active.dropoffPoint
                      : { lat: 17.4401, lng: 78.3489 }
                  }
                  captain={captainFix ?? undefined}
                  routeCoordinates={activeRoute?.coordinates}
                  label="Active captain pickup and route map"
                />
                {activeRoute ? (
                  <View style={styles.activeEtaChip}>
                    <Text style={styles.activeEtaText}>
                      {formatDistanceKm(activeRoute.distanceKm)} · ~
                      {formatEtaMinutes(activeRoute.durationMin)}
                    </Text>
                  </View>
                ) : null}
              </View>

              {active.status === 'ARRIVED' ? (
                <View style={styles.pinWrap}>
                  <KeyRound size={17} color={theme.color.primary} />
                  <TextInput
                    value={pinInput}
                    onChangeText={(text) => setPinInput(text.replace(/\D/g, '').slice(0, 4))}
                    keyboardType="number-pad"
                    maxLength={4}
                    placeholder="Enter rider 4-digit PIN"
                    placeholderTextColor={theme.color.muted}
                    accessibilityLabel="Rider 4-digit start PIN"
                    style={[styles.pinField, WEB_INPUT_RESET]}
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
                  haptic="light"
                  onPress={() => void onAdvance()}
                  disabled={busy}
                  accessibilityRole="button"
                  style={[styles.advanceBtn, busy && styles.disabled]}
                >
                  <Text style={styles.primaryBtnText}>{NEXT_ACTION[active.status]}</Text>
                </SpringPressable>
              </View>

              {active.status === 'DRIVER_ACCEPTED' ||
              active.status === 'ARRIVED' ||
              active.status === 'IN_TRANSIT' ? (
                <SpringPressable
                  haptic="light"
                  onPress={onCancelActive}
                  disabled={busy}
                  accessibilityRole="button"
                  style={styles.cancelActiveBtn}
                >
                  <Text style={styles.cancelActiveText}>
                    {confirmingCancel ? 'Tap again to confirm cancel' : 'Cancel ride'}
                  </Text>
                </SpringPressable>
              ) : null}
            </View>
          </PopIn>
        ) : null}

        {/* Completed Ride Payment Confirmation */}
        {unsettledRide ? (
          <PopIn delay={40}>
            <View style={styles.paymentCard}>
              <View style={styles.cardHeaderRow}>
                <View style={styles.paymentTitleRow}>
                  <IndianRupee size={16} color={theme.color.primary} />
                  <Text style={styles.activeTitle}>Collect & Confirm Fare</Text>
                </View>
                <Text style={styles.fareChip}>
                  ₹{Math.round(unsettledRide.fareQuote?.amount ?? 0)}
                </Text>
              </View>
              <Text style={styles.riderSub}>
                {unsettledRide.riderName} • {unsettledRide.pickup} → {unsettledRide.dropoff}
              </Text>
              <Text style={styles.paymentMeta}>
                {unsettledRide.paymentStatus === 'PENDING_CONFIRMATION'
                  ? `Customer marked paid via ${unsettledRide.paymentMethod ?? 'UPI/Cash'}`
                  : 'Waiting for customer to select UPI or Cash'}
              </Text>
              <SpringPressable
                haptic="light"
                disabled={busy || unsettledRide.paymentStatus !== 'PENDING_CONFIRMATION'}
                onPress={() => void onConfirmPayment(unsettledRide)}
                accessibilityRole="button"
                style={[
                  styles.primaryBtn,
                  (busy || unsettledRide.paymentStatus !== 'PENDING_CONFIRMATION') && styles.disabled
                ]}
              >
                <CheckCircle2 size={16} color={theme.color.textOnAccent} />
                <Text style={styles.primaryBtnText}>
                  {unsettledRide.paymentStatus === 'PENDING_CONFIRMATION'
                    ? 'Confirm Payment Received'
                    : 'Waiting for customer payment'}
                </Text>
              </SpringPressable>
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
                    <UserAvatar
                      uri={ride.riderPhotoURL}
                      name={ride.riderName}
                      size={32}
                    />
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

                  {ride.safeStepWait || (ride.vibePreset && ride.vibePreset !== 'calm') ? (
                    <View style={styles.captainPrefsRow}>
                      {ride.safeStepWait ? (
                        <View style={styles.bonusChip}>
                          <Lightbulb size={12} color={theme.color.warning} />
                          <Text style={styles.bonusChipText}>
                            Safe-Step +₹{SAFE_STEP_GUARDIAN_BONUS_INR} Bonus
                          </Text>
                        </View>
                      ) : null}
                      {ride.vibePreset && ride.vibePreset !== 'calm' ? (
                        <View style={styles.vibeChip}>
                          <Headphones size={12} color={theme.color.ink} />
                          <Text style={styles.vibeChipText}>
                            {ride.vibePreset === 'quiet' ? 'Quiet Ride' : 'AC High'}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  ) : null}

                  <SpringPressable
                    onPress={() => void onAccept(ride)}
                    disabled={busy || Boolean(active)}
                    accessibilityRole="button"
                    style={[styles.primaryBtn, (busy || Boolean(active)) && styles.disabled]}
                  >
                    <ShieldCheck size={17} color={theme.color.textOnAccent} />
                    <Text style={styles.primaryBtnText}>
                      {active ? 'Finish current ride first' : 'Accept ride'}
                    </Text>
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

function createStyles(theme: AppTheme) {
  return StyleSheet.create({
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
  roleSwitchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 12
  },
  captainBuddyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: 13,
    borderRadius: 999,
    backgroundColor: theme.color.ctaBg
  },
  captainBuddyText: {
    color: theme.color.ctaText,
    fontSize: 12.5,
    fontFamily: theme.font.bold
  },
  switchRiderBtn: {
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center'
  },
  switchRiderText: {
    color: theme.color.ink,
    fontSize: 12,
    fontFamily: theme.font.semibold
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
  activeMapBox: {
    marginTop: 12,
    borderRadius: theme.radius.lg,
    overflow: 'hidden',
    position: 'relative',
    borderWidth: 1,
    borderColor: theme.color.border
  },
  activeEtaChip: {
    position: 'absolute',
    right: 10,
    top: 10,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border,
    paddingHorizontal: 9,
    paddingVertical: 4
  },
  activeEtaText: {
    color: theme.color.ink,
    fontSize: 11,
    fontFamily: theme.font.bold
  },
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
  },
  captainIdentityWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  captainProfileName: {
    color: theme.color.ink,
    fontSize: 14,
    fontFamily: theme.font.bold,
    marginTop: 1
  },
  cancelActiveBtn: {
    marginTop: 10,
    minHeight: 40,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.color.sosBorder,
    backgroundColor: theme.color.sosSoft,
    alignItems: 'center',
    justifyContent: 'center'
  },
  cancelActiveText: {
    color: theme.color.sosSubtext,
    fontSize: 13,
    fontFamily: theme.font.bold
  },
  paymentCard: {
    marginTop: 14,
    borderRadius: theme.radius.xl,
    borderWidth: 1,
    borderColor: theme.color.borderAccent,
    backgroundColor: theme.color.surfaceRaised,
    padding: 16,
    gap: 6
  },
  paymentTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  paymentMeta: {
    color: theme.color.safe,
    fontSize: 12,
    fontFamily: theme.font.semibold
  },
  captainPrefsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10
  },
  bonusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.warningSoft,
    borderWidth: 1,
    borderColor: theme.color.warningBorder
  },
  bonusChipText: {
    color: theme.color.warning,
    fontSize: 11,
    fontFamily: theme.font.bold
  },
  vibeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.color.border
  },
  vibeChipText: {
    color: theme.color.ink,
    fontSize: 11,
    fontFamily: theme.font.semibold
  }
  });
}
