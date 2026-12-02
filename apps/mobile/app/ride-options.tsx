import { useCallback, useEffect, useMemo, useState } from 'react';
import { SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  AlertCircle,
  ArrowRight,
  CarFront,
  Info,
  Leaf,
  Star,
  Sparkles,
  Users,
  Zap
} from 'lucide-react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { theme } from '../src/theme';
import { ScreenHeader } from '../src/components/ScreenHeader';
import { SpringPressable } from '../src/components/SpringPressable';
import { OpenStreetMap } from '../src/components/OpenStreetMap';
import { createRide } from '../src/firebase/rides';
import { useIdentity } from '../src/firebase/useIdentity';
import { parseRidePoint, sortRideOptions } from '../src/domain/rideOptions';
import { formatFareBreakdown, quoteFareForRoute } from '../src/domain/fare';
import {
  fetchOsrmRoute,
  formatDistanceKm,
  formatEtaMinutes,
  type OsrmRouteResult
} from '../src/domain/osrm';

export const rideOptions = [
  {
    id: 'calm',
    title: 'HerWay Calm',
    detail: 'Standard ride preview · demo flow',
    eta: 4,
    Icon: Leaf
  },
  {
    id: 'comfort',
    title: 'HerWay Comfort',
    detail: 'More room · demo flow',
    eta: 6,
    Icon: Star
  },
  {
    id: 'quick',
    title: 'Quick ride',
    detail: 'Quick option preview · demo flow',
    eta: 8,
    Icon: Zap
  }
] as const;

type TierId = (typeof rideOptions)[number]['id'];

const DEFAULT_PICKUP = { lat: 17.4435, lng: 78.3772 };

function parseTier(raw: string | undefined): TierId {
  if (raw === 'comfort' || raw === 'quick') return raw;
  return 'calm';
}

export default function RideOptionsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    destination?: string;
    lat?: string;
    lon?: string;
    pickupLat?: string;
    pickupLon?: string;
    pickupMode?: string;
    tier?: string;
  }>();

  const [selected, setSelected] = useState<TierId>(() => parseTier(params.tier));
  const [sort, setSort] = useState<'recommended' | 'price'>('recommended');
  const [seats, setSeats] = useState(1);
  const [note, setNote] = useState('');
  const [route, setRoute] = useState<OsrmRouteResult | null>(null);
  const [loadingRoute, setLoadingRoute] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const identity = useIdentity();

  useEffect(() => {
    if (params.tier) {
      setSelected(parseTier(params.tier));
    }
  }, [params.tier]);

  const destination = typeof params.destination === 'string' ? params.destination.trim() : '';
  const currentPickupPoint = useMemo(
    () => parseRidePoint(params.pickupLat, params.pickupLon),
    [params.pickupLat, params.pickupLon]
  );
  const hasCurrentPickup = params.pickupMode === 'current' && currentPickupPoint !== null;
  const pickupPoint =
    params.pickupMode === 'current' && currentPickupPoint ? currentPickupPoint : DEFAULT_PICKUP;

  const dropoffPoint = useMemo(() => {
    return parseRidePoint(params.lat, params.lon);
  }, [params.lat, params.lon]);
  const pickupLabel = hasCurrentPickup ? 'Current location' : 'HITEC City Gate 2';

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

  const quotes = useMemo(
    () =>
      Object.fromEntries(
        rideOptions.map((option) => [
          option.id,
          quoteFareForRoute(option.id, route, pickupPoint, dropoffPoint ?? pickupPoint)
        ])
      ) as Record<TierId, ReturnType<typeof quoteFareForRoute>>,
    [dropoffPoint, pickupPoint, route]
  );

  const sortedOptions = sortRideOptions(
    rideOptions.map((option) => ({ ...option, price: quotes[option.id].amount })),
    sort
  );

  const selectedOption = rideOptions.find((o) => o.id === selected) ?? rideOptions[0];
  const selectedFare = quotes[selected].amount;

  const onRequestRide = useCallback(async () => {
    if (busy) return;
    setErrorMsg('');
    if (!identity.ready) {
      router.push('/auth');
      return;
    }
    if (destination.length < 3) {
      setErrorMsg('Go back and pick a destination to request your ride.');
      return;
    }
    if (!dropoffPoint) {
      setErrorMsg('Choose a destination from the search results or Hyderabad corridors.');
      return;
    }
    setBusy(true);
    try {
      const rideId = await createRide(
        { uid: identity.uid, displayName: identity.displayName },
        {
          riderName: identity.displayName,
          pickup: pickupLabel,
          dropoff: destination,
          pickupPoint,
          dropoffPoint,
          rideCategory: selected === 'comfort' ? 'premium' : 'standard',
          seats,
          womenOnly: true,
          note: note.trim() ? note.trim() : undefined,
          fareQuote: quotes[selected]
        }
      );
      router.replace({ pathname: '/trip-live', params: { rideId } });
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Could not request ride. Try again.');
    } finally {
      setBusy(false);
    }
  }, [
    busy,
    destination,
    dropoffPoint,
    identity,
    note,
    pickupLabel,
    pickupPoint,
    quotes,
    router,
    seats,
    selected
  ]);

  if (!dropoffPoint) {
    return (
      <SafeAreaView style={styles.screen}>
        <View style={[styles.content, styles.destinationGuard]}>
          <ScreenHeader badge="DESTINATION REQUIRED" />
          <Text accessibilityRole="header" style={styles.title}>
            Choose a precise destination
          </Text>
          <Text style={styles.guardText}>
            Select a search result or Hyderabad corridor first. We won’t show a route estimate or
            create a request without a confirmed map location.
          </Text>
          <SpringPressable
            onPress={() => router.replace('/destination')}
            accessibilityRole="button"
            style={styles.primaryCta}
          >
            <Text style={styles.primaryCtaText}>Choose destination</Text>
          </SpringPressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader badge="DEMO • NO LIVE DISPATCH" tone="brand" />

        <View style={styles.heroHeader}>
          <Text accessibilityRole="header" style={styles.title}>
            Ride options
          </Text>
          <View style={styles.verifiedStrip}>
            <Info size={14} color={theme.color.primary} />
            <Text style={styles.verifiedStripText}>
              Women-focused ride preview · no captain assigned automatically
            </Text>
          </View>
                  </View>

        <View style={styles.tripCard}>
          <View style={styles.tripHeaderRow}>
            <Text style={styles.cardEyebrow}>ROUTE + FARE ESTIMATE</Text>
            {loadingRoute ? (
              <View style={styles.routeSkeleton} />
            ) : route ? (
              <Text style={styles.routeSummary}>
                {formatDistanceKm(route.distanceKm)} • ~{formatEtaMinutes(route.durationMin)}
              </Text>
            ) : (
              <Text style={styles.routeSummaryMuted}>Estimated distance</Text>
            )}
          </View>

          <View style={styles.routeBlock}>
            <View style={styles.railCol}>
              <View style={styles.pickupDot} />
              <View style={styles.railLine} />
              <View style={styles.dropoffDot} />
            </View>
            <View style={styles.routeLabelsCol}>
              <View>
                <Text style={styles.microLabel}>PICKUP</Text>
                <Text numberOfLines={1} style={styles.routeValue}>
                  {pickupLabel}
                </Text>
              </View>
              <View>
                <Text style={styles.microLabel}>DROP-OFF</Text>
                <Text numberOfLines={2} style={styles.routeValue}>
                  {destination || 'Destination selected'}
                </Text>
              </View>
            </View>
          </View>

          <View style={styles.mapWrap}>
            <OpenStreetMap
              height={168}
              latitude={dropoffPoint.lat}
              longitude={dropoffPoint.lng}
              pickup={pickupPoint}
              dropoff={dropoffPoint}
              routeCoordinates={route?.coordinates}
              label="OpenStreetMap route preview"
            />
          </View>
        </View>

        <View style={styles.sortRow}>
          {(['recommended', 'price'] as const).map((value) => {
            const active = sort === value;
            return (
              <SpringPressable
                key={value}
                onPress={() => setSort(value)}
                accessibilityRole="button"
                accessibilityLabel={`Sort by ${value}`}
                style={[styles.sortChip, active && styles.sortChipActive]}
              >
                <Text style={[styles.sortChipText, active && styles.sortChipTextActive]}>
                  {value}
                </Text>
              </SpringPressable>
            );
          })}
        </View>

        <View style={styles.optionsList}>
          {sortedOptions.map((option) => {
            const active = selected === option.id;
            const Icon = option.Icon;
            return (
              <SpringPressable
                key={option.id}
                onPress={() => setSelected(option.id)}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                style={({ pressed }) => [
                  styles.optionCard,
                  active && styles.optionCardActive,
                  pressed && styles.pressed
                ]}
              >
                <View style={[styles.optionIconWrap, active && styles.optionIconWrapActive]}>
                  <Icon
                    size={20}
                    color={active ? theme.color.primary : theme.color.blushMuted}
                  />
                </View>
                <View style={styles.optionCopy}>
                  <Text style={styles.optionTitle}>{option.title}</Text>
                  <View style={styles.optionDetailRow}>
                    <Sparkles size={12} color={theme.color.muted} />
                    <Text style={styles.optionDetail}>{option.detail}</Text>
                  </View>
                </View>
                <View style={styles.optionPriceWrap}>
                  <Text style={[styles.optionPrice, active && styles.optionPriceActive]}>
                    ₹{option.price}
                  </Text>
                  <Text style={styles.optionFareFormula} numberOfLines={2}>
                    {formatFareBreakdown(quotes[option.id])}
                  </Text>
                </View>
              </SpringPressable>
            );
          })}
        </View>

        <View style={styles.extrasCard}>
          <View style={styles.seatsHeader}>
            <Users size={15} color={theme.color.primary} />
            <Text style={styles.seatsTitle}>Seats needed</Text>
          </View>
          <View style={styles.seatsRow}>
            {[1, 2, 3, 4].map((count) => {
              const active = seats === count;
              return (
                <SpringPressable
                  key={count}
                  onPress={() => setSeats(count)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={[styles.seatChip, active && styles.seatChipActive]}
                >
                  <Text style={[styles.seatText, active && styles.seatTextActive]}>{count}</Text>
                </SpringPressable>
              );
            })}
          </View>
          <TextInput
            value={note}
            onChangeText={setNote}
            maxLength={200}
            placeholder="Pickup gate or note for captain (optional)"
            placeholderTextColor={theme.color.muted}
            accessibilityLabel="Note for captain"
            style={styles.noteInput}
          />
        </View>

        {errorMsg ? (
          <View accessibilityRole="alert" style={styles.errorBanner}>
            <AlertCircle size={16} color={theme.color.sos} />
            <Text style={styles.errorText}>{errorMsg}</Text>
          </View>
        ) : null}
      </ScrollView>

      {/* Focused demo action bar */}
      <View style={styles.stickyFooter}>
        <SpringPressable
          onPress={() => void onRequestRide()}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={
            busy
              ? 'Requesting ride'
              : `Create ${selectedOption.title} demo request, estimated ₹${selectedFare}`
          }
          style={({ pressed }) => [styles.primaryCta, (pressed || busy) && styles.pressed]}
        >
          <CarFront size={18} color={theme.color.textOnAccent} />
          <Text style={styles.primaryCtaText}>
            {busy
              ? 'Requesting ride...'
              : `Create demo request • ₹${selectedFare}`}
          </Text>
          <ArrowRight size={17} color={theme.color.textOnAccent} />
        </SpringPressable>
      </View>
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
    width: '100%',
    paddingHorizontal: theme.layout.screenPadding,
    paddingTop: theme.spacing.lg,
    paddingBottom: 104
  },
  destinationGuard: {
    flex: 1,
    justifyContent: 'center',
    gap: theme.spacing.lg
  },
  guardText: {
    color: theme.color.textSecondary,
    fontSize: 14,
    lineHeight: 21,
    fontFamily: theme.font.regular
  },
  heroHeader: {
    marginTop: theme.spacing.lg,
    gap: theme.spacing.sm
  },
  title: {
    color: theme.color.white,
    fontSize: 28,
    lineHeight: 34,
    fontFamily: theme.font.serif,
    fontWeight: '700'
  },
  verifiedStrip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.primarySoft,
    borderWidth: 1,
    borderColor: theme.color.primaryBorder,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 7,
    maxWidth: '100%'
  },
  verifiedStripText: {
    color: theme.color.primary,
    fontSize: 11,
    fontFamily: theme.font.bold
  },
    tripCard: {
    marginTop: theme.spacing.lg,
    borderRadius: theme.radius.xl,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border,
    padding: theme.spacing.lg
  },
  tripHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.sm
  },
  cardEyebrow: {
    color: theme.color.muted,
    fontSize: 10,
    fontFamily: theme.font.bold,
    letterSpacing: 0.8
  },
  routeSkeleton: {
    width: 92,
    height: 14,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.surfaceElevated
  },
  routeSummary: {
    color: theme.color.primary,
    fontSize: 12,
    fontFamily: theme.font.bold,
    fontVariant: ['tabular-nums']
  },
  routeSummaryMuted: {
    color: theme.color.muted,
    fontSize: 11,
    fontFamily: theme.font.semibold
  },
  routeBlock: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: theme.spacing.md
  },
  railCol: {
    alignItems: 'center',
    width: 14,
    paddingTop: 4
  },
  pickupDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: theme.color.safe
  },
  railLine: {
    width: 2,
    height: 30,
    backgroundColor: theme.color.border,
    marginVertical: 4
  },
  dropoffDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: theme.color.primary
  },
  routeLabelsCol: {
    flex: 1,
    marginLeft: theme.spacing.md,
    gap: theme.spacing.md
  },
  microLabel: {
    color: theme.color.muted,
    fontSize: 10,
    fontFamily: theme.font.bold,
    letterSpacing: 0.6
  },
  routeValue: {
    color: theme.color.white,
    fontSize: 14,
    fontFamily: theme.font.bold,
    marginTop: 2
  },
  mapWrap: {
    marginTop: theme.spacing.md,
    borderRadius: theme.radius.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: theme.color.border
  },
  sortRow: {
    marginTop: theme.spacing.lg,
    flexDirection: 'row',
    gap: theme.spacing.sm
  },
  sortChip: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: theme.radius.pill,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center'
  },
  sortChipActive: {
    borderColor: theme.color.primary,
    backgroundColor: theme.color.primarySoft
  },
  sortChipText: {
    color: theme.color.textSecondary,
    fontSize: 12,
    fontFamily: theme.font.semibold,
    textTransform: 'capitalize'
  },
  sortChipTextActive: {
    color: theme.color.primary,
    fontFamily: theme.font.bold
  },
  optionsList: {
    marginTop: theme.spacing.md,
    gap: theme.layout.cardGap
  },
  optionCard: {
    minHeight: 84,
    borderRadius: theme.radius.xl,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surfaceRaised,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.md
  },
  optionCardActive: {
    borderColor: theme.color.primary,
    backgroundColor: theme.color.primarySoft
  },
  optionIconWrap: {
    width: 44,
    height: 44,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.color.border,
    alignItems: 'center',
    justifyContent: 'center'
  },
  optionIconWrapActive: {
    borderColor: theme.color.primaryBorder
  },
  optionCopy: {
    flex: 1,
    marginLeft: theme.spacing.md
  },
  optionTitle: {
    color: theme.color.white,
    fontSize: 15,
    fontFamily: theme.font.bold
  },
  optionDetailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 4
  },
  optionDetail: {
    color: theme.color.muted,
    fontSize: 12,
    fontFamily: theme.font.regular
  },
  optionPriceWrap: {
    maxWidth: 150,
    marginLeft: theme.spacing.sm,
    alignItems: 'flex-end'
  },
  optionPrice: {
    color: theme.color.blush,
    fontSize: 17,
    fontFamily: theme.font.bold,
    fontVariant: ['tabular-nums']
  },
  optionPriceActive: {
    color: theme.color.primary
  },
  optionFareFormula: {
    color: theme.color.muted,
    fontSize: 10,
    lineHeight: 14,
    fontFamily: theme.font.regular,
    textAlign: 'right',
    marginTop: 2
  },
  extrasCard: {
    marginTop: theme.spacing.md,
    borderRadius: theme.radius.xl,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surfaceRaised,
    padding: theme.spacing.md
  },
  seatsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm
  },
  seatsTitle: {
    color: theme.color.white,
    fontSize: 13,
    fontFamily: theme.font.bold
  },
  seatsRow: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
    marginTop: theme.spacing.md
  },
  seatChip: {
    flex: 1,
    height: 42,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center'
  },
  seatChipActive: {
    borderColor: theme.color.primary,
    backgroundColor: theme.color.primarySoft
  },
  seatText: {
    color: theme.color.textSecondary,
    fontSize: 14,
    fontFamily: theme.font.bold
  },
  seatTextActive: {
    color: theme.color.primary
  },
  noteInput: {
    marginTop: theme.spacing.md,
    minHeight: theme.touchTarget,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surfaceElevated,
    color: theme.color.white,
    paddingHorizontal: theme.spacing.md,
    fontSize: 13,
    fontFamily: theme.font.regular
  },
  errorBanner: {
    marginTop: theme.spacing.md,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.sosSoft,
    borderWidth: 1,
    borderColor: theme.color.sosBorder,
    padding: theme.spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm
  },
  errorText: {
    flex: 1,
    color: theme.color.sos,
    fontSize: 12,
    fontFamily: theme.font.semibold
  },
  stickyFooter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: theme.color.surfaceOverlay,
    borderTopWidth: 1,
    borderTopColor: theme.color.border,
    paddingHorizontal: theme.layout.screenPadding,
    paddingTop: theme.spacing.md,
    paddingBottom: theme.spacing.lg
  },
  primaryCta: {
    minHeight: 52,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.primary,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: theme.spacing.sm
  },
  primaryCtaText: {
    color: theme.color.textOnAccent,
    fontSize: 15,
    fontFamily: theme.font.bold,
    fontVariant: ['tabular-nums']
  },
  pressed: {
    opacity: 0.86
  }
});
