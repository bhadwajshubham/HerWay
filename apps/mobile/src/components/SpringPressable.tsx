import { Platform, Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming
} from 'react-native-reanimated';
import { hapticLight, hapticSelection } from '../lib/haptics';

export type SpringPressableProps = Omit<PressableProps, 'style'> & {
  style?: StyleProp<ViewStyle> | ((state: { pressed: boolean }) => StyleProp<ViewStyle>);
  haptic?: 'none' | 'selection' | 'light';
  scaleDown?: number;
};

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
const PRESS_IN_EASING = Easing.bezier(0.23, 1, 0.32, 1);

const WEB_PRESSABLE_RESET: ViewStyle | undefined =
  Platform.OS === 'web'
    ? ({
        userSelect: 'none',
        WebkitTapHighlightColor: 'transparent'
      } as unknown as ViewStyle)
    : undefined;

/**
 * Interruptible UI-thread pressable with zero-render pointer-down compression
 * and elastic Apple spring release, paired with optional synchronized haptics.
 */
export function SpringPressable({
  style,
  haptic = 'none',
  scaleDown = 0.964,
  hitSlop = 8,
  pressRetentionOffset = 16,
  disabled,
  onPressIn,
  onPressOut,
  onPress,
  ...props
}: SpringPressableProps) {
  const reduceMotion = useReducedMotion();
  const pressScale = useSharedValue(1);
  const pressOpacity = useSharedValue(1);

  const animatedFeedback = useAnimatedStyle(() => ({
    transform: [{ scale: pressScale.get() }],
    opacity: pressOpacity.get()
  }));

  const resolvedStyle = typeof style === 'function' ? style({ pressed: false }) : style;
  const webCursorStyle: ViewStyle | undefined =
    Platform.OS === 'web'
      ? ({ cursor: disabled ? 'default' : 'pointer' } as unknown as ViewStyle)
      : undefined;

  return (
    <AnimatedPressable
      {...props}
      disabled={disabled}
      hitSlop={hitSlop}
      pressRetentionOffset={pressRetentionOffset}
      onPressIn={(event) => {
        if (!disabled) {
          if (reduceMotion) {
            pressOpacity.set(0.86);
          } else {
            pressScale.set(withTiming(scaleDown, { duration: 75, easing: PRESS_IN_EASING }));
            pressOpacity.set(withTiming(0.9, { duration: 75, easing: PRESS_IN_EASING }));
          }
        }
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        if (reduceMotion) {
          pressScale.set(1);
          pressOpacity.set(1);
        } else {
          pressScale.set(
            withSpring(1, {
              duration: 240,
              dampingRatio: 0.72,
              reduceMotion: ReduceMotion.System
            })
          );
          pressOpacity.set(withTiming(1, { duration: 140, easing: PRESS_IN_EASING }));
        }
        onPressOut?.(event);
      }}
      onPress={(event) => {
        if (haptic === 'selection') hapticSelection();
        else if (haptic === 'light') hapticLight();
        onPress?.(event);
      }}
      style={[WEB_PRESSABLE_RESET, webCursorStyle, resolvedStyle, animatedFeedback]}
    />
  );
}
