import { createElement, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useReducedMotion } from 'react-native-reanimated';
import { useTheme } from '../context/ThemeContext';
import type { MapPoint, OpenStreetMapProps } from './OpenStreetMap';

export type { MapPoint, OpenStreetMapProps };

const CARTO_GL_DARK = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';
const CARTO_GL_LIGHT = 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json';

const ROUTE_SOURCE_ID = 'herway-route-source';
const ROUTE_GLOW_LAYER_ID = 'herway-route-glow';
const ROUTE_CORE_LAYER_ID = 'herway-route-core';
const BEAM_SOURCE_ID = 'herway-beam-source';
const BEAM_OUTER_LAYER_ID = 'herway-beam-outer';
const BEAM_INNER_LAYER_ID = 'herway-beam-inner';
const PRIVACY_SOURCE_ID = 'herway-privacy-source';
const PRIVACY_FILL_LAYER_ID = 'herway-privacy-fill';
const PRIVACY_LINE_LAYER_ID = 'herway-privacy-line';
const BUILDINGS_3D_LAYER_ID = 'herway-3d-buildings';

function buildPrivacyRingFeature(enabled: boolean, dropoff?: MapPoint) {
  if (!enabled || !dropoff) {
    return { type: 'FeatureCollection' as const, features: [] };
  }
  const steps = 28;
  const latRadius = 80 / 111_320;
  const lngRadius = 80 / (111_320 * Math.cos((dropoff.lat * Math.PI) / 180));
  const ring: [number, number][] = [];
  for (let i = 0; i <= steps; i += 1) {
    const theta = (i / steps) * Math.PI * 2;
    ring.push([
      dropoff.lng + Math.cos(theta) * lngRadius,
      dropoff.lat + Math.sin(theta) * latRadius
    ]);
  }
  return {
    type: 'FeatureCollection' as const,
    features: [
      {
        type: 'Feature' as const,
        properties: {},
        geometry: {
          type: 'Polygon' as const,
          coordinates: [ring]
        }
      }
    ]
  };
}

function buildHeadlightBeamFeature(enabled: boolean, dropoff?: MapPoint, captain?: MapPoint) {
  if (!enabled || !dropoff) {
    return { type: 'FeatureCollection' as const, features: [] };
  }
  const cabOrigin = captain ?? {
    lat: dropoff.lat - 0.00024,
    lng: dropoff.lng - 0.00018
  };
  const dLat = dropoff.lat - cabOrigin.lat;
  const dLng = dropoff.lng - cabOrigin.lng;
  const norm = Math.hypot(dLat, dLng) || 0.0003;
  const uLat = dLat / norm;
  const uLng = dLng / norm;
  const pLat = -uLng;
  const pLng = uLat;
  const reach = 0.00062;
  const halfSpread = 0.00022;
  const innerSpread = 0.00011;

  const outerLeft: [number, number] = [
    cabOrigin.lng + uLng * reach + pLng * halfSpread,
    cabOrigin.lat + uLat * reach + pLat * halfSpread
  ];
  const outerRight: [number, number] = [
    cabOrigin.lng + uLng * reach - pLng * halfSpread,
    cabOrigin.lat + uLat * reach - pLat * halfSpread
  ];
  const innerLeft: [number, number] = [
    cabOrigin.lng + uLng * (reach * 0.85) + pLng * innerSpread,
    cabOrigin.lat + uLat * (reach * 0.85) + pLat * innerSpread
  ];
  const innerRight: [number, number] = [
    cabOrigin.lng + uLng * (reach * 0.85) - pLng * innerSpread,
    cabOrigin.lat + uLat * (reach * 0.85) - pLat * innerSpread
  ];

  return {
    type: 'FeatureCollection' as const,
    features: [
      {
        type: 'Feature' as const,
        properties: { kind: 'outer' },
        geometry: {
          type: 'Polygon' as const,
          coordinates: [[[cabOrigin.lng, cabOrigin.lat], outerLeft, outerRight, [cabOrigin.lng, cabOrigin.lat]]]
        }
      },
      {
        type: 'Feature' as const,
        properties: { kind: 'inner' },
        geometry: {
          type: 'Polygon' as const,
          coordinates: [[[cabOrigin.lng, cabOrigin.lat], innerLeft, innerRight, [cabOrigin.lng, cabOrigin.lat]]]
        }
      }
    ]
  };
}

function createPinElement(variant: 'pickup' | 'dropoff' | 'captain' | 'nearby', bg: string, border: string, glow?: string): HTMLElement {
  const root = document.createElement('div');
  root.style.pointerEvents = 'none';

  if (variant === 'captain') {
    root.style.width = '28px';
    root.style.height = '28px';
    root.style.borderRadius = '14px';
    root.style.background = glow ?? 'rgba(52, 199, 123, 0.24)';
    root.style.display = 'flex';
    root.style.alignItems = 'center';
    root.style.justifyContent = 'center';
    root.style.boxShadow = `0 0 14px ${glow ?? 'rgba(52, 199, 123, 0.45)'}`;

    const dot = document.createElement('div');
    dot.style.width = '12px';
    dot.style.height = '12px';
    dot.style.borderRadius = '6px';
    dot.style.background = bg;
    dot.style.border = `2.5px solid ${border}`;
    root.appendChild(dot);
    return root;
  }

  if (variant === 'nearby') {
    root.style.width = '10px';
    root.style.height = '10px';
    root.style.borderRadius = '5px';
    root.style.background = bg;
    root.style.border = `1.5px solid ${border}`;
    root.style.boxShadow = `0 0 8px ${glow ?? 'rgba(52, 199, 123, 0.5)'}`;
    return root;
  }

  root.style.width = '15px';
  root.style.height = '15px';
  root.style.borderRadius = '8px';
  root.style.background = bg;
  root.style.border = `2.5px solid ${border}`;
  root.style.boxShadow = '0 2px 8px rgba(0,0,0,0.38)';
  return root;
}

function buildRouteFeature(routeLine: MapPoint[]) {
  return {
    type: 'FeatureCollection' as const,
    features:
      routeLine.length >= 2
        ? [
            {
              type: 'Feature' as const,
              properties: {},
              geometry: {
                type: 'LineString' as const,
                coordinates: routeLine.map((pt) => [pt.lng, pt.lat])
              }
            }
          ]
        : []
  };
}

function enhanceStyleLayers(
  map: maplibregl.Map,
  isDark: boolean,
  routeColor: string,
  routeLine: MapPoint[],
  hasRoadRoute: boolean,
  headlightBeam: boolean,
  privacyDropRadius: boolean,
  dropoff?: MapPoint,
  captain?: MapPoint
): void {
  const style = map.getStyle();
  const layers = (style?.layers ?? []) as Array<{
    id: string;
    type: string;
    layout?: Record<string, unknown>;
  }>;
  if (layers.length === 0) return;

  // Tweak base background color to match HerWay Obsidian / Warm Stone
  const bgLayer = layers.find((layer) => layer.type === 'background');
  if (bgLayer) {
    try {
      map.setPaintProperty(bgLayer.id, 'background-color', isDark ? '#0B0B0D' : '#F3F0EA');
    } catch {
      // Ignore if immutable
    }
  }

  // Strip noisy commercial POI icons for calm luxury cartography
  for (const layer of layers) {
    if (layer.id.includes('poi')) {
      try {
        map.setLayoutProperty(layer.id, 'visibility', 'none');
      } catch {
        // Ignore layer visibility errors
      }
    }
  }

  const labelLayer = layers.find(
    (layer) => layer.type === 'symbol' && Boolean(layer.layout?.['text-field'])
  );

  if (map.getSource('protomaps') && !map.getLayer(BUILDINGS_3D_LAYER_ID)) {
    map.addLayer(
      {
        id: BUILDINGS_3D_LAYER_ID,
        source: 'protomaps',
        'source-layer': 'buildings',
        type: 'fill-extrusion',
        minzoom: 13.2,
        paint: {
          'fill-extrusion-color': isDark ? '#1A1A20' : '#E3DFD6',
          'fill-extrusion-height': [
            'interpolate',
            ['linear'],
            ['zoom'],
            13.2,
            0,
            14.2,
            ['coalesce', ['get', 'height'], ['get', 'render_height'], 14]
          ],
          'fill-extrusion-base': ['coalesce', ['get', 'min_height'], ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': isDark ? 0.84 : 0.72
        }
      },
      labelLayer?.id
    );
  }

  if (!map.getSource(ROUTE_SOURCE_ID)) {
    map.addSource(ROUTE_SOURCE_ID, {
      type: 'geojson',
      data: buildRouteFeature(routeLine)
    });
  } else {
    const src = map.getSource(ROUTE_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    src?.setData(buildRouteFeature(routeLine));
  }

  if (!map.getLayer(ROUTE_GLOW_LAYER_ID)) {
    map.addLayer({
      id: ROUTE_GLOW_LAYER_ID,
      type: 'line',
      source: ROUTE_SOURCE_ID,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': routeColor,
        'line-width': 10,
        'line-opacity': 0.24,
        'line-blur': 4
      }
    });
  }

  if (!map.getLayer(ROUTE_CORE_LAYER_ID)) {
    map.addLayer({
      id: ROUTE_CORE_LAYER_ID,
      type: 'line',
      source: ROUTE_SOURCE_ID,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': routeColor,
        'line-width': hasRoadRoute ? 4 : 3,
        'line-opacity': 0.96,
        ...(hasRoadRoute ? {} : { 'line-dasharray': [2, 2] })
      }
    });
  }

  const beamGeo = buildHeadlightBeamFeature(headlightBeam, dropoff, captain);
  if (!map.getSource(BEAM_SOURCE_ID)) {
    map.addSource(BEAM_SOURCE_ID, {
      type: 'geojson',
      data: beamGeo
    });
  } else {
    const beamSrc = map.getSource(BEAM_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    beamSrc?.setData(beamGeo);
  }

  if (!map.getLayer(BEAM_OUTER_LAYER_ID)) {
    map.addLayer({
      id: BEAM_OUTER_LAYER_ID,
      type: 'fill',
      source: BEAM_SOURCE_ID,
      filter: ['==', ['get', 'kind'], 'outer'],
      paint: {
        'fill-color': isDark ? '#FDE68A' : '#F59E0B',
        'fill-opacity': isDark ? 0.22 : 0.16
      }
    });
  }

  if (!map.getLayer(BEAM_INNER_LAYER_ID)) {
    map.addLayer({
      id: BEAM_INNER_LAYER_ID,
      type: 'fill',
      source: BEAM_SOURCE_ID,
      filter: ['==', ['get', 'kind'], 'inner'],
      paint: {
        'fill-color': '#FEF3C7',
        'fill-opacity': isDark ? 0.38 : 0.24
      }
    });
  }

  const privacyGeo = buildPrivacyRingFeature(privacyDropRadius, dropoff);
  if (!map.getSource(PRIVACY_SOURCE_ID)) {
    map.addSource(PRIVACY_SOURCE_ID, {
      type: 'geojson',
      data: privacyGeo
    });
  } else {
    const privacySrc = map.getSource(PRIVACY_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    privacySrc?.setData(privacyGeo);
  }

  if (!map.getLayer(PRIVACY_FILL_LAYER_ID)) {
    map.addLayer({
      id: PRIVACY_FILL_LAYER_ID,
      type: 'fill',
      source: PRIVACY_SOURCE_ID,
      paint: {
        'fill-color': routeColor,
        'fill-opacity': 0.14
      }
    });
  }

  if (!map.getLayer(PRIVACY_LINE_LAYER_ID)) {
    map.addLayer({
      id: PRIVACY_LINE_LAYER_ID,
      type: 'line',
      source: PRIVACY_SOURCE_ID,
      paint: {
        'line-color': routeColor,
        'line-width': 1.5,
        'line-dasharray': [3, 2],
        'line-opacity': 0.7
      }
    });
  }
}

function RasterFallbackMap({
  latitude,
  longitude,
  height,
  compact,
  label,
  isDark
}: {
  latitude: number;
  longitude: number;
  height: number;
  compact: boolean;
  label: string;
  isDark: boolean;
}) {
  const { theme } = useTheme();
  const tileUrl = `https://a.basemaps.cartocdn.com/${isDark ? 'dark_all' : 'light_all'}/15/${Math.floor(((longitude + 180) / 360) * 2 ** 15)}/${Math.floor(
    ((1 - Math.log(Math.tan((latitude * Math.PI) / 180) + 1 / Math.cos((latitude * Math.PI) / 180)) / Math.PI) / 2) *
      2 ** 15
  )}@2x.png`;

  return (
    <View
      accessibilityLabel={label}
      style={[
        styles.container,
        compact && styles.compactContainer,
        {
          height,
          width: '100%',
          maxWidth: '100%',
          backgroundColor: theme.color.surfaceRaised,
          borderColor: theme.color.border,
          borderRadius: compact ? 16 : theme.radius.xl
        }
      ]}
    >
      {createElement('img', {
        src: tileUrl,
        alt: '',
        style: {
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          display: 'block'
        }
      })}
    </View>
  );
}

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
  privacyDropRadius = false,
  attributionBottomOffset = 8,
  label = '3D Vector Map preview'
}: OpenStreetMapProps) {
  const { theme, resolvedMode } = useTheme();
  const reduced = useReducedMotion();
  const isDark = resolvedMode === 'dark';

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const styleModeRef = useRef<string | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const routeLine = useMemo<MapPoint[]>(() => {
    if (routeCoordinates && routeCoordinates.length >= 2) return routeCoordinates;
    if (pickup && dropoff) return [pickup, dropoff];
    return [];
  }, [routeCoordinates, pickup, dropoff]);

  const hasRoadRoute = Boolean(routeCoordinates && routeCoordinates.length > 2);
  const targetStyleUrl = isDark ? CARTO_GL_DARK : CARTO_GL_LIGHT;

  // Store latest dynamic overlays cleanly inside refs for style.load callbacks
  const latestOverlayRef = useRef({
    routeLine,
    hasRoadRoute,
    isDark,
    routeColor: theme.color.safe,
    headlightBeam,
    privacyDropRadius,
    dropoff,
    captain
  });
  latestOverlayRef.current = {
    routeLine,
    hasRoadRoute,
    isDark,
    routeColor: theme.color.safe,
    headlightBeam,
    privacyDropRadius,
    dropoff,
    captain
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el || webglFailed) return;

    let map: maplibregl.Map;
    try {
      const initialCenter: [number, number] = pickup
        ? [pickup.lng, pickup.lat]
        : [longitude, latitude];

      map = new maplibregl.Map({
        container: el,
        style: targetStyleUrl,
        center: initialCenter,
        zoom: compact ? 15.2 : 14.4,
        pitch: compact ? 44 : 38,
        bearing: compact ? -14 : 0,
        attributionControl: false,
        interactive: !compact,
        scrollZoom: !compact,
        dragRotate: !compact
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    styleModeRef.current = resolvedMode;
    mapRef.current = map;

    map.on('style.load', () => {
      const snap = latestOverlayRef.current;
      enhanceStyleLayers(
        map,
        snap.isDark,
        snap.routeColor,
        snap.routeLine,
        snap.hasRoadRoute,
        snap.headlightBeam,
        snap.privacyDropRadius,
        snap.dropoff,
        snap.captain
      );
    });

    map.on('webglcontextlost', () => {
      setWebglFailed(true);
    });

    map.on('error', (e: { error?: { message?: string } }) => {
      // Only trigger fallback if WebGL context itself fails
      const msg = e?.error?.message ?? '';
      if (msg.toLowerCase().includes('webgl')) {
        setWebglFailed(true);
      }
    });

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            map.resize();
          })
        : null;
    ro?.observe(el);

    const resizeTimer = setTimeout(() => {
      map.resize();
    }, 140);

    return () => {
      clearTimeout(resizeTimer);
      ro?.disconnect();
      for (const m of markersRef.current) m.remove();
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
      styleModeRef.current = null;
    };
  }, [compact, webglFailed]);

  // Live theme switch without rebuilding the WebGL context
  useEffect(() => {
    const map = mapRef.current;
    if (!map || styleModeRef.current === resolvedMode) return;
    styleModeRef.current = resolvedMode;
    map.setStyle(targetStyleUrl);
  }, [resolvedMode, targetStyleUrl]);

  // Keep GeoJSON route polyline, headlight cone & privacy drop ring synced
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    enhanceStyleLayers(
      map,
      isDark,
      theme.color.safe,
      routeLine,
      hasRoadRoute,
      headlightBeam,
      privacyDropRadius,
      dropoff,
      captain
    );
  }, [captain, dropoff, hasRoadRoute, headlightBeam, isDark, privacyDropRadius, routeLine, theme.color.safe]);

  // Keep WebGL viewport crisp if height expands/collapses
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      mapRef.current?.resize();
    });
    return () => cancelAnimationFrame(frame);
  }, [height]);

  // Sync interactive WebGL markers (pickup, dropoff, captain, nearby captains)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    for (const marker of markersRef.current) marker.remove();
    markersRef.current = [];

    const addMarker = (
      pt: MapPoint,
      variant: 'pickup' | 'dropoff' | 'captain' | 'nearby',
      bg: string,
      border: string,
      glow?: string
    ) => {
      const marker = new maplibregl.Marker({
        element: createPinElement(variant, bg, border, glow),
        anchor: 'center'
      })
        .setLngLat([pt.lng, pt.lat])
        .addTo(map);
      markersRef.current.push(marker);
    };

    for (const pt of nearbyDrivers ?? []) {
      addMarker(pt, 'nearby', theme.color.safe, theme.color.surfaceRaised, theme.color.safeSoft);
    }
    if (pickup) {
      addMarker(pickup, 'pickup', theme.color.safe, theme.color.surface);
    }
    if (dropoff) {
      addMarker(dropoff, 'dropoff', theme.color.terracotta, theme.color.surface);
    }
    if (captain) {
      addMarker(captain, 'captain', theme.color.safe, theme.color.surface, theme.color.safeSoft);
    }
    if (!pickup && !dropoff && !captain) {
      addMarker(
        { lat: latitude, lng: longitude },
        'captain',
        theme.color.safe,
        theme.color.surface,
        theme.color.safeSoft
      );
    }
  }, [
    captain,
    dropoff,
    latitude,
    longitude,
    nearbyDrivers,
    pickup,
    theme.color.safe,
    theme.color.safeSoft,
    theme.color.surface,
    theme.color.surfaceRaised,
    theme.color.terracotta
  ]);

  // Smooth flyTo / fitBounds camera transitions when coordinates or routes update
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const all: MapPoint[] = [...routeLine];
    if (pickup) all.push(pickup);
    if (dropoff) all.push(dropoff);
    if (captain) all.push(captain);

    const duration = reduced ? 0 : 820;

    if (headlightBeam && dropoff) {
      map.flyTo({
        center: [dropoff.lng, dropoff.lat],
        zoom: 17.5,
        pitch: 54,
        bearing: 18,
        duration: reduced ? 0 : 950,
        essential: true
      });
      return;
    }

    if (all.length >= 2) {
      let minLng = all[0]!.lng;
      let maxLng = all[0]!.lng;
      let minLat = all[0]!.lat;
      let maxLat = all[0]!.lat;
      for (const pt of all) {
        if (pt.lng < minLng) minLng = pt.lng;
        if (pt.lng > maxLng) maxLng = pt.lng;
        if (pt.lat < minLat) minLat = pt.lat;
        if (pt.lat > maxLat) maxLat = pt.lat;
      }
      map.fitBounds(
        [
          [minLng, minLat],
          [maxLng, maxLat]
        ],
        {
          padding: compact ? 28 : 56,
          pitch: compact ? 44 : 38,
          duration,
          maxZoom: 15.8
        }
      );
      return;
    }

    const focus = all[0] ?? { lat: latitude, lng: longitude };
    map.flyTo({
      center: [focus.lng, focus.lat],
      zoom: compact ? 15.2 : 14.8,
      pitch: compact ? 44 : 38,
      bearing: compact ? -14 : 0,
      duration,
      essential: true
    });
  }, [captain, compact, dropoff, latitude, longitude, pickup, reduced, routeLine]);

  if (webglFailed) {
    return (
      <RasterFallbackMap
        latitude={latitude}
        longitude={longitude}
        height={height}
        compact={compact}
        label={label}
        isDark={isDark}
      />
    );
  }

  return (
    <View
      accessibilityLabel={label}
      style={[
        styles.container,
        compact && styles.compactContainer,
        {
          height,
          width: '100%',
          maxWidth: '100%',
          backgroundColor: theme.color.surfaceRaised,
          borderColor: theme.color.border,
          borderRadius: compact ? 16 : theme.radius.xl
        }
      ]}
    >
      {createElement('div', {
        ref: containerRef,
        style: {
          width: '100%',
          height: '100%',
          position: 'relative',
          outline: 'none'
        }
      })}

      {!compact ? (
        <Pressable
          onPress={() => void Linking.openURL('https://www.openstreetmap.org/copyright')}
          accessibilityRole="link"
          accessibilityLabel="Open OpenStreetMap attribution"
          style={[
            styles.attribution,
            {
              bottom: attributionBottomOffset,
              backgroundColor: theme.color.surfaceOverlay,
              borderColor: theme.color.border
            }
          ]}
        >
          <Text style={[styles.attributionText, { color: theme.color.textSecondary }]}>
            © OSM · CARTO 3D
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    borderWidth: 1,
    position: 'relative'
  },
  compactContainer: {
    borderWidth: 0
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
