import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react';
import {
  Alert,
  Linking,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View
} from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming
} from 'react-native-reanimated';
import { CheckCircle2, KeyRound, PhoneCall, Share2, Shield, X } from 'lucide-react-native';
import { useTheme } from './ThemeContext';
import { AppleBottomSheet } from '../components/AppleBottomSheet';
import { APPLE_SPRING_CONFIG, BreathingDot } from '../components/motion';
import { SpringPressable } from '../components/SpringPressable';
import { getActiveRideId, subscribeActiveRideId } from '../firebase/activeRide';
import { createSOSCase } from '../firebase/sos';
import { useIdentity } from '../firebase/useIdentity';
import { subscribeRide, subscribeRiderPin, type RideWithPin } from '../firebase/rides';
import { hapticMedium, hapticSelection, hapticSuccess } from '../lib/haptics';

export interface SafetySheetOpenOptions {
  pin?: string;
  rideId?: string;
}

interface SafetySheetContextValue {
  openSafetySheet: (options?: string | SafetySheetOpenOptions) => void;
  closeSafetySheet: () => void;
  activeRide: RideWithPin | null;
}

const SafetySheetContext = createContext<SafetySheetContextValue>({
  openSafetySheet: () => undefined,
  closeSafetySheet: () => undefined,
  activeRide: null
});

const HOLD_MS = 1400;

function extractRidePin(ride: RideWithPin | null): string | undefined {
  if (!ride) return undefined;
  const candidate = ride.startPin || (ride as unknown as { otp?: unknown }).otp;
  if (typeof candidate === 'string' && /^[0-9]{4}$/.test(candidate.trim())) {
    return candidate.trim();
  }
  return undefined;
}

export function SafetySheetProvider({ children }: { children: ReactNode }) {
  const { theme } = useTheme();
  const identity = useIdentity();
  const reduced = useReducedMotion();
  const [visible, setVisible] = useState(false);
  const [overridePin, setOverridePin] = useState<string | undefined>(undefined);
  const [watchedRideId, setWatchedRideId] = useState('');
  const [activeRide, setActiveRide] = useState<RideWithPin | null>(null);
  const [secretPin, setSecretPin] = useState('');
  const [sosTriggered, setSosTriggered] = useState(false);
  const [homeSafeChecked, setHomeSafeChecked] = useState(false);
  const [shareNote, setShareNote] = useState('');
  const [sosBarWidth, setSosBarWidth] = useState(340);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const holdProgress = useSharedValue(0);

  const clearHoldTimer = useCallback(() => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    let active = true;
    const syncStoredId = () => {
      void getActiveRideId().then((storedId) => {
        if (active) {
          setWatchedRideId(storedId ?? '');
        }
      });
    };
    syncStoredId();
    const unsubId = subscribeActiveRideId((nextId) => {
      if (active) setWatchedRideId(nextId ?? '');
    });
    return () => {
      active = false;
      unsubId();
    };
  }, []);

  useEffect(() => {
    if (!watchedRideId) {
      setActiveRide(null);
      setSecretPin('');
      return;
    }
    const unsubRide = subscribeRide(
      watchedRideId,
      (next) => {
        if (next && next.status !== 'COMPLETED' && next.status !== 'CANCELLED') {
          setActiveRide(next);
        } else {
          setActiveRide(null);
        }
      },
      () => setActiveRide(null)
    );
    const unsubPin = subscribeRiderPin(watchedRideId, setSecretPin);
    return () => {
      unsubRide();
      unsubPin();
    };
  }, [watchedRideId]);

  const resolvedPin = useMemo(() => {
    if (!activeRide && !overridePin) return null;
    if (/^[0-9]{4}$/.test(secretPin)) return secretPin;
    const livePin = extractRidePin(activeRide);
    if (livePin) return livePin;
    if (overridePin && /^[0-9]{4}$/.test(overridePin.trim())) return overridePin.trim();
    return null;
  }, [activeRide, overridePin, secretPin]);

  const openSafetySheet = useCallback((options?: string | SafetySheetOpenOptions) => {
    if (typeof options === 'string') {
      setOverridePin(options);
    } else if (options) {
      setOverridePin(options.pin);
      if (options.rideId) {
        setWatchedRideId(options.rideId);
      }
    } else {
      setOverridePin(undefined);
    }
    void getActiveRideId().then((storedId) => {
      setWatchedRideId(options && typeof options !== 'string' && options.rideId ? options.rideId : storedId ?? '');
    });
    setSosTriggered(false);
    setShareNote('');
    holdProgress.set(0);
    setVisible(true);
  }, [holdProgress]);

  const closeSafetySheet = useCallback(() => {
    clearHoldTimer();
    holdProgress.set(0);
    setVisible(false);
  }, [clearHoldTimer, holdProgress]);

  useEffect(() => () => clearHoldTimer(), [clearHoldTimer]);

  const dialNumber = useCallback((num: string, label: string) => {
    const url = `tel:${num}`;
    if (Platform.OS === 'web') {
      void Linking.openURL(url);
      return;
    }
    Alert.alert(`Call ${label}?`, `Opens your phone dialer to call ${num}.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: `Call ${num}`, style: 'destructive', onPress: () => void Linking.openURL(url) }
    ]);
  }, []);

  const handleHoldStart = useCallback(() => {
    setSosTriggered(false);
    hapticSelection();
    holdProgress.set(withTiming(1, { duration: HOLD_MS, easing: Easing.linear }));
    clearHoldTimer();
    holdTimerRef.current = setTimeout(() => {
      setSosTriggered(true);
      hapticMedium();
      if (identity.ready && identity.uid) {
        void createSOSCase({
          userId: identity.uid,
          rideId: activeRide?.rideId,
          note: 'Emergency SOS hold triggered from Safety Shield'
        }).catch(() => undefined);
      }
      void Linking.openURL('tel:112');
    }, HOLD_MS);
  }, [activeRide?.rideId, clearHoldTimer, holdProgress, identity.ready, identity.uid]);

  const handleHoldEnd = useCallback(() => {
    clearHoldTimer();
    if (!sosTriggered) {
      holdProgress.set(
        reduced ? 0 : withSpring(0, { ...APPLE_SPRING_CONFIG, reduceMotion: ReduceMotion.System })
      );
    }
  }, [clearHoldTimer, holdProgress, reduced, sosTriggered]);

  const handleShareTrip = useCallback(async () => {
    const routeLine = activeRide
      ? `${activeRide.pickup} → ${activeRide.dropoff}`
      : 'Hyderabad Commute Corridor';
    const pinPart = resolvedPin ? ` • Start PIN ${resolvedPin}` : '';
    const message = `HerWay Live Check-In • ${routeLine}${pinPart}`;
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(message);
        hapticSuccess();
        setShareNote('Live trip check-in copied to clipboard.');
        return;
      }
      await Share.share({
        title: 'HerWay Live Trip',
        message
      });
      hapticSuccess();
    } catch {
      setShareNote('Unable to open share menu right now.');
    }
  }, [activeRide, resolvedPin]);

  const handleHomeSafeToggle = useCallback(() => {
    setHomeSafeChecked((prev) => {
      const next = !prev;
      if (next) {
        hapticSuccess();
        setShareNote('Trusted circle check-in marked safe.');
      } else {
        setShareNote('');
      }
      return next;
    });
  }, []);

  // GPU-only horizontal translation so fill never triggers layout passes
  const holdFillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: (holdProgress.get() - 1) * sosBarWidth }]
  }));

  const value = useMemo(
    () => ({ openSafetySheet, closeSafetySheet, activeRide }),
    [openSafetySheet, closeSafetySheet, activeRide]
  );

  return (
    <SafetySheetContext.Provider value={value}>
      {children}

      <AppleBottomSheet visible={visible} onClose={closeSafetySheet}>
        <View style={styles.headerRow}>
          <View style={styles.headerLeft}>
            <View style={[styles.headerIcon, { backgroundColor: theme.color.primarySoft }]}>
              <Shield size={17} strokeWidth={1.8} color={theme.color.primary} />
            </View>
            <View style={styles.headerCopy}>
              <Text style={[styles.title, { color: theme.color.ink, fontFamily: theme.font.bold }]}>
                Quiet Security
              </Text>
              <View style={styles.statusRow}>
                <BreathingDot color={theme.color.safe} size={7} />
                <Text
                  numberOfLines={1}
                  style={[
                    styles.statusLabel,
                    { color: theme.color.textSecondary, fontFamily: theme.font.semibold }
                  ]}
                >
                  {activeRide
                    ? `Active trip · ${activeRide.dropoff}`
                    : 'Verified circle protection · HITEC City'}
                </Text>
              </View>
            </View>
          </View>

          <SpringPressable
            onPress={closeSafetySheet}
            haptic="light"
            accessibilityRole="button"
            accessibilityLabel="Close Quiet Security"
            style={[
              styles.closeBtn,
              {
                backgroundColor: theme.color.surfaceElevated,
                borderColor: theme.color.border
              }
            ]}
          >
            <X size={17} color={theme.color.ink} />
          </SpringPressable>
        </View>

        {/* Boarding-Pass PIN & Plate verification card */}
        <View
          style={[
            styles.pinCard,
            {
              backgroundColor: theme.color.surfaceRaised,
              borderColor: theme.color.border
            }
          ]}
        >
          <View style={styles.pinLeft}>
            <KeyRound size={18} strokeWidth={1.8} color={theme.color.primary} />
            <View>
              <Text style={[styles.pinEyebrow, { color: theme.color.textSecondary }]}>
                {resolvedPin ? '4-Digit Start PIN' : 'Safety Shield'}
              </Text>
              <Text
                style={[
                  styles.pinValue,
                  { color: theme.color.ink, fontFamily: theme.font.bold }
                ]}
              >
                {resolvedPin ?? 'No active trip'}
              </Text>
            </View>
          </View>

          <View style={styles.pinRight}>
            {activeRide?.captain?.plate ? (
              <View
                style={[
                  styles.plateChip,
                  { backgroundColor: theme.color.surfaceElevated, borderColor: theme.color.border }
                ]}
              >
                <Text
                  style={[
                    styles.plateText,
                    { color: theme.color.ink, fontFamily: theme.font.bold }
                  ]}
                >
                  {activeRide.captain.plate}
                </Text>
              </View>
            ) : null}
            <View style={[styles.activePill, { backgroundColor: theme.color.safeSoft }]}>
              <Text
                style={[
                  styles.activePillText,
                  { color: theme.color.safe, fontFamily: theme.font.bold }
                ]}
              >
                {activeRide ? activeRide.status.replace('_', ' ') : 'Standby'}
              </Text>
            </View>
          </View>
        </View>

        {/* Tier 1: Silent / Discreet actions */}
        <View style={styles.gridRow}>
          <SpringPressable
            onPress={() => void handleShareTrip()}
            haptic="light"
            accessibilityRole="button"
            style={[
              styles.gridTile,
              {
                backgroundColor: theme.color.surfaceRaised,
                borderColor: theme.color.border
              }
            ]}
          >
            <Share2 size={17} strokeWidth={1.8} color={theme.color.primary} />
            <Text
              style={[
                styles.tileTitle,
                { color: theme.color.ink, fontFamily: theme.font.semibold }
              ]}
            >
              Live Trip Share
            </Text>
            <Text style={[styles.tileSub, { color: theme.color.textSecondary }]}>
              Send corridor & PIN
            </Text>
          </SpringPressable>

          <SpringPressable
            onPress={handleHomeSafeToggle}
            haptic="selection"
            accessibilityRole="button"
            style={[
              styles.gridTile,
              {
                backgroundColor: homeSafeChecked
                  ? theme.color.safeSoft
                  : theme.color.surfaceRaised,
                borderColor: homeSafeChecked ? theme.color.safeBorder : theme.color.border
              }
            ]}
          >
            <CheckCircle2
              size={17}
              strokeWidth={1.8}
              color={homeSafeChecked ? theme.color.safe : theme.color.ink}
            />
            <Text
              style={[
                styles.tileTitle,
                {
                  color: homeSafeChecked ? theme.color.safe : theme.color.ink,
                  fontFamily: theme.font.semibold
                }
              ]}
            >
              {homeSafeChecked ? 'Checked In Safe' : 'Home Safe'}
            </Text>
            <Text style={[styles.tileSub, { color: theme.color.textSecondary }]}>
              {homeSafeChecked ? 'Tap to reset' : 'Notify trusted circle'}
            </Text>
          </SpringPressable>
        </View>

        <View style={styles.helplineRow}>
          <SpringPressable
            onPress={() => dialNumber('181', '181 Women Helpline')}
            haptic="light"
            accessibilityRole="button"
            style={[
              styles.helplinePill,
              {
                backgroundColor: theme.color.surfaceRaised,
                borderColor: theme.color.border
              }
            ]}
          >
            <PhoneCall size={14} strokeWidth={1.8} color={theme.color.primary} />
            <Text
              style={[
                styles.helplineText,
                { color: theme.color.ink, fontFamily: theme.font.semibold }
              ]}
            >
              181 Women Helpline
            </Text>
          </SpringPressable>

          <SpringPressable
            onPress={() => dialNumber('112', '112 Emergency')}
            haptic="light"
            accessibilityRole="button"
            style={[
              styles.helplinePill,
              {
                backgroundColor: theme.color.surfaceRaised,
                borderColor: theme.color.border
              }
            ]}
          >
            <PhoneCall size={14} strokeWidth={1.8} color={theme.color.sos} />
            <Text
              style={[
                styles.helplineText,
                { color: theme.color.ink, fontFamily: theme.font.semibold }
              ]}
            >
              Dial 112
            </Text>
          </SpringPressable>
        </View>

        {/* Tier 2: Pocket-dial-proof Hold-to-SOS bar */}
        <Pressable
          onLayout={(e) => {
            const width = Math.round(e.nativeEvent.layout.width);
            if (width > 0) setSosBarWidth(width);
          }}
          onPressIn={handleHoldStart}
          onPressOut={handleHoldEnd}
          accessibilityRole="button"
          accessibilityLabel="Hold for 1.4 seconds to alert and call 112"
          style={[
            styles.sosBar,
            {
              backgroundColor: theme.color.sosSoft,
              borderColor: theme.color.sosBorder
            }
          ]}
        >
          <Animated.View
            pointerEvents="none"
            style={[styles.sosFill, { backgroundColor: theme.color.sos }, holdFillStyle]}
          />
          <Text
            style={[
              styles.sosText,
              {
                color: sosTriggered ? theme.color.textOnSos : theme.color.sos,
                fontFamily: theme.font.bold
              }
            ]}
          >
            {sosTriggered ? 'Dialing 112 Emergency...' : 'Hold 1.4s to Alert & Call 112'}
          </Text>
        </Pressable>

        {shareNote ? (
          <Text
            style={[
              styles.shareNote,
              { color: theme.color.safe, fontFamily: theme.font.semibold }
            ]}
          >
            {shareNote}
          </Text>
        ) : null}
      </AppleBottomSheet>
    </SafetySheetContext.Provider>
  );
}

export function useSafetySheet(): SafetySheetContextValue {
  return useContext(SafetySheetContext);
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1
  },
  headerCopy: {
    flex: 1
  },
  headerIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center'
  },
  title: {
    fontSize: 17,
    letterSpacing: -0.3
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2
  },
  statusLabel: {
    fontSize: 12,
    flex: 1
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  pinCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10
  },
  pinLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12
  },
  pinRight: {
    alignItems: 'flex-end',
    gap: 6
  },
  pinEyebrow: {
    fontSize: 11
  },
  pinValue: {
    fontSize: 22,
    letterSpacing: 3,
    fontVariant: ['tabular-nums'],
    marginTop: 1
  },
  plateChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1
  },
  plateText: {
    fontSize: 11,
    fontVariant: ['tabular-nums']
  },
  activePill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999
  },
  activePillText: {
    fontSize: 11
  },
  gridRow: {
    flexDirection: 'row',
    gap: 10
  },
  gridTile: {
    flex: 1,
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    gap: 4
  },
  tileTitle: {
    fontSize: 14,
    marginTop: 3
  },
  tileSub: {
    fontSize: 11
  },
  helplineRow: {
    flexDirection: 'row',
    gap: 10
  },
  helplinePill: {
    flex: 1,
    height: 44,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7
  },
  helplineText: {
    fontSize: 13
  },
  sosBar: {
    height: 50,
    borderRadius: 999,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center'
  },
  sosFill: {
    ...StyleSheet.absoluteFillObject
  },
  sosText: {
    fontSize: 13,
    zIndex: 1
  },
  shareNote: {
    fontSize: 12,
    textAlign: 'center'
  }
});
