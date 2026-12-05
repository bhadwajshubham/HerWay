import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'expo-router';
import { CarFront, Clock3, Users } from 'lucide-react-native';
import { Platform, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming
} from 'react-native-reanimated';
import { useTheme } from '../context/ThemeContext';
import { SpringPressable } from './SpringPressable';

const navigationItems = [
  {
    label: 'Ride',
    route: '/' as const,
    matches: ['/', '/index'],
    Icon: CarFront
  },
  {
    label: 'Pool',
    route: '/ride-share' as const,
    matches: ['/ride-share', '/work-circle'],
    Icon: Users
  },
  {
    label: 'Activity',
    route: '/activity' as const,
    matches: ['/activity'],
    Icon: Clock3
  }
] as const;

const GLIDE_EASE = Easing.bezier(0.23, 1, 0.32, 1);

export function StickyBottomNavigation() {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  const [dockWidth, setDockWidth] = useState(0);
  const [optimisticIndex, setOptimisticIndex] = useState<number | null>(null);

  const foundIndex = navigationItems.findIndex((item) =>
    (item.matches as readonly string[]).includes(pathname)
  );
  const routeIndex = foundIndex >= 0 ? foundIndex : 0;
  const activeIndex = optimisticIndex ?? routeIndex;

  useEffect(() => {
    setOptimisticIndex(null);
  }, [pathname]);

  const pillWidth = dockWidth > 0 ? (dockWidth - 12) / navigationItems.length : 0;
  const translateX = useSharedValue(0);
  const lensScaleX = useSharedValue(1);
  const lensScaleY = useSharedValue(1);
  const hasLaidOut = useRef(false);
  const prevIndexRef = useRef(activeIndex);

  useEffect(() => {
    if (pillWidth <= 0) return;
    const target = activeIndex * pillWidth;

    if (!hasLaidOut.current || reduced) {
      hasLaidOut.current = true;
      prevIndexRef.current = activeIndex;
      translateX.set(target);
      lensScaleX.set(1);
      lensScaleY.set(1);
      return;
    }

    const indexChanged = prevIndexRef.current !== activeIndex;
    prevIndexRef.current = activeIndex;

    translateX.set(
      withSpring(target, {
        duration: 340,
        dampingRatio: 0.78,
        reduceMotion: ReduceMotion.System
      })
    );

    if (indexChanged) {
      lensScaleX.set(
        withSequence(
          withTiming(1.1, { duration: 110, easing: GLIDE_EASE }),
          withSpring(1, { duration: 280, dampingRatio: 0.72, reduceMotion: ReduceMotion.System })
        )
      );
      lensScaleY.set(
        withSequence(
          withTiming(0.94, { duration: 110, easing: GLIDE_EASE }),
          withSpring(1, { duration: 280, dampingRatio: 0.75, reduceMotion: ReduceMotion.System })
        )
      );
    }
  }, [activeIndex, lensScaleX, lensScaleY, pillWidth, reduced, translateX]);

  const activeLensStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.get() },
      { scaleX: lensScaleX.get() },
      { scaleY: lensScaleY.get() }
    ]
  }));

  const webGlassStyle =
    Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(26px) saturate(185%)',
          WebkitBackdropFilter: 'blur(26px) saturate(185%)',
          userSelect: 'none'
        } as unknown as ViewStyle)
      : undefined;

  return (
    <View
      pointerEvents="box-none"
      style={[styles.wrapper, { bottom: Math.max(14, insets.bottom + 4) }]}
      accessibilityRole="toolbar"
      accessibilityLabel="Primary navigation"
    >
      <View
        onLayout={(e) => {
          const next = e.nativeEvent.layout.width;
          if (next > 0 && Math.abs(next - dockWidth) > 1) {
            setDockWidth(next);
          }
        }}
        style={[
          styles.dock,
          {
            backgroundColor: theme.color.glassBg,
            borderColor: theme.color.glassBorder,
            borderTopColor: theme.color.glassSpecular,
            shadowOpacity: theme.mode === 'light' ? 0.2 : 0.42,
            elevation: theme.mode === 'light' ? 12 : 4
          },
          webGlassStyle
        ]}
      >
        {pillWidth > 0 ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.activeLens,
              {
                width: pillWidth,
                backgroundColor: theme.color.glassPillActive
              },
              activeLensStyle
            ]}
          />
        ) : null}

        {navigationItems.map((item, idx) => {
          const active = idx === activeIndex;
          const Icon = item.Icon;
          return (
            <SpringPressable
              key={item.label}
              haptic="selection"
              scaleDown={0.94}
              onPress={() => {
                if (idx === routeIndex && pathname === item.route) return;
                setOptimisticIndex(idx);
                router.navigate(item.route);
              }}
              accessibilityRole="button"
              accessibilityLabel={item.label}
              accessibilityState={{ selected: active }}
              style={styles.item}
            >
              <Icon
                size={18}
                strokeWidth={active ? 2.2 : 1.8}
                color={active ? theme.color.textOnAccent : theme.color.textSecondary}
              />
              <Text
                style={[
                  styles.label,
                  {
                    color: active ? theme.color.textOnAccent : theme.color.textSecondary,
                    fontFamily: active ? theme.font.bold : theme.font.semibold
                  }
                ]}
              >
                {item.label}
              </Text>
            </SpringPressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center'
  },
  dock: {
    width: '100%',
    maxWidth: 372,
    height: 60,
    borderRadius: 30,
    borderWidth: 1,
    padding: 6,
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 14 },
    shadowRadius: 24
  },
  activeLens: {
    position: 'absolute',
    left: 6,
    top: 6,
    bottom: 6,
    borderRadius: 24
  },
  item: {
    flex: 1,
    height: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    zIndex: 1
  },
  label: {
    fontSize: 13,
    letterSpacing: -0.1
  }
});
