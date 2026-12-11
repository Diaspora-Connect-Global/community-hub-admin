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
    avatar: { uploading: false, error: null, uploadAvatar: (...a: unknown[]) => (globalThis as { __up?: (...a: unknown[]) => unknown }).__up?.(...a) },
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
const uploadAvatar = vi.fn();
beforeAll(() => {
  class RO { observe() {} unobserve() {} disconnect() {} }
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = RO;
  void i18n.changeLanguage("en");
});
beforeEach(() => {
  [saveProfile, changePassword, logout, toast, uploadAvatar].forEach((m) => m.mockReset());
  (globalThis as { __up?: unknown }).__up = uploadAvatar;
  saveProfile.mockResolvedValue({ success: true });
  useAuthStore.setState({ logout, claims: { email: "ada@example.org" } as never });
});
afterEach(cleanup);

const renderPage = (url = "/profile") =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/profile" element={<Profile />} />
        <Route path="/login" element={<div>login page</div>} />
      </Routes>
    </MemoryRouter>,
  );
const type = (label: RegExp | string, v: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value: v } });

describe("admin Profile (community)", () => {
  it("saves name, phone and the work details (and nothing about birth date, gender or origin)", async () => {
    renderPage();
    type(/^first name/i, " Ada ");
    type(/^last name/i, "Mensah");
    type(/^phone/i, "+233 20 123 4567");
    type(/^bio/i, "  Community lead  ");
    type(/^location/i, "Accra");
    type(/^website/i, "https://example.org");
    type(/^linkedin/i, "https://www.linkedin.com/in/ada");
    type(/^x$/i, "https://x.com/ada");
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() => expect(saveProfile).toHaveBeenCalled());
    expect(saveProfile).toHaveBeenCalledWith({
      firstName: "Ada", lastName: "Mensah", phone: "+233201234567",
      bio: "Community lead", location: "Accra", websiteUrl: "https://example.org",
      linkedinUrl: "https://www.linkedin.com/in/ada", xUrl: "https://x.com/ada",
    });
    const sent = saveProfile.mock.calls[0][0] as Record<string, unknown>;
    for (const k of ["dateOfBirth", "gender", "countryOfOrigin", "avatarUrl", "avatarKey"]) expect(k in sent).toBe(false);
  });

  it("has no date of birth, gender or country of origin fields and no 'not stored' note", () => {
    renderPage();
    expect(screen.queryByLabelText(/date of birth/i)).toBeNull();
    expect(screen.queryByLabelText(/gender/i)).toBeNull();
    expect(screen.queryByLabelText(/country of origin/i)).toBeNull();
    expect(screen.queryByText(/stay in this browser only/i)).toBeNull();
  });

  it("clears a work field by sending an empty string", async () => {
    renderPage();
    type(/^bio/i, "");
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() => expect(saveProfile).toHaveBeenCalled());
    expect(saveProfile.mock.calls[0][0]).toMatchObject({ bio: "", websiteUrl: "" });
  });

  it("refuses a non-https or wrong-host link before calling the server", async () => {
    renderPage();
    type(/^website/i, "http://example.org");
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive" })));
    expect(saveProfile).not.toHaveBeenCalled();
    toast.mockReset();
    type(/^website/i, "");
    type(/^linkedin/i, "https://example.org/in/ada");
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(saveProfile).not.toHaveBeenCalled();
  });

  describe("profile photo", () => {
    const pick = (f: File) => {
      const input = document.querySelector('input[type="file"]') as HTMLInputElement;
      fireEvent.change(input, { target: { files: [f] } });
    };
    const png = () => new File(["x"], "me.png", { type: "image/png" });

    it("saves the avatar key after the upload and never sends a URL", async () => {
      uploadAvatar.mockResolvedValue({ avatarKey: "admins/a/avatar/k.png", readUrl: "https://s/r" });
      renderPage();
      pick(png());
      await waitFor(() => expect(saveProfile).toHaveBeenCalledWith({ avatarKey: "admins/a/avatar/k.png" }));
    });

    it("does not save when the upload failed", async () => {
      uploadAvatar.mockResolvedValue(null);
      renderPage();
      pick(png());
      await waitFor(() => expect(uploadAvatar).toHaveBeenCalled());
      expect(saveProfile).not.toHaveBeenCalled();
    });

    it("does not show the new preview when the server refused to save it", async () => {
      uploadAvatar.mockResolvedValue({ avatarKey: "k", readUrl: "https://s/preview" });
      saveProfile.mockResolvedValue({ success: false, message: "no" });
      renderPage();
      pick(png());
      await waitFor(() => expect(saveProfile).toHaveBeenCalled());
      expect(document.querySelector('img[src="https://s/preview"]')).toBeNull();
    });

    it("removes the photo with an empty avatar key", async () => {
      stable.current.profile = { ...stable.current.profile, avatarUrl: "https://s/current" } as never;
      renderPage();
      fireEvent.click(await screen.findByRole("button", { name: /^remove$/i }));
      await waitFor(() => expect(saveProfile).toHaveBeenCalledWith({ avatarKey: "" }));
      stable.current.profile = { ...stable.current.profile, avatarUrl: undefined } as never;
    });
  });

  it("opens on the Security tab with the two-factor card when asked to", () => {
    renderPage("/profile?tab=security&section=two-factor");
    expect(screen.getByTestId("two-factor-card")).toBeTruthy();
  });

  it("refuses a phone that is not international before calling the server", async () => {
    renderPage();
    type(/^phone/i, "0201234567");
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive" })));
    expect(saveProfile).not.toHaveBeenCalled();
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
