import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../context/ThemeContext';

interface OfflineBannerProps {
  visible: boolean;
  lastUpdatedLabel?: string;
}

export function OfflineBanner({ visible, lastUpdatedLabel }: OfflineBannerProps) {
  const { theme } = useTheme();
  if (!visible) return null;

  return (
    <View
      accessible
      accessibilityRole="alert"
      accessibilityLabel={
        lastUpdatedLabel
          ? `Offline. Last known information: ${lastUpdatedLabel}`
          : 'Offline. Showing last known information.'
      }
      style={[
        styles.banner,
        {
          backgroundColor: theme.color.surfaceRaised,
          borderColor: theme.color.warningBorder,
          borderRadius: theme.radius.lg,
          marginHorizontal: theme.layout.screenPadding
        }
      ]}
    >
      <View style={[styles.dot, { backgroundColor: theme.color.warning }]} />
      <View style={styles.copy}>
        <Text style={[styles.title, { color: theme.color.ink, fontFamily: theme.font.bold }]}>
          Offline
        </Text>
        {lastUpdatedLabel ? (
          <Text
            style={[
              styles.subtitle,
              { color: theme.color.textSecondary, fontFamily: theme.font.regular }
            ]}
          >
            Last known: {lastUpdatedLabel}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    marginTop: 8,
    paddingHorizontal: 14,
    paddingVertical: 10
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4
  },
  copy: {
    flex: 1
  },
  title: {
    fontSize: 13
  },
  subtitle: {
    fontSize: 12,
    marginTop: 2
  }
});
