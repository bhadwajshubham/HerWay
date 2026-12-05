import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  View,
  type ViewStyle
} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring
} from 'react-native-reanimated';
import { Monitor, Moon, Sun } from 'lucide-react-native';
import { hapticSelection } from '../lib/haptics';
import {
  darkTheme,
  lightTheme,
  type AppTheme,
  type ResolvedThemeMode,
  type ThemePreference
} from '../theme';

const STORAGE_KEY = 'herway_theme_preference_v1';

interface ThemeContextValue {
  theme: AppTheme;
  resolvedMode: ResolvedThemeMode;
  preference: ThemePreference;
  setPreference: (next: ThemePreference) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: darkTheme,
  resolvedMode: 'dark',
  preference: 'auto',
  setPreference: () => undefined
});

function isThemePreference(value: string | null): value is ThemePreference {
  return value === 'auto' || value === 'dark' || value === 'light';
}

function readInitialWebPreference(): ThemePreference {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return 'auto';
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return isThemePreference(stored) ? stored : 'auto';
  } catch {
    return 'auto';
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const systemScheme = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>(readInitialWebPreference);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    let active = true;
    void SecureStore.getItemAsync(STORAGE_KEY)
      .then((stored) => {
        if (active && isThemePreference(stored)) {
          setPreferenceState(stored);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const setPreference = useCallback((next: ThemePreference) => {
    setPreferenceState(next);
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // Ignore private browsing storage errors
      }
      return;
    }
    void SecureStore.setItemAsync(STORAGE_KEY, next).catch(() => undefined);
  }, []);

  const resolvedMode: ResolvedThemeMode =
    preference === 'auto' ? (systemScheme === 'light' ? 'light' : 'dark') : preference;

  const activeTheme = resolvedMode === 'dark' ? darkTheme : lightTheme;

  // Keep web page background synced to prevent flash on overscroll
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    document.documentElement.style.backgroundColor = activeTheme.color.webBackdrop;
    document.body.style.backgroundColor = activeTheme.color.webBackdrop;
  }, [activeTheme.color.webBackdrop]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme: activeTheme,
      resolvedMode,
      preference,
      setPreference
    }),
    [activeTheme, preference, resolvedMode, setPreference]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}

const OPTIONS: readonly { id: ThemePreference; label: string; Icon: typeof Monitor }[] = [
  { id: 'auto', label: 'Auto', Icon: Monitor },
  { id: 'dark', label: 'Dark', Icon: Moon },
  { id: 'light', label: 'Light', Icon: Sun }
];

export function ThemeSwitchPill({ style }: { style?: ViewStyle }) {
  const { theme, preference, setPreference } = useTheme();
  const reduced = useReducedMotion();
  const [trackWidth, setTrackWidth] = useState(0);
  const activeIndex = Math.max(0, OPTIONS.findIndex((opt) => opt.id === preference));
  const translateX = useSharedValue(0);
  const hasLaidOut = useRef(false);

  const segmentWidth = trackWidth > 0 ? (trackWidth - 8) / OPTIONS.length : 0;

  useEffect(() => {
    if (segmentWidth <= 0) return;
    const target = activeIndex * segmentWidth;
    if (!hasLaidOut.current || reduced) {
      hasLaidOut.current = true;
      translateX.set(target);
      return;
    }
    translateX.set(
      withSpring(target, {
        duration: 320,
        dampingRatio: 0.78,
        reduceMotion: ReduceMotion.System
      })
    );
  }, [activeIndex, reduced, segmentWidth, translateX]);

  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.get() }]
  }));

  return (
    <View
      onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
      style={[
        switchStyles.track,
        {
          backgroundColor: theme.color.surfaceElevated,
          borderColor: theme.color.border
        },
        style
      ]}
    >
      {segmentWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            switchStyles.indicator,
            {
              width: segmentWidth,
              backgroundColor: theme.color.surfaceRaised,
              borderColor: theme.color.glassBorder
            },
            indicatorStyle
          ]}
        />
      ) : null}

      {OPTIONS.map(({ id, label, Icon }) => {
        const active = preference === id;
        return (
          <Pressable
            key={id}
            onPress={() => {
              hapticSelection();
              setPreference(id);
            }}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            style={switchStyles.segment}
          >
            <Icon
              size={14}
              strokeWidth={active ? 2.2 : 1.8}
              color={active ? theme.color.indigo : theme.color.muted}
            />
            <Text
              style={[
                switchStyles.label,
                {
                  color: active ? theme.color.ink : theme.color.muted,
                  fontFamily: active ? theme.font.bold : theme.font.semibold
                }
              ]}
            >
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const switchStyles = StyleSheet.create({
  track: {
    height: 44,
    borderRadius: 999,
    borderWidth: 1,
    padding: 4,
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative'
  },
  indicator: {
    position: 'absolute',
    left: 4,
    top: 4,
    bottom: 4,
    borderRadius: 999,
    borderWidth: 1
  },
  segment: {
    flex: 1,
    height: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    zIndex: 1
  },
  label: {
    fontSize: 12,
    letterSpacing: 0.1
  }
});