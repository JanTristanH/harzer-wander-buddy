import Svg, { Circle, Line } from "react-native-svg";
import React, { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { MaterialIcons } from "@expo/vector-icons";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  cancelAnimation,
  Easing,
  useSharedValue,
  useAnimatedStyle,
  useAnimatedReaction,
  useAnimatedProps,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useMotionPreference } from "@/hooks/motion-preference";
import {
  dialAnimationStart,
  dialMinutesLabel,
  snapDialMinutes,
  TIME_DIAL_ANIMATION_MS,
  TIME_DIAL_MIN,
  TIME_DIAL_MAX,
} from "@/lib/time-dial";
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const circumference = 2 * Math.PI * 104;
type Props = {
  minutes: string;
  onInteract: () => void;
  onChange: (minutes: string) => void;
};
/** A turn is an hour. The displayed value changes in five-minute steps. */
export function TimeDial({ minutes, onInteract, onChange }: Props) {
  const value = snapDialMinutes(Number(minutes) || 120);
  const [displayMinutes, setDisplayMinutes] = useState(value);
  const reducedMotion = useMotionPreference();
  const raw = useSharedValue(value),
    last = useSharedValue(0),
    onRing = useSharedValue(false),
    active = useSharedValue(false);
  useEffect(() => {
    if (active.get()) return;
    if (reducedMotion) {
      raw.set(value);
      return;
    }
    const current = raw.get();
    const from = dialAnimationStart(current, value);
    if (from !== current) raw.set(from);
    raw.set(withTiming(value, {
      duration: TIME_DIAL_ANIMATION_MS,
      easing: Easing.out(Easing.cubic),
    }));
  }, [value, raw, active, reducedMotion]);
  const commit = (next: number) => onChange(String(next));
  useAnimatedReaction(
    () => Math.max(15, Math.min(720, Math.round(raw.get() / 5) * 5)),
    (next, previous) => {
      if (next === previous) return;
      scheduleOnRN(setDisplayMinutes, next);
    },
  );
  const pan = Gesture.Pan()
    .minDistance(4)
    .onBegin((event) => {
      onRing.set(Math.hypot(event.x - 107, event.y - 107) >= 65);
      last.set((Math.atan2(event.x - 107, 107 - event.y) * 180) / Math.PI);
      if (onRing.get()) scheduleOnRN(onInteract);
    })
    .onUpdate((event) => {
      if (!onRing.get()) return;
      const next = (Math.atan2(event.x - 107, 107 - event.y) * 180) / Math.PI;
      const delta = ((next - last.get() + 540) % 360) - 180;
      if (!delta) return;
      if (!active.get()) {
        cancelAnimation(raw);
        active.set(true);
      }
      raw.set(Math.max(15, Math.min(720, raw.get() + delta / 6)));
      last.set(next);
    })
    .onFinalize(() => {
      if (!active.get()) return;
      active.set(false);
      const next = Math.max(15, Math.min(720, Math.round(raw.get() / 5) * 5));
      raw.set(next);
      scheduleOnRN(commit, next);
    });
  const ring = useAnimatedProps(() => {
    const remainder = raw.get() % 60;
    return {
      strokeDashoffset:
        circumference * (1 - (remainder === 0 ? 1 : remainder / 60)),
    };
  });
  const rotation = useAnimatedStyle(() => ({
    transform: [{ rotate: `${raw.get() * 6}deg` }],
  }));
  const counter = useAnimatedStyle(() => ({
    transform: [{ rotate: `${-raw.get() * 6}deg` }],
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
          { name: "increment", label: "5 Minuten mehr" },
          { name: "decrement", label: "5 Minuten weniger" },
        ]}
        onAccessibilityAction={(event) => {
          onInteract();
          onChange(
            String(
              snapDialMinutes(
                value + (event.nativeEvent.actionName === "increment" ? 5 : -5),
              ),
            ),
          );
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
            r={104}
            fill="none"
            stroke="#c7d2c3"
            strokeWidth={5}
          />
          <AnimatedCircle
            cx={107}
            cy={107}
            r={104}
            fill="none"
            stroke="#2e6b4b"
            strokeWidth={5}
            strokeLinecap="round"
            strokeDasharray={[circumference, circumference]}
            rotation={-90}
            origin="107,107"
            animatedProps={ring}
          />
          {Array.from({ length: 12 }, (_, index) => (
            <Line
              key={index}
              x1={107}
              y1={16}
              x2={107}
              y2={index % 3 === 0 ? 24 : 20}
              stroke="#a4b5a0"
              strokeWidth={index % 3 === 0 ? 2 : 1}
              rotation={index * 30}
              origin="107,107"
            />
          ))}
        </Svg>
        <Animated.View
          pointerEvents="none"
          style={[{ position: "absolute", inset: 0 }, rotation]}
        >
          <Animated.View
            style={[
              {
                position: "absolute",
                top: -19,
                left: 85,
                width: 44,
                height: 44,
                borderRadius: 22,
                backgroundColor: "#2e6b4b",
                alignItems: "center",
                justifyContent: "center",
              },
              counter,
            ]}
          >
            <MaterialIcons name="hiking" size={27} color="#fff" />
          </Animated.View>
        </Animated.View>
        <Text
          style={{
            fontSize: displayMinutes % 60 ? 27 : 36,
            fontWeight: "700",
            fontVariant: ["tabular-nums"],
            color: "#1e2a1e",
          }}
        >
          {dialMinutesLabel(displayMinutes)}
        </Text>
        <Text style={{ marginTop: 7, fontSize: 12, color: "#596553" }}>
          Drehen für eigene Zeit
        </Text>
      </View>
    </GestureDetector>
  );
}
