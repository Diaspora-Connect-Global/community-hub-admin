// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const saveProfile = vi.fn();
const changePassword = vi.fn();
// Stable references: Profile re-runs effects when these change, so fresh objects per render would loop.
const stable = vi.hoisted(() => {
  const noop = () => {};
  return {
    current: {
      profile: {
        id: "x", firstName: "Ada", lastName: "Old", email: "ada@example.org", phone: "",
        twoFactorEnabled: false, twoFactorMethod: "NONE",
        notificationPreferences: { emailEnabled: true, pushEnabled: true, inAppEnabled: true },
      },
      loading: false, error: null, fetchProfile: noop,
    },
    sessions: { sessions: [] as unknown[], loading: false, error: null, fetchSessions: noop },
    prefs: { loading: false, error: null, savePreferences: noop },
    avatar: { uploading: false, error: null, uploadAvatar: noop },
  };
});
vi.mock("@/hooks/adminProfile", () => ({
  useGetCurrentAdmin: () => stable.current,
  useGetAdminActiveSessions: () => stable.sessions,
  useUpdateAdminProfile: () => ({ loading: false, error: null, saveProfile: (...a: unknown[]) => saveProfile(...a) }),
  useUpdateNotificationPreferences: () => stable.prefs,
  useUpdateAdminPassword: () => ({ loading: false, error: null, changePassword: (...a: unknown[]) => changePassword(...a) }),
  useAdminAvatarUpload: () => stable.avatar,
}));
vi.mock("@/components/AdminTwoFactorCard", () => ({
  AdminTwoFactorCard: ({ initialMethod }: { initialMethod?: string }) => (
    <div data-testid="two-factor-card">{initialMethod}</div>
  ),
}));
const toast = vi.fn();
vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: (...a: unknown[]) => toast(...a) }),
  toast: (...a: unknown[]) => toast(...a),
}));

import i18n from "@/i18n";
import { useAuthStore } from "@/stores/authStore";
import Profile from "./Profile";

const logout = vi.fn();
beforeAll(() => {
  class RO { observe() {} unobserve() {} disconnect() {} }
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = RO;
  void i18n.changeLanguage("en");
});
beforeEach(() => {
  [saveProfile, changePassword, logout, toast].forEach((m) => m.mockReset());
  saveProfile.mockResolvedValue({ success: true });
  useAuthStore.setState({ logout, claims: { email: "ada@example.org" } as never });
});
afterEach(cleanup);

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={["/profile"]}>
      <Routes>
        <Route path="/profile" element={<Profile />} />
        <Route path="/login" element={<div>login page</div>} />
      </Routes>
    </MemoryRouter>,
  );
const type = (label: RegExp | string, v: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value: v } });

describe("admin Profile (community)", () => {
  it("saves first name, last name and phone through the profile hook", async () => {
    renderPage();
    type(/^first name/i, " Ada ");
    type(/^last name/i, "Mensah");
    type(/^phone/i, "+233 20 123 4567");
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() => expect(saveProfile).toHaveBeenCalled());
    expect(saveProfile).toHaveBeenCalledWith({
      firstName: "Ada", lastName: "Mensah", phone: "+233201234567", avatarUrl: undefined,
    });
  });

  it("refuses a phone that is not international before calling the server", async () => {
    renderPage();
    type(/^phone/i, "0201234567");
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive" })));
    expect(saveProfile).not.toHaveBeenCalled();
  });

  it("says plainly which details are stored", () => {
    renderPage();
    expect(screen.getByText(/name and phone are saved to your admin account/i)).toBeTruthy();
  });

  it("hands the two-factor section to the admin card with the profile's method", () => {
    renderPage();
    fireEvent.mouseDown(screen.getByRole("tab", { name: /security/i }), { button: 0 });
    expect(screen.getByTestId("two-factor-card").textContent).toBe("NONE");
  });

  describe("password change", () => {
    const fill = (next: string, confirm = next) => {
      fireEvent.mouseDown(screen.getByRole("tab", { name: /security/i }), { button: 0 });
      type("Current Password", "Old-Password-1!");
      type("New Password", next);
      type("Confirm New Password", confirm);
      fireEvent.click(screen.getByRole("button", { name: /update password/i }));
    };

    it("signs out and goes to /login after the server accepted it", async () => {
      changePassword.mockResolvedValue({ success: true });
      renderPage();
      fill("Correct-Horse-9-Battery");
      await screen.findByText("login page");
      expect(changePassword).toHaveBeenCalledWith("Old-Password-1!", "Correct-Horse-9-Battery");
      expect(logout).toHaveBeenCalled();
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Password changed" }));
    });

    it("stays signed in when the server refuses", async () => {
      changePassword.mockResolvedValue({ success: false, message: "no" });
      renderPage();
      fill("Correct-Horse-9-Battery");
      await waitFor(() => expect(changePassword).toHaveBeenCalled());
      expect(logout).not.toHaveBeenCalled();
      expect(screen.queryByText("login page")).toBeNull();
    });

    it("applies the 12-character admin rule before calling the server", async () => {
      renderPage();
      fill("Short1!");
      expect((await screen.findByText(/at least 12 characters long/i)).textContent).toBeTruthy();
      expect(changePassword).not.toHaveBeenCalled();
    });
  });
});
