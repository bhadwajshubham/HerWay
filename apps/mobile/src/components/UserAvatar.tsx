import { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { UserRound } from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';

interface UserAvatarProps {
  uri?: string | null;
  name?: string | null;
  size?: number;
  style?: StyleProp<ViewStyle>;
}

function getInitials(name?: string | null): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  const first = parts[0]?.charAt(0) ?? '';
  const second = parts.length > 1 ? (parts[parts.length - 1]?.charAt(0) ?? '') : '';
  return (first + second).toUpperCase();
}

/**
 * Renders the signed-in Google/Firebase profile photo with clean fallback to initials.
 */
export function UserAvatar({ uri, name, size = 38, style }: UserAvatarProps) {
  const { theme } = useTheme();
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [uri]);

  const initials = getInitials(name);
  const showImage = Boolean(uri && uri.trim().length > 0 && !imageFailed);

  return (
    <View
      style={[
        styles.circle,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: theme.color.surfaceElevated,
          borderColor: theme.color.border
        },
        style
      ]}
    >
      {showImage ? (
        <Image
          source={{ uri: uri!.trim() }}
          onError={() => setImageFailed(true)}
          accessibilityLabel={name ? `${name} profile photo` : 'Profile photo'}
          style={{ width: size, height: size, borderRadius: size / 2 }}
        />
      ) : initials ? (
        <Text
          style={[
            styles.initials,
            {
              color: theme.color.ink,
              fontFamily: theme.font.bold,
              fontSize: Math.max(10, Math.round(size * 0.38))
            }
          ]}
        >
          {initials}
        </Text>
      ) : (
        <UserRound size={Math.max(12, Math.round(size * 0.45))} color={theme.color.textSecondary} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  circle: {
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden'
  },
  initials: {
    letterSpacing: -0.2
  }
});
