import * as Location from "expo-location";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import React from "react";
import { AccessibilityInfo, Modal, Platform } from "react-native";
import { useRouter } from "expo-router";
import { MotionPreference } from "@/hooks/motion-preference";
import TourProposalScreen from "@/app/tours/proposal";
import AutomaticTourScreen from "@/app/tours/automatic";
import * as parkingSuggestions from "@/lib/parking-suggestions";
import { HttpStatusError, type PremiumStatus } from "@/lib/api";
import type { TourSuggestions } from "@/lib/tour-suggestions";

let mockFocused = true;
jest.mock("expo-router/react-navigation", () => ({ useIsFocused: () => mockFocused }));
jest.mock("expo-apple-authentication", () => {
  const { Pressable, Text } = jest.requireActual("react-native");
  return {
    AppleAuthenticationButtonStyle: { WHITE_OUTLINE: 1 },
    AppleAuthenticationButtonType: { SIGN_IN: 0, CONTINUE: 1, SIGN_UP: 2 },
    AppleAuthenticationButton: ({ buttonType, onPress }: { buttonType: number; onPress: () => void }) => (
      <Pressable onPress={onPress}><Text>{`Apple-Systembutton ${buttonType}`}</Text></Pressable>
    ),
  };
});
jest.mock("expo-location", () => ({
  Accuracy: { Balanced: 3 },
  getForegroundPermissionsAsync: jest.fn(),
  requestForegroundPermissionsAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
}));
jest.mock("expo-image", () => ({ Image: require("react-native").Image }));

let mockSelectedFriends: string[] = [];
let mockSuggestions: TourSuggestions | undefined;
let mockGenerationError: Error | null = null;
let mockOnboarding: string | undefined;
let mockResume: string | undefined;
let mockLoadingPoints = false;
let mockAutosave: string | undefined;
let mockSession: string | undefined;
let mockCompletedOnboarding = true;
let mockAuthenticated = true;
let mockProviders: string[] = [];
const mockLoginWithProvider = jest.fn();
jest.mock("@/lib/config", () => {
  const actual = jest.requireActual("@/lib/config");
  return {
    ...actual,
    appConfig: new Proxy(actual.appConfig, {
      get: (target, key) => (key === "supabaseOAuthProviders" ? mockProviders : key === "authMode" ? "sso" : target[key]),
    }),
  };
});
let mockOffline = false;
let mockBriefOutage = false;
jest.mock("@/lib/connectivity", () => ({
  useSteadyConnectivity: () => ({ confirmedOffline: mockOffline }),
}));
const mockGenerate = jest.fn();
const mockSave = jest.fn();
const mockOpenTab = jest.fn();
jest.mock("@/hooks/use-open-tab", () => ({ useOpenTab: () => mockOpenTab }));
jest.mock("expo-router", () => {
  const router = { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true, canDismiss: () => true, dismissAll: jest.fn() };
  return { usePreventRemove: () => jest.fn(), useRouter: () => router, useLocalSearchParams: () => ({ onboarding: mockOnboarding, resume: mockResume, autosave: mockAutosave, session: mockSession }) };
});
jest.mock("@/lib/auth", () => ({
  useAuth: () => ({
    isAuthenticated: mockAuthenticated,
    canPerformWrites: mockAuthenticated && !mockBriefOutage && !mockOffline,
    isOffline: mockBriefOutage || mockOffline,
    hasCompletedOnboarding: mockCompletedOnboarding,
    isLoading: false,
    authError: null,
    loginWithProvider: mockLoginWithProvider,
    accessToken: "token",
  }),
}));
let mockPremium: PremiumStatus | undefined;
jest.mock("@/lib/premium", () => ({ usePremiumStatus: () => ({ data: mockPremium }) }));
jest.mock("@/lib/hiking-group", () => ({
  useHikingGroup: () => ({
    isLoading: false,
    selectedFriendIds: mockSelectedFriends,
    selectedMembers: [],
    groupUserIds: ["alice", ...mockSelectedFriends],
  }),
}));
jest.mock("@/components/group-selector", () => ({ GroupSelector: () => null }));
jest.mock("@/components/auth-locked-state", () => ({
  SignInRequiredScreen: ({ title }: { title: string }) => require("react").createElement(require("react-native").Text, null, title),
}));
jest.mock("@/lib/queries", () => ({
  useStampsOverviewQuery: () => ({
    data: {
      stamps: [{
        ID: "stamp",
        number: "17",
        hasVisited: false,
        activeNotices: JSON.stringify([{
          ID: "notice",
          kind: "closure",
          message: "Der Weg ist gesperrt.",
          source: "official",
        }]),
      }],
    },
  }),
  usePointsOfInterestQuery: () => ({
    isPending: mockLoadingPoints,
    data: mockLoadingPoints ? undefined : [
      {
        ID: "p",
        name: "Parkplatz am Wald",
        poiType: "parking",
        latitude: 51.8,
        longitude: 10.6,
      },
      {
        ID: "stamp",
        name: "Am Brocken",
        poiType: "stamp",
        stampNumber: "17",
        latitude: 51.81,
        longitude: 10.61,
      },
    ],
  }),
}));
jest.mock("@/lib/tour-suggestions", () => ({
  useTourSuggestions: () => {
    const [, update] = require("react").useReducer((n: number) => n + 1, 0);
    return {
      suggestions: mockSuggestions,
      generation: { isPending: false, error: mockGenerationError, mutateAsync: mockGenerate },
      save: {
        isPending: false,
        mutateAsync: async (payload: unknown) => {
          const result = await mockSave(payload);
          update();
          return result;
        },
        reset: jest.fn(),
      },
    };
  },
}));
jest.mock("@/components/maps/map-primitives", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    __esModule: true,
    default: React.forwardRef(function MockMap(props: object, _ref: unknown) {
      return React.createElement(View, props);
    }),
    Marker: View,
    Polyline: View,
  };
});

function result(id: string) {
  return {
    id,
    idListTravelTimes: id,
    distance: 1200,
    duration: 2400,
    stampCount: 2,
    matchingStampCount: 2,
    newStampCountForUser: 2,
    groupSize: 1,
    averageGroupStampings: 0,
    totalElevationGain: 30,
    totalElevationLoss: 30,
    path: [
      {
        travelTime_ID: id,
        tour_ID: "",
        rank: 512,
        travelTime: {
          ID: id,
          fromPoi: "p",
          toPoi: "stamp",
          durationSeconds: 2400,
          distanceMeters: 1200,
          elevationGain: 30,
          elevationLoss: 30,
        },
      },
    ],
  };
}

async function chooseStart(next = "Wie viel Zeit hast du?") {
  expect(screen.getByText("Wo startest du?")).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText("Parkplatz suchen"), "Wald");
  // Choosing a start moves on by itself.
  await fireEvent.press(screen.getByText("Parkplatz am Wald"));
  await waitFor(() =>
    expect(screen.getByText(next)).toBeTruthy(),
  );
}

/** The options keep their defaults: "Weiter" is enough. */
async function leaveTimeStep() {
  await fireEvent.press(screen.getByText("Weiter"));
  expect(screen.getByText("Noch Wünsche an die Runde?")).toBeTruthy();
  await leaveOptionsStep();
}

async function leaveOptionsStep() {
  await fireEvent.press(screen.getByText("Weiter"));
  await waitFor(() =>
    expect(screen.getByText("Für wen planst du?")).toBeTruthy(),
  );
}

/** Start, then time or hiking style; outside the onboarding also the options and the group step. */
async function openStepTwo() {
  if (mockOnboarding) {
    await chooseStart("Wie willst du heute wandern?");
    await fireEvent.press(screen.getByRole("radio", { name: /Stempeljagd/ }));
    return;
  }
  await chooseStart();
  await leaveTimeStep();
}

beforeEach(() => {
  mockBriefOutage = false;
  mockOffline = false;
  jest.clearAllMocks();
  mockSelectedFriends = [];
  mockSuggestions = undefined;
  mockGenerationError = null;
  mockPremium = { enabled: false };
  mockOnboarding = undefined;
  mockResume = undefined;
  mockLoadingPoints = false;
  mockAutosave = undefined;
  mockSession = undefined;
  mockProviders = [];
  mockCompletedOnboarding = true;
  mockAuthenticated = true;
  jest
    .spyOn(AccessibilityInfo, "isReduceMotionEnabled")
    .mockResolvedValue(true);
  mockGenerate.mockImplementation(async (parameters) => {
    mockSuggestions = {
      sessionId: "session",
      generatedAt: new Date().toISOString(),
      parameters,
      searchLimited: false,
      savedTourIds: {},
      results: [result("first"), result("second")],
    };
    return mockSuggestions;
  });
  mockSave.mockImplementation(async ({ route }) => {
    mockSuggestions!.savedTourIds[route.id] = `saved-${route.id}`;
    return `saved-${route.id}`;
  });
});

test("asks for the start, the time and the options and keeps the chosen options", async () => {
  await render(<AutomaticTourScreen />);
  expect(screen.queryByText("Wie viel Zeit hast du?")).toBeNull();
  expect(screen.getByRole("button", { name: "Weiter" })).toBeDisabled();
  await chooseStart();
  expect(screen.queryByLabelText("Maximale Gehstrecke")).toBeNull();
  await fireEvent.press(screen.getByText("Weiter"));
  const adjust = (label: string, actionName: "increment" | "decrement") =>
    fireEvent(screen.getByLabelText(label), "accessibilityAction", { nativeEvent: { actionName } });
  expect(screen.getByText("20 km")).toBeTruthy();
  await adjust("Passende Stempel", "decrement");
  expect(screen.getByText("mindestens 1")).toBeTruthy();
  await adjust("Maximale Gehstrecke", "decrement");
  await adjust("Passende Stempel", "increment");
  await fireEvent(screen.getByLabelText("Fahrten zwischen Parkplätzen erlauben"), "valueChange", true);
  await leaveOptionsStep();
  await fireEvent.press(screen.getByRole("button", { name: "Vorheriger Schritt" }));
  expect(screen.getByLabelText("Maximale Gehstrecke").props.accessibilityValue.text).toBe("19 km");
  expect(screen.getByText("mindestens 2")).toBeTruthy();
  await leaveOptionsStep();
  await fireEvent.press(screen.getByText("Touren finden"));
  expect(mockGenerate).toHaveBeenCalledWith(expect.objectContaining({
    maxDistance: 19000,
    minStampCount: 2,
    allowDriveInRoute: true,
    ensureResult: false,
  }));
});

test("skipping the options generates with the defaults", async () => {
  await render(<AutomaticTourScreen />);
  await openStepTwo();
  await fireEvent.press(screen.getByText("Touren finden"));
  expect(mockGenerate).toHaveBeenCalledWith(expect.objectContaining({
    maxDuration: 3600, maxDistance: 20000, minStampCount: 1, allowDriveInRoute: false,
  }));
});

test("defaults to an existing group and allows explicit solo generation without sending friends", async () => {
  mockSelectedFriends = ["bob"];
  await render(<AutomaticTourScreen />);
  await openStepTwo();
  expect(
    screen.getByRole("radio", { name: /Mit Gruppe/ }).props.accessibilityState
      .checked,
  ).toBe(true);
  expect(screen.getByText("Fehlt allen")).toBeTruthy();
  await fireEvent.press(screen.getByText("Nur ich"));
  expect(screen.queryByText("Fehlt allen")).toBeNull();
  await fireEvent.press(screen.getByText("Touren finden"));
  await waitFor(() => expect(mockGenerate).toHaveBeenCalledTimes(1));
  expect(mockGenerate.mock.calls[0][0]).toMatchObject({
    groupFilterStampings: "",
    maxDuration: 3600,
  });
});

test("uses the selected group and missing_all when generating for friends", async () => {
  mockSelectedFriends = ["bob", "charlie"];
  await render(<AutomaticTourScreen />);
  await openStepTwo();
  await fireEvent.press(screen.getByText("Fehlt allen"));
  await fireEvent.press(screen.getByText("Touren finden"));
  await waitFor(() => expect(mockGenerate).toHaveBeenCalledTimes(1));
  expect(mockGenerate.mock.calls[0][0]).toMatchObject({
    groupFilterStampings: "bob,charlie",
    groupMode: "missing_all",
  });
});

test("the onboarding asks for a hiking style instead of the time dial and skips the group question", async () => {
  mockOnboarding = "1";
  mockSelectedFriends = ["bob"];
  await render(<AutomaticTourScreen />);
  await chooseStart("Wie willst du heute wandern?");
  expect(screen.queryByTestId("time-dial")).toBeNull();
  expect(screen.queryByText("Ohne Vorgaben starten")).toBeNull();
  expect(screen.getByRole("button", { name: "Touren finden" })).toBeDisabled();
  await fireEvent.press(screen.getByRole("radio", { name: /Stempeljagd/ }));
  expect(screen.getByText(/Stempeljagd · Parkplatz am Wald · Nur du/)).toBeTruthy();
  expect(screen.queryByText("Für wen")).toBeNull();
  await fireEvent.press(screen.getByText("Touren finden"));
  expect(screen.queryByText("Für wen planst du?")).toBeNull();
  expect(mockGenerate).toHaveBeenCalledWith(expect.objectContaining({
    maxDuration: 7200,
    minStampCount: 2,
    groupFilterStampings: "",
    ensureResult: true,
  }));
});

test("guests from the onboarding plan a solo round and sign in to save it", async () => {
  mockAuthenticated = false;
  mockOnboarding = "1";
  await render(<AutomaticTourScreen />);
  await openStepTwo();
  // The limited onboarding planner has no further options and no car legs.
  expect(screen.queryByText("Optionen")).toBeNull();
  await fireEvent.press(screen.getByText("Touren finden"));
  expect(mockGenerate).toHaveBeenCalledWith(expect.objectContaining({
    maxDuration: 7200,
    minStampCount: 2,
    allowDriveInRoute: false,
    groupFilterStampings: "",
    ensureResult: true,
  }));
  await fireEvent.press(await screen.findByText("Speichern"));
  expect(screen.getByText("Zum Speichern ist ein Konto erforderlich")).toBeTruthy();
  expect(useRouter().push).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText("Registrieren"));
  await waitFor(() => expect(useRouter().push).toHaveBeenCalledWith({ pathname: "/login", params: { mode: "signup", save: "1" } }));
  expect(mockSave).not.toHaveBeenCalled();
});

test("in the onboarding guests can skip saving and are still asked for an account", async () => {
  mockAuthenticated = false;
  mockOnboarding = "1";
  await render(<AutomaticTourScreen />);
  await openStepTwo();
  await fireEvent.press(screen.getByText("Touren finden"));
  expect(await screen.findByText("Keine Tour speichern")).toBeTruthy();
  expect(screen.queryByText("Parameter ändern")).toBeNull();
  await fireEvent.press(screen.getByText("Keine Tour speichern"));
  expect(screen.getByText("Möchtest du ein Konto anlegen?")).toBeTruthy();
  expect(useRouter().replace).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText("Ohne Konto weiter"));
  await waitFor(() => expect(useRouter().replace).toHaveBeenCalledWith("/(tabs)"));
  expect(mockSave).not.toHaveBeenCalled();
});

test("guests who skip saving can still register, without saving the round", async () => {
  mockAuthenticated = false;
  mockOnboarding = "1";
  await render(<AutomaticTourScreen />);
  await openStepTwo();
  await fireEvent.press(screen.getByText("Touren finden"));
  await fireEvent.press(await screen.findByText("Keine Tour speichern"));
  await fireEvent.press(screen.getByText("Registrieren"));
  await waitFor(() => expect(useRouter().push).toHaveBeenCalledWith({ pathname: "/login", params: { mode: "signup" } }));
});

test("autosave of an older guest proposal waits for the catalogue when no title was kept", async () => {
  mockOnboarding = "1";
  mockResume = "1";
  mockAutosave = "1";
  mockCompletedOnboarding = false;
  await mockGenerate({
    maxDepth: 12, maxDuration: 7200, maxDistance: 20000, minStampCount: 2, allowDriveInRoute: false,
    latitudeStart: "51.8", longitudeStart: "10.6", groupFilterStampings: "", groupMode: "missing_any",
  });
  mockLoadingPoints = true;
  await render(<AutomaticTourScreen />);
  expect(mockSave).not.toHaveBeenCalled();
  mockLoadingPoints = false;
  await screen.rerender(<AutomaticTourScreen />);
  await waitFor(() => expect(mockSave).toHaveBeenCalledWith(
    expect.objectContaining({ name: "Bärentour · Am Brocken" })
  ));
});

test("after signing in to save, a new account's round is saved once and the profile follows", async () => {
  mockOnboarding = "1";
  mockResume = "1";
  mockAutosave = "1";
  mockCompletedOnboarding = false;
  await mockGenerate({
    maxDepth: 12, maxDuration: 7200, maxDistance: 20000, minStampCount: 2, allowDriveInRoute: false,
    latitudeStart: "51.8", longitudeStart: "10.6", groupFilterStampings: "", groupMode: "missing_any",
  });
  const name = "Runde · Wolfswarte · 1,2 km";
  mockSuggestions!.results[0].suggestedName = name;
  mockLoadingPoints = true;
  await render(<AutomaticTourScreen />);
  expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ name }));
  expect(await screen.findByText("In „Meine Touren“ gespeichert")).toBeTruthy();
  expect(mockSave).toHaveBeenCalledTimes(1);
  // The editor would only lead back into the unfinished onboarding.
  expect(screen.queryByText("Tour bearbeiten")).toBeNull();
  // Another proposal on screen does not change that a round was saved.
  await fireEvent.press(screen.getByLabelText("Nächster Vorschlag"));
  await fireEvent.press(screen.getByLabelText("Tourenautomatik schließen"));
  expect(useRouter().replace).toHaveBeenCalledWith({ pathname: "/onboarding", params: { profile: "saved" } });
  expect(mockSave).toHaveBeenCalledTimes(1);
});

test.each([
  ["google", "Mit Google fortfahren"],
  ["apple", "Apple-Systembutton 1"],
])("guests can sign up with %s right from the save dialog and keep their round", async (provider, button) => {
  mockAuthenticated = false;
  mockOnboarding = "1";
  mockProviders = ["google", "apple"];
  const view = await render(<AutomaticTourScreen />);
  await openStepTwo();
  await fireEvent.press(screen.getByText("Touren finden"));
  await fireEvent.press(await screen.findByText("Speichern"));
  expect(screen.getByText("Mit E-Mail registrieren")).toBeTruthy();
  await fireEvent.press(screen.getByText(button));
  await waitFor(() => expect(mockLoginWithProvider).toHaveBeenCalledWith(provider));
  expect(useRouter().push).not.toHaveBeenCalled();
  // Signing in clears the query cache first, then switches to the account's empty suggestions.
  mockSuggestions = undefined;
  await view.rerender(<AutomaticTourScreen />);
  expect(screen.queryByText(/keine passende Runde/)).toBeNull();
  mockAuthenticated = true;
  await view.rerender(<AutomaticTourScreen />);
  expect(screen.queryByText(/keine passende Runde/)).toBeNull();
  // The sign-in page routes on to save the kept round.
  await waitFor(() => expect(useRouter().replace).toHaveBeenCalledWith("/login"));
});

test.each(["android", "web"] as const)("the save dialog offers no Apple sign-in on %s", async (os) => {
  mockOnboarding = "1";
  mockAuthenticated = false;
  mockProviders = ["google", "apple"];
  await render(<AutomaticTourScreen />);
  await openStepTwo();
  await fireEvent.press(screen.getByText("Touren finden"));
  const save = await screen.findByText("Speichern");
  const platform = jest.replaceProperty(Platform, "OS", os);
  try {
    await fireEvent.press(save);
    expect(screen.getByText("Mit Google fortfahren")).toBeTruthy();
    expect(screen.queryByText(/Apple/)).toBeNull();
  } finally {
    platform.restore();
  }
});

test("guests outside the onboarding still need to sign in to plan", async () => {
  mockAuthenticated = false;
  await render(<AutomaticTourScreen />);
  expect(screen.getByText("Deine nächste Stempelrunde")).toBeTruthy();
  expect(screen.queryByText("Wie viel Zeit hast du?")).toBeNull();
});

test("after sign-in the chosen guest proposal opens for saving and its parameters stay for replanning", async () => {
  mockOnboarding = "1";
  mockResume = "1";
  await mockGenerate({
    maxDepth: 16, maxDuration: 10800, maxDistance: 12500, minStampCount: 1, allowDriveInRoute: false,
    latitudeStart: "51.8", longitudeStart: "10.6", groupFilterStampings: "", groupMode: "missing_any",
  });
  mockSuggestions!.resumeIndex = 1;
  await render(<AutomaticTourScreen />);
  await fireEvent.press(await screen.findByText("Als Tour speichern"));
  await waitFor(() => expect(mockSave).toHaveBeenCalledTimes(1));
  expect(mockSave.mock.calls[0][0].route.id).toBe("second");
  await fireEvent.press(screen.getByRole("button", { name: "Vorheriger Schritt" }));
  expect(await screen.findByText(/Lange Runde · Dein gewählter Startpunkt · Nur du/)).toBeTruthy();
  expect(screen.getByRole("radio", { name: /Lange Runde/ })).toBeChecked();
  await fireEvent.press(screen.getByText("Touren finden"));
  expect(mockGenerate).toHaveBeenLastCalledWith(expect.objectContaining({
    maxDuration: 10800, maxDistance: 12500, minStampCount: 1, latitudeStart: "51.8", longitudeStart: "10.6",
  }));
});

test("finishing a saved tour returns to the overview without opening the editor", async () => {
  await render(<AutomaticTourScreen />);
  await openStepTwo();
  await fireEvent.press(screen.getByText("Touren finden"));
  await fireEvent.press(await screen.findByText("Als Tour speichern"));
  await fireEvent.press(await screen.findByText("Fertig"));
  expect(useRouter().replace).toHaveBeenCalledWith("/(tabs)/tours");
  expect(useRouter().push).not.toHaveBeenCalled();
  expect(mockSave).toHaveBeenCalledTimes(1);
});

test("saving stays on the screen, every proposal can be saved, and editing requires another tap", async () => {
  await render(<AutomaticTourScreen />);
  await openStepTwo();
  await fireEvent.press(screen.getByText("Touren finden"));
  await waitFor(() =>
    expect(screen.getByText("Vorschlag 1 von 2")).toBeTruthy(),
  );
  mockOffline = true;
  await screen.rerender(<AutomaticTourScreen />);
  expect(screen.getByRole("button", { name: /Parameter ändern/ })).toBeDisabled();
  expect(screen.getByText("Vorschlag 1 von 2")).toBeTruthy();
  mockOffline = false;
  await screen.rerender(<AutomaticTourScreen />);
  expect(screen.getByLabelText("Vorheriger Vorschlag")).toBeDisabled();
  const name = "Bärentour · Am Brocken";
  expect(screen.getByText(name)).toBeTruthy();
  await fireEvent.press(screen.getByText("Als Tour speichern"));
  expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({ name }));
  expect(useRouter().push).not.toHaveBeenCalled();
  expect(screen.getByText("In „Meine Touren“ gespeichert")).toBeTruthy();
  expect(screen.getByText("Fertig")).toBeTruthy();
  expect(screen.queryByText("Parameter ändern")).toBeNull();
  await fireEvent.press(screen.getByLabelText("Nächster Vorschlag"));
  expect(screen.getByText("Vorschlag 2 von 2")).toBeTruthy();
  expect(screen.getByLabelText("Nächster Vorschlag")).toBeDisabled();
  expect(screen.getByText("Parameter ändern")).toBeTruthy();
  expect(screen.queryByText("Tour bearbeiten")).toBeNull();
  expect(screen.getByText("Stationen")).toBeTruthy();
  expect(screen.queryByText("Details und Stationen ansehen")).toBeNull();
  await fireEvent.press(screen.getByText("Als Tour speichern"));
  expect(mockSave.mock.calls.map(([payload]) => payload.route.id)).toEqual([
    "first",
    "second",
  ]);
  expect(useRouter().push).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText("Tour bearbeiten"));
  expect(useRouter().push).toHaveBeenLastCalledWith({
    pathname: "/tours/[id]",
    params: { id: "saved-second", edit: "1" },
  });
});

test("dial adjustment selects custom time and presets remain available", async () => {
  await render(<AutomaticTourScreen />);
  await chooseStart();
  expect(screen.queryByLabelText("Zeitbudget in Minuten")).toBeNull();
  expect(screen.getByText(/Wanderzeit ab Startpunkt/)).toBeTruthy();
  await fireEvent(screen.getByTestId("time-dial"), "accessibilityAction", {
    nativeEvent: { actionName: "decrement" },
  });
  expect(
    screen.getByRole("button", { name: "Eigene" }).props.accessibilityState
      .selected,
  ).toBe(true);
  expect(screen.getByTestId("time-dial").props.accessibilityValue.now).toBe(
    59,
  );
  await fireEvent.press(screen.getByText("3 Std."));
  expect(screen.getByTestId("time-dial").props.accessibilityValue.now).toBe(
    180,
  );
  await leaveTimeStep();
  await fireEvent.press(screen.getByText("Touren finden"));
  expect(mockGenerate.mock.calls[0][0].maxDuration).toBe(10800);
});

test("empty planner results stay empty and offer a relaxed search", async () => {
  mockGenerate.mockImplementation(async (parameters) => {
    mockSuggestions = {
      sessionId: "empty",
      generatedAt: new Date().toISOString(),
      parameters,
      searchLimited: false,
      savedTourIds: {},
      results: [],
    };
    return mockSuggestions;
  });
  await render(<AutomaticTourScreen />);
  await openStepTwo();
  await fireEvent.press(screen.getByText("Touren finden"));
  expect(screen.getByText(/keine passende Runde gefunden/)).toBeTruthy();
  expect(screen.queryByText("Als Tour speichern")).toBeNull();
  mockOffline = true;
  await screen.rerender(<AutomaticTourScreen />);
  expect(screen.getByRole("button", { name: "Trotzdem etwas vorschlagen" })).toBeDisabled();
  mockOffline = false;
  await screen.rerender(<AutomaticTourScreen />);
  // Primary: a relaxed second try; secondary: change the parameters.
  await fireEvent.press(screen.getByText("Trotzdem etwas vorschlagen"));
  await waitFor(() =>
    expect(mockGenerate.mock.calls.at(-1)?.[0].ensureResult).toBe(true),
  );
  // The relaxed search found nothing either: do not offer the same search again.
  expect(await screen.findByText(/Auch mit gelockerten Kriterien wurde keine Runde gefunden/)).toBeTruthy();
  expect(screen.queryByText("Trotzdem etwas vorschlagen")).toBeNull();
  await fireEvent.press(screen.getByText("Parameter ändern"));
  expect(screen.getByTestId("time-dial")).toBeTruthy();
});

test("a failed relaxed search says so and can be tried again", async () => {
  mockGenerate.mockImplementationOnce(async (parameters) => {
    mockSuggestions = {
      sessionId: "empty", generatedAt: new Date().toISOString(), parameters,
      searchLimited: false, savedTourIds: {}, results: [],
    };
  });
  await render(<AutomaticTourScreen />);
  await openStepTwo();
  await fireEvent.press(screen.getByText("Touren finden"));
  mockGenerate.mockImplementationOnce(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    mockGenerationError = new Error("offline");
    throw mockGenerationError;
  });
  await fireEvent.press(await screen.findByText("Trotzdem etwas vorschlagen"));
  expect(await screen.findByText(/konnten nicht berechnet werden/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Trotzdem etwas vorschlagen" })).toBeEnabled();
});

test("an onboarding search without any round leads back to the start and hiking style", async () => {
  mockAuthenticated = false;
  mockOnboarding = "1";
  mockGenerate.mockImplementation(async (parameters) => {
    mockSuggestions = {
      sessionId: "empty", generatedAt: new Date().toISOString(), parameters,
      searchLimited: false, savedTourIds: {}, results: [],
    };
  });
  await render(<AutomaticTourScreen />);
  await openStepTwo();
  await fireEvent.press(screen.getByText("Touren finden"));
  expect(await screen.findByText(/keine passende Runde gefunden/)).toBeTruthy();
  expect(screen.queryByText("Trotzdem etwas vorschlagen")).toBeNull();
  expect(screen.queryByText("Speichern")).toBeNull();
  await fireEvent.press(screen.getByText("Anderen Wandertyp wählen"));
  expect(screen.getByText("Wie willst du heute wandern?")).toBeTruthy();
});

test("the relaxation note follows the shown proposal", async () => {
  mockGenerate.mockImplementation(async (parameters) => {
    mockSuggestions = {
      sessionId: "relaxed", generatedAt: new Date().toISOString(), parameters,
      searchLimited: false, savedTourIds: {},
      relaxation: { stage: 4, reasons: ["longerDuration"], maxDuration: 7200, minStampCount: 1, startDistanceMeters: 0 },
      results: [{ ...result("first"), duration: 5400 }, result("second")],
    };
  });
  await render(<AutomaticTourScreen />);
  await openStepTwo();
  await fireEvent.press(screen.getByText("Touren finden"));
  expect(await screen.findByText(/länger als die gewünschte Zeit/)).toBeTruthy();
  await fireEvent.press(screen.getByLabelText("Nächster Vorschlag"));
  expect(screen.queryByText(/länger als die gewünschte Zeit/)).toBeNull();
});

test("stations open their existing detail page directly from the sheet", async () => {
  await render(<AutomaticTourScreen />);
  await openStepTwo();
  await fireEvent.press(screen.getByText("Touren finden"));
  await fireEvent.press(
    screen.getByRole("button", { name: /^Start A: Parkplatz am Wald, Parkplatz, Startpunkt\. Öffnen$/ }),
  );
  expect(useRouter().push).toHaveBeenLastCalledWith("/parking/p");
  expect(screen.getByLabelText("1 aktuelle Sperrungen oder Hinweise")).toBeTruthy();
  await fireEvent.press(screen.getByRole("button", { name: /^Ziel B: (#\S+ · )?Am Brocken, .*Etappe .*\. Öffnen$/ }));
  expect(useRouter().push).toHaveBeenLastCalledWith("/stamps/stamp");
});

describe("parking suggestions", () => {
  const permission = jest.mocked(Location.getForegroundPermissionsAsync);
  const prompt = jest.mocked(Location.requestForegroundPermissionsAsync);
  const lastKnown = jest.mocked(Location.getLastKnownPositionAsync);
  afterEach(() => { permission.mockReset(); lastKnown.mockReset(); });

  it("lists parking spots as soon as the empty search is focused, without asking for the location", async () => {
    permission.mockResolvedValue({ granted: false, status: "undetermined" } as Location.LocationPermissionResponse);
    await render(<AutomaticTourScreen />);
    expect(screen.queryByText("Parkplatz am Wald")).toBeNull();
    await fireEvent(screen.getByLabelText("Parkplatz suchen"), "focus");
    expect(await screen.findByText("Parkplätze nach Stempelnummer")).toBeTruthy();
    expect(prompt).not.toHaveBeenCalled();
    // On the web a tap blurs the field first; the list has to survive that.
    await fireEvent(screen.getByLabelText("Parkplatz suchen"), "blur");
    await fireEvent.press(screen.getByText("Parkplatz am Wald"));
    expect(await screen.findByText("Wie viel Zeit hast du?")).toBeTruthy();
  });

  it("builds the list once when the position stays unknown and ignores a late one", async () => {
    const build = jest.spyOn(parkingSuggestions, "buildParkingSuggestions");
    permission.mockResolvedValue({ granted: true, status: "granted" } as Location.LocationPermissionResponse);
    let resolvePosition: (position: Location.LocationObject) => void = () => {};
    lastKnown.mockReturnValue(new Promise((resolve) => { resolvePosition = resolve; }));
    await render(<AutomaticTourScreen />);
    await fireEvent(screen.getByLabelText("Parkplatz suchen"), "focus");
    expect(screen.getByText("Parkplätze werden geladen …")).toBeTruthy();
    expect(build).not.toHaveBeenCalled();
    expect(await screen.findByText("Parkplätze nach Stempelnummer", {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.queryByText("Parkplätze werden geladen …")).toBeNull();
    await act(async () => resolvePosition({ coords: { latitude: 51.81, longitude: 10.6 } } as Location.LocationObject));
    expect(screen.getByText("Parkplätze nach Stempelnummer")).toBeTruthy();
    expect(build).toHaveBeenCalledTimes(1);
    build.mockRestore();
  });

  it("reads the position only once when the map is closed again before it is known", async () => {
    permission.mockResolvedValue({ granted: true, status: "granted" } as Location.LocationPermissionResponse);
    let resolvePosition: (position: Location.LocationObject) => void = () => {};
    lastKnown.mockReturnValue(new Promise((resolve) => { resolvePosition = resolve; }));
    await render(<AutomaticTourScreen />);
    await fireEvent.press(screen.getByRole("button", { name: "Parkplätze auf der Karte zeigen" }));
    await fireEvent.press(screen.getByRole("button", { name: "Karte ausblenden" }));
    await fireEvent(screen.getByLabelText("Parkplatz suchen"), "focus");
    expect(screen.getByText("Parkplätze werden geladen …")).toBeTruthy();
    await act(async () => resolvePosition({ coords: { latitude: 51.81, longitude: 10.6 } } as Location.LocationObject));
    expect(await screen.findByText("Parkplätze nach Entfernung")).toBeTruthy();
    expect(permission).toHaveBeenCalledTimes(1);
  });

  it("starts at a parking spot chosen on the enlarged map", async () => {
    permission.mockResolvedValue({ granted: false, status: "undetermined" } as Location.LocationPermissionResponse);
    await render(<AutomaticTourScreen />);
    await fireEvent.press(screen.getByRole("button", { name: "Parkplätze auf der Karte zeigen" }));
    await fireEvent.press(await screen.findByRole("button", { name: "Parkplatzkarte vergrößern" }));
    expect(screen.queryByText("Hier starten")).toBeNull();
    await fireEvent.press(screen.getByLabelText(/^Parkplatz am Wald, Nächster Stempel: 17 /));
    await fireEvent.press(screen.getByText("Hier starten"));
    expect(await screen.findByText("Wie viel Zeit hast du?")).toBeTruthy();
    expect(prompt).not.toHaveBeenCalled();
  });

  it("sorts by distance when the location was already granted", async () => {
    permission.mockResolvedValue({ granted: true, status: "granted" } as Location.LocationPermissionResponse);
    lastKnown.mockResolvedValue({ coords: { latitude: 51.81, longitude: 10.6 } } as Location.LocationObject);
    await render(<AutomaticTourScreen />);
    await fireEvent(screen.getByLabelText("Parkplatz suchen"), "focus");
    expect(await screen.findByText("Parkplätze nach Entfernung")).toBeTruthy();
    expect(screen.getByText(/^1,1 km Luftlinie/)).toBeTruthy();
    expect(prompt).not.toHaveBeenCalled();
  });
});

describe("Buddy playback", () => {
  const planner = () => (
    <MotionPreference.Provider value={false}>
      <AutomaticTourScreen />
    </MotionPreference.Provider>
  );

  beforeEach(() => { jest.useFakeTimers(); });
  afterEach(() => {
    mockFocused = true;
    jest.useRealTimers();
  });

  async function generate() {
    await render(planner());
    await openStepTwo();
    await act(async () => fireEvent.press(screen.getByText("Touren finden")));
  }

  test("a fast response waits for one loop from display", async () => {
    await generate();
    await act(() => jest.advanceTimersByTime(300));
    await fireEvent(screen.getByLabelText(/Buddy schaut/), "display");
    await act(() => jest.advanceTimersByTime(3999));
    expect(screen.getByText(/Buddy plant/)).toBeTruthy();
    await act(() => jest.advanceTimersByTime(1));
    expect(screen.getByText("Vorschlag 1 von 2")).toBeTruthy();
  });

  test("the onboarding shows a fast response without waiting for the loop", async () => {
    mockOnboarding = "1";
    await generate();
    expect(screen.getByText("Vorschlag 1 von 2")).toBeTruthy();
  });

  test("changing the parameters after a relaxed search does not replay the loading screen", async () => {
    const found = mockGenerate.getMockImplementation()!;
    mockGenerate.mockImplementationOnce(async (parameters) => {
      await found(parameters);
      mockSuggestions = { ...mockSuggestions!, results: [] };
    });
    const finishLoading = async () => {
      await fireEvent(screen.getByLabelText(/Buddy schaut/), "display");
      await act(() => jest.advanceTimersByTime(4000));
    };
    await generate();
    await finishLoading();
    await fireEvent.press(screen.getByText("Trotzdem etwas vorschlagen"));
    await finishLoading();
    expect(screen.getByText("Vorschlag 1 von 2")).toBeTruthy();
    await fireEvent.press(screen.getByText("Parameter ändern"));
    expect(screen.queryByText(/Buddy plant/)).toBeNull();
    expect(screen.getByTestId("time-dial")).toBeTruthy();
  });

  test("a slow response needs no additional loop", async () => {
    let finish!: () => void;
    mockGenerate.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
    await generate();
    await fireEvent(screen.getByLabelText(/Buddy schaut/), "display");
    await act(() => jest.advanceTimersByTime(4500));
    expect(screen.getByText(/Buddy plant/)).toBeTruthy();
    await act(async () => finish());
    expect(screen.getByText(/keine passende Runde/)).toBeTruthy();
  });

  test("generation errors immediately return to the parameters", async () => {
    mockGenerate.mockRejectedValueOnce(new Error("offline"));
    await generate();
    expect(screen.queryByText(/Buddy plant/)).toBeNull();
    expect(screen.getByText("Für wen planst du?")).toBeTruthy();
  });

  test("a failed image does not delay a successful response", async () => {
    await generate();
    await fireEvent(screen.getByLabelText(/Buddy schaut/), "error");
    expect(screen.getByText("Vorschlag 1 von 2")).toBeTruthy();
  });

  test("dismissing the modal ignores a late response", async () => {
    let finish!: () => void;
    mockGenerate.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
    await generate();
    await fireEvent(screen.container.queryAll((node) => Boolean(node.props.onRequestClose))[0], "requestClose");
    await act(async () => finish());
    await act(() => jest.advanceTimersByTime(5000));
    expect(screen.getByText("Für wen planst du?")).toBeTruthy();
    expect(screen.queryByText(/Buddy plant/)).toBeNull();
  });

  test("leaving the screen cancels the transition", async () => {
    await generate();
    await fireEvent(screen.getByLabelText(/Buddy schaut/), "display");
    mockFocused = false;
    await screen.rerender(planner());
    await act(() => jest.advanceTimersByTime(5000));
    mockFocused = true;
    await screen.rerender(planner());
    expect(screen.getByText("Für wen planst du?")).toBeTruthy();
  });
});

test.each([true, false])("keeps the plan through an outage (authenticated=%s)", async (authenticated) => {
  mockAuthenticated = authenticated;
  if (!authenticated) mockOnboarding = "1";
  await render(<AutomaticTourScreen />);
  await openStepTwo();
  const calculate = () => screen.getByRole("button", { name: "Touren finden" });
  expect(calculate()).toBeEnabled();
  mockBriefOutage = true;
  await screen.rerender(<AutomaticTourScreen />);
  expect(calculate()).toBeEnabled();
  mockBriefOutage = false;
  mockOffline = true;
  await screen.rerender(<AutomaticTourScreen />);
  expect(calculate()).toBeDisabled();
  await fireEvent.press(calculate());
  expect(mockGenerate).not.toHaveBeenCalled();
  mockOffline = false;
  await screen.rerender(<AutomaticTourScreen />);
  await fireEvent.press(calculate());
  expect(mockGenerate).toHaveBeenCalledTimes(1);
});

test("an expired suggestion only offers replanning once back online", async () => {
  mockOffline = true;
  await render(<TourProposalScreen />);
  expect(screen.getByText("Vorschlag nicht mehr verfügbar")).toBeTruthy();
  expect(screen.getByText("Nur mit Internetverbindung")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Touren finden" })).toBeDisabled();
  mockOffline = false;
  await screen.rerender(<TourProposalScreen />);
  await fireEvent.press(screen.getByRole("button", { name: "Touren finden" }));
  expect(useRouter().replace).toHaveBeenCalledWith("/tours/automatic");
});

describe("Premium", () => {
  const free: PremiumStatus = { enabled: true, premium: false, unconfirmed: false, limit: 5, remaining: 3 };
  const approachNote = /Mit Premium siehst du auch die Autofahrt/;
  const withoutApproach = () => {
    mockSession = "session";
    mockSuggestions = {
      sessionId: "session", generatedAt: new Date().toISOString(), parameters: {} as TourSuggestions["parameters"],
      searchLimited: false, savedTourIds: {}, results: [result("first")], approachRequiresPremium: true,
    };
  };

  test("the free searches are named before the search and Premium is one tap away", async () => {
    mockPremium = free;
    await render(<AutomaticTourScreen />);
    expect(screen.getByText(/beginnt und endet am nächsten passenden Parkplatz/)).toBeTruthy();
    await openStepTwo();
    expect(screen.getByText(/Noch 3 von 5 kostenlosen Berechnungen/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Touren finden" })).toBeEnabled();
    await fireEvent.press(screen.getByRole("link", { name: "Mehr zu Premium" }));
    expect(useRouter().push).toHaveBeenCalledWith("/premium");
  });

  test("with used up searches Premium replaces the search as the only main action", async () => {
    mockPremium = { ...free, remaining: 0 };
    mockGenerationError = new HttpStatusError(429, "Aufgebraucht");
    await render(<AutomaticTourScreen />);
    await openStepTwo();
    expect(screen.getByText(/Du hast deine 5 kostenlosen Berechnungen/)).toBeTruthy();
    expect(screen.queryByText("Aufgebraucht")).toBeNull();
    expect(screen.queryByRole("button", { name: "Touren finden" })).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Premium ansehen" }));
    expect(useRouter().push).toHaveBeenCalledWith("/premium");
    expect(mockGenerate).not.toHaveBeenCalled();
  });

  test("an account that could not be checked is not told that its searches are used up", async () => {
    mockPremium = { ...free, unconfirmed: true, remaining: 0 };
    await render(<AutomaticTourScreen />);
    await openStepTwo();
    expect(screen.getByRole("button", { name: "Touren finden" })).toBeEnabled();
    expect(screen.getByText("Premium kann gerade nicht geprüft werden.")).toBeTruthy();
    expect(screen.queryByText(/Du hast deine 5|kostenlosen Berechnungen/)).toBeNull();
  });

  test.each<[string, PremiumStatus | undefined]>([
    ["switched off", { enabled: false }], ["not loaded", undefined], ["active", { enabled: true, premium: true, kind: "annual" }],
  ])("nothing about Premium appears while it is %s", async (_, status) => {
    mockPremium = status;
    const planner = await render(<AutomaticTourScreen />);
    expect(screen.getByText(/Dort beginnt und endet deine Runde/)).toBeTruthy();
    await openStepTwo();
    expect(screen.queryByText(/Premium|kostenlos/)).toBeNull();
    await planner.unmount();
    withoutApproach();
    await render(<TourProposalScreen />);
    expect(screen.getByText("Stationen")).toBeTruthy();
    expect(screen.queryByText(approachNote)).toBeNull();
  });

  test("a proposal without the drive says so in the page, not in a dialog", async () => {
    mockPremium = free;
    withoutApproach();
    await render(<TourProposalScreen />);
    expect(screen.getByText(approachNote)).toHaveTextContent(/Start und Ziel der Runde: Parkplatz am Wald\./);
    expect(screen.getByRole("link", { name: "Mehr zu Premium" })).toBeTruthy();
  });

  test("a proposal with the drive, or from a chosen parking spot, needs no note", async () => {
    mockPremium = free;
    withoutApproach();
    delete mockSuggestions!.approachRequiresPremium;
    await render(<TourProposalScreen />);
    expect(screen.getByText("Stationen")).toBeTruthy();
    expect(screen.queryByText(approachNote)).toBeNull();
  });
});
