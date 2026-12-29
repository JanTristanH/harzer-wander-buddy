import { useTheme } from '@/hooks/use-theme';
import { triggerHaptic } from "@/lib/haptics-preferences";
import Svg, { Circle, Line } from "react-native-svg";
import React, { useEffect, useRef } from "react";
import { Text, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  useAnimatedProps,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import {
  dialAngle,
  dialFollowMinutes,
  dialHapticDue,
  dialStartMinutes,
  dialTrail,
  dialMinutesLabel,
  snapDialMinutes,
  TIME_DIAL_MIN,
  TIME_DIAL_MAX,
} from "@/lib/time-dial";
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const circumference = 2 * Math.PI * 97;
type Props = {
  minutes: string;
  onInteract: () => void;
  onChange: (minutes: string) => void;
};
/**
 * A turn is an hour. Only whole-minute detents cross from the UI thread to
 * React. A touch may start or pass through the label; the dial picks up again
 * under the finger as soon as it reaches the ring.
 */
export function TimeDial({ minutes, onInteract, onChange }: Props) {
  const colors = useTheme();
  const value = snapDialMinutes(Number(minutes) || 60);
  const raw = useSharedValue(value),
    last = useSharedValue<number | null>(null),
    active = useSharedValue(false);
  useEffect(() => {
    if (!active.get()) raw.set(value);
  }, [value, raw, active]);
  const lastHapticAt = useRef(0);
  const commit = (next: number) => {
    onChange(String(next));
    const now = Date.now();
    if (!dialHapticDue(next, now - lastHapticAt.current)) return;
    lastHapticAt.current = now;
    void triggerHaptic(next % 5 === 0 ? "dialMark" : "dialChange").catch(
      () => {},
    );
  };
  const moveTo = (minutes: number) => {
    "worklet";
    const previous = snapDialMinutes(raw.get());
    raw.set(minutes);
    const next = snapDialMinutes(minutes);
    if (next !== previous) scheduleOnRN(commit, next);
  };
  const pan = Gesture.Pan()
    .minDistance(0)
    .onBegin((event) => {
      const start = dialAngle(event.x - 107, event.y - 107);
      active.set(true);
      last.set(start);
      if (start === null) return;
      scheduleOnRN(onInteract);
      moveTo(dialStartMinutes(raw.get(), start));
    })
    .onUpdate((event) => {
      if (!active.get()) return;
      const previous = last.get();
      const next = dialAngle(event.x - 107, event.y - 107);
      last.set(next);
      if (next === null) return;
      if (previous === null) scheduleOnRN(onInteract);
      moveTo(dialFollowMinutes(raw.get(), previous, next));
    })
    .onFinalize(() => {
      if (!active.get()) return;
      active.set(false);
      raw.set(snapDialMinutes(raw.get()));
    });
  const ring = useAnimatedProps(() => {
    return {
      strokeDashoffset: circumference * (1 - Math.min(1, raw.get() / 60)),
    };
  });
  const rotation = useAnimatedStyle(() => ({
    transform: [{ rotate: `${raw.get() * 6}deg` }],
  }));
  return (
    <GestureDetector gesture={pan}>
      <View
        testID="time-dial"
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Zeitbudget durch Drehen einstellen"
        accessibilityValue={{
          min: TIME_DIAL_MIN,
          max: TIME_DIAL_MAX,
          now: value,
          text: dialMinutesLabel(value),
        }}
        accessibilityActions={[
          { name: "increment", label: "1 Minute mehr" },
          { name: "decrement", label: "1 Minute weniger" },
        ]}
        onAccessibilityAction={(event) => {
          onInteract();
          const next = snapDialMinutes(
            value + (event.nativeEvent.actionName === "increment" ? 1 : -1),
          );
          if (next !== value) commit(next);
        }}
        style={{
          width: 214,
          height: 214,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Svg
          width={214}
          height={214}
          viewBox="0 0 214 214"
          pointerEvents="none"
          style={{ position: "absolute", inset: 0 }}
        >
          <Circle
            cx={107}
            cy={107}
            r={97}
            fill="none"
            stroke={colors.buddy.inputBorderStrong}
            strokeWidth={19}
          />
          <AnimatedCircle
            cx={107}
            cy={107}
            r={97}
            fill="none"
            stroke={colors.ink('#1e563d')}
            strokeWidth={19}
            strokeLinecap="round"
            strokeDasharray={[circumference, circumference]}
            rotation={-90}
            origin="107,107"
            animatedProps={ring}
          />
          {Array.from({ length: 30 }, (_, index) => (
            <Line
              key={index}
              x1={107}
              y1={26}
              x2={107}
              y2={index % 5 === 0 ? 34 : 31}
              stroke={colors.ink('#a4b5a0')}
              strokeWidth={index % 5 === 0 ? 2 : 1}
              rotation={index * 12}
              origin="107,107"
            />
          ))}
        </Svg>
        <Animated.View
          pointerEvents="none"
          style={[{ position: "absolute", inset: 0 }, rotation]}
        >
          <Svg width={214} height={214}>
            {dialTrail.map(({ x, y, color }, i) => (
              <Circle key={i} cx={x} cy={y} r={9.5} fill={color} />
            ))}
          </Svg>
        </Animated.View>
        <Text
          style={{
            fontSize: value % 60 ? 19 : 32,
            fontWeight: "700",
            color: colors.ink('#1e2a1e'),
          }}
        >
          {dialMinutesLabel(value)}
        </Text>
        <Text style={{ marginTop: 7, fontSize: 11, color: colors.ink('#596553') }}>
          Drehen für eigene Zeit
        </Text>
      </View>
    </GestureDetector>
  );
}
