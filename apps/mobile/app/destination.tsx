import { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View, type TextStyle } from 'react-native';
import {
  ArrowRight,
  Briefcase,
  Building2,
  Home,
  LocateFixed,
  MapPin,
  Search,
  Star
} from 'lucide-react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  GeoPointSchema,
  OpenStreetMapPlaceSchema,
  type OpenStreetMapPlace
} from '@herway/shared';
import { useTheme } from '../src/context/ThemeContext';
import type { AppTheme } from '../src/theme';
import { ScreenHeader } from '../src/components/ScreenHeader';
import { SpringPressable } from '../src/components/SpringPressable';
import { OpenStreetMap } from '../src/components/OpenStreetMap';
import { hapticLight } from '../src/lib/haptics';

type GeolocationLike = {
  getCurrentPosition: (
    success: (pos: { coords: { latitude: number; longitude: number } }) => void,
    error?: () => void,
    options?: { enableHighAccuracy?: boolean; timeout?: number }
  ) => void;
};

const WEB_INPUT_RESET: TextStyle | undefined =
  Platform.OS === 'web'
    ? ({ outlineStyle: 'none', outlineWidth: 0 } as unknown as TextStyle)
    : undefined;

const SUGGESTED_PLACES = [
  {
    name: 'HITEC City',
    area: 'Mindspace / Cyber Towers, Hyderabad',
    lat: 17.4435,
    lon: 78.3772,
    Icon: Briefcase
  },
  {
    name: 'Gachibowli',
    area: 'DLF / Financial District, Hyderabad',
    lat: 17.4401,
    lon: 78.3489,
    Icon: Building2
  },
  {
    name: 'Madhapur',
    area: 'Ayyappa Society / Image Hospital',
    lat: 17.4486,
    lon: 78.3908,
    Icon: Home
  },
  {
    name: 'Jubilee Hills',
    area: 'Road No. 36 / Check Post, Hyderabad',
    lat: 17.4326,
    lon: 78.4071,
    Icon: MapPin
  },
  {
    name: 'RGIA Airport (Shamshabad)',
    area: 'Rajiv Gandhi International Airport',
    lat: 17.2403,
    lon: 78.4294,
    Icon: Star
  }
] as const;

function findSuggestedPlace(query: string) {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return null;
  return (
    SUGGESTED_PLACES.find((place) => place.name.toLowerCase() === normalized) ?? null
  );
}

export default function DestinationScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const params = useLocalSearchParams<{
    dropoff?: string;
    destination?: string;
    tier?: string;
    pickupLabel?: string;
    pickupLat?: string;
    pickupLon?: string;
    pickupMode?: string;
    safeStep?: string;
    privacyDrop?: string;
    vibe?: string;
    notifyFamily?: string;
    note?: string;
  }>();

  const incomingQuery = (params.dropoff ?? params.destination ?? '').trim();
  const incomingMatch = findSuggestedPlace(incomingQuery);
  const incomingTier =
    params.tier === 'comfort' || params.tier === 'quick' ? params.tier : 'calm';
  const incomingPickupLabel =
    typeof params.pickupLabel === 'string' && params.pickupLabel.trim().length > 0
      ? params.pickupLabel.trim()
      : 'Mindspace Gate 4';
  const incomingPickupLat = Number(params.pickupLat);
  const incomingPickupLon = Number(params.pickupLon);
  const hasIncomingPickup =
    Number.isFinite(incomingPickupLat) && Number.isFinite(incomingPickupLon);

  const [destination, setDestination] = useState(incomingMatch?.name ?? incomingQuery);
  const [selectedPlace, setSelectedPlace] = useState<{ lat: number; lon: number } | null>(
    incomingMatch ? { lat: incomingMatch.lat, lon: incomingMatch.lon } : null
  );
  const skipNextSearchRef = useRef(Boolean(incomingMatch));
  const locationRequestRef = useRef(0);

  const [searchResults, setSearchResults] = useState<OpenStreetMapPlace[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [useCurrentLocation, setUseCurrentLocation] = useState(false);
  const [requestingLocation, setRequestingLocation] = useState(false);
  const [currentLocation, setCurrentLocation] = useState<{ lat: number; lon: number } | null>(null);
  const [locationError, setLocationError] = useState('');
  const [lastSearch, setLastSearch] = useState('');

  useEffect(() => {
    const query = destination.trim();
    if (skipNextSearchRef.current) {
      skipNextSearchRef.current = false;
      setSearching(false);
      setSearchError('');
      return;
    }
    if (query.length < 3) {
      setSearchResults([]);
      setSearching(false);
      setSearchError('');
      return;
    }

    const controller = new AbortController();
    setSearching(true);
    setSearchError('');
    const timeout = setTimeout(async () => {
      try {
        const response = await fetch(
          `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&countrycodes=in&viewbox=78.15,17.60,78.65,17.20&limit=6&q=${encodeURIComponent(query)}`,
          { headers: { accept: 'application/json' }, signal: controller.signal }
        );
        if (!response.ok) throw new Error('address_search_failed');
        const payload: unknown = await response.json();
        if (!Array.isArray(payload)) throw new Error('invalid_address_results');
        const valid = payload.flatMap((item) => {
          if (typeof item !== 'object' || item === null) return [];
          const mapped = item as Record<string, unknown>;
          const parsed = OpenStreetMapPlaceSchema.safeParse({
            placeId: mapped.place_id,
            displayName: mapped.display_name,
            lat: mapped.lat,
            lon: mapped.lon,
            type: typeof mapped.type === 'string' ? mapped.type : undefined
          });
          return parsed.success ? [parsed.data] : [];
        });
        if (!controller.signal.aborted) {
          setSearchResults(valid);
          setLastSearch(query);
        }
      } catch (error) {
        if (!controller.signal.aborted && error instanceof Error && error.name !== 'AbortError') {
          setSearchResults([]);
          setSearchError('Address search is unavailable. Try again or choose a Hyderabad corridor.');
        }
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 350);

    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [destination]);

  useEffect(
    () => () => {
      locationRequestRef.current += 1;
    },
    []
  );

  const handleUseCurrentLocation = () => {
    setLocationError('');
    if (useCurrentLocation) {
      locationRequestRef.current += 1;
      setUseCurrentLocation(false);
      return;
    }
    if (requestingLocation) {
      locationRequestRef.current += 1;
      setRequestingLocation(false);
      setLocationError(`Location request cancelled. Your pickup remains ${incomingPickupLabel}.`);
      return;
    }
    const geo = (globalThis as { navigator?: { geolocation?: GeolocationLike } }).navigator
      ?.geolocation;
    if (!geo) {
      setLocationError(`Location is unavailable. Your pickup remains ${incomingPickupLabel}.`);
      return;
    }
    const requestId = ++locationRequestRef.current;
    setRequestingLocation(true);
    try {
      geo.getCurrentPosition(
        (pos) => {
          if (requestId !== locationRequestRef.current) return;
          setRequestingLocation(false);
          const point = GeoPointSchema.safeParse({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude
          });
          if (!point.success) {
            setUseCurrentLocation(false);
            setLocationError(
              `Could not validate your location. Your pickup remains ${incomingPickupLabel}.`
            );
            return;
          }
          setCurrentLocation({
            lat: point.data.lat,
            lon: point.data.lng
          });
          setUseCurrentLocation(true);
        },
        () => {
          if (requestId !== locationRequestRef.current) return;
          setRequestingLocation(false);
          setUseCurrentLocation(false);
          setLocationError(
            `Location permission was not granted. Your pickup remains ${incomingPickupLabel}.`
          );
        },
        { enableHighAccuracy: false, timeout: 6000 }
      );
    } catch {
      setRequestingLocation(false);
      setUseCurrentLocation(false);
      setLocationError(`Could not access location. Your pickup remains ${incomingPickupLabel}.`);
    }
  };

  const canContinue =
    destination.trim().length >= 3 && Boolean(selectedPlace ?? findSuggestedPlace(destination));
  const mapLat = selectedPlace?.lat ?? currentLocation?.lat ?? (hasIncomingPickup ? incomingPickupLat : 17.4435);
  const mapLon = selectedPlace?.lon ?? currentLocation?.lon ?? (hasIncomingPickup ? incomingPickupLon : 78.3772);

  const handleContinue = () => {
    if (!canContinue) return;
    const matched = selectedPlace ?? findSuggestedPlace(destination);
    if (!matched) return;
    hapticLight();
    router.push({
      pathname: '/ride-options',
      params: {
        destination: destination.trim(),
        lat: matched ? String(matched.lat) : '',
        lon: matched ? String(matched.lon) : '',
        pickupLabel: useCurrentLocation ? 'Current location' : incomingPickupLabel,
        pickupLat:
          useCurrentLocation && currentLocation
            ? String(currentLocation.lat)
            : hasIncomingPickup
              ? String(incomingPickupLat)
              : '',
        pickupLon:
          useCurrentLocation && currentLocation
            ? String(currentLocation.lon)
            : hasIncomingPickup
              ? String(incomingPickupLon)
              : '',
        pickupMode: useCurrentLocation ? 'current' : 'hitec',
        tier: incomingTier,
        ...(params.safeStep ? { safeStep: params.safeStep } : {}),
        ...(params.privacyDrop ? { privacyDrop: params.privacyDrop } : {}),
        ...(params.vibe ? { vibe: params.vibe } : {}),
        ...(params.notifyFamily ? { notifyFamily: params.notifyFamily } : {}),
        ...(params.note ? { note: params.note } : {})
      }
    });
  };

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader badge="PICKUP & DROP" tone="brand" />

        <View style={styles.heroHeader}>
          <Text accessibilityRole="header" style={styles.title}>
            Choose destination
          </Text>
          <Text style={styles.subtitle}>
            Search an address or choose a Hyderabad corridor to preview the route and fare.
          </Text>
        </View>

        <View style={styles.mapWrap}>
          <OpenStreetMap
            height={176}
            latitude={mapLat}
            longitude={mapLon}
            label={destination.trim() ? `Map for ${destination}` : 'HITEC City pickup map'}
          />
        </View>

        <SpringPressable
          onPress={handleUseCurrentLocation}
          accessibilityRole="button"
          accessibilityLabel="Use current location as pickup"
          accessibilityState={{ busy: requestingLocation }}
          style={[styles.locationBtn, useCurrentLocation && styles.locationBtnActive]}
        >
          <LocateFixed
            size={17}
            color={useCurrentLocation ? theme.color.safe : theme.color.muted}
          />
          <Text style={[styles.locationBtnText, useCurrentLocation && styles.locationBtnTextActive]}>
            {requestingLocation
              ? 'Checking current location…'
              : useCurrentLocation
              ? currentLocation
                ? 'GPS pickup locked · Current location'
                : 'Using current location as pickup'
              : `Pickup: ${incomingPickupLabel} · Tap for GPS`}
          </Text>
        </SpringPressable>

        {locationError ?         <Text style={styles.warningText}>{locationError}</Text> : null}

        <View style={styles.inputWrap}>
          <Search size={18} color={theme.color.primary} />
          <TextInput
            value={destination}
            onChangeText={(text) => {
              skipNextSearchRef.current = false;
              setSelectedPlace(null);
              setDestination(text);
            }}
            placeholder="Search landmark, IT park, or road in Hyderabad"
            placeholderTextColor={theme.color.muted}
            accessibilityLabel="Destination"
            style={[styles.input, WEB_INPUT_RESET]}
          />
        </View>

        {destination.trim().length >= 3 && (searching || searchResults.length > 0 || searchError) ? (
          <View style={styles.resultsBlock}>
            {searching ? (
              <>
                <View style={styles.skeletonRow} />
                <View style={styles.skeletonRow} />
              </>
            ) : null}

            {!searching &&
              searchResults.map((place) => (
                <SpringPressable
                  key={place.placeId}
                  haptic="selection"
                  onPress={() => {
                    skipNextSearchRef.current = true;
                    setDestination(place.displayName);
                    setSelectedPlace({ lat: Number(place.lat), lon: Number(place.lon) });
                    setSearchResults([]);
                  }}
                  accessibilityRole="button"
                  style={styles.resultRow}
                >
                  <MapPin size={16} color={theme.color.primary} />
                  <Text numberOfLines={2} style={styles.resultText}>
                    {place.displayName}
                  </Text>
                </SpringPressable>
              ))}

            {!searching && searchResults.length === 0 && searchError ? (
              <Text style={styles.warningText}>{searchError}</Text>
            ) : null}
          </View>
        ) : null}

        {lastSearch && searchResults.length > 0 ? (
          <Text style={styles.helperText}>{`Showing results for "${lastSearch}"`}</Text>
        ) : null}
        {destination.trim().length >= 3 &&
        !selectedPlace &&
        !findSuggestedPlace(destination) &&
        !searching &&
        searchResults.length === 0 &&
        !searchError ? (
          <Text style={styles.helperText}>
            Select a search result to confirm its exact map location before continuing.
          </Text>
        ) : null}

        <Text style={styles.sectionTitle}>Hyderabad corridors</Text>

        <View style={styles.placesList}>
          {SUGGESTED_PLACES.map((place) => {
            const isSelected = destination.trim().toLowerCase() === place.name.toLowerCase();
            return (
              <SpringPressable
                key={place.name}
                haptic="selection"
                onPress={() => {
                  skipNextSearchRef.current = true;
                  setDestination(place.name);
                  setSelectedPlace({ lat: place.lat, lon: place.lon });
                  setSearchResults([]);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                style={({ pressed }) => [
                  styles.placeCard,
                  isSelected && styles.placeCardSelected,
                  pressed && styles.pressed
                ]}
              >
                <View style={[styles.placeIconWrap, isSelected && styles.placeIconWrapSelected]}>
                  <place.Icon
                    size={18}
                    color={isSelected ? theme.color.primary : theme.color.blushMuted}
                  />
                </View>
                <View style={styles.placeCopy}>
                  <Text numberOfLines={1} style={styles.placeName}>
                    {place.name}
                  </Text>
                  <Text numberOfLines={1} style={styles.placeArea}>
                    {place.area}
                  </Text>
                </View>
              </SpringPressable>
            );
          })}
        </View>
      </ScrollView>

      {/* Focused destination preview action */}
      <View style={styles.stickyFooter}>
        <SpringPressable
          disabled={!canContinue}
          onPress={handleContinue}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.ctaButton,
            !canContinue && styles.ctaButtonDisabled,
            pressed && canContinue && styles.pressed
          ]}
        >
          <Text style={[styles.ctaText, !canContinue && styles.ctaTextDisabled]}>
            See ride options
          </Text>
          <ArrowRight
            size={18}
            color={canContinue ? theme.color.textOnAccent : theme.color.muted}
          />
        </SpringPressable>
      </View>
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
  content: {
    width: '100%',
    paddingHorizontal: theme.layout.screenPadding,
    paddingTop: theme.spacing.lg,
    paddingBottom: 104
  },
  heroHeader: {
    marginTop: theme.spacing.lg
  },
  title: {
    color: theme.color.white,
    fontSize: 28,
    lineHeight: 34,
    fontFamily: theme.font.serif,
    fontWeight: '700'
  },
  subtitle: {
    color: theme.color.muted,
    fontSize: 13,
    lineHeight: 19,
    fontFamily: theme.font.regular,
    marginTop: theme.spacing.xs
  },
  mapWrap: {
    marginTop: theme.spacing.lg,
    borderRadius: theme.radius.xl,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: theme.color.border
  },
  locationBtn: {
    marginTop: theme.layout.cardGap,
    minHeight: theme.touchTarget,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surfaceRaised,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    gap: 10
  },
  locationBtnActive: {
    borderColor: theme.color.safeBorder,
    backgroundColor: theme.color.safeSoft
  },
  locationBtnText: {
    color: theme.color.white,
    fontSize: 13,
    fontFamily: theme.font.semibold,
    flex: 1
  },
  locationBtnTextActive: {
    color: theme.color.safe,
    fontFamily: theme.font.bold
  },
  warningText: {
    color: theme.color.warning,
    fontSize: 12,
    fontFamily: theme.font.regular,
    marginTop: 6
  },
  inputWrap: {
    marginTop: theme.layout.cardGap,
    height: 54,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surfaceRaised,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    gap: 10
  },
  input: {
    flex: 1,
    height: '100%',
    color: theme.color.white,
    fontSize: 14,
    fontFamily: theme.font.semibold
  },
  resultsBlock: {
    marginTop: theme.layout.cardGap,
    gap: 8
  },
  skeletonRow: {
    height: 54,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.color.border
  },
  helperText: {
    color: theme.color.muted,
    fontSize: 12,
    fontFamily: theme.font.regular,
    marginTop: 6
  },
  resultRow: {
    minHeight: 54,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surfaceRaised,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 10
  },
  resultText: {
    flex: 1,
    color: theme.color.white,
    fontSize: 13,
    lineHeight: 18,
    fontFamily: theme.font.semibold
  },
  sectionTitle: {
    color: theme.color.white,
    fontSize: 15,
    fontFamily: theme.font.bold,
    marginTop: theme.spacing.xl,
    marginBottom: theme.spacing.md
  },
  placesList: {
    gap: theme.layout.cardGap
  },
  placeCard: {
    minHeight: 66,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.color.border,
    backgroundColor: theme.color.surfaceRaised,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    gap: 12
  },
  placeCardSelected: {
    borderColor: theme.color.primary,
    backgroundColor: theme.color.primarySoft
  },
  placeIconWrap: {
    width: 40,
    height: 40,
    borderRadius: theme.radius.md,
    backgroundColor: theme.color.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.color.border,
    alignItems: 'center',
    justifyContent: 'center'
  },
  placeIconWrapSelected: {
    borderColor: theme.color.primaryBorder
  },
  placeCopy: {
    flex: 1
  },
  placeName: {
    color: theme.color.white,
    fontSize: 14,
    fontFamily: theme.font.bold
  },
  placeArea: {
    color: theme.color.muted,
    fontSize: 12,
    fontFamily: theme.font.regular,
    marginTop: 2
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
  ctaButton: {
    minHeight: 52,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.color.primary,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: theme.spacing.sm
  },
  ctaButtonDisabled: {
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border
  },
  ctaText: {
    color: theme.color.textOnAccent,
    fontSize: 15,
    fontFamily: theme.font.bold
  },
  ctaTextDisabled: {
    color: theme.color.muted
  },
  pressed: {
    opacity: 0.86
  }
  });
}
