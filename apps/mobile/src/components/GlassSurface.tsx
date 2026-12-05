import type { ReactNode } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '../context/ThemeContext';

interface GlassSurfaceProps {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  heavy?: boolean;
}

/**
 * Translucent floating material surface with top specular highlight and web backdrop blur.
 * Blur parameters stay static so native and web frames stay compositor-friendly.
 */
export function GlassSurface({ children, style, heavy = false }: GlassSurfaceProps) {
  const { theme } = useTheme();

  const webBackdrop =
    Platform.OS === 'web'
      ? ({
          backdropFilter: heavy ? 'blur(32px) saturate(185%)' : 'blur(24px) saturate(180%)',
          WebkitBackdropFilter: heavy ? 'blur(32px) saturate(185%)' : 'blur(24px) saturate(180%)'
        } as unknown as ViewStyle)
      : undefined;

  return (
    <View
      style={[
        styles.base,
        {
          backgroundColor: heavy ? theme.color.surfaceOverlay : theme.color.glassBg,
          borderColor: theme.color.glassBorder,
          borderTopColor: theme.color.glassSpecular
        },
        webBackdrop,
        style
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    borderWidth: 1
  }
});
