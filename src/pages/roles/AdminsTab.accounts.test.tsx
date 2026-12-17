// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { GraphQLRequestError } from "@/services/graphql/client";

/**
 * The admins list: activating / deactivating accounts with the statuses the server
 * knows (ACTIVE / SUSPENDED, with a reason), admins left without a role, and the
 * roles offered when creating or assigning.
 */
const api = vi.hoisted(() => ({
  listAdmins: vi.fn(), createAdmin: vi.fn(), getAdminById: vi.fn(), getRoleDefinitions: vi.fn(),
  assignAdminRole: vi.fn(), revokeAdminRole: vi.fn(), updateAdminStatus: vi.fn(),
}));
vi.mock("@/services/graphql/admin-management", () => api);
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import i18n from "@/i18n";
import { useAuthStore } from "@/stores/authStore";
import { AdminsTab } from "./AdminsTab";

const C = "c-1";
const builtIn = (roleType: string) => ({ id: `r-${roleType}`, roleType, scopeType: "COMMUNITY", scopeId: C });
const custom = { id: "r-custom", roleType: "CUSTOM", scopeType: "COMMUNITY", scopeId: C, roleDefinitionId: "def-opp" };
const admin = (id: string, roles: unknown[] = [], status = "ACTIVE") => ({
  id, email: `${id}@example.org`, status, adminType: "MODERATOR", roles, permissions: [], twoFactorMethod: "NONE",
});
const signIn = (claims: Record<string, unknown>) =>
  useAuthStore.setState({ admin: { id: "me" } as never, claims: { sub: "me", ...claims } as never });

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
  Object.values(api).forEach((m) => m.mockReset());
  api.getRoleDefinitions.mockResolvedValue({
    success: true,
    roles: [{ id: "def-opp", name: "Opp publisher", permissions: [], isSystem: false, scopeType: "COMMUNITY", scopeId: C }],
  });
  signIn({ role: "COMMUNITY_ADMIN", roles: ["COMMUNITY_ADMIN"], scopeType: "COMMUNITY", scopeId: C });
});
afterEach(() => {
  cleanup();
  useAuthStore.setState({ admin: null, claims: null });
});

async function show(...admins: ReturnType<typeof admin>[]) {
  api.listAdmins.mockResolvedValue({ admins, total: admins.length, page: 1, limit: 100 });
  render(<AdminsTab communityId={C} />);
  await waitFor(() => expect(screen.queryByText("Loading...")).toBeNull());
  await screen.findByText(`${admins[0].id}@example.org`);
}
const row = (id: string) => screen.getByText(`${id}@example.org`).closest("tr") as HTMLElement;
const openMenu = (id: string) => {
  const buttons = within(row(id)).getAllByRole("button");
  fireEvent.keyDown(buttons[buttons.length - 1], { key: "Enter" });
};
const options = () => screen.getAllByRole("option").map((o) => [o.textContent, o.getAttribute("aria-disabled") === "true"]);

describe("deactivating and activating", () => {
  it("asks for a reason, then suspends the account and updates the row", async () => {
    api.updateAdminStatus.mockResolvedValue({ success: true, message: "Admin status updated" });
    await show(admin("bola", [custom]));
    openMenu("bola");
    fireEvent.click(screen.getByRole("menuitem", { name: "Deactivate" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain("bola@example.org");
    const confirm = within(dialog).getByRole("button", { name: "Deactivate" }) as HTMLButtonElement;
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "   " } });
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: " left the team " } });
    fireEvent.click(confirm);
    await waitFor(() => expect(within(row("bola")).getByText("SUSPENDED")).toBeTruthy());
    expect(api.updateAdminStatus).toHaveBeenCalledWith({ adminId: "bola", status: "SUSPENDED", reason: "left the team" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows why the server refused and keeps the dialog open", async () => {
    const why = "This admin holds a role you do not manage, so only the platform team can change their account.";
    api.updateAdminStatus.mockRejectedValue(new GraphQLRequestError([{ message: why }]));
    await show(admin("bola", [custom]));
    openMenu("bola");
    fireEvent.click(screen.getByRole("menuitem", { name: "Deactivate" }));
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "x" } });
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Deactivate" }));
    expect((await screen.findByRole("alert")).textContent).toBe(why);
    expect(within(row("bola")).getByText("ACTIVE")).toBeTruthy();
  });

  it("activates a suspended account in one click", async () => {
    api.updateAdminStatus.mockResolvedValue({ success: true });
    await show(admin("bola", [custom], "SUSPENDED"));
    openMenu("bola");
    fireEvent.click(screen.getByRole("menuitem", { name: "Activate" }));
    await waitFor(() => expect(within(row("bola")).getByText("ACTIVE")).toBeTruthy());
    expect(api.updateAdminStatus).toHaveBeenCalledWith({ adminId: "bola", status: "ACTIVE" });
  });

  it("is not offered on your own row", async () => {
    await show(admin("me", [builtIn("COMMUNITY_ADMIN")]));
    openMenu("me");
    expect(screen.getByRole("menuitem", { name: "Assign Role" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Deactivate" })).toBeNull();
  });
});

describe("an admin left with no role", () => {
  it("stays in the list, without a role type, and can be given a role", async () => {
    await show(admin("bola"));
    expect(within(row("bola")).getByText("No roles")).toBeTruthy();
    expect(within(row("bola")).queryByText("Moderator")).toBeNull();
    openMenu("bola");
    expect(screen.getByRole("menuitem", { name: "Assign Role" })).toBeTruthy();
  });

  it("is not shown to the platform team, whose list holds everybody's admins", async () => {
    signIn({ role: "SYSTEM_ADMIN", roles: ["SYSTEM_ADMIN"] });
    await show(admin("ama", [custom]), admin("bola"));
    expect(screen.queryByText("bola@example.org")).toBeNull();
  });

  it("removing the last role clears it from the row even when the account cannot be read again", async () => {
    api.revokeAdminRole.mockResolvedValue({ success: true });
    api.getAdminById.mockRejectedValue(new Error("Admin not found"));
    await show(admin("bola", [custom]));
    fireEvent.click(within(row("bola")).getByRole("button", { name: "Revoke role" }));
    await waitFor(() => expect(within(row("bola")).getByText("No roles")).toBeTruthy());
  });
});

describe("roles offered", () => {
  it("creating: never Community Admin, and Moderator is greyed out once somebody has it", async () => {
    await show(admin("ama", [builtIn("MODERATOR")]));
    await waitFor(() => expect(api.getRoleDefinitions).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "New Admin" }));
    const picker = screen.getByRole("combobox");
    await waitFor(() => expect(picker.textContent).toBe("Opp publisher"));
    fireEvent.keyDown(picker, { key: "Enter" });
    expect(options()).toEqual([["Moderator (already assigned)", true], ["Opp publisher", false]]);
  });

  it("creating: Moderator can be picked while nobody has it", async () => {
    await show(admin("ama", [custom]));
    fireEvent.click(screen.getByRole("button", { name: "New Admin" }));
    expect(screen.getByRole("combobox").textContent).toBe("Moderator");
  });

  it("assigning: a role somebody else holds is greyed out too", async () => {
    await show(admin("bola"), admin("ama", [builtIn("MODERATOR")]));
    openMenu("bola");
    fireEvent.click(screen.getByRole("menuitem", { name: "Assign Role" }));
    const picker = screen.getByRole("combobox");
    await waitFor(() => expect(picker.textContent).toBe("Opp publisher"));
    fireEvent.keyDown(picker, { key: "Enter" });
    expect(options()).toEqual([["Moderator (already assigned)", true], ["Opp publisher", false]]);
  });
});
