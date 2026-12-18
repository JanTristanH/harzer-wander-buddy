import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { AccessibilityInfo, Share } from "react-native";
import TourScreenView from "@/components/tour-screen";
jest.mock("@/lib/share-gpx", () => ({ shareGpx: jest.fn().mockResolvedValue(undefined) }));
let mockParams = { id: "tour", edit: "0" };
let mockUser = "alice";
let mockAuthenticated = true;
let mockWrites = true;
const mockSetParams = jest.fn(),
  mockDelete = jest.fn(),
  mockReplace = jest.fn();
jest.mock("expo-router", () => ({
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({
    setParams: mockSetParams,
    replace: mockReplace,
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
  useStampsOverviewQuery: () => ({ data: { stamps: [] } }),
  usePointsOfInterestQuery: () => ({ data: [] }),
  useTourDetailQuery: () => ({
    data: {
      tour: {
        ID: "tour",
        name: "Waldrunde",
        createdBy: "alice",
        distance: 1000,
        duration: 1200,
        stampCount: 1,
        newStampCountForUser: 1,
      },
      path: [],
    },
  }),
  useDeleteTourMutation: () => ({ isPending: false, mutateAsync: mockDelete }),
}));
beforeEach(() => {
  jest.clearAllMocks();
  mockParams = { id: "tour", edit: "0" };
  mockUser = "alice";
  mockAuthenticated = true;
  mockWrites = true;
  mockDelete.mockResolvedValue(null);
  jest
    .spyOn(AccessibilityInfo, "isReduceMotionEnabled")
    .mockResolvedValue(true);
});
test("readers can share the tour directly without opening the menu", () => {
  mockUser = "bob";
  const share = jest.spyOn(Share, "share").mockResolvedValue({
    action: Share.sharedAction,
  });
  render(<TourScreen />);
  fireEvent.press(screen.getByLabelText("Tour teilen"));
  expect(share).toHaveBeenCalledWith({
    title: "Waldrunde",
    message: expect.stringMatching(/^Waldrunde\nhttps:/),
    url: expect.stringContaining("/share/tour/?id=tour&title=Waldrunde"),
  });
  share.mockRestore();
});
test("outside taps dismiss the menu and cancel delete confirmation", () => {
  render(<TourScreen />);
  const open = () => fireEvent.press(screen.getByLabelText("Touraktionen"));
  const dismiss = () => fireEvent.press(screen.getByLabelText("Touraktionen schließen"));
  open();
  dismiss();
  expect(screen.queryByText("Tour löschen")).toBeNull();
  open();
  fireEvent.press(screen.getByText("Tour löschen"));
  expect(screen.getByText("Tour endgültig löschen")).toBeTruthy();
  dismiss();
  expect(mockDelete).not.toHaveBeenCalled();
  open();
  fireEvent.press(screen.getByLabelText("Tour als GPX exportieren"));
  expect(screen.getByText("Verbundene Route")).toBeTruthy();
});
test("other users cannot edit or delete a readable tour", () => {
  mockUser = "bob";
  render(<TourScreen />);
  fireEvent.press(screen.getByLabelText("Touraktionen"));
  expect(screen.queryByText("Tour bearbeiten")).toBeNull();
  expect(screen.queryByText("Tour löschen")).toBeNull();
});
test("delete requires confirmation and cancel keeps the tour", async () => {
  render(<TourScreen />);
  fireEvent.press(screen.getByLabelText("Touraktionen"));
  fireEvent.press(screen.getByText("Tour löschen"));
  expect(mockDelete).not.toHaveBeenCalled();
  fireEvent.press(screen.getByText("Abbrechen"));
  expect(mockDelete).not.toHaveBeenCalled();
  fireEvent.press(screen.getByLabelText("Touraktionen"));
  fireEvent.press(screen.getByText("Tour löschen"));
  await act(async () =>
    fireEvent.press(screen.getByText("Tour endgültig löschen")),
  );
  expect(mockDelete).toHaveBeenCalledTimes(1);
  expect(mockReplace).toHaveBeenCalledWith("/tours");
});
test("offline ownership does not enable writing and signed-out readers request login", () => {
  mockWrites = false;
  const view = render(<TourScreen />);
  expect(
    screen.getByRole("button", { name: "Tour bearbeiten" }).props
      .accessibilityState.disabled,
  ).toBe(true);
  view.unmount();
  mockAuthenticated = false;
  render(<TourScreen />);
  expect(screen.getByText("Anmelden")).toBeTruthy();
  expect(screen.queryByTestId("tour-map-sheet")).toBeNull();
});
