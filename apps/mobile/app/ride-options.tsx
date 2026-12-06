import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextStyle,
  type ViewStyle
} from 'react-native';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Headphones,
  Lightbulb,
  MapPin,
  Maximize2,
  MessageSquarePlus,
  Minimize2,
  Users
} from 'lucide-react-native';
import { SAFE_STEP_GUARDIAN_BONUS_INR, type CabinVibe } from '@herway/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTheme } from '../src/context/ThemeContext';
import { SosShieldButton } from '../src/components/SosShieldButton';
import { SpringPressable } from '../src/components/SpringPressable';
import { OpenStreetMap } from '../src/components/OpenStreetMap';
import { VehicleShowcase } from '../src/components/VehicleShowcase';
import { hapticLight, hapticSelection, hapticSuccess } from '../src/lib/haptics';
import { createRide } from '../src/firebase/rides';
import { useIdentity } from '../src/firebase/useIdentity';
import { parseRidePoint } from '../src/domain/rideOptions';
import { quoteFareForRoute } from '../src/domain/fare';
import {
  fetchOsrmRoute,
  formatDistanceKm,
  formatEtaMinutes,
  type OsrmRouteResult
} from '../src/domain/osrm';

export const rideOptions = [
  {
    id: 'peer',
    title: 'Verified Peer Lift',
    badge: 'Corp + Gov ID',
    eta: 5
  },
  {
    id: 'calm',
    title: 'HerWay Calm',
    badge: 'Women Captain',
    eta: 3
  },
  {
    id: 'comfort',
    title: 'HerWay Comfort',
    badge: 'Executive EV',
    eta: 5
  }
] as const;

type OptionId = (typeof rideOptions)[number]['id'];

const WEB_INPUT_RESET: TextStyle | undefined =
  Platform.OS === 'web'
    ? ({ outlineStyle: 'none', outlineWidth: 0 } as unknown as TextStyle)
    : undefined;

const DEFAULT_PICKUP = { lat: 17.4435, lng: 78.3772 };

function parseInitialSelection(raw: string | undefined): OptionId {
  if (raw === 'comfort' || raw === 'peer') return raw;
  if (raw === 'pool') return 'peer';
  return 'calm';
}

function formatDropoffClock(durationMin: number): string {
  const arrival = new Date(Date.now() + Math.max(1, Math.round(durationMin)) * 60_000);
  return arrival.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export default function RideOptionsScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const identity = useIdentity();

  const params = useLocalSearchParams<{
    destination?: string;
    lat?: string;
    lon?: string;
    pickupLabel?: string;
    pickupLat?: string;
    pickupLon?: string;
    pickupMode?: string;
    tier?: string;
    safeStep?: string;
    privacyDrop?: string;
    vibe?: string;
    notifyFamily?: string;
    note?: string;
  }>();

  const rawInitialNote = typeof params.note === 'string' ? params.note.trim().slice(0, 120) : '';
  const initialNote = /^privacy drop:\s*stop\s*~?80m\s*before entrance$/i.test(rawInitialNote)
    ? ''
    : rawInitialNote;
  const [selected, setSelected] = useState<OptionId>(() => parseInitialSelection(params.tier));
  const [safeStepWait, setSafeStepWait] = useState(() =>
    params.safeStep === '1'
      ? true
      : params.safeStep === '0'
        ? false
        : new Date().getHours() >= 19 || new Date().getHours() < 6
  );
  const [vibePreset, setVibePreset] = useState<CabinVibe>(() =>
    params.vibe === 'cool' || params.vibe === 'calm' ? params.vibe : 'quiet'
  );
  const privacyDropEnabled = params.privacyDrop === '1';
  const notifyFamilyEnabled = params.notifyFamily === '1';
  const [note, setNote] = useState(initialNote);
  const [showNoteInput, setShowNoteInput] = useState(false);
  const [mapExpanded, setMapExpanded] = useState(false);
  const [route, setRoute] = useState<OsrmRouteResult | null>(null);
  const [loadingRoute, setLoadingRoute] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (params.tier) {
      setSelected(parseInitialSelection(params.tier));
    }
  }, [params.tier]);

  const destination = typeof params.destination === 'string' ? params.destination.trim() : '';
  const currentPickupPoint = useMemo(
    () => parseRidePoint(params.pickupLat, params.pickupLon),
    [params.pickupLat, params.pickupLon]
  );
  const customPickupLabel =
    typeof params.pickupLabel === 'string' && params.pickupLabel.trim().length > 0
      ? params.pickupLabel.trim()
      : '';
  const hasCurrentPickup =
    (params.pickupMode === 'current' || Boolean(customPickupLabel)) && currentPickupPoint !== null;
  const pickupPoint = hasCurrentPickup && currentPickupPoint ? currentPickupPoint : DEFAULT_PICKUP;
  const dropoffPoint = useMemo(() => parseRidePoint(params.lat, params.lon), [params.lat, params.lon]);
  const pickupLabel = customPickupLabel || (hasCurrentPickup ? 'Current location' : 'HITEC City');

  useEffect(() => {
    if (!dropoffPoint) {
      setRoute(null);
      setLoadingRoute(false);
      return;
    }
    setLoadingRoute(true);
    const controller = new AbortController();
    void fetchOsrmRoute(pickupPoint, dropoffPoint, controller.signal)
      .then((result) => {
        setRoute(result);
        setLoadingRoute(false);
      })
      .catch((routeError: unknown) => {
        if (!(routeError instanceof Error && routeError.name === 'AbortError')) {
          setRoute(null);
          setLoadingRoute(false);
        }
      });
    return () => controller.abort();
  }, [dropoffPoint, pickupPoint]);

  const quotes = useMemo(() => {
    const dest = dropoffPoint ?? pickupPoint;
    return {
      peer: quoteFareForRoute('quick', route, pickupPoint, dest),
      calm: quoteFareForRoute('calm', route, pickupPoint, dest),
      comfort: quoteFareForRoute('comfort', route, pickupPoint, dest)
    };
  }, [dropoffPoint, pickupPoint, route]);

  const distanceText = route ? formatDistanceKm(route.distanceKm) : '3.0 km';
  const durationMin = route ? route.durationMin : 6;
  const etaText = formatEtaMinutes(durationMin);
  const dropoffClock = formatDropoffClock(durationMin);

  const selectedOption = rideOptions.find((o) => o.id === selected) ?? rideOptions[1];
  const baseFare = Math.round(quotes[selected].amount);
  const guardianBonus = safeStepWait ? SAFE_STEP_GUARDIAN_BONUS_INR : 0;
  const selectedFare = baseFare + guardianBonus;

  const webGlassStyle =
    Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(24px) saturate(180%)',
          WebkitBackdropFilter: 'blur(24px) saturate(180%)'
        } as unknown as ViewStyle)
      : undefined;

  const handlePrimaryAction = useCallback(async () => {
    if (busy) return;
    setErrorMsg('');

    if (!identity.ready) {
      router.push('/auth');
      return;
    }
    if (destination.length < 3 || !dropoffPoint) {
      setErrorMsg('Select a destination first to confirm your ride.');
      return;
    }

    setBusy(true);
    try {
      const fareQuote =
        selected === 'comfort'
          ? quotes.comfort
          : selected === 'peer'
            ? quotes.peer
            : quotes.calm;
      const trimmedNote = note.trim();
      const combinedNote =
        selected === 'peer'
          ? trimmedNote
            ? `[Verified Peer Lift] ${trimmedNote}`.slice(0, 200)
            : 'Verified Peer Lift · Corp + Gov ID driver'
          : trimmedNote || undefined;
      const rideId = await createRide(
        { uid: identity.uid, displayName: identity.displayName },
        {
          riderName: identity.displayName,
          riderPhotoURL: identity.photoURL,
          pickup: pickupLabel,
          dropoff: destination,
          pickupPoint,
          dropoffPoint,
          rideCategory: selected === 'comfort' ? 'premium' : 'standard',
          seats: 1,
          womenOnly: true,
          safeStepWait,
          privacyDrop: privacyDropEnabled,
          vibePreset,
          notifyFamily: notifyFamilyEnabled,
          note: combinedNote,
          fareQuote: safeStepWait
            ? { ...fareQuote, amount: fareQuote.amount + SAFE_STEP_GUARDIAN_BONUS_INR }
            : fareQuote
        }
      );
      hapticSuccess();
      router.replace({ pathname: '/trip-live', params: { rideId } });
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Could not book ride. Please retry.');
    } finally {
      setBusy(false);
    }
  }, [
    busy,
    destination,
    dropoffPoint,
    identity,
    note,
    notifyFamilyEnabled,
    pickupLabel,
    pickupPoint,
    privacyDropEnabled,
    quotes,
    router,
    safeStepWait,
    selected,
    vibePreset
  ]);

  if (!dropoffPoint) {
    return (
      <SafeAreaView style={[styles.screen, { backgroundColor: theme.color.surface }]}>
        <View style={styles.emptyState}>
          <MapPin size={26} color={theme.color.indigo} />
          <Text
            style={[styles.emptyTitle, { color: theme.color.ink, fontFamily: theme.font.bold }]}
          >
            Where are you heading?
          </Text>
          <Text
            style={[
              styles.emptySub,
              { color: theme.color.textSecondary, fontFamily: theme.font.regular }
            ]}
          >
            Pick a destination in Hyderabad to view live route timing and fare options.
          </Text>
          <SpringPressable
            onPress={() => router.replace('/destination')}
            accessibilityRole="button"
            style={[styles.ctaBtn, { backgroundColor: theme.color.ctaBg, width: '100%' }]}
          >
            <Text
              style={[styles.ctaText, { color: theme.color.ctaText, fontFamily: theme.font.bold }]}
            >
              Choose destination
            </Text>
          </SpringPressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.color.surface }]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Top Map Stage */}
        <View style={[styles.mapStage, { height: mapExpanded ? 440 : 310 }]}>
          <OpenStreetMap
            height={mapExpanded ? 440 : 310}
            pickup={pickupPoint}
            dropoff={dropoffPoint}
            privacyDropRadius={privacyDropEnabled}
            attributionBottomOffset={28}
            routeCoordinates={route?.coordinates}
            label={`Route from ${pickupLabel} to ${destination}`}
          />

          {/* Floating Glass Top Bar */}
          <View pointerEvents="box-none" style={styles.topOverlay}>
            <SpringPressable
              onPress={() => router.back()}
              haptic="light"
              accessibilityRole="button"
              accessibilityLabel="Go back"
              style={[
                styles.backCircle,
                {
                  backgroundColor: theme.color.glassBg,
                  borderColor: theme.color.glassBorder,
                  borderTopColor: theme.color.glassSpecular
                },
                webGlassStyle
              ]}
            >
              <ArrowLeft size={19} color={theme.color.ink} />
            </SpringPressable>

            <SpringPressable
              onPress={() => router.push('/destination')}
              haptic="light"
              accessibilityRole="button"
              accessibilityLabel="Edit destination"
              style={[
                styles.routeCapsule,
                {
                  backgroundColor: theme.color.glassBg,
                  borderColor: theme.color.glassBorder,
                  borderTopColor: theme.color.glassSpecular
                },
                webGlassStyle
              ]}
            >
              <Text
                numberOfLines={1}
                style={[styles.routeText, { color: theme.color.ink, fontFamily: theme.font.semibold }]}
              >
                {pickupLabel} <Text style={{ color: theme.color.muted }}>→</Text> {destination}
              </Text>
            </SpringPressable>

            <SosShieldButton compact />
          </View>

          {/* Expand / Collapse 3D Map + Compact Distance & ETA Pill */}
          <View pointerEvents="box-none" style={styles.mapBottomBadges}>
            <SpringPressable
              haptic="selection"
              onPress={() => setMapExpanded((prev) => !prev)}
              accessibilityRole="button"
              accessibilityLabel={mapExpanded ? 'Collapse map' : 'Expand 3D map'}
              style={[
                styles.expandBtn,
                {
                  backgroundColor: theme.color.glassBg,
                  borderColor: theme.color.glassBorder
                },
                webGlassStyle
              ]}
            >
              {mapExpanded ? (
                <Minimize2 size={13} color={theme.color.ink} />
              ) : (
                <Maximize2 size={13} color={theme.color.ink} />
              )}
              <Text
                style={[
                  styles.etaBadgeText,
                  { color: theme.color.ink, fontFamily: theme.font.semibold }
                ]}
              >
                {mapExpanded ? 'Compact' : '3D Route'}
              </Text>
            </SpringPressable>

            <View
              pointerEvents="none"
              style={[
                styles.etaBadgeInline,
                {
                  backgroundColor: theme.color.glassBg,
                  borderColor: theme.color.glassBorder
                },
                webGlassStyle
              ]}
            >
              <Text
                style={[
                  styles.etaBadgeText,
                  { color: theme.color.ink, fontFamily: theme.font.semibold }
                ]}
              >
                {loadingRoute ? 'Calculating route...' : `${distanceText} • ${etaText}`}
              </Text>
            </View>
          </View>
        </View>

        {/* Bottom Glass Sheet */}
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.color.surface,
              borderTopColor: theme.color.glassSpecular
            }
          ]}
        >
          <View style={[styles.handle, { backgroundColor: theme.color.borderDark }]} />

          <View style={styles.sheetHeader}>
            <Text
              accessibilityRole="header"
              numberOfLines={1}
              style={[styles.sheetTitle, { color: theme.color.ink, fontFamily: theme.font.bold }]}
            >
              Choose a ride
            </Text>
            <Text
              numberOfLines={1}
              style={[styles.sheetMeta, { color: theme.color.muted, fontFamily: theme.font.semibold }]}
            >
              Hyderabad • {distanceText}
            </Text>
          </View>

          <ScrollView
            style={styles.optionsScroll}
            contentContainerStyle={styles.optionsContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {rideOptions.map((option) => {
              const active = selected === option.id;
              const price = Math.round(quotes[option.id].amount);

              const subtitle =
                option.id === 'peer'
                  ? `${option.eta} min · Verified Hatchback · Co-commuter`
                  : option.id === 'calm'
                    ? `${option.eta} min · Toyota Fortuner · ${dropoffClock} drop-off`
                    : `${option.eta} min · Mercedes-Benz · ${dropoffClock} drop-off`;

              return (
                <SpringPressable
                  key={option.id}
                  onPress={() => {
                    hapticSelection();
                    setSelected(option.id);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={[
                    styles.optionCard,
                    {
                      backgroundColor: active
                        ? theme.color.surfaceElevated
                        : theme.color.surfaceRaised,
                      borderColor: active ? theme.color.indigo : theme.color.border
                    }
                  ]}
                >
                  <VehicleShowcase variant="thumbnail" optionId={option.id} active={active} />

                  <View style={styles.optionCopy}>
                    <View style={styles.optionTitleRow}>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.optionTitle,
                          { color: theme.color.ink, fontFamily: theme.font.bold }
                        ]}
                      >
                        {option.title}
                      </Text>

                      <View
                        style={[
                          styles.badgePill,
                          {
                            backgroundColor:
                              option.id === 'calm'
                                ? theme.color.primarySoft
                                : theme.color.surfaceElevated
                          }
                        ]}
                      >
                        {option.id === 'calm' ? (
                          <CheckCircle2 size={11} color={theme.color.indigo} />
                        ) : null}
                        <Text
                          style={[
                            styles.badgeText,
                            {
                              color:
                                option.id === 'calm'
                                  ? theme.color.indigo
                                  : theme.color.textSecondary,
                              fontFamily: theme.font.semibold
                            }
                          ]}
                        >
                          {option.badge}
                        </Text>
                      </View>
                    </View>

                    <Text
                      numberOfLines={1}
                      style={[
                        styles.optionSub,
                        { color: theme.color.muted, fontFamily: theme.font.regular }
                      ]}
                    >
                      {subtitle}
                    </Text>
                  </View>

                  <Text
                    style={[
                      styles.optionPrice,
                      { color: theme.color.ink, fontFamily: theme.font.bold }
                    ]}
                  >
                    ₹{price}
                  </Text>
                </SpringPressable>
              );
            })}

            <SpringPressable
              haptic="light"
              onPress={() => router.navigate('/ride-share')}
              accessibilityRole="button"
              style={[
                styles.poolRedirectPill,
                {
                  backgroundColor: theme.color.surfaceRaised,
                  borderColor: theme.color.border
                }
              ]}
            >
              <Users size={13} color={theme.color.textSecondary} />
              <Text
                numberOfLines={1}
                style={[styles.poolRedirectText, { color: theme.color.textSecondary, fontFamily: theme.font.semibold }]}
              >
                Looking for daily recurring office carpools? Open Pool tab →
              </Text>
            </SpringPressable>

            {errorMsg ? (
              <View
                accessibilityRole="alert"
                style={[
                  styles.errorBanner,
                  {
                    backgroundColor: theme.color.sosSoft,
                    borderColor: theme.color.sosBorder
                  }
                ]}
              >
                <AlertCircle size={15} color={theme.color.sos} />
                <Text
                  style={[
                    styles.errorText,
                    { color: theme.color.sos, fontFamily: theme.font.semibold }
                  ]}
                >
                  {errorMsg}
                </Text>
              </View>
            ) : null}
          </ScrollView>

          {/* Sticky Footer Dock */}
          <View
            style={[
              styles.footerDock,
              {
                backgroundColor: theme.color.surface,
                borderTopColor: theme.color.borderSubtle
              }
            ]}
          >
            {showNoteInput ? (
              <TextInput
                value={note}
                onChangeText={setNote}
                maxLength={140}
                placeholder="Add pickup gate or landmark (e.g. Gate 2)"
                placeholderTextColor={theme.color.muted}
                autoFocus
                style={[
                  styles.noteInput,
                  {
                    backgroundColor: theme.color.surfaceRaised,
                    borderColor: theme.color.border,
                    color: theme.color.ink,
                    fontFamily: theme.font.regular
                  },
                  WEB_INPUT_RESET
                ]}
              />
            ) : null}

            <View style={styles.guardianChipsRow}>
              <SpringPressable
                haptic="selection"
                onPress={() => setSafeStepWait((prev) => !prev)}
                accessibilityRole="button"
                accessibilityState={{ selected: safeStepWait }}
                style={[
                  styles.guardianChip,
                  {
                    backgroundColor: safeStepWait
                      ? theme.color.terracottaSoft
                      : theme.color.surfaceRaised,
                    borderColor: safeStepWait
                      ? theme.color.borderAccent
                      : theme.color.border
                  }
                ]}
              >
                <Lightbulb
                  size={13}
                  color={safeStepWait ? theme.color.terracotta : theme.color.textSecondary}
                />
                <Text
                  style={[
                    styles.guardianChipText,
                    {
                      color: safeStepWait ? theme.color.ink : theme.color.textSecondary,
                      fontFamily: theme.font.semibold
                    }
                  ]}
                >
                  Safe-Step 90s (+₹{SAFE_STEP_GUARDIAN_BONUS_INR})
                </Text>
              </SpringPressable>

              <SpringPressable
                haptic="selection"
                onPress={() =>
                  setVibePreset((prev) =>
                    prev === 'quiet' ? 'cool' : prev === 'cool' ? 'calm' : 'quiet'
                  )
                }
                accessibilityRole="button"
                style={[
                  styles.guardianChip,
                  {
                    backgroundColor: theme.color.surfaceRaised,
                    borderColor: theme.color.border
                  }
                ]}
              >
                <Headphones size={13} color={theme.color.ink} />
                <Text
                  style={[
                    styles.guardianChipText,
                    { color: theme.color.ink, fontFamily: theme.font.semibold }
                  ]}
                >
                  {vibePreset === 'quiet'
                    ? 'No Small Talk'
                    : vibePreset === 'cool'
                      ? 'AC High'
                      : 'Calm Cabin'}
                </Text>
              </SpringPressable>

              <SpringPressable
                haptic="selection"
                onPress={() => setShowNoteInput((prev) => !prev)}
                accessibilityRole="button"
                accessibilityState={{ expanded: showNoteInput }}
                style={[
                  styles.guardianChip,
                  {
                    backgroundColor:
                      showNoteInput || note.trim().length > 0
                        ? theme.color.surfaceElevated
                        : theme.color.surfaceRaised,
                    borderColor:
                      showNoteInput || note.trim().length > 0
                        ? theme.color.champagne
                        : theme.color.border
                  }
                ]}
              >
                <MessageSquarePlus
                  size={13}
                  color={
                    showNoteInput || note.trim().length > 0
                      ? theme.color.champagne
                      : theme.color.textSecondary
                  }
                />
                <Text
                  style={[
                    styles.guardianChipText,
                    {
                      color:
                        showNoteInput || note.trim().length > 0
                          ? theme.color.ink
                          : theme.color.textSecondary,
                      fontFamily: theme.font.semibold
                    }
                  ]}
                >
                  {note.trim().length > 0 ? 'Note' : '+ Note'}
                </Text>
              </SpringPressable>
            </View>

            <SpringPressable
              onPress={() => {
                hapticLight();
                void handlePrimaryAction();
              }}
              disabled={busy}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.ctaBtn,
                { backgroundColor: theme.color.ctaBg },
                (pressed || busy) && styles.pressed
              ]}
            >
              <Text
                numberOfLines={1}
                style={[
                  styles.ctaText,
                  { color: theme.color.ctaText, fontFamily: theme.font.bold }
                ]}
              >
                {busy ? 'Confirming ride...' : `Confirm ${selectedOption.title} • ₹${selectedFare}`}
              </Text>
              <ArrowRight size={17} color={theme.color.ctaText} />
            </SpringPressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    width: '100%',
    maxWidth: '100%',
    overflow: 'hidden'
  },
  flex: {
    flex: 1,
    width: '100%',
    maxWidth: '100%',
    minWidth: 0
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    gap: 12
  },
  emptyTitle: {
    fontSize: 22,
    letterSpacing: -0.4,
    marginTop: 4
  },
  emptySub: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: 8
  },
  mapStage: {
    height: 310,
    width: '100%',
    overflow: 'hidden',
    position: 'relative'
  },
  topOverlay: {
    position: 'absolute',
    top: 14,
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minWidth: 0
  },
  backCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0
  },
  routeCapsule: {
    flex: 1,
    minWidth: 0,
    flexShrink: 1,
    height: 42,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    justifyContent: 'center'
  },
  routeText: {
    fontSize: 13,
    letterSpacing: -0.1
  },
  mapBottomBadges: {
    position: 'absolute',
    bottom: 58,
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8
  },
  expandBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 6
  },
  etaBadgeInline: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6
  },
  etaBadge: {
    position: 'absolute',
    top: 66,
    right: 16,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 5
  },
  etaBadgeText: {
    fontSize: 11,
    fontVariant: ['tabular-nums']
  },
  sheet: {
    flex: 1,
    width: '100%',
    maxWidth: '100%',
    overflow: 'hidden',
    marginTop: -22,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    paddingTop: 10
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 10
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 16,
    marginBottom: 12
  },
  sheetTitle: {
    fontSize: 20,
    letterSpacing: -0.4,
    flexShrink: 1
  },
  sheetMeta: {
    fontSize: 12,
    flexShrink: 0,
    fontVariant: ['tabular-nums']
  },
  optionsScroll: {
    flex: 1
  },
  optionsContent: {
    paddingHorizontal: 14,
    paddingBottom: 16,
    gap: 10
  },
  optionCard: {
    width: '100%',
    minWidth: 0,
    borderRadius: 20,
    borderWidth: 1.5,
    padding: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12
  },
  optionCopy: {
    flex: 1,
    minWidth: 0,
    gap: 4
  },
  optionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexWrap: 'wrap'
  },
  optionTitle: {
    fontSize: 15,
    letterSpacing: -0.2
  },
  badgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999
  },
  badgeText: {
    fontSize: 10
  },
  optionSub: {
    fontSize: 12,
    fontVariant: ['tabular-nums']
  },
  optionPrice: {
    fontSize: 16,
    flexShrink: 0,
    fontVariant: ['tabular-nums']
  },
  errorBanner: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  errorText: {
    flex: 1,
    fontSize: 12
  },
  footerDock: {
    width: '100%',
    maxWidth: '100%',
    borderTopWidth: 1,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 22,
    gap: 10
  },
  noteInput: {
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 13
  },
  footerMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    minWidth: 0
  },
  noteToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
    minWidth: 0
  },
  verifiedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
    minWidth: 0
  },
  footerMetaText: {
    fontSize: 12,
    flexShrink: 1
  },
  greenDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    flexShrink: 0
  },
  ctaBtn: {
    width: '100%',
    height: 54,
    borderRadius: 999,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8
  },
  ctaText: {
    fontSize: 15,
    letterSpacing: -0.1,
    flexShrink: 1,
    fontVariant: ['tabular-nums']
  },
  pressed: {
    opacity: 0.88
  },
  guardianChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8
  },
  guardianChip: {
    height: 32,
    paddingHorizontal: 11,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  guardianChipText: {
    fontSize: 12
  },
  poolRedirectPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10
  },
  poolRedirectText: {
    fontSize: 11.5,
    flexShrink: 1
  }
});