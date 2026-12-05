import { useEffect, useMemo, useRef } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline, UrlTile, type LatLng } from 'react-native-maps';
import { useTheme } from '../context/ThemeContext';
import type { MapPoint, OpenStreetMapProps } from './OpenStreetMap';

export type { MapPoint, OpenStreetMapProps };

const CARTO_LIGHT_TILES = 'https://a.basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png';
const CARTO_DARK_TILES = 'https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png';

export function OpenStreetMap({
  latitude = 17.4435,
  longitude = 78.3772,
  pickup,
  dropoff,
  captain,
  nearbyDrivers,
  routeCoordinates,
  height = 230,
  compact = false,
  headlightBeam = false,
  label = 'OpenStreetMap route preview'
}: OpenStreetMapProps) {
  const { theme, resolvedMode } = useTheme();
  const mapRef = useRef<MapView | null>(null);

  const markerPoints = useMemo<LatLng[]>(() => {
    const pts: LatLng[] = [];
    if (captain) pts.push({ latitude: captain.lat, longitude: captain.lng });
    if (pickup) pts.push({ latitude: pickup.lat, longitude: pickup.lng });
    if (dropoff) pts.push({ latitude: dropoff.lat, longitude: dropoff.lng });
    return pts;
  }, [captain, pickup, dropoff]);

  const routeLine = useMemo<LatLng[]>(() => {
    if (routeCoordinates && routeCoordinates.length >= 2) {
      return routeCoordinates.map((pt) => ({ latitude: pt.lat, longitude: pt.lng }));
    }
    if (pickup && dropoff) {
      return [
        { latitude: pickup.lat, longitude: pickup.lng },
        { latitude: dropoff.lat, longitude: dropoff.lng }
      ];
    }
    return [];
  }, [routeCoordinates, pickup, dropoff]);

  const hasRoadRoute = Boolean(routeCoordinates && routeCoordinates.length > 2);

  const fitTargets = useMemo<LatLng[]>(() => {
    if (routeLine.length >= 2) {
      return captain ? [...routeLine, { latitude: captain.lat, longitude: captain.lng }] : routeLine;
    }
    return markerPoints;
  }, [captain, markerPoints, routeLine]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (headlightBeam && dropoff) {
      map.animateCamera(
        {
          center: { latitude: dropoff.lat, longitude: dropoff.lng },
          pitch: 52,
          heading: 18,
          zoom: 17.4
        },
        { duration: 750 }
      );
      return;
    }

    if (fitTargets.length >= 2) {
      map.fitToCoordinates(fitTargets, {
        edgePadding: { top: 44, right: 44, bottom: 44, left: 44 },
        animated: true
      });
    } else {
      const target = fitTargets[0] ?? { latitude, longitude };
      map.animateCamera(
        {
          center: {
            latitude: target.latitude,
            longitude: target.longitude
          },
          pitch: compact ? 42 : 34,
          heading: compact ? 346 : 0,
          zoom: compact ? 15.2 : 14.5
        },
        { duration: 520 }
      );
    }
  }, [compact, fitTargets, latitude, longitude]);

  const fallbackCenter = markerPoints[0] ?? { latitude, longitude };
  const tileUrl = resolvedMode === 'dark' ? CARTO_DARK_TILES : CARTO_LIGHT_TILES;

  return (
    <View
      accessibilityLabel={label}
      style={[
        styles.container,
        compact && styles.compactContainer,
        {
          height,
          backgroundColor: theme.color.surfaceRaised,
          borderColor: theme.color.border,
          borderRadius: compact ? 16 : theme.radius.xl
        }
      ]}
    >
      <MapView
        ref={mapRef}
        mapType="none"
        style={StyleSheet.absoluteFill}
        showsCompass={false}
        showsMyLocationButton={false}
        toolbarEnabled={false}
        rotateEnabled={false}
        initialRegion={{
          latitude: fallbackCenter.latitude,
          longitude: fallbackCenter.longitude,
          latitudeDelta: compact ? 0.008 : 0.015,
          longitudeDelta: compact ? 0.008 : 0.015
        }}
      >
        <UrlTile urlTemplate={tileUrl} maximumZ={19} flipY={false} zIndex={1} />

        {routeLine.length >= 2 ? (
          <Polyline
            coordinates={routeLine}
            strokeColor={theme.color.safe}
            strokeWidth={hasRoadRoute ? 4 : 3}
            lineDashPattern={hasRoadRoute ? undefined : [6, 5]}
            zIndex={2}
          />
        ) : null}

        {(nearbyDrivers ?? []).map((pt, idx) => (
          <Marker
            key={`nearby-${idx}`}
            coordinate={{ latitude: pt.lat, longitude: pt.lng }}
            anchor={{ x: 0.5, y: 0.5 }}
            zIndex={2}
          >
            <View
              style={[
                styles.nearbyDot,
                {
                  backgroundColor: theme.color.safe,
                  borderColor: theme.color.surfaceRaised
                }
              ]}
            />
          </Marker>
        ))}

        {pickup ? (
          <Marker
            coordinate={{ latitude: pickup.lat, longitude: pickup.lng }}
            title="Pickup"
            anchor={{ x: 0.5, y: 0.5 }}
            zIndex={3}
          >
            <View
              style={[
                styles.pickupPin,
                { backgroundColor: theme.color.safe, borderColor: theme.color.surface }
              ]}
            />
          </Marker>
        ) : null}

        {dropoff ? (
          <Marker
            coordinate={{ latitude: dropoff.lat, longitude: dropoff.lng }}
            title="Dropoff"
            anchor={{ x: 0.5, y: 0.5 }}
            zIndex={3}
          >
            <View
              style={[
                styles.dropoffPin,
                { backgroundColor: theme.color.terracotta, borderColor: theme.color.surface }
              ]}
            />
          </Marker>
        ) : null}

        {captain ? (
          <Marker
            coordinate={{ latitude: captain.lat, longitude: captain.lng }}
            title="Captain"
            anchor={{ x: 0.5, y: 0.5 }}
            zIndex={4}
          >
            <View style={[styles.captainRing, { backgroundColor: theme.color.safeSoft }]}>
              <View
                style={[
                  styles.captainDot,
                  { backgroundColor: theme.color.safe, borderColor: theme.color.surface }
                ]}
              />
            </View>
          </Marker>
        ) : null}

        {!pickup && !dropoff && !captain ? (
          <Marker coordinate={{ latitude, longitude }} anchor={{ x: 0.5, y: 0.5 }}>
            <View style={[styles.captainRing, { backgroundColor: theme.color.safeSoft }]}>
              <View
                style={[
                  styles.pickupPin,
                  { backgroundColor: theme.color.safe, borderColor: theme.color.surface }
                ]}
              />
            </View>
          </Marker>
        ) : null}
      </MapView>

      {!compact ? (
        <Pressable
          onPress={() => void Linking.openURL('https://www.openstreetmap.org/copyright')}
          accessibilityRole="link"
          accessibilityLabel="Open OpenStreetMap attribution"
          style={[
            styles.attribution,
            {
              backgroundColor: theme.color.surfaceOverlay,
              borderColor: theme.color.border
            }
          ]}
        >
          <Text style={[styles.attributionText, { color: theme.color.textSecondary }]}>
            © OSM · CARTO
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    borderWidth: 1
  },
  compactContainer: {
    borderWidth: 0
  },
  nearbyDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    borderWidth: 1.5
  },
  pickupPin: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2.5
  },
  dropoffPin: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2.5
  },
  captainRing: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center'
  },
  captainDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2
  },
  attribution: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 4
  },
  attributionText: {
    fontSize: 10,
    fontWeight: '600'
  }
});
