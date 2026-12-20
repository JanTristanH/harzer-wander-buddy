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
import AutomaticTourScreen from "@/app/tours/automatic";
import type { TourSuggestions } from "@/lib/tour-suggestions";

let mockFocused = true;
jest.mock("@react-navigation/native", () => ({ useIsFocused: () => mockFocused }));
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
jest.mock("expo-image", () => ({ Image: require("react-native").Image }));

let mockSelectedFriends: string[] = [];
let mockSuggestions: TourSuggestions | undefined;
let mockGenerationError: Error | null = null;
let mockOnboarding: string | undefined;
let mockResume: string | undefined;
let mockAutosave: string | undefined;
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
const mockGenerate = jest.fn();
const mockSave = jest.fn();
jest.mock("expo-router", () => {
  const router = { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true };
  return { useRouter: () => router, useLocalSearchParams: () => ({ onboarding: mockOnboarding, resume: mockResume, autosave: mockAutosave }) };
});
jest.mock("@/lib/auth", () => ({
  useAuth: () => ({
    isAuthenticated: mockAuthenticated,
    canPerformWrites: mockAuthenticated,
    isOffline: false,
    hasCompletedOnboarding: mockCompletedOnboarding,
    isLoading: false,
    authError: null,
    loginWithProvider: mockLoginWithProvider,
    accessToken: "token",
  }),
}));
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
    data: [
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
  fireEvent.changeText(screen.getByLabelText("Parkplatz suchen"), "Wald");
  // Choosing a start moves on by itself.
  fireEvent.press(screen.getByText("Parkplatz am Wald"));
  await waitFor(() =>
    expect(screen.getByText(next)).toBeTruthy(),
  );
}

async function leaveTimeStep() {
  fireEvent.press(screen.getByText("Weiter"));
  await waitFor(() =>
    expect(screen.getByText("Für wen planst du?")).toBeTruthy(),
  );
}

/** Start, then time; outside the onboarding also the group step. */
async function openStepTwo() {
  if (mockOnboarding) {
    await chooseStart("Wie willst du heute wandern?");
    fireEvent.press(screen.getByRole("radio", { name: /Stempeljagd/ }));
    return;
  }
  await chooseStart();
  await leaveTimeStep();
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSelectedFriends = [];
  mockSuggestions = undefined;
  mockGenerationError = null;
  mockOnboarding = undefined;
  mockResume = undefined;
  mockAutosave = undefined;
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

test("asks for the start before the time and keeps further options when collapsed", async () => {
  render(<AutomaticTourScreen />);
  expect(screen.queryByText("Wie viel Zeit hast du?")).toBeNull();
  expect(screen.getByText("Weiter")).toBeDisabled();
  await chooseStart();
  const toggle = screen.getByRole("button", { name: "Weitere Optionen" });
  expect(toggle.props.accessibilityState.expanded).toBe(false);
  fireEvent.press(toggle);
  expect(toggle.props.accessibilityState.expanded).toBe(true);
  fireEvent.changeText(screen.getByLabelText("Maximale Gehstrecke in Kilometern"), "7,5");
  fireEvent.press(screen.getByLabelText("Mehr passende Stempel"));
  fireEvent(screen.getByLabelText("Fahrten zwischen Parkplätzen erlauben"), "valueChange", true);
  fireEvent.press(toggle);
  expect(screen.queryByLabelText("Maximale Gehstrecke in Kilometern")).toBeNull();
  fireEvent.press(toggle);
  expect(screen.getByDisplayValue("7,5")).toBeTruthy();
  fireEvent.press(toggle);
  await leaveTimeStep();
  await act(async () => fireEvent.press(screen.getByText("Touren finden")));
  expect(mockGenerate).toHaveBeenCalledWith(expect.objectContaining({
    maxDistance: 7500,
    minStampCount: 2,
    allowDriveInRoute: true,
    ensureResult: false,
  }));
});

test("defaults to an existing group and allows explicit solo generation without sending friends", async () => {
  mockSelectedFriends = ["bob"];
  render(<AutomaticTourScreen />);
  await openStepTwo();
  expect(
    screen.getByRole("radio", { name: /Mit Gruppe/ }).props.accessibilityState
      .checked,
  ).toBe(true);
  expect(screen.getByText("Fehlt allen")).toBeTruthy();
  fireEvent.press(screen.getByText("Nur ich"));
  expect(screen.queryByText("Fehlt allen")).toBeNull();
  await act(async () => fireEvent.press(screen.getByText("Touren finden")));
  await waitFor(() => expect(mockGenerate).toHaveBeenCalledTimes(1));
  expect(mockGenerate.mock.calls[0][0]).toMatchObject({
    groupFilterStampings: "",
    maxDuration: 3600,
  });
});

test("uses the selected group and missing_all when generating for friends", async () => {
  mockSelectedFriends = ["bob", "charlie"];
  render(<AutomaticTourScreen />);
  await openStepTwo();
  fireEvent.press(screen.getByText("Fehlt allen"));
  await act(async () => fireEvent.press(screen.getByText("Touren finden")));
  await waitFor(() => expect(mockGenerate).toHaveBeenCalledTimes(1));
  expect(mockGenerate.mock.calls[0][0]).toMatchObject({
    groupFilterStampings: "bob,charlie",
    groupMode: "missing_all",
  });
});

test("the onboarding asks for a hiking style instead of the time dial and skips the group question", async () => {
  mockOnboarding = "1";
  mockSelectedFriends = ["bob"];
  render(<AutomaticTourScreen />);
  await chooseStart("Wie willst du heute wandern?");
  expect(screen.queryByTestId("time-dial")).toBeNull();
  expect(screen.queryByText("Ohne Vorgaben starten")).toBeNull();
  expect(screen.getByText("Touren finden")).toBeDisabled();
  fireEvent.press(screen.getByRole("radio", { name: /Stempeljagd/ }));
  expect(screen.getByText(/Stempeljagd · Parkplatz am Wald · Nur du/)).toBeTruthy();
  expect(screen.queryByText("Für wen")).toBeNull();
  await act(async () => fireEvent.press(screen.getByText("Touren finden")));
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
  render(<AutomaticTourScreen />);
  await openStepTwo();
  // The limited onboarding planner has no further options and no car legs.
  expect(screen.queryByRole("button", { name: "Weitere Optionen" })).toBeNull();
  await act(async () => fireEvent.press(screen.getByText("Touren finden")));
  expect(mockGenerate).toHaveBeenCalledWith(expect.objectContaining({
    maxDuration: 7200,
    minStampCount: 2,
    allowDriveInRoute: false,
    groupFilterStampings: "",
    ensureResult: true,
  }));
  fireEvent.press(await screen.findByText("Speichern"));
  expect(screen.getByText("Zum Speichern ist ein Konto erforderlich")).toBeTruthy();
  expect(useRouter().push).not.toHaveBeenCalled();
  fireEvent.press(screen.getByText("Registrieren"));
  await waitFor(() => expect(useRouter().push).toHaveBeenCalledWith({ pathname: "/login", params: { mode: "signup", save: "1" } }));
  expect(mockSave).not.toHaveBeenCalled();
});

test("in the onboarding guests can skip saving and are still asked for an account", async () => {
  mockAuthenticated = false;
  mockOnboarding = "1";
  render(<AutomaticTourScreen />);
  await openStepTwo();
  await act(async () => fireEvent.press(screen.getByText("Touren finden")));
  expect(await screen.findByText("Keine Tour speichern")).toBeTruthy();
  expect(screen.queryByText("Parameter ändern")).toBeNull();
  await act(async () => fireEvent.press(screen.getByText("Keine Tour speichern")));
  expect(screen.getByText("Möchtest du ein Konto anlegen?")).toBeTruthy();
  expect(useRouter().replace).not.toHaveBeenCalled();
  await act(async () => fireEvent.press(screen.getByText("Ohne Konto weiter")));
  await waitFor(() => expect(useRouter().replace).toHaveBeenCalledWith("/(tabs)"));
  expect(mockSave).not.toHaveBeenCalled();
});

test("guests who skip saving can still register, without saving the round", async () => {
  mockAuthenticated = false;
  mockOnboarding = "1";
  render(<AutomaticTourScreen />);
  await openStepTwo();
  await act(async () => fireEvent.press(screen.getByText("Touren finden")));
  await act(async () => fireEvent.press(await screen.findByText("Keine Tour speichern")));
  fireEvent.press(screen.getByText("Registrieren"));
  await waitFor(() => expect(useRouter().push).toHaveBeenCalledWith({ pathname: "/login", params: { mode: "signup" } }));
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
  render(<AutomaticTourScreen />);
  expect(await screen.findByText("In „Meine Touren“ gespeichert")).toBeTruthy();
  expect(mockSave).toHaveBeenCalledTimes(1);
  fireEvent.press(screen.getByText("Weiter zum Profil"));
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
  const view = render(<AutomaticTourScreen />);
  await openStepTwo();
  await act(async () => fireEvent.press(screen.getByText("Touren finden")));
  fireEvent.press(await screen.findByText("Speichern"));
  expect(screen.getByText("Mit E-Mail registrieren")).toBeTruthy();
  await act(async () => fireEvent.press(screen.getByText(button)));
  await waitFor(() => expect(mockLoginWithProvider).toHaveBeenCalledWith(provider));
  expect(useRouter().push).not.toHaveBeenCalled();
  // Signing in clears the query cache first, then switches to the account's empty suggestions.
  mockSuggestions = undefined;
  view.rerender(<AutomaticTourScreen />);
  expect(screen.queryByText(/keine passende Runde/)).toBeNull();
  mockAuthenticated = true;
  view.rerender(<AutomaticTourScreen />);
  expect(screen.queryByText(/keine passende Runde/)).toBeNull();
  // The sign-in page routes on to save the kept round.
  await waitFor(() => expect(useRouter().replace).toHaveBeenCalledWith("/login"));
});

test.each(["android", "web"] as const)("the save dialog offers no Apple sign-in on %s", async (os) => {
  mockOnboarding = "1";
  mockAuthenticated = false;
  mockProviders = ["google", "apple"];
  render(<AutomaticTourScreen />);
  await openStepTwo();
  await act(async () => fireEvent.press(screen.getByText("Touren finden")));
  const save = await screen.findByText("Speichern");
  const platform = jest.replaceProperty(Platform, "OS", os);
  try {
    fireEvent.press(save);
    expect(screen.getByText("Mit Google fortfahren")).toBeTruthy();
    expect(screen.queryByText(/Apple/)).toBeNull();
  } finally {
    platform.restore();
  }
});

test("guests outside the onboarding still need to sign in to plan", () => {
  mockAuthenticated = false;
  render(<AutomaticTourScreen />);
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
  render(<AutomaticTourScreen />);
  fireEvent.press(await screen.findByText("Als Tour speichern"));
  await waitFor(() => expect(mockSave).toHaveBeenCalledTimes(1));
  expect(mockSave.mock.calls[0][0].route.id).toBe("second");
  fireEvent.press(screen.getByRole("button", { name: "Vorheriger Schritt" }));
  expect(await screen.findByText(/Lange Runde · Dein gewählter Startpunkt · Nur du/)).toBeTruthy();
  expect(screen.getByRole("radio", { name: /Lange Runde/ })).toBeChecked();
  await act(async () => fireEvent.press(screen.getByText("Touren finden")));
  expect(mockGenerate).toHaveBeenLastCalledWith(expect.objectContaining({
    maxDuration: 10800, maxDistance: 12500, minStampCount: 1, latitudeStart: "51.8", longitudeStart: "10.6",
  }));
});

test("finishing a saved tour returns to the overview without opening the editor", async () => {
  render(<AutomaticTourScreen />);
  await openStepTwo();
  await act(async () => fireEvent.press(screen.getByText("Touren finden")));
  fireEvent.press(await screen.findByText("Als Tour speichern"));
  fireEvent.press(await screen.findByText("Fertig"));
  expect(useRouter().replace).toHaveBeenCalledWith("/tours");
  expect(useRouter().push).not.toHaveBeenCalled();
  expect(mockSave).toHaveBeenCalledTimes(1);
});

test("saving stays on the screen, every proposal can be saved, and editing requires another tap", async () => {
  render(<AutomaticTourScreen />);
  await openStepTwo();
  await act(async () => fireEvent.press(screen.getByText("Touren finden")));
  await waitFor(() =>
    expect(screen.getByText("Vorschlag 1 von 2")).toBeTruthy(),
  );
  expect(screen.getByLabelText("Vorheriger Vorschlag")).toBeDisabled();
  await act(async () =>
    fireEvent.press(screen.getByText("Als Tour speichern")),
  );
  expect(useRouter().push).not.toHaveBeenCalled();
  expect(screen.getByText("In „Meine Touren“ gespeichert")).toBeTruthy();
  expect(screen.getByText("Fertig")).toBeTruthy();
  expect(screen.queryByText("Parameter ändern")).toBeNull();
  fireEvent.press(screen.getByLabelText("Nächster Vorschlag"));
  expect(screen.getByText("Vorschlag 2 von 2")).toBeTruthy();
  expect(screen.getByLabelText("Nächster Vorschlag")).toBeDisabled();
  expect(screen.getByText("Parameter ändern")).toBeTruthy();
  expect(screen.queryByText("Tour bearbeiten")).toBeNull();
  expect(screen.getByText("Stationen")).toBeTruthy();
  expect(screen.queryByText("Details und Stationen ansehen")).toBeNull();
  await act(async () =>
    fireEvent.press(screen.getByText("Als Tour speichern")),
  );
  expect(mockSave.mock.calls.map(([payload]) => payload.route.id)).toEqual([
    "first",
    "second",
  ]);
  expect(useRouter().push).not.toHaveBeenCalled();
  fireEvent.press(screen.getByText("Tour bearbeiten"));
  expect(useRouter().push).toHaveBeenLastCalledWith({
    pathname: "/tours/[id]",
    params: { id: "saved-second", edit: "1" },
  });
});

test("dial adjustment selects custom time and presets remain available", async () => {
  render(<AutomaticTourScreen />);
  await chooseStart();
  expect(screen.queryByLabelText("Zeitbudget in Minuten")).toBeNull();
  expect(screen.getByText(/Wanderzeit ab Startpunkt/)).toBeTruthy();
  fireEvent(screen.getByTestId("time-dial"), "accessibilityAction", {
    nativeEvent: { actionName: "decrement" },
  });
  expect(
    screen.getByRole("button", { name: "Eigene" }).props.accessibilityState
      .selected,
  ).toBe(true);
  expect(screen.getByTestId("time-dial").props.accessibilityValue.now).toBe(
    59,
  );
  fireEvent.press(screen.getByText("3 Std."));
  expect(screen.getByTestId("time-dial").props.accessibilityValue.now).toBe(
    180,
  );
  await leaveTimeStep();
  await act(async () => fireEvent.press(screen.getByText("Touren finden")));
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
  render(<AutomaticTourScreen />);
  await openStepTwo();
  await act(async () => fireEvent.press(screen.getByText("Touren finden")));
  expect(screen.getByText(/keine passende Runde gefunden/)).toBeTruthy();
  expect(screen.queryByText("Als Tour speichern")).toBeNull();
  // Primary: a relaxed second try; secondary: change the parameters.
  await act(async () => fireEvent.press(screen.getByText("Trotzdem etwas vorschlagen")));
  await waitFor(() =>
    expect(mockGenerate.mock.calls.at(-1)?.[0].ensureResult).toBe(true),
  );
  // The relaxed search found nothing either: do not offer the same search again.
  expect(await screen.findByText(/Auch mit gelockerten Kriterien wurde keine Runde gefunden/)).toBeTruthy();
  expect(screen.queryByText("Trotzdem etwas vorschlagen")).toBeNull();
  fireEvent.press(screen.getByText("Parameter ändern"));
  expect(screen.getByTestId("time-dial")).toBeTruthy();
});

test("a failed relaxed search says so and can be tried again", async () => {
  mockGenerate.mockImplementationOnce(async (parameters) => {
    mockSuggestions = {
      sessionId: "empty", generatedAt: new Date().toISOString(), parameters,
      searchLimited: false, savedTourIds: {}, results: [],
    };
  });
  render(<AutomaticTourScreen />);
  await openStepTwo();
  await act(async () => fireEvent.press(screen.getByText("Touren finden")));
  mockGenerate.mockImplementationOnce(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    mockGenerationError = new Error("offline");
    throw mockGenerationError;
  });
  await act(async () => fireEvent.press(await screen.findByText("Trotzdem etwas vorschlagen")));
  expect(await screen.findByText(/konnten nicht berechnet werden/)).toBeTruthy();
  expect(screen.getByText("Trotzdem etwas vorschlagen")).toBeEnabled();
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
  render(<AutomaticTourScreen />);
  await openStepTwo();
  await act(async () => fireEvent.press(screen.getByText("Touren finden")));
  expect(await screen.findByText(/keine passende Runde gefunden/)).toBeTruthy();
  expect(screen.queryByText("Trotzdem etwas vorschlagen")).toBeNull();
  expect(screen.queryByText("Speichern")).toBeNull();
  fireEvent.press(screen.getByText("Anderen Wandertyp wählen"));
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
  render(<AutomaticTourScreen />);
  await openStepTwo();
  await act(async () => fireEvent.press(screen.getByText("Touren finden")));
  expect(await screen.findByText(/länger als die gewünschte Zeit/)).toBeTruthy();
  fireEvent.press(screen.getByLabelText("Nächster Vorschlag"));
  expect(screen.queryByText(/länger als die gewünschte Zeit/)).toBeNull();
});

test("stations open their existing detail page directly from the sheet", async () => {
  render(<AutomaticTourScreen />);
  await openStepTwo();
  await act(async () => fireEvent.press(screen.getByText("Touren finden")));
  fireEvent.press(
    screen.getByRole("button", { name: /^Start A: Parkplatz am Wald, Parkplatz, Startpunkt\. Öffnen$/ }),
  );
  expect(useRouter().push).toHaveBeenLastCalledWith("/parking/p");
  expect(screen.getByLabelText("1 aktuelle Sperrungen oder Hinweise")).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: /^Ziel B: (#\S+ · )?Am Brocken, .*Etappe .*\. Öffnen$/ }));
  expect(useRouter().push).toHaveBeenLastCalledWith("/stamps/stamp");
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
    render(planner());
    await openStepTwo();
    await act(async () => fireEvent.press(screen.getByText("Touren finden")));
  }

  test("a fast response waits for one loop from display", async () => {
    await generate();
    act(() => jest.advanceTimersByTime(300));
    fireEvent(screen.getByLabelText(/Buddy schaut/), "display");
    act(() => jest.advanceTimersByTime(3999));
    expect(screen.getByText(/Buddy plant/)).toBeTruthy();
    act(() => jest.advanceTimersByTime(1));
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
    const finishLoading = () => {
      fireEvent(screen.getByLabelText(/Buddy schaut/), "display");
      act(() => jest.advanceTimersByTime(4000));
    };
    await generate();
    finishLoading();
    await act(async () => fireEvent.press(screen.getByText("Trotzdem etwas vorschlagen")));
    finishLoading();
    expect(screen.getByText("Vorschlag 1 von 2")).toBeTruthy();
    fireEvent.press(screen.getByText("Parameter ändern"));
    expect(screen.queryByText(/Buddy plant/)).toBeNull();
    expect(screen.getByTestId("time-dial")).toBeTruthy();
  });

  test("a slow response needs no additional loop", async () => {
    let finish!: () => void;
    mockGenerate.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
    await generate();
    fireEvent(screen.getByLabelText(/Buddy schaut/), "display");
    act(() => jest.advanceTimersByTime(4500));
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
    fireEvent(screen.getByLabelText(/Buddy schaut/), "error");
    expect(screen.getByText("Vorschlag 1 von 2")).toBeTruthy();
  });

  test("dismissing the modal ignores a late response", async () => {
    let finish!: () => void;
    mockGenerate.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
    await generate();
    fireEvent(screen.UNSAFE_getByType(Modal), "requestClose");
    await act(async () => finish());
    act(() => jest.advanceTimersByTime(5000));
    expect(screen.getByText("Für wen planst du?")).toBeTruthy();
    expect(screen.queryByText(/Buddy plant/)).toBeNull();
  });

  test("leaving the screen cancels the transition", async () => {
    await generate();
    fireEvent(screen.getByLabelText(/Buddy schaut/), "display");
    mockFocused = false;
    screen.rerender(planner());
    act(() => jest.advanceTimersByTime(5000));
    mockFocused = true;
    screen.rerender(planner());
    expect(screen.getByText("Für wen planst du?")).toBeTruthy();
  });
});
