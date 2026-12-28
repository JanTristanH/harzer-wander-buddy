import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AdminNoticesPanel } from "@/components/admin-notices-panel";
import { fetchNoticeReports, reviewStampNotice } from "@/lib/api";

jest.mock("@/lib/auth", () => ({ useAuth: () => ({ accessToken: "fixture" }) }));
jest.mock("@/lib/connectivity", () => ({ useConnectivity: () => ({ isOffline: false }) }));
jest.mock("@/lib/api", () => ({ fetchNoticeReports: jest.fn(), reviewStampNotice: jest.fn() }));

test("only active official defects can be removed after confirmation", async () => {
  const defect = {
    ID: "1", status: "approved", source: "official", kind: "defect",
    message: "Stempel fehlt", createdAt: "2026-12-17",
  };
  (fetchNoticeReports as jest.Mock).mockResolvedValue([
    defect,
    { ...defect, ID: "2", kind: "closure", message: "Gesperrt" },
    { ...defect, ID: "3", source: "community", status: "pending", message: "Bitte prüfen" },
    { ...defect, ID: "4", status: "removed", message: "Alter Hinweis" },
  ]);
  await render(
    <QueryClientProvider client={new QueryClient()}>
      <AdminNoticesPanel />
    </QueryClientProvider>,
  );
  await fireEvent.press(await screen.findByText("Defektmeldung entfernen"));
  expect(screen.getByText("Freigeben")).toBeTruthy();
  expect(screen.getByText("Gesperrt")).toBeTruthy();
  expect(screen.queryByText("Alter Hinweis")).toBeNull();
  await fireEvent.press(screen.getByText("Abbrechen"));
  expect(reviewStampNotice).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText("Defektmeldung entfernen"));
  await fireEvent.press(screen.getByText("Entfernen bestätigen"));
  await waitFor(() => expect(reviewStampNotice).toHaveBeenCalledWith("fixture", "1", "removed"));
  await screen.findByText("Meldung aktualisiert.");
  await fireEvent.press(screen.getByText("Archiv"));
  expect(screen.getByText("Alter Hinweis")).toBeTruthy();
  expect(screen.queryByText("Defektmeldung entfernen")).toBeNull();
  expect(screen.queryByText("Freigeben")).toBeNull();
});
