import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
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

export interface SegmentedOption<T extends string> {
  id: T;
  label: string;
  renderIcon?: (active: boolean) => ReactNode;
}

interface SlidingSegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  variant?: 'elevated' | 'solid';
  height?: number;
  pill?: boolean;
  style?: StyleProp<ViewStyle>;
}

const STRETCH_EASE = Easing.bezier(0.23, 1, 0.32, 1);

/**
 * Apple-style UI-thread sliding segmented control with initial-mount snap,
 * interruptible spring glide, and subtle Liquid Glass horizontal stretch.
 */
export function SlidingSegmentedControl<T extends string>({
  options,
  value,
  onChange,
  variant = 'elevated',
  height = 44,
  pill = false,
  style
}: SlidingSegmentedControlProps<T>) {
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  const [barWidth, setBarWidth] = useState(0);

  const selectedIndex = Math.max(
    0,
    options.findIndex((item) => item.id === value)
  );
  const padding = 4;
  const pillWidth = barWidth > 0 ? (barWidth - padding * 2) / options.length : 0;

  const translateX = useSharedValue(0);
  const scaleX = useSharedValue(1);
  const scaleY = useSharedValue(1);
  const hasLaidOut = useRef(false);
  const prevIndexRef = useRef(selectedIndex);

  useEffect(() => {
    if (pillWidth <= 0) return;
    const target = selectedIndex * pillWidth;

    if (!hasLaidOut.current || reduced) {
      hasLaidOut.current = true;
      prevIndexRef.current = selectedIndex;
      translateX.set(target);
      scaleX.set(1);
      scaleY.set(1);
      return;
    }

    const indexChanged = prevIndexRef.current !== selectedIndex;
    prevIndexRef.current = selectedIndex;

    translateX.set(
      withSpring(target, {
        duration: 320,
        dampingRatio: 0.78,
        reduceMotion: ReduceMotion.System
      })
    );

    if (indexChanged) {
      scaleX.set(
        withSequence(
          withTiming(1.07, { duration: 105, easing: STRETCH_EASE }),
          withSpring(1, { duration: 260, dampingRatio: 0.74, reduceMotion: ReduceMotion.System })
        )
      );
      scaleY.set(
        withSequence(
          withTiming(0.95, { duration: 105, easing: STRETCH_EASE }),
          withSpring(1, { duration: 260, dampingRatio: 0.76, reduceMotion: ReduceMotion.System })
        )
      );
    }
  }, [pillWidth, reduced, scaleX, scaleY, selectedIndex, translateX]);

  const lensStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.get() },
      { scaleX: scaleX.get() },
      { scaleY: scaleY.get() }
    ]
  }));

  const isSolid = variant === 'solid';
  const pillBg = isSolid ? theme.color.ctaBg : theme.color.surfaceElevated;
  const pillBorder = isSolid ? theme.color.ctaBg : theme.color.borderDark;
  const activeTextColor = isSolid ? theme.color.ctaText : theme.color.ink;

  return (
    <View
      onLayout={(event) => {
        const nextWidth = event.nativeEvent.layout.width;
        if (nextWidth > 0 && Math.abs(nextWidth - barWidth) > 1) {
          setBarWidth(nextWidth);
        }
      }}
      accessibilityRole="tablist"
      style={[
        styles.track,
        Platform.OS === 'web' ? ({ userSelect: 'none' } as unknown as ViewStyle) : undefined,
        {
          height,
          borderRadius: pill ? 999 : Math.round(height * 0.38),
          backgroundColor: theme.color.surfaceRaised,
          borderColor: theme.color.border
        },
        style
      ]}
    >
      {pillWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.lens,
            {
              width: pillWidth,
              borderRadius: pill ? 999 : Math.round((height - 8) * 0.34),
              backgroundColor: pillBg,
              borderColor: pillBorder
            },
            lensStyle
          ]}
        />
      ) : null}

      {options.map((option) => {
        const active = option.id === value;
        return (
          <SpringPressable
            key={option.id}
            haptic="selection"
            scaleDown={0.95}
            onPress={() => onChange(option.id)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            style={styles.segmentBtn}
          >
            {option.renderIcon ? option.renderIcon(active) : null}
            <Text
              numberOfLines={1}
              style={[
                styles.segmentLabel,
                {
                  color: active ? activeTextColor : theme.color.textSecondary,
                  fontFamily: active ? theme.font.bold : theme.font.semibold
                }
              ]}
            >
              {option.label}
            </Text>
          </SpringPressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    borderWidth: 1,
    padding: 4,
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
    overflow: 'hidden'
  },
  lens: {
    position: 'absolute',
    left: 4,
    top: 4,
    bottom: 4,
    borderWidth: 1
  },
  segmentBtn: {
    flex: 1,
    height: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 6,
    zIndex: 1
  },
  segmentLabel: {
    fontSize: 13,
    letterSpacing: -0.1
  }
});
