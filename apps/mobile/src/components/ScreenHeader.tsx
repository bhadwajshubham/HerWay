import { ArrowLeft } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { theme } from '../theme';
import { SpringPressable } from './SpringPressable';

export type HeaderTone = 'brand' | 'safe' | 'sos' | 'teal' | 'orange';

interface ScreenHeaderProps {
  badge?: string;
  tone?: HeaderTone;
}

function badgePalette(tone: HeaderTone) {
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
        text: theme.color.sos
      };
    case 'orange':
      return {
        bg: theme.color.warningSoft,
        border: theme.color.warningBorder,
        text: theme.color.warning
      };
    case 'brand':
    case 'teal':
    default:
      return {
        bg: theme.color.primarySoft,
        border: theme.color.primaryBorder,
        text: theme.color.primary
      };
  }
}

export function ScreenHeader({ badge, tone = 'brand' }: ScreenHeaderProps) {
  const router = useRouter();
  const palette = badgePalette(tone);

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
        accessibilityRole="button"
        accessibilityLabel="Go back"
        style={styles.backButton}
      >
        <ArrowLeft size={20} color={theme.color.white} />
      </SpringPressable>
      {badge ? (
        <View
          style={[
            styles.badge,
            { backgroundColor: palette.bg, borderColor: palette.border }
          ]}
        >
          <Text style={[styles.badgeText, { color: palette.text }]}>{badge}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.layout.cardGap
  },
  backButton: {
    width: theme.touchTarget,
    height: theme.touchTarget,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.color.surfaceRaised,
    borderWidth: 1,
    borderColor: theme.color.border,
    alignItems: 'center',
    justifyContent: 'center'
  },
  badge: {
    minHeight: 34,
    borderRadius: theme.radius.pill,
    borderWidth: 1,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center'
  },
  badgeText: {
    fontSize: 11,
    fontFamily: theme.font.bold,
    letterSpacing: 0.6
  }
});
