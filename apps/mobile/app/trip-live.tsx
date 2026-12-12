import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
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
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  EyeOff,
  Headphones,
  KeyRound,
  Lightbulb,
  Lock,
  MessageCircle,
  Navigation,
  IndianRupee,
  Plus,
  Radio,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Star,
  Users,
  Wallet
} from 'lucide-react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  SAFE_STEP_GUARDIAN_BONUS_INR,
  type RidePaymentMethod,
  type RideStatus
} from '@herway/shared';
import { useTheme } from '../src/context/ThemeContext';
import { useSafetySheet } from '../src/context/SafetySheetContext';
import type { AppTheme } from '../src/theme';
import { AppleBottomSheet } from '../src/components/AppleBottomSheet';
import { SosShieldButton } from '../src/components/SosShieldButton';
import { SpringPressable } from '../src/components/SpringPressable';
import { UserAvatar } from '../src/components/UserAvatar';
import { VehicleShowcase } from '../src/components/VehicleShowcase';
import { FadeIn, PopIn, Pulse } from '../src/components/motion';
import { OpenStreetMap } from '../src/components/OpenStreetMap';
import { hapticLight, hapticSelection, hapticSuccess, hapticWarning } from '../src/lib/haptics';
import {
  runRazorpayTestCheckout,
  runUpiSandboxFetchSettlement,
  type SandboxUpiApp
} from '../src/lib/razorpayDemo';
import { startStripeTestCheckout, verifyStripeTestSession } from '../src/lib/stripeDemo';
import {
  advanceDemoRide,
  cancelRide,
  isDemoRideId,
  selectRidePayment,
  subscribeRide,
  subscribeRiderPin,
  type RideWithPin
} from '../src/firebase/rides';
import { subscribeLiveLocation, type LiveFix } from '../src/firebase/liveLocation';
import { getActiveRideId } from '../src/firebase/activeRide';
import { useIdentity } from '../src/firebase/useIdentity';
import { quoteFareForRoute, resolveFareReceipt } from '../src/domain/fare';
import {
  fetchOsrmRoute,
  formatDistanceKm,
  formatEtaMinutes,
  type OsrmRouteResult
} from '../src/domain/osrm';

const TRIP_STEPS = ['Matched', 'En route', 'Arrived', 'In transit'] as const;
const SILENT_STATUS_CHIPS = ['At Security Gate', 'At Main Porch', 'Checking Plate'] as const;
const SAFE_STEP_INITIAL_SECONDS = 90;

function formatCountdown(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function buildStatusMeta(theme: AppTheme): Record<
  RideStatus,
  {
    title: string;
    detail: string;
    tone: string;
    softBg: string;
    stepIndex: number;
  }
> {
  return {
    SEARCHING: {
      title: 'Finding your captain',
      detail: 'Matching you with a verified woman captain nearby.',
      tone: theme.color.warning,
      softBg: theme.color.warningSoft,
      stepIndex: 0
    },
    DRIVER_ACCEPTED: {
      title: 'Captain on the way',
      detail: 'Verify the plate and share your 4-digit Start PIN on boarding.',
      tone: theme.color.primary,
      softBg: theme.color.primarySoft,
      stepIndex: 1
    },
    ARRIVED: {
      title: 'Captain has arrived',
      detail: 'Flash your Pickup Beacon or share your 4-digit Start PIN.',
      tone: theme.color.safe,
      softBg: theme.color.safeSoft,
      stepIndex: 2
    },
    IN_TRANSIT: {
      title: 'On the way',
      detail: 'You are in transit. Quiet Security stays one tap away.',
      tone: theme.color.safe,
      softBg: theme.color.safeSoft,
      stepIndex: 3
    },
    COMPLETED: {
      title: 'Ride completed',
      detail: 'Thanks for riding with HerWay. Stay safe.',
      tone: theme.color.safe,
      softBg: theme.color.safeSoft,
      stepIndex: 4
    },
    CANCELLED: {
      title: 'Ride cancelled',
      detail: 'This ride was cancelled. Book again whenever you are ready.',
      tone: theme.color.sos,
      softBg: theme.color.sosSoft,
      stepIndex: -1
    }
  };
}

export default function TripLiveScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const { openSafetySheet } = useSafetySheet();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const statusMeta = useMemo(() => buildStatusMeta(theme), [theme]);
  const params = useLocalSearchParams<{
    rideId?: string;
    stripe_session_id?: string;
    stripe_cancelled?: string;
  }>();
  const identity = useIdentity();
  const verifiedStripeRef = useRef<string>('');

  const [resolvedRideId, setResolvedRideId] = useState<string>(params.rideId ?? '');
  const [ride, setRide] = useState<RideWithPin | null>(null);
  const [riderPin, setRiderPin] = useState('');
  const [hasLoadedRide, setHasLoadedRide] = useState(false);
  const [liveFix, setLiveFix] = useState<LiveFix | null>(null);
  const [route, setRoute] = useState<OsrmRouteResult | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [cancelling, setCancelling] = useState(false);
  const [beaconOpen, setBeaconOpen] = useState(false);
  const [submittingPayment, setSubmittingPayment] = useState(false);
  const [razorpayOpen, setRazorpayOpen] = useState(false);
  const [razorpayMethod, setRazorpayMethod] = useState<'UPI' | 'CARD' | 'CASH'>('UPI');
  const [upiApp, setUpiApp] = useState<Exclude<SandboxUpiApp, 'CARD'>>('GPAY');
  const [upiVpa, setUpiVpa] = useState('');
  const [upiStageLabel, setUpiStageLabel] = useState('');
  const [upiSandboxErr, setUpiSandboxErr] = useState('');
  const [razorpayProcessing, setRazorpayProcessing] = useState(false);
  const [demoPaymentRef, setDemoPaymentRef] = useState('');
  const [demoPaidChannel, setDemoPaidChannel] = useState<'UPI' | 'CARD' | 'CASH' | null>(null);
  const [guardianActive, setGuardianActive] = useState(false);
  const [guardianRemainingSec, setGuardianRemainingSec] = useState(SAFE_STEP_INITIAL_SECONDS);
  const [guardianConfirmed, setGuardianConfirmed] = useState(false);
  const [guardianEscalated, setGuardianEscalated] = useState(false);
  const [plateAuditResult, setPlateAuditResult] = useState<'matched' | 'mismatch' | null>(null);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [shareNote, setShareNote] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    if (params.rideId) {
      setResolvedRideId(params.rideId);
      return;
    }
    void getActiveRideId().then((storedId) => {
      if (cancelled) return;
      if (storedId) {
        setResolvedRideId(storedId);
      } else {
        setHasLoadedRide(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [params.rideId]);

  useEffect(() => {
    if (!resolvedRideId) {
      setHasLoadedRide(true);
      setRiderPin('');
      return;
    }
    setHasLoadedRide(false);
    setError('');
    const unsubscribe = subscribeRide(
      resolvedRideId,
      (next) => {
        setRide(next);
        setHasLoadedRide(true);
      },
      (snapshotError) => {
        setError(snapshotError.message);
        setHasLoadedRide(true);
      }
    );
    const unsubPin = subscribeRiderPin(resolvedRideId, setRiderPin);
    return () => {
      unsubscribe();
      unsubPin();
    };
  }, [resolvedRideId]);

  useEffect(() => {
    if (!ride || !identity.uid || !params.stripe_session_id) return;
    const sessionId = params.stripe_session_id.trim();
    if (!sessionId || verifiedStripeRef.current === sessionId) return;
    if (ride.paymentStatus === 'PAID') {
      verifiedStripeRef.current = sessionId;
      return;
    }
    verifiedStripeRef.current = sessionId;
    let active = true;
    setRazorpayProcessing(true);
    setError('');
    void verifyStripeTestSession({ rideId: ride.rideId, sessionId })
      .then(async (verified) => {
        if (!active) return;
        await selectRidePayment(ride.rideId, identity.uid, 'UPI');
        if (!active) return;
        setDemoPaymentRef(`Stripe ${verified.paymentIntentId}`);
        setDemoPaidChannel('CARD');
        hapticSuccess();
      })
      .catch((verifyErr: unknown) => {
        if (!active) return;
        setError(verifyErr instanceof Error ? verifyErr.message : 'Stripe verification failed.');
      })
      .finally(() => {
        if (active) setRazorpayProcessing(false);
      });
    return () => {
      active = false;
    };
  }, [identity.uid, params.stripe_session_id, ride]);

  useEffect(() => {
    if (!resolvedRideId) return;
    return subscribeLiveLocation(resolvedRideId, setLiveFix, () => undefined);
  }, [resolvedRideId]);

  const safePickupPoint =
    ride?.pickupPoint && (ride.pickupPoint.lat !== 0 || ride.pickupPoint.lng !== 0)
      ? ride.pickupPoint
      : { lat: 17.4435, lng: 78.3772 };
  const safeDropoffPoint =
    ride?.dropoffPoint && (ride.dropoffPoint.lat !== 0 || ride.dropoffPoint.lng !== 0)
      ? ride.dropoffPoint
      : { lat: 17.4401, lng: 78.3489 };
  const originPoint = liveFix?.point ?? (ride ? safePickupPoint : undefined);
  const destPoint = ride ? safeDropoffPoint : undefined;

  useEffect(() => {
    if (!originPoint || !destPoint) return;
    if (originPoint.lat === 0 || destPoint.lat === 0) return;
    const controller = new AbortController();
    void fetchOsrmRoute(originPoint, destPoint, controller.signal)
      .then((res) => setRoute(res))
      .catch((routeErr: unknown) => {
        if (!(routeErr instanceof Error && routeErr.name === 'AbortError')) {
          setRoute(null);
        }
      });
    return () => controller.abort();
  }, [originPoint?.lat, originPoint?.lng, destPoint?.lat, destPoint?.lng]);

  const isActive = ride !== null && ride.status !== 'COMPLETED' && ride.status !== 'CANCELLED';
  const receiptQuote = useMemo(() => {
    if (!ride || ride.status !== 'COMPLETED') return null;
    if (ride.fareQuote) return ride.fareQuote;
    if (!ride.pickupPoint || !ride.dropoffPoint) return null;
    return quoteFareForRoute('calm', route, ride.pickupPoint, ride.dropoffPoint, ride.updatedAt);
  }, [ride, route]);
  const receiptBreakdown = useMemo(
    () =>
      receiptQuote
        ? resolveFareReceipt(receiptQuote, { safeStepEnabled: Boolean(ride?.safeStepWait) })
        : null,
    [receiptQuote, ride?.safeStepWait]
  );

  useEffect(() => {
    if (!liveFix || !isActive) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [liveFix, isActive]);

  useEffect(() => {
    setGuardianActive(false);
    setGuardianConfirmed(false);
    setGuardianEscalated(false);
    setGuardianRemainingSec(SAFE_STEP_INITIAL_SECONDS);
    setPlateAuditResult(null);
  }, [resolvedRideId]);

  // Enter Safe-Step Guardian Mode automatically on fresh completion when requested
  useEffect(() => {
    if (!ride) return;
    const isFreshCompletion = ride.updatedAt === 0 || Date.now() - ride.updatedAt < 15 * 60_000;
    const canEnterGuardian = !identity.uid || ride.riderUid === identity.uid;
    if (
      ride.status === 'COMPLETED' &&
      ride.safeStepWait === true &&
      ride.paymentStatus !== 'PAID' &&
      isFreshCompletion &&
      canEnterGuardian &&
      !guardianConfirmed &&
      !guardianActive
    ) {
      setGuardianRemainingSec(SAFE_STEP_INITIAL_SECONDS);
      setGuardianEscalated(false);
      setGuardianActive(true);
    }
  }, [guardianActive, guardianConfirmed, identity.uid, ride]);

  useEffect(() => {
    if (!guardianActive || guardianConfirmed) return;
    const timer = setInterval(() => {
      setGuardianRemainingSec((prev) => {
        if (prev <= 1) {
          setGuardianEscalated(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [guardianActive, guardianConfirmed]);

  useEffect(() => {
    if (guardianEscalated) {
      hapticWarning();
    }
  }, [guardianEscalated]);

  const handleConfirmInside = () => {
    hapticSuccess();
    setGuardianConfirmed(true);
    setGuardianActive(false);
    setGuardianEscalated(false);
  };

  const handleExtendGuardian = () => {
    hapticSelection();
    setGuardianEscalated(false);
    setGuardianRemainingSec((prev) => Math.min(300, prev + 60));
  };

  const handleTriggerGuardianDemo = () => {
    hapticLight();
    setGuardianConfirmed(false);
    setGuardianEscalated(false);
    setGuardianRemainingSec(SAFE_STEP_INITIAL_SECONDS);
    setGuardianActive(true);
  };

  const meta = ride ? statusMeta[ride.status] : null;
  const isRider = Boolean(ride && identity.uid && ride.riderUid === identity.uid);
  const canCancel = isRider && isActive;
  const gpsAgeSec = liveFix ? Math.max(0, Math.round((now - liveFix.updatedAt) / 1000)) : null;
  const isGpsStale = gpsAgeSec !== null && gpsAgeSec > 30;
  const resolvedStartPin = riderPin || ride?.startPin || '';
  const showStartPin = Boolean(
    ride &&
      resolvedStartPin &&
      (ride.status === 'DRIVER_ACCEPTED' || ride.status === 'ARRIVED')
  );

  const handlePaymentSelect = async (method: RidePaymentMethod): Promise<boolean> => {
    if (!ride || !identity.uid || submittingPayment) return false;
    setSubmittingPayment(true);
    setError('');
    try {
      await selectRidePayment(ride.rideId, identity.uid, method);
      hapticSuccess();
      return true;
    } catch (payError) {
      setError(payError instanceof Error ? payError.message : 'Could not update payment status');
      return false;
    } finally {
      setSubmittingPayment(false);
    }
  };

  const handleLaunchRazorpay = async () => {
    if (!ride || !identity.uid || razorpayProcessing || submittingPayment) return;
    const totalInr = receiptBreakdown?.totalInr ?? receiptQuote?.amount ?? 180;
    setRazorpayProcessing(true);
    setError('');
    try {
      const outcome = await runRazorpayTestCheckout({
        rideId: ride.rideId,
        amountInr: totalInr,
        riderName: identity.displayName,
        routeSummary: `${ride.pickup} -> ${ride.dropoff}`
      });
      if (outcome.status === 'verified') {
        const ok = await handlePaymentSelect('UPI');
        if (ok) {
          setDemoPaymentRef(outcome.paymentId);
          setDemoPaidChannel('UPI');
        }
        return;
      }
      if (outcome.status === 'fallback_sandbox') {
        setRazorpayMethod('UPI');
        setRazorpayOpen(true);
      }
    } catch (rzpError) {
      setError(rzpError instanceof Error ? rzpError.message : 'Razorpay Test Checkout failed.');
    } finally {
      setRazorpayProcessing(false);
    }
  };

  const handleRazorpayDemoConfirm = async () => {
    if (!ride || !identity.uid || razorpayProcessing || submittingPayment) return;
    setRazorpayProcessing(true);
    setError('');
    setUpiSandboxErr('');
    setUpiStageLabel('');
    try {
      if (razorpayMethod === 'CASH') {
        const ok = await handlePaymentSelect('CASH');
        if (ok) {
          const suffix = ride.rideId.slice(-5).replace(/[^a-zA-Z0-9]/g, '') || 'demo';
          setDemoPaymentRef(`cash_demo_${suffix}`);
          setDemoPaidChannel('CASH');
          setRazorpayOpen(false);
        }
        return;
      }

      const totalInr = receiptBreakdown?.totalInr ?? receiptQuote?.amount ?? 180;
      if (razorpayMethod === 'CARD') {
        setUpiStageLabel('Creating Stripe Test Checkout session...');
        const stripeLaunch = await startStripeTestCheckout({
          rideId: ride.rideId,
          amountInr: totalInr,
          routeSummary: `${ride.pickup} -> ${ride.dropoff}`
        });
        if (stripeLaunch.status === 'redirect' && typeof window !== 'undefined') {
          setUpiStageLabel('Redirecting to Stripe Test Checkout...');
          window.location.assign(stripeLaunch.checkoutUrl);
          return;
        }
      }

      const settlement = await runUpiSandboxFetchSettlement({
        rideId: ride.rideId,
        amountInr: totalInr,
        app: razorpayMethod === 'CARD' ? 'CARD' : upiApp,
        vpa: razorpayMethod === 'UPI' ? upiVpa : undefined,
        onStageChange: setUpiStageLabel
      });
      const ok = await handlePaymentSelect('UPI');
      if (ok) {
        setDemoPaymentRef(`${settlement.paymentId} · UTR ${settlement.utr}`);
        setDemoPaidChannel(razorpayMethod);
        setRazorpayOpen(false);
      }
    } catch (confirmErr) {
      setUpiSandboxErr(
        confirmErr instanceof Error ? confirmErr.message : 'Could not complete UPI demo settlement.'
      );
    } finally {
      setRazorpayProcessing(false);
      setUpiStageLabel('');
    }
  };

  const executeCancel = async (safetyReason = false) => {
    if (!ride || !identity.uid || cancelling) return;
    setCancelling(true);
    setError('');
    try {
      await cancelRide(ride.rideId, identity.uid);
      if (safetyReason) {
        hapticWarning();
      } else {
        hapticLight();
      }
    } catch (cancelError) {
      setError(cancelError instanceof Error ? cancelError.message : 'Could not cancel ride');
    } finally {
      setCancelling(false);
    }
  };

  const handleCancel = () => {
    if (!ride || !identity.uid || cancelling) return;
    if (Platform.OS === 'web') {
      if (!confirmingCancel) {
        setConfirmingCancel(true);
        return;
      }
      setConfirmingCancel(false);
      void executeCancel(false);
      return;
    }
    Alert.alert('Cancel this ride?', 'Safety-related exits always carry ₹0 fee.', [
      { text: 'Keep ride', style: 'cancel' },
      {
        text: 'Vehicle / captain mismatch (₹0 fee)',
        style: 'destructive',
        onPress: () => void executeCancel(true)
      },
      { text: 'Cancel ride', style: 'destructive', onPress: () => void executeCancel(false) }
    ]);
  };

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/');
  };

  const handleShare = async () => {
    if (!ride) return;
    const shareOrigin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'https://herway-demo.vercel.app';
    const tripUrl = `${shareOrigin}/trip-live?rideId=${encodeURIComponent(ride.rideId)}`;
    const captainInfo = ride.captain
      ? `\nCaptain: ${ride.captain.displayName} (${ride.captain.vehicle} · ${ride.captain.plate})`
      : '';
    const message = `I'm on a women-only HerWay ride.\nFrom: ${ride.pickup}\nTo: ${ride.dropoff}${captainInfo}\nLive link: ${tripUrl}`;
    setShareNote('');
    setError('');

    if (Platform.OS === 'web' && typeof navigator !== 'undefined') {
      try {
        if (typeof navigator.share === 'function') {
          await navigator.share({ title: 'My HerWay live ride', text: message, url: tripUrl });
          setShareNote('Live trip link shared.');
          return;
        }
      } catch (webShareErr) {
        if (webShareErr instanceof Error && webShareErr.name === 'AbortError') {
          return;
        }
      }
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(message);
          setShareNote('Live trip summary & tracking link copied to clipboard.');
          return;
        }
      } catch {
        // Fallback below
      }
    }

    try {
      await Share.share({ title: 'My HerWay live ride', message });
    } catch {
      setError('Unable to open share sheet on this browser.');
    }
  };

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.topBar}>
          <SpringPressable
            haptic="light"
            onPress={handleBack}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            style={styles.iconButton}
          >
            <ArrowLeft size={21} color={theme.color.ink} />
          </SpringPressable>

          <View style={styles.topRightRow}>
            {ride && ride.status !== 'CANCELLED' ? (
              <SpringPressable
                haptic="light"
                onPress={() => {
                  hapticSuccess();
                  void handleShare();
                }}
                accessibilityRole="button"
                accessibilityLabel={ride.notifyFamily ? 'Share family pass' : 'Share trip'}
                style={styles.topActionPill}
              >
                <Share2 size={13} color={theme.color.safe} />
                <Text style={styles.topActionText}>
                  {ride.notifyFamily ? 'Family pass' : 'Share'}
                </Text>
              </SpringPressable>
            ) : null}

            {canCancel ? (
              <SpringPressable
                haptic="light"
                onPress={handleCancel}
                disabled={cancelling}
                accessibilityRole="button"
                accessibilityLabel="Cancel ride"
                style={[styles.topCancelPill, cancelling && styles.disabledBtn]}
              >
                <Text style={styles.topCancelText}>
                  {cancelling ? '...' : confirmingCancel ? 'Confirm cancel?' : 'Cancel'}
                </Text>
              </SpringPressable>
            ) : null}

            <SosShieldButton compact />
          </View>
        </View>

        {shareNote ? (
          <View style={[styles.guardianConfirmedCard, { marginTop: 10 }]}>
            <CheckCircle2 size={16} color={theme.color.safe} />
            <Text style={styles.pinHint}>{shareNote}</Text>
          </View>
        ) : null}

        <FadeIn delay={40}>
          <View style={styles.mapWrapper}>
            <OpenStreetMap
              height={guardianActive ? 225 : 184}
              latitude={liveFix?.point.lat ?? (ride ? safePickupPoint.lat : undefined)}
              longitude={liveFix?.point.lng ?? (ride ? safePickupPoint.lng : undefined)}
              pickup={ride ? safePickupPoint : undefined}
              dropoff={ride ? safeDropoffPoint : undefined}
              captain={liveFix?.point ?? (guardianActive && ride ? { lat: safeDropoffPoint.lat - 0.00024, lng: safeDropoffPoint.lng - 0.00018 } : undefined)}
              routeCoordinates={route?.coordinates}
              headlightBeam={guardianActive}
              privacyDropRadius={Boolean(ride?.privacyDrop) && !guardianActive}
              label={guardianActive ? 'Safe-Step 3D Headlight Guardian map' : 'Live trip map'}
            />
            {isActive || guardianActive ? (
              <View style={styles.mapOverlayBadge}>
                {guardianActive ? (
                  <Lightbulb size={13} color={theme.color.warning} />
                ) : liveFix && !isGpsStale ? (
                  <Pulse>
                    <View style={[styles.liveDot, { backgroundColor: theme.color.teal }]} />
                  </Pulse>
                ) : (
                  <Navigation
                    size={12}
                    color={isGpsStale ? theme.color.orange : theme.color.muted}
                  />
                )}
                <Text style={styles.mapOverlayText}>
                  {guardianActive
                    ? 'Headlights illuminating walkway'
                    : liveFix
                      ? isGpsStale
                        ? `GPS delayed (${gpsAgeSec}s)`
                        : `Live GPS · ${gpsAgeSec}s ago`
                      : 'Pickup area'}
                </Text>
              </View>
            ) : null}
            {route ? (
              <View style={styles.etaBadge}>
                <Text style={styles.etaBadgeText}>
                  {formatDistanceKm(route.distanceKm)} · ~{formatEtaMinutes(route.durationMin)}
                </Text>
              </View>
            ) : null}
          </View>
        </FadeIn>

        {resolvedRideId && !hasLoadedRide ? (
          <View style={styles.card}>
            <View style={styles.skeletonStack}>
              <View style={styles.skeletonBarLg} />
              <View style={styles.skeletonBarSm} />
              <View style={styles.skeletonBlock} />
            </View>
          </View>
        ) : null}

        {(!resolvedRideId || (hasLoadedRide && !ride)) && !error ? (
          <FadeIn delay={80}>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>
                {resolvedRideId ? 'Ride not found' : 'No active ride'}
              </Text>
              <Text style={[styles.mutedText, styles.spacedSix]}>
                {resolvedRideId
                  ? 'This trip may have expired or been removed.'
                  : 'Choose a destination to book a verified women-only ride.'}
              </Text>
              <SpringPressable
                onPress={() => router.push('/destination')}
                accessibilityRole="button"
                style={styles.primaryCta}
              >
                <Text style={styles.primaryCtaText}>Book a ride</Text>
              </SpringPressable>
            </View>
          </FadeIn>
        ) : null}

        {ride && meta ? (
          <>
            {isDemoRideId(ride.rideId) ? (
              <View style={[styles.card, { borderColor: theme.color.warningBorder }]}>
                <Text style={[styles.guardianEyebrow, { color: theme.color.warning }]}>
                  LOCAL DEMO SIMULATION
                </Text>
                <Text style={[styles.mutedText, styles.spacedSix]}>
                  Firestore client rules are not deployed yet. Step through Captain Ananya&apos;s arrival and Safe-Step 90s Guardian below.
                </Text>
                {ride.status !== 'COMPLETED' && ride.status !== 'CANCELLED' ? (
                  <SpringPressable
                    onPress={() => {
                      hapticSelection();
                      void advanceDemoRide(ride.rideId);
                    }}
                    accessibilityRole="button"
                    style={styles.primaryCta}
                  >
                    <Text style={styles.primaryCtaText}>
                      {ride.status === 'SEARCHING'
                        ? 'Simulate Captain Assigned →'
                        : ride.status === 'DRIVER_ACCEPTED'
                          ? 'Simulate Captain Arrived →'
                          : ride.status === 'ARRIVED'
                            ? 'Simulate Start Ride →'
                            : 'Simulate Drop-off (Safe-Step 90s) →'}
                    </Text>
                  </SpringPressable>
                ) : null}
              </View>
            ) : null}

            {/* Last-50-Meter Safe-Step Guardian Drop-Off Experience */}
            {guardianActive ? (
              <PopIn delay={30}>
                <View
                  style={[
                    styles.guardianCard,
                    guardianEscalated && {
                      borderColor: theme.color.sosBorder,
                      backgroundColor: theme.color.surfaceRaised
                    }
                  ]}
                >
                  <View style={styles.guardianHeaderRow}>
                    <View style={styles.guardianBadgeRow}>
                      <Pulse>
                        <Lightbulb size={15} color={guardianEscalated ? theme.color.sosSubtext : theme.color.warning} />
                      </Pulse>
                      <Text
                        style={[
                          styles.guardianEyebrow,
                          { color: guardianEscalated ? theme.color.sosSubtext : theme.color.warning }
                        ]}
                      >
                        {guardianEscalated ? 'AUTO-ESCALATION ACTIVE' : 'SAFE-STEP GUARDIAN MODE'}
                      </Text>
                    </View>
                    <Text style={styles.guardianCountdown}>
                      {formatCountdown(guardianRemainingSec)}
                    </Text>
                  </View>

                  <Text style={styles.guardianHeadline}>
                    {guardianEscalated
                      ? '90 seconds elapsed — checking in'
                      : 'Captain is parked with headlights on'}
                  </Text>
                  <Text style={styles.guardianCopy}>
                    {guardianEscalated
                      ? 'Alerting your Office Circle & prompting Captain check-in. Tap below once inside your gate.'
                      : `Walk safely to your gate at ${ride.dropoff}. Captain earns a +₹${SAFE_STEP_GUARDIAN_BONUS_INR} Guardian Bonus once you confirm.`}
                  </Text>

                  <View style={styles.guardianProgressTrack}>
                    <View
                      style={[
                        styles.guardianProgressFill,
                        {
                          width: `${Math.max(4, Math.min(100, (guardianRemainingSec / SAFE_STEP_INITIAL_SECONDS) * 100))}%`,
                          backgroundColor: guardianEscalated ? theme.color.sos : theme.color.safe
                        }
                      ]}
                    />
                  </View>

                  <View style={styles.guardianActionsRow}>
                    <SpringPressable
                      haptic="light"
                      onPress={handleConfirmInside}
                      accessibilityRole="button"
                      style={styles.insideBtn}
                    >
                      <CheckCircle2 size={18} color="#0B0B0D" />
                      <Text style={styles.insideBtnText}>I&apos;m Safely Inside</Text>
                    </SpringPressable>

                    <SpringPressable
                      haptic="selection"
                      onPress={handleExtendGuardian}
                      accessibilityRole="button"
                      accessibilityLabel="Add 1 minute to Safe-Step wait"
                      style={styles.extendBtn}
                    >
                      <Plus size={14} color={theme.color.ink} />
                      <Text style={styles.extendBtnText}>1 min</Text>
                    </SpringPressable>
                  </View>

                  {guardianEscalated ? (
                    <SpringPressable
                      haptic="light"
                      onPress={() => openSafetySheet({ pin: resolvedStartPin, rideId: ride.rideId })}
                      accessibilityRole="button"
                      style={styles.escalateSosBtn}
                    >
                      <ShieldAlert size={15} color={theme.color.sosSubtext} />
                      <Text style={styles.escalateSosText}>Open Emergency SOS Circle</Text>
                    </SpringPressable>
                  ) : null}
                </View>
              </PopIn>
            ) : null}

            {guardianConfirmed && !guardianActive ? (
              <FadeIn delay={20}>
                <View style={styles.guardianConfirmedCard}>
                  <CheckCircle2 size={18} color={theme.color.safe} />
                  <View style={styles.pinCopy}>
                    <Text style={styles.guardianConfirmedTitle}>
                      Safely Inside · +₹{SAFE_STEP_GUARDIAN_BONUS_INR} Guardian Bonus unlocked
                    </Text>
                    {ride.notifyFamily ? (
                      <Text style={styles.pinHint}>
                        Family Live-Widget status: &ldquo;{ride.riderName.split(' ')[0]} reached home safely&rdquo;
                      </Text>
                    ) : null}
                  </View>
                </View>
              </FadeIn>
            ) : null}

            {showStartPin ? (
              <PopIn delay={60}>
                <View style={styles.pinCard}>
                  <View style={styles.pinIconWrap}>
                    <KeyRound size={20} color={theme.color.teal} />
                  </View>
                  <View style={styles.pinCopy}>
                    <Text style={styles.pinEyebrow}>4-DIGIT START PIN</Text>
                    <Text style={styles.pinCode}>{resolvedStartPin}</Text>
                    <Text style={styles.pinHint}>
                      Share this PIN with your captain when you board.
                    </Text>
                  </View>
                </View>
              </PopIn>
            ) : null}

            <FadeIn delay={80}>
              <View style={styles.card}>
                <View style={styles.statusHeader}>
                  {ride.status === 'SEARCHING' ? (
                    <Pulse>
                      <View style={[styles.statusDot, { backgroundColor: meta.tone }]} />
                    </Pulse>
                  ) : (
                    <View style={[styles.statusDot, { backgroundColor: meta.tone }]} />
                  )}
                  <Text accessibilityRole="header" style={styles.statusTitle}>
                    {meta.title}
                  </Text>
                  <View
                    style={[
                      styles.statusPill,
                      { backgroundColor: meta.softBg, borderColor: meta.tone }
                    ]}
                  >
                    <Text style={[styles.statusPillText, { color: meta.tone }]}>
                      {ride.status.replace('_', ' ')}
                    </Text>
                  </View>
                </View>

                <Text style={[styles.mutedText, styles.spacedEight]}>{meta.detail}</Text>

                {ride.captain ? (
                  <View style={[styles.captainRow, styles.spacedFourteen]}>
                    <UserAvatar
                      uri={ride.captain.photoURL}
                      name={ride.captain.displayName}
                      size={40}
                    />
                    <View style={styles.captainInfo}>
                      <View style={styles.captainNameRow}>
                        <Text style={styles.captainName}>{ride.captain.displayName}</Text>
                        <CheckCircle2 size={14} color={theme.color.teal} />
                      </View>
                      <View style={styles.ratingRow}>
                        <Star
                          size={12}
                          color={theme.color.orange}
                          fill={theme.color.orange}
                        />
                        <Text style={styles.ratingText}>
                          {ride.captain.rating.toFixed(1)} · {ride.captain.vehicle}
                        </Text>
                      </View>
                    </View>
                  </View>
                ) : null}

                {meta.stepIndex >= 0 ? (
                  <View style={styles.stepperContainer}>
                    {TRIP_STEPS.map((label, idx) => {
                      const done = idx < meta.stepIndex;
                      const current = idx === meta.stepIndex;
                      return (
                        <View key={label} style={styles.stepItem}>
                          <View
                            style={[
                              styles.stepBar,
                              {
                                backgroundColor:
                                  done || current ? meta.tone : theme.color.border
                              }
                            ]}
                          />
                          <Text
                            style={[
                              styles.stepLabel,
                              {
                                color:
                                  done || current ? theme.color.white : theme.color.muted
                              }
                            ]}
                            numberOfLines={1}
                          >
                            {label}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                ) : null}

                <View style={styles.divider} />

                <View style={styles.routeAndVehicleRow}>
                  <View style={styles.routeColumn}>
                    <View style={styles.routeRow}>
                      <View style={styles.routeRail}>
                        <View style={[styles.routeDot, { backgroundColor: theme.color.teal }]} />
                        <View style={styles.routeConnector} />
                      </View>
                      <View style={styles.routeTextWrap}>
                        <Text style={styles.microLabel}>PICKUP</Text>
                        <Text style={styles.routeAddress} numberOfLines={1}>
                          {ride.pickup}
                        </Text>
                      </View>
                    </View>

                    <View style={[styles.routeRow, styles.spacedFour]}>
                      <View style={styles.routeRail}>
                        <View style={[styles.routeDot, { backgroundColor: theme.color.orange }]} />
                      </View>
                      <View style={styles.routeTextWrap}>
                        <Text style={styles.microLabel}>DROPOFF</Text>
                        <Text style={styles.routeAddress} numberOfLines={1}>
                          {ride.dropoff}
                        </Text>
                      </View>
                    </View>
                  </View>

                  <VehicleShowcase
                    variant="compact"
                    vehicleName={ride.captain?.vehicle}
                    plate={ride.captain?.plate}
                    optionId={
                      ride.rideCategory === 'premium'
                        ? 'comfort'
                        : ride.note?.toLowerCase().includes('peer')
                          ? 'peer'
                          : 'calm'
                    }
                  />
                </View>

                <View style={styles.metaRow}>
                  <Users size={14} color={theme.color.muted} />
                  <Text style={styles.metaText} numberOfLines={2}>
                    {ride.seats} {ride.seats === 1 ? 'seat' : 'seats'} · {ride.riderName}
                    {ride.note && !/^privacy drop:\s*stop\s*~?80m/i.test(ride.note.trim())
                      ? ` · ${ride.note}`
                      : ''}
                  </Text>
                </View>

                {ride.status === 'CANCELLED' ? (
                  <SpringPressable
                    haptic="light"
                    onPress={() => router.replace('/destination')}
                    accessibilityRole="button"
                    style={[styles.primaryCta, styles.spacedFourteen]}
                  >
                    <Text style={styles.primaryCtaText}>Book another ride</Text>
                  </SpringPressable>
                ) : null}
              </View>
            </FadeIn>

            <FadeIn delay={160}>
              <View style={styles.actionsRow}>
                <SpringPressable
                  haptic="light"
                  onPress={() =>
                    router.push({ pathname: '/ride-chat', params: { rideId: ride.rideId } })
                  }
                  accessibilityRole="button"
                  style={styles.actionTile}
                >
                  <MessageCircle size={20} color={theme.color.primary} />
                  <Text style={styles.actionLabel}>Ride chat</Text>
                </SpringPressable>

                {isActive && ride.status !== 'IN_TRANSIT' ? (
                  <SpringPressable
                    haptic="selection"
                    onPress={() => setBeaconOpen(true)}
                    accessibilityRole="button"
                    style={styles.actionTile}
                  >
                    <Radio size={20} color={theme.color.terracotta} />
                    <Text style={styles.actionLabel}>Beacon</Text>
                  </SpringPressable>
                ) : (
                  <SpringPressable
                    haptic="light"
                    onPress={() => openSafetySheet({ pin: resolvedStartPin, rideId: ride.rideId })}
                    accessibilityRole="button"
                    style={[styles.actionTile, styles.safetyTile]}
                  >
                    <ShieldCheck size={20} color={theme.color.sosSubtext} />
                    <Text style={[styles.actionLabel, { color: theme.color.sosSubtext }]}>
                      Security
                    </Text>
                  </SpringPressable>
                )}
              </View>

              {(ride.safeStepWait || ride.vibePreset !== 'calm' || ride.privacyDrop || ride.status === 'IN_TRANSIT') ? (
                <View style={styles.quickChipsRow}>
                  {ride.vibePreset && ride.vibePreset !== 'calm' ? (
                    <View style={styles.silentChip}>
                      <Headphones size={12} color={theme.color.ink} />
                      <Text style={styles.silentChipText}>
                        {ride.vibePreset === 'quiet' ? 'Quiet · Headphones' : 'AC High'}
                      </Text>
                    </View>
                  ) : null}

                  {ride.privacyDrop ? (
                    <View style={styles.silentChip}>
                      <EyeOff size={12} color={theme.color.safe} />
                      <Text style={styles.silentChipText}>Privacy Drop ±80m</Text>
                    </View>
                  ) : null}

                  {ride.status === 'IN_TRANSIT' && !guardianActive ? (
                    <SpringPressable
                      haptic="selection"
                      onPress={handleTriggerGuardianDemo}
                      accessibilityRole="button"
                      style={[
                        styles.silentChip,
                        { borderColor: theme.color.borderAccent, backgroundColor: theme.color.terracottaSoft }
                      ]}
                    >
                      <Lightbulb size={12} color={theme.color.terracotta} />
                      <Text style={[styles.silentChipText, { color: theme.color.ink }]}>
                        Arriving? Start Safe-Step 90s
                      </Text>
                    </SpringPressable>
                  ) : null}
                </View>
              ) : null}

              {isActive && ride.status !== 'IN_TRANSIT' ? (
                <View style={styles.quickChipsRow}>
                  {SILENT_STATUS_CHIPS.map((chip) => (
                    <SpringPressable
                      key={chip}
                      haptic="selection"
                      onPress={() =>
                        router.push({
                          pathname: '/ride-chat',
                          params: { rideId: ride.rideId, prefill: chip }
                        })
                      }
                      accessibilityRole="button"
                      style={styles.silentChip}
                    >
                      <Text style={styles.silentChipText}>{chip}</Text>
                    </SpringPressable>
                  ))}
                </View>
              ) : null}
            </FadeIn>

            {ride.status === 'COMPLETED' && receiptQuote && !guardianActive ? (
              <FadeIn delay={100}>
                <View style={styles.receiptCard}>
                  <View style={styles.receiptHeader}>
                    <IndianRupee size={20} color={theme.color.teal} />
                    <Text accessibilityRole="header" style={styles.receiptTitle}>
                      Trip Summary
                    </Text>
                  </View>
                  <Text style={styles.receiptDemoNote}>Demo receipt · no payment was processed</Text>

                  <View style={styles.receiptRow}>
                    <Text style={styles.receiptLabel}>Route</Text>
                    <Text style={styles.receiptValue} numberOfLines={2}>
                      {ride.pickup} → {ride.dropoff}
                    </Text>
                  </View>
                  <View style={styles.receiptRow}>
                    <Text style={styles.receiptLabel}>Distance / time</Text>
                    <Text style={styles.receiptValue}>
                      {formatDistanceKm(receiptQuote.distanceKm)} · ~{formatEtaMinutes(receiptQuote.durationMin)}
                    </Text>
                  </View>
                  <View style={styles.receiptRow}>
                    <Text style={styles.receiptLabel}>Fare formula</Text>
                    <Text style={styles.receiptValue} numberOfLines={3}>
                      {receiptBreakdown ? receiptBreakdown.baseFormulaText : ''}
                    </Text>
                  </View>
                  <View style={styles.receiptRow}>
                    <Text style={styles.receiptLabel}>Ride fare</Text>
                    <Text style={styles.receiptValue}>
                      ₹{(receiptBreakdown?.baseRideFareInr ?? receiptQuote.amount).toFixed(2)}
                    </Text>
                  </View>
                  {receiptBreakdown && receiptBreakdown.safeStepFeeInr > 0 ? (
                    <View style={styles.receiptRow}>
                      <Text style={styles.receiptLabel}>Safe-Step 90s escort</Text>
                      <Text style={styles.receiptValue}>
                        +₹{receiptBreakdown.safeStepFeeInr.toFixed(2)}
                      </Text>
                    </View>
                  ) : null}
                  <View style={styles.receiptDivider} />
                  <View style={styles.receiptRow}>
                    <Text style={styles.receiptTotalLabel}>Estimated total (INR)</Text>
                    <Text style={styles.receiptTotal}>
                      ₹{(receiptBreakdown?.totalInr ?? receiptQuote.amount).toFixed(2)}
                    </Text>
                  </View>
                  {ride.paymentStatus === 'PAID' ? (
                    <View accessibilityRole="alert" style={styles.paidBanner}>
                      <CheckCircle2 size={18} color={theme.color.success} />
                      <Text style={styles.paidText}>
                        Settled via {demoPaidChannel ?? ride.paymentMethod ?? 'UPI'}
                        {demoPaymentRef ? ` · Demo Ref ${demoPaymentRef}` : ' · Demo Settled'}
                      </Text>
                    </View>
                  ) : ride.paymentStatus === 'PENDING_CONFIRMATION' ? (
                    <View accessibilityRole="alert" style={styles.paidBanner}>
                      <CheckCircle2 size={18} color={theme.color.primary} />
                      <Text style={[styles.paidText, { color: theme.color.ink }]}>
                        {demoPaidChannel ?? ride.paymentMethod ?? 'Payment'} submitted
                        {demoPaymentRef ? ` (${demoPaymentRef})` : ''} · Awaiting captain confirmation.
                      </Text>
                    </View>
                  ) : isRider ? (
                    <View style={styles.paidChoices}>
                      <SpringPressable
                        haptic="selection"
                        disabled={submittingPayment || razorpayProcessing}
                        onPress={() => void handleLaunchRazorpay()}
                        accessibilityRole="button"
                        accessibilityLabel="Pay with Razorpay Test Checkout"
                        style={[
                          styles.razorpayBtn,
                          (submittingPayment || razorpayProcessing) && styles.disabledBtn
                        ]}
                      >
                        <CreditCard size={15} color={theme.color.ctaText} />
                        <Text style={styles.razorpayBtnText}>
                          {razorpayProcessing && !razorpayOpen
                            ? 'Opening Razorpay...'
                            : `Pay ₹${(receiptBreakdown?.totalInr ?? receiptQuote.amount).toFixed(0)} · Razorpay`}
                        </Text>
                      </SpringPressable>
                      <SpringPressable
                        haptic="selection"
                        disabled={submittingPayment || razorpayProcessing}
                        onPress={() => void handlePaymentSelect('CASH')}
                        accessibilityRole="button"
                        accessibilityLabel="Mark paid via Cash"
                        style={styles.paidChoiceCompact}
                      >
                        <Text style={styles.paidChoiceText}>Cash</Text>
                      </SpringPressable>
                    </View>
                  ) : null}
                </View>
              </FadeIn>
            ) : null}

            {(ride.status === 'COMPLETED' || ride.status === 'CANCELLED') && !guardianActive ? (
              <FadeIn delay={80}>
                <View style={styles.terminalCard}>
                  <View style={styles.terminalRow}>
                    <ShieldCheck size={20} color={theme.color.teal} />
                    <Text style={styles.terminalText}>
                      {ride.status === 'COMPLETED'
                        ? 'Ride complete. Ready for your next journey.'
                        : 'Book a new ride whenever you are ready.'}
                    </Text>
                  </View>

                  {ride.status === 'COMPLETED' ? (
                    <View style={styles.plateAuditBox}>
                      <Text style={styles.plateAuditLabel}>
                        Did Captain &amp; plate match {ride.captain?.plate ?? 'your booking'}?
                      </Text>
                      {plateAuditResult === 'matched' ? (
                        <Text style={styles.plateAuditDone}>
                          Verified &amp; logged — thank you for keeping HerWay safe.
                        </Text>
                      ) : (
                        <View style={styles.plateAuditRow}>
                          <SpringPressable
                            haptic="selection"
                            onPress={() => {
                              hapticSuccess();
                              setPlateAuditResult('matched');
                            }}
                            style={styles.auditMatchBtn}
                          >
                            <Text style={styles.auditMatchText}>Yes, Matched</Text>
                          </SpringPressable>
                          <SpringPressable
                            haptic="light"
                            onPress={() => {
                              setPlateAuditResult('mismatch');
                              openSafetySheet({ rideId: ride.rideId });
                            }}
                            style={styles.auditFlagBtn}
                          >
                            <Text style={styles.auditFlagText}>Flag Mismatch</Text>
                          </SpringPressable>
                        </View>
                      )}
                    </View>
                  ) : null}

                  <SpringPressable
                    onPress={() => router.push('/destination')}
                    accessibilityRole="button"
                    style={[styles.primaryCta, styles.spacedFourteen]}
                  >
                    <Text style={styles.primaryCtaText}>Book another ride</Text>
                  </SpringPressable>
                </View>
              </FadeIn>
            ) : null}
          </>
        ) : null}

        {error ? (
          <View accessibilityRole="alert" style={styles.errorBanner}>
            <AlertCircle size={16} color={theme.color.danger} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}
      </ScrollView>
      <View style={styles.stickyBar}>
        <SosShieldButton compact />
        {ride && isActive ? (
          <SpringPressable
            haptic="light"
            onPress={() =>
              router.push({ pathname: '/ride-chat', params: { rideId: ride.rideId } })
            }
            accessibilityRole="button"
            style={styles.stickyActionBtn}
          >
            <MessageCircle size={17} color={theme.color.ink} />
            <Text style={styles.stickyActionText}>Chat with Captain</Text>
          </SpringPressable>
        ) : (
          <SpringPressable
            haptic="light"
            onPress={() => router.push('/destination')}
            accessibilityRole="button"
            style={styles.stickyPrimaryBtn}
          >
            <Text style={styles.stickyPrimaryText}>Choose destination</Text>
          </SpringPressable>
        )}
      </View>

      {/* One-Tap Pickup Beacon Sheet */}
      <AppleBottomSheet visible={beaconOpen} onClose={() => setBeaconOpen(false)}>
        <View style={styles.beaconCard}>
          <View style={styles.beaconPulseWrap}>
            <Pulse>
              <View style={styles.beaconRing} />
            </Pulse>
            <Radio size={26} color={theme.color.safe} />
          </View>
          <Text style={styles.beaconTitle}>Pickup Beacon Active</Text>
          <Text style={styles.beaconSub}>
            Show this screen at {ride?.pickup ?? 'your pickup gate'} so your captain spots you
            without calling.
          </Text>
          {ride && resolvedStartPin ? (
            <View style={styles.beaconPinBox}>
              <Text style={styles.beaconPinLabel}>BOARDING START PIN</Text>
              <Text style={styles.beaconPinCode}>{resolvedStartPin}</Text>
              {ride.captain?.plate ? (
                <Text style={styles.beaconPlate}>Verify Plate: {ride.captain.plate}</Text>
              ) : null}
            </View>
          ) : null}
        </View>
      </AppleBottomSheet>

      {/* Simulated Razorpay Demo Checkout Sheet */}
      <AppleBottomSheet
        visible={razorpayOpen}
        onClose={() => {
          if (!razorpayProcessing) setRazorpayOpen(false);
        }}
      >
        <View style={styles.rzpContainer}>
          <View style={styles.rzpHeader}>
            <View>
              <View style={styles.rzpBrandBadge}>
                <Lock size={11} color={theme.color.safe} />
                <Text style={styles.rzpBrandText}>RAZORPAY SANDBOX DEMO</Text>
              </View>
              <Text style={styles.rzpMerchant}>HerWay Women Mobility</Text>
            </View>
            <View style={styles.rzpAmountBox}>
              <Text style={styles.rzpAmountLabel}>DEMO PAYABLE</Text>
              <Text style={styles.rzpAmountValue}>
                ₹{(receiptBreakdown?.totalInr ?? receiptQuote?.amount ?? 0).toFixed(2)}
              </Text>
            </View>
          </View>

          <View style={styles.rzpMethodList}>
            {(
              [
                {
                  id: 'UPI',
                  title: 'UPI Instant (GPay · PhonePe · Paytm)',
                  sub: 'Simulated VPA collect · herway@okicici (Test)',
                  Icon: Smartphone
                },
                {
                  id: 'CARD',
                  title: 'Stripe Test Checkout / Card (•••• 4242)',
                  sub: 'Hosted Stripe Test Checkout when sk_test is set · sandbox otherwise',
                  Icon: CreditCard
                },
                {
                  id: 'CASH',
                  title: 'Cash on Drop',
                  sub: 'Pay Captain directly & log settlement',
                  Icon: Wallet
                }
              ] as const
            ).map((option) => {
              const selected = razorpayMethod === option.id;
              const OptionIcon = option.Icon;
              return (
                <SpringPressable
                  key={option.id}
                  haptic="selection"
                  disabled={razorpayProcessing}
                  onPress={() => setRazorpayMethod(option.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  style={[styles.rzpMethodRow, selected && styles.rzpMethodRowActive]}
                >
                  <View style={styles.rzpMethodIcon}>
                    <OptionIcon
                      size={16}
                      color={selected ? theme.color.safe : theme.color.textSecondary}
                    />
                  </View>
                  <View style={styles.rzpMethodCopy}>
                    <Text style={styles.rzpMethodTitle}>{option.title}</Text>
                    <Text style={styles.rzpMethodSub}>{option.sub}</Text>
                  </View>
                </SpringPressable>
              );
            })}
          </View>

          {razorpayMethod === 'UPI' ? (
            <View style={styles.upiPickerBox}>
              <View style={styles.upiAppRow}>
                {(
                  [
                    { id: 'GPAY', label: 'GPay' },
                    { id: 'PHONEPE', label: 'PhonePe' },
                    { id: 'PAYTM', label: 'Paytm' },
                    { id: 'BHIM', label: 'BHIM' }
                  ] as const
                ).map((item) => {
                  const active = upiApp === item.id;
                  return (
                    <SpringPressable
                      key={item.id}
                      haptic="selection"
                      disabled={razorpayProcessing}
                      onPress={() => setUpiApp(item.id)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      style={[styles.upiAppChip, active && styles.upiAppChipActive]}
                    >
                      <Text style={[styles.upiAppChipText, active && styles.upiAppChipTextActive]}>
                        {item.label}
                      </Text>
                    </SpringPressable>
                  );
                })}
              </View>
              <TextInput
                value={upiVpa}
                onChangeText={(text) => {
                  setUpiVpa(text);
                  if (upiSandboxErr) setUpiSandboxErr('');
                }}
                editable={!razorpayProcessing}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="Optional UPI ID (e.g. you@okicici)"
                placeholderTextColor={theme.color.muted}
                accessibilityLabel="Optional UPI ID"
                style={styles.upiVpaInput}
              />
            </View>
          ) : null}

          {upiStageLabel ? (
            <View style={styles.upiStageBanner}>
              <Text style={styles.upiStageText}>{upiStageLabel}</Text>
            </View>
          ) : null}

          {upiSandboxErr ? (
            <View accessibilityRole="alert" style={styles.upiErrorBanner}>
              <Text style={styles.upiErrorText}>{upiSandboxErr}</Text>
            </View>
          ) : null}

          <View style={styles.rzpDisclaimer}>
            <ShieldCheck size={14} color={theme.color.muted} />
            <Text style={styles.rzpDisclaimerText}>
              UPI &amp; Razorpay Sandbox Demo (No PAN/KYC needed) · Server order &amp; UTR fetch simulated with ₹0 real money debited.
            </Text>
          </View>

          <SpringPressable
            haptic="light"
            disabled={razorpayProcessing || submittingPayment}
            onPress={() => void handleRazorpayDemoConfirm()}
            accessibilityRole="button"
            style={[styles.rzpPayBtn, (razorpayProcessing || submittingPayment) && styles.disabledBtn]}
          >
            <Text style={styles.rzpPayBtnText}>
              {razorpayProcessing
                ? razorpayMethod === 'CARD'
                  ? 'Connecting Stripe Test Checkout...'
                  : 'Processing UPI Request...'
                : razorpayMethod === 'CASH'
                  ? 'Confirm Cash Settlement'
                  : razorpayMethod === 'UPI'
                    ? `Pay ₹${(receiptBreakdown?.totalInr ?? receiptQuote?.amount ?? 0).toFixed(2)} via ${upiApp === 'GPAY' ? 'GPay' : upiApp === 'PHONEPE' ? 'PhonePe' : upiApp === 'PAYTM' ? 'Paytm' : 'BHIM'}`
                    : `Continue with Stripe / Card · ₹${(receiptBreakdown?.totalInr ?? receiptQuote?.amount ?? 0).toFixed(2)}`}
            </Text>
          </SpringPressable>
        </View>
      </AppleBottomSheet>
    </SafeAreaView>
  );
}

function createStyles(theme: AppTheme) {
  return StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: theme.color.surface
  },
  scroll: {
    width: '100%'
  },
  scrollContent: {
    width: '100%',
    paddingHorizontal: theme.layout.screenPadding,
    paddingTop: 16,
    paddingBottom: 112
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  iconButton: {
    width: theme.touchTarget,
    height: theme.touchTarget,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border,
    alignItems: 'center',
    justifyContent: 'center'
  },
  topActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.safeSoft,
    borderWidth: 1,
    borderColor: theme.color.safeBorder,
    paddingHorizontal: 11,
    paddingVertical: 7
  },
  topActionText: {
    color: theme.color.safe,
    fontSize: 12,
    fontFamily: theme.font.bold
  },
  topCancelPill: {
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.sosSoft,
    borderWidth: 1,
    borderColor: theme.color.sosBorder,
    paddingHorizontal: 11,
    paddingVertical: 7
  },
  topCancelText: {
    color: theme.color.sosSubtext,
    fontSize: 12,
    fontFamily: theme.font.bold
  },
  mapWrapper: {
    marginTop: 16,
    position: 'relative'
  },
  mapOverlayBadge: {
    position: 'absolute',
    top: 12,
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: theme.color.glassBg,
    borderWidth: 1,
    borderColor: theme.color.glassBorder,
    borderRadius: theme.radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 6
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4
  },
  mapOverlayText: {
    color: theme.color.ink,
    fontSize: 12,
    fontFamily: theme.font.semibold
  },
  etaBadge: {
    position: 'absolute',
    bottom: 12,
    right: 12,
    backgroundColor: theme.color.glassBg,
    borderWidth: 1,
    borderColor: theme.color.glassBorder,
    borderRadius: theme.radius.pill,
    paddingHorizontal: 11,
    paddingVertical: 5
  },
  etaBadgeText: {
    color: theme.color.ink,
    fontSize: 11,
    fontFamily: theme.font.bold
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12
  },
  card: {
    marginTop: 14,
    borderRadius: theme.radius.xl,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border,
    padding: 16
  },
  pinCard: {
    marginTop: 14,
    borderRadius: theme.radius.xl,
    backgroundColor: theme.color.tealSoft,
    borderWidth: 1,
    borderColor: theme.color.primaryBorder,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12
  },
  pinIconWrap: {
    width: 44,
    height: 44,
    borderRadius: theme.radius.md,
    backgroundColor: theme.color.surface,
    alignItems: 'center',
    justifyContent: 'center'
  },
  pinCopy: {
    flex: 1
  },
  pinEyebrow: {
    color: theme.color.teal,
    fontSize: 11,
    fontFamily: theme.font.bold,
    letterSpacing: 0.6
  },
  pinCode: {
    color: theme.color.white,
    fontSize: 28,
    fontFamily: theme.font.bold,
    fontVariant: ['tabular-nums'],
    letterSpacing: 6,
    marginTop: 2
  },
  pinHint: {
    color: theme.color.muted,
    fontSize: 12,
    fontFamily: theme.font.regular,
    marginTop: 2
  },
  cardTitle: {
    color: theme.color.white,
    fontSize: 18,
    fontFamily: theme.font.bold
  },
  mutedText: {
    color: theme.color.muted,
    fontSize: 13,
    lineHeight: 19,
    fontFamily: theme.font.regular
  },
  spacedFour: {
    marginTop: 4
  },
  spacedSix: {
    marginTop: 6
  },
  spacedEight: {
    marginTop: 8
  },
  spacedFourteen: {
    marginTop: 14
  },
  statusHeader: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  statusDot: {
    width: 10,
    height: 10,
    borderRadius: 5
  },
  statusTitle: {
    color: theme.color.white,
    fontSize: 18,
    fontFamily: theme.font.bold,
    marginLeft: 10,
    flex: 1
  },
  statusPill: {
    borderRadius: theme.radius.pill,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4
  },
  statusPillText: {
    fontSize: 10,
    fontFamily: theme.font.bold
  },
  stepperContainer: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 16
  },
  stepItem: {
    flex: 1
  },
  stepBar: {
    height: 4,
    borderRadius: 2
  },
  stepLabel: {
    fontSize: 11,
    fontFamily: theme.font.semibold,
    marginTop: 6
  },
  divider: {
    height: 1,
    backgroundColor: theme.color.border,
    marginVertical: 14
  },
  routeContainer: {
    gap: 2
  },
  routeAndVehicleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12
  },
  routeColumn: {
    flex: 1,
    minWidth: 0,
    gap: 2
  },
  routeRow: {
    flexDirection: 'row',
    alignItems: 'flex-start'
  },
  routeRail: {
    width: 18,
    alignItems: 'center',
    paddingTop: 4
  },
  routeDot: {
    width: 10,
    height: 10,
    borderRadius: 5
  },
  routeConnector: {
    width: 2,
    height: 28,
    backgroundColor: theme.color.border,
    marginTop: 4
  },
  routeTextWrap: {
    flex: 1,
    marginLeft: 8
  },
  microLabel: {
    color: theme.color.muted,
    fontSize: 10,
    fontFamily: theme.font.bold,
    letterSpacing: 0.8
  },
  routeAddress: {
    color: theme.color.white,
    fontSize: 14,
    fontFamily: theme.font.semibold,
    marginTop: 2
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: theme.color.border
  },
  metaText: {
    color: theme.color.muted,
    fontSize: 12,
    fontFamily: theme.font.regular,
    flex: 1
  },
  captainRow: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  captainAvatar: {
    width: 50,
    height: 50,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.tealSoft,
    alignItems: 'center',
    justifyContent: 'center'
  },
  captainInfo: {
    flex: 1,
    marginLeft: 12
  },
  captainNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  captainName: {
    color: theme.color.white,
    fontSize: 16,
    fontFamily: theme.font.bold
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4
  },
  ratingText: {
    color: theme.color.muted,
    fontSize: 12,
    fontFamily: theme.font.regular,
    marginLeft: 4
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14
  },
  actionTile: {
    flex: 1,
    minHeight: 68,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10
  },
  safetyTile: {
    backgroundColor: theme.color.sosSoft,
    borderColor: theme.color.sosBorder
  },
  actionLabel: {
    color: theme.color.white,
    fontSize: 12,
    fontFamily: theme.font.bold,
    marginTop: 6
  },
  primaryCta: {
    marginTop: 14,
    minHeight: 50,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.teal,
    alignItems: 'center',
    justifyContent: 'center'
  },
  primaryCtaText: {
    color: theme.color.textOnAccent,
    fontFamily: theme.font.bold,
    fontSize: 14
  },
  cancelButton: {
    marginTop: 14,
    minHeight: 50,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.color.sosBorder,
    backgroundColor: theme.color.sosSoft,
    alignItems: 'center',
    justifyContent: 'center'
  },
  disabledBtn: {
    opacity: 0.6
  },
  cancelText: {
    color: theme.color.danger,
    fontSize: 14,
    fontFamily: theme.font.bold
  },
  receiptCard: {
    marginTop: 14,
    borderRadius: theme.radius.xl,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.primaryBorder,
    padding: 16
  },
  receiptHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  receiptTitle: {
    color: theme.color.white,
    fontSize: 18,
    fontFamily: theme.font.bold
  },
  receiptDemoNote: {
    color: theme.color.orange,
    fontSize: 11,
    fontFamily: theme.font.semibold,
    marginTop: 4
  },
  receiptRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    marginTop: 10
  },
  receiptLabel: {
    color: theme.color.muted,
    fontSize: 12,
    fontFamily: theme.font.regular,
    flex: 1
  },
  receiptValue: {
    color: theme.color.white,
    fontSize: 12,
    fontFamily: theme.font.semibold,
    flex: 1,
    textAlign: 'right'
  },
  receiptDivider: {
    height: 1,
    backgroundColor: theme.color.border,
    marginVertical: 12
  },
  receiptTotalLabel: {
    color: theme.color.white,
    fontSize: 14,
    fontFamily: theme.font.bold,
    flex: 1
  },
  receiptTotal: {
    color: theme.color.primary,
    fontSize: 20,
    fontFamily: theme.font.bold,
    fontVariant: ['tabular-nums'],
    textAlign: 'right'
  },
  paidChoices: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14
  },
  paidChoiceText: {
    color: theme.color.teal,
    fontSize: 12,
    fontFamily: theme.font.bold
  },
  paidBanner: {
    marginTop: 14,
    minHeight: 44,
    borderRadius: theme.radius.md,
    backgroundColor: theme.color.safeSoft,
    borderWidth: 1,
    borderColor: theme.color.safeBorder,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8
  },
  paidText: {
    color: theme.color.success,
    fontSize: 12,
    fontFamily: theme.font.bold
  },
  terminalCard: {
    marginTop: 14,
    borderRadius: theme.radius.xl,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border,
    padding: 16
  },
  terminalRow: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  terminalText: {
    flex: 1,
    marginLeft: 10,
    color: theme.color.white,
    fontSize: 13,
    fontFamily: theme.font.semibold,
    lineHeight: 19
  },
  errorBanner: {
    marginTop: 14,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.sosSoft,
    borderWidth: 1,
    borderColor: theme.color.sosBorder,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  errorText: {
    color: theme.color.danger,
    fontSize: 13,
    fontFamily: theme.font.semibold,
    flex: 1
  },
  stickyBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: theme.color.surfaceOverlay,
    borderTopWidth: 1,
    borderTopColor: theme.color.border,
    paddingHorizontal: theme.layout.screenPadding,
    paddingTop: theme.spacing.md,
    paddingBottom: theme.spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md
  },
  stickySosBtn: {
    minHeight: theme.touchTarget,
    paddingHorizontal: theme.spacing.lg,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.sos,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm
  },
  stickySosText: {
    color: theme.color.textOnSos,
    fontSize: 14,
    fontFamily: theme.font.bold,
    letterSpacing: 0.6
  },
  stickyActionBtn: {
    flex: 1,
    minHeight: theme.touchTarget,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.color.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm
  },
  stickyActionText: {
    color: theme.color.white,
    fontSize: 14,
    fontFamily: theme.font.bold
  },
  stickyPrimaryBtn: {
    flex: 1,
    minHeight: theme.touchTarget,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.primary,
    alignItems: 'center',
    justifyContent: 'center'
  },
  stickyPrimaryText: {
    color: theme.color.textOnAccent,
    fontSize: 14,
    fontFamily: theme.font.bold
  },
  skeletonStack: { gap: 10 },
  skeletonBarLg: {
    height: 20,
    width: '62%',
    borderRadius: theme.radius.sm,
    backgroundColor: theme.color.surfaceElevated
  },
  skeletonBarSm: {
    height: 14,
    width: '40%',
    borderRadius: theme.radius.sm,
    backgroundColor: theme.color.surfaceElevated
  },
  skeletonBlock: {
    height: 76,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.surfaceElevated,
    marginTop: 4
  },
  topRightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  quickChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10
  },
  silentChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surfaceRaised
  },
  silentChipText: {
    color: theme.color.textSecondary,
    fontSize: 12,
    fontFamily: theme.font.semibold
  },
  beaconCard: {
    borderRadius: 24,
    backgroundColor: theme.color.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.color.borderDark,
    padding: 22,
    alignItems: 'center',
    gap: 10
  },
  beaconPulseWrap: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: theme.color.safeSoft,
    alignItems: 'center',
    justifyContent: 'center'
  },
  beaconRing: {
    position: 'absolute',
    width: 58,
    height: 58,
    borderRadius: 29,
    borderWidth: 2,
    borderColor: theme.color.safeBorder
  },
  beaconTitle: {
    color: theme.color.ink,
    fontSize: 20,
    fontFamily: theme.font.bold,
    letterSpacing: -0.3
  },
  beaconSub: {
    color: theme.color.textSecondary,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19
  },
  beaconPinBox: {
    width: '100%',
    borderRadius: 18,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border,
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    gap: 4,
    marginTop: 4
  },
  beaconPinLabel: {
    color: theme.color.textSecondary,
    fontSize: 10,
    fontFamily: theme.font.bold,
    letterSpacing: 1
  },
  beaconPinCode: {
    color: theme.color.safe,
    fontSize: 32,
    fontFamily: theme.font.bold,
    fontVariant: ['tabular-nums'],
    letterSpacing: 6
  },
  beaconPlate: {
    color: theme.color.ink,
    fontSize: 12,
    fontFamily: theme.font.semibold,
    marginTop: 2
  },
  guardianCard: {
    marginTop: 14,
    borderRadius: theme.radius.xl,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.warningBorder,
    padding: 18,
    gap: 10
  },
  guardianHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8
  },
  guardianBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  guardianEyebrow: {
    fontSize: 10,
    fontFamily: theme.font.bold,
    letterSpacing: 1
  },
  guardianCountdown: {
    color: theme.color.ink,
    fontSize: 22,
    fontFamily: theme.font.bold,
    fontVariant: ['tabular-nums'],
    letterSpacing: -0.4
  },
  guardianHeadline: {
    color: theme.color.ink,
    fontSize: 18,
    fontFamily: theme.font.bold,
    letterSpacing: -0.3
  },
  guardianCopy: {
    color: theme.color.textSecondary,
    fontSize: 13,
    lineHeight: 19
  },
  guardianProgressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: theme.color.surfaceElevated,
    overflow: 'hidden'
  },
  guardianProgressFill: {
    height: '100%',
    borderRadius: 3
  },
  guardianActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4
  },
  insideBtn: {
    flex: 1,
    minHeight: 50,
    borderRadius: 16,
    backgroundColor: theme.color.safe,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8
  },
  insideBtnText: {
    color: '#0B0B0D',
    fontSize: 15,
    fontFamily: theme.font.bold
  },
  extendBtn: {
    minWidth: 86,
    minHeight: 50,
    paddingHorizontal: 14,
    borderRadius: 16,
    backgroundColor: theme.color.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.color.borderDark,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4
  },
  extendBtnText: {
    color: theme.color.ink,
    fontSize: 13,
    fontFamily: theme.font.bold
  },
  escalateSosBtn: {
    minHeight: 42,
    borderRadius: 12,
    backgroundColor: theme.color.sosSoft,
    borderWidth: 1,
    borderColor: theme.color.sosBorder,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6
  },
  escalateSosText: {
    color: theme.color.sosSubtext,
    fontSize: 13,
    fontFamily: theme.font.bold
  },
  guardianConfirmedCard: {
    marginTop: 14,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.safeSoft,
    borderWidth: 1,
    borderColor: theme.color.safeBorder,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  guardianConfirmedTitle: {
    color: theme.color.safe,
    fontSize: 13,
    fontFamily: theme.font.bold
  },
  plateAuditBox: {
    marginTop: 12,
    borderRadius: 14,
    backgroundColor: theme.color.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.color.border,
    padding: 12,
    gap: 8
  },
  plateAuditLabel: {
    color: theme.color.ink,
    fontSize: 12,
    fontFamily: theme.font.semibold
  },
  plateAuditDone: {
    color: theme.color.safe,
    fontSize: 12,
    fontFamily: theme.font.semibold
  },
  plateAuditRow: {
    flexDirection: 'row',
    gap: 8
  },
  auditMatchBtn: {
    flex: 1,
    height: 36,
    borderRadius: 10,
    backgroundColor: theme.color.safeSoft,
    borderWidth: 1,
    borderColor: theme.color.safeBorder,
    alignItems: 'center',
    justifyContent: 'center'
  },
  auditMatchText: {
    color: theme.color.safe,
    fontSize: 12,
    fontFamily: theme.font.bold
  },
  auditFlagBtn: {
    flex: 1,
    height: 36,
    borderRadius: 10,
    backgroundColor: theme.color.sosSoft,
    borderWidth: 1,
    borderColor: theme.color.sosBorder,
    alignItems: 'center',
    justifyContent: 'center'
  },
  auditFlagText: {
    color: theme.color.sosSubtext,
    fontSize: 12,
    fontFamily: theme.font.bold
  },
  razorpayBtn: {
    flex: 2,
    minHeight: 46,
    borderRadius: theme.radius.md,
    backgroundColor: theme.color.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12
  },
  razorpayBtnText: {
    color: theme.color.ctaText,
    fontSize: 13,
    fontFamily: theme.font.bold
  },
  paidChoiceCompact: {
    flex: 1,
    minHeight: 46,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.color.teal,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10
  },
  rzpContainer: {
    gap: 14,
    paddingTop: 4
  },
  rzpHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: theme.color.border
  },
  rzpBrandBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.safeSoft,
    borderWidth: 1,
    borderColor: theme.color.safeBorder
  },
  rzpBrandText: {
    color: theme.color.safe,
    fontSize: 10,
    fontFamily: theme.font.bold,
    letterSpacing: 0.7
  },
  rzpMerchant: {
    marginTop: 6,
    color: theme.color.ink,
    fontSize: 16,
    fontFamily: theme.font.bold
  },
  rzpAmountBox: {
    alignItems: 'flex-end'
  },
  rzpAmountLabel: {
    color: theme.color.muted,
    fontSize: 10,
    fontFamily: theme.font.semibold,
    letterSpacing: 0.6
  },
  rzpAmountValue: {
    color: theme.color.primary,
    fontSize: 20,
    fontFamily: theme.font.bold,
    fontVariant: ['tabular-nums']
  },
  rzpMethodList: {
    gap: 8
  },
  rzpMethodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: theme.radius.md,
    backgroundColor: theme.color.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.color.border
  },
  rzpMethodRowActive: {
    borderColor: theme.color.safe,
    backgroundColor: theme.color.safeSoft
  },
  rzpMethodIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: theme.color.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center'
  },
  rzpMethodCopy: {
    flex: 1,
    gap: 2
  },
  rzpMethodTitle: {
    color: theme.color.ink,
    fontSize: 13,
    fontFamily: theme.font.bold
  },
  rzpMethodSub: {
    color: theme.color.textSecondary,
    fontSize: 11,
    fontFamily: theme.font.regular
  },
  rzpDisclaimer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: theme.radius.md,
    backgroundColor: theme.color.surfaceElevated
  },
  rzpDisclaimerText: {
    flex: 1,
    color: theme.color.muted,
    fontSize: 11,
    fontFamily: theme.font.regular,
    lineHeight: 16
  },
  rzpPayBtn: {
    minHeight: 48,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.primary,
    alignItems: 'center',
    justifyContent: 'center'
  },
  rzpPayBtnText: {
    color: theme.color.ctaText,
    fontSize: 15,
    fontFamily: theme.font.bold
  },
  upiPickerBox: {
    gap: 8
  },
  upiAppRow: {
    flexDirection: 'row',
    gap: 8
  },
  upiAppChip: {
    flex: 1,
    minHeight: 36,
    borderRadius: theme.radius.md,
    backgroundColor: theme.color.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.color.border,
    alignItems: 'center',
    justifyContent: 'center'
  },
  upiAppChipActive: {
    borderColor: theme.color.primary,
    backgroundColor: theme.color.primarySoft
  },
  upiAppChipText: {
    color: theme.color.textSecondary,
    fontSize: 12,
    fontFamily: theme.font.semibold
  },
  upiAppChipTextActive: {
    color: theme.color.primary,
    fontFamily: theme.font.bold
  },
  upiVpaInput: {
    minHeight: 42,
    borderRadius: theme.radius.md,
    backgroundColor: theme.color.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.color.border,
    paddingHorizontal: 12,
    color: theme.color.ink,
    fontSize: 13,
    fontFamily: theme.font.regular
  },
  upiStageBanner: {
    borderRadius: theme.radius.md,
    backgroundColor: theme.color.safeSoft,
    borderWidth: 1,
    borderColor: theme.color.safeBorder,
    paddingHorizontal: 12,
    paddingVertical: 9
  },
  upiStageText: {
    color: theme.color.safe,
    fontSize: 12,
    fontFamily: theme.font.semibold,
    textAlign: 'center'
  },
  upiErrorBanner: {
    borderRadius: theme.radius.md,
    backgroundColor: theme.color.sosSoft,
    borderWidth: 1,
    borderColor: theme.color.sosBorder,
    paddingHorizontal: 12,
    paddingVertical: 8
  },
  upiErrorText: {
    color: theme.color.danger,
    fontSize: 12,
    fontFamily: theme.font.semibold
  }
  });
}
