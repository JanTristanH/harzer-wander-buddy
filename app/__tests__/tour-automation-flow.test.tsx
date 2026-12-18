import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import React from "react";
import { AccessibilityInfo } from "react-native";
import { useRouter } from "expo-router";
import AutomaticTourScreen from "@/app/tours/automatic";
import type { TourSuggestions } from "@/lib/tour-suggestions";

let mockSelectedFriends: string[] = [];
let mockSuggestions: TourSuggestions | undefined;
let mockHikingStyle: string | undefined;
const mockGenerate = jest.fn();
const mockSave = jest.fn();
jest.mock("expo-router", () => {
  const router = { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true };
  return { useRouter: () => router, useLocalSearchParams: () => ({ hikingStyle: mockHikingStyle }) };
});
jest.mock("@/lib/auth", () => ({
  useAuth: () => ({
    isAuthenticated: true,
    canPerformWrites: true,
    isOffline: false,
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
      generation: { isPending: false, mutateAsync: mockGenerate },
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

async function openStepTwo() {
  fireEvent.changeText(screen.getByLabelText("Parkplatz suchen"), "Wald");
  fireEvent.press(screen.getByText("Parkplatz am Wald"));
  fireEvent.press(screen.getByText("Weiter"));
  await waitFor(() =>
    expect(screen.getByText("Für wen planst du?")).toBeTruthy(),
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSelectedFriends = [];
  mockSuggestions = undefined;
  mockHikingStyle = undefined;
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
  fireEvent.press(screen.getByText("Touren finden"));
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
  fireEvent.press(screen.getByText("Touren finden"));
  await waitFor(() => expect(mockGenerate).toHaveBeenCalledTimes(1));
  expect(mockGenerate.mock.calls[0][0]).toMatchObject({
    groupFilterStampings: "bob,charlie",
    groupMode: "missing_all",
  });
});

test("uses the onboarding preset when generating a route", async () => {
  mockHikingStyle = "collect";
  render(<AutomaticTourScreen />);

  expect(screen.getByText(/Startvorgabe: Stempeljagd/)).toBeTruthy();
  await openStepTwo();
  await act(async () => fireEvent.press(screen.getByText("Touren finden")));
  expect(mockGenerate).toHaveBeenCalledWith(expect.objectContaining({
    maxDuration: 7200,
    minStampCount: 2,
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
  await openStepTwo();
  await act(async () => fireEvent.press(screen.getByText("Touren finden")));
  expect(mockGenerate.mock.calls[0][0].maxDuration).toBe(10800);
});

test("empty production results stay empty and offer a parameter change", async () => {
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
  fireEvent.press(screen.getByText("Parameter ändern"));
  expect(screen.getByTestId("time-dial")).toBeTruthy();
});

test("stations open their existing detail page directly from the sheet", async () => {
  render(<AutomaticTourScreen />);
  await openStepTwo();
  await act(async () => fireEvent.press(screen.getByText("Touren finden")));
  fireEvent.press(
    screen.getByRole("button", { name: "Start: Parkplatz am Wald öffnen" }),
  );
  expect(useRouter().push).toHaveBeenLastCalledWith("/parking/p");
  expect(screen.getByLabelText("1 aktuelle Sperrungen oder Hinweise")).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "Ziel: Am Brocken öffnen" }));
  expect(useRouter().push).toHaveBeenLastCalledWith("/stamps/stamp");
});
