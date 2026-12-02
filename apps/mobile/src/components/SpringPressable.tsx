import { useState } from 'react';
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  cubicBezier,
  type AnimatedStyle,
  useReducedMotion
} from 'react-native-reanimated';

export type SpringPressableProps = Omit<PressableProps, 'style'> & {
  style?: StyleProp<ViewStyle> | ((state: { pressed: boolean }) => StyleProp<ViewStyle>);
};

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
const PRESS_EASING = cubicBezier(0.23, 1, 0.32, 1);

export function SpringPressable({ style, onPressIn, onPressOut, ...props }: SpringPressableProps) {
  const [pressed, setPressed] = useState(false);
  const reduceMotion = useReducedMotion();

  const resolvedStyle = typeof style === 'function' ? style({ pressed }) : style;
  const feedbackStyle: AnimatedStyle<ViewStyle> = {
    transform: [{ scale: pressed && !reduceMotion ? 0.97 : 1 }],
    transitionProperty: 'transform',
    transitionDuration: '120ms',
    transitionTimingFunction: PRESS_EASING
  };

  return (
    <AnimatedPressable
      {...props}
      onPressIn={(event) => {
        setPressed(true);
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        setPressed(false);
        onPressOut?.(event);
      }}
      style={[resolvedStyle, feedbackStyle]}
    />
  );
}
