import { useEffect } from 'react';
import {
  Pressable,
  StyleSheet,
  View,
  type PressableProps,
  type StyleProp,
  type ViewStyle
} from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming
} from 'react-native-reanimated';

/**
 * Critically damped Apple spring preset (no overshoot) for settles and non-flick transitions.
 */
export const APPLE_SPRING_CONFIG = {
  duration: 380,
  dampingRatio: 1,
  reduceMotion: ReduceMotion.System
} as const;

export const APPLE_SHEET_SPRING = {
  duration: 300,
  dampingRatio: 0.8,
  reduceMotion: ReduceMotion.System
} as const;

export const TACTILE_SCALE_DOWN = 0.97;
const ENTER_EASING = Easing.bezier(0.23, 1, 0.32, 1);

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function FadeIn({
  children,
  delay = 0,
  duration = 260,
  translateY = 10,
  style
}: {
  children: React.ReactNode;
  delay?: number;
  duration?: number;
  translateY?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  const progress = useSharedValue(reduced ? 1 : 0);

  useEffect(() => {
    if (reduced) {
      progress.set(1);
      return;
    }
    progress.set(withDelay(delay, withTiming(1, { duration, easing: ENTER_EASING })));
  }, [delay, duration, progress, reduced]);

  const animatedStyle = useAnimatedStyle(() => {
    const p = progress.get();
    return {
      opacity: p,
      transform: [
        { translateY: reduced ? 0 : (1 - p) * translateY },
        { scale: reduced ? 1 : 0.985 + 0.015 * p }
      ]
    };
  });

  return <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>;
}

export function PopIn({
  children,
  delay = 0,
  style
}: {
  children: React.ReactNode;
  delay?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  const scale = useSharedValue(reduced ? 1 : 0.95);
  const opacity = useSharedValue(reduced ? 1 : 0);

  useEffect(() => {
    if (reduced) {
      scale.set(1);
      opacity.set(1);
      return;
    }
    scale.set(withDelay(delay, withSpring(1, APPLE_SPRING_CONFIG)));
    opacity.set(withDelay(delay, withTiming(1, { duration: 220, easing: ENTER_EASING })));
  }, [delay, opacity, reduced, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ scale: scale.get() }]
  }));

  return <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>;
}

export function Pulse({
  children,
  style
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  const scale = useSharedValue(1);

  useEffect(() => {
    if (reduced) {
      scale.set(1);
      return;
    }
    scale.set(
      withRepeat(
        withSequence(
          withTiming(1.05, { duration: 1250, easing: Easing.inOut(Easing.ease) }),
          withTiming(1, { duration: 1250, easing: Easing.inOut(Easing.ease) })
        ),
        -1,
        false
      )
    );
  }, [reduced, scale]);

  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));

  return <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>;
}

export type ScalePressProps = Omit<PressableProps, 'style'> & {
  style?: StyleProp<ViewStyle>;
  pressScale?: number;
};

export function ScalePress({
  style,
  pressScale = TACTILE_SCALE_DOWN,
  onPressIn,
  onPressOut,
  ...props
}: ScalePressProps) {
  const scale = useSharedValue(1);
  const reduceMotion = useReducedMotion();

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.get() }]
  }));

  return (
    <AnimatedPressable
      {...props}
      onPressIn={(event) => {
        if (!reduceMotion) {
          scale.set(withTiming(pressScale, { duration: 110, easing: ENTER_EASING }));
        }
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        scale.set(withTiming(1, { duration: 140, easing: ENTER_EASING }));
        onPressOut?.(event);
      }}
      style={[style, animatedStyle]}
    />
  );
}

/**
 * Calm 2.5s breathing indicator for verified/live status dots (static under reduced motion).
 */
export function BreathingDot({
  color = '#22C55E',
  size = 8
}: {
  color?: string;
  size?: number;
}) {
  const reduced = useReducedMotion();
  const haloScale = useSharedValue(1);
  const haloOpacity = useSharedValue(reduced ? 0.25 : 0.5);

  useEffect(() => {
    if (reduced) {
      haloScale.set(1.2);
      haloOpacity.set(0.25);
      return;
    }
    haloScale.set(
      withRepeat(
        withSequence(
          withTiming(1.85, { duration: 1250, easing: Easing.out(Easing.ease) }),
          withTiming(1, { duration: 1250, easing: Easing.in(Easing.ease) })
        ),
        -1,
        false
      )
    );
    haloOpacity.set(
      withRepeat(
        withSequence(
          withTiming(0, { duration: 1250, easing: Easing.out(Easing.ease) }),
          withTiming(0.5, { duration: 1250, easing: Easing.in(Easing.ease) })
        ),
        -1,
        false
      )
    );
  }, [haloOpacity, haloScale, reduced]);

  const haloStyle = useAnimatedStyle(() => ({
    opacity: haloOpacity.get(),
    transform: [{ scale: haloScale.get() }]
  }));

  return (
    <View
      style={{
        width: size * 2,
        height: size * 2,
        alignItems: 'center',
        justifyContent: 'center'
      }}
    >
      <Animated.View
        style={[
          {
            position: 'absolute',
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: color
          },
          haloStyle
        ]}
      />
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: color
        }}
      />
    </View>
  );
}

/**
 * Corridor arc + 3.5s traveling telemetry pulse built with pure React Native views.
 */
export function RoutePulseCurve({
  strokeColor = '#EA582A',
  pulseColor = '#F5F4F0',
  nodeFill = '#141413',
  height = 126
}: {
  strokeColor?: string;
  pulseColor?: string;
  nodeFill?: string;
  height?: number;
}) {
  const reduced = useReducedMotion();
  const progress = useSharedValue(reduced ? 0.5 : 0);

  useEffect(() => {
    if (reduced) {
      progress.set(0.5);
      return;
    }
    progress.set(
      withRepeat(withTiming(1, { duration: 3500, easing: Easing.inOut(Easing.ease) }), -1, false)
    );
  }, [progress, reduced]);

  const pulseStyle = useAnimatedStyle(() => {
    const t = progress.get();
    const left = 22 + t * 76;
    const top = 96 - t * 68 + Math.sin(t * Math.PI * 2) * 8;
    const opacity = t < 0.12 ? t / 0.12 : t > 0.88 ? (1 - t) / 0.12 : 1;
    return {
      opacity,
      transform: [
        { translateX: left },
        { translateY: top },
        { scale: 1 + 0.15 * Math.sin(t * Math.PI) }
      ]
    };
  });

  return (
    <View style={[curveStyles.wrap, { height }]}>
      <View
        style={[
          curveStyles.arcSegment,
          {
            borderColor: strokeColor,
            transform: [{ rotate: '-28deg' }]
          }
        ]}
      />

      <Animated.View
        style={[
          curveStyles.pulseNode,
          { backgroundColor: pulseColor, shadowColor: strokeColor },
          pulseStyle
        ]}
      />

      <View
        style={[
          curveStyles.node,
          curveStyles.startNode,
          { backgroundColor: nodeFill, borderColor: strokeColor }
        ]}
      />

      <View
        style={[
          curveStyles.node,
          curveStyles.endNode,
          { backgroundColor: nodeFill, borderColor: strokeColor }
        ]}
      />
    </View>
  );
}

const curveStyles = StyleSheet.create({
  wrap: {
    width: '100%',
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center'
  },
  arcSegment: {
    width: 96,
    height: 54,
    borderTopWidth: 3.5,
    borderRightWidth: 3.5,
    borderTopRightRadius: 44,
    borderBottomLeftRadius: 24,
    opacity: 0.92
  },
  pulseNode: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: 10,
    height: 10,
    borderRadius: 5,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 8
  },
  node: {
    position: 'absolute',
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 3
  },
  startNode: {
    left: 18,
    bottom: 14
  },
  endNode: {
    right: 22,
    top: 16
  }
});
