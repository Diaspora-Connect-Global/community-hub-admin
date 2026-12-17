// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeAll } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

/**
 * "Assign role": offers only roles the server accepts (strictly below the giver's
 * own), never one the admin already holds, and sends what was picked.
 */
const assignAdminRole = vi.hoisted(() => vi.fn());
vi.mock("@/services/graphql/admin-management", () => ({
  assignAdminRole,
  createAdmin: vi.fn(), listAdmins: vi.fn(), getAdminById: vi.fn(), getRoleDefinitions: vi.fn(),
  revokeAdminRole: vi.fn(), updateAdminStatus: vi.fn(),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k }),
  initReactI18next: { type: "3rdParty", init: () => {} },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { AssignRoleDialog } from "./AdminsTab";
import { filterGrantableRoleTypes } from "@/lib/adminAccess";
import { COMMUNITY_ADMIN_TYPES } from "@/constants/adminPermissions";

const COMMUNITY = "c-1";
const CUSTOM_ROLES = [
  { id: "def-opp", name: "Opp publisher", permissions: [], isSystem: false },
  { id: "def-media", name: "Media and Comms", permissions: [], isSystem: false },
] as never;
const admin = {
  id: "adm-1", email: "a@b.org", status: "ACTIVE", adminType: "MODERATOR", permissions: [],
  roles: [{ id: "as-1", roleType: "CUSTOM", scopeType: "COMMUNITY", scopeId: COMMUNITY, roleDefinitionId: "def-opp" }],
} as never;

beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
  (globalThis as unknown as Record<string, unknown>).ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(() => {
  cleanup();
  assignAdminRole.mockReset();
});

function open(roleTypes: { value: string; label: string }[] = []) {
  const onAssigned = vi.fn();
  const onOpenChange = vi.fn();
  render(
    <AssignRoleDialog
      admin={admin}
      communityId={COMMUNITY}
      roleTypes={roleTypes}
      customRoles={CUSTOM_ROLES}
      onOpenChange={onOpenChange}
      onAssigned={onAssigned}
    />,
  );
  return { onAssigned, onOpenChange };
}
const submit = () => fireEvent.click(screen.getByRole("button", { name: "rolesAdmins.admins.assignForm.submit" }));

describe("filterGrantableRoleTypes", () => {
  it("a community admin is not offered Community Admin: the server always refuses it", () => {
    const claims = { roles: ["COMMUNITY_ADMIN"], permissions: [] } as never;
    expect(filterGrantableRoleTypes(COMMUNITY_ADMIN_TYPES, claims, null).map((r) => r.value)).toEqual(["MODERATOR"]);
  });
});

describe("AssignRoleDialog", () => {
  it("starts on the first role the admin does not hold, and assigns it", async () => {
    assignAdminRole.mockResolvedValue({ success: true, message: "Role assigned" });
    const { onAssigned, onOpenChange } = open();
    submit();
    await waitFor(() => expect(onAssigned).toHaveBeenCalledWith("adm-1"));
    expect(assignAdminRole).toHaveBeenCalledWith({
      adminId: "adm-1", scopeType: "COMMUNITY", scopeId: COMMUNITY, roleDefinitionId: "def-media",
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("shows the held role greyed out and sends the role that was picked", async () => {
    assignAdminRole.mockResolvedValue({ success: true });
    open([{ value: "MODERATOR", label: "Moderator" }]);
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
    expect(screen.getByRole("option", { name: "Opp publisher" }).getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(screen.getByRole("option", { name: "Media and Comms" }));
    submit();
    await waitFor(() => expect(assignAdminRole).toHaveBeenCalledTimes(1));
    expect(assignAdminRole.mock.calls[0][0]).toMatchObject({ roleDefinitionId: "def-media" });
  });
});
