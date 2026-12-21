import React, { useState } from "react";
import Feather from "@expo/vector-icons/Feather";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  Linking, Share, Modal, Pressable, StyleSheet, Text, useWindowDimensions, View,
} from "react-native";
import {
  buildGoogleMapsDirectionsUrl,
  buildTourShareUrl,
} from "@/lib/tour-links";
import { SafeAreaView } from "react-native-safe-area-context";
import { BuddyColors } from "@/constants/theme";
import { TourGpxExport } from "@/components/tour-gpx-export";
import { GroupSelector } from "@/components/group-selector";
import { SignInRequiredScreen } from "@/components/auth-locked-state";
import { TourExperience } from "@/components/tour-experience";
import {
  useTourDetailQuery,
  usePointsOfInterestQuery,
  useDeleteTourMutation,
} from "@/lib/queries";
import { useAuth, useIdTokenClaims } from "@/lib/auth";
import { useHikingGroup } from "@/lib/hiking-group";
import { getTourCreator, normalizeUserId } from "@/lib/tour-creator";
import { routeStops } from "@/lib/tour-automation";
import type { HikingRouteResult } from "@/lib/api";
export default function TourScreen({ Editor }: { Editor: React.ComponentType }) {
  const params = useLocalSearchParams<{ id?: string; edit?: string }>();
  return params.edit === "1" || params.edit === "true" ? (
    <Editor />
  ) : (
    <SavedTour id={String(params.id ?? "")} />
  );
}
function SavedTour({ id }: { id: string }) {
  const router = useRouter();
  const { width, fontScale } = useWindowDimensions();
  const { isAuthenticated, canPerformWrites } = useAuth();
  const sub = useIdTokenClaims<{ sub?: string }>()?.sub;
  const group = useHikingGroup();
  const { data, error, isFetching } = useTourDetailQuery(id, {
    groupUserIds: group.groupUserIds,
  });
  const { data: points = [] } = usePointsOfInterestQuery();
  const remove = useDeleteTourMutation(id);
  const [menu, setMenu] = useState(false),
    [confirm, setConfirm] = useState(false),
    [notice, setNotice] = useState("");
  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace("/tours" as never);
  };
  if (!isAuthenticated)
    return (
      <SignInRequiredScreen
        fallbackHref="/(tabs)/tours"
        showBack
        title="Tour ansehen"
        body="Melde dich an, um diese Tour anzusehen."
        onSignIn={() => router.push("/login" as never)}
      />
    );
  if (!data)
    return (
      <View
        style={{
          flex: 1,
          justifyContent: "center",
          padding: 24,
          backgroundColor: "#f5f3ee",
        }}
      >
        <Text>{error ? "Tour nicht gefunden." : "Tour wird geladen …"}</Text>
        <Pressable
          accessibilityRole="button"
          onPress={goBack}
        >
          <Text>Zurück zu Touren</Text>
        </Pressable>
      </View>
    );
  const t = data.tour;
  const route: HikingRouteResult = {
    id: t.ID,
    path: data.path,
    stampCount: t.stampCount,
    newStampCountForUser: t.newStampCountForUser,
    distance: t.distance,
    duration: t.duration,
    groupSize: group.groupUserIds.length || 1,
    averageGroupStampings: t.averageGroupStampings,
    idListTravelTimes: t.idListTravelTimes,
    matchingStampCount: t.newStampCountForUser ?? 0,
    totalElevationGain: t.totalElevationGain,
    totalElevationLoss: t.totalElevationLoss,
  };
  const own = Boolean(sub && t.createdBy === sub);
  const locations = routeStops(route, points)
    .filter(
      (p) => typeof p.latitude === "number" && typeof p.longitude === "number",
    )
    .map((p) => `${p.latitude},${p.longitude}`);
  const url = buildGoogleMapsDirectionsUrl(locations);
  const closeMenu = () => {
    setMenu(false);
    setConfirm(false);
  };
  const shareTour = () => {
    const url = buildTourShareUrl(id, t.name);
    void Share.share({
      title: t.name,
      message: `${t.name}\n${url}`,
      url,
    }).catch(() => setNotice("Die Tour konnte nicht geteilt werden."));
  };
  const navigate = () => {
    if (url)
      void Linking.openURL(url).catch(() =>
        setNotice("Die Navigation konnte nicht geöffnet werden."),
      );
  };
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "#f5f3ee" }}>
      <View
        style={{ flex: 1, maxWidth: 720, width: "100%", alignSelf: "center" }}
      >
        <View
          style={{
            minHeight: 52,
            flexDirection: "row",
            alignItems: "center",
            paddingHorizontal: 4,
            gap: 4,
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Zurück zu Touren"
            onPress={goBack}
            style={{
              width: 44,
              height: 48,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Feather name="chevron-left" size={24} color="#2e6b4b" />
          </Pressable>
          <Text
            style={{
              fontSize: 18,
              fontWeight: "700",
              color: "#1e2a1e",
              flex: 1,
            }}
          >
            Deine Tour
          </Text>
          <GroupSelector />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Tour teilen"
            onPress={shareTour}
            style={styles.shareButton}
          >
            <Feather color="#3a4f84" name="share-2" size={14} />
            {width >= 360 * fontScale && (
              <Text style={styles.shareLabel}>Teilen</Text>
            )}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Touraktionen"
            onPress={() => {
              setConfirm(false);
              setMenu(true);
            }}
            style={{
              width: 40,
              height: 48,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Feather name="more-horizontal" size={22} color="#2e6b4b" />
          </Pressable>
        </View>
        <TourExperience
          route={route}
          points={points}
          title={t.name}
          creator={getTourCreator(t, normalizeUserId(sub))}
          creatorPicture={t.createdByPicture}
          disabled={own && !canPerformWrites}
          primaryLabel={
            own
              ? "Tour bearbeiten"
              : url
                ? "Ganze Tour starten"
                : "Zurück zu Touren"
          }
          notification={notice}
          error={
            remove.error ? "Die Tour konnte nicht gelöscht werden." : undefined
          }
          secondaryLabel={own && url ? "Ganze Tour starten" : undefined}
          onSecondary={own && url ? navigate : undefined}
          onPrimary={() =>
            own
              ? router.setParams({ edit: "1" })
              : url
                ? navigate()
                : goBack()
          }
        />
        <Modal
          transparent
          visible={menu}
          animationType="fade"
          onRequestClose={closeMenu}
        >
          <View
            accessibilityViewIsModal
            style={{
              flex: 1,
              backgroundColor: "rgba(20,35,24,.35)",
              justifyContent: "center",
              alignItems: "center",
              padding: 24,
            }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Touraktionen schließen"
              style={StyleSheet.absoluteFill}
              onPress={closeMenu}
            />
            <View
              style={{
                backgroundColor: "#fff",
                padding: 24,
                borderRadius: 24,
                width: "100%",
                maxWidth: 350,
                gap: 12,
              }}
            >
              <Text
                style={{ fontSize: 21, fontWeight: "700", color: "#1e2a1e" }}
              >
                {confirm ? "Tour löschen?" : "Touraktionen"}
              </Text>
              {confirm ? (
                <>
                  <Text style={{ lineHeight: 22, color: "#596553" }}>
                    „{t.name}“ wird aus deinen gespeicherten Touren entfernt.
                  </Text>
                  <Action
                    icon="trash-2"
                    label={
                      remove.isPending
                        ? "Wird gelöscht …"
                        : "Tour endgültig löschen"
                    }
                    danger
                    disabled={remove.isPending}
                    onPress={() => {
                      void remove
                        .mutateAsync()
                        .then(() => router.replace("/tours" as never))
                        .catch(() => {
                          setMenu(false);
                        });
                    }}
                  />
                </>
              ) : (
                <>
                  {own && canPerformWrites && (
                    <Action
                      icon="edit-2"
                      label="Tour bearbeiten"
                      onPress={() => {
                        setMenu(false);
                        router.setParams({ edit: "1" });
                      }}
                    />
                  )}
                  <TourGpxExport
                    name={t.name}
                    path={data.path}
                    disabled={isFetching}
                    onExported={closeMenu}
                    renderTrigger={(open, disabled) => (
                      <Action
                        icon="download"
                        label="Als GPX exportieren"
                        accessibilityLabel="Tour als GPX exportieren"
                        disabled={disabled}
                        onPress={open}
                      />
                    )}
                  />
                  {own && canPerformWrites && (
                    <Action
                      icon="trash-2"
                      label="Tour löschen"
                      danger
                      onPress={() => setConfirm(true)}
                    />
                  )}
                </>
              )}
              <Action icon="x" label="Abbrechen" onPress={closeMenu} />
            </View>
          </View>
        </Modal>
      </View>
    </SafeAreaView>
  );
}
function Action({
  icon,
  accessibilityLabel,
  label,
  onPress,
  danger,
  disabled,
}: {
  icon: React.ComponentProps<typeof Feather>["name"];
  accessibilityLabel?: string;
  label: string;
  onPress: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  const color = danger ? BuddyColors.error : BuddyColors.icon;
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      accessibilityState={{ disabled: Boolean(disabled) }}
      style={[styles.action, disabled && { opacity: 0.5 }]}
    >
      <Feather name={icon} size={18} color={color} />
      <Text
        style={{
          flexShrink: 1,
          fontSize: 16,
          color,
          fontWeight: "600",
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  shareButton: {
    minWidth: 48,
    minHeight: 48,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: "#edf2fc",
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 6,
  },
  shareLabel: { color: "#3a4f84", fontSize: 12, fontWeight: "700" },
  action: {
    minHeight: 48,
    paddingHorizontal: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
});
