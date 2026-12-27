import { useReduceMotion } from '@/hooks/use-reduce-motion';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  type GestureResponderEvent,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';

import { AnimatedStamp, ANIMATED_STAMP_WIDTH } from '@/components/animated-stamp';

// 0.58 to 0.64 is the contact phase: the stamp rests on the button without sliding.
const STAMP_KEYFRAMES = [0, 0.38, 0.58, 0.64, 0.78, 1];
const STAMP_DROP_IN_MS = 300;
const STAMP_IMPACT_MS = 110;
// The button gives way when the stamp touches it, not before.
const STAMP_BUTTON_PRESS_DELAY_MS = 390;
const STAMP_BUTTON_PRESS_MS = 70;
const STAMP_CONTACT_HOLD_MS = 120;
/** From touching the button until the stamp starts to lift off after a short tap. */
export const STAMP_LIFT_OFF_MS = STAMP_DROP_IN_MS + STAMP_IMPACT_MS + STAMP_CONTACT_HOLD_MS;
// Only one stamp is pressed at a time.
let stampLandsAt = 0;
/** Time left until the pressed stamp touches the button. Zero without the animation. */
export function getStampLandingDelay() {
  return Math.min(STAMP_DROP_IN_MS + STAMP_IMPACT_MS, Math.max(0, stampLandsAt - Date.now()));
}
const STAMP_PEEL_MS = 150;
const STAMP_EXIT_MS = 320;
const STAMP_BUTTON_RELEASE_MS = 260;
const STAMP_FADE_OUT_MS = 140;

type StampPressStageRenderProps = {
  buttonAnimatedStyle: React.ComponentProps<typeof Animated.View>['style'];
  isTouchActive: boolean;
  onPressIn: (event: GestureResponderEvent) => void;
  onPressOut: () => void;
};

type StampPressStageProps = {
  children: (props: StampPressStageRenderProps) => React.ReactNode;
  enabled?: boolean;
  pressDepth?: number;
  style?: React.ComponentProps<typeof View>['style'];
  actorStyle?: React.ComponentProps<typeof Animated.View>['style'];
};

function useStampPressAnimation({
  enabled,
  pressDepth,
}: {
  enabled: boolean;
  pressDepth: number;
}) {
  const { width: windowWidth } = useWindowDimensions();
  const stampButtonPress = useRef(new Animated.Value(0)).current;
  const stampMotion = useRef(new Animated.Value(0)).current;
  const stampLandingTranslateX = useRef(new Animated.Value(0)).current;
  const stampOpacity = useRef(new Animated.Value(0)).current;
  const pressRef = useRef({ active: false, landed: false, released: false });
  const [isTouchActive, setIsTouchActive] = useState(false);

  const stopStampAnimations = useCallback(() => {
    stampButtonPress.stopAnimation();
    stampMotion.stopAnimation();
    stampOpacity.stopAnimation();
  }, [stampButtonPress, stampMotion, stampOpacity]);

  useEffect(
    () => () => {
      stopStampAnimations();
    },
    [stopStampAnimations]
  );

  const liftStamp = useCallback(() => {
    pressRef.current.active = false;

    Animated.parallel([
      Animated.sequence([
        Animated.delay(STAMP_CONTACT_HOLD_MS),
        Animated.timing(stampMotion, {
          duration: STAMP_PEEL_MS,
          easing: Easing.out(Easing.sin),
          toValue: 0.78,
          useNativeDriver: true,
        }),
        Animated.timing(stampMotion, {
          duration: STAMP_EXIT_MS,
          easing: Easing.in(Easing.quad),
          toValue: 1,
          useNativeDriver: true,
        }),
      ]),
      Animated.sequence([
        Animated.delay(STAMP_CONTACT_HOLD_MS),
        Animated.timing(stampButtonPress, {
          duration: STAMP_BUTTON_RELEASE_MS,
          easing: Easing.out(Easing.back(1.2)),
          toValue: 0,
          useNativeDriver: true,
        }),
      ]),
      Animated.sequence([
        Animated.delay(STAMP_CONTACT_HOLD_MS + STAMP_PEEL_MS + STAMP_EXIT_MS - STAMP_FADE_OUT_MS),
        Animated.timing(stampOpacity, {
          duration: STAMP_FADE_OUT_MS,
          easing: Easing.out(Easing.quad),
          toValue: 0,
          useNativeDriver: true,
        }),
      ]),
    ]).start();
  }, [stampButtonPress, stampMotion, stampOpacity]);

  const onPressIn = useCallback(
    (event: GestureResponderEvent) => {
      if (!enabled) {
        return;
      }

      const pressLocationX = Number.isFinite(event.nativeEvent.locationX)
        ? event.nativeEvent.locationX
        : ANIMATED_STAMP_WIDTH / 2;

      stampLandsAt = Date.now() + STAMP_DROP_IN_MS + STAMP_IMPACT_MS;
      setIsTouchActive(true);
      stopStampAnimations();
      const press = { active: true, landed: false, released: false };
      pressRef.current = press;
      stampLandingTranslateX.setValue(pressLocationX - ANIMATED_STAMP_WIDTH / 2);
      stampButtonPress.setValue(0);
      stampMotion.setValue(0);
      stampOpacity.setValue(1);

      Animated.parallel([
        Animated.sequence([
          Animated.timing(stampMotion, {
            duration: STAMP_DROP_IN_MS,
            easing: Easing.out(Easing.cubic),
            // Hover above the target, then strike.
            toValue: 0.38,
            useNativeDriver: true,
          }),
          Animated.timing(stampMotion, {
            duration: STAMP_IMPACT_MS,
            easing: Easing.in(Easing.quad),
            toValue: 0.64,
            useNativeDriver: true,
          }),
        ]),
        Animated.sequence([
          Animated.delay(STAMP_BUTTON_PRESS_DELAY_MS),
          Animated.timing(stampButtonPress, {
            duration: STAMP_BUTTON_PRESS_MS,
            easing: Easing.out(Easing.quad),
            toValue: 1,
            useNativeDriver: true,
          }),
        ]),
      ]).start(({ finished }) => {
        if (!finished || pressRef.current !== press) {
          return;
        }

        press.landed = true;
        if (press.released) liftStamp();
      });
    },
    [enabled, liftStamp, stampButtonPress, stampLandingTranslateX, stampMotion, stampOpacity, stopStampAnimations]
  );

  // A tap is shorter than the approach: the stamp always lands before it lifts off again.
  const onPressOut = useCallback(() => {
    const press = pressRef.current;
    if (!press.active) {
      return;
    }

    setIsTouchActive(false);
    press.released = true;
    if (press.landed) liftStamp();
  }, [liftStamp]);

  const travelDistance = Math.max(320, windowWidth);

  const buttonAnimatedStyle = useMemo(
    () => ({
      transform: [
        {
          translateY: stampButtonPress.interpolate({
            inputRange: [0, 1],
            outputRange: [0, pressDepth],
          }),
        },
        {
          scale: stampButtonPress.interpolate({
            inputRange: [0, 1],
            outputRange: [1, 0.985],
          }),
        },
      ],
    }),
    [pressDepth, stampButtonPress]
  );

  const stampActorStyle = useMemo(
    () => ({
      opacity: stampOpacity,
      transform: [
        {
          translateX: Animated.add(
            stampMotion.interpolate({
              inputRange: STAMP_KEYFRAMES,
              outputRange: [travelDistance * 0.82, 10, 0, 0, -92, -travelDistance * 0.9],
            }),
            Animated.multiply(
              stampLandingTranslateX,
              stampMotion.interpolate({
                inputRange: [0, 0.25, 0.38, 0.78, 0.95, 1],
                outputRange: [0, 0.6, 1, 1, 0.35, 0],
              })
            )
          ),
        },
        {
          translateY: stampMotion.interpolate({
            inputRange: STAMP_KEYFRAMES,
            outputRange: [-20, -46, 3, 3, -34, -28],
          }),
        },
        {
          rotate: stampMotion.interpolate({
            inputRange: STAMP_KEYFRAMES,
            outputRange: ['10deg', '-5deg', '0deg', '0deg', '-14deg', '-24deg'],
          }),
        },
        {
          scale: stampMotion.interpolate({
            inputRange: STAMP_KEYFRAMES,
            outputRange: [0.92, 1.06, 1, 1, 1.03, 0.96],
          }),
        },
      ],
    }),
    [stampLandingTranslateX, stampMotion, stampOpacity, travelDistance]
  );

  return {
    buttonAnimatedStyle,
    isTouchActive,
    onPressIn,
    onPressOut,
    stampActorStyle,
  };
}

export function StampPressStage({
  children,
  enabled = true,
  pressDepth = 5,
  style,
  actorStyle,
}: StampPressStageProps) {
  const reduceMotion = useReduceMotion();
  const { buttonAnimatedStyle, isTouchActive, onPressIn, onPressOut, stampActorStyle } =
    useStampPressAnimation({
      enabled: enabled && !reduceMotion,
      pressDepth,
    });

  return (
    <View style={[styles.stage, style]}>
      {children({
        buttonAnimatedStyle,
        isTouchActive,
        onPressIn,
        onPressOut,
      })}
      <AnimatedStamp style={[stampActorStyle, actorStyle]} />
    </View>
  );
}

const styles = StyleSheet.create({
  stage: {
    position: 'relative',
    overflow: 'visible',
  },
});
