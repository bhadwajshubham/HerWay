import { Shield } from 'lucide-react-native';
import { StyleSheet, Text } from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { useSafetySheet } from '../context/SafetySheetContext';
import { SpringPressable } from './SpringPressable';

interface SosShieldButtonProps {
  compact?: boolean;
}

/**
 * Persistent top-right SOS shield badge opening the Quiet Security overlay.
 */
export function SosShieldButton({ compact = false }: SosShieldButtonProps) {
  const { theme } = useTheme();
  const { openSafetySheet } = useSafetySheet();

  return (
    <SpringPressable
      onPress={() => openSafetySheet()}
      haptic="light"
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel="Open Quiet Security SOS"
      style={[
        compact ? styles.compactButton : styles.button,
        {
          backgroundColor: theme.color.sosSoft,
          borderColor: theme.color.sosBorder
        }
      ]}
    >
      <Shield size={compact ? 15 : 17} strokeWidth={2} color={theme.color.sosSubtext} />
      <Text style={[styles.label, { color: theme.color.sosSubtext, fontFamily: theme.font.bold }]}>
        SOS
      </Text>
    </SpringPressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 46,
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2
  },
  compactButton: {
    height: 38,
    paddingHorizontal: 11,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5
  },
  label: {
    fontSize: 10,
    letterSpacing: 0.6
  }
});
