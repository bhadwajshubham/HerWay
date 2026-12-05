import { ArrowLeft, Shield } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../context/ThemeContext';
import { useSafetySheet } from '../context/SafetySheetContext';
import { SpringPressable } from './SpringPressable';

export type HeaderTone = 'brand' | 'safe' | 'sos' | 'teal' | 'orange';

interface ScreenHeaderProps {
  badge?: string;
  tone?: HeaderTone;
  showSafetyButton?: boolean;
}

export function ScreenHeader({
  badge,
  tone = 'brand',
  showSafetyButton = true
}: ScreenHeaderProps) {
  const router = useRouter();
  const { theme } = useTheme();
  const { openSafetySheet } = useSafetySheet();

  const palette = (() => {
    switch (tone) {
      case 'safe':
        return {
          bg: theme.color.safeSoft,
          border: theme.color.safeBorder,
          text: theme.color.safe
        };
      case 'sos':
        return {
          bg: theme.color.sosSoft,
          border: theme.color.sosBorder,
          text: theme.color.sosSubtext
        };
      case 'orange':
      case 'brand':
      case 'teal':
      default:
        return {
          bg: theme.color.primarySoft,
          border: theme.color.primaryBorder,
          text: theme.color.primary
        };
    }
  })();

  const handleBack = () => {
    if (typeof router.canGoBack === 'function' && !router.canGoBack()) {
      router.replace('/');
      return;
    }
    router.back();
  };

  return (
    <View style={styles.row}>
      <SpringPressable
        onPress={handleBack}
        haptic="light"
        accessibilityRole="button"
        accessibilityLabel="Go back"
        style={[
          styles.backButton,
          {
            backgroundColor: theme.color.surfaceRaised,
            borderColor: theme.color.border
          }
        ]}
      >
        <ArrowLeft size={19} color={theme.color.ink} />
      </SpringPressable>

      <View style={styles.rightCluster}>
        {badge ? (
          <View
            style={[
              styles.badge,
              { backgroundColor: palette.bg, borderColor: palette.border }
            ]}
          >
            <Text style={[styles.badgeText, { color: palette.text, fontFamily: theme.font.bold }]}>
              {badge}
            </Text>
          </View>
        ) : null}

        {showSafetyButton ? (
          <SpringPressable
            onPress={() => openSafetySheet()}
            haptic="light"
            accessibilityRole="button"
            accessibilityLabel="Open Quiet Security SOS"
            style={[
              styles.sosButton,
              {
                backgroundColor: theme.color.sosSoft,
                borderColor: theme.color.sosBorder
              }
            ]}
          >
            <Shield size={14} strokeWidth={2} color={theme.color.sos} />
            <Text style={[styles.sosText, { color: theme.color.sos, fontFamily: theme.font.bold }]}>
              SOS
            </Text>
          </SpringPressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  rightCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  badge: {
    minHeight: 32,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center'
  },
  badgeText: {
    fontSize: 11,
    letterSpacing: 0.6
  },
  sosButton: {
    height: 38,
    paddingHorizontal: 11,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5
  },
  sosText: {
    fontSize: 11,
    letterSpacing: 0.5
  }
});
