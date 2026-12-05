import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../context/ThemeContext';

export interface MapPoint {
  lat: number;
  lng: number;
}

export interface OpenStreetMapProps {
  latitude?: number;
  longitude?: number;
  pickup?: MapPoint;
  dropoff?: MapPoint;
  captain?: MapPoint;
  nearbyDrivers?: MapPoint[];
  routeCoordinates?: MapPoint[];
  height?: number;
  compact?: boolean;
  headlightBeam?: boolean;
  privacyDropRadius?: boolean;
  attributionBottomOffset?: number;
  label?: string;
}

export function OpenStreetMap({
  height = 230,
  label = 'OpenStreetMap preview'
}: OpenStreetMapProps) {
  const { theme } = useTheme();
  return (
    <View
      accessibilityLabel={label}
      style={[
        styles.container,
        {
          height,
          backgroundColor: theme.color.surfaceRaised,
          borderRadius: theme.radius.xl,
          borderColor: theme.color.border
        }
      ]}
    >
      <Text style={[styles.fallbackText, { color: theme.color.muted, fontFamily: theme.font.semibold }]}>
        Map preview unavailable
      </Text>
      <Pressable
        onPress={() => void Linking.openURL('https://www.openstreetmap.org/copyright')}
        accessibilityRole="link"
        accessibilityLabel="Open OpenStreetMap attribution"
        style={[
          styles.attribution,
          {
            backgroundColor: theme.color.surfaceOverlay,
            borderRadius: theme.radius.sm,
            borderColor: theme.color.border
          }
        ]}
      >
        <Text style={[styles.attributionText, { color: theme.color.ink, fontFamily: theme.font.semibold }]}>
          © OpenStreetMap · CARTO
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden'
  },
  fallbackText: {
    fontSize: 13
  },
  attribution: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    minHeight: 28,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 4,
    justifyContent: 'center'
  },
  attributionText: {
    fontSize: 10
  }
});
