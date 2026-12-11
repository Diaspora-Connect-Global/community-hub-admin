// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { GraphQLRequestError } from "@/services/graphql/client";

const listAdmins = vi.hoisted(() => vi.fn());
const resetTwoFactor = vi.hoisted(() => vi.fn());
vi.mock("@/services/graphql/admin-management", () => ({
  createAdmin: vi.fn(),
  listAdmins: (...a: unknown[]) => listAdmins(...a),
  getAdminById: vi.fn(),
  getRoleDefinitions: vi.fn().mockResolvedValue({ success: true, roles: [] }),
  assignAdminRole: vi.fn(),
  revokeAdminRole: vi.fn(),
  updateAdminStatus: vi.fn(),
}));
vi.mock("@/services/graphql/admin-management/twoFactor", () => ({
  resetAdminTwoFactor: (...a: unknown[]) => resetTwoFactor(...a),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import i18n from "@/i18n";
import { useAuthStore } from "@/stores/authStore";
import { AdminsTab } from "./AdminsTab";

const C = "c-1";
const role = (id: string) => ({ id, roleType: "MODERATOR", scopeType: "COMMUNITY", scopeId: C });
const admin = (id: string, email: string, twoFactorMethod?: string) => ({
  id, email, status: "ACTIVE", adminType: "MODERATOR", roles: [role("r-" + id)], permissions: [], twoFactorMethod,
});
const ROWS = [
  admin("me", "me@example.org", "TOTP"),
  admin("e1", "email-on@example.org", "EMAIL"),
  admin("t1", "totp-on@example.org", "TOTP"),
  admin("n1", "off@example.org", "NONE"),
];

beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
  (globalThis as unknown as Record<string, unknown>).ResizeObserver ??= class {
    observe() {} unobserve() {} disconnect() {}
  };
});
beforeEach(async () => {
  await i18n.changeLanguage("en");
  listAdmins.mockReset();
  resetTwoFactor.mockReset();
  listAdmins.mockResolvedValue({ admins: ROWS, total: 4, page: 1, limit: 100 });
  useAuthStore.setState({
    admin: { id: "me" } as never,
    claims: { sub: "me", role: "COMMUNITY_ADMIN", roles: ["COMMUNITY_ADMIN"], scopeType: "COMMUNITY", scopeId: C } as never,
  });
});
afterEach(() => {
  cleanup();
  useAuthStore.setState({ admin: null, claims: null });
});

const rowOf = async (email: string) => (await screen.findByText(email)).closest("tr") as HTMLElement;
const openMenu = (row: HTMLElement) => {
  const btn = within(row).getAllByRole("button").at(-1)!;
  btn.focus();
  fireEvent.keyDown(btn, { key: "Enter" });
};

describe("Admins list: two-step badge and reset", () => {
  it("shows 'Two-step on' / 'Two-step off' per admin and never an id", async () => {
    render(<AdminsTab communityId={C} canManageAccounts />);
    expect(within(await rowOf("email-on@example.org")).getByText("Two-step on")).toBeTruthy();
    expect(within(await rowOf("off@example.org")).getByText("Two-step off")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\be1\b|\bt1\b|\bn1\b/);
  });

  it("offers the reset on rows with two-step on, not on 'off' rows and not on the own row", async () => {
    render(<AdminsTab communityId={C} canManageAccounts />);
    for (const [email, expected] of [
      ["email-on@example.org", true],
      ["totp-on@example.org", true],
      ["off@example.org", false],
      ["me@example.org", false],
    ] as const) {
      const row = await rowOf(email);
      openMenu(row);
      const item = screen.queryByRole("menuitem", { name: /reset two-step verification/i });
      expect(!!item).toBe(expected);
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    }
  });

  it("does not offer the reset to anyone who is not a community admin", async () => {
    useAuthStore.setState({ claims: { sub: "me", role: "MODERATOR", roles: ["MODERATOR"] } as never });
    render(<AdminsTab communityId={C} canManageAccounts={false} />);
    const row = await rowOf("email-on@example.org");
    expect(within(row).queryAllByRole("button")).toHaveLength(0);
  });

  it("confirm -> mutation (id and reason) -> the row flips to off", async () => {
    resetTwoFactor.mockResolvedValue({ method: "NONE", totpSetupPending: false });
    render(<AdminsTab communityId={C} canManageAccounts />);
    const row = await rowOf("email-on@example.org");
    openMenu(row);
    fireEvent.click(await screen.findByRole("menuitem", { name: /reset two-step verification/i }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/will have to set it up again/i)).toBeTruthy();
    expect(dialog.textContent).toContain("email-on@example.org");
    fireEvent.change(within(dialog).getByLabelText(/reason/i), { target: { value: "  lost phone " } });
    fireEvent.click(within(dialog).getByRole("button", { name: /reset two-step verification/i }));
    await waitFor(() => expect(resetTwoFactor).toHaveBeenCalledWith("e1", "lost phone"));
    await waitFor(() => expect(within(row).getByText("Two-step off")).toBeTruthy());
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("limits the reason to 500 characters", async () => {
    render(<AdminsTab communityId={C} canManageAccounts />);
    openMenu(await rowOf("email-on@example.org"));
    fireEvent.click(await screen.findByRole("menuitem", { name: /reset two-step verification/i }));
    const box = within(await screen.findByRole("dialog")).getByLabelText(/reason/i);
    expect(box.getAttribute("maxlength")).toBe("500");
  });

  it.each([
    ["ADMIN_NOT_FOUND", /could not find that admin/i],
    ["ADMIN_NOT_ALLOWED", /not allowed to do this/i],
    ["ADMIN_CANNOT_RESET_SELF", /cannot reset your own/i],
    ["RATE_LIMITED", /too many attempts/i],
  ])("maps %s to a plain message and keeps the row on", async (code, message) => {
    resetTwoFactor.mockRejectedValue(new GraphQLRequestError([{ message: "x", extensions: { code } }] as never));
    render(<AdminsTab communityId={C} canManageAccounts />);
    const row = await rowOf("totp-on@example.org");
    openMenu(row);
    fireEvent.click(await screen.findByRole("menuitem", { name: /reset two-step verification/i }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /reset two-step verification/i }));
    expect((await within(dialog).findByRole("alert")).textContent).toMatch(message);
    expect(within(row).getByText("Two-step on")).toBeTruthy();
  });
});
