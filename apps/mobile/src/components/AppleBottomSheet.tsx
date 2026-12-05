import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  Extrapolation,
  interpolate,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useTheme } from '../context/ThemeContext';
import { hapticLight } from '../lib/haptics';

const DEFAULT_SHEET_HEIGHT = 460;
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

function project(velocity: number, decelerationRate = 0.998): number {
  'worklet';
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  'worklet';
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

interface AppleBottomSheetProps {
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
  maxHeight?: number;
}

/**
 * Interruptible, velocity-preserving Apple-style bottom sheet with rubber-band resistance
 * and synchronized backdrop dimming.
 */
export function AppleBottomSheet({
  visible,
  onClose,
  children,
  contentStyle,
  maxHeight = DEFAULT_SHEET_HEIGHT
}: AppleBottomSheetProps) {
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  const [mounted, setMounted] = useState(visible);
  const [measuredHeight, setMeasuredHeight] = useState(maxHeight);

  const sheetHeight = Math.max(220, measuredHeight);
  const translateY = useSharedValue(sheetHeight);
  const dragContext = useSharedValue(0);

  const finishClose = useCallback(() => {
    setMounted(false);
    onClose();
  }, [onClose]);

  const triggerSnapHaptic = useCallback(() => {
    hapticLight();
  }, []);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      if (reduced) {
        translateY.set(0);
      } else {
        translateY.set(sheetHeight);
        translateY.set(
          withSpring(0, {
            duration: 320,
            dampingRatio: 0.86,
            reduceMotion: ReduceMotion.System
          })
        );
      }
      return;
    }

    if (!mounted) return;
    if (reduced) {
      setMounted(false);
      return;
    }
    translateY.set(
      withTiming(sheetHeight, { duration: 210, easing: EASE_OUT }, (finished) => {
        if (finished) {
          scheduleOnRN(setMounted, false);
        }
      })
    );
  }, [mounted, reduced, sheetHeight, translateY, visible]);

  const requestClose = useCallback(() => {
    if (reduced) {
      finishClose();
      return;
    }
    translateY.set(
      withSpring(
        sheetHeight,
        {
          duration: 280,
          dampingRatio: 1,
          overshootClamping: true,
          reduceMotion: ReduceMotion.System
        },
        (finished) => {
          if (finished) {
            scheduleOnRN(finishClose);
          }
        }
      )
    );
  }, [finishClose, reduced, sheetHeight, translateY]);

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY([-10, 10])
        .onStart(() => {
          cancelAnimation(translateY);
          dragContext.set(translateY.get());
        })
        .onUpdate((event) => {
          const next = dragContext.get() + event.translationY;
          translateY.set(next >= 0 ? next : rubberband(next, sheetHeight));
        })
        .onEnd((event) => {
          const projected = translateY.get() + project(event.velocityY);
          if (projected > sheetHeight * 0.36) {
            translateY.set(
              withSpring(
                sheetHeight,
                {
                  duration: 290,
                  dampingRatio: 1,
                  velocity: event.velocityY,
                  overshootClamping: true,
                  reduceMotion: ReduceMotion.System
                },
                (finished) => {
                  if (finished) {
                    scheduleOnRN(finishClose);
                  }
                }
              )
            );
          } else {
            translateY.set(
              withSpring(0, {
                duration: 300,
                dampingRatio: 0.8,
                velocity: event.velocityY,
                reduceMotion: ReduceMotion.System
              })
            );
            scheduleOnRN(triggerSnapHaptic);
          }
        }),
    [dragContext, finishClose, sheetHeight, translateY, triggerSnapHaptic]
  );

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(translateY.get(), [0, sheetHeight], [1, 0], Extrapolation.CLAMP)
  }));

  const sheetAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.get() }]
  }));

  const webGlassStyle =
    Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(34px) saturate(185%)',
          WebkitBackdropFilter: 'blur(34px) saturate(185%)'
        } as unknown as ViewStyle)
      : undefined;

  if (!mounted) return null;

  return (
    <Modal
      visible={mounted}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={requestClose}
    >
      <GestureHandlerRootView style={styles.root}>
        <Animated.View
          style={[styles.backdrop, { backgroundColor: theme.color.scrim }, backdropStyle]}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={requestClose}
            accessibilityRole="button"
            accessibilityLabel="Dismiss sheet"
          />
        </Animated.View>

        <GestureDetector gesture={panGesture}>
          <Animated.View
            onLayout={(e) => {
              const nextHeight = Math.round(e.nativeEvent.layout.height);
              if (nextHeight > 120 && Math.abs(nextHeight - measuredHeight) > 8) {
                setMeasuredHeight(nextHeight);
              }
            }}
            style={[
              styles.sheet,
              {
                backgroundColor: theme.color.glassBg,
                borderColor: theme.color.glassBorder,
                borderTopColor: theme.color.glassSpecular
              },
              webGlassStyle,
              contentStyle,
              sheetAnimatedStyle
            ]}
          >
            <View style={[styles.handle, { backgroundColor: theme.color.borderDark }]} />
            {children}
          </Animated.View>
        </GestureDetector>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
    alignItems: 'center'
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject
  },
  sheet: {
    width: '100%',
    maxWidth: 430,
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    borderWidth: 1,
    borderBottomWidth: 0,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 28,
    gap: 12,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: -10 },
    shadowOpacity: 0.25,
    shadowRadius: 24,
    elevation: 18
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 2
  }
});
