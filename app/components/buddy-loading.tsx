import { useTheme } from '@/hooks/use-theme';
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Text,
  View,
} from "react-native";
import { Image } from "expo-image";
import { useMotionPreference } from "@/hooks/motion-preference";

// map-loop.webp contains 77 frames with a total duration of 4000 ms.
const LOOP_MS = 4000;

export function BuddyLoading({ ready, waitForLoop = true, onFinish, onCancel }: {
  ready: boolean;
  /** Shows one full loop even if the result arrives earlier. */
  waitForLoop?: boolean;
  onFinish: () => void;
  onCancel: () => void;
}) {
  const colors = useTheme();
  const reduced = useMotionPreference();
  const [displayed, setDisplayed] = useState(false);
  const [played, setPlayed] = useState(false);

  useEffect(() => {
    if (reduced || played) return;
    // Bound the wait even if the image renderer never reports display or error.
    const timer = setTimeout(() => setPlayed(true), displayed ? LOOP_MS : 5000);
    return () => clearTimeout(timer);
  }, [displayed, played, reduced]);

  useEffect(() => {
    if (ready && (!waitForLoop || reduced || played)) onFinish();
  }, [ready, waitForLoop, reduced, played, onFinish]);

  return (
    <Modal visible animationType={reduced ? "none" : "fade"} onRequestClose={onCancel}>
      <View
        accessibilityViewIsModal
        accessibilityLiveRegion="polite"
        accessibilityState={{ busy: true }}
        style={{
          flex: 1,
          backgroundColor: colors.fill('#f5f3ee'),
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
          gap: 14,
        }}
      >
        <Image
          key={reduced ? "poster" : "loop"}
          onDisplay={reduced ? undefined : () => setDisplayed(true)}
          onError={() => setPlayed(true)}
          source={
            reduced
              ? require("@/assets/images/buddy/map-poster.png")
              : require("@/assets/images/buddy/map-loop.webp")
          }
          accessibilityLabel="Buddy schaut in seine Wanderkarte"
          style={{ width: 240, height: 180, maxWidth: "100%" }}
          contentFit="contain"
        />
        <Text
          accessibilityRole="header"
          style={{ fontSize: 22, fontWeight: "700", color: colors.ink('#1e2a1e') }}
        >
          Buddy plant deine Runde …
        </Text>
        <Text style={{ fontSize: 14, color: colors.ink('#596553'), textAlign: "center" }}>
          Wege, Stempel und Rückweg werden geprüft.
        </Text>
        <ActivityIndicator color={colors.ink('#2e6b4b')} />
      </View>
    </Modal>
  );
}
