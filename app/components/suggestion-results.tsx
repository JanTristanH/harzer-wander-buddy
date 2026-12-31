import { useSteadyConnectivity } from "@/lib/connectivity";
import Feather from "@expo/vector-icons/Feather";
import { useRouter, type Href } from "expo-router";
import React from "react";
import { Pressable, View } from "react-native";
import { SafeAreaView } from "@/components/safe-area";
import { TourExperience } from "@/components/tour-experience";
import { TOUR_PAGE_MAX_WIDTH, TourHeader } from "@/components/tour-header";
import { useOpenTab } from '@/hooks/use-open-tab';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from "@/lib/auth";
import { triggerHaptic } from "@/lib/haptics-preferences";
import { usePointsOfInterestQuery } from "@/lib/queries";
import { routeName, routeStopEntries, suggestionNote } from "@/lib/tour-automation";
import {
  useTourSuggestions,
  type TourSuggestions,
} from "@/lib/tour-suggestions";
import {
  clearGuestTourSuggestions,
  rememberGuestTourSelection,
} from "@/lib/guest-tour-suggestions";
import { clearOnboardingPlanDraft } from "@/lib/onboarding-plan-draft";
import { AccountRequiredDialog } from "@/components/account-required-dialog";
import { BuddyBackdrop } from "@/components/page-shell";
import { ApproachNote } from "@/components/premium-hints";
import { providersForPlatform } from "@/lib/apple-auth";
import { appConfig } from "@/lib/config";

// Why a guest signs in: to save the round, or after skipping it.
export type GuestSignIn = "save" | "skip";

export async function discardGuestRound() {
  await clearGuestTourSuggestions().catch(() => {});
  await clearOnboardingPlanDraft().catch(() => {});
}

export function SuggestionResults({
  suggestions,
  index,
  onSelect,
  onBack,
  onParameters,
  fromOnboarding = false,
  autoSave = false,
  onLeave: leaveFlow,
  onFinish,
  providerStarted = null,
  onProviderStarted,
}: {
  suggestions: TourSuggestions;
  index: number;
  onSelect: (index: number) => void;
  onBack: () => void;
  onParameters: () => void;
  // The onboarding offers to skip saving instead of changing the parameters.
  fromOnboarding?: boolean;
  // Saves the shown round once, e.g. after a guest signed in to save it.
  autoSave?: boolean;
  // Opens another screen in place of this one; the planner also closes its flow underneath.
  onLeave?: (href: Href) => void;
  // Where to continue after saving or skipping; the tour list by default.
  onFinish?: () => void;
  // A social sign-in started from the dialog. The screen owns it and routes on,
  // because signing in clears the suggestions and unmounts this view.
  providerStarted?: GuestSignIn | null;
  onProviderStarted?: (reason: GuestSignIn | null) => void;
}) {
  const colors = useTheme();
  const router = useRouter();
  const openTab = useOpenTab();
  const onLeave = leaveFlow ?? ((href: Href) => openTab(href, { replace: true }));
  const { save } = useTourSuggestions();
  const { confirmedOffline } = useSteadyConnectivity();
  const { canPerformWrites, isAuthenticated, isLoading, authError, loginWithProvider } = useAuth();
  const providers = appConfig.authMode === "sso" ? providersForPlatform(appConfig.supabaseOAuthProviders) : [];
  // A guest's round from the onboarding is saved after signing in; it is kept until then.
  const guest = !isAuthenticated;
  const finish = () =>
    guest
      ? router.replace("/onboarding" as never)
      : onFinish
        ? onFinish()
        : onLeave("/(tabs)/tours");
  const skipSaving = async () => {
    if (guest) return setAskAccount("skip");
    if (onFinish) onFinish();
    else onLeave("/(tabs)");
  };
  // Why a guest is asked for an account: to save the round, or after skipping it.
  const [askAccount, setAskAccount] = React.useState<GuestSignIn | null>(null);
  const { data: points = [], isPending: loadingPoints } = usePointsOfInterestQuery();
  const route = suggestions.results[index];
  const waitingForName = !route?.suggestedName && loadingPoints;
  const name = route ? routeName(route, points) : "";
  const savedId = route ? suggestions.savedTourIds[route.id] : undefined;
  const autoSaved = React.useRef(false);
  React.useEffect(() => {
    if (!autoSave || waitingForName || guest || !route || savedId || !canPerformWrites || autoSaved.current) return;
    autoSaved.current = true;
    void save
      .mutateAsync({
        route,
        name,
        sessionId: suggestions.sessionId,
      })
      .catch(() => {});
  }, [autoSave, canPerformWrites, guest, name, route, save, savedId, suggestions.sessionId, waitingForName]);
  if (!route) return null;
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: colors.fill('#f5f3ee') }}>
      <BuddyBackdrop />
      <View
        style={{ flex: 1, maxWidth: TOUR_PAGE_MAX_WIDTH, width: "100%", alignSelf: "center" }}
      >
        <TourHeader
          title={(route.groupSize ?? 1) > 1 ? "Eure nächste Runde" : "Deine nächste Runde"}
          backLabel="Vorheriger Schritt"
          onBack={onBack}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Tourenautomatik schließen"
            onPress={finish}
            style={{
              width: 48,
              height: 48,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Feather name="x" size={22} color={colors.buddy.titleText} />
          </Pressable>
        </TourHeader>
        <TourExperience
          route={route}
          points={points}
          index={index}
          total={suggestions.results.length}
          onSelect={(value) => {
            save.reset();
            onSelect(value);
          }}
          description={suggestionNote(suggestions, points, index)}
          note={suggestions.approachRequiresPremium && !guest && !fromOnboarding
            ? <ApproachNote parkingName={routeStopEntries(route, points).find(({ isStart }) => isStart)?.point.name} />
            : undefined}
          primaryLabel={
            guest
              ? "Speichern"
              : savedId
              ? onFinish
                ? "Weiter zum Profil"
                : "Fertig"
              : save.isPending
                ? "Wird gespeichert …"
                : "Als Tour speichern"
          }
          busy={save.isPending}
          disabled={!savedId && (waitingForName || (!guest && !canPerformWrites))}
          error={
            save.error
              ? "Die Tour konnte nicht gespeichert werden. Bitte versuche es erneut."
              : undefined
          }
          notification={savedId ? "In „Meine Touren“ gespeichert" : undefined}
          onParameters={
            savedId
              ? undefined
              : fromOnboarding
                ? () => void skipSaving()
                : onParameters
          }
          parametersDisabled={!fromOnboarding && confirmedOffline}
          parametersLabel={fromOnboarding ? "Keine Tour speichern" : undefined}
          secondaryLabel="Tour bearbeiten"
          onSecondary={
            // A new account finishes its onboarding first; the editor would only lead back there.
            savedId && !onFinish
              ? () =>
                  router.push({
                    pathname: "/tours/[id]",
                    params: { id: savedId, edit: "1" },
                  } as never)
              : undefined
          }
          onPrimary={() => {
            if (guest) return setAskAccount("save");
            if (savedId) return finish();
            void save
              .mutateAsync({
                route,
                name,
                sessionId: suggestions.sessionId,
              })
              .then(() => triggerHaptic("success"), () => triggerHaptic("error"));
          }}
        />
      </View>
      <AccountRequiredDialog
        visible={askAccount !== null}
        onClose={() => setAskAccount(null)}
        {...(askAccount === "skip"
          ? {
              title: "Möchtest du ein Konto anlegen?",
              copy: "Mit einem kostenlosen Konto planst und speicherst du Touren und sammelst deine Stempel.",
              onContinueWithout: () => {
                setAskAccount(null);
                void discardGuestRound().finally(() => onLeave("/(tabs)"));
              },
            }
          : {})}
        providers={providers}
        providerBusy={isLoading}
        error={providerStarted ? authError : null}
        onProvider={(provider) => {
          const reason = askAccount ?? "save";
          // Reopens the chosen proposal after signing in.
          const prepare = reason === "save" ? rememberGuestTourSelection(index, name).catch(() => {}) : Promise.resolve();
          void prepare.finally(() => {
            onProviderStarted?.(reason);
            void loginWithProvider?.(provider);
          });
        }}
        onChoose={(mode) => {
          const reason = askAccount;
          setAskAccount(null);
          // The sign-in page takes over from a cancelled social sign-in.
          onProviderStarted?.(null);
          if (reason === "skip") {
            // The skipped round is not saved after signing in.
            void discardGuestRound().finally(() =>
              router.push({ pathname: "/login", params: { mode } } as never));
            return;
          }
          // Reopens this proposal after signing in; storage errors only lose the selection.
          void rememberGuestTourSelection(index, name)
            .catch(() => {})
            .finally(() => router.push({ pathname: "/login", params: { mode, save: "1" } } as never));
        }}
      />
    </SafeAreaView>
  );
}
