import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { AccessibilityInfo, Alert, Linking, Share } from "react-native";
import TourScreenView from "@/components/tour-screen";
import { resetFailedImages } from "@/lib/image-retry";
import { shareGpx } from "@/lib/share-gpx";
// The stock mock returns a new shared value on every render, resetting the sheet.
jest.mock("react-native-reanimated", () => {
  const mock = jest.requireActual("react-native-reanimated/mock");
  const React = jest.requireActual("react");
  return {
    ...mock,
    useSharedValue: (initial: number) => React.useRef(mock.useSharedValue(initial)).current,
  };
});
jest.mock("@/lib/share-gpx", () => ({ shareGpx: jest.fn().mockResolvedValue(undefined) }));
let mockParams = { id: "tour", edit: "0" };
let mockUser = "alice";
let mockPicture: string | undefined;
let mockCreatorName: string | undefined;
let mockAuthenticated = true;
let mockWrites = true;
let mockLoading = false;
let mockWithRoute = false;
let mockPoints: object[] = [];
let mockStamps: object[] = [];
let mockPath: object[] | undefined;
const mockSetParams = jest.fn(),
  mockDelete = jest.fn(),
  mockBack = jest.fn(),
  mockCanGoBack = jest.fn(),
  mockReplace = jest.fn();
const mockOpenTab = jest.fn();
jest.mock("@/hooks/use-open-tab", () => ({ useOpenTab: () => mockOpenTab }));
jest.mock("expo-router", () => ({
  Link: ({ children, ...props }: { children: React.ReactNode }) => {
    const { Text } = jest.requireActual("react-native");
    return <Text {...props}>{children}</Text>;
  },
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({
    setParams: mockSetParams,
    replace: mockReplace,
    canGoBack: mockCanGoBack,
    back: mockBack,
    push: jest.fn(),
  }),
}));
function Editor() { return React.createElement(require('react-native').Text, null, 'Manueller Editor'); }
function TourScreen() { return <TourScreenView Editor={Editor} />; }
jest.mock("@/components/group-selector", () => ({ GroupSelector: () => null }));
jest.mock("@/components/maps/map-primitives", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    __esModule: true,
    default: React.forwardRef(function Map(props: object, _ref: unknown) {
      return React.createElement(View, props);
    }),
    Marker: View,
    Polyline: View,
  };
});
jest.mock("@/lib/auth", () => ({
  useAuth: () => ({
    isAuthenticated: mockAuthenticated,
    canPerformWrites: mockWrites,
  }),
  useIdTokenClaims: () => ({ sub: mockUser }),
}));
jest.mock("@/lib/hiking-group", () => ({
  useHikingGroup: () => ({ groupUserIds: ["alice"] }),
}));
jest.mock("@/lib/queries", () => ({
  useStampsOverviewQuery: () => ({ data: { stamps: mockStamps } }),
  usePointsOfInterestQuery: () => ({ data: mockPoints }),
  useTourDetailQuery: () => ({
    data: mockLoading ? undefined : {
      tour: {
        ID: "tour",
        name: "Waldrunde",
        createdBy: "alice",
        createdByName: mockCreatorName,
        createdByPicture: mockPicture,
        distance: 1000,
        duration: 1200,
        stampCount: 1,
        newStampCountForUser: 1,
      },
      path: mockPath ?? (mockWithRoute ? [{ rank: 1, travelTime: {
        fromPoi: "a", toPoi: "b", positionString: "10.6;51.7;0;10.61;51.72;0",
      } }] : []),
    },
  }),
  useDeleteTourMutation: () => ({ isPending: false, mutateAsync: mockDelete }),
}));
beforeEach(() => {
  resetFailedImages();
  jest.clearAllMocks();
  mockParams = { id: "tour", edit: "0" };
  mockUser = "alice";
  mockPicture = undefined;
  mockCreatorName = undefined;
  mockAuthenticated = true;
  mockWrites = true;
  mockLoading = false;
  mockWithRoute = false;
  mockPoints = [];
  mockStamps = [];
  mockPath = undefined;
  mockDelete.mockResolvedValue(null);
  mockCanGoBack.mockReturnValue(true);
  jest
    .spyOn(AccessibilityInfo, "isReduceMotionEnabled")
    .mockResolvedValue(true);
});
test("back returns to the existing tour list without replacing it", async () => {
  await render(<TourScreen />);
  await fireEvent.press(screen.getByLabelText("Zurück zu Touren"));
  expect(mockBack).toHaveBeenCalledTimes(1);
  expect(mockReplace).not.toHaveBeenCalled();
});
test("back also preserves the list while the tour is loading", async () => {
  mockLoading = true;
  await render(<TourScreen />);
  await fireEvent.press(screen.getByLabelText("Zurück zu Touren"));
  expect(mockBack).toHaveBeenCalledTimes(1);
  expect(mockReplace).not.toHaveBeenCalled();
});
test("a direct link without history falls back to the tours tab", async () => {
  mockCanGoBack.mockReturnValue(false);
  await render(<TourScreen />);
  await fireEvent.press(screen.getByLabelText("Zurück zu Touren"));
  expect(mockReplace).toHaveBeenCalledWith("/tours");
  expect(mockBack).not.toHaveBeenCalled();
});
test.each(["alice", "bob"])("handing the tour to Komoot is the main action and never claims it was saved (%s)", async (user) => {
  mockUser = user;
  mockWithRoute = true;
  await render(<TourScreen />);
  await fireEvent.press(screen.getByRole("button", { name: "An Komoot übergeben" }));
  expect(shareGpx).toHaveBeenCalledWith("Waldrunde.gpx", expect.stringContaining("<name>Waldrunde</name>"), "Komoot auswählen");
  expect(screen.getByText(/^Wenn du Komoot ausgewählt hast/)).toBeTruthy();
  expect(screen.queryByText(/gespeichert/)).toBeNull();
  await fireEvent.press(screen.getByLabelText("Touraktionen"));
  expect(screen.getByLabelText("Tour als GPX exportieren")).toBeTruthy();
});
test("a tour without route data explains why it cannot go to Komoot", async () => {
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  await render(<TourScreen />);
  await fireEvent.press(screen.getByText("An Komoot übergeben"));
  expect(alert).toHaveBeenCalledWith("Übergabe an Komoot nicht möglich", expect.stringContaining("Wegdaten"));
  expect(shareGpx).not.toHaveBeenCalled();
  expect(screen.queryByText(/^Wenn du Komoot/)).toBeNull();
  alert.mockRestore();
});
test("readers can share the tour directly without opening the menu", async () => {
  mockUser = "bob";
  const share = jest.spyOn(Share, "share").mockResolvedValue({
    action: Share.sharedAction,
    activityType: undefined,
  });
  await render(<TourScreen />);
  await fireEvent.press(screen.getByLabelText("Tour teilen"));
  expect(share).toHaveBeenCalledWith({
    title: "Waldrunde",
    message: expect.stringMatching(/^Waldrunde\nhttps:/),
    url: expect.stringContaining("/share/tour/?id=tour&title=Waldrunde"),
  });
  share.mockRestore();
});
test("outside taps dismiss the menu and cancel delete confirmation", async () => {
  await render(<TourScreen />);
  const open = async () => await fireEvent.press(screen.getByLabelText("Touraktionen"));
  const dismiss = async () => await fireEvent.press(screen.getByLabelText("Touraktionen schließen"));
  await open();
  await dismiss();
  expect(screen.queryByText("Tour löschen")).toBeNull();
  await open();
  await fireEvent.press(screen.getByText("Tour löschen"));
  expect(screen.getByText("Tour endgültig löschen")).toBeTruthy();
  await dismiss();
  expect(mockDelete).not.toHaveBeenCalled();
  await open();
  await fireEvent.press(screen.getByLabelText("Tour als GPX exportieren"));
  expect(screen.getByText("Verbundene Route")).toBeTruthy();
});
test.each([undefined, "  ", "Alice", "alice@example.org", "123456", "f9be2748-c514-425e-9081-c3324a1fefec"])(
  "hides missing or technical creator names (%s)",
  async (name) => {
    mockUser = "bob";
    mockCreatorName = name;
    await render(<TourScreen />);
    expect(screen.getByText("Unbekannt")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Unbekannt" })).toBeNull();
  },
);
test.each(["alice", "bob"])("shows the creator photo and falls back on error for %s", async (user) => {
  mockUser = user;
  mockCreatorName = "Anna Berg";
  mockPicture = "https://example.test/anna.jpg";
  await render(<TourScreen />);
  expect(screen.queryByText("AB")).toBeNull();
  await fireEvent(screen.getByTestId("tour-creator-avatar"), "error");
  expect(screen.getByText("AB")).toBeTruthy();
});
test.each([true, false])("readers see the creator without edit or delete access (writes: %s)", async (writes) => {
  mockWrites = writes;
  mockCreatorName = "  Anna Berg  ";
  mockUser = "bob";
  await render(<TourScreen />);
  expect(screen.getByText("AB")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Anna Berg" }).props.href).toBe("/profile/alice");
  await fireEvent.press(screen.getByLabelText("Touraktionen"));
  expect(screen.queryByText("Tour bearbeiten")).toBeNull();
  expect(screen.queryByText("Tour löschen")).toBeNull();
});
test("the owner name opens the standalone profile on the current stack", async () => {
  mockCreatorName = "Anna Berg";
  await render(<TourScreen />);

  const link = screen.getByRole("link", { name: "Anna Berg (Du)" });
  expect(link.props.href).toBe("/own-profile");
  expect(link.props.push).toBe(true);
});
test("delete requires confirmation and cancel keeps the tour", async () => {
  await render(<TourScreen />);
  await fireEvent.press(screen.getByLabelText("Touraktionen"));
  await fireEvent.press(screen.getByText("Tour löschen"));
  expect(mockDelete).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText("Abbrechen"));
  expect(mockDelete).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByLabelText("Touraktionen"));
  await fireEvent.press(screen.getByText("Tour löschen"));
  await fireEvent.press(screen.getByText("Tour endgültig löschen"));
  expect(mockDelete).toHaveBeenCalledTimes(1);
  expect(mockOpenTab).toHaveBeenCalledWith("/(tabs)/tours", { replace: true });
});
test("offline ownership does not enable writing and signed-out readers request login", async () => {
  mockWrites = false;
  const view = await render(<TourScreen />);
  expect(screen.getByRole("link", { name: "Du" }).props.href).toBe("/own-profile");
  expect(
    screen.getByRole("button", { name: "Tour bearbeiten · Nur mit Internetverbindung" }).props
      .accessibilityState.disabled,
  ).toBe(true);
  await view.unmount();
  mockAuthenticated = false;
  mockPicture = "https://example.test/anna.jpg";
  await render(<TourScreen />);
  expect(screen.queryByTestId("tour-creator-avatar")).toBeNull();
  expect(screen.getByText("Anmelden")).toBeTruthy();
  expect(screen.queryByTestId("tour-map-sheet")).toBeNull();
});

test("the collapsed tour leaves only the measured handle and actions above the map", async () => {
  mockWithRoute = true;
  await render(<TourScreen />);
  const handle = screen.getByTestId("tour-sheet-handle");
  await fireEvent(handle, "layout", { nativeEvent: { layout: { height: 54 } } });
  await fireEvent.press(screen.getByLabelText("Ganze Route anzeigen"));
  expect(handle.props.accessibilityValue.now).toBe(54 + 115);
  expect(screen.queryByText("Waldrunde")).toBeNull();
  await fireEvent.press(handle);
  expect(screen.getByText("Waldrunde")).toBeTruthy();
});

test("footer measurements preserve the selected sheet position", async () => {
  mockWithRoute = true;
  await render(<TourScreen />);
  const handle = screen.getByTestId("tour-sheet-handle");
  const resize = async (height: number) =>
    await fireEvent(screen.getByTestId("tour-sheet-footer"), "layout", { nativeEvent: { layout: { height } } });
  await fireEvent.press(screen.getByLabelText("Ganze Route anzeigen"));
  for (const height of [145, 190, 115]) {
    await resize(height);
    expect(handle.props.accessibilityValue.now).toBe(52 + height);
    expect(screen.queryByText("Waldrunde")).toBeNull();
  }
  await fireEvent.press(handle);
  await fireEvent.press(handle);
  await resize(170);
  expect(handle.props.accessibilityValue.now).toBe(handle.props.accessibilityValue.max);
});
test("stations show the editor's order badges, status and leg metrics without images", async () => {
  mockPoints = [
    { ID: "p", name: "Parkplatz am Wald", poiType: "parking", latitude: 51.7, longitude: 10.6 },
    { ID: "s", name: "Brocken", poiType: "stamp", stampNumber: "9", latitude: 51.8, longitude: 10.61 },
  ];
  mockStamps = [{ ID: "s", hasVisited: true }];
  mockPath = [
    { rank: 2, travelTime: { fromPoi: "s", toPoi: "p", durationSeconds: 1500, distanceMeters: 2000, elevationGain: 5, elevationLoss: 140, positionString: "10.61;51.8;0;10.6;51.7;0" } },
    { rank: 1, travelTime: { fromPoi: "p", toPoi: "s", durationSeconds: 1801, distanceMeters: 2100, elevationGain: 150, elevationLoss: 10, positionString: "10.6;51.7;0;10.61;51.8;0" } },
  ];
  await render(<TourScreen />);
  expect(screen.getAllByTestId("tour-stop-order-badge").map((badge) => badge.props.children[1].props.children))
    .toEqual(["A", "B", "C"]);
  expect(screen.getByText("#9 · Brocken")).toBeTruthy();
  expect(screen.getAllByText("Parkplatz")).toHaveLength(2);
  expect(screen.getByText("Besucht")).toBeTruthy();
  expect(screen.getByText("Startpunkt")).toBeTruthy();
  expect(screen.getByText("30 min • 2,1 km • ↑150 m • ↓10 m")).toBeTruthy();
  expect(screen.getByText("25 min • 2,0 km • ↑5 m • ↓140 m")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Start A: Parkplatz am Wald, Parkplatz, Startpunkt. Öffnen" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Station 1 B: #9 · Brocken, Besucht, Etappe 30 min, 2,1 km, Aufstieg 150 m, Abstieg 10 m. Öffnen" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Ziel C: Parkplatz am Wald, Parkplatz, Etappe 25 min, 2,0 km, Aufstieg 5 m, Abstieg 140 m. Öffnen" })).toBeTruthy();
  // The round trip starts and ends at the parking lot, so its map badge names both positions.
  expect(screen.getAllByTestId("tour-map-order-badge").map((badge) => badge.props.children[1].props.children))
    .toEqual(["A/C", "B"]);
});
it("keeps the start pin out of the navigation link and tells its owner who sees it", async () => {
  const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
  const pin = "pin:51.80123,10.60321";
  const leg = (rank: number, fromPoi: string, toPoi: string) => ({ rank, travelTime: {
    fromPoi, toPoi, durationSeconds: 900, distanceMeters: 1000, positionString: "10.6;51.7;0;10.61;51.8;0",
  } });
  mockPoints = [{ ID: "s", name: "Brocken", poiType: "stamp", stampNumber: "9", latitude: 51.8, longitude: 10.61 }];
  mockPath = [leg(0, pin, "s"), leg(32767, "s", pin)];
  await render(<TourScreen />);
  expect(screen.getAllByText("Stecknadel")).toHaveLength(2);
  expect(screen.getByText(/^Nur du siehst deine Stecknadel/)).toBeTruthy();
  await fireEvent.press(screen.getByText("Zu den Stationen navigieren"));
  expect(openURL).toHaveBeenCalledTimes(1);
  expect(String(openURL.mock.calls[0][0])).toContain("51.8");
  expect(String(openURL.mock.calls[0][0])).not.toMatch(/51\.801|10\.603/);
  openURL.mockRestore();
});

it("asks before a file with the start pin goes to Komoot", async () => {
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  mockPath = [{ rank: 0, travelTime: {
    fromPoi: "pin:51.80123,10.60321", toPoi: "s", durationSeconds: 900, distanceMeters: 1000, positionString: "10.6;51.7;0;10.61;51.8;0",
  } }];
  await render(<TourScreen />);
  await fireEvent.press(screen.getByText("An Komoot übergeben"));
  expect(alert).toHaveBeenCalledWith("Stecknadel mit übergeben?", expect.any(String), expect.any(Array));
  expect(shareGpx).not.toHaveBeenCalled();
  await act(async () => alert.mock.calls[0][2]?.[1].onPress?.());
  expect(shareGpx).toHaveBeenCalledTimes(1);
  alert.mockRestore();
});
it("offers others no Komoot handover for a tour with a single stop", async () => {
  mockUser = "bob";
  mockPoints = [{ ID: "s", name: "Brocken", poiType: "stamp", stampNumber: "9", latitude: 51.8, longitude: 10.61 }];
  mockPath = [{ rank: 0, travelTime: { toPoi: "s" } }];
  await render(<TourScreen />);
  expect(screen.queryByText("An Komoot übergeben")).toBeNull();
  expect(screen.queryByText(/Komoot/)).toBeNull();
});
