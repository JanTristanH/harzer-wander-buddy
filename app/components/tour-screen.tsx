import React, { useState } from "react";
import Feather from "@expo/vector-icons/Feather";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  Linking, Share, Modal, Pressable, StyleSheet, Text, useWindowDimensions, View,
} from "react-native";
import { DialogBackdrop, dialogSurface } from "@/components/ui/dialog-backdrop";
import {
  buildGoogleMapsDirectionsUrl,
  buildTourShareUrl,
} from "@/lib/tour-links";
import { SafeAreaView } from "@/components/safe-area";
import { useOpenTab } from '@/hooks/use-open-tab';
import { themedStyles, useTheme } from '@/hooks/use-theme';
import { TourGpxExport } from "@/components/tour-gpx-export";
import { GroupSelector } from "@/components/group-selector";
import { SignInRequiredScreen } from "@/components/auth-locked-state";
import { BuddyBackdrop, BuddyBackground } from "@/components/page-shell";
import { TourExperience } from "@/components/tour-experience";
import { TOUR_PAGE_MAX_WIDTH, TourHeader } from "@/components/tour-header";
import {
  useTourDetailQuery,
  usePointsOfInterestQuery,
  useDeleteTourMutation,
} from "@/lib/queries";
import { useAuth, useIdTokenClaims } from "@/lib/auth";
import { triggerHaptic } from "@/lib/haptics-preferences";
import { useHikingGroup } from "@/lib/hiking-group";
import { getTourCreator, normalizeUserId } from "@/lib/tour-creator";
import { routeStops } from "@/lib/tour-automation";
import { isSingleStopPath, isStartPin, START_PIN_PRIVACY } from "@/lib/start-pin";
import { confirmAction, showMessage } from "@/lib/confirm-action";
import { handTourToKomoot, komootDrivingNote, komootTexts } from "@/lib/komoot";
import type { HikingRouteResult } from "@/lib/api";
export default function TourScreen({ Editor }: { Editor: React.ComponentType }) {
  const params = useLocalSearchParams<{ id?: string; edit?: string }>();
  return params.edit === "1" || params.edit === "true" ? (
    <Editor />
  ) : (
    <SavedTour key={params.id} id={String(params.id ?? "")} />
  );
}
function SavedTour({ id }: { id: string }) {
  const colors = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const openTab = useOpenTab();
  const { width, fontScale } = useWindowDimensions();
  const { isAuthenticated, canPerformWrites, currentUserProfile } = useAuth();
  const sub = useIdTokenClaims<{ sub?: string }>()?.sub;
  const group = useHikingGroup();
  const { data, error, isFetching } = useTourDetailQuery(id, {
    groupUserIds: group.groupUserIds,
  });
  const { data: points = [] } = usePointsOfInterestQuery();
  const remove = useDeleteTourMutation(id);
  const [menu, setMenu] = useState(false),
    [confirm, setConfirm] = useState(false),
    [notice, setNotice] = useState(""),
    [handingOver, setHandingOver] = useState(false);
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
      <BuddyBackground>
        <TourHeader title="Deine Tour" backLabel="Zurück zu Touren" onBack={goBack} />
        <View style={{ flex: 1, justifyContent: "center", padding: 24 }}>
          <Text style={{ color: colors.ink('#000000') }}>{error ? "Tour nicht gefunden." : "Tour wird geladen …"}</Text>
        </View>
      </BuddyBackground>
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
    elevationIncomplete: t.elevationIncomplete,
  };
  const own = Boolean(sub && t.createdBy === sub);
  const startsAtPin = data.path.some(({ travelTime }) => isStartPin(travelTime?.fromPoi));
  // The pin can be a home address and stays out of the link; Google starts at the current position anyway.
  const locations = routeStops(route, points)
    .filter((p) => !isStartPin(p.ID))
    .filter(
      (p) => typeof p.latitude === "number" && typeof p.longitude === "number",
    )
    .map((p) => `${p.latitude},${p.longitude}`);
  // Navigation would silently skip the stops of a leg without route data.
  const incomplete = data.path.some((leg) => !leg.travelTime);
  const url = incomplete ? undefined : buildGoogleMapsDirectionsUrl(locations);
  const hasWalk = !isSingleStopPath(data.path);
  const navigateLabel = startsAtPin ? "Zu den Stationen navigieren" : "Ganze Tour starten";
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
  const komoot = komootTexts();
  const handOver = async () => {
    setNotice("");
    setHandingOver(true);
    try {
      await handTourToKomoot(t.name, data.path);
      setNotice(komoot.next);
    } catch (error) {
      showMessage("Übergabe an Komoot nicht möglich", error instanceof Error ? error.message : "Bitte versuche es erneut.");
    } finally {
      setHandingOver(false);
    }
  };
  const startHandOver = () => {
    if (!startsAtPin) return void handOver();
    confirmAction({
      title: "Stecknadel mit übergeben?",
      message: "Die Datei enthält auch deine Stecknadel. Achte darauf, wer die Tour in Komoot sehen kann.",
      confirmText: "Übergeben",
      onConfirm: () => void handOver(),
    });
  };
  const navigate = () => {
    if (url)
      void Linking.openURL(url).catch(() =>
        setNotice("Die Navigation konnte nicht geöffnet werden."),
      );
  };
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: colors.fill('#f5f3ee') }}>
      <BuddyBackdrop />
      <View
        style={{ flex: 1, maxWidth: TOUR_PAGE_MAX_WIDTH, width: "100%", alignSelf: "center" }}
      >
        <TourHeader title="Deine Tour" backLabel="Zurück zu Touren" onBack={goBack}>
          <GroupSelector />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Tour teilen"
            onPress={shareTour}
            style={styles.shareButton}
          >
            <Feather color={colors.buddy.onSecondary} name="share-2" size={14} />
            {width >= 430 * fontScale && (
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
            <Feather name="more-horizontal" size={22} color={colors.buddy.link} />
          </Pressable>
        </TourHeader>
        <TourExperience
          route={route}
          points={points}
          title={t.name}
          creator={getTourCreator(t, normalizeUserId(sub), currentUserProfile)}
          primaryLabel={hasWalk ? komoot.action : url ? navigateLabel : "Zurück zu Touren"}
          onPrimary={hasWalk ? startHandOver : url ? navigate : goBack}
          // A refetch after an edit may still show the previous route.
          busy={handingOver || isFetching}
          description={[
            startsAtPin && `${START_PIN_PRIVACY} Auch die Navigation führt nur zu den Stationen. Die Datei für Komoot und der GPX-Export enthalten den ganzen Weg mit der Stecknadel.`,
            hasWalk && komoot.description,
            komootDrivingNote(data.path),
          ].filter(Boolean).join(" ")}
          parametersLabel="Tour bearbeiten"
          parametersDisabled={!canPerformWrites}
          onParameters={own ? () => router.setParams({ edit: "1" }) : undefined}
          notification={notice}
          error={
            remove.error
              ? "Die Tour konnte nicht gelöscht werden."
              : incomplete
                ? "Für mindestens einen Abschnitt fehlen die Wegdaten. Die Tour wird deshalb unvollständig angezeigt."
                : undefined
          }
          secondaryLabel={navigateLabel}
          onSecondary={hasWalk && url ? navigate : undefined}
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
              justifyContent: "center",
              alignItems: "center",
              padding: 24,
            }}
          >
            <DialogBackdrop />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Touraktionen schließen"
              style={StyleSheet.absoluteFill}
              onPress={closeMenu}
            />
            <View
              style={{
                ...dialogSurface(colors),
                padding: 24,
                borderRadius: 24,
                width: "100%",
                maxWidth: 350,
                gap: 12,
              }}
            >
              <Text
                style={{ fontSize: 21, fontWeight: "700", color: colors.ink('#1e2a1e') }}
              >
                {confirm ? "Tour löschen?" : "Touraktionen"}
              </Text>
              {confirm ? (
                <>
                  <Text style={{ lineHeight: 22, color: colors.ink('#596553') }}>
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
                      void triggerHaptic('deleteConfirmed');
                      void remove
                        .mutateAsync()
                        .then(() => openTab("/(tabs)/tours", { replace: true }))
                        .catch(() => {
                          void triggerHaptic('error');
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
  const colors = useTheme();
  const styles = useStyles();
  const color = danger ? colors.buddy.error : colors.buddy.icon;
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

const useStyles = themedStyles((colors) => ({
  shareButton: {
    minWidth: 48,
    minHeight: 48,
    paddingHorizontal: 10,
    borderRadius: 24,
    backgroundColor: colors.buddy.secondary,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 6,
  },
  shareLabel: { color: colors.buddy.onSecondary, fontSize: 12, fontWeight: "700" },
  action: {
    minHeight: 48,
    paddingHorizontal: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
}));
