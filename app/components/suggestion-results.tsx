import Feather from "@expo/vector-icons/Feather";
import { useRouter } from "expo-router";
import React from "react";
import { Pressable, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { TourExperience } from "@/components/tour-experience";
import { useAuth } from "@/lib/auth";
import { usePointsOfInterestQuery } from "@/lib/queries";
import { routeName, suggestionNote } from "@/lib/tour-automation";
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
import { appConfig } from "@/lib/config";
export function SuggestionResults({
  suggestions,
  index,
  onSelect,
  onBack,
  onParameters,
  fromOnboarding = false,
  autoSave = false,
  onFinish,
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
  // Where to continue after saving; the tour list by default.
  onFinish?: (saved: boolean) => void;
}) {
  const router = useRouter();
  const { save } = useTourSuggestions();
  const { canPerformWrites, isAuthenticated, isLoading, authError, loginWithProvider } = useAuth();
  const providers = appConfig.authMode === "sso" ? appConfig.supabaseOAuthProviders : [];
  // Set once a social sign-in starts from the dialog; the sign-in page then routes on.
  const [providerStarted, setProviderStarted] = React.useState<"save" | "skip" | null>(null);
  // A guest's round from the onboarding is saved after signing in; it is kept until then.
  const guest = !isAuthenticated;
  const finish = () =>
    guest
      ? router.replace("/onboarding" as never)
      : onFinish
        ? onFinish(!!savedId)
        : router.replace("/tours" as never);
  const discardGuestRound = async () => {
    await clearGuestTourSuggestions().catch(() => {});
    await clearOnboardingPlanDraft().catch(() => {});
  };
  const skipSaving = async () => {
    if (guest) return setAskAccount("skip");
    if (onFinish) onFinish(false);
    else router.replace("/(tabs)" as never);
  };
  // Why a guest is asked for an account: to save the round, or after skipping it.
  const [askAccount, setAskAccount] = React.useState<"save" | "skip" | null>(null);
  const { data: points = [] } = usePointsOfInterestQuery();
  const route = suggestions.results[index];
  const savedId = route ? suggestions.savedTourIds[route.id] : undefined;
  React.useEffect(() => {
    // The sign-in page continues to the onboarding, which saves a kept round.
    if (!providerStarted || !isAuthenticated) return;
    // A skipped round is dropped only once the sign-in worked.
    const ready = providerStarted === "skip" ? discardGuestRound() : Promise.resolve();
    void ready.finally(() => router.replace("/login" as never));
    // discardGuestRound only clears storage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, providerStarted, router]);
  const autoSaved = React.useRef(false);
  React.useEffect(() => {
    if (!autoSave || guest || !route || savedId || !canPerformWrites || autoSaved.current) return;
    autoSaved.current = true;
    void save
      .mutateAsync({
        route,
        name: routeName(route, points, index),
        sessionId: suggestions.sessionId,
      })
      .catch(() => {});
  }, [autoSave, canPerformWrites, guest, index, points, route, save, savedId, suggestions.sessionId]);
  if (!route) return null;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "#f5f3ee" }}>
      <BuddyBackdrop />
      <View
        style={{ flex: 1, maxWidth: 720, width: "100%", alignSelf: "center" }}
      >
        <View
          style={{
            height: 52,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingHorizontal: 4,
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Vorheriger Schritt"
            onPress={onBack}
            style={{
              width: 48,
              height: 48,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Feather name="chevron-left" size={24} color="#2e6b4b" />
          </Pressable>
          <Text style={{ fontSize: 18, fontWeight: "700", color: "#1e2a1e" }}>
            {(route.groupSize ?? 1) > 1
              ? "Eure nächste Runde"
              : "Deine nächste Runde"}
          </Text>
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
            <Feather name="x" size={22} color="#1e2a1e" />
          </Pressable>
        </View>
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
          disabled={!guest && !savedId && !canPerformWrites}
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
          parametersLabel={fromOnboarding ? "Keine Tour speichern" : undefined}
          secondaryLabel="Tour bearbeiten"
          onSecondary={
            savedId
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
                name: routeName(route, points, index),
                sessionId: suggestions.sessionId,
              })
              .catch(() => {});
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
                void discardGuestRound().finally(() => router.replace("/(tabs)" as never));
              },
            }
          : {})}
        providers={providers}
        providerBusy={isLoading}
        error={providerStarted ? authError : null}
        onProvider={(provider) => {
          const reason = askAccount ?? "save";
          // Reopens the chosen proposal after signing in.
          const prepare = reason === "save" ? rememberGuestTourSelection(index).catch(() => {}) : Promise.resolve();
          void prepare.finally(() => {
            setProviderStarted(reason);
            void loginWithProvider?.(provider);
          });
        }}
        onChoose={(mode) => {
          const reason = askAccount;
          setAskAccount(null);
          if (reason === "skip") {
            // The skipped round is not saved after signing in.
            void discardGuestRound().finally(() =>
              router.push({ pathname: "/login", params: { mode } } as never));
            return;
          }
          // Reopens this proposal after signing in; storage errors only lose the selection.
          void rememberGuestTourSelection(index)
            .catch(() => {})
            .finally(() => router.push({ pathname: "/login", params: { mode, save: "1" } } as never));
        }}
      />
    </SafeAreaView>
  );
}
