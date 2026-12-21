import { FriendAvatar } from "@/components/friends-list";
import Feather from "@expo/vector-icons/Feather";
import { BuddyColors } from "@/constants/theme";
import { useRouter } from "expo-router";
import React, { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { HikingRouteResult, PointOfInterest } from "@/lib/api";
import type { TourCreator } from "@/lib/tour-creator";
import { TourCreatorName } from "@/components/tour-creator-name";
import { StampNoticeBadge } from "@/components/stamp-notice-badge";
import { useStampsOverviewQuery } from "@/lib/queries";
import { TourRouteMap, PlannerButton, ROUTE_ORDER_BADGE_COLOR } from "@/components/tour-planner-ui";
import {
  formatRouteOrder,
  formatTourDistance,
  formatTourDuration,
  routeName,
  routeStopAccessibilityLabel,
  routeStopEntries,
  routeStopLegLabel,
  routeStopStatus,
  routeStopTitle,
} from "@/lib/tour-automation";
type Props = {
  route: HikingRouteResult;
  points: PointOfInterest[];
  title?: string;
  creator?: TourCreator;
  creatorPicture?: string;
  index?: number;
  total?: number;
  onSelect?: (index: number) => void;
  primaryLabel: string;
  onPrimary: () => void;
  busy?: boolean;
  disabled?: boolean;
  error?: string;
  notification?: string;
  onParameters?: () => void;
  parametersLabel?: string;
  description?: string;
  secondaryLabel?: string;
  onSecondary?: () => void;
};
export function TourExperience({
  route,
  points,
  title,
  creator,
  creatorPicture,
  index = 0,
  total = 1,
  onSelect,
  primaryLabel,
  onPrimary,
  busy,
  disabled,
  error,
  notification,
  onParameters,
  parametersLabel = "Parameter ändern",
  secondaryLabel,
  onSecondary,
  description,
}: Props) {
  const router = useRouter();
  const [height, setHeight] = useState(700),
    [visible, setVisible] = useState(350),
    [handle, setHandle] = useState(52),
    [summary, setSummary] = useState(160),
    [footer, setFooter] = useState(115);
  const maximum = Math.max(240, height - 24),
    peek = Math.min(handle + footer, maximum),
    minimumSummary = Math.min(Math.max(290, summary + footer + 12), maximum),
    middle = Math.max(minimumSummary, Math.min(390, height * 0.55));
  const y = useSharedValue(maximum - middle),
    start = useSharedValue(0);
  const collapsed = visible < middle - 0.5;
  // Only remeasurements should reposition the sheet without a spring.
  const selected = React.useRef<"peek" | "middle" | "full">("middle");
  useEffect(() => {
    const target = selected.current === "peek" ? peek : selected.current === "full" ? maximum : middle;
    setVisible(target);
    y.set(maximum - target);
  }, [middle, maximum, peek, y]);
  const settle = (next: number) => {
    selected.current = next === 0 ? "full" : next === maximum - peek ? "peek" : "middle";
    setVisible(maximum - next);
  };
  const move = (next: number) => {
    y.set(
      withSpring(next, {
        duration: 300,
        dampingRatio: 0.8,
        overshootClamping: true,
        reduceMotion: ReduceMotion.System,
      }),
    );
    settle(next);
  };
  const gesture = Gesture.Pan()
    .onBegin(() => {
      start.set(y.get());
    })
    .onUpdate((event) => {
      y.set(
        Math.max(0, Math.min(maximum - peek, start.get() + event.translationY)),
      );
    })
    .onEnd((event) => {
      const projected = y.get() + event.velocityY * 0.12;
      const targets = [0, maximum - middle, maximum - peek];
      let target = targets[0];
      for (const candidate of targets)
        if (Math.abs(candidate - projected) < Math.abs(target - projected))
          target = candidate;
      y.set(
        withSpring(target, {
          duration: 300,
          dampingRatio: 0.8,
          velocity: event.velocityY,
          overshootClamping: true,
          reduceMotion: ReduceMotion.System,
        }),
      );
      scheduleOnRN(settle, target);
    });
  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: y.get() }],
  }));
  const stops = routeStopEntries(route, points);
  const { data: stampsOverview } = useStampsOverviewQuery();
  const stampsById = useMemo(
    () => new Map(stampsOverview?.stamps.map((stamp) => [stamp.ID, stamp])),
    [stampsOverview],
  );
  return (
    <View
      testID="tour-map-sheet"
      onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
      style={{ flex: 1, overflow: "hidden" }}
    >
      <View style={StyleSheet.absoluteFill}>
        <TourRouteMap
          key={route.id}
          route={route}
          points={points}
          stampsById={stampsById}
          fullHeight
          showOrderBadges
          sheetHeight={collapsed ? peek : middle}
          onShowRoute={collapsed || peek === middle ? undefined : () => move(maximum - peek)}
        />
      </View>
      <Animated.View
        testID="tour-bottom-sheet"
        style={[
          {
            position: "absolute",
            bottom: 0,
            left: 0,
            right: 0,
            height: maximum,
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            backgroundColor: "#fff",
            elevation: 10,
          },
          style,
        ]}
      >
        <View onLayout={(event) => setSummary(event.nativeEvent.layout.height)}>
          <GestureDetector gesture={gesture}>
            <Animated.View>
              <Pressable
                testID="tour-sheet-handle"
                onLayout={(event) => setHandle(event.nativeEvent.layout.height)}
                accessibilityRole="adjustable"
                accessibilityLabel="Höhe der Touren-Details"
                accessibilityValue={{
                  min: Math.round(peek),
                  max: Math.round(maximum),
                  now: Math.round(visible),
                }}
                accessibilityActions={[
                  { name: "increment", label: "Details aufklappen" },
                  { name: "decrement", label: "Karte anzeigen" },
                ]}
                onAccessibilityAction={(event) =>
                  move(
                    event.nativeEvent.actionName === "increment"
                      ? 0
                      : maximum - peek,
                  )
                }
                onPress={() =>
                  move(collapsed ? maximum - middle : visible < maximum - 30 ? 0 : maximum - peek)
                }
                style={{
                  minHeight: 48,
                  padding: 12,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <View
                  style={{
                    width: 42,
                    height: 4,
                    borderRadius: 4,
                    backgroundColor: "#c7d2c3",
                    marginBottom: 8,
                  }}
                />
                <Text style={{ fontSize: 12, color: "#596553" }}>
                  Tour & Stationen
                </Text>
              </Pressable>
            </Animated.View>
          </GestureDetector>
          <View
            accessibilityElementsHidden={collapsed}
            importantForAccessibility={collapsed ? "no-hide-descendants" : "auto"}
            style={{ paddingHorizontal: 22 }}
          >
            <Text
              accessibilityRole="header"
              style={{ fontSize: 22, fontWeight: "700", color: "#1e2a1e" }}
              numberOfLines={2}
            >
              {title || routeName(route, points, index)}
            </Text>
            {creator && (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 }}>
                <FriendAvatar
                  image={creatorPicture}
                  name={creator.name}
                  index={0}
                  size={28}
                  radius={14}
                  testID="tour-creator-avatar"
                />
                <TourCreatorName creator={creator} style={{ flexShrink: 1, color: BuddyColors.body }} />
              </View>
            )}
            <Text style={{ fontSize: 16, color: "#42563e", marginVertical: 8 }}>
              {formatTourDuration(route.duration)} ·{" "}
              {formatTourDistance(route.distance)}
            </Text>
            {onSelect && (
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  borderWidth: 1,
                  borderColor: "#d7dfd3",
                  borderRadius: 14,
                  marginBottom: 8,
                }}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Vorheriger Vorschlag"
                  disabled={index === 0}
                  onPress={() => onSelect(index - 1)}
                  style={[styles.arrow, index === 0 && styles.disabled]}
                >
                  <Text style={styles.chevron}>‹</Text>
                </Pressable>
                <Text accessibilityLiveRegion="polite" style={styles.position}>
                  Vorschlag {index + 1} von {total}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Nächster Vorschlag"
                  disabled={index === total - 1}
                  onPress={() => onSelect(index + 1)}
                  style={[styles.arrow, index === total - 1 && styles.disabled]}
                >
                  <Text style={styles.chevron}>›</Text>
                </Pressable>
              </View>
            )}
          </View>
        </View>
        <ScrollView
          key={route.id}
          accessibilityElementsHidden={collapsed}
          importantForAccessibility={collapsed ? "no-hide-descendants" : "auto"}
          style={{
            height: Math.max(0, visible - summary - footer),
            flexGrow: 0,
          }}
          contentContainerStyle={{ paddingHorizontal: 22, paddingBottom: 20 }}
        >
          <Text style={{ color: "#596553", marginVertical: 12 }}>
            ↑ {Math.round(route.totalElevationGain ?? 0)} m · ↓{" "}
            {Math.round(route.totalElevationLoss ?? 0)} m ·{" "}
            {route.stampCount ?? 0} Stempel
          </Text>
          <Text
            accessibilityRole="header"
            style={{ fontSize: 17, fontWeight: "700", marginVertical: 12 }}
          >
            Stationen
          </Text>
          {stops.map((entry, i) => {
            const { point, position } = entry;
            const stamp = stampsById.get(point.ID);
            const order = formatRouteOrder(position);
            const status = routeStopStatus(point, stamp);
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={routeStopAccessibilityLabel(entry, i, stops.length, status)}
                onPress={() =>
                  router.push(
                    `/${point.poiType === "parking" ? "parking" : "stamps"}/${encodeURIComponent(point.ID)}` as never,
                  )
                }
                key={`${point.ID}-${position}`}
                style={styles.stopRow}
              >
                <View testID="tour-stop-order-badge" style={styles.orderBadge}>
                  <Feather color="#f5f3ee" name="map-pin" size={10} />
                  <Text style={styles.orderBadgeLabel}>{order}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.stopTitle}>
                    {routeStopTitle(point)}
                  </Text>
                  <StampNoticeBadge value={stamp?.activeNotices} />
                  {status && <Text style={styles.stopMeta}>{status}</Text>}
                  <Text style={styles.stopLeg}>{routeStopLegLabel(entry)}</Text>
                </View>
              </Pressable>
            );
          })}
          {!stops.length && (
            <Text>
              Diese Tour hat noch keine Stationen. Im Editor kannst du Start und
              Ziel hinzufügen.
            </Text>
          )}
          {description && (
            <Text style={{ marginTop: 12, color: "#596553" }}>
              {description}
            </Text>
          )}
          {(route.groupSize ?? 1) > 1 && (
            <Text style={{ marginTop: 12, color: "#596553" }}>
              {route.newStampCountForUser ?? 0} neue Stempel für dich ·{" "}
              {route.groupSize} Personen
            </Text>
          )}
        </ScrollView>
      </Animated.View>
      <View
        testID="tour-sheet-footer"
        onLayout={(event) => setFooter(event.nativeEvent.layout.height)}
        style={{
          position: "absolute",
          bottom: 0,
          left: 0,
          right: 0,
          paddingHorizontal: 22,
          paddingVertical: 12,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderColor: "#edf0e9",
          backgroundColor: "#fff",
          gap: 6,
        }}
      >
        {notification && (
          <Text
            accessibilityLiveRegion="polite"
            style={{ color: "#2e6b4b", fontSize: 12 }}
          >
            {notification}
          </Text>
        )}
        {error && (
          <Text accessibilityRole="alert" style={{ color: "#ac3427" }}>
            {error}
          </Text>
        )}
        <PlannerButton
          title={primaryLabel}
          onPress={onPrimary}
          disabled={disabled || busy}
          loading={busy}
        />
        {onSecondary && (
          <Pressable
            accessibilityRole="button"
            onPress={onSecondary}
            style={{
              minHeight: 44,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ color: "#2e6b4b" }}>{secondaryLabel}</Text>
          </Pressable>
        )}
        {onParameters && (
          <Pressable
            accessibilityRole="button"
            onPress={onParameters}
            style={{
              minHeight: 44,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ color: "#2e6b4b" }}>{parametersLabel}</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stopRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: "#d7dfd3",
  },
  orderBadge: {
    minWidth: 32,
    marginTop: 1,
    borderRadius: 999,
    backgroundColor: ROUTE_ORDER_BADGE_COLOR,
    paddingHorizontal: 7,
    paddingVertical: 3,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
  },
  orderBadgeLabel: { color: "#f5f3ee", fontSize: 12, lineHeight: 15, fontWeight: "700" },
  stopTitle: { fontSize: 14, lineHeight: 19, color: "#1e2a1e", fontWeight: "600" },
  stopMeta: { fontSize: 12, lineHeight: 16, color: "#596553", marginTop: 2 },
  stopLeg: { fontSize: 12, lineHeight: 16, color: "#4d6d56", marginTop: 2 },
  arrow: {
    width: 56,
    height: 48,
    borderRadius: 13,
    backgroundColor: BuddyColors.secondary,
    alignItems: "center",
    justifyContent: "center",
  },
  disabled: { opacity: 0.35 },
  chevron: { fontSize: 32, lineHeight: 36, color: BuddyColors.onSecondary },
  position: {
    flexShrink: 1,
    textAlign: "center",
    fontSize: 16,
    fontWeight: "600",
    color: BuddyColors.titleText,
  },
});
