// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const status = vi.hoisted(() => vi.fn());
vi.mock("@/services/graphql/admin-management/twoFactor", () => ({
  getAdminTwoFactorStatus: (...a: unknown[]) => status(...a),
}));

import i18n from "@/i18n";
import { useAuthStore } from "@/stores/authStore";
import { TwoFactorRecommendationModal } from "./TwoFactorRecommendationModal";
import { clearTwoFactorReminderDismissal, isTwoFactorReminderDismissed } from "@/lib/twoFactorReminder";

function Where() {
  const l = useLocation();
  return <div data-testid="where">{l.pathname + l.search}</div>;
}
const renderModal = (path = "/") =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="*" element={<><Where /><TwoFactorRecommendationModal /></>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(async () => {
  await i18n.changeLanguage("en");
  status.mockReset();
  clearTwoFactorReminderDismissal();
  useAuthStore.setState({ accessToken: "t", claims: { sub: "a1" } as never });
});
afterEach(() => {
  cleanup();
  useAuthStore.setState({ accessToken: null, claims: null });
});

describe("two-step verification recommendation", () => {
  it("shows once when the method is NONE, as a labelled dialog", async () => {
    status.mockResolvedValue({ method: "NONE", totpSetupPending: false });
    renderModal();
    const dialog = await screen.findByRole("dialog", { name: /protect your admin account/i });
    expect(dialog).toBeTruthy();
    expect(screen.getByRole("button", { name: /turn on two-step verification/i })).toBeTruthy();
  });

  it.each(["EMAIL", "TOTP"])("does not show when the method is %s", async (method) => {
    status.mockResolvedValue({ method, totpSetupPending: false });
    renderModal();
    await waitFor(() => expect(status).toHaveBeenCalled());
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("does not show on Profile itself and is not marked as seen there", async () => {
    status.mockResolvedValue({ method: "NONE", totpSetupPending: false });
    renderModal("/profile?tab=security");
    await waitFor(() => expect(status).toHaveBeenCalled());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(isTwoFactorReminderDismissed()).toBe(false);
  });

  it("does not show when the status cannot be read", async () => {
    status.mockRejectedValue(new Error("down"));
    renderModal();
    await waitFor(() => expect(status).toHaveBeenCalled());
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("does not ask the server or show when nobody is signed in (login, set-password, code step)", async () => {
    useAuthStore.setState({ accessToken: null });
    status.mockResolvedValue({ method: "NONE", totpSetupPending: false });
    renderModal("/login");
    await new Promise((r) => setTimeout(r, 20));
    expect(status).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("'Remind me later' closes it, remembers for the session and survives a remount", async () => {
    status.mockResolvedValue({ method: "NONE", totpSetupPending: false });
    const first = renderModal();
    fireEvent.click(await screen.findByRole("button", { name: /remind me later/i }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(isTwoFactorReminderDismissed()).toBe(true);
    first.unmount();
    renderModal();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Escape counts as 'remind me later'", async () => {
    status.mockResolvedValue({ method: "NONE", totpSetupPending: false });
    renderModal();
    await screen.findByRole("dialog");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(isTwoFactorReminderDismissed()).toBe(true);
  });

  it("shows again after the flag is cleared (the next sign-in)", async () => {
    status.mockResolvedValue({ method: "NONE", totpSetupPending: false });
    const first = renderModal();
    fireEvent.click(await screen.findByRole("button", { name: /remind me later/i }));
    first.unmount();
    clearTwoFactorReminderDismissal();
    renderModal();
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("'Turn on' opens Profile, Security, with the two-factor card targeted", async () => {
    status.mockResolvedValue({ method: "NONE", totpSetupPending: false });
    renderModal("/members");
    fireEvent.click(await screen.findByRole("button", { name: /turn on two-step verification/i }));
    await waitFor(() =>
      expect(screen.getByTestId("where").textContent).toBe("/profile?tab=security&section=two-factor"),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("signing out clears the flag so the next sign-in is reminded", () => {
    status.mockResolvedValue({ method: "NONE", totpSetupPending: false });
    sessionStorage.setItem("admin_2fa_reminder_dismissed", "1");
    useAuthStore.getState().logout();
    expect(isTwoFactorReminderDismissed()).toBe(false);
  });
});
